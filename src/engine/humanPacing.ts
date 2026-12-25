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

  // Severe time trouble: brisk, responsive reply
  if (aiRemainingMs < 7_000) {
    return isBeginner
      ? Math.round(260 + Math.random() * 200)
      : Math.round(210 + Math.random() * 170);
  }
  if (aiRemainingMs < 15_000) {
    return isBeginner
      ? Math.round(340 + Math.random() * 240)
      : Math.round(280 + Math.random() * 200);
  }

  // Forced move: crisp natural reply
  if (isForced || legalMoveCount <= 2) {
    const base = 260 + Math.random() * 200;
    return Math.round(isBeginner ? base * 1.1 : base);
  }

  // Opening phase: smooth, brisk rhythm
  if (ply < 8) {
    const base = 320 + Math.random() * 300;
    return Math.round(isBeginner ? base * 1.1 : base);
  }

  // Tactical / complex middlegame
  const complexity = Math.min(1, legalMoveCount / 38);
  let minDelay = 450;
  let maxDelay = 920 + complexity * 260;

  if (isCaptureOrCheck) {
    minDelay = 480;
    maxDelay = 1050;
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

  const raw = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(Math.max(260, Math.min(1250, raw)));
}
