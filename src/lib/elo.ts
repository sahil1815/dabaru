import { Chess, type PieceSymbol, type Color } from "chess.js";

export type MatchOutcome = "win" | "loss" | "draw";

export function calculatePersonalEloDelta(
  playerElo: number,
  opponentElo: number,
  outcome: MatchOutcome,
  kFactor = 32
): number {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const actual = outcome === "win" ? 1 : outcome === "draw" ? 0.5 : 0;
  return Math.round(kFactor * (actual - expected));
}

// Zilla war impact — slightly amplified so every win visibly pushes the player's district up
export function calculateZillaEloDelta(
  playerZillaElo: number,
  rivalZillaElo: number,
  outcome: MatchOutcome,
  winStreak = 0
): number {
  const expected = 1 / (1 + Math.pow(10, (rivalZillaElo - playerZillaElo) / 400));
  if (outcome === "win") {
    const base = Math.round(18 * (1 - expected));
    const streakBonus = winStreak >= 3 ? Math.min(4, winStreak - 1) : 0;
    return Math.max(8, Math.min(20, base + 4 + streakBonus));
  }
  if (outcome === "loss") {
    const base = Math.round(14 * expected);
    return -Math.max(5, Math.min(14, base + 2));
  }
  // Draw gives a small adjustment based on ELO gap
  return Math.round((0.5 - expected) * 6);
}

export const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const STARTING_COUNTS: Record<Exclude<PieceSymbol, "k">, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const DISPLAY_ORDER: Array<Exclude<PieceSymbol, "k">> = ["q", "r", "b", "n", "p"];

export interface CapturedSummary {
  /** Pieces captured BY White (i.e. missing Black pieces) */
  byWhite: Array<Exclude<PieceSymbol, "k">>;
  /** Pieces captured BY Black (i.e. missing White pieces) */
  byBlack: Array<Exclude<PieceSymbol, "k">>;
  /** Positive means White is ahead in material; negative means Black is ahead */
  whiteAdvantage: number;
  whiteMaterial: number;
  blackMaterial: number;
}

export function computeCapturedMaterial(fen: string): CapturedSummary {
  const chess = new Chess(fen);
  const board = chess.board();
  const counts: Record<Color, Record<Exclude<PieceSymbol, "k">, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  for (const row of board) {
    for (const sq of row) {
      if (sq && sq.type !== "k") {
        counts[sq.color][sq.type] += 1;
      }
    }
  }

  const byWhite: Array<Exclude<PieceSymbol, "k">> = [];
  const byBlack: Array<Exclude<PieceSymbol, "k">> = [];
  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const piece of DISPLAY_ORDER) {
    whiteMaterial += counts.w[piece] * PIECE_VALUES[piece];
    blackMaterial += counts.b[piece] * PIECE_VALUES[piece];

    const missingBlack = Math.max(0, STARTING_COUNTS[piece] - counts.b[piece]);
    const missingWhite = Math.max(0, STARTING_COUNTS[piece] - counts.w[piece]);

    for (let i = 0; i < missingBlack; i++) byWhite.push(piece);
    for (let i = 0; i < missingWhite; i++) byBlack.push(piece);
  }

  return {
    byWhite,
    byBlack,
    whiteAdvantage: whiteMaterial - blackMaterial,
    whiteMaterial,
    blackMaterial,
  };
}
