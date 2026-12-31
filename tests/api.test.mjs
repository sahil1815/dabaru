// Full API tests against a running local copy with its own empty test database.
// They create players and matches, so they refuse to run against any other host.
// Usage: npm run test:api            (default http://localhost:3000)
//        BASE_URL=http://localhost:4000 npm run test:api
import assert from "node:assert/strict";
import { before, test } from "node:test";

const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) {
  throw new Error("API tests write data. Run them only against localhost.");
}

const RUN = Date.now().toString(36);
let ipCounter = Math.floor(Math.random() * 60000);
const freshIp = () => {
  ipCounter += 1;
  return `203.0.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
};

async function call(path, body, headers = {}) {
  const res = await fetch(BASE + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": freshIp(), ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return {
    status: res.status,
    headers: res.headers,
    cookie: res.headers.getSetCookie()[0]?.split(";")[0],
    json: await res.json().catch(() => null),
  };
}

async function newGuest(tag, zillaId) {
  const id = `u-${RUN}-${tag}`;
  const r = await call("/api/profile", { playerId: id, nickname: `${RUN}${tag}`, zillaId });
  assert.equal(r.status, 200, `could not create guest: ${JSON.stringify(r.json)}`);
  return { cookie: r.cookie };
}

const room = (body, who) => call("/api/matchmaking", body, who);
const saveAi = (who, extra) =>
  call(
    "/api/matches",
    { isAI: true, timeControl: "1+0", playerColor: "w", opponentName: "BlitzBot42", ...extra },
    who
  );

async function friendRoom(host, guest) {
  const created = await room({ action: "create_friend", timeControl: "3+0" }, host);
  const roomId = created.json.roomId;
  const joined = await room({ action: "join_friend", roomId }, guest);
  assert.equal(joined.json.status, "matched");
  const guestIsWhite = joined.json.playerColor === "w";
  return { roomId, white: guestIsWhite ? guest : host, black: guestIsWhite ? host : guest };
}

before(async () => {
  const r = await call("/api/health").catch(() => null);
  assert.ok(r?.json?.dbConnected, `No server with a database at ${BASE}. Start it first.`);
});

test("security headers are sent", async () => {
  const r = await call("/api/version");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal(r.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(r.headers.get("x-powered-by"), null);
});

test("broken JSON gives 400, not a server error", async () => {
  assert.equal((await call("/api/auth/signup", "{")).status, 400);
});

test("admin data needs an admin session", async () => {
  for (const p of ["overview", "users", "matches", "reports", "feedback", "analysis"]) {
    assert.equal((await call(`/api/admin/${p}`)).status, 401, p);
  }
});

test("fake bot wins are refused", async () => {
  const who = await newGuest("fake", "bogura");
  const r = await saveAi(who, { outcome: "win", reason: "Timeout (Flagged)", movesCount: 20 });
  assert.equal(r.status, 400);
});

test("a real bot win counts once and only once", async () => {
  const who = await newGuest("mate", "bogura");
  const game = { outcome: "win", reason: "Checkmate", movesSan: "e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#" };
  const first = await saveAi(who, game);
  assert.equal(first.status, 200);
  assert.equal(first.json.profile.wins, 1);
  assert.equal((await saveAi(who, game)).status, 409);
});

test("custom text cannot reach the public ticker", async () => {
  const who = await newGuest("tick", "bogura");
  const r = await saveAi(who, {
    outcome: "loss",
    reason: "Resigned",
    movesSan: "e4 e5",
    opponentName: "VISIT evil",
  });
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.json.ticker).includes("evil"));
});

test("an unknown player cannot claim a high rating", async () => {
  const c = await room({
    action: "create_friend",
    playerId: `u-${RUN}-big`,
    nickname: "Big",
    elo: 2800,
    timeControl: "1+0",
  });
  const preview = await call(`/api/matchmaking?preview=1&roomId=${c.json.roomId}`);
  assert.equal(preview.json.hostElo, 1200);
});

test("friend game: only legal moves by the right player, then the result is saved", async () => {
  const host = await newGuest("ha", "dhaka");
  const guest = await newGuest("ga", "bogura");
  const stranger = await newGuest("sa", "sylhet");
  const { roomId, white, black } = await friendRoom(host, guest);
  const move = (who, from, to, plyIndex) =>
    room({ action: "move", roomId, from, to, plyIndex }, who);

  assert.equal((await move(stranger, "e2", "e4", 0)).status, 403);
  assert.equal((await move(black, "e7", "e5", 0)).json.ok, false);
  assert.equal((await move(white, "e2", "e5", 0)).status, 400);
  assert.equal((await move(white, "f2", "f3", 0)).json.ok, true);
  assert.equal((await move(black, "e7", "e5", 1)).json.ok, true);
  assert.equal((await move(white, "g2", "g4", 2)).json.ok, true);
  const mate = await move(black, "d8", "h4", 3);
  assert.equal(mate.json.endReason, "Checkmate");

  // The loser claims a win; the server uses its own result
  const loser = await call("/api/matches", { roomId, isAI: false, outcome: "win" }, white);
  assert.equal(loser.json.impact.outcome, "loss");
  const winner = await call("/api/matches", { roomId, isAI: false, outcome: "loss" }, black);
  assert.equal(winner.json.impact.outcome, "win");
});

test("resigning before both sides move cancels the game", async () => {
  const host = await newGuest("hb", "dhaka");
  const guest = await newGuest("gb", "bogura");
  const { roomId } = await friendRoom(host, guest);
  assert.equal((await room({ action: "resign", roomId }, guest)).json.aborted, true);
  assert.equal((await call("/api/matches", { roomId, isAI: false }, host)).status, 409);
});

test("the sixth friend game in a day between two players is unrated", async () => {
  const host = await newGuest("hc", "dhaka");
  const guest = await newGuest("gc", "bogura");
  for (let game = 1; game <= 6; game++) {
    const { roomId, white, black } = await friendRoom(host, guest);
    await room({ action: "move", roomId, from: "e2", to: "e4", plyIndex: 0 }, white);
    await room({ action: "move", roomId, from: "e7", to: "e5", plyIndex: 1 }, black);
    await room({ action: "resign", roomId }, guest);
    const saver = game % 2 ? host : guest; // each player may save 6 results per 2 minutes
    const r = await call("/api/matches", { roomId, isAI: false }, saver);
    assert.equal(r.status, 200);
    assert.equal(r.json.impact.unrated, game > 5);
    if (game > 5) assert.equal(r.json.impact.personalDelta, 0);
  }
});

test("password guessing is stopped per account, even from many addresses", async () => {
  const username = `${RUN}lock`;
  await call("/api/auth/signup", { username, password: "correct-horse", zillaId: "dhaka" });
  const good = await call("/api/auth/login", { identifier: username, password: "correct-horse" });
  assert.equal(good.status, 200);
  let blocked = false;
  for (let i = 0; i < 31 && !blocked; i++) {
    const r = await call("/api/auth/login", { identifier: username, password: `wrong${i}` });
    blocked = r.status === 429;
  }
  assert.ok(blocked);
});
