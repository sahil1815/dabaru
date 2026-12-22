// Realistic human thinking delay scaled by move number, position complexity, and clock pressure.

export interface PacingInput {
  ply: number;
  legalMoveCount: number;
  aiRemainingMs: number;
  isCaptureOrCheck: boolean;
  isForced: boolean;
}

export function computeHumanThinkDelayMs(input: PacingInput): number {
  const { ply, legalMoveCount, aiRemainingMs, isCaptureOrCheck, isForced } = input;

  // Severe time trouble: blitz instinct moves
  if (aiRemainingMs < 7_000) {
    return 180 + Math.random() * 240;
  }
  if (aiRemainingMs < 15_000) {
    return 280 + Math.random() * 340;
  }

  // Forced move: quick reply
  if (isForced || legalMoveCount <= 2) {
    return 320 + Math.random() * 220;
  }

  // Opening phase: crisp & confident
  if (ply < 8) {
    return 380 + Math.random() * 440;
  }

  // Tactical / complex middlegame
  const complexity = Math.min(1, legalMoveCount / 38);
  let minDelay = 520;
  let maxDelay = 1200 + complexity * 850;

  if (isCaptureOrCheck) {
    minDelay = 620;
    maxDelay = 1750;
  }

  // Speed up slightly in 1+0 bullet when under 35s
  if (aiRemainingMs < 35_000) {
    minDelay *= 0.65;
    maxDelay *= 0.68;
  }

  const raw = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(Math.max(350, Math.min(2200, raw)));
}
