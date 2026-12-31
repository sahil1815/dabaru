// Shared fair-play rules used by the match recorder and the live-room API.
import { Chess } from "chess.js";
import type { MatchOutcome } from "@/lib/elo";

export const TIMEOUT_DRAW_REASON = "Timeout vs Lone King";

/** Rated games allowed per 24h between the same two players, before extra games stop moving ratings. */
export const RATED_PAIR_LIMIT_PER_DAY = { friend: 5, queue: 20 } as const;

/** True when a side has only its king left, so it can never win, even on time. */
export function hasLoneKing(fen: string, color: "w" | "b"): boolean {
  const placement = fen.split(" ")[0] ?? "";
  return color === "w" ? !/[QRBNP]/.test(placement) : !/[qrbnp]/.test(placement);
}

/** Result when `flaggedColor` runs out of time in the given position. */
export function resolveTimeout(
  fen: string,
  flaggedColor: "w" | "b"
): { winnerColor: "w" | "b" | "d"; reason: string } {
  const opponent = flaggedColor === "w" ? "b" : "w";
  return hasLoneKing(fen, opponent)
    ? { winnerColor: "d", reason: TIMEOUT_DRAW_REASON }
    : { winnerColor: opponent, reason: "Timeout (Flagged)" };
}

/** Replays stored coordinate moves from the start; null when any move is illegal. */
export function replayCoordinateMoves(
  moves: ReadonlyArray<{ from: string; to: string; promotion?: string }>
): { movesSan: string; fen: string } | null {
  const chess = new Chess();
  try {
    for (const m of moves) {
      chess.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
    }
  } catch {
    return null;
  }
  return { movesSan: chess.history().join(" "), fen: chess.fen() };
}

export type AiResultCheck =
  | { valid: true; movesCount: number; finalFen: string; isTimeoutWin: boolean }
  | { valid: false; error: string };

/**
 * AI games run in the browser, so the claimed result is checked against the full move list.
 * The bot never resigns: a player can only win by checkmate or when the bot runs out of time.
 */
export function verifyAiResult(
  outcome: MatchOutcome,
  reason: string,
  playerColor: "w" | "b" | null,
  movesSan: string | null
): AiResultCheck {
  const tokens = (movesSan ?? "").split(/\s+/).filter(Boolean);
  const chess = new Chess();
  try {
    for (const san of tokens) chess.move(san);
  } catch {
    return { valid: false, error: "Invalid AI match move history." };
  }

  const isTimeout = /timeout|flag/i.test(reason);
  let isTimeoutWin = false;

  if (chess.isCheckmate()) {
    const winner = chess.turn() === "w" ? "b" : "w";
    if (!playerColor || outcome !== (winner === playerColor ? "win" : "loss")) {
      return { valid: false, error: "Claimed outcome does not match checkmate result." };
    }
  } else if (chess.isDraw() || chess.isThreefoldRepetition()) {
    if (outcome !== "draw") {
      return { valid: false, error: "Claimed outcome does not match a drawn position." };
    }
  } else if (outcome === "win") {
    if (
      tokens.length < 2 ||
      !playerColor ||
      !isTimeout ||
      chess.turn() === playerColor ||
      hasLoneKing(chess.fen(), playerColor)
    ) {
      return { valid: false, error: "Claimed win does not match move history." };
    }
    isTimeoutWin = true;
  } else if (outcome === "draw") {
    if (!isTimeout || resolveTimeout(chess.fen(), chess.turn()).winnerColor !== "d") {
      return { valid: false, error: "Claimed draw does not match move history." };
    }
  }

  return { valid: true, movesCount: tokens.length, finalFen: chess.fen(), isTimeoutWin };
}
