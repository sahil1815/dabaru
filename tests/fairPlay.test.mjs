// Fast rule tests. No database or server needed: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasLoneKing,
  replayCoordinateMoves,
  resolveTimeout,
  TIMEOUT_DRAW_REASON,
  verifyAiResult,
} from "../src/lib/fairPlay.ts";
import {
  calculatePersonalEloDeltaForMatch,
  canPairProgressiveQueue,
  clampPlayerElo,
  computeNextAiRating,
} from "../src/lib/elo.ts";

const SCHOLARS_MATE = "e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#";
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const WHITE_KING_ONLY = "8/8/8/4k3/4q3/8/8/4K3 b - - 0 1";

test("a real checkmate win is accepted", () => {
  const r = verifyAiResult("win", "Checkmate", "w", SCHOLARS_MATE);
  assert.equal(r.valid, true);
  assert.equal(r.movesCount, 7);
});

test("a win without moves is refused", () => {
  assert.equal(verifyAiResult("win", "Checkmate", "w", null).valid, false);
  assert.equal(verifyAiResult("win", "Timeout (Flagged)", "w", "").valid, false);
});

test("the loser of a checkmate cannot claim the win", () => {
  assert.equal(verifyAiResult("win", "Checkmate", "b", SCHOLARS_MATE).valid, false);
  assert.equal(verifyAiResult("loss", "Checkmate", "b", SCHOLARS_MATE).valid, true);
});

test("illegal moves are refused", () => {
  assert.equal(verifyAiResult("loss", "Resigned", "w", "e4 e5 Ke5").valid, false);
});

test("a resignation win is refused because the bot never resigns", () => {
  assert.equal(verifyAiResult("win", "Opponent Resigned", "w", "e4 e5 Nf3").valid, false);
});

test("a timeout win needs the bot to be on move", () => {
  assert.equal(verifyAiResult("win", "Timeout (Flagged)", "w", "e4 e5 Nf3").isTimeoutWin, true);
  assert.equal(verifyAiResult("win", "Timeout (Flagged)", "w", "e4 e5").valid, false);
});

test("a normal resignation loss is accepted", () => {
  assert.equal(verifyAiResult("loss", "Resigned", "w", "e4 e5").valid, true);
});

test("a made-up draw is refused", () => {
  assert.equal(verifyAiResult("draw", "Stalemate", "w", "e4 e5").valid, false);
});

test("running out of time against a lone king is a draw", () => {
  assert.equal(hasLoneKing(WHITE_KING_ONLY, "w"), true);
  assert.deepEqual(resolveTimeout(WHITE_KING_ONLY, "b"), {
    winnerColor: "d",
    reason: TIMEOUT_DRAW_REASON,
  });
  assert.equal(resolveTimeout(START, "w").winnerColor, "b");
});

test("stored moves are replayed, illegal ones give null", () => {
  const ok = replayCoordinateMoves([
    { from: "e2", to: "e4" },
    { from: "e7", to: "e5" },
  ]);
  assert.equal(ok.movesSan, "e4 e5");
  assert.equal(replayCoordinateMoves([{ from: "e2", to: "e5" }]), null);
});

test("rating changes stay inside their limits", () => {
  for (const [me, opp] of [[1200, 1200], [800, 2400], [2400, 800]]) {
    const win = calculatePersonalEloDeltaForMatch(me, opp, "win", false);
    const loss = calculatePersonalEloDeltaForMatch(me, opp, "loss", false);
    assert.ok(win >= 6 && win <= 18);
    assert.ok(loss <= -4 && loss >= -16);
  }
  assert.equal(calculatePersonalEloDeltaForMatch(1200, 350, "win", true), 0);
});

test("ratings and bot level are clamped", () => {
  assert.equal(clampPlayerElo(99999), 2800);
  assert.equal(clampPlayerElo(Number.NaN), 1200);
  assert.equal(computeNextAiRating(350, "win"), 500);
  assert.equal(computeNextAiRating(2200, "win"), 2200);
  assert.equal(computeNextAiRating(200, "loss"), 200);
});

test("close ratings pair at once, far ratings must wait", () => {
  assert.equal(canPairProgressiveQueue(1200, 0, 1250, 0, 50), true);
  assert.equal(canPairProgressiveQueue(800, 0, 2000, 0, 50), false);
  assert.equal(canPairProgressiveQueue(800, 12, 2000, 5, 50), true);
});
