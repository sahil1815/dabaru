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

  // Severe time trouble: blitz instinct moves (relaxed slightly so casual humans aren't auto-flagged)
  if (aiRemainingMs < 7_000) {
    return Math.round(340 + Math.random() * 260);
  }
  if (aiRemainingMs < 15_000) {
    return Math.round(460 + Math.random() * 340);
  }

  // Forced move: crisp reply
  if (isForced || legalMoveCount <= 2) {
    return Math.round(520 + Math.random() * 280);
  }

  // Opening phase: smooth, natural rhythm
  if (ply < 8) {
    return Math.round(620 + Math.random() * 620);
  }

  // Tactical / complex middlegame
  const complexity = Math.min(1, legalMoveCount / 38);
  let minDelay = 860;
  let maxDelay = 1580 + complexity * 620;

  if (isCaptureOrCheck) {
    minDelay = 900;
    maxDelay = 2050;
  }

  // Speed up slightly in 1+0 bullet when under 35s
  if (aiRemainingMs < 35_000) {
    minDelay *= 0.76;
    maxDelay *= 0.76;
  }

  const raw = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(Math.max(540, Math.min(2400, raw)));
}
