// Stockfish WASM Web Worker bridge.
// Loads exact versioned filename from /stockfish/manifest.json written by scripts/copy-stockfish.mjs.

export interface StockfishResult {
  from: string;
  to: string;
  promotion?: string;
}

class StockfishBridge {
  private worker: Worker | null = null;
  private ready = false;
  private initPromise: Promise<boolean> | null = null;
  private failed = false;
  private pendingResolve: ((res: StockfishResult | null) => void) | null = null;
  private pendingTimeout: number | null = null;

  public async ensureReady(): Promise<boolean> {
    if (this.failed) return false;
    if (this.ready && this.worker) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.boot();
    return this.initPromise;
  }

  private async boot(): Promise<boolean> {
    if (typeof window === "undefined" || typeof Worker === "undefined") {
      this.failed = true;
      return false;
    }

    try {
      const resp = await fetch("/stockfish/manifest.json", { cache: "no-store" });
      if (!resp.ok) {
        this.failed = true;
        return false;
      }
      const manifest = (await resp.json()) as { available?: boolean; entry?: string | null };
      if (!manifest.available || !manifest.entry) {
        this.failed = true;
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
        }, 4500);

        worker.onerror = () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(false);
          }
        };

        worker.onmessage = (ev: MessageEvent<string>) => {
          const line = typeof ev.data === "string" ? ev.data : "";
          if (line.includes("uciok")) {
            worker.postMessage("isready");
          } else if (line.includes("readyok") && !settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve(true);
          } else if (line.startsWith("bestmove")) {
            this.handleBestMove(line);
          }
        };

        worker.postMessage("uci");
      });

      if (!isReady) {
        worker.terminate();
        this.worker = null;
        this.failed = true;
        return false;
      }

      this.ready = true;
      return true;
    } catch {
      this.failed = true;
      return false;
    }
  }

  private handleBestMove(line: string) {
    if (this.pendingTimeout !== null) {
      window.clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    if (!resolve) return;

    const parts = line.trim().split(/\s+/);
    const uci = parts[1];
    if (!uci || uci === "(none)" || uci.length < 4) {
      resolve(null);
      return;
    }
    resolve({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
  }

  public async findMove(
    fen: string,
    targetElo: number,
    moveTimeMs: number
  ): Promise<StockfishResult | null> {
    const ok = await this.ensureReady();
    if (!ok || !this.worker) return null;

    // Cancel any stale search
    if (this.pendingResolve) {
      this.worker.postMessage("stop");
      this.pendingResolve(null);
      this.pendingResolve = null;
    }

    // Calibrate Stockfish Skill Level (0..20) & depth to match opponent rating
    const skillLevel = Math.max(1, Math.min(18, Math.round((targetElo - 750) / 70)));
    const depth = targetElo >= 1650 ? 11 : targetElo >= 1350 ? 8 : targetElo >= 1100 ? 6 : 4;
    const clampedMs = Math.max(150, Math.min(1400, Math.round(moveTimeMs)));

    return new Promise((resolve) => {
      this.pendingResolve = resolve;
      this.pendingTimeout = window.setTimeout(() => {
        if (this.pendingResolve) {
          this.worker?.postMessage("stop");
          const r = this.pendingResolve;
          this.pendingResolve = null;
          r(null);
        }
      }, clampedMs + 2200);

      this.worker!.postMessage(`setoption name Skill Level value ${skillLevel}`);
      this.worker!.postMessage(`position fen ${fen}`);
      this.worker!.postMessage(`go depth ${depth} movetime ${clampedMs}`);
    });
  }

  public terminate(): void {
    if (this.pendingTimeout !== null) {
      window.clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
    this.pendingResolve = null;
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    this.initPromise = null;
  }
}

export const stockfishBridge = new StockfishBridge();
