import { Chess, type PieceSymbol, type Color } from "chess.js";

export type MatchOutcome = "win" | "loss" | "draw";

export const INITIAL_AI_RATING = 350;
export const MIN_AI_RATING = 200;
export const MAX_AI_RATING = 2200;

export const MAX_QUEUE_ELO_DIFF = 100;
export const QUEUE_WINDOW_MAX_SEC = 15;
export const QUEUE_STAGE1_END_SEC = 5;
export const QUEUE_STAGE2_END_SEC = 10;
export const QUEUE_STAGE1_ELO_DIFF = MAX_QUEUE_ELO_DIFF;
export const QUEUE_STAGE2_ELO_DIFF = 250;
export const QUEUE_HIGH_LIQUIDITY_ONLINE_THRESHOLD = 30;
export const MIN_PLAYER_ELO = 400;
export const MAX_PLAYER_ELO = 2800;

export type QueueMatchStage = "fair" | "expanded" | "open";

export interface QueueStageInfo {
  stage: QueueMatchStage;
  maxDiff: number | null;
}

export interface QueueFunnelConfig {
  isHighLiquidity: boolean;
  stage1Diff: number;
  stage2Diff: number;
  stage1EndSec: number;
  stage2EndSec: number;
  stage2MinWaitSec: number;
  openMinWaitSec: number;
  openFastTrackWaitSec: number;
}

export function getQueueFunnelConfig(onlineCount: number = 1): QueueFunnelConfig {
  const safeOnline = Number.isFinite(onlineCount) ? Math.max(0, onlineCount) : 1;
  if (safeOnline >= QUEUE_HIGH_LIQUIDITY_ONLINE_THRESHOLD) {
    return {
      isHighLiquidity: true,
      stage1Diff: QUEUE_STAGE1_ELO_DIFF,
      stage2Diff: QUEUE_STAGE2_ELO_DIFF,
      stage1EndSec: QUEUE_STAGE1_END_SEC,
      stage2EndSec: QUEUE_STAGE2_END_SEC,
      stage2MinWaitSec: 2,
      openMinWaitSec: 3,
      openFastTrackWaitSec: 12,
    };
  }
  return {
    isHighLiquidity: false,
    stage1Diff: 200,
    stage2Diff: 400,
    stage1EndSec: 3,
    stage2EndSec: 7,
    stage2MinWaitSec: 0,
    openMinWaitSec: 0,
    openFastTrackWaitSec: 7,
  };
}

export function getProgressiveQueueStage(
  waitSec: number,
  onlineCount: number = 1
): QueueStageInfo {
  const safeWait = Number.isFinite(waitSec) ? Math.max(0, waitSec) : 0;
  const cfg = getQueueFunnelConfig(onlineCount);
  if (safeWait < cfg.stage1EndSec) {
    return { stage: "fair", maxDiff: cfg.stage1Diff };
  }
  if (safeWait < cfg.stage2EndSec) {
    return { stage: "expanded", maxDiff: cfg.stage2Diff };
  }
  return { stage: "open", maxDiff: null };
}

export function canPairProgressiveQueue(
  eloA: number,
  waitSecA: number,
  eloB: number,
  waitSecB: number,
  onlineCount: number = 1
): boolean {
  const diff = Math.abs(clampPlayerElo(eloA) - clampPlayerElo(eloB));
  const cfg = getQueueFunnelConfig(onlineCount);
  if (diff <= cfg.stage1Diff) return true;
  const maxWait = Math.max(
    0,
    Number.isFinite(waitSecA) ? waitSecA : 0,
    Number.isFinite(waitSecB) ? waitSecB : 0
  );
  const minWait = Math.min(
    Math.max(0, Number.isFinite(waitSecA) ? waitSecA : 0),
    Math.max(0, Number.isFinite(waitSecB) ? waitSecB : 0)
  );
  if (diff <= cfg.stage2Diff) {
    return maxWait >= cfg.stage1EndSec && minWait >= cfg.stage2MinWaitSec;
  }
  return (
    (maxWait >= cfg.stage2EndSec && minWait >= cfg.openMinWaitSec) ||
    (maxWait >= cfg.openFastTrackWaitSec && minWait >= 1)
  );
}

export function clampPlayerElo(elo: number): number {
  if (!Number.isFinite(elo)) return 1200;
  return Math.max(MIN_PLAYER_ELO, Math.min(MAX_PLAYER_ELO, Math.round(elo)));
}

export function getQueueEloRange(
  playerElo: number,
  maxDiff: number = MAX_QUEUE_ELO_DIFF
): { min: number; max: number } {
  const clamped = clampPlayerElo(playerElo);
  const safeDiff = Math.max(0, Math.round(maxDiff));
  return {
    min: Math.max(MIN_PLAYER_ELO, clamped - safeDiff),
    max: Math.min(MAX_PLAYER_ELO, clamped + safeDiff),
  };
}

export function isFairQueueMatch(
  eloA: number,
  eloB: number,
  maxDiff: number = MAX_QUEUE_ELO_DIFF
): boolean {
  const safeDiff = Math.max(0, Math.round(maxDiff));
  return Math.abs(clampPlayerElo(eloA) - clampPlayerElo(eloB)) <= safeDiff;
}

export function computeNextAiRating(currentAiRating: number, outcome: MatchOutcome): number {
  const safeCurrent = Number.isFinite(currentAiRating)
    ? Math.max(MIN_AI_RATING, Math.min(MAX_AI_RATING, Math.round(currentAiRating)))
    : INITIAL_AI_RATING;

  if (outcome === "win") {
    return safeCurrent === INITIAL_AI_RATING
      ? 500
      : Math.min(MAX_AI_RATING, safeCurrent + 100);
  }
  if (outcome === "loss") {
    return Math.max(MIN_AI_RATING, safeCurrent - 50);
  }
  return safeCurrent;
}

export function calculatePersonalEloDelta(
  playerElo: number,
  opponentElo: number,
  outcome: MatchOutcome,
  kFactor = 20
): number {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const actual = outcome === "win" ? 1 : outcome === "draw" ? 0.5 : 0;
  return Math.round(kFactor * (actual - expected));
}

export function calculatePersonalEloDeltaForMatch(
  playerElo: number,
  opponentElo: number,
  outcome: MatchOutcome,
  isAI: boolean
): number {
  const base = calculatePersonalEloDelta(playerElo, opponentElo, outcome, 20);
  if (!isAI) {
    // Balanced human PvP swings (Chess.com-style, avoids harsh -24 to -32 drops vs lower-rated rivals)
    if (outcome === "win") return Math.max(6, Math.min(18, base));
    if (outcome === "loss") return Math.max(-16, Math.min(-4, base));
    return Math.max(-5, Math.min(5, base));
  }
  // Balanced personal ELO feedback for ladder AI games with anti-bot-farming caps
  if (playerElo >= opponentElo + 400) {
    if (outcome === "win") return 2;
    if (outcome === "loss") return -4;
    return 0;
  }
  if (playerElo >= opponentElo + 250) {
    if (outcome === "win") return 4;
    if (outcome === "loss") return -5;
    return 0;
  }
  if (outcome === "win") return Math.max(5, Math.min(16, base));
  if (outcome === "loss") return Math.max(-12, Math.min(-5, base));
  return Math.max(-2, Math.min(2, base));
}

export interface ZillaEloOptions {
  isAI?: boolean;
  aiRating?: number;
}

// Zilla war impact — symmetric balanced K-factor, human-only streak bonus, symmetric AI rating tiers
export function calculateZillaEloDelta(
  playerZillaElo: number,
  rivalZillaElo: number,
  outcome: MatchOutcome,
  winStreak = 0,
  options?: ZillaEloOptions
): number {
  if (options?.isAI) {
    const rawRating = Math.max(
      MIN_AI_RATING,
      Math.min(MAX_AI_RATING, Math.round(options.aiRating ?? rivalZillaElo))
    );
    const aiStake =
      rawRating < 600
        ? 3
        : Math.min(10, 4 + Math.floor((rawRating - 600) / 200));
    if (outcome === "win") return aiStake;
    if (outcome === "loss") return -aiStake;
    return 0;
  }

  const expected = 1 / (1 + Math.pow(10, (rivalZillaElo - playerZillaElo) / 400));
  if (outcome === "win") {
    const base = Math.max(6, Math.min(16, Math.round(22 * (1 - expected))));
    const streakBonus = winStreak >= 3 ? Math.min(2, winStreak - 2) : 0;
    return Math.min(16, base + streakBonus);
  }
  if (outcome === "loss") {
    const base = Math.max(6, Math.min(16, Math.round(22 * expected)));
    return -base;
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
  const counts: Record<Color, Record<Exclude<PieceSymbol, "k">, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  // Zero-allocation scan over FEN piece-placement field (no new Chess() per move)
  const placementEnd = fen.indexOf(" ");
  const limit = placementEnd === -1 ? fen.length : placementEnd;
  for (let i = 0; i < limit; i++) {
    const ch = fen[i];
    switch (ch) {
      case "P": counts.w.p += 1; break;
      case "N": counts.w.n += 1; break;
      case "B": counts.w.b += 1; break;
      case "R": counts.w.r += 1; break;
      case "Q": counts.w.q += 1; break;
      case "p": counts.b.p += 1; break;
      case "n": counts.b.n += 1; break;
      case "b": counts.b.b += 1; break;
      case "r": counts.b.r += 1; break;
      case "q": counts.b.q += 1; break;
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
