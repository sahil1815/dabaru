// Realistic human thinking delay scaled by move number, position complexity, rating, and clock pressure.

export interface PacingInput {
  ply: number;
  legalMoveCount: number;
  aiRemainingMs: number;
  isCaptureOrCheck: boolean;
  isForced: boolean;
  targetElo?: number;
}

export function computeHumanThinkDelayMs(input: PacingInput): number {
  const { ply, legalMoveCount, aiRemainingMs, isCaptureOrCheck, isForced, targetElo = 1200 } = input;
  const isBeginner = targetElo <= 650;

  // Severe time trouble: calm enough not to feel robotic or auto-flag casual players
  if (aiRemainingMs < 7_000) {
    return isBeginner
      ? Math.round(580 + Math.random() * 360)
      : Math.round(460 + Math.random() * 300);
  }
  if (aiRemainingMs < 15_000) {
    return isBeginner
      ? Math.round(780 + Math.random() * 470)
      : Math.round(620 + Math.random() * 400);
  }

  // Forced move: steady natural reply
  if (isForced || legalMoveCount <= 2) {
    const base = 680 + Math.random() * 400;
    return Math.round(isBeginner ? base * 1.15 : base);
  }

  // Opening phase: smooth, relaxed rhythm
  if (ply < 8) {
    const base = 850 + Math.random() * 700;
    return Math.round(isBeginner ? base * 1.15 : base);
  }

  // Tactical / complex middlegame
  const complexity = Math.min(1, legalMoveCount / 38);
  let minDelay = 1100;
  let maxDelay = 2100 + complexity * 450;

  if (isCaptureOrCheck) {
    minDelay = 1150;
    maxDelay = 2350;
  }

  if (isBeginner) {
    minDelay *= 1.14;
    maxDelay *= 1.14;
  }

  // Speed up moderately in 1+0 bullet when under 35s
  if (aiRemainingMs < 35_000) {
    minDelay *= 0.82;
    maxDelay *= 0.82;
  }

  const raw = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(Math.max(720, Math.min(2800, raw)));
}
