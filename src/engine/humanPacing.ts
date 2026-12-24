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

  // Severe time trouble: blitz instinct moves (slower for low-rated beginners so new players aren't auto-flagged)
  if (aiRemainingMs < 7_000) {
    return isBeginner
      ? Math.round(420 + Math.random() * 300)
      : Math.round(340 + Math.random() * 260);
  }
  if (aiRemainingMs < 15_000) {
    return isBeginner
      ? Math.round(580 + Math.random() * 400)
      : Math.round(460 + Math.random() * 340);
  }

  // Forced move: crisp reply
  if (isForced || legalMoveCount <= 2) {
    const base = 520 + Math.random() * 280;
    return Math.round(isBeginner ? base * 1.15 : base);
  }

  // Opening phase: smooth, natural rhythm
  if (ply < 8) {
    const base = 620 + Math.random() * 620;
    return Math.round(isBeginner ? base * 1.18 : base);
  }

  // Tactical / complex middlegame
  const complexity = Math.min(1, legalMoveCount / 38);
  let minDelay = 860;
  let maxDelay = 1580 + complexity * 620;

  if (isCaptureOrCheck) {
    minDelay = 900;
    maxDelay = 2050;
  }

  if (isBeginner) {
    minDelay *= 1.18;
    maxDelay *= 1.18;
  }

  // Speed up slightly in 1+0 bullet when under 35s
  if (aiRemainingMs < 35_000) {
    minDelay *= 0.76;
    maxDelay *= 0.76;
  }

  const raw = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(Math.max(540, Math.min(2600, raw)));
}
