import { Chess } from "chess.js";
import { computeHumanThinkDelayMs } from "./humanPacing";
import { stockfishBridge } from "./stockfishBridge";

export interface EngineMoveResult {
  from: string;
  to: string;
  promotion?: string;
  engineUsed: "stockfish" | "alphabeta" | "fallback";
  thinkMs: number;
}

class EngineController {
  private fallbackWorker: Worker | null = null;
  private reqCounter = 0;

  private getFallbackWorker(): Worker | null {
    if (typeof window === "undefined" || typeof Worker === "undefined") return null;
    if (!this.fallbackWorker) {
      this.fallbackWorker = new Worker(
        new URL("./chessAIWorker.ts", import.meta.url)
      );
    }
    return this.fallbackWorker;
  }

  private queryAlphaBeta(
    fen: string,
    historySan: string[],
    targetElo: number,
    timeBudgetMs: number
  ): Promise<{ from: string; to: string; promotion?: string } | null> {
    const worker = this.getFallbackWorker();
    if (!worker) return Promise.resolve(null);
    const id = `ab-${++this.reqCounter}`;

    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        worker.removeEventListener("message", handler);
        resolve(null);
      }, timeBudgetMs + 1500);

      const handler = (ev: MessageEvent<{ id: string; from: string; to: string; promotion?: string }>) => {
        if (ev.data?.id !== id) return;
        window.clearTimeout(timer);
        worker.removeEventListener("message", handler);
        if (!ev.data.from || !ev.data.to) {
          resolve(null);
          return;
        }
        resolve({
          from: ev.data.from,
          to: ev.data.to,
          promotion: ev.data.promotion,
        });
      };

      worker.addEventListener("message", handler);
      worker.postMessage({ id, fen, historySan, targetElo, timeBudgetMs });
    });
  }

  public warmup(): void {
    stockfishBridge.ensureReady().catch(() => {});
    try {
      this.getFallbackWorker();
    } catch {
      // ignore
    }
  }

  public async chooseMove(params: {
    fen: string;
    historySan: string[];
    targetElo: number;
    aiRemainingMs: number;
    signal?: AbortSignal;
  }): Promise<EngineMoveResult | null> {
    const { fen, historySan, targetElo, aiRemainingMs, signal } = params;
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    if (legal.length === 0) return null;

    const targetDelayMs = computeHumanThinkDelayMs({
      ply: historySan.length,
      legalMoveCount: legal.length,
      aiRemainingMs,
      isCaptureOrCheck: chess.inCheck() || legal.some((m) => Boolean(m.captured)),
      isForced: legal.length === 1,
    });

    const startTime = performance.now();
    const searchBudget = Math.max(200, Math.min(900, Math.round(aiRemainingMs < 12000 ? 220 : 650)));

    let chosen: { from: string; to: string; promotion?: string } | null = null;
    let engineUsed: EngineMoveResult["engineUsed"] = "alphabeta";

    // Try Stockfish WASM first (calibrated by Skill Level & depth)
    try {
      const sf = await stockfishBridge.findMove(fen, targetElo, searchBudget);
      if (sf && legal.some((m) => m.from === sf.from && m.to === sf.to)) {
        chosen = sf;
        engineUsed = "stockfish";
      }
    } catch {
      chosen = null;
    }

    if (signal?.aborted) return null;

    // Seamless fallback to built-in TypeScript Alpha-Beta + Quiescence + PST Web Worker
    if (!chosen) {
      const ab = await this.queryAlphaBeta(fen, historySan, targetElo, searchBudget);
      if (ab && legal.some((m) => m.from === ab.from && m.to === ab.to)) {
        chosen = ab;
        engineUsed = "alphabeta";
      }
    }

    if (signal?.aborted) return null;

    // Final safety guarantee: pick highest-material capture or first sound legal move
    if (!chosen) {
      const m = legal.find((x) => x.san.includes("#")) ?? legal.find((x) => Boolean(x.captured)) ?? legal[0];
      chosen = { from: m.from, to: m.to, promotion: m.promotion };
      engineUsed = "fallback";
    }

    // Apply human-like pacing delay so moves feel natural
    const elapsed = performance.now() - startTime;
    const waitMs = Math.max(0, targetDelayMs - elapsed);
    if (waitMs > 20) {
      await new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, waitMs);
        signal?.addEventListener(
          "abort",
          () => {
            window.clearTimeout(t);
            resolve();
          },
          { once: true }
        );
      });
    }

    if (signal?.aborted) return null;

    return {
      ...chosen,
      engineUsed,
      thinkMs: Math.round(performance.now() - startTime),
    };
  }

  public dispose(): void {
    stockfishBridge.terminate();
    this.fallbackWorker?.terminate();
    this.fallbackWorker = null;
  }
}

export const engineController = new EngineController();
