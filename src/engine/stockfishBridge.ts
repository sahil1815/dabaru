// Stockfish WASM Web Worker bridge.
// Loads exact versioned filename from /stockfish/manifest.json written by scripts/copy-stockfish.mjs.

export interface StockfishResult {
  from: string;
  to: string;
  promotion?: string;
}

export interface AnalysisEval {
  /** Centipawns from side-to-move's perspective */
  cp: number;
  /** Mate in N from side-to-move's perspective (positive = winning mate, negative = getting mated) */
  mate: number | null;
  /** Best move in UCI format (e.g. "e2e4", "e7e8q") */
  bestUci: string;
  /** Second-best move (when multiPv >= 2) */
  secondBestUci?: string;
  secondCp?: number;
  secondMate?: number | null;
  depth: number;
}

interface PvCandidate {
  uci: string;
  cp: number;
  mate: number | null;
  depth: number;
}

function getStrengthConfig(targetElo: number, moveTimeMs: number) {
  if (targetElo <= 550) {
    return {
      useLimit: true,
      uciElo: 1320,
      skillLevel: 0,
      depth: 1,
      multiPv: 6,
      clampedMs: Math.max(70, Math.min(110, Math.round(moveTimeMs))),
    };
  }
  if (targetElo <= 850) {
    return {
      useLimit: true,
      uciElo: 1320,
      skillLevel: 0,
      depth: 1,
      multiPv: 5,
      clampedMs: Math.max(80, Math.min(130, Math.round(moveTimeMs))),
    };
  }
  if (targetElo <= 1050) {
    return {
      useLimit: true,
      uciElo: 1320,
      skillLevel: 0,
      depth: 1,
      multiPv: 4,
      clampedMs: Math.max(80, Math.min(150, Math.round(moveTimeMs))),
    };
  }
  if (targetElo <= 1220) {
    return {
      useLimit: true,
      uciElo: 1320,
      skillLevel: 0,
      depth: 2,
      multiPv: 4,
      clampedMs: Math.max(100, Math.min(200, Math.round(moveTimeMs))),
    };
  }
  if (targetElo <= 1320) {
    return {
      useLimit: true,
      uciElo: 1320,
      skillLevel: 1,
      depth: 3,
      multiPv: 3,
      clampedMs: Math.max(120, Math.min(260, Math.round(moveTimeMs))),
    };
  }
  if (targetElo <= 1450) {
    return {
      useLimit: true,
      uciElo: 1400,
      skillLevel: 2,
      depth: 4,
      multiPv: 3,
      clampedMs: Math.max(140, Math.min(340, Math.round(moveTimeMs))),
    };
  }
  if (targetElo <= 1650) {
    return {
      useLimit: true,
      uciElo: Math.round(targetElo),
      skillLevel: 5,
      depth: 6,
      multiPv: 1,
      clampedMs: Math.max(160, Math.min(500, Math.round(moveTimeMs))),
    };
  }
  return {
    useLimit: false,
    uciElo: 0,
    skillLevel: Math.max(6, Math.min(16, Math.round((targetElo - 1200) / 55))),
    depth: targetElo >= 1850 ? 10 : 8,
    multiPv: 1,
    clampedMs: Math.max(180, Math.min(850, Math.round(moveTimeMs))),
  };
}

class StockfishBridge {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<boolean> | null = null;
  private failed = false;
  private pendingResolve: ((res: StockfishResult | null) => void) | null = null;
  private pendingAnalysisResolve: ((res: AnalysisEval | null) => void) | null = null;
  private pendingTimeout: number | null = null;
  private pendingTargetElo = 1200;
  private pendingMultiPv = 1;
  private pvCandidates = new Map<number, PvCandidate>();
  private searchEpoch = 0;
  private activeSearch = false;
  private pendingStops = 0;
  private retryAfterMs = 0;
  private lastUseLimit: boolean | null = null;
  private lastUciElo: number | null = null;
  private lastSkillLevel: number | null = null;
  private lastMultiPv: number | null = null;
  private idleTimer: number | null = null;
  private readyResolvers: Array<() => void> = [];
  private static readonly IDLE_TERMINATE_MS = 45_000;
  private static readonly BOOT_RETRY_COOLDOWN_MS = 10_000;

  private resetCachedOptions(): void {
    this.lastUseLimit = null;
    this.lastUciElo = null;
    this.lastSkillLevel = null;
    this.lastMultiPv = null;
  }

  private applyUciOptions(opts: {
    useLimit: boolean;
    uciElo: number;
    skillLevel: number;
    multiPv: number;
  }): void {
    const w = this.worker;
    if (!w) return;
    if (this.lastUseLimit !== opts.useLimit) {
      w.postMessage(`setoption name UCI_LimitStrength value ${opts.useLimit ? "true" : "false"}`);
      this.lastUseLimit = opts.useLimit;
    }
    if (opts.useLimit && this.lastUciElo !== opts.uciElo) {
      w.postMessage(`setoption name UCI_Elo value ${opts.uciElo}`);
      this.lastUciElo = opts.uciElo;
    }
    if (this.lastSkillLevel !== opts.skillLevel) {
      w.postMessage(`setoption name Skill Level value ${opts.skillLevel}`);
      this.lastSkillLevel = opts.skillLevel;
    }
    if (this.lastMultiPv !== opts.multiPv) {
      w.postMessage(`setoption name MultiPV value ${opts.multiPv}`);
      this.lastMultiPv = opts.multiPv;
    }
  }

  private sendStop(): void {
    if (!this.activeSearch || !this.worker) return;
    this.activeSearch = false;
    this.pendingStops += 1;
    try {
      this.worker.postMessage("stop");
    } catch {
      this.pendingStops = Math.max(0, this.pendingStops - 1);
    }
  }

  private cancelIdleTimer(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleTerminate(): void {
    if (typeof window === "undefined") return;
    this.cancelIdleTimer();
    if (!this.worker) return;
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      if (!this.activeSearch && this.pendingStops === 0 && !this.pendingResolve && !this.pendingAnalysisResolve) {
        this.terminate();
      }
    }, StockfishBridge.IDLE_TERMINATE_MS);
  }

  public releaseWhenIdle(): void {
    if (!this.worker) return;
    if (!this.activeSearch && this.pendingStops === 0 && !this.pendingResolve && !this.pendingAnalysisResolve) {
      this.terminate();
      return;
    }
    this.scheduleIdleTerminate();
  }

  public newGame(): void {
    this.cancelIdleTimer();
    if (this.ready && this.worker && !this.activeSearch && this.pendingStops === 0) {
      try {
        this.worker.postMessage("ucinewgame");
      } catch {
        // ignore postMessage failure
      }
    }
  }

  private waitReady(timeoutMs = 1200): Promise<void> {
    if (!this.worker || !this.ready) return Promise.resolve();
    const worker = this.worker;
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        const idx = this.readyResolvers.indexOf(finish);
        if (idx >= 0) this.readyResolvers.splice(idx, 1);
        resolve();
      };
      const timer = window.setTimeout(finish, timeoutMs);
      this.readyResolvers.push(finish);
      try {
        worker.postMessage("isready");
      } catch {
        finish();
      }
    });
  }

  public isReady(): boolean {
    return this.ready && Boolean(this.worker);
  }

  public async ensureReady(maxWaitMs?: number): Promise<boolean> {
    this.cancelIdleTimer();
    if (this.failed) return false;
    if (this.ready && this.worker) return true;
    if (Date.now() < this.retryAfterMs) return false;

    if (!this.initPromise) {
      this.initPromise = this.boot();
    }

    if (typeof maxWaitMs === "number" && maxWaitMs > 0) {
      return Promise.race([
        this.initPromise,
        new Promise<boolean>((resolve) => {
          window.setTimeout(() => resolve(this.ready && Boolean(this.worker)), maxWaitMs);
        }),
      ]);
    }

    return this.initPromise;
  }

  private handleWorkerCrash(worker: Worker): void {
    if (this.worker !== worker) return;
    this.searchEpoch += 1;
    this.cancelIdleTimer();
    if (this.pendingTimeout !== null) {
      window.clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    this.activeSearch = false;
    this.pendingStops = 0;
    this.resetCachedOptions();
    const readyList = this.readyResolvers.splice(0);
    for (const fn of readyList) fn();
    const prevMove = this.pendingResolve;
    const prevAnalysis = this.pendingAnalysisResolve;
    this.pendingResolve = null;
    this.pendingAnalysisResolve = null;
    this.pvCandidates.clear();
    try {
      worker.terminate();
    } catch {
      // ignore terminate error
    }
    this.worker = null;
    this.ready = false;
    this.initPromise = null;
    this.retryAfterMs = Date.now() + 2_000;
    prevMove?.(null);
    prevAnalysis?.(null);
  }

  private async boot(): Promise<boolean> {
    if (typeof window === "undefined" || typeof Worker === "undefined") {
      this.failed = true;
      return false;
    }

    try {
      const resp = await fetch("/stockfish/manifest.json?v=2", { cache: "no-store" });
      if (!resp.ok) {
        this.initPromise = null;
        this.retryAfterMs = Date.now() + StockfishBridge.BOOT_RETRY_COOLDOWN_MS;
        return false;
      }
      const manifest = (await resp.json()) as { available?: boolean; entry?: string | null };
      if (!manifest.available || !manifest.entry) {
        this.failed = true;
        this.initPromise = null;
        return false;
      }

      const worker = new Worker(manifest.entry);
      this.worker = worker;

      const isReady = await new Promise<boolean>((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }, 15000);

        worker.onerror = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(false);
          } else {
            this.handleWorkerCrash(worker);
          }
        };

        worker.onmessageerror = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(false);
          } else {
            this.handleWorkerCrash(worker);
          }
        };

        worker.onmessage = (ev: MessageEvent<string>) => {
          const line = typeof ev.data === "string" ? ev.data : "";
          if (line.includes("uciok")) {
            worker.postMessage("setoption name Threads value 1");
            worker.postMessage("setoption name Hash value 8");
            worker.postMessage("isready");
          } else if (line.includes("readyok")) {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              resolve(true);
            }
            const list = this.readyResolvers.splice(0);
            for (const fn of list) fn();
          } else if (line.startsWith("info ") && line.includes(" pv ") && line.includes(" score ")) {
            if (this.pendingStops === 0 && this.activeSearch) {
              this.parseInfoLine(line);
            }
          } else if (line.startsWith("bestmove")) {
            this.handleBestMove(line);
          }
        };

        worker.postMessage("uci");
      });

      if (!isReady) {
        try {
          worker.terminate();
        } catch {
          // ignore terminate error
        }
        this.worker = null;
        this.ready = false;
        this.initPromise = null;
        this.activeSearch = false;
        this.pendingStops = 0;
        this.retryAfterMs = Date.now() + StockfishBridge.BOOT_RETRY_COOLDOWN_MS;
        return false;
      }

      this.retryAfterMs = 0;
      this.resetCachedOptions();
      this.ready = true;
      return true;
    } catch {
      if (this.worker) {
        try {
          this.worker.terminate();
        } catch {
          // ignore terminate error
        }
        this.worker = null;
      }
      this.ready = false;
      this.initPromise = null;
      this.activeSearch = false;
      this.pendingStops = 0;
      this.retryAfterMs = Date.now() + StockfishBridge.BOOT_RETRY_COOLDOWN_MS;
      return false;
    }
  }

  private parseInfoLine(line: string): void {
    const pvIdxMatch = line.match(/\bmultipv\s+(\d+)\b/);
    const pvMoveMatch = line.match(/\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/);
    if (!pvMoveMatch) return;

    const pvIdx = pvIdxMatch ? Number(pvIdxMatch[1]) : 1;
    const uci = pvMoveMatch[1];
    const depthMatch = line.match(/\bdepth\s+(\d+)\b/);
    const depth = depthMatch ? Number(depthMatch[1]) : 0;

    const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)\b/);
    const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)\b/);

    let cp = 0;
    let mate: number | null = null;
    if (mateMatch) {
      mate = Number(mateMatch[1]);
      cp = mate > 0 ? 10_000 - mate * 100 : -10_000 - mate * 100;
    } else if (cpMatch) {
      cp = Number(cpMatch[1]);
    } else {
      return;
    }

    const existing = this.pvCandidates.get(pvIdx);
    if (!existing || depth >= existing.depth) {
      this.pvCandidates.set(pvIdx, { uci, cp, mate, depth });
    }
  }

  private pickHumanizedUci(fallbackUci: string): string {
    if (this.pendingMultiPv <= 1 || this.pvCandidates.size < 2) {
      return fallbackUci;
    }

    const rawSorted = Array.from(this.pvCandidates.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);
    const best = rawSorted[0];
    if (!best) return fallbackUci;

    // Filter out under-promotions to the same square as a queen promotion (unless forced mate)
    const bestIsPromo = best.uci.length === 5;
    const bestBase = best.uci.slice(0, 4);
    const sorted = bestIsPromo
      ? rawSorted.filter((c, idx) => {
          if (idx === 0) return true;
          const isSameSquareUnderPromo =
            c.uci.length === 5 && c.uci[4] !== "q" && c.uci.slice(0, 4) === bestBase;
          if (isSameSquareUnderPromo && !(c.mate !== null && c.mate > 0)) {
            return false;
          }
          return true;
        })
      : rawSorted;
    if (sorted.length < 2) return best.uci;

    const targetElo = this.pendingTargetElo;
    // For very low beginner ratings (<=550), only spot mate-in-1/2 half the time
    if (best.mate !== null && best.mate > 0 && best.mate <= 2) {
      if (targetElo > 550 || Math.random() < 0.5) {
        return best.uci;
      }
    }

    const isSafeAlt = (cand: PvCandidate | undefined, maxDropCp: number) => {
      if (!cand) return false;
      // Avoid hanging mate-in-1 (except at ultra-beginner <=550)
      if (targetElo > 550 && cand.mate !== null && cand.mate === -1) return false;
      return best.cp - cand.cp <= maxDropCp;
    };

    const roll = Math.random();
    if (targetElo <= 550) {
      if (roll < 0.22) return best.uci;
      const alts = sorted.slice(1, 6).filter((c) => isSafeAlt(c, 500));
      if (alts.length > 0) {
        return alts[Math.floor(Math.random() * alts.length)].uci;
      }
      return sorted[Math.min(sorted.length - 1, 1 + Math.floor(Math.random() * 3))].uci;
    }

    if (targetElo <= 850) {
      if (roll < 0.35) return best.uci;
      if (roll < 0.75) {
        const midAlts = sorted.slice(1, 3).filter((c) => isSafeAlt(c, 320));
        if (midAlts.length > 0) {
          return midAlts[Math.floor(Math.random() * midAlts.length)].uci;
        }
      }
      const deepAlts = sorted.slice(3, 5).filter((c) => isSafeAlt(c, 450));
      if (deepAlts.length > 0) {
        return deepAlts[Math.floor(Math.random() * deepAlts.length)].uci;
      }
      if (isSafeAlt(sorted[1], 320)) return sorted[1].uci;
      return best.uci;
    }

    if (targetElo <= 1150) {
      if (roll < 0.48) return best.uci;
      if (roll < 0.80 && isSafeAlt(sorted[1], 240)) return sorted[1].uci;
      const deepAlts = sorted.slice(2, 4).filter((c) => isSafeAlt(c, 360));
      if (deepAlts.length > 0) {
        return deepAlts[Math.floor(Math.random() * deepAlts.length)].uci;
      }
      if (isSafeAlt(sorted[1], 240)) return sorted[1].uci;
      return best.uci;
    }

    if (targetElo <= 1320) {
      if (roll < 0.58) return best.uci;
      if (roll < 0.86 && isSafeAlt(sorted[1], 180)) return sorted[1].uci;
      if (isSafeAlt(sorted[2], 280)) return sorted[2].uci;
      if (isSafeAlt(sorted[1], 180)) return sorted[1].uci;
      return best.uci;
    }

    // 1321..1450
    if (roll < 0.72) return best.uci;
    if (roll < 0.92 && isSafeAlt(sorted[1], 120)) return sorted[1].uci;
    if (isSafeAlt(sorted[2], 180)) return sorted[2].uci;
    if (isSafeAlt(sorted[1], 120)) return sorted[1].uci;
    return best.uci;
  }

  private buildAnalysisResult(fallbackUci?: string): AnalysisEval | null {
    const first = this.pvCandidates.get(1);
    const second = this.pvCandidates.get(2);
    const bestUci = first?.uci || (fallbackUci && fallbackUci !== "(none)" && fallbackUci.length >= 4 ? fallbackUci : "");
    if (!first && !bestUci) return null;
    return {
      cp: first?.cp ?? 0,
      mate: first?.mate ?? null,
      bestUci,
      secondBestUci: second?.uci,
      secondCp: second?.cp,
      secondMate: second?.mate ?? null,
      depth: first?.depth ?? 0,
    };
  }

  private handleBestMove(line: string) {
    if (this.pendingStops > 0) {
      this.pendingStops -= 1;
      if (this.pendingStops === 0 && !this.activeSearch) {
        this.pvCandidates.clear();
        this.scheduleIdleTerminate();
      }
      return;
    }

    this.activeSearch = false;
    if (this.pendingTimeout !== null) {
      window.clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }

    const parts = line.trim().split(/\s+/);
    const rawUci = parts[1];

    if (this.pendingAnalysisResolve) {
      const resolveAnalysis = this.pendingAnalysisResolve;
      this.pendingAnalysisResolve = null;
      const result = this.buildAnalysisResult(rawUci);
      this.pvCandidates.clear();
      this.scheduleIdleTerminate();
      resolveAnalysis(result);
      return;
    }

    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    if (!resolve) {
      // Stale bestmove arriving after a stop/cancel — ignore safely
      this.pvCandidates.clear();
      this.scheduleIdleTerminate();
      return;
    }

    if (!rawUci || rawUci === "(none)" || rawUci.length < 4) {
      this.pvCandidates.clear();
      this.scheduleIdleTerminate();
      resolve(null);
      return;
    }

    const chosenUci = this.pickHumanizedUci(rawUci);
    this.pvCandidates.clear();
    this.scheduleIdleTerminate();

    resolve({
      from: chosenUci.slice(0, 2),
      to: chosenUci.slice(2, 4),
      promotion: chosenUci.length > 4 ? chosenUci[4] : undefined,
    });
  }

  public stopSearch(): void {
    this.searchEpoch += 1;
    if (this.pendingTimeout !== null) {
      window.clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    const prevMove = this.pendingResolve;
    const prevAnalysis = this.pendingAnalysisResolve;
    this.pendingResolve = null;
    this.pendingAnalysisResolve = null;
    this.sendStop();
    if (this.pendingStops === 0) {
      this.pvCandidates.clear();
    }
    this.scheduleIdleTerminate();
    prevMove?.(null);
    prevAnalysis?.(null);
  }

  public stopAnalysis(): void {
    this.searchEpoch += 1;
    if (this.pendingAnalysisResolve) {
      if (this.pendingTimeout !== null) {
        window.clearTimeout(this.pendingTimeout);
        this.pendingTimeout = null;
      }
      const r = this.pendingAnalysisResolve;
      this.pendingAnalysisResolve = null;
      this.sendStop();
      if (this.pendingStops === 0) {
        this.pvCandidates.clear();
      }
      this.scheduleIdleTerminate();
      r(null);
    } else if (!this.pendingResolve && !this.activeSearch) {
      this.scheduleIdleTerminate();
    }
  }

  public async analyzePosition(
    fen: string,
    opts?: { depth?: number; moveTimeMs?: number; multiPv?: number }
  ): Promise<AnalysisEval | null> {
    this.cancelIdleTimer();
    const ok = await this.ensureReady();
    if (!ok || !this.worker) return null;

    const myEpoch = ++this.searchEpoch;

    // Cancel any stale search cleanly and wait for readyok so stale bestmove never leaks
    if (this.pendingResolve || this.pendingAnalysisResolve || this.activeSearch || this.pendingStops > 0) {
      if (this.pendingTimeout !== null) {
        window.clearTimeout(this.pendingTimeout);
        this.pendingTimeout = null;
      }
      const prevMove = this.pendingResolve;
      const prevAnalysis = this.pendingAnalysisResolve;
      this.pendingResolve = null;
      this.pendingAnalysisResolve = null;
      this.sendStop();
      prevMove?.(null);
      prevAnalysis?.(null);
      await this.waitReady(1200);
    }

    if (this.searchEpoch !== myEpoch || !this.worker || !this.ready) return null;
    this.cancelIdleTimer();

    const depth = Math.max(4, Math.min(14, opts?.depth ?? 10));
    const moveTimeMs = Math.max(40, Math.min(1200, opts?.moveTimeMs ?? 110));
    const multiPv = Math.max(1, Math.min(3, opts?.multiPv ?? 2));
    this.pendingMultiPv = multiPv;
    this.pvCandidates.clear();

    return new Promise((resolve) => {
      this.pendingAnalysisResolve = resolve;
      this.pendingTimeout = window.setTimeout(() => {
        if (this.pendingAnalysisResolve) {
          const r = this.pendingAnalysisResolve;
          this.pendingAnalysisResolve = null;
          const result = this.buildAnalysisResult();
          this.sendStop();
          if (this.pendingStops === 0) {
            this.pvCandidates.clear();
          }
          this.scheduleIdleTerminate();
          r(result);
        }
      }, moveTimeMs + 1800);

      this.activeSearch = true;
      this.applyUciOptions({
        useLimit: false,
        uciElo: 0,
        skillLevel: 20,
        multiPv,
      });
      this.worker!.postMessage(`position fen ${fen}`);
      this.worker!.postMessage(`go depth ${depth} movetime ${moveTimeMs}`);
    });
  }

  public async findMove(
    fen: string,
    targetElo: number,
    moveTimeMs: number
  ): Promise<StockfishResult | null> {
    this.cancelIdleTimer();
    const ok = await this.ensureReady(2500);
    if (!ok || !this.worker) return null;

    const myEpoch = ++this.searchEpoch;

    // Cancel any stale search or analysis and wait for readyok so stale bestmove never leaks
    if (this.pendingAnalysisResolve || this.pendingResolve || this.activeSearch || this.pendingStops > 0) {
      if (this.pendingTimeout !== null) {
        window.clearTimeout(this.pendingTimeout);
        this.pendingTimeout = null;
      }
      const prevAnalysis = this.pendingAnalysisResolve;
      const prevMove = this.pendingResolve;
      this.pendingAnalysisResolve = null;
      this.pendingResolve = null;
      this.sendStop();
      prevAnalysis?.(null);
      prevMove?.(null);
      await this.waitReady(1200);
    }

    if (this.searchEpoch !== myEpoch || !this.worker || !this.ready) return null;
    this.cancelIdleTimer();

    const cfg = getStrengthConfig(targetElo, moveTimeMs);
    this.pendingTargetElo = targetElo;
    this.pendingMultiPv = cfg.multiPv;
    this.pvCandidates.clear();

    return new Promise((resolve) => {
      this.pendingResolve = resolve;
      this.pendingTimeout = window.setTimeout(() => {
        if (this.pendingResolve) {
          const r = this.pendingResolve;
          this.pendingResolve = null;
          this.sendStop();
          if (this.pendingStops === 0) {
            this.pvCandidates.clear();
          }
          this.scheduleIdleTerminate();
          r(null);
        }
      }, cfg.clampedMs + 2200);

      this.activeSearch = true;
      this.applyUciOptions({
        useLimit: cfg.useLimit,
        uciElo: cfg.uciElo,
        skillLevel: cfg.skillLevel,
        multiPv: cfg.multiPv,
      });
      this.worker!.postMessage(`position fen ${fen}`);
      this.worker!.postMessage(`go depth ${cfg.depth} movetime ${cfg.clampedMs}`);
    });
  }

  public terminate(): void {
    this.searchEpoch += 1;
    this.cancelIdleTimer();
    if (this.pendingTimeout !== null) {
      window.clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    this.activeSearch = false;
    this.pendingStops = 0;
    this.resetCachedOptions();
    const readyList = this.readyResolvers.splice(0);
    for (const fn of readyList) fn();
    this.pendingResolve = null;
    this.pendingAnalysisResolve = null;
    this.pvCandidates.clear();
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.initPromise = null;
  }
}

export const stockfishBridge = new StockfishBridge();
