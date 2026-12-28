import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

export const MAX_PREMOVES = 8;
export const PREMOVES_ENABLED_KEY = "dabaru_premoves_enabled_v1";

export function readPremovesEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(PREMOVES_ENABLED_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writePremovesEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREMOVES_ENABLED_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

export interface PremoveItem {
  from: Square;
  to: Square;
  promotion?: Exclude<PieceSymbol, "k" | "p">;
}

export type VirtualBoardCell = { type: PieceSymbol; color: Color } | null;

function toSquare(fileIdx: number, chessRank: number): Square | null {
  if (fileIdx < 0 || fileIdx > 7 || chessRank < 0 || chessRank > 7) return null;
  return `${FILES[fileIdx]}${chessRank + 1}` as Square;
}

/**
 * Converts algebraic square ("a8".."h1") to `chess.board()` coordinates
 * where `rankIdx = 0` is rank 8 and `rankIdx = 7` is rank 1.
 */
function squareToBoardCoords(sq: Square): { rankIdx: number; fileIdx: number } {
  const fileIdx = sq.charCodeAt(0) - 97; // a=0..h=7
  const rankIdx = 8 - parseInt(sq[1], 10); // 8=0..1=7
  return { rankIdx, fileIdx };
}

/**
 * Projects a sequence of queued premoves onto a cloned `chess.board()` grid
 * so subsequent premoves can be selected/dragged from their future positions.
 * Handles virtual castling rook transfer and virtual pawn promotion.
 */
export function applyPremovesToBoard(
  baseBoard: Array<Array<{ type: PieceSymbol; color: Color } | null>>,
  premoves: PremoveItem[]
): VirtualBoardCell[][] {
  const grid: VirtualBoardCell[][] = baseBoard.map((row) =>
    row.map((cell) => (cell ? { type: cell.type, color: cell.color } : null))
  );

  for (const pm of premoves) {
    const f = squareToBoardCoords(pm.from);
    const t = squareToBoardCoords(pm.to);
    const src = grid[f.rankIdx]?.[f.fileIdx];
    if (!src) continue;

    // Virtual castling rook transfer
    if (src.type === "k") {
      if (src.color === "w" && pm.from === "e1" && pm.to === "g1") {
        const rook = grid[7][7];
        if (rook && rook.color === "w" && rook.type === "r") {
          grid[7][5] = rook;
          grid[7][7] = null;
        }
      } else if (src.color === "w" && pm.from === "e1" && pm.to === "c1") {
        const rook = grid[7][0];
        if (rook && rook.color === "w" && rook.type === "r") {
          grid[7][3] = rook;
          grid[7][0] = null;
        }
      } else if (src.color === "b" && pm.from === "e8" && pm.to === "g8") {
        const rook = grid[0][7];
        if (rook && rook.color === "b" && rook.type === "r") {
          grid[0][5] = rook;
          grid[0][7] = null;
        }
      } else if (src.color === "b" && pm.from === "e8" && pm.to === "c8") {
        const rook = grid[0][0];
        if (rook && rook.color === "b" && rook.type === "r") {
          grid[0][3] = rook;
          grid[0][0] = null;
        }
      }
    }

    // Virtual pawn promotion
    const isPromotion =
      src.type === "p" &&
      ((src.color === "w" && pm.to[1] === "8") || (src.color === "b" && pm.to[1] === "1"));

    const movedPiece: { type: PieceSymbol; color: Color } = isPromotion
      ? { type: pm.promotion ?? "q", color: src.color }
      : { type: src.type, color: src.color };

    grid[f.rankIdx][f.fileIdx] = null;
    grid[t.rankIdx][t.fileIdx] = movedPiece;
  }

  return grid;
}

/**
 * Computes all geometrically valid Chess.com-style premove destination squares
 * from a virtual or real `chess.board()` grid (ignoring intervening blockers
 * and checks, allowing premove recaptures onto any square except `from`).
 */
export function getPremoveTargetsFromBoard(
  board: VirtualBoardCell[][],
  from: Square,
  playerColor: Color,
  fenOrCastling?: string
): Square[] {
  const { rankIdx, fileIdx } = squareToBoardCoords(from);
  const piece = board[rankIdx]?.[fileIdx];
  if (!piece || piece.color !== playerColor) return [];

  let castlingRights = "KQkq";
  if (fenOrCastling !== undefined) {
    const trimmed = fenOrCastling.trim();
    const parts = trimmed.split(/\s+/);
    const field = parts.length >= 3 ? parts[2] : trimmed;
    castlingRights = field === "-" ? "" : field;
  }

  const chessRank = 7 - rankIdx; // 0=rank 1..7=rank 8
  const targets = new Set<Square>();

  const add = (f: number, r: number) => {
    const sq = toSquare(f, r);
    if (sq && sq !== from) targets.add(sq);
  };

  const addRay = (df: number, dr: number) => {
    for (let step = 1; step < 8; step++) {
      const f = fileIdx + df * step;
      const r = chessRank + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      add(f, r);
    }
  };

  switch (piece.type) {
    case "p": {
      const dir = playerColor === "w" ? 1 : -1;
      const startRank = playerColor === "w" ? 1 : 6;
      add(fileIdx, chessRank + dir);
      if (chessRank === startRank) {
        add(fileIdx, chessRank + dir * 2);
      }
      add(fileIdx - 1, chessRank + dir);
      add(fileIdx + 1, chessRank + dir);
      break;
    }

    case "n": {
      const jumps: Array<[number, number]> = [
        [-2, -1], [-2, 1], [-1, -2], [-1, 2],
        [1, -2], [1, 2], [2, -1], [2, 1],
      ];
      for (const [df, dr] of jumps) {
        add(fileIdx + df, chessRank + dr);
      }
      break;
    }

    case "b": {
      addRay(1, 1);
      addRay(1, -1);
      addRay(-1, 1);
      addRay(-1, -1);
      break;
    }

    case "r": {
      addRay(1, 0);
      addRay(-1, 0);
      addRay(0, 1);
      addRay(0, -1);
      break;
    }

    case "q": {
      addRay(1, 0);
      addRay(-1, 0);
      addRay(0, 1);
      addRay(0, -1);
      addRay(1, 1);
      addRay(1, -1);
      addRay(-1, 1);
      addRay(-1, -1);
      break;
    }

    case "k": {
      for (let df = -1; df <= 1; df++) {
        for (let dr = -1; dr <= 1; dr++) {
          if (df !== 0 || dr !== 0) add(fileIdx + df, chessRank + dr);
        }
      }
      if (playerColor === "w" && from === "e1") {
        if (castlingRights.includes("K")) targets.add("g1");
        if (castlingRights.includes("Q")) targets.add("c1");
      } else if (playerColor === "b" && from === "e8") {
        if (castlingRights.includes("k")) targets.add("g8");
        if (castlingRights.includes("q")) targets.add("c8");
      }
      break;
    }
  }

  return Array.from(targets);
}

/**
 * Computes all geometrically valid Chess.com-style premove destination squares
 * for a player's own piece (ignoring intervening blockers and checks, allowing
 * premove recaptures onto any square except `from`).
 */
export function getPremoveTargets(fen: string, from: Square, playerColor: Color): Square[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }
  return getPremoveTargetsFromBoard(chess.board(), from, playerColor, fen);
}
