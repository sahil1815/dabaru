// Realistic human thinking delay scaled by move number, position complexity, rating, time control, pace setting, and clock pressure.
import { type TimeControlId } from "@/lib/timeControls";

export type AiPaceMode = "slow" | "normal" | "fast";

export const DEFAULT_AI_PACE: AiPaceMode = "normal";

export const AI_PACE_OPTIONS: ReadonlyArray<{ id: AiPaceMode; label: string; title: string }> = [
  { id: "slow", label: "Slow", title: "Relaxed AI move pace — easier to follow" },
  { id: "normal", label: "Normal", title: "Balanced human-like AI pace" },
  { id: "fast", label: "Fast", title: "Brisk AI replies for speed play" },
];

export interface PacingInput {
  ply: number;
  legalMoveCount: number;
  aiRemainingMs: number;
  isCaptureOrCheck: boolean;
  isForced: boolean;
  targetElo?: number;
  timeControl?: TimeControlId;
  pace?: AiPaceMode;
}

const TC_FACTOR: Record<TimeControlId, number> = {
  "1+0": 0.88,
  "2+1": 0.96,
  "3+0": 1.15,
  "3+2": 1.24,
  "5+0": 1.38,
  "10+0": 1.65,
};

const PACE_FACTOR: Record<AiPaceMode, number> = {
  fast: 0.55,
  normal: 1.0,
  slow: 1.75,
};

const NORMAL_MAX_MS: Record<TimeControlId, number> = {
  "1+0": 1150,
  "2+1": 1300,
  "3+0": 1650,
  "3+2": 1850,
  "5+0": 2200,
  "10+0": 2800,
};

const SLOW_MAX_MS: Record<TimeControlId, number> = {
  "1+0": 1500,
  "2+1": 1800,
  "3+0": 2500,
  "3+2": 2700,
  "5+0": 3200,
  "10+0": 3800,
};

export function computeHumanThinkDelayMs(input: PacingInput): number {
  const {
    ply,
    legalMoveCount,
    aiRemainingMs,
    isCaptureOrCheck,
    isForced,
    targetElo = 1200,
    timeControl,
    pace = DEFAULT_AI_PACE,
  } = input;
  const isBeginner = targetElo <= 650;

  // Severe time trouble always overrides pace so players cannot flag the bot via "Slow"
  if (aiRemainingMs < 7_000) {
    return isBeginner
      ? Math.round(240 + Math.random() * 180)
      : Math.round(200 + Math.random() * 160);
  }
  if (aiRemainingMs < 15_000) {
    return isBeginner
      ? Math.round(320 + Math.random() * 220)
      : Math.round(260 + Math.random() * 200);
  }

  let minDelay: number;
  let maxDelay: number;

  if (isForced || legalMoveCount <= 2) {
    // Forced move: crisp natural reply
    minDelay = 260;
    maxDelay = 460;
  } else if (ply < 8) {
    // Opening phase: smooth rhythm
    minDelay = 320;
    maxDelay = 620;
  } else if (isCaptureOrCheck) {
    minDelay = 480;
    maxDelay = 1050;
  } else {
    // Tactical / complex middlegame
    const complexity = Math.min(1, legalMoveCount / 38);
    minDelay = 450;
    maxDelay = 920 + complexity * 260;
  }

  if (isBeginner) {
    minDelay *= 1.1;
    maxDelay *= 1.1;
  }

  // Speed up moderately in bullet / low clock when under 35s
  if (aiRemainingMs < 35_000) {
    minDelay *= 0.78;
    maxDelay *= 0.78;
  }

  const tcFactor = timeControl ? (TC_FACTOR[timeControl] ?? 1.0) : 1.0;
  const paceFactor = PACE_FACTOR[pace] ?? 1.0;
  const scaledMin = minDelay * tcFactor * paceFactor;
  const scaledMax = Math.max(scaledMin, maxDelay * tcFactor * paceFactor);

  const raw = scaledMin + Math.random() * (scaledMax - scaledMin);

  let clamped: number;
  if (pace === "fast") {
    clamped = Math.max(200, Math.min(900, raw));
  } else if (pace === "slow") {
    const maxSlow = timeControl ? (SLOW_MAX_MS[timeControl] ?? 2500) : 2500;
    clamped = Math.max(650, Math.min(maxSlow, raw));
  } else {
    const maxNormal = timeControl ? (NORMAL_MAX_MS[timeControl] ?? 1650) : 1650;
    clamped = Math.max(280, Math.min(maxNormal, raw));
  }

  // Anti-flag clock safeguards
  if (aiRemainingMs < 25_000) {
    clamped = Math.min(clamped, 750);
  }
  const maxByClock = Math.max(220, Math.round(aiRemainingMs * 0.04));
  return Math.round(Math.min(clamped, maxByClock));
}
