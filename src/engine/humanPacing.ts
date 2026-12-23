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
    return 220 + Math.random() * 220;
  }
  if (aiRemainingMs < 15_000) {
    return 300 + Math.random() * 260;
  }

  // Forced move: crisp reply
  if (isForced || legalMoveCount <= 2) {
    return 440 + Math.random() * 260;
  }

  // Opening phase: smooth, natural rhythm
  if (ply < 8) {
    return 520 + Math.random() * 520;
  }

  // Tactical / complex middlegame
  const complexity = Math.min(1, legalMoveCount / 38);
  let minDelay = 700;
  let maxDelay = 1320 + complexity * 600;

  if (isCaptureOrCheck) {
    minDelay = 760;
    maxDelay = 1880;
  }

  // Speed up slightly in 1+0 bullet when under 35s
  if (aiRemainingMs < 35_000) {
    minDelay *= 0.68;
    maxDelay *= 0.7;
  }

  const raw = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(Math.max(460, Math.min(2200, raw)));
}
