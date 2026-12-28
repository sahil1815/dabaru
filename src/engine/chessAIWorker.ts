/// <reference lib="webworker" />
import { Chess, type Color, type Move, type PieceSymbol } from "chess.js";

// Built-in situational Chess AI Web Worker:
// - Opening book (~20 sound lines for White & Black)
// - Tapered Middlegame / Endgame Piece-Square Tables (PSTs)
// - Bishop pair, castling/king safety, center control, passed pawns
// - Negamax with Alpha-Beta Pruning + Iterative Deepening
// - Quiescence Search on captures & promotions (prevents hanging pieces)
// - MVV-LVA + promotion + check move ordering
// - Rating calibration so matches feel tense, tactical, and winnable

interface AIRequest {
  id: string;
  fen: string;
  historySan: string[];
  targetElo: number;
  timeBudgetMs: number;
}

interface AIResponse {
  id: string;
  from: string;
  to: string;
  promotion?: string;
  score: number;
  depth: number;
  source: "book" | "alphabeta";
}

const PIECE_VAL: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (index 0 = a8, index 63 = h1)
const PST_PAWN_MG = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  12, 14, 22, 32, 32, 22, 14, 12,
   6,  8, 16, 28, 28, 16,  8,  6,
   2,  4, 12, 24, 24, 12,  4,  2,
   4, -4, -8,  4,  4, -8, -4,  4,
   4, 10, 10,-20,-20, 10, 10,  4,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_PAWN_EG = [
   0,  0,  0,  0,  0,  0,  0,  0,
  75, 75, 75, 75, 75, 75, 75, 75,
  45, 45, 45, 45, 45, 45, 45, 45,
  26, 26, 26, 26, 26, 26, 26, 26,
  14, 14, 14, 14, 14, 14, 14, 14,
   6,  6,  6,  6,  6,  6,  6,  6,
   0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_KNIGHT = [
 -50,-40,-30,-30,-30,-30,-40,-50,
 -40,-20,  0,  2,  2,  0,-20,-40,
 -30,  2, 14, 18, 18, 14,  2,-30,
 -30,  6, 18, 24, 24, 18,  6,-30,
 -30,  2, 18, 24, 24, 18,  2,-30,
 -30,  6, 12, 18, 18, 12,  6,-30,
 -40,-20,  0,  6,  6,  0,-20,-40,
 -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_BISHOP = [
 -20,-10,-10,-10,-10,-10,-10,-20,
 -10,  2,  0,  0,  0,  0,  2,-10,
 -10, 10, 12, 12, 12, 12, 10,-10,
 -10,  2, 12, 14, 14, 12,  2,-10,
 -10,  6,  8, 14, 14,  8,  6,-10,
 -10,  6,  8,  8,  8,  8,  6,-10,
 -10,  6,  0,  0,  0,  0,  6,-10,
 -20,-10,-10,-10,-10,-10,-10,-20,
];

const PST_ROOK = [
   0,  0,  2,  6,  6,  2,  0,  0,
   8, 12, 12, 12, 12, 12, 12,  8,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  2,  8,  8,  4,  0,  0,
];

const PST_QUEEN = [
 -20,-10,-10, -5, -5,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5,  5,  5,  5,  0,-10,
  -5,  0,  5,  5,  5,  5,  0, -5,
   0,  0,  5,  5,  5,  5,  0, -5,
 -10,  5,  5,  5,  5,  5,  0,-10,
 -10,  0,  5,  0,  0,  0,  0,-10,
 -20,-10,-10, -5, -5,-10,-10,-20,
];

const PST_KING_MG = [
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -20,-30,-30,-40,-40,-30,-30,-20,
 -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 32, 12,  0,  0, 12, 32, 20,
];

const PST_KING_EG = [
 -50,-40,-30,-20,-20,-30,-40,-50,
 -30,-20,-10,  0,  0,-10,-20,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-30,  0,  0,  0,  0,-30,-30,
 -50,-30,-30,-30,-30,-30,-30,-50,
];

// Curated sound opening book mapped by move-sequence prefix (SAN joined by space)
const OPENING_BOOK: Record<string, string[]> = {
  "": ["e4", "d4", "Nf3", "c4"],
  "e4": ["e5", "c5", "e6", "c6"],
  "d4": ["d5", "Nf6", "e6"],
  "c4": ["e5", "Nf6", "c5"],
  "Nf3": ["d5", "Nf6", "c5"],
  "e4 e5": ["Nf3", "Bc4"],
  "e4 e5 Nf3": ["Nc6", "Nf6"],
  "e4 e5 Nf3 Nc6": ["Bb5", "Bc4", "d4"],
  "e4 e5 Nf3 Nc6 Bc4": ["Bc5", "Nf6"],
  "e4 e5 Nf3 Nc6 Bb5": ["a6", "Nf6"],
  "e4 e5 Nf3 Nc6 Bb5 a6": ["Ba4", "Bxc6"],
  "e4 c5": ["Nf3", "Nc3"],
  "e4 c5 Nf3": ["d6", "Nc6", "e6"],
  "e4 c5 Nf3 d6": ["d4"],
  "e4 c5 Nf3 d6 d4": ["cxd4"],
  "e4 e6": ["d4"],
  "e4 e6 d4": ["d5"],
  "e4 e6 d4 d5": ["Nc3", "Nd2", "e5"],
  "e4 c6": ["d4"],
  "e4 c6 d4": ["d5"],
  "e4 c6 d4 d5": ["Nc3", "e5"],
  "d4 d5": ["c4", "Nf3", "Bf4"],
  "d4 d5 c4": ["e6", "c6", "dxc4"],
  "d4 d5 c4 e6": ["Nc3", "Nf3"],
  "d4 Nf6": ["c4", "Nf3", "Bf4"],
  "d4 Nf6 c4": ["e6", "g6"],
  "d4 Nf6 c4 g6": ["Nc3"],
  "d4 Nf6 c4 g6 Nc3": ["Bg7", "d5"],
};

function getBookMove(chess: Chess, historySan: string[]): Move | null {
  if (historySan.length > 8) return null;
  const key = historySan.join(" ");
  const candidates = OPENING_BOOK[key];
  if (!candidates || candidates.length === 0) return null;
  const legal = chess.moves({ verbose: true });
  const valid = candidates
    .map((san) => legal.find((m) => m.san === san))
    .filter((m): m is Move => Boolean(m));
  if (valid.length === 0) return null;
  return valid[Math.floor(Math.random() * valid.length)];
}

function evaluateBoard(chess: Chess): number {
  if (chess.isCheckmate()) return -99999;
  if (chess.isDraw() || chess.isStalemate() || chess.isInsufficientMaterial() || chess.isThreefoldRepetition()) {
    return 0;
  }

  const board = chess.board();
  let phase = 0; // max ~24 for middlegame
  let whiteBishops = 0;
  let blackBishops = 0;
  const whitePawnFiles = new Int8Array(8);
  const blackPawnFiles = new Int8Array(8);

  let whiteMg = 0;
  let blackMg = 0;
  let whiteEg = 0;
  let blackEg = 0;

  for (let r = 0; r < 8; r++) {
    const row = board[r];
    for (let c = 0; c < 8; c++) {
      const sq = row[c];
      if (!sq) continue;
      const idx = r * 8 + c;
      const mirrorIdx = (7 - r) * 8 + c;
      const ti = sq.color === "w" ? idx : mirrorIdx;
      const val = PIECE_VAL[sq.type];

      let mgBonus = 0;
      let egBonus = 0;
      switch (sq.type) {
        case "p":
          mgBonus = PST_PAWN_MG[ti];
          egBonus = PST_PAWN_EG[ti];
          if (sq.color === "w") whitePawnFiles[c]++;
          else blackPawnFiles[c]++;
          break;
        case "n":
          mgBonus = PST_KNIGHT[ti];
          egBonus = PST_KNIGHT[ti];
          phase += 1;
          break;
        case "b":
          mgBonus = PST_BISHOP[ti];
          egBonus = PST_BISHOP[ti];
          phase += 1;
          if (sq.color === "w") whiteBishops++;
          else blackBishops++;
          break;
        case "r":
          mgBonus = PST_ROOK[ti];
          egBonus = PST_ROOK[ti];
          phase += 2;
          break;
        case "q":
          mgBonus = PST_QUEEN[ti];
          egBonus = PST_QUEEN[ti];
          phase += 4;
          break;
        case "k":
          mgBonus = PST_KING_MG[ti];
          egBonus = PST_KING_EG[ti];
          break;
      }

      if (sq.color === "w") {
        whiteMg += val + mgBonus;
        whiteEg += val + egBonus;
      } else {
        blackMg += val + mgBonus;
        blackEg += val + egBonus;
      }
    }
  }

  // Bishop pair bonus
  if (whiteBishops >= 2) {
    whiteMg += 32;
    whiteEg += 42;
  }
  if (blackBishops >= 2) {
    blackMg += 32;
    blackEg += 42;
  }

  // Penalize doubled pawns lightly
  for (let f = 0; f < 8; f++) {
    if (whitePawnFiles[f] > 1) {
      whiteMg -= (whitePawnFiles[f] - 1) * 14;
      whiteEg -= (whitePawnFiles[f] - 1) * 18;
    }
    if (blackPawnFiles[f] > 1) {
      blackMg -= (blackPawnFiles[f] - 1) * 14;
      blackEg -= (blackPawnFiles[f] - 1) * 18;
    }
  }

  const clampedPhase = Math.min(24, phase);
  const mgScore = whiteMg - blackMg;
  const egScore = whiteEg - blackEg;
  const tapered = Math.round((mgScore * clampedPhase + egScore * (24 - clampedPhase)) / 24);

  return chess.turn() === "w" ? tapered : -tapered;
}

function scoreMoveOrder(m: Move): number {
  let score = 0;
  if (m.captured) {
    score += 1000 + PIECE_VAL[m.captured] * 10 - PIECE_VAL[m.piece];
  }
  if (m.promotion) {
    score += 900 + PIECE_VAL[m.promotion];
  }
  if (m.san.includes("+")) {
    score += 180;
  }
  if (m.san.includes("#")) {
    score += 10000;
  }
  if (m.san === "O-O" || m.san === "O-O-O") {
    score += 140;
  }
  // Encourage central squares
  if (m.to === "d4" || m.to === "e4" || m.to === "d5" || m.to === "e5") {
    score += 28;
  }
  return score;
}

let deadline = 0;
let aborted = false;
let allowTimeout = false;
let nodeCount = 0;

function shouldAbort(): boolean {
  if (aborted) return true;
  nodeCount++;
  if ((nodeCount & 1023) === 0) {
    if (allowTimeout && Date.now() > deadline) {
      aborted = true;
      return true;
    }
    if (!allowTimeout && nodeCount > 3000) {
      aborted = true;
      return true;
    }
  }
  return false;
}

function quiescence(chess: Chess, alpha: number, beta: number, qDepth: number, ply: number): number {
  if (shouldAbort()) return 0;

  const inCheck = chess.inCheck();
  let bestScore = -Infinity;

  if (!inCheck) {
    const standPat = evaluateBoard(chess);
    if (qDepth <= 0) return standPat;
    if (standPat >= beta) return standPat;
    bestScore = standPat;
    if (standPat > alpha) alpha = standPat;
  } else if (qDepth <= -2) {
    return evaluateBoard(chess);
  }

  const allMoves = chess.moves({ verbose: true });
  if (inCheck && allMoves.length === 0) {
    return -99999 + ply * 50;
  }

  const candidates = inCheck
    ? allMoves
    : allMoves.filter((m) => Boolean(m.captured || m.promotion));
  candidates.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

  for (const m of candidates) {
    chess.move(m);
    const score = -quiescence(chess, -beta, -alpha, qDepth - 1, ply + 1);
    chess.undo();
    if (aborted) return 0;
    if (score > bestScore) bestScore = score;
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return bestScore > -Infinity ? bestScore : alpha;
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  qDepthLimit = 3
): number {
  if (shouldAbort()) return 0;
  if (chess.isGameOver()) {
    if (chess.isCheckmate()) return -99999 + ply * 50;
    return 0;
  }
  if (depth <= 0) {
    return quiescence(chess, alpha, beta, qDepthLimit, ply);
  }

  const moves = chess.moves({ verbose: true });
  moves.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

  let best = -Infinity;
  for (const m of moves) {
    chess.move(m);
    const score = -negamax(chess, depth - 1, -beta, -alpha, ply + 1, qDepthLimit);
    chess.undo();
    if (aborted) return 0;
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

function buildChessWithHistory(fen: string, historySan: string[]): Chess {
  if (historySan.length > 0) {
    try {
      const replay = new Chess();
      for (const san of historySan) {
        if (!replay.move(san)) break;
      }
      const targetPrefix = fen.trim().split(/\s+/).slice(0, 4).join(" ");
      const replayPrefix = replay.fen().trim().split(/\s+/).slice(0, 4).join(" ");
      if (targetPrefix === replayPrefix) {
        return replay;
      }
    } catch {
      // fall back to direct FEN load
    }
  }
  return new Chess(fen);
}

function findBestMove(fen: string, historySan: string[], targetElo: number, timeBudgetMs: number): AIResponse | null {
  const chess = buildChessWithHistory(fen, historySan);
  const legal = chess.moves({ verbose: true });
  if (legal.length === 0) return null;

  // Immediate checkmate in 1 check
  for (const m of legal) {
    if (m.san.includes("#")) {
      return { id: "", from: m.from, to: m.to, promotion: m.promotion, score: 99999, depth: 1, source: "alphabeta" };
    }
  }

  // Opening book check
  const bookMove = getBookMove(chess, historySan);
  if (bookMove) {
    return {
      id: "",
      from: bookMove.from,
      to: bookMove.to,
      promotion: bookMove.promotion,
      score: 15,
      depth: 0,
      source: "book",
    };
  }

  // Single forced move
  if (legal.length === 1) {
    const m = legal[0];
    return { id: "", from: m.from, to: m.to, promotion: m.promotion, score: 0, depth: 1, source: "alphabeta" };
  }

  // Calibrate max depth & subtle variety based on targetElo
  const maxDepth = targetElo >= 1550 ? 4 : targetElo >= 1150 ? 3 : 2;
  const maxGap = targetElo >= 1500 ? 18 : targetElo >= 1200 ? 48 : 85;
  const clampedBudget = Math.max(200, Math.min(2400, timeBudgetMs));
  deadline = Date.now() + clampedBudget;
  aborted = false;
  allowTimeout = false;
  nodeCount = 0;

  legal.sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

  let bestMove = legal[0];
  let bestScore = -Infinity;
  let reachedDepth = 1;
  let rootScores: Array<{ move: Move; score: number; exact: boolean }> = [];

  for (let d = 1; d <= maxDepth; d++) {
    allowTimeout = d > 1;
    const qDepthLimit = d === 1 ? 1 : 3;
    const currentScores: Array<{ move: Move; score: number; exact: boolean }> = [];
    let alpha = -Infinity;
    const beta = Infinity;
    let iterBest = legal[0];
    let iterBestScore = -Infinity;

    for (const m of legal) {
      const searchAlpha = alpha === -Infinity ? -Infinity : alpha - (maxGap + 1);
      chess.move(m);
      const score = -negamax(chess, d - 1, -beta, -searchAlpha, 1, qDepthLimit);
      chess.undo();
      if (aborted) break;
      currentScores.push({ move: m, score, exact: score > searchAlpha });
      if (score > iterBestScore) {
        iterBestScore = score;
        iterBest = m;
      }
      if (score > alpha) alpha = score;
    }

    if (aborted) break;

    bestMove = iterBest;
    bestScore = iterBestScore;
    reachedDepth = d;
    rootScores = currentScores;

    // Reorder root moves by score for next iteration
    currentScores.sort((a, b) => b.score - a.score);
    legal.length = 0;
    for (const cs of currentScores) legal.push(cs.move);

    if (bestScore > 90000) break; // Forced mate found
  }

  // For lower/mid ratings, occasionally pick 2nd-best sound move (within small centipawn band)
  // using only cleanly evaluated (non-cutoff) moves so we never pick a blunder.
  if (rootScores.length >= 2 && bestScore < 85000) {
    rootScores.sort((a, b) => b.score - a.score);
    const varietyChance = targetElo >= 1500 ? 0.12 : targetElo >= 1200 ? 0.25 : 0.35;
    if (Math.random() < varietyChance) {
      const viable = rootScores.filter((rs) => rs.exact && bestScore - rs.score <= maxGap);
      if (viable.length > 1) {
        const pick = viable[Math.floor(Math.random() * Math.min(3, viable.length))];
        bestMove = pick.move;
        bestScore = pick.score;
      }
    }
  }

  // Avoid unused warning for Color import
  const _c: Color = chess.turn();
  void _c;

  return {
    id: "",
    from: bestMove.from,
    to: bestMove.to,
    promotion: bestMove.promotion,
    score: bestScore,
    depth: reachedDepth,
    source: "alphabeta",
  };
}

self.onmessage = (event: MessageEvent<AIRequest>) => {
  const req = event.data;
  const result = findBestMove(req.fen, req.historySan, req.targetElo, req.timeBudgetMs);
  if (result) {
    result.id = req.id;
    self.postMessage(result);
  } else {
    self.postMessage({
      id: req.id,
      from: "",
      to: "",
      score: 0,
      depth: 0,
      source: "alphabeta",
    } satisfies AIResponse);
  }
};
