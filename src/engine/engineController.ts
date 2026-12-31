import { Chess, type Move } from "chess.js";
import { type TimeControlId } from "@/lib/timeControls";
import { computeHumanThinkDelayMs, type AiPaceMode } from "./humanPacing";
import { stockfishBridge } from "./stockfishBridge";

function getBeginnerMoveProbability(targetElo: number): number {
  if (targetElo <= 250) return 0.62;
  if (targetElo <= 350) return 0.50;
  if (targetElo <= 500) return 0.34;
  if (targetElo <= 650) return 0.20;
  if (targetElo <= 850) return 0.10;
  return 0;
}

const PIECE_WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** True when the move leaves the moved rook or queen where it can simply be taken for profit. */
function hangsMajorPiece(chess: Chess, m: Move): boolean {
  const piece = m.promotion ?? m.piece;
  if (piece !== "q" && piece !== "r") return false;
  if (m.captured && PIECE_WORTH[m.captured] >= PIECE_WORTH[piece]) return false;
  chess.move(m.san);
  const replies = chess.moves({ verbose: true }).filter((r) => r.to === m.to);
  const defended = chess.attackers(m.to, m.color).length > 0;
  chess.undo();
  return replies.some((r) => !defended || PIECE_WORTH[r.piece] < PIECE_WORTH[piece]);
}

function pickBeginnerHumanMove(
  chess: Chess,
  legal: Move[],
  targetElo: number
): { from: string; to: string; promotion?: string } | null {
  if (legal.length === 0) return null;

  // Avoid random under-promotions unless an under-promotion delivers mate-in-1
  let sensible = legal.filter((m) => !m.promotion || m.promotion === "q" || m.san.includes("#"));
  // Beginners do blunder, but they rarely put a queen or rook where it is simply free
  if (Math.random() < 0.8) {
    const safe = sensible.filter((m) => !hangsMajorPiece(chess, m));
    if (safe.length > 0) sensible = safe;
  }
  const candidateLegal = sensible.length > 0 ? sensible : legal;

  // Chance to spot mate-in-1 scales with rating (~45% at 350, higher as ladder climbs)
  const mateMove = candidateLegal.find((m) => m.san.includes("#"));
  if (mateMove && (targetElo >= 600 || Math.random() < (targetElo <= 350 ? 0.45 : 0.65))) {
    return { from: mateMove.from, to: mateMove.to, promotion: mateMove.promotion };
  }

  // Prefer natural beginner moves: simple pawn pushes, developing pieces, occasional captures; avoid unnecessary king walks
  const nonKing = candidateLegal.filter((m) => m.piece !== "k");
  const pool = nonKing.length > 0 ? nonKing : candidateLegal;
  const captures = pool.filter((m) => Boolean(m.captured));
  const pawnsAndMinors = pool.filter((m) => m.piece === "p" || m.piece === "n" || m.piece === "b");

  const roll = Math.random();
  let chosenPool = pool;
  if (captures.length > 0 && roll < 0.32) {
    chosenPool = captures;
  } else if (pawnsAndMinors.length > 0 && roll < 0.78) {
    chosenPool = pawnsAndMinors;
  }

  const pick = chosenPool[Math.floor(Math.random() * chosenPool.length)] ?? candidateLegal[0];
  return { from: pick.from, to: pick.to, promotion: pick.promotion };
}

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
      try {
        const worker = new Worker(
          new URL("./chessAIWorker.ts", import.meta.url)
        );
        worker.onerror = () => {
          try {
            worker.terminate();
          } catch {
            // ignore terminate error
          }
          if (this.fallbackWorker === worker) {
            this.fallbackWorker = null;
          }
        };
        this.fallbackWorker = worker;
      } catch {
        this.fallbackWorker = null;
        return null;
      }
    }
    return this.fallbackWorker;
  }

  private queryAlphaBeta(
    fen: string,
    historySan: string[],
    targetElo: number,
    timeBudgetMs: number,
    signal?: AbortSignal
  ): Promise<{ from: string; to: string; promotion?: string } | null> {
    if (signal?.aborted) return Promise.resolve(null);
    const worker = this.getFallbackWorker();
    if (!worker) return Promise.resolve(null);
    const id = `ab-${++this.reqCounter}`;

    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        window.clearTimeout(timer);
        worker.removeEventListener("message", handler);
        worker.removeEventListener("error", onError);
        signal?.removeEventListener("abort", onAbort);
      };
      const finish = (value: { from: string; to: string; promotion?: string } | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      const timer = window.setTimeout(() => finish(null), timeBudgetMs + 1500);
      const onError = () => finish(null);
      const onAbort = () => finish(null);

      const handler = (ev: MessageEvent<{ id: string; from: string; to: string; promotion?: string }>) => {
        if (ev.data?.id !== id) return;
        if (!ev.data.from || !ev.data.to) {
          finish(null);
          return;
        }
        finish({
          from: ev.data.from,
          to: ev.data.to,
          promotion: ev.data.promotion,
        });
      };

      worker.addEventListener("message", handler);
      worker.addEventListener("error", onError);
      signal?.addEventListener("abort", onAbort, { once: true });
      worker.postMessage({ id, fen, historySan, targetElo, timeBudgetMs });
    });
  }

  public warmup(): void {
    stockfishBridge.ensureReady().catch(() => {});
  }

  public newGame(): void {
    stockfishBridge.newGame();
  }

  public releaseIdle(): void {
    stockfishBridge.releaseWhenIdle();
  }

  public async chooseMove(params: {
    fen: string;
    historySan: string[];
    targetElo: number;
    aiRemainingMs: number;
    timeControl?: TimeControlId;
    pace?: AiPaceMode;
    signal?: AbortSignal;
  }): Promise<EngineMoveResult | null> {
    const { fen, historySan, targetElo, aiRemainingMs, timeControl, pace, signal } = params;
    if (signal?.aborted) return null;
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    if (legal.length === 0) return null;

    const targetDelayMs = computeHumanThinkDelayMs({
      ply: historySan.length,
      legalMoveCount: legal.length,
      aiRemainingMs,
      isCaptureOrCheck: chess.inCheck() || legal.some((m) => Boolean(m.captured)),
      isForced: legal.length === 1,
      targetElo,
      timeControl,
      pace,
    });

    const startTime = performance.now();
    const searchBudget = Math.max(200, Math.min(900, Math.round(aiRemainingMs < 12000 ? 220 : 650)));

    let chosen: { from: string; to: string; promotion?: string } | null = null;
    let engineUsed: EngineMoveResult["engineUsed"] = "alphabeta";

    const onAbort = () => {
      stockfishBridge.stopSearch();
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      // For ultra-low beginner AI ladder ratings (<= 850), blend realistic human beginner moves
      // so a 350 bot genuinely plays like a 350 beginner rather than a Stockfish engine.
      const beginnerProb = getBeginnerMoveProbability(targetElo);
      if (beginnerProb > 0 && Math.random() < beginnerProb) {
        const bm = pickBeginnerHumanMove(chess, legal, targetElo);
        if (bm) {
          chosen = bm;
          engineUsed = "fallback";
          if (!stockfishBridge.isReady()) {
            void stockfishBridge.ensureReady().catch(() => {});
          }
        }
      }

      // Try Stockfish WASM first (calibrated by Skill Level, depth & MultiPV)
      if (!chosen) {
        try {
          const sf = await stockfishBridge.findMove(fen, targetElo, searchBudget);
          if (sf && legal.some((m) => m.from === sf.from && m.to === sf.to)) {
            chosen = sf;
            engineUsed = "stockfish";
          }
        } catch {
          chosen = null;
        }
      }

      if (signal?.aborted) return null;

      // Seamless fallback to built-in TypeScript Alpha-Beta + Quiescence + PST Web Worker
      if (!chosen) {
        const ab = await this.queryAlphaBeta(fen, historySan, targetElo, searchBudget, signal);
        if (ab && legal.some((m) => m.from === ab.from && m.to === ab.to)) {
          chosen = ab;
          engineUsed = "alphabeta";
        }
      }

      if (signal?.aborted) return null;

      // Final safety guarantee: pick highest-material capture or first sound legal move (never random under-promotion)
      if (!chosen) {
        const safeLegal = legal.filter((x) => !x.promotion || x.promotion === "q");
        const fallbackPool = safeLegal.length > 0 ? safeLegal : legal;
        const m =
          legal.find((x) => x.san.includes("#")) ??
          fallbackPool.find((x) => Boolean(x.captured)) ??
          fallbackPool[0];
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
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  public dispose(): void {
    stockfishBridge.terminate();
    this.fallbackWorker?.terminate();
    this.fallbackWorker = null;
  }
}

export const engineController = new EngineController();
