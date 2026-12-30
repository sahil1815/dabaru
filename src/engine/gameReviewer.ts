import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import { stockfishBridge, type AnalysisEval } from "./stockfishBridge";

export type MoveClassification =
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "inaccuracy"
  | "mistake"
  | "miss"
  | "blunder";

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

export interface ClassificationMeta {
  label: string;
  shortSymbol: string;
  color: string;
  bg: string;
  border: string;
  textColor: string;
  badgeTextColor: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    label: "Brilliant",
    shortSymbol: "!!",
    color: "#26C2A3",
    bg: "rgba(38, 194, 163, 0.16)",
    border: "rgba(38, 194, 163, 0.45)",
    textColor: "#4EE3C5",
    badgeTextColor: "#04201A",
  },
  great: {
    label: "Great",
    shortSymbol: "!",
    color: "#38BDF8",
    bg: "rgba(56, 189, 248, 0.15)",
    border: "rgba(56, 189, 248, 0.45)",
    textColor: "#7DD3FC",
    badgeTextColor: "#082230",
  },
  best: {
    label: "Best",
    shortSymbol: "★",
    color: "#22C55E",
    bg: "rgba(34, 197, 94, 0.15)",
    border: "rgba(34, 197, 94, 0.45)",
    textColor: "#4ADE80",
    badgeTextColor: "#062010",
  },
  excellent: {
    label: "Excellent",
    shortSymbol: "✓",
    color: "#4ADE80",
    bg: "rgba(74, 222, 128, 0.12)",
    border: "rgba(74, 222, 128, 0.35)",
    textColor: "#86EFAC",
    badgeTextColor: "#062010",
  },
  good: {
    label: "Good",
    shortSymbol: "✓",
    color: "#94A3B8",
    bg: "rgba(148, 163, 184, 0.12)",
    border: "rgba(148, 163, 184, 0.32)",
    textColor: "#CBD5E1",
    badgeTextColor: "#0F172A",
  },
  book: {
    label: "Book",
    shortSymbol: "B",
    color: "#C29B6B",
    bg: "rgba(194, 155, 107, 0.15)",
    border: "rgba(194, 155, 107, 0.42)",
    textColor: "#E0BC8E",
    badgeTextColor: "#23190E",
  },
  inaccuracy: {
    label: "Inaccuracy",
    shortSymbol: "?!",
    color: "#F5B731",
    bg: "rgba(245, 183, 49, 0.15)",
    border: "rgba(245, 183, 49, 0.45)",
    textColor: "#FCD34D",
    badgeTextColor: "#241902",
  },
  mistake: {
    label: "Mistake",
    shortSymbol: "?",
    color: "#F97316",
    bg: "rgba(249, 115, 22, 0.15)",
    border: "rgba(249, 115, 22, 0.45)",
    textColor: "#FDBA74",
    badgeTextColor: "#261002",
  },
  miss: {
    label: "Miss",
    shortSymbol: "×",
    color: "#FB7185",
    bg: "rgba(251, 113, 133, 0.16)",
    border: "rgba(251, 113, 133, 0.45)",
    textColor: "#FDA4AF",
    badgeTextColor: "#FFFFFF",
  },
  blunder: {
    label: "Blunder",
    shortSymbol: "??",
    color: "#EF4444",
    bg: "rgba(239, 68, 68, 0.16)",
    border: "rgba(239, 68, 68, 0.48)",
    textColor: "#FCA5A5",
    badgeTextColor: "#FFFFFF",
  },
};

export interface AnalyzedMove {
  ply: number;
  color: Color;
  san: string;
  from: Square;
  to: Square;
  playedUci: string;
  classification: MoveClassification;
  evalBeforeWhiteCp: number;
  evalAfterWhiteCp: number;
  mateBeforeWhite: number | null;
  mateAfterWhite: number | null;
  winPctBefore: number;
  winPctAfter: number;
  whiteWinPctAfter: number;
  bestMoveUci: string | null;
  bestMoveFrom: Square | null;
  bestMoveTo: Square | null;
  bestMoveSan: string | null;
  accuracy: number;
  comment: string;
}

export interface PlyEvalPoint {
  whiteCp: number;
  whiteMate: number | null;
  whiteWinPct: number;
}

export interface SideReviewSummary {
  accuracy: number;
  performanceRating: number;
  counts: Record<MoveClassification, number>;
}

export interface GameReviewReport {
  moves: AnalyzedMove[];
  evalsByPly: PlyEvalPoint[];
  classificationsByPly: Record<number, MoveClassification>;
  white: SideReviewSummary;
  black: SideReviewSummary;
  engineUsed: "stockfish" | "fallback";
}

export interface ReviewProgress {
  completed: number;
  total: number;
  partialEvals: PlyEvalPoint[];
}

export interface LastMoveRef {
  from: Square;
  to: Square;
  san?: string;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

// Curated opening book lines (up to ply 10) for instant Book detection
const BOOK_LINES: string[] = [
  "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3",
  "e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Nf6 d3",
  "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5",
  "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5",
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O",
  "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6",
  "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4",
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5",
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6",
  "e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4",
  "e4 e5 Nf3 Nc6 Nc3 Nf6 d4 exd4",
  "e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4",
  "e4 e5 Nf3 Nf6 Nc3 Nc6 Bb5",
  "e4 e5 Nf3 d6 d4 exd4 Nxd4",
  "e4 e5 Nc3 Nf6 f4 d5 fxe5",
  "e4 e5 Nc3 Nf6 Bc4 Nxe4",
  "e4 e5 f4 exf4 Nf3 g5",
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6",
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6",
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6",
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6",
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e6",
  "e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6",
  "e4 c5 Nc3 Nc6 g3 g6 Bg2",
  "e4 c5 c3 d5 exd5 Qxd5 d4",
  "e4 c5 c3 Nf6 e5 Nd5 d4",
  "e4 e6 d4 d5 Nc3 Bb4 e5 c5",
  "e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7",
  "e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7",
  "e4 e6 d4 d5 e5 c5 c3 Nc6",
  "e4 e6 d4 d5 exd5 exd5 Nf3 Nf6",
  "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5",
  "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7",
  "e4 c6 d4 d5 e5 Bf5 Nf3 e6",
  "e4 c6 d4 d5 exd5 cxd5 c4",
  "e4 d5 exd5 Qxd5 Nc3 Qa5 d4",
  "e4 d5 exd5 Nf6 d4 Nxd5 Nf3",
  "e4 d6 d4 Nf6 Nc3 g6 Nf3",
  "e4 g6 d4 Bg7 Nc3 d6",
  "e4 Nf6 e5 Nd5 d4 d6",
  "d4 d5 c4 e6 Nc3 Nf6 Bg5",
  "d4 d5 c4 e6 Nc3 Nf6 cxd5",
  "d4 d5 c4 c6 Nf3 Nf6 Nc3",
  "d4 d5 c4 c6 Nf3 Nf6 e3",
  "d4 d5 c4 dxc4 Nf3 Nf6 e3",
  "d4 d5 Nf3 Nf6 Bf4 c5 e3",
  "d4 d5 Nf3 Nf6 Bf4 e6 e3",
  "d4 d5 Bf4 Nf6 e3 c5 c3",
  "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3",
  "d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5",
  "d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O",
  "d4 Nf6 c4 e6 Nf3 d5 Nc3",
  "d4 Nf6 c4 e6 Nf3 b6 g3",
  "d4 Nf6 c4 c5 d5 e6 Nc3",
  "d4 Nf6 Nf3 g6 g3 Bg7 Bg2",
  "d4 Nf6 Nf3 d5 Bf4 c5 e3",
  "d4 f5 g3 Nf6 Bg2 e6",
  "c4 e5 Nc3 Nf6 g3 d5",
  "c4 c5 Nc3 Nc6 g3 g6 Bg2",
  "c4 Nf6 Nc3 e6 e4 d5",
  "Nf3 d5 d4 Nf6 c4 e6",
  "Nf3 Nf6 c4 g6 Nc3 Bg7",
  "g3 d5 Bg2 Nf6 Nf3",
  "b3 e5 Bb2 Nc6 e3",
];

const BOOK_PREFIXES = new Set<string>();
for (const line of BOOK_LINES) {
  const tokens = line.split(" ");
  for (let i = 1; i <= tokens.length; i++) {
    BOOK_PREFIXES.add(tokens.slice(0, i).join(" "));
  }
}

export function cpToWhiteWinPct(cp: number, mate: number | null): number {
  if (mate !== null) {
    if (mate > 0) return 100;
    if (mate < 0) return 0;
    return cp >= 0 ? 100 : 0;
  }
  const clamped = Math.max(-2000, Math.min(2000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function winLossToAccuracy(winLoss: number): number {
  const loss = Math.max(0, winLoss);
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
}

export function formatEvalLabel(whiteCp: number, whiteMate: number | null): string {
  if (whiteMate !== null) {
    if (whiteMate === 0) return whiteCp >= 0 ? "1-0" : "0-1";
    return whiteMate > 0 ? `M${whiteMate}` : `-M${Math.abs(whiteMate)}`;
  }
  const pawns = whiteCp / 100;
  if (Math.abs(pawns) < 0.05) return "0.0";
  if (Math.abs(pawns) >= 10) return `${pawns > 0 ? "+" : ""}${Math.round(pawns)}`;
  return `${pawns > 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

function emptyCounts(): Record<MoveClassification, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function materialBalanceForColor(chess: Chess, color: Color): number {
  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const v = PIECE_VALUES[piece.type];
      score += piece.color === color ? v : -v;
    }
  }
  return score;
}

function isMaterialSacrifice(
  fenBefore: string,
  fenAfter: string,
  moverColor: Color,
  opponentBestUci: string | null
): boolean {
  try {
    const before = new Chess(fenBefore);
    const after = new Chess(fenAfter);
    const matBefore = materialBalanceForColor(before, moverColor);

    if (opponentBestUci && opponentBestUci.length >= 4) {
      const reply = after.move({
        from: opponentBestUci.slice(0, 2) as Square,
        to: opponentBestUci.slice(2, 4) as Square,
        promotion: opponentBestUci.length > 4 ? (opponentBestUci[4] as Exclude<PieceSymbol, "k" | "p">) : undefined,
      });
      if (reply) {
        const matAfterReply = materialBalanceForColor(after, moverColor);
        if (matAfterReply <= matBefore - 2) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

function staticFallbackEval(fen: string): AnalysisEval {
  const chess = new Chess(fen);
  const turn = chess.turn();
  if (chess.isCheckmate()) {
    return { cp: -10000, mate: 0, bestUci: "", depth: 1 };
  }
  if (chess.isDraw()) {
    return { cp: 0, mate: null, bestUci: "", depth: 1 };
  }

  const board = chess.board();
  let cpWhite = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      let val = PIECE_VALUES[p.type] * 100;
      if (p.type === "p" || p.type === "n" || p.type === "b") {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 4);
      }
      cpWhite += p.color === "w" ? val : -val;
    }
  }

  const mobility = chess.moves().length * 2;
  const cp = turn === "w" ? cpWhite + mobility : -cpWhite + mobility;
  return { cp, mate: null, bestUci: "", depth: 1 };
}

function uciToSan(fen: string, uci: string | null | undefined): {
  from: Square | null;
  to: Square | null;
  san: string | null;
} {
  if (!uci || uci.length < 4) return { from: null, to: null, san: null };
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  try {
    const chess = new Chess(fen);
    const mv = chess.move({
      from,
      to,
      promotion: uci.length > 4 ? (uci[4] as Exclude<PieceSymbol, "k" | "p">) : undefined,
    });
    return { from, to, san: mv?.san ?? null };
  } catch {
    return { from, to, san: null };
  }
}

function buildCoachComment(
  classification: MoveClassification,
  san: string,
  bestSan: string | null
): string {
  if (san.endsWith("#")) return "Checkmate! Clinical finish.";
  switch (classification) {
    case "brilliant":
      return "Brilliant sacrifice! Gives up material for a crushing position.";
    case "great":
      return "Only strong move! You found the critical resource.";
    case "best":
      return "Best move — keeps maximum control of the position.";
    case "excellent":
      return "Excellent choice — nearly equal to the engine's top line.";
    case "good":
      return "Solid move that keeps your position on track.";
    case "book":
      return "Book move — well-established opening theory.";
    case "inaccuracy":
      return bestSan
        ? `Inaccuracy — ${bestSan} was slightly stronger.`
        : "Inaccuracy — a slightly stronger option was available.";
    case "mistake":
      return bestSan
        ? `Mistake — ${bestSan} kept a much better position.`
        : "Mistake — this gave your opponent a real chance.";
    case "miss":
      return bestSan
        ? `Missed win — ${bestSan} took a decisive advantage.`
        : "Missed win — you had a strong tactical chance here.";
    case "blunder":
      return bestSan
        ? `Blunder! ${bestSan} was the move to play.`
        : "Blunder! This swings the evaluation sharply.";
  }
}

function toWhitePerspective(
  evalRes: AnalysisEval,
  turn: Color,
  isCheckmate: boolean
): { whiteCp: number; whiteMate: number | null; whiteWinPct: number } {
  let whiteCp: number;
  let whiteMate: number | null;
  if (isCheckmate) {
    whiteCp = turn === "w" ? -10000 : 10000;
    whiteMate = 0;
  } else {
    whiteCp = turn === "w" ? evalRes.cp : -evalRes.cp;
    whiteMate = evalRes.mate === null ? null : turn === "w" ? evalRes.mate : -evalRes.mate;
  }
  return {
    whiteCp,
    whiteMate,
    whiteWinPct: cpToWhiteWinPct(whiteCp, whiteMate),
  };
}

interface SideAccSample {
  accuracy: number;
  winPctBefore: number;
  winPctAfter: number;
  ply: number;
}

// Lichess-grade Volatility-Weighted Mean + Harmonic Mean with decided-endgame dampening
function computeSideAccuracy(samples: SideAccSample[], evalsByPly: PlyEvalPoint[]): number {
  const n = samples.length;
  if (n === 0) return 100;

  const totalPlies = Math.max(1, evalsByPly.length - 1);
  const windowSize = Math.min(8, Math.max(2, Math.round(totalPlies / 10)));

  let weightedSum = 0;
  let weightTotal = 0;
  let harmonicInvSum = 0;

  for (const s of samples) {
    const start = Math.max(0, s.ply - windowSize);
    const end = Math.min(totalPlies, s.ply + windowSize);
    let sum = 0;
    let count = 0;
    for (let i = start; i <= end; i++) {
      sum += evalsByPly[i]?.whiteWinPct ?? 50;
      count += 1;
    }
    const mean = count > 0 ? sum / count : 50;
    let varianceSum = 0;
    for (let i = start; i <= end; i++) {
      const diff = (evalsByPly[i]?.whiteWinPct ?? 50) - mean;
      varianceSum += diff * diff;
    }
    const stdDev = count > 0 ? Math.sqrt(varianceSum / count) : 0;
    const volatility = Math.min(12, Math.max(0.5, stdDev));

    const moveLoss = Math.max(0, s.winPctBefore - s.winPctAfter);
    const isDecidedTrivial = (s.winPctBefore >= 97 || s.winPctBefore <= 3) && moveLoss < 2.0;
    const weight = isDecidedTrivial ? volatility * 0.25 : volatility;

    weightedSum += s.accuracy * weight;
    weightTotal += weight;
    harmonicInvSum += 1 / Math.max(s.accuracy, 12);
  }

  const weightedAvg = weightTotal > 0 ? weightedSum / weightTotal : 0;
  const harmonicAvg = harmonicInvSum > 0 ? n / harmonicInvSum : 0;
  const blended = weightedAvg * 0.6 + harmonicAvg * 0.4;
  return Math.max(0, Math.min(100, Math.round(blended * 10) / 10));
}

const ACCURACY_TO_ELO_KNOTS: ReadonlyArray<readonly [number, number]> = [
  [0, 150],
  [30, 300],
  [45, 450],
  [55, 700],
  [65, 1000],
  [75, 1350],
  [82, 1650],
  [88, 2000],
  [93, 2350],
  [97, 2700],
  [100, 2950],
];

function accuracyToStrengthElo(accuracy: number): number {
  const clamped = Math.max(0, Math.min(100, accuracy));
  for (let i = 1; i < ACCURACY_TO_ELO_KNOTS.length; i++) {
    const [x0, y0] = ACCURACY_TO_ELO_KNOTS[i - 1];
    const [x1, y1] = ACCURACY_TO_ELO_KNOTS[i];
    if (clamped <= x1) {
      const t = (clamped - x0) / Math.max(1e-6, x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return 2950;
}

function computePerformanceRating(params: {
  accuracy: number;
  counts: Record<MoveClassification, number>;
  moveCount: number;
  selfElo?: number;
  oppElo?: number;
  outcome?: "win" | "loss" | "draw" | null;
}): number {
  const safeSelf =
    typeof params.selfElo === "number" && Number.isFinite(params.selfElo)
      ? Math.max(250, Math.min(2800, params.selfElo))
      : 1200;
  const safeOpp =
    typeof params.oppElo === "number" && Number.isFinite(params.oppElo)
      ? Math.max(250, Math.min(2800, params.oppElo))
      : 1200;
  const matchAnchor = (safeSelf + safeOpp) / 2;
  const blended = accuracyToStrengthElo(params.accuracy) * 0.68 + matchAnchor * 0.32;
  const outcomeDelta =
    params.outcome === "win" ? 90 : params.outcome === "loss" ? -90 : 0;
  const qualityDelta = Math.max(
    -180,
    Math.min(
      120,
      params.counts.brilliant * 35 +
        params.counts.great * 20 -
        params.counts.blunder * 55 -
        params.counts.miss * 25 -
        params.counts.mistake * 20
    )
  );
  const confidence = Math.min(1, Math.max(0.25, params.moveCount / 14));
  const raw = safeSelf + (blended + outcomeDelta + qualityDelta - safeSelf) * confidence;
  return Math.max(200, Math.min(2950, Math.round(raw / 50) * 50));
}

export async function analyzeGame(params: {
  fenHistory: string[];
  movesSan: string[];
  lastMovesHistory: Array<LastMoveRef | null>;
  whiteElo?: number;
  blackElo?: number;
  winnerColor?: "w" | "b" | "d" | null;
  mode?: "standard" | "deep";
  onProgress?: (progress: ReviewProgress) => void;
  signal?: AbortSignal;
}): Promise<GameReviewReport | null> {
  const {
    fenHistory,
    movesSan,
    lastMovesHistory,
    whiteElo,
    blackElo,
    winnerColor = null,
    mode = "standard",
    onProgress,
    signal,
  } = params;
  const totalPlies = movesSan.length;
  if (totalPlies === 0 || fenHistory.length < 2) return null;

  const isLongGame = totalPlies > 80;
  const baseSfOpts =
    mode === "deep"
      ? { depth: 14, moveTimeMs: 240 }
      : isLongGame
        ? { depth: 10, moveTimeMs: 115 }
        : { depth: 12, moveTimeMs: 140 };
  const sfOptsForPly = (ply: number) => {
    const prev = ply > 0 ? evalsByPly[ply - 1] : null;
    const isDecidedOrOpening =
      ply <= 2 ||
      (prev !== null && (prev.whiteMate !== null || Math.abs(prev.whiteCp) >= 550));
    return { ...baseSfOpts, multiPv: isDecidedOrOpening ? 1 : 2 };
  };

  const stockfishAvailable = await stockfishBridge.ensureReady();
  if (stockfishAvailable) {
    stockfishBridge.newGame();
  }
  const engineUsed: "stockfish" | "fallback" = stockfishAvailable ? "stockfish" : "fallback";

  const rawEvals: AnalysisEval[] = new Array(totalPlies + 1);
  const evalsByPly: PlyEvalPoint[] = new Array(totalPlies + 1);

  // Starting position eval (standard slight White opening edge if ply 0 is the start FEN)
  const startChess = new Chess(fenHistory[0]);
  const isInitialStart = fenHistory[0].startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w");
  if (isInitialStart && !stockfishAvailable) {
    rawEvals[0] = { cp: 20, mate: null, bestUci: "e2e4", depth: 1 };
    evalsByPly[0] = { whiteCp: 20, whiteMate: null, whiteWinPct: cpToWhiteWinPct(20, null) };
  } else if (isInitialStart && movesSan[0] && BOOK_PREFIXES.has(movesSan[0])) {
    rawEvals[0] = { cp: 20, mate: null, bestUci: "", depth: 1 };
    evalsByPly[0] = { whiteCp: 20, whiteMate: null, whiteWinPct: cpToWhiteWinPct(20, null) };
  } else {
    const startEv = stockfishAvailable
      ? (await stockfishBridge.analyzePosition(fenHistory[0], sfOptsForPly(0))) ?? staticFallbackEval(fenHistory[0])
      : staticFallbackEval(fenHistory[0]);
    if (signal?.aborted) return null;
    rawEvals[0] = startEv;
    evalsByPly[0] = toWhitePerspective(startEv, startChess.turn(), startChess.isCheckmate());
  }

  onProgress?.({
    completed: 0,
    total: totalPlies,
    partialEvals: evalsByPly.slice(0, 1),
  });

  // Evaluate each position after ply 1..totalPlies
  for (let ply = 1; ply <= totalPlies; ply++) {
    if (signal?.aborted) {
      stockfishBridge.stopAnalysis();
      return null;
    }

    const fen = fenHistory[ply];
    const chess = new Chess(fen);
    let ev: AnalysisEval;

    if (chess.isCheckmate()) {
      ev = { cp: -10000, mate: 0, bestUci: "", depth: 0 };
    } else if (chess.isDraw()) {
      ev = { cp: 0, mate: null, bestUci: "", depth: 0 };
    } else if (stockfishAvailable) {
      const analyzed = await stockfishBridge.analyzePosition(fen, sfOptsForPly(ply));
      if (signal?.aborted) {
        stockfishBridge.stopAnalysis();
        return null;
      }
      ev = analyzed ?? staticFallbackEval(fen);
    } else {
      ev = staticFallbackEval(fen);
    }

    rawEvals[ply] = ev;
    evalsByPly[ply] = toWhitePerspective(ev, chess.turn(), chess.isCheckmate());

    onProgress?.({
      completed: ply,
      total: totalPlies,
      partialEvals: evalsByPly.slice(0, ply + 1),
    });
  }

  // Classify every move
  const analyzedMoves: AnalyzedMove[] = [];
  const classificationsByPly: Record<number, MoveClassification> = {};
  const whiteCounts = emptyCounts();
  const blackCounts = emptyCounts();
  const whiteAccs: SideAccSample[] = [];
  const blackAccs: SideAccSample[] = [];
  let prevMoveWinLoss = 0;

  for (let ply = 1; ply <= totalPlies; ply++) {
    const san = movesSan[ply - 1];
    const fenBefore = fenHistory[ply - 1];
    const fenAfter = fenHistory[ply];
    let color: Color;
    try {
      color = new Chess(fenBefore).turn();
    } catch {
      color = ply % 2 === 1 ? "w" : "b";
    }
    const beforeEv = rawEvals[ply - 1];
    const afterEv = rawEvals[ply];
    const beforeWhite = evalsByPly[ply - 1];
    const afterWhite = evalsByPly[ply];

    const moveRef = lastMovesHistory[ply];
    let from = moveRef?.from;
    let to = moveRef?.to;
    let promo = "";
    if (!from || !to) {
      try {
        const tmp = new Chess(fenBefore);
        const mv = tmp.move(san);
        from = mv.from;
        to = mv.to;
        promo = mv.promotion ?? "";
      } catch {
        from = "a1";
        to = "a1";
      }
    } else {
      try {
        const tmp = new Chess(fenBefore);
        const mv = tmp.move({ from, to });
        promo = mv?.promotion ?? "";
      } catch {
        try {
          const tmp = new Chess(fenBefore);
          const mv = tmp.move(san);
          promo = mv?.promotion ?? "";
        } catch {
          promo = "";
        }
      }
    }
    const playedUci = `${from}${to}${promo}`;

    const winPctBefore = color === "w" ? beforeWhite.whiteWinPct : 100 - beforeWhite.whiteWinPct;
    const winPctAfter = color === "w" ? afterWhite.whiteWinPct : 100 - afterWhite.whiteWinPct;
    const winLoss = Math.max(0, winPctBefore - winPctAfter);
    const moveAcc = winLossToAccuracy(winLoss);
    const moverCpBefore = color === "w" ? beforeWhite.whiteCp : -beforeWhite.whiteCp;
    const moverCpAfter = color === "w" ? afterWhite.whiteCp : -afterWhite.whiteCp;
    const cpLoss =
      beforeWhite.whiteMate === null && afterWhite.whiteMate === null
        ? Math.max(0, moverCpBefore - moverCpAfter)
        : null;
    const isSaturatedWon = winPctBefore >= 97 && winPctAfter >= 97;
    const isSaturatedLost = winPctBefore <= 3 && winPctAfter <= 3;

    const bestUci = beforeEv.bestUci || null;
    const bestInfo = uciToSan(fenBefore, bestUci);
    const isBestMove = Boolean(bestUci && playedUci === bestUci);
    const isMateDelivered = san.endsWith("#");
    const isBook =
      ply <= 10 &&
      winLoss <= 2.5 &&
      BOOK_PREFIXES.has(movesSan.slice(0, ply).join(" "));

    // Mate before/after from mover's perspective
    const mateBeforeForMover =
      beforeWhite.whiteMate === null
        ? null
        : color === "w"
          ? beforeWhite.whiteMate
          : -beforeWhite.whiteMate;
    const mateAfterForMover =
      afterWhite.whiteMate === null
        ? null
        : color === "w"
          ? afterWhite.whiteMate
          : -afterWhite.whiteMate;

    const isMissedForcedMate =
      mateBeforeForMover !== null &&
      mateBeforeForMover > 0 &&
      mateBeforeForMover <= 5 &&
      (mateAfterForMover === null || mateAfterForMover <= 0);
    const isMissedWin =
      winPctBefore >= 66 &&
      winLoss >= 12.0 &&
      winPctAfter >= 42 &&
      (prevMoveWinLoss >= 10.0 || (winPctBefore >= 74 && winLoss >= 16.0));

    // Second-best gap for "Great" move detection
    let secondBestGap = 0;
    if (isBestMove && beforeEv.secondBestUci && beforeEv.secondCp !== undefined) {
      const bestMoverWhiteCp = color === "w" ? beforeEv.cp : -beforeEv.cp;
      const bestMoverWhiteMate =
        beforeEv.mate === null ? null : color === "w" ? beforeEv.mate : -beforeEv.mate;
      const secondMoverWhiteCp = color === "w" ? beforeEv.secondCp : -beforeEv.secondCp;
      const secondMoverWhiteMate =
        beforeEv.secondMate == null
          ? null
          : color === "w"
            ? beforeEv.secondMate
            : -beforeEv.secondMate;
      const bestWin =
        color === "w"
          ? cpToWhiteWinPct(bestMoverWhiteCp, bestMoverWhiteMate)
          : 100 - cpToWhiteWinPct(bestMoverWhiteCp, bestMoverWhiteMate);
      const secondWin =
        color === "w"
          ? cpToWhiteWinPct(secondMoverWhiteCp, secondMoverWhiteMate)
          : 100 - cpToWhiteWinPct(secondMoverWhiteCp, secondMoverWhiteMate);
      secondBestGap = bestWin - secondWin;
    }

    let classification: MoveClassification;
    if (isBook) {
      classification = "book";
    } else if (isMateDelivered) {
      classification = "best";
    } else if (isMissedForcedMate && winPctAfter < 55) {
      classification = "blunder";
    } else if (isMissedForcedMate) {
      classification = "miss";
    } else if (
      engineUsed === "stockfish" &&
      ply > 2 &&
      winPctAfter >= 52 &&
      winLoss <= 3.5 &&
      winPctBefore < 93 &&
      isMaterialSacrifice(fenBefore, fenAfter, color, afterEv.bestUci || null)
    ) {
      classification = "brilliant";
    } else if (
      isBestMove &&
      winLoss <= 1.5 &&
      secondBestGap >= 14 &&
      winPctBefore >= 12 &&
      winPctBefore <= 96
    ) {
      classification = "great";
    } else if (
      isBestMove ||
      (!isSaturatedWon && !isSaturatedLost && winLoss <= 0.15 && (cpLoss === null || cpLoss <= 12))
    ) {
      classification = "best";
    } else if (isSaturatedWon) {
      classification = cpLoss !== null && cpLoss > 120 ? "good" : "excellent";
    } else if (isSaturatedLost) {
      classification = cpLoss !== null && cpLoss <= 30 ? "excellent" : "good";
    } else if (isMissedWin) {
      classification = "miss";
    } else if (winLoss <= 2.2) {
      classification = "excellent";
    } else if (winLoss <= 5.5) {
      classification = "good";
    } else if (winLoss <= 10.5) {
      classification = "inaccuracy";
    } else if (winLoss <= 19.5) {
      classification = "mistake";
    } else {
      classification = "blunder";
    }

    prevMoveWinLoss = winLoss;

    const accSample: SideAccSample = {
      accuracy: moveAcc,
      winPctBefore,
      winPctAfter,
      ply,
    };
    classificationsByPly[ply] = classification;
    if (color === "w") {
      whiteCounts[classification]++;
      whiteAccs.push(accSample);
    } else {
      blackCounts[classification]++;
      blackAccs.push(accSample);
    }

    const hideBestMove = classification === "best" || classification === "book" || classification === "brilliant" || classification === "great";

    analyzedMoves.push({
      ply,
      color,
      san,
      from,
      to,
      playedUci,
      classification,
      evalBeforeWhiteCp: beforeWhite.whiteCp,
      evalAfterWhiteCp: afterWhite.whiteCp,
      mateBeforeWhite: beforeWhite.whiteMate,
      mateAfterWhite: afterWhite.whiteMate,
      winPctBefore,
      winPctAfter,
      whiteWinPctAfter: afterWhite.whiteWinPct,
      bestMoveUci: hideBestMove ? null : bestUci,
      bestMoveFrom: hideBestMove ? null : bestInfo.from,
      bestMoveTo: hideBestMove ? null : bestInfo.to,
      bestMoveSan: hideBestMove ? null : bestInfo.san,
      accuracy: Math.round(moveAcc * 10) / 10,
      comment: buildCoachComment(classification, san, hideBestMove ? null : bestInfo.san),
    });
  }

  const whiteAccuracy = computeSideAccuracy(whiteAccs, evalsByPly);
  const blackAccuracy = computeSideAccuracy(blackAccs, evalsByPly);
  const whiteOutcome: "win" | "loss" | "draw" | null =
    winnerColor === "w" ? "win" : winnerColor === "b" ? "loss" : winnerColor === "d" ? "draw" : null;
  const blackOutcome: "win" | "loss" | "draw" | null =
    winnerColor === "b" ? "win" : winnerColor === "w" ? "loss" : winnerColor === "d" ? "draw" : null;

  return {
    moves: analyzedMoves,
    evalsByPly,
    classificationsByPly,
    white: {
      accuracy: whiteAccuracy,
      performanceRating: computePerformanceRating({
        accuracy: whiteAccuracy,
        counts: whiteCounts,
        moveCount: whiteAccs.length,
        selfElo: whiteElo,
        oppElo: blackElo,
        outcome: whiteOutcome,
      }),
      counts: whiteCounts,
    },
    black: {
      accuracy: blackAccuracy,
      performanceRating: computePerformanceRating({
        accuracy: blackAccuracy,
        counts: blackCounts,
        moveCount: blackAccs.length,
        selfElo: blackElo,
        oppElo: whiteElo,
        outcome: blackOutcome,
      }),
      counts: blackCounts,
    },
    engineUsed,
  };
}
