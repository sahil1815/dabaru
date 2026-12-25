import { Chess, type Color, type Square } from "chess.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

function toSquare(fileIdx: number, rankIdx: number): Square | null {
  if (fileIdx < 0 || fileIdx > 7 || rankIdx < 0 || rankIdx > 7) return null;
  return `${FILES[fileIdx]}${rankIdx + 1}` as Square;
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

  const piece = chess.get(from);
  if (!piece || piece.color !== playerColor) return [];

  const fileIdx = from.charCodeAt(0) - 97; // a=0..h=7
  const rankIdx = parseInt(from[1], 10) - 1; // 1=0..8=7
  const targets = new Set<Square>();

  const add = (f: number, r: number) => {
    const sq = toSquare(f, r);
    if (sq && sq !== from) targets.add(sq);
  };

  const addRay = (df: number, dr: number) => {
    for (let step = 1; step < 8; step++) {
      const f = fileIdx + df * step;
      const r = rankIdx + dr * step;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      add(f, r);
    }
  };

  switch (piece.type) {
    case "p": {
      const dir = playerColor === "w" ? 1 : -1;
      const startRank = playerColor === "w" ? 1 : 6;
      add(fileIdx, rankIdx + dir);
      if (rankIdx === startRank) {
        add(fileIdx, rankIdx + dir * 2);
      }
      add(fileIdx - 1, rankIdx + dir);
      add(fileIdx + 1, rankIdx + dir);
      break;
    }

    case "n": {
      const jumps: Array<[number, number]> = [
        [-2, -1], [-2, 1], [-1, -2], [-1, 2],
        [1, -2], [1, 2], [2, -1], [2, 1],
      ];
      for (const [df, dr] of jumps) {
        add(fileIdx + df, rankIdx + dr);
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
          if (df !== 0 || dr !== 0) add(fileIdx + df, rankIdx + dr);
        }
      }
      if (playerColor === "w" && from === "e1") {
        targets.add("g1");
        targets.add("c1");
      } else if (playerColor === "b" && from === "e8") {
        targets.add("g8");
        targets.add("c8");
      }
      break;
    }
  }

  return Array.from(targets);
}
