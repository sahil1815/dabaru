import crypto from "node:crypto";
import { Chess } from "chess.js";
import { NextRequest, NextResponse } from "next/server";
import { type Pool, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { REACTION_CHIPS } from "@/data/rivals";
import {
  resolveAuthenticatedPlayer,
  toPublicPlayerId,
  VALID_GUEST_ID_RE,
} from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import {
  canPairProgressiveQueue,
  clampPlayerElo,
  getQueueEloRange,
  getQueueFunnelConfig,
  QUEUE_WINDOW_MAX_SEC,
} from "@/lib/elo";
import { resolveTimeout } from "@/lib/fairPlay";
import { logFriendEvent } from "@/lib/friendEvents";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";
import {
  clearRoomState,
  getTurnDelivered,
  notifyRoomChange,
  recordTurnDelivered,
  waitForRoomChange,
} from "@/lib/roomEvents";
import {
  DEFAULT_ANY_FALLBACK_TC,
  getTimeControlIncrementMs,
  getTimeControlInitialMs,
  normalizeQueueTimeControl,
  normalizeTimeControl,
  type QueueTimeControl,
  type TimeControlId,
} from "@/lib/timeControls";

function resolvePairedTimeControl(a: string, b: string): TimeControlId {
  if (a !== "any") return normalizeTimeControl(a);
  if (b !== "any") return normalizeTimeControl(b);
  return DEFAULT_ANY_FALLBACK_TC;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RoomRow extends RowDataPacket {
  room_id: string;
  status: "waiting" | "playing" | "ended";
  mode: "queue" | "friend";
  time_control: string;
  host_id: string;
  host_name: string;
  host_zilla_id: string;
  host_elo: number;
  host_color: string;
  guest_id: string | null;
  guest_name: string | null;
  guest_zilla_id: string | null;
  guest_elo: number | null;
  moves_json: string | null;
  reactions_json: string | null;
  white_ms: number;
  black_ms: number;
  host_seen_ms: number | null;
  guest_seen_ms: number | null;
  resigned_by: string | null;
  winner_color: string | null;
  end_reason: string | null;
  recorded: number;
  fen: string | null;
  merged_into_room_id: string | null;
  rematch_offered_by: string | null;
  rematch_declined_by: string | null;
  rematch_room_id: string | null;
  target_player_id?: string | null;
  created_at?: Date | string;
  wait_sec?: number;
}

function buildRematchMatchResponse(room: RoomRow, forPlayerId: string) {
  const isHost = room.host_id === forPlayerId;
  const oppZillaId = isHost ? (room.guest_zilla_id || "dhaka") : room.host_zilla_id;
  const oppDistrict = getDistrictById(oppZillaId);
  return {
    roomId: room.room_id,
    playerColor: (isHost ? room.host_color : room.host_color === "w" ? "b" : "w") as "w" | "b",
    timeControl: normalizeTimeControl(room.time_control),
    mode: room.mode,
    opponent: {
      id: toPublicPlayerId(isHost ? (room.guest_id || "") : room.host_id),
      nickname: isHost ? (room.guest_name || "Rival") : room.host_name,
      zillaId: oppDistrict.id,
      zillaName: oppDistrict.name,
      zillaBnName: oppDistrict.bnName,
      zillaCode: oppDistrict.code,
      elo: Number(isHost ? (room.guest_elo || 1200) : room.host_elo),
      streak: 0,
      isAI: false,
    },
  };
}

const REACTION_CHIP_BY_ID = new Map(REACTION_CHIPS.map((c) => [c.id, c]));
const ALLOWED_PROMOTIONS = new Set(["q", "r", "b", "n"]);

interface StoredMove {
  index: number;
  from: string;
  to: string;
  promotion?: string;
  senderId: string;
  clockMs: number;
  ts?: number;
}

interface StoredReaction {
  chip: { id: string; label: string; shortLabel: string; category: string };
  senderId: string;
  ts: number;
}

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Mid-game disconnect & AFK auto-resign thresholds (human 1v1 matches)
const DISCONNECT_WARN_MS = 10_000;
const DISCONNECT_AUTORESIGN_MS = 30_000;
const DISCONNECT_OFFTURN_WARN_MS = 60_000;
const DISCONNECT_OFFTURN_AUTORESIGN_MS = 90_000;
const LEAVE_FASTFORWARD_MS = 10_000;
const PRESENCE_WRITE_THROTTLE_MS = 4_000;
const AFK_WARN_WINDOW_MS = 30_000;
const FORCED_MOVE_AFK_LIMIT_MS = 35_000;
const FORCED_MOVE_WARN_WINDOW_MS = 20_000;
const AFK_LIMIT_BY_TC_MS: Record<TimeControlId, number | null> = {
  "1+0": null,
  "2+1": 55_000,
  "3+0": 60_000,
  "3+2": 70_000,
  "5+0": 90_000,
  "10+0": 135_000,
};

function isForcedSingleLegalMove(roomFen: string | null, moves: StoredMove[]): boolean {
  try {
    let chess: Chess;
    if (roomFen && roomFen.trim().length > 0) {
      try {
        chess = new Chess(roomFen);
      } catch {
        chess = new Chess();
        for (const mv of moves) {
          const mvPromo =
            typeof mv.promotion === "string" && ALLOWED_PROMOTIONS.has(mv.promotion)
              ? mv.promotion
              : undefined;
          chess.move({ from: mv.from, to: mv.to, ...(mvPromo ? { promotion: mvPromo } : {}) });
        }
      }
    } else {
      chess = new Chess();
      for (const mv of moves) {
        const mvPromo =
          typeof mv.promotion === "string" && ALLOWED_PROMOTIONS.has(mv.promotion)
            ? mv.promotion
            : undefined;
        chess.move({ from: mv.from, to: mv.to, ...(mvPromo ? { promotion: mvPromo } : {}) });
      }
    }
    return chess.moves().length === 1;
  } catch {
    return false;
  }
}

// Server-verified capped lag compensation & long-poll settings
const MAX_POLL_WAIT_COMP_MS = 800;
const MAX_TRANSIT_COMP_MS = 450;
const MAX_TOTAL_LAG_COMP_MS = 1_100;
const FALLBACK_TRANSIT_COMP_MS = 650;
const MIN_MOVE_COST_MS = 100;
const LONG_POLL_WAIT_MS = 2_500;

async function getLiveQueueActivity(
  pool: Pool,
  timeControl?: QueueTimeControl
): Promise<{
  onlineCount: number;
  playingCount: number;
  searchingCount: number;
  sameTcWaitingCount: number;
}> {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS online_cnt,
         SUM(CASE WHEN activity = 'playing' THEN 1 ELSE 0 END) AS playing_cnt,
         SUM(CASE WHEN activity = 'searching' THEN 1 ELSE 0 END) AS searching_cnt
       FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 90 SECOND)`
    );
    const waitingQuery =
      timeControl === "any"
        ? pool.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS waiting_cnt, COUNT(*) AS same_tc_waiting_cnt
             FROM live_rooms
             WHERE status = 'waiting'
               AND mode = 'queue'
               AND updated_at >= (NOW() - INTERVAL ? SECOND)`,
            [QUEUE_WINDOW_MAX_SEC]
          )
        : timeControl
          ? pool.query<RowDataPacket[]>(
              `SELECT
                 COUNT(*) AS waiting_cnt,
                 SUM(CASE WHEN time_control = ? OR time_control = 'any' THEN 1 ELSE 0 END) AS same_tc_waiting_cnt
               FROM live_rooms
               WHERE status = 'waiting'
                 AND mode = 'queue'
                 AND updated_at >= (NOW() - INTERVAL ? SECOND)`,
              [timeControl, QUEUE_WINDOW_MAX_SEC]
            )
          : pool.query<RowDataPacket[]>(
              `SELECT COUNT(*) AS waiting_cnt, 0 AS same_tc_waiting_cnt
               FROM live_rooms
               WHERE status = 'waiting'
                 AND mode = 'queue'
                 AND updated_at >= (NOW() - INTERVAL ? SECOND)`,
              [QUEUE_WINDOW_MAX_SEC]
            );
    const [waitingRows] = await waitingQuery;
    const waitingCnt = Number(waitingRows[0]?.waiting_cnt ?? 0);
    const sameTcWaitingCnt = Number(waitingRows[0]?.same_tc_waiting_cnt ?? 0);
    return {
      onlineCount: Math.max(1, Number(rows[0]?.online_cnt ?? 1), waitingCnt),
      playingCount: Number(rows[0]?.playing_cnt ?? 0),
      searchingCount: Math.max(Number(rows[0]?.searching_cnt ?? 0), waitingCnt),
      sameTcWaitingCount: sameTcWaitingCnt,
    };
  } catch {
    return { onlineCount: 1, playingCount: 0, searchingCount: 0, sameTcWaitingCount: 0 };
  }
}

function makeRoomId(len = 6): string {
  const bytes = crypto.randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

function parseJsonArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

async function resolveEffectivePlayerId(pool: Pool, reqPlayerId: string): Promise<string> {
  const auth = await resolveAuthenticatedPlayer(pool);
  if (auth.playerId) return auth.playerId;
  const fallback = reqPlayerId.trim().slice(0, 64);
  if (!fallback || !VALID_GUEST_ID_RE.test(fallback)) return "";
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT is_registered FROM players WHERE id = ? LIMIT 1",
    [fallback]
  );
  if (rows.length > 0 && Number(rows[0].is_registered ?? 0) === 1) {
    return "";
  }
  return fallback;
}

async function getBanStatus(
  pool: Pool,
  playerId: string
): Promise<{ banned: boolean; reason: string | null }> {
  if (!playerId) return { banned: false, reason: null };
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT is_banned, ban_reason FROM players WHERE id = ? LIMIT 1",
      [playerId]
    );
    if (rows.length > 0 && Number(rows[0].is_banned ?? 0) === 1) {
      return {
        banned: true,
        reason: rows[0].ban_reason ? String(rows[0].ban_reason) : null,
      };
    }
  } catch {
    // ignore if column missing during rollout
  }
  return { banned: false, reason: null };
}

async function resolveLockedIdentity(
  pool: Pool,
  reqPlayerId: string,
  fallbackNick: string,
  fallbackZillaId: string,
  fallbackElo: number
): Promise<{ playerId: string; nickname: string; zillaId: string; elo: number }> {
  const auth = await resolveAuthenticatedPlayer(pool);
  const candidate = auth.playerId || reqPlayerId.trim().slice(0, 64);
  const safeFallbackElo = clampPlayerElo(fallbackElo);
  const safeNick = fallbackNick.replace(/[^A-Za-z0-9_-]/g, "") || "Player";
  if (!candidate || (!auth.playerId && !VALID_GUEST_ID_RE.test(candidate))) {
    return { playerId: "", nickname: safeNick, zillaId: fallbackZillaId, elo: safeFallbackElo };
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT nickname, zilla_id, personal_elo, is_registered FROM players WHERE id = ? LIMIT 1",
    [candidate]
  );
  if (rows.length > 0) {
    const isRegistered = Number(rows[0].is_registered ?? 0) === 1;
    // Never let an unauthenticated guest borrow a registered account's rating/identity
    if (isRegistered && (!auth.isAuthenticatedUser || auth.playerId !== candidate)) {
      return { playerId: "", nickname: fallbackNick, zillaId: fallbackZillaId, elo: safeFallbackElo };
    }
    const dbZilla = String(rows[0].zilla_id || "");
    return {
      playerId: candidate,
      nickname: String(rows[0].nickname || fallbackNick).slice(0, 22),
      zillaId: DISTRICT_MAP[dbZilla] ? dbZilla : fallbackZillaId,
      elo: clampPlayerElo(Number(rows[0].personal_elo) || safeFallbackElo),
    };
  }
  // Not in the database yet: a new player always starts at 1200, whatever the client claims
  return { playerId: candidate, nickname: safeNick, zillaId: fallbackZillaId, elo: 1200 };
}

async function tryPairWaitingQueueRoom(
  pool: Pool,
  currentRoom: RoomRow,
  playerId: string
): Promise<RoomRow | null> {
  if (
    currentRoom.status !== "waiting" ||
    currentRoom.mode !== "queue" ||
    currentRoom.host_id !== playerId
  ) {
    return null;
  }

  const myElo = clampPlayerElo(Number(currentRoom.host_elo));
  const myWaitSec = Number(currentRoom.wait_sec ?? 0);
  const activity = await getLiveQueueActivity(pool);
  const isAny = currentRoom.time_control === "any";

  // Strictly pair rival Zillas only; support bidirectional 'any' format wildcard queue
  const [candidates] = isAny
    ? await pool.query<RowDataPacket[]>(
        `SELECT room_id, host_elo, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec
         FROM live_rooms
         WHERE room_id <> ?
           AND status = 'waiting'
           AND mode = 'queue'
           AND host_id <> ?
           AND host_zilla_id <> ?
           AND updated_at >= (NOW() - INTERVAL ? SECOND)
         ORDER BY CASE WHEN time_control <> 'any' THEN 0 ELSE 1 END ASC, ABS(host_elo - ?) ASC, updated_at ASC
         LIMIT 10`,
        [
          currentRoom.room_id,
          currentRoom.host_id,
          currentRoom.host_zilla_id,
          QUEUE_WINDOW_MAX_SEC,
          myElo,
        ]
      )
    : await pool.query<RowDataPacket[]>(
        `SELECT room_id, host_elo, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec
         FROM live_rooms
         WHERE room_id <> ?
           AND status = 'waiting'
           AND mode = 'queue'
           AND (time_control = ? OR time_control = 'any')
           AND host_id <> ?
           AND host_zilla_id <> ?
           AND updated_at >= (NOW() - INTERVAL ? SECOND)
         ORDER BY CASE WHEN time_control = ? THEN 0 ELSE 1 END ASC, ABS(host_elo - ?) ASC, updated_at ASC
         LIMIT 10`,
        [
          currentRoom.room_id,
          currentRoom.time_control,
          currentRoom.host_id,
          currentRoom.host_zilla_id,
          QUEUE_WINDOW_MAX_SEC,
          currentRoom.time_control,
          myElo,
        ]
      );

  const chosen = candidates.find((c) =>
    canPairProgressiveQueue(
      myElo,
      myWaitSec,
      Number(c.host_elo),
      Number(c.wait_sec ?? 0),
      activity.onlineCount
    )
  );
  if (!chosen) return null;
  const otherRoomId = String(chosen.room_id);
  if (!otherRoomId || otherRoomId === currentRoom.room_id) return null;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Lock both rooms in deterministic sorted order to make deadlocks impossible
    const [lockedRows] = await conn.query<RoomRow[]>(
      "SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec FROM live_rooms WHERE room_id IN (?, ?) ORDER BY room_id ASC FOR UPDATE",
      [currentRoom.room_id, otherRoomId]
    );
    const byId = new Map(lockedRows.map((r) => [r.room_id, r]));
    const myRoom = byId.get(currentRoom.room_id);
    const otherRoom = byId.get(otherRoomId);

    if (!myRoom) {
      await conn.commit();
      return null;
    }
    if (myRoom.status !== "waiting") {
      await conn.commit();
      return myRoom;
    }

    if (
      otherRoom &&
      otherRoom.status === "waiting" &&
      otherRoom.mode === "queue" &&
      (otherRoom.time_control === myRoom.time_control ||
        otherRoom.time_control === "any" ||
        myRoom.time_control === "any") &&
      otherRoom.host_id !== myRoom.host_id &&
      otherRoom.host_zilla_id !== myRoom.host_zilla_id &&
      canPairProgressiveQueue(
        Number(myRoom.host_elo),
        Number(myRoom.wait_sec ?? myWaitSec),
        Number(otherRoom.host_elo),
        Number(otherRoom.wait_sec ?? 0),
        activity.onlineCount
      )
    ) {
      const resolvedTc = resolvePairedTimeControl(otherRoom.time_control, myRoom.time_control);
      const resolvedInitMs = getTimeControlInitialMs(resolvedTc);
      const startNow = Date.now();
      await conn.query(
        `UPDATE live_rooms
         SET status = 'playing', time_control = ?, white_ms = ?, black_ms = ?,
             guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?,
             host_seen_ms = ?, guest_seen_ms = ?
         WHERE room_id = ?`,
        [
          resolvedTc,
          resolvedInitMs,
          resolvedInitMs,
          myRoom.host_id,
          myRoom.host_name,
          myRoom.host_zilla_id,
          myRoom.host_elo,
          startNow,
          startNow,
          otherRoom.room_id,
        ]
      );
      // Mark waiting room as merged so the host's poll seamlessly redirects to otherRoom
      await conn.query(
        "UPDATE live_rooms SET status = 'ended', merged_into_room_id = ? WHERE room_id = ?",
        [otherRoom.room_id, myRoom.room_id]
      );
      await conn.commit();
      notifyRoomChange(otherRoom.room_id);
      notifyRoomChange(myRoom.room_id);

      return {
        ...otherRoom,
        status: "playing",
        time_control: resolvedTc,
        white_ms: resolvedInitMs,
        black_ms: resolvedInitMs,
        guest_id: myRoom.host_id,
        guest_name: myRoom.host_name,
        guest_zilla_id: myRoom.host_zilla_id,
        guest_elo: Number(myRoom.host_elo),
        host_seen_ms: startNow,
        guest_seen_ms: startNow,
      };
    }

    await conn.commit();
    return null;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }
    const action = String(body.action || "");

    // Clean up old stale rooms opportunistically (2% of requests, non-blocking)
    if (Math.random() < 0.02) {
      pool
        .query("DELETE FROM live_rooms WHERE updated_at < (NOW() - INTERVAL 120 MINUTE)")
        .catch(() => {});
    }

    if (action === "seek") {
      const seekRl = await checkRateLimit(pool, {
        scope: "matchmaking_seek",
        key: getClientIpHash(req),
        limit: 20,
        windowSec: 60,
      });
      if (!seekRl.allowed) {
        return rateLimitResponse(seekRl.retryAfterSec, "Too many matchmaking attempts. Please wait a moment.");
      }

      const reqPlayerId = String(body.playerId || "").slice(0, 64);
      const reqNickname = String(body.nickname || "Player").slice(0, 22);
      const reqZillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const reqElo = clampPlayerElo(Number(body.elo) || 1200);
      const ident = await resolveLockedIdentity(pool, reqPlayerId, reqNickname, reqZillaId, reqElo);
      const { playerId, nickname, zillaId, elo } = ident;
      const seekActivity = await getLiveQueueActivity(pool);
      const funnel = getQueueFunnelConfig(seekActivity.onlineCount);
      const { min: minElo, max: maxElo } = getQueueEloRange(elo, funnel.stage1Diff);
      const seekTc = normalizeQueueTimeControl(body.timeControl);
      const isAnySeek = seekTc === "any";
      const initMs = getTimeControlInitialMs(isAnySeek ? DEFAULT_ANY_FALLBACK_TC : seekTc);

      if (!playerId) return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });

      const ban = await getBanStatus(pool, playerId);
      if (ban.banned) {
        return NextResponse.json(
          {
            ok: false,
            banned: true,
            error:
              ban.reason ||
              "Fair Play Restriction: Your account is suspended from Dabaru matches pending Fair Play verification.",
          },
          { status: 403 }
        );
      }

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        // Remove any stale duplicate waiting queue rooms owned by this player
        await conn.query(
          "DELETE FROM live_rooms WHERE host_id = ? AND mode = 'queue' AND status = 'waiting'",
          [playerId]
        );
        // Strictly pair rival Zillas only; support bidirectional 'any' format wildcard queue
        const [waiting] = isAnySeek
          ? await conn.query<RoomRow[]>(
              `SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec
               FROM live_rooms
               WHERE status = 'waiting'
                 AND mode = 'queue'
                 AND host_id <> ?
                 AND host_zilla_id <> ?
                 AND updated_at >= (NOW() - INTERVAL ? SECOND)
               ORDER BY CASE WHEN time_control <> 'any' THEN 0 ELSE 1 END ASC, ABS(host_elo - ?) ASC, updated_at ASC
               LIMIT 10 FOR UPDATE`,
              [playerId, zillaId, QUEUE_WINDOW_MAX_SEC, elo]
            )
          : await conn.query<RoomRow[]>(
              `SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec
               FROM live_rooms
               WHERE status = 'waiting'
                 AND mode = 'queue'
                 AND (time_control = ? OR time_control = 'any')
                 AND host_id <> ?
                 AND host_zilla_id <> ?
                 AND updated_at >= (NOW() - INTERVAL ? SECOND)
               ORDER BY CASE WHEN time_control = ? THEN 0 ELSE 1 END ASC, ABS(host_elo - ?) ASC, updated_at ASC
               LIMIT 10 FOR UPDATE`,
              [seekTc, playerId, zillaId, QUEUE_WINDOW_MAX_SEC, seekTc, elo]
            );

        const room = waiting.find((c) =>
          canPairProgressiveQueue(
            elo,
            0,
            Number(c.host_elo),
            Number(c.wait_sec ?? 0),
            seekActivity.onlineCount
          )
        );
        if (room) {
          const resolvedTc = resolvePairedTimeControl(room.time_control, seekTc);
          const resolvedInitMs = getTimeControlInitialMs(resolvedTc);
          const startNow = Date.now();
          await conn.query(
            `UPDATE live_rooms
             SET status = 'playing', time_control = ?, white_ms = ?, black_ms = ?,
                 guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?,
                 host_seen_ms = ?, guest_seen_ms = ?
             WHERE room_id = ?`,
            [resolvedTc, resolvedInitMs, resolvedInitMs, playerId, nickname, zillaId, elo, startNow, startNow, room.room_id]
          );
          await conn.commit();
          notifyRoomChange(room.room_id);
          const hostDistrict = getDistrictById(room.host_zilla_id);
          return NextResponse.json({
            ok: true,
            status: "matched",
            roomId: room.room_id,
            playerColor: room.host_color === "w" ? "b" : "w",
            timeControl: resolvedTc,
            opponent: {
              id: toPublicPlayerId(room.host_id),
              nickname: room.host_name,
              zillaId: hostDistrict.id,
              zillaName: hostDistrict.name,
              zillaBnName: hostDistrict.bnName,
              zillaCode: hostDistrict.code,
              elo: Number(room.host_elo),
              streak: 0,
              isAI: false,
            },
          });
        }

        const roomId = makeRoomId(8);
        const hostColor = Math.random() < 0.5 ? "w" : "b";
        await conn.query(
          `INSERT INTO live_rooms
           (room_id, status, mode, time_control, host_id, host_name, host_zilla_id, host_elo, host_color, moves_json, reactions_json, white_ms, black_ms)
           VALUES (?, 'waiting', 'queue', ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?)`,
          [roomId, seekTc, playerId, nickname, zillaId, elo, hostColor, initMs, initMs]
        );
        await conn.commit();
        const activity = await getLiveQueueActivity(pool, seekTc);
        return NextResponse.json({
          ok: true,
          status: "waiting",
          roomId,
          hostColor,
          timeControl: seekTc,
          elo,
          eloRange: { min: minElo, max: maxElo },
          onlineCount: activity.onlineCount,
          playingCount: activity.playingCount,
          searchingCount: activity.searchingCount,
          sameTcWaitingCount: activity.sameTcWaitingCount,
        });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "create_friend") {
      const createRl = await checkRateLimit(pool, {
        scope: "matchmaking_create_friend",
        key: getClientIpHash(req),
        limit: 15,
        windowSec: 300,
      });
      if (!createRl.allowed) {
        return rateLimitResponse(createRl.retryAfterSec, "Too many challenge rooms created. Please wait a moment.");
      }

      const requested = typeof body.roomId === "string" ? body.roomId.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) : "";
      const reqPlayerId = String(body.playerId || "").slice(0, 64);
      const reqNickname = String(body.nickname || "Friend").slice(0, 22);
      const reqZillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const reqElo = Math.max(400, Math.min(2800, Math.round(Number(body.elo) || 1200)));
      const rawTargetUsername =
        typeof body.targetUsername === "string" ? body.targetUsername.trim().slice(0, 32) : "";
      const ident = await resolveLockedIdentity(pool, reqPlayerId, reqNickname, reqZillaId, reqElo);
      const { playerId, nickname, zillaId, elo } = ident;
      const tc = normalizeTimeControl(body.timeControl);
      const initMs = getTimeControlInitialMs(tc);
      const hostColor = crypto.randomBytes(1)[0] < 128 ? "w" : "b";

      if (!playerId) return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });

      const ban = await getBanStatus(pool, playerId);
      if (ban.banned) {
        return NextResponse.json(
          {
            ok: false,
            banned: true,
            error:
              ban.reason ||
              "Fair Play Restriction: Your account is suspended from Dabaru matches pending Fair Play verification.",
          },
          { status: 403 }
        );
      }

      let targetPlayerId: string | null = null;
      if (rawTargetUsername) {
        const auth = await resolveAuthenticatedPlayer(pool);
        if (!auth.isAuthenticatedUser || !auth.playerId) {
          return NextResponse.json(
            { ok: false, error: "Please sign in to challenge a friend directly." },
            { status: 401 }
          );
        }
        const [tRows] = await pool.query<RowDataPacket[]>(
          `SELECT id, is_registered, COALESCE(is_banned, 0) AS is_banned
           FROM players WHERE username_lower = ? LIMIT 1`,
          [rawTargetUsername.toLowerCase()]
        );
        if (
          tRows.length === 0 ||
          Number(tRows[0].is_registered ?? 0) !== 1 ||
          Number(tRows[0].is_banned ?? 0) === 1
        ) {
          return NextResponse.json({ ok: false, error: "Friend not found." }, { status: 404 });
        }
        const candidateTargetId = String(tRows[0].id);
        const [fRows] = await pool.query<RowDataPacket[]>(
          `SELECT id FROM friendships
           WHERE status = 'accepted'
             AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
           LIMIT 1`,
          [auth.playerId, candidateTargetId, candidateTargetId, auth.playerId]
        );
        if (fRows.length === 0) {
          return NextResponse.json(
            { ok: false, error: "You can only send direct invites to accepted friends." },
            { status: 403 }
          );
        }
        targetPlayerId = candidateTargetId;
      }

      let allocatedRoomId: string | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidateId = attempt === 0 && requested.length >= 4 ? requested : makeRoomId(6);
        const [insertRes] = await pool.query<ResultSetHeader>(
          `INSERT IGNORE INTO live_rooms
           (room_id, status, mode, time_control, host_id, host_name, host_zilla_id, host_elo, host_color, target_player_id, moves_json, reactions_json, white_ms, black_ms, recorded)
           VALUES (?, 'waiting', 'friend', ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, 0)`,
          [candidateId, tc, playerId, nickname, zillaId, elo, hostColor, targetPlayerId, initMs, initMs]
        );
        if (insertRes.affectedRows > 0) {
          allocatedRoomId = candidateId;
          break;
        }
        const [existingRows] = await pool.query<RowDataPacket[]>(
          "SELECT host_id, status FROM live_rooms WHERE room_id = ? LIMIT 1",
          [candidateId]
        );
        if (
          existingRows.length > 0 &&
          String(existingRows[0].host_id) === playerId &&
          String(existingRows[0].status) === "waiting"
        ) {
          await pool.query(
            `UPDATE live_rooms
             SET host_name = ?, host_zilla_id = ?, host_elo = ?, time_control = ?, target_player_id = ?, updated_at = NOW()
             WHERE room_id = ? AND host_id = ? AND status = 'waiting'`,
            [nickname, zillaId, elo, tc, targetPlayerId, candidateId, playerId]
          );
          allocatedRoomId = candidateId;
          break;
        }
      }

      if (!allocatedRoomId) {
        return NextResponse.json(
          { ok: false, error: "Could not allocate a unique room code. Please try again." },
          { status: 409 }
        );
      }

      await pool.query(
        `INSERT INTO friend_room_logs
           (room_id, host_id, host_name, host_zilla_id, time_control, status)
         VALUES (?, ?, ?, ?, ?, 'created')
         ON DUPLICATE KEY UPDATE
           host_name = IF(host_id = VALUES(host_id), VALUES(host_name), host_name),
           host_zilla_id = IF(host_id = VALUES(host_id), VALUES(host_zilla_id), host_zilla_id),
           time_control = IF(host_id = VALUES(host_id), VALUES(time_control), time_control),
           status = IF(host_id = VALUES(host_id) AND status = 'cancelled', 'created', status)`,
        [allocatedRoomId, playerId, nickname, zillaId, tc]
      );
      if (targetPlayerId) {
        await logFriendEvent(pool, {
          eventType: "direct_challenge_sent",
          actorId: playerId,
          targetId: targetPlayerId,
          source: "friends_tab",
          roomId: allocatedRoomId,
          timeControl: tc,
        });
      }
      return NextResponse.json({ ok: true, roomId: allocatedRoomId, hostColor, timeControl: tc });
    }

    if (action === "join_friend") {
      const roomId = String(body.roomId || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
      const reqPlayerId = String(body.playerId || "").slice(0, 64);
      const reqNickname = String(body.nickname || "Friend").slice(0, 22);
      const reqZillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const reqElo = Math.max(400, Math.min(2800, Math.round(Number(body.elo) || 1200)));
      const ident = await resolveLockedIdentity(pool, reqPlayerId, reqNickname, reqZillaId, reqElo);
      const { playerId, nickname, zillaId, elo } = ident;

      if (!roomId || !playerId) {
        return NextResponse.json({ ok: false, error: "Missing roomId or playerId" }, { status: 400 });
      }

      const ban = await getBanStatus(pool, playerId);
      if (ban.banned) {
        return NextResponse.json(
          {
            ok: false,
            banned: true,
            error:
              ban.reason ||
              "Fair Play Restriction: Your account is suspended from Dabaru matches pending Fair Play verification.",
          },
          { status: 403 }
        );
      }

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT * FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({ ok: true, status: "not_found" });
        }
        const room = rows[0];
        if (room.host_id === playerId) {
          await conn.commit();
          return NextResponse.json({ ok: true, status: "self", roomId });
        }

        // Allow guest to rejoin the same active room if they refreshed
        if (room.status === "playing" && room.guest_id === playerId) {
          await conn.commit();
          const hostDistrict = getDistrictById(room.host_zilla_id);
          return NextResponse.json({
            ok: true,
            status: "matched",
            roomId,
            playerColor: room.host_color === "w" ? "b" : "w",
            timeControl: normalizeTimeControl(room.time_control),
            opponent: {
              id: toPublicPlayerId(room.host_id),
              nickname: room.host_name,
              zillaId: hostDistrict.id,
              zillaName: hostDistrict.name,
              zillaBnName: hostDistrict.bnName,
              zillaCode: hostDistrict.code,
              elo: Number(room.host_elo),
              streak: 0,
              isAI: false,
            },
          });
        }

        if (room.status === "waiting") {
          const startNow = Date.now();
          await conn.query(
            `UPDATE live_rooms
             SET status = 'playing', guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?,
                 host_seen_ms = ?, guest_seen_ms = ?
             WHERE room_id = ?`,
            [playerId, nickname, zillaId, elo, startNow, startNow, roomId]
          );
          await conn.query(
            `UPDATE friend_room_logs
             SET status = 'joined',
                 guest_id = ?,
                 guest_name = ?,
                 guest_zilla_id = ?,
                 joined_at = COALESCE(joined_at, NOW())
             WHERE room_id = ?`,
            [playerId, nickname, zillaId, roomId]
          );
          await conn.commit();
          if (room.target_player_id && String(room.target_player_id) === playerId) {
            await logFriendEvent(pool, {
              eventType: "direct_challenge_joined",
              actorId: playerId,
              targetId: String(room.host_id),
              source: "direct_invite",
              roomId,
              timeControl: normalizeTimeControl(room.time_control),
            });
          }
          notifyRoomChange(roomId);
          const hostDistrict = getDistrictById(room.host_zilla_id);
          return NextResponse.json({
            ok: true,
            status: "matched",
            roomId,
            playerColor: room.host_color === "w" ? "b" : "w",
            timeControl: normalizeTimeControl(room.time_control),
            opponent: {
              id: toPublicPlayerId(room.host_id),
              nickname: room.host_name,
              zillaId: hostDistrict.id,
              zillaName: hostDistrict.name,
              zillaBnName: hostDistrict.bnName,
              zillaCode: hostDistrict.code,
              elo: Number(room.host_elo),
              streak: 0,
              isAI: false,
            },
          });
        }

        await conn.commit();
        return NextResponse.json({ ok: true, status: "unavailable" });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "cancel") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      await pool.query(
        "DELETE FROM live_rooms WHERE room_id = ? AND host_id = ? AND status = 'waiting'",
        [roomId, playerId]
      );
      await pool.query(
        "UPDATE friend_room_logs SET status = 'cancelled' WHERE room_id = ? AND host_id = ? AND status = 'created'",
        [roomId, playerId]
      );
      return NextResponse.json({ ok: true });
    }

    if (action === "move") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      const from = String(body.from || "").trim().toLowerCase().slice(0, 2);
      const to = String(body.to || "").trim().toLowerCase().slice(0, 2);
      const rawPromotion =
        typeof body.promotion === "string" ? body.promotion.trim().toLowerCase() : "";
      const promotion = ALLOWED_PROMOTIONS.has(rawPromotion) ? rawPromotion : undefined;
      const plyIndex =
        typeof body.plyIndex === "number" && Number.isFinite(body.plyIndex)
          ? Math.max(0, Math.floor(body.plyIndex))
          : null;

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT status, time_control, fen, moves_json, host_id, guest_id, host_color, white_ms, black_ms FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({ ok: false }, { status: 404 });
        }
        const room = rows[0];
        const moves = parseJsonArray<StoredMove>(room.moves_json);

        // Idempotent retry check (runs even if room already ended so retried checkmate moves ack cleanly)
        if (plyIndex !== null && plyIndex < moves.length) {
          const existing = moves[plyIndex];
          if (
            existing &&
            existing.senderId === playerId &&
            existing.from === from &&
            existing.to === to
          ) {
            await conn.commit();
            return NextResponse.json({
              ok: true,
              alreadyStored: true,
              ended: room.status === "ended",
              index: plyIndex,
              movesCount: moves.length,
            });
          }
          if (room.status === "ended") {
            await conn.commit();
            return NextResponse.json({ ok: false, ended: true, movesCount: moves.length });
          }
          await conn.commit();
          return NextResponse.json({ ok: false, conflict: true, movesCount: moves.length });
        }

        if (room.status === "ended") {
          await conn.commit();
          return NextResponse.json({ ok: false, ended: true, movesCount: moves.length });
        }

        // A waiting room has no opponent yet, so no move may be stored in it
        if (room.status !== "playing") {
          await conn.commit();
          return NextResponse.json({ ok: false, conflict: true, movesCount: moves.length });
        }

        // Turn & order guard so out-of-order retries or wrong-turn packets can never corrupt move history
        const isHost = room.host_id === playerId;
        const isGuest = room.guest_id === playerId;
        if (!isHost && !isGuest) {
          await conn.commit();
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        const senderColor: "w" | "b" = isHost
          ? (room.host_color === "w" ? "w" : "b")
          : (room.host_color === "w" ? "b" : "w");
        const expectedTurn = moves.length % 2 === 0 ? "w" : "b";
        if (senderColor !== expectedTurn) {
          await conn.commit();
          return NextResponse.json({ ok: false, conflict: true, movesCount: moves.length });
        }
        if (plyIndex !== null && plyIndex > moves.length) {
          await conn.commit();
          return NextResponse.json({ ok: false, outOfOrder: true, movesCount: moves.length });
        }

        // Server-side chess legality validation (completely ignores client-supplied endGame)
        const replayMovesForChess = (target: Chess) => {
          for (const mv of moves) {
            const mvPromo =
              typeof mv.promotion === "string" && ALLOWED_PROMOTIONS.has(mv.promotion)
                ? mv.promotion
                : undefined;
            target.move({ from: mv.from, to: mv.to, ...(mvPromo ? { promotion: mvPromo } : {}) });
          }
        };

        let chess: Chess;
        if (room.fen && room.fen.trim().length > 0) {
          try {
            chess = new Chess(room.fen);
          } catch {
            chess = new Chess();
            replayMovesForChess(chess);
          }
        } else {
          chess = new Chess();
          replayMovesForChess(chess);
        }

        let appliedMove;
        try {
          appliedMove = chess.move({
            from,
            to,
            ...(promotion ? { promotion } : {}),
          });
        } catch {
          appliedMove = null;
        }
        if (!appliedMove) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, illegal: true, movesCount: moves.length },
            { status: 400 }
          );
        }

        // Server-authoritative clock with server-verified capped lag compensation (Chess.com/Lichess style)
        const serverNow = Date.now();
        const prevStoredClockMs = senderColor === "w" ? Number(room.white_ms) : Number(room.black_ms);
        let finalClockMs = prevStoredClockMs;
        if (moves.length >= 1) {
          const prevMove = moves[moves.length - 1];
          if (typeof prevMove?.ts === "number") {
            const rawElapsedMs = Math.max(0, serverNow - prevMove.ts);
            const deliveredTs = getTurnDelivered(roomId, moves.length);
            const pollWaitCompMs =
              deliveredTs !== null
                ? Math.min(MAX_POLL_WAIT_COMP_MS, Math.max(0, deliveredTs - prevMove.ts))
                : 0;
            const rawClientThink =
              typeof body.clientThinkMs === "number" &&
              Number.isFinite(body.clientThinkMs) &&
              body.clientThinkMs >= 0
                ? Math.round(body.clientThinkMs)
                : null;
            const observedLagMs =
              rawClientThink !== null ? Math.max(0, rawElapsedMs - rawClientThink) : pollWaitCompMs;
            const maxAllowedLagMs =
              deliveredTs !== null
                ? Math.min(MAX_TOTAL_LAG_COMP_MS, pollWaitCompMs + MAX_TRANSIT_COMP_MS)
                : FALLBACK_TRANSIT_COMP_MS;
            const compensatedLagMs = Math.min(observedLagMs, maxAllowedLagMs);
            const effectiveElapsedMs =
              rawElapsedMs <= MIN_MOVE_COST_MS
                ? rawElapsedMs
                : Math.max(MIN_MOVE_COST_MS, rawElapsedMs - compensatedLagMs);
            finalClockMs = Math.max(0, prevStoredClockMs - effectiveElapsedMs);
          }
        }

        const clockCol = senderColor === "w" ? "white_ms" : "black_ms";

        // Enforce server-side timeout: reject post-flag moves and atomically end the room
        if (moves.length >= 1 && finalClockMs <= 0) {
          chess.undo(); // the late move does not count
          const timeout = resolveTimeout(chess.fen(), senderColor);
          await conn.query(
            `UPDATE live_rooms
             SET ${clockCol} = 0,
                 status = 'ended',
                 winner_color = COALESCE(winner_color, ?),
                 end_reason = COALESCE(end_reason, ?)
             WHERE room_id = ?`,
            [timeout.winnerColor, timeout.reason, roomId]
          );
          await conn.commit();
          clearRoomState(roomId);
          return NextResponse.json({
            ok: false,
            ended: true,
            flagged: true,
            winnerColor: timeout.winnerColor,
            endReason: timeout.reason,
            movesCount: moves.length,
            whiteMs: senderColor === "w" ? 0 : Number(room.white_ms),
            blackMs: senderColor === "b" ? 0 : Number(room.black_ms),
            lastMoveTs:
              typeof moves[moves.length - 1]?.ts === "number"
                ? moves[moves.length - 1].ts!
                : null,
            serverNow,
          });
        }

        // Apply increment after verifying the player did not flag
        const incMs = getTimeControlIncrementMs(room.time_control);
        if (moves.length >= 1 && incMs > 0) {
          finalClockMs += incMs;
        }

        // Compute terminal state EXCLUSIVELY on the server
        let serverWinnerColor: "w" | "b" | "d" | null = null;
        let serverEndReason: string | null = null;
        if (chess.isCheckmate()) {
          serverWinnerColor = senderColor;
          serverEndReason = "Checkmate";
        } else if (chess.isStalemate()) {
          serverWinnerColor = "d";
          serverEndReason = "Stalemate";
        } else if (chess.isThreefoldRepetition()) {
          serverWinnerColor = "d";
          serverEndReason = "Threefold Repetition";
        } else if (chess.isInsufficientMaterial()) {
          serverWinnerColor = "d";
          serverEndReason = "Insufficient Material";
        } else if (chess.isDraw()) {
          serverWinnerColor = "d";
          serverEndReason = "50-Move Rule Draw";
        } else if (room.fen && moves.length + 1 >= 8) {
          // room.fen doesn't carry prior position history; verify threefold repetition accurately
          try {
            const fullChess = new Chess();
            replayMovesForChess(fullChess);
            fullChess.move({ from, to, ...(promotion ? { promotion } : {}) });
            if (fullChess.isThreefoldRepetition()) {
              serverWinnerColor = "d";
              serverEndReason = "Threefold Repetition";
            }
          } catch {
            // ignore replay error
          }
        }

        const nextIndex = moves.length;
        const nextFen = chess.fen();
        moves.push({
          index: nextIndex,
          from,
          to,
          promotion,
          senderId: playerId,
          clockMs: finalClockMs,
          ts: serverNow,
        });

        const nextWhiteMs = senderColor === "w" ? finalClockMs : Number(room.white_ms);
        const nextBlackMs = senderColor === "b" ? finalClockMs : Number(room.black_ms);
        const shouldEndAtomically = Boolean(serverWinnerColor && serverEndReason);

        const tabSwitches = Math.max(
          0,
          Math.min(999, Math.round(Number(body.tabSwitches) || 0))
        );
        const blurMs = Math.max(
          0,
          Math.min(3_600_000, Math.round(Number(body.blurMs) || 0))
        );
        const swCol = isHost ? "host_tab_switches" : "guest_tab_switches";
        const blurCol = isHost ? "host_blur_ms" : "guest_blur_ms";
        const persistTelemetryBestEffort = async () => {
          if (tabSwitches <= 0 && blurMs <= 0) return;
          try {
            await pool.query(
              `UPDATE live_rooms
               SET ${swCol} = GREATEST(COALESCE(${swCol}, 0), ?),
                   ${blurCol} = GREATEST(COALESCE(${blurCol}, 0), ?)
               WHERE room_id = ?`,
              [tabSwitches, blurMs, roomId]
            );
          } catch {
            // Non-fatal: telemetry must never break move delivery
          }
        };

        if (shouldEndAtomically) {
          await conn.query(
            `UPDATE live_rooms
             SET fen = ?, moves_json = ?, ${clockCol} = ?, status = 'ended',
                 winner_color = COALESCE(winner_color, ?),
                 end_reason = COALESCE(end_reason, ?)
             WHERE room_id = ?`,
            [nextFen, JSON.stringify(moves), finalClockMs, serverWinnerColor, serverEndReason, roomId]
          );
          await conn.commit();
          clearRoomState(roomId);
          await persistTelemetryBestEffort();
          return NextResponse.json({
            ok: true,
            index: nextIndex,
            movesCount: moves.length,
            clockMs: finalClockMs,
            whiteMs: nextWhiteMs,
            blackMs: nextBlackMs,
            lastMoveTs: serverNow,
            serverNow,
            ended: true,
            winnerColor: serverWinnerColor,
            endReason: serverEndReason,
          });
        }

        const mySeenCol = isHost ? "host_seen_ms" : "guest_seen_ms";
        await conn.query(
          `UPDATE live_rooms SET fen = ?, moves_json = ?, ${clockCol} = ?, ${mySeenCol} = ? WHERE room_id = ?`,
          [nextFen, JSON.stringify(moves), finalClockMs, serverNow, roomId]
        );
        await conn.commit();
        notifyRoomChange(roomId);
        await persistTelemetryBestEffort();
        return NextResponse.json({
          ok: true,
          index: nextIndex,
          movesCount: moves.length,
          clockMs: finalClockMs,
          whiteMs: nextWhiteMs,
          blackMs: nextBlackMs,
          lastMoveTs: serverNow,
          serverNow,
        });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "reaction") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      const rawChip = body.chip as { id?: unknown } | undefined;
      const chipId = typeof rawChip?.id === "string" ? rawChip.id : "";
      const canonicalChip = REACTION_CHIP_BY_ID.get(chipId);
      if (!canonicalChip) {
        return NextResponse.json({ ok: false, error: "Invalid reaction chip" }, { status: 400 });
      }
      if (!playerId) {
        return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
      }

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT host_id, guest_id, reactions_json FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({ ok: false }, { status: 404 });
        }
        const room = rows[0];
        if (room.host_id !== playerId && room.guest_id !== playerId) {
          await conn.commit();
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        const reactions = parseJsonArray<StoredReaction>(room.reactions_json);
        reactions.push({ chip: canonicalChip, senderId: playerId, ts: Date.now() });
        const trimmed = reactions.slice(-20);
        await conn.query("UPDATE live_rooms SET reactions_json = ? WHERE room_id = ?", [
          JSON.stringify(trimmed),
          roomId,
        ]);
        await conn.commit();
        notifyRoomChange(roomId);
        return NextResponse.json({ ok: true });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "leave_playing") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      if (!roomId || !playerId) {
        return NextResponse.json({ ok: true });
      }
      const [rows] = await pool.query<RoomRow[]>(
        "SELECT status, host_id, guest_id, host_color, moves_json FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length > 0) {
        const isHost = rows[0].host_id === playerId;
        const isGuest = rows[0].guest_id === playerId;
        if (!isHost && !isGuest) {
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        if (rows[0].status === "playing") {
          const moves = parseJsonArray<StoredMove>(rows[0].moves_json);
          const turnColor: "w" | "b" = moves.length % 2 === 0 ? "w" : "b";
          const myColor: "w" | "b" = isHost
            ? rows[0].host_color === "w" ? "w" : "b"
            : rows[0].host_color === "w" ? "b" : "w";
          if (myColor === turnColor) {
            const mySeenCol = isHost ? "host_seen_ms" : "guest_seen_ms";
            const fastForwardTs = Date.now() - LEAVE_FASTFORWARD_MS;
            await pool.query(
              `UPDATE live_rooms
               SET ${mySeenCol} = LEAST(COALESCE(${mySeenCol}, ?), ?)
               WHERE room_id = ? AND status = 'playing'`,
              [fastForwardTs, fastForwardTs, roomId]
            );
          }
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "resign") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      if (!roomId || !playerId) {
        return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT status, host_id, guest_id, host_color, moves_json FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({ ok: false }, { status: 404 });
        }
        const room = rows[0];
        const isHost = room.host_id === playerId;
        const isGuest = room.guest_id === playerId;
        if (!isHost && !isGuest) {
          await conn.commit();
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        if (room.status !== "playing") {
          await conn.commit();
          return NextResponse.json({ ok: true, alreadyEnded: true });
        }
        // Leaving before both sides have moved is an abort, never a rated win for the other player
        if (parseJsonArray<StoredMove>(room.moves_json).length < 2) {
          await conn.query(
            "UPDATE live_rooms SET status = 'ended', winner_color = 'a', end_reason = 'Game Aborted' WHERE room_id = ?",
            [roomId]
          );
          await conn.commit();
          clearRoomState(roomId);
          return NextResponse.json({ ok: true, aborted: true });
        }
        const winnerColor = isHost
          ? room.host_color === "w" ? "b" : "w"
          : room.host_color;
        await conn.query(
          "UPDATE live_rooms SET status = 'ended', resigned_by = ?, winner_color = ?, end_reason = 'Opponent Resigned' WHERE room_id = ?",
          [playerId, winnerColor, roomId]
        );
        await conn.commit();
        clearRoomState(roomId);
        return NextResponse.json({ ok: true });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "end_room") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      const winnerColor =
        body.winnerColor === "w" ||
        body.winnerColor === "b" ||
        body.winnerColor === "d" ||
        body.winnerColor === "a"
          ? String(body.winnerColor)
          : null;
      const reason = String(body.reason || "Game Over").slice(0, 48);
      const expectedPly =
        typeof body.expectedPly === "number" && Number.isFinite(body.expectedPly)
          ? Math.max(0, Math.floor(body.expectedPly))
          : null;

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT status, host_id, guest_id, host_color, fen, moves_json, white_ms, black_ms, winner_color, end_reason FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            alreadyEnded: true,
            winnerColor: null,
            endReason: "Room Closed",
          });
        }
        const room = rows[0];
        const isHost = room.host_id === playerId;
        const isGuest = room.guest_id === playerId;
        if (!isHost && !isGuest) {
          await conn.commit();
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        if (room.status === "ended") {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            alreadyEnded: true,
            winnerColor: room.winner_color,
            endReason: room.end_reason,
          });
        }

        const moves = parseJsonArray<StoredMove>(room.moves_json);
        const lowerReason = reason.toLowerCase();
        const isTimeoutClaim =
          (lowerReason.includes("timeout") || lowerReason.includes("flag")) &&
          (winnerColor === "w" || winnerColor === "b");

        // Only allow ply < 2 aborts or server-verified timeouts via end_room
        if (winnerColor === "a") {
          if (moves.length >= 2) {
            await conn.commit();
            return NextResponse.json(
              {
                ok: false,
                rejected: true,
                reason: "CANNOT_ABORT_AFTER_TWO_PLIES",
                totalMoves: moves.length,
              },
              { status: 400 }
            );
          }
          await conn.query(
            "UPDATE live_rooms SET status = 'ended', winner_color = COALESCE(winner_color, 'a'), end_reason = COALESCE(end_reason, ?) WHERE room_id = ?",
            [reason, roomId]
          );
          await conn.commit();
          return NextResponse.json({ ok: true, winnerColor: "a", endReason: reason });
        }

        if (!isTimeoutClaim) {
          await conn.commit();
          return NextResponse.json(
            {
              ok: false,
              rejected: true,
              reason: "BOARD_TERMINAL_SERVER_ONLY",
              totalMoves: moves.length,
            },
            { status: 400 }
          );
        }

        if (expectedPly !== null && moves.length > expectedPly) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "NEW_MOVE",
            totalMoves: moves.length,
          });
        }

        if (moves.length === 0) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "NO_MOVES",
            totalMoves: 0,
          });
        }

        const turnColor = moves.length % 2 === 0 ? "w" : "b";
        const expectedWinner = turnColor === "w" ? "b" : "w";
        if (winnerColor !== expectedWinner) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "WRONG_TURN",
            totalMoves: moves.length,
          });
        }

        const lastMove = moves[moves.length - 1];
        const serverNow = Date.now();
        if (typeof lastMove?.ts !== "number") {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "NO_CLOCK_REF",
            totalMoves: moves.length,
          });
        }
        const elapsedMs = Math.max(0, serverNow - lastMove.ts);
        const storedClockMs =
          turnColor === "w" ? Number(room.white_ms) : Number(room.black_ms);
        const serverRemainingMs = storedClockMs - elapsedMs;
        if (serverRemainingMs > 0) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "CLOCK_REMAINING",
            serverRemainingMs,
            whiteMs: Number(room.white_ms),
            blackMs: Number(room.black_ms),
            lastMoveTs: lastMove.ts,
            serverNow,
            totalMoves: moves.length,
          });
        }

        const timeout = resolveTimeout(String(room.fen || ""), turnColor);
        const flaggedClockCol = turnColor === "w" ? "white_ms" : "black_ms";
        await conn.query(
          `UPDATE live_rooms
           SET status = 'ended',
               ${flaggedClockCol} = 0,
               winner_color = COALESCE(winner_color, ?),
               end_reason = COALESCE(end_reason, ?)
           WHERE room_id = ?`,
          [timeout.winnerColor, timeout.reason, roomId]
        );
        await conn.commit();
        clearRoomState(roomId);
        return NextResponse.json({
          ok: true,
          winnerColor: timeout.winnerColor,
          endReason: timeout.reason,
        });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "rematch_offer") {
      const roomId = String(body.roomId || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      if (!roomId || !playerId) {
        return NextResponse.json({ ok: false, error: "Missing roomId or playerId" }, { status: 400 });
      }
      const ban = await getBanStatus(pool, playerId);
      if (ban.banned) {
        return NextResponse.json(
          {
            ok: false,
            banned: true,
            error:
              ban.reason ||
              "Fair Play Restriction: Your account is suspended from Dabaru matches pending Fair Play verification.",
          },
          { status: 403 }
        );
      }

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT * FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({ ok: true, status: "unavailable" });
        }
        const room = rows[0];
        const isHost = room.host_id === playerId;
        const isGuest = room.guest_id === playerId;
        if (!isHost && !isGuest) {
          await conn.commit();
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        if (!room.guest_id || room.status !== "ended") {
          await conn.commit();
          return NextResponse.json({ ok: true, status: "unavailable" });
        }
        if (room.rematch_room_id) {
          const [existingNew] = await conn.query<RoomRow[]>(
            "SELECT * FROM live_rooms WHERE room_id = ? LIMIT 1",
            [room.rematch_room_id]
          );
          await conn.commit();
          if (existingNew.length > 0) {
            return NextResponse.json({
              ok: true,
              status: "accepted",
              ...buildRematchMatchResponse(existingNew[0], playerId),
            });
          }
          return NextResponse.json({ ok: true, status: "unavailable" });
        }
        if (room.rematch_declined_by) {
          await conn.commit();
          return NextResponse.json({ ok: true, status: "declined" });
        }
        if (room.rematch_offered_by && room.rematch_offered_by !== playerId) {
          const [eloRows] = await conn.query<RowDataPacket[]>(
            "SELECT id, personal_elo FROM players WHERE id IN (?, ?)",
            [room.host_id, room.guest_id]
          );
          const eloById = new Map<string, number>();
          for (const r of eloRows) {
            eloById.set(String(r.id), clampPlayerElo(Number(r.personal_elo) || 1200));
          }
          const nextHostElo = eloById.get(room.host_id) ?? clampPlayerElo(Number(room.host_elo) || 1200);
          const nextGuestElo = eloById.get(room.guest_id) ?? clampPlayerElo(Number(room.guest_elo) || 1200);
          const newRoomId = makeRoomId(8);
          const nextHostColor = room.host_color === "w" ? "b" : "w";
          const tc = normalizeTimeControl(room.time_control);
          const initMs = getTimeControlInitialMs(tc);
          const startNow = Date.now();

          await conn.query(
            `INSERT INTO live_rooms
             (room_id, status, mode, time_control, host_id, host_name, host_zilla_id, host_elo, host_color,
              guest_id, guest_name, guest_zilla_id, guest_elo, moves_json, reactions_json, white_ms, black_ms,
              host_seen_ms, guest_seen_ms, recorded)
             VALUES (?, 'playing', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, ?, ?, 0)`,
            [
              newRoomId,
              room.mode,
              tc,
              room.host_id,
              room.host_name,
              room.host_zilla_id,
              nextHostElo,
              nextHostColor,
              room.guest_id,
              room.guest_name,
              room.guest_zilla_id,
              nextGuestElo,
              initMs,
              initMs,
              startNow,
              startNow,
            ]
          );
          await conn.query(
            "UPDATE live_rooms SET rematch_room_id = ? WHERE room_id = ?",
            [newRoomId, roomId]
          );
          await conn.commit();
          notifyRoomChange(roomId);

          const newRoomRow = {
            ...room,
            room_id: newRoomId,
            status: "playing" as const,
            host_elo: nextHostElo,
            guest_elo: nextGuestElo,
            host_color: nextHostColor,
            white_ms: initMs,
            black_ms: initMs,
            host_seen_ms: startNow,
            guest_seen_ms: startNow,
            rematch_offered_by: null,
            rematch_declined_by: null,
            rematch_room_id: null,
          } as RoomRow;
          return NextResponse.json({
            ok: true,
            status: "accepted",
            ...buildRematchMatchResponse(newRoomRow, playerId),
          });
        }

        await conn.query(
          "UPDATE live_rooms SET rematch_offered_by = ? WHERE room_id = ?",
          [playerId, roomId]
        );
        await conn.commit();
        notifyRoomChange(roomId);
        return NextResponse.json({ ok: true, status: "offered" });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "rematch_cancel") {
      const roomId = String(body.roomId || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      if (!roomId || !playerId) return NextResponse.json({ ok: true });
      const [rows] = await pool.query<RoomRow[]>(
        "SELECT host_id, guest_id FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length > 0 && (rows[0].host_id === playerId || rows[0].guest_id === playerId)) {
        await pool.query(
          "UPDATE live_rooms SET rematch_offered_by = NULL WHERE room_id = ? AND rematch_offered_by = ? AND rematch_room_id IS NULL",
          [roomId, playerId]
        );
        notifyRoomChange(roomId);
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "rematch_decline") {
      const roomId = String(body.roomId || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32);
      const playerId = await resolveEffectivePlayerId(pool, String(body.playerId || ""));
      if (!roomId || !playerId) return NextResponse.json({ ok: true });
      const [rows] = await pool.query<RoomRow[]>(
        "SELECT host_id, guest_id FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length > 0 && (rows[0].host_id === playerId || rows[0].guest_id === playerId)) {
        await pool.query(
          "UPDATE live_rooms SET rematch_declined_by = ? WHERE room_id = ? AND status = 'ended' AND rematch_room_id IS NULL",
          [playerId, roomId]
        );
        notifyRoomChange(roomId);
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[/api/matchmaking POST] error:", err);
    return NextResponse.json({ ok: false, error: "Matchmaking error" }, { status: 500 });
  }
}

async function handleGet(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const roomId =
      req.nextUrl.searchParams.get("roomId")?.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32) || "";
    const rawPlayerId = req.nextUrl.searchParams.get("playerId")?.trim() || "";
    const preview = req.nextUrl.searchParams.get("preview") === "1";
    const playerId = preview
      ? rawPlayerId.slice(0, 64)
      : await resolveEffectivePlayerId(pool, rawPlayerId);
    const sinceMove = Math.max(0, Number(req.nextUrl.searchParams.get("sinceMove") || 0));
    const sinceReactionTs = Math.max(0, Number(req.nextUrl.searchParams.get("sinceReactionTs") || 0));
    const wantWait = req.nextUrl.searchParams.get("wait") === "1";
    const wantRematch = req.nextUrl.searchParams.get("rematch") === "1";
    const wantActive = req.nextUrl.searchParams.get("active") === "1";
    const isBackground = req.nextUrl.searchParams.get("bg") === "1";

    // Auto-reconnect lookup: return player's latest live human match if still active
    if (wantActive) {
      if (!playerId) {
        return NextResponse.json({ ok: true, activeRoom: null });
      }
      const [activeRows] = await pool.query<RoomRow[]>(
        `SELECT *
         FROM live_rooms
         WHERE status = 'playing'
           AND (host_id = ? OR guest_id = ?)
           AND updated_at >= (NOW() - INTERVAL 15 MINUTE)
         ORDER BY updated_at DESC
         LIMIT 1`,
        [playerId, playerId]
      );
      if (activeRows.length === 0) {
        return NextResponse.json({ ok: true, activeRoom: null });
      }
      const active = activeRows[0];
      const isHostActive = active.host_id === playerId;
      if (
        (isHostActive && (!active.guest_id || !active.guest_zilla_id)) ||
        (!isHostActive && (!active.host_id || !active.host_zilla_id))
      ) {
        return NextResponse.json({ ok: true, activeRoom: null });
      }
      const activeMoves = parseJsonArray<StoredMove>(active.moves_json);
      const serverNowActive = Date.now();
      if (
        activeMoves.length < 2 &&
        serverNowActive - new Date(active.updated_at).getTime() >= 25_000
      ) {
        return NextResponse.json({ ok: true, activeRoom: null });
      }

      const mySeenCol = isHostActive ? "host_seen_ms" : "guest_seen_ms";
      await pool.query(
        `UPDATE live_rooms
         SET ${mySeenCol} = ?
         WHERE room_id = ? AND status = 'playing'`,
        [serverNowActive, active.room_id]
      );
      notifyRoomChange(active.room_id);

      let whiteMs = Math.max(0, Number(active.white_ms));
      let blackMs = Math.max(0, Number(active.black_ms));
      const lastMoveTsActive =
        activeMoves.length > 0 && typeof activeMoves[activeMoves.length - 1]?.ts === "number"
          ? activeMoves[activeMoves.length - 1].ts!
          : null;
      if (activeMoves.length >= 1 && lastMoveTsActive !== null) {
        const elapsed = Math.max(0, serverNowActive - lastMoveTsActive);
        const turnColor: "w" | "b" = activeMoves.length % 2 === 0 ? "w" : "b";
        if (turnColor === "w") whiteMs = Math.max(0, whiteMs - elapsed);
        else blackMs = Math.max(0, blackMs - elapsed);
      }

      const oppId = isHostActive ? active.guest_id! : active.host_id;
      const oppName = isHostActive ? active.guest_name || "Rival" : active.host_name;
      const oppZillaId = isHostActive ? active.guest_zilla_id! : active.host_zilla_id;
      const oppElo = Number(isHostActive ? active.guest_elo || 1200 : active.host_elo || 1200);
      const oppDistrict = getDistrictById(oppZillaId);

      return NextResponse.json({
        ok: true,
        activeRoom: {
          roomId: active.room_id,
          playerColor: isHostActive
            ? active.host_color
            : active.host_color === "w"
              ? "b"
              : "w",
          timeControl: normalizeTimeControl(active.time_control),
          matchMode: active.mode === "friend" ? "friend" : "queue",
          opponent: {
            id: toPublicPlayerId(oppId),
            nickname: oppName,
            zillaId: oppDistrict.id,
            zillaName: oppDistrict.name,
            zillaBnName: oppDistrict.bnName,
            zillaCode: oppDistrict.code,
            elo: oppElo,
            streak: 0,
            isAI: false,
          },
          moves: activeMoves.map((m, idx) => ({
            index: typeof m.index === "number" ? m.index : idx,
            from: m.from,
            to: m.to,
            promotion: m.promotion,
          })),
          whiteMs,
          blackMs,
          lastMoveTs: lastMoveTsActive,
          serverNow: serverNowActive,
        },
      });
    }

    if (!roomId) return NextResponse.json({ ok: false, error: "Missing roomId" }, { status: 400 });

    const [rows] = await pool.query<RoomRow[]>(
      "SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec FROM live_rooms WHERE room_id = ? LIMIT 1",
      [roomId]
    );

    if (preview) {
      if (rows.length === 0) {
        return NextResponse.json({ ok: true, exists: false });
      }
      const room = rows[0];
      const d = getDistrictById(room.host_zilla_id);
      return NextResponse.json({
        ok: true,
        exists: true,
        roomId: room.room_id,
        status: room.status,
        mode: room.mode,
        timeControl: normalizeTimeControl(room.time_control),
        hostName: room.host_name,
        hostZillaId: d.id,
        hostZillaName: d.name,
        hostZillaBnName: d.bnName,
        hostElo: Number(room.host_elo),
      });
    }

    if (rows.length === 0) {
      return NextResponse.json(
        wantRematch ? { ok: true, rematchState: "unavailable" } : { ok: true, status: "ended" }
      );
    }
    let room = rows[0];

    if (wantRematch) {
      const isParticipant = room.host_id === playerId || room.guest_id === playerId;
      if (!isParticipant) {
        return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
      }
      if (room.rematch_room_id) {
        const [newRows] = await pool.query<RoomRow[]>(
          "SELECT * FROM live_rooms WHERE room_id = ? LIMIT 1",
          [room.rematch_room_id]
        );
        if (newRows.length > 0) {
          return NextResponse.json({
            ok: true,
            rematchState: "accepted",
            ...buildRematchMatchResponse(newRows[0], playerId),
          });
        }
        return NextResponse.json({ ok: true, rematchState: "unavailable" });
      }
      if (room.rematch_declined_by) {
        return NextResponse.json({
          ok: true,
          rematchState: "declined",
          declinedByMe: room.rematch_declined_by === playerId,
        });
      }
      if (room.rematch_offered_by) {
        return NextResponse.json({
          ok: true,
          rematchState:
            room.rematch_offered_by === playerId ? "offered_by_me" : "offered_by_opponent",
        });
      }
      return NextResponse.json({ ok: true, rematchState: "idle" });
    }

    // Follow transparent queue-merge redirect for the host of a merged waiting room
    if (room.merged_into_room_id && room.host_id === playerId) {
      const [mergedRows] = await pool.query<RoomRow[]>(
        "SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec FROM live_rooms WHERE room_id = ? LIMIT 1",
        [room.merged_into_room_id]
      );
      if (mergedRows.length > 0) {
        room = mergedRows[0];
      }
    }

    let activeRoomId = room.room_id;
    let isHost = room.host_id === playerId;

    // Keep waiting room alive while host actively polls, and resolve simultaneous queue seeks
    if (isHost && room.status === "waiting") {
      await pool.query("UPDATE live_rooms SET updated_at = NOW() WHERE room_id = ?", [activeRoomId]);
      if (room.mode === "queue") {
        const paired = await tryPairWaitingQueueRoom(pool, room, playerId);
        if (paired) {
          room = paired;
          activeRoomId = room.room_id;
          isHost = room.host_id === playerId;
        }
      }
    }

    let rawMovesJson = room.moves_json ?? "[]";
    let rawMoves = parseJsonArray<StoredMove>(room.moves_json);
    let lastMoveTs =
      rawMoves.length > 0 && typeof rawMoves[rawMoves.length - 1]?.ts === "number"
        ? rawMoves[rawMoves.length - 1].ts!
        : null;
    let serverNow = Date.now();
    const isGuest = room.guest_id === playerId;
    const normalizedTc = normalizeTimeControl(room.time_control);

    // Update presence first so opponent sees us online while we hold a short long-poll.
    // Do NOT refresh presence if a player backgrounds the tab on their own turn (stops rage-stall loophole).
    if (room.status === "playing" && (isHost || isGuest)) {
      const preTurnColor: "w" | "b" = rawMoves.length % 2 === 0 ? "w" : "b";
      const myColor: "w" | "b" = isHost
        ? (room.host_color === "w" ? "w" : "b")
        : (room.host_color === "w" ? "b" : "w");
      const isBgOnMyTurn = isBackground && myColor === preTurnColor;
      const mySeenCol = isHost ? "host_seen_ms" : "guest_seen_ms";
      const myPrevSeen = isHost ? room.host_seen_ms : room.guest_seen_ms;
      if (!isBgOnMyTurn && (!myPrevSeen || serverNow - Number(myPrevSeen) >= PRESENCE_WRITE_THROTTLE_MS)) {
        await pool.query(
          `UPDATE live_rooms SET ${mySeenCol} = ? WHERE room_id = ? AND status = 'playing'`,
          [serverNow, activeRoomId]
        );
      }

      // Instant low-latency long-poll: hold up to 2.5s when waiting for opponent's move
      if (wantWait) {
        const hasNewMovesNow = rawMoves.some(
          (m, idx) => (typeof m.index === "number" ? m.index : idx) >= sinceMove && m.senderId !== playerId
        );
        const currentReactions = parseJsonArray<StoredReaction>(room.reactions_json);
        const hasNewReactionsNow = currentReactions.some(
          (r) => r.ts > sinceReactionTs && r.senderId !== playerId
        );
        const oppPrevSeenNow = isHost ? room.guest_seen_ms : room.host_seen_ms;
        const oppOfflineNow =
          oppPrevSeenNow !== null && Number.isFinite(Number(oppPrevSeenNow))
            ? Math.max(0, serverNow - Number(oppPrevSeenNow))
            : 0;
        const afkLimitNow = AFK_LIMIT_BY_TC_MS[normalizedTc];
        const idleNow = lastMoveTs !== null ? Math.max(0, serverNow - lastMoveTs) : 0;
        const isForcedNow =
          rawMoves.length >= 2 &&
          afkLimitNow !== null &&
          idleNow >= FORCED_MOVE_AFK_LIMIT_MS - FORCED_MOVE_WARN_WINDOW_MS &&
          isForcedSingleLegalMove(room.fen, rawMoves);
        const nearTimeoutOrDisconnect =
          (rawMoves.length < 2 && oppOfflineNow >= 20_000) ||
          (rawMoves.length >= 2 && oppOfflineNow >= DISCONNECT_WARN_MS) ||
          (rawMoves.length >= 2 && afkLimitNow !== null && idleNow >= afkLimitNow - AFK_WARN_WINDOW_MS) ||
          isForcedNow;

        if (
          myColor !== preTurnColor &&
          !hasNewMovesNow &&
          !hasNewReactionsNow &&
          !nearTimeoutOrDisconnect
        ) {
          const woken = await waitForRoomChange(activeRoomId, LONG_POLL_WAIT_MS, req.signal);
          if (woken) {
            const [freshRows] = await pool.query<RoomRow[]>(
              "SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec FROM live_rooms WHERE room_id = ? LIMIT 1",
              [activeRoomId]
            );
            if (freshRows.length > 0) {
              room = freshRows[0];
              rawMovesJson = room.moves_json ?? "[]";
              rawMoves = parseJsonArray<StoredMove>(room.moves_json);
              lastMoveTs =
                rawMoves.length > 0 && typeof rawMoves[rawMoves.length - 1]?.ts === "number"
                  ? rawMoves[rawMoves.length - 1].ts!
                  : null;
              serverNow = Date.now();
            }
          } else {
            serverNow = Date.now();
          }
        }
      }
    }

    let opponentDisconnectRemSec: number | null = null;
    let inactivityRemSec: number | null = null;
    let inactivityColor: "w" | "b" | null = null;

    if (room.status === "playing" && (isHost || isGuest)) {
      const oppPrevSeen = isHost ? room.guest_seen_ms : room.host_seen_ms;

      // Ply 0-1 abandonment: if opponent goes offline > 25s before both sides move, abort cleanly
      if (rawMoves.length < 2) {
        if (oppPrevSeen !== null && Number.isFinite(Number(oppPrevSeen))) {
          const oppOfflineMs = Math.max(0, serverNow - Number(oppPrevSeen));
          const idleSinceMoveMs =
            lastMoveTs !== null ? Math.max(0, serverNow - lastMoveTs) : oppOfflineMs;
          if (oppOfflineMs >= 25_000 && idleSinceMoveMs >= 25_000) {
            const [abortRes] = await pool.query<ResultSetHeader>(
              `UPDATE live_rooms
               SET status = 'ended',
                   winner_color = COALESCE(winner_color, 'a'),
                   end_reason = COALESCE(end_reason, 'Game Aborted (No Move)')
               WHERE room_id = ? AND status = 'playing' AND COALESCE(moves_json, '[]') = ?`,
              [activeRoomId, rawMovesJson]
            );
            if (abortRes.affectedRows > 0) {
              room.status = "ended";
              room.winner_color = room.winner_color || "a";
              room.end_reason = room.end_reason || "Game Aborted (No Move)";
            }
          }
        }
      }

      // Mid-game disconnect & AFK auto-resign only apply once both sides have moved (ply >= 2)
      if (room.status === "playing" && rawMoves.length >= 2) {
        const turnColor: "w" | "b" = rawMoves.length % 2 === 0 ? "w" : "b";
        const oppColor: "w" | "b" = isHost
          ? room.host_color === "w" ? "b" : "w"
          : room.host_color === "w" ? "w" : "b";
        const isOppTurn = oppColor === turnColor;
        const disconnectLimitMs = isOppTurn
          ? DISCONNECT_AUTORESIGN_MS
          : DISCONNECT_OFFTURN_AUTORESIGN_MS;
        const disconnectWarnMs = isOppTurn ? DISCONNECT_WARN_MS : DISCONNECT_OFFTURN_WARN_MS;

        if (oppPrevSeen !== null && Number.isFinite(Number(oppPrevSeen))) {
          const oppOfflineMs = Math.max(0, serverNow - Number(oppPrevSeen));
          if (oppOfflineMs >= disconnectLimitMs) {
            const winColor = isHost ? room.host_color : room.host_color === "w" ? "b" : "w";
            const [endRes] = await pool.query<ResultSetHeader>(
              `UPDATE live_rooms
               SET status = 'ended',
                   winner_color = COALESCE(winner_color, ?),
                   end_reason = COALESCE(end_reason, 'Opponent Abandoned')
               WHERE room_id = ? AND status = 'playing' AND COALESCE(moves_json, '[]') = ?`,
              [winColor, activeRoomId, rawMovesJson]
            );
            if (endRes.affectedRows > 0) {
              room.status = "ended";
              room.winner_color = room.winner_color || winColor;
              room.end_reason = room.end_reason || "Opponent Abandoned";
              clearRoomState(activeRoomId);
            }
          } else if (oppOfflineMs >= disconnectWarnMs) {
            opponentDisconnectRemSec = Math.max(
              1,
              Math.ceil((disconnectLimitMs - oppOfflineMs) / 1000)
            );
          }
        }

        if (room.status === "playing" && lastMoveTs !== null) {
          const baseAfkLimitMs = AFK_LIMIT_BY_TC_MS[normalizedTc];
          if (baseAfkLimitMs !== null) {
            const idleMs = Math.max(0, serverNow - lastMoveTs);
            const isForced =
              idleMs >= FORCED_MOVE_AFK_LIMIT_MS - FORCED_MOVE_WARN_WINDOW_MS &&
              isForcedSingleLegalMove(room.fen, rawMoves);
            const effectiveAfkLimitMs = isForced
              ? Math.min(baseAfkLimitMs, FORCED_MOVE_AFK_LIMIT_MS)
              : baseAfkLimitMs;
            const effectiveWarnWindowMs = isForced
              ? FORCED_MOVE_WARN_WINDOW_MS
              : AFK_WARN_WINDOW_MS;
            if (idleMs >= effectiveAfkLimitMs) {
              const winColor = turnColor === "w" ? "b" : "w";
              const [endRes] = await pool.query<ResultSetHeader>(
                `UPDATE live_rooms
                 SET status = 'ended',
                     winner_color = COALESCE(winner_color, ?),
                     end_reason = COALESCE(end_reason, 'Inactivity Auto-Resign')
                 WHERE room_id = ? AND status = 'playing' AND COALESCE(moves_json, '[]') = ?`,
                [winColor, activeRoomId, rawMovesJson]
              );
              if (endRes.affectedRows > 0) {
                room.status = "ended";
                room.winner_color = room.winner_color || winColor;
                room.end_reason = room.end_reason || "Inactivity Auto-Resign";
                clearRoomState(activeRoomId);
              }
            } else if (effectiveAfkLimitMs - idleMs <= effectiveWarnWindowMs) {
              inactivityRemSec = Math.max(1, Math.ceil((effectiveAfkLimitMs - idleMs) / 1000));
              inactivityColor = turnColor;
            }
          }
        }
      }
    }

    const newMoves = rawMoves
      .map((m, idx) => ({
        index: typeof m.index === "number" ? m.index : idx,
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        senderId: m.senderId,
        clockMs: m.clockMs,
      }))
      .filter((m) => m.index >= sinceMove && m.senderId !== playerId)
      .map((m) => ({
        index: m.index,
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        clockMs: m.clockMs,
        senderId: toPublicPlayerId(m.senderId),
        isSelf: false,
      }));
    // Record exact server delivery timestamp once when this player receives the opponent's move
    if (room.status === "playing" && (isHost || isGuest) && newMoves.length > 0) {
      const turnColorNow: "w" | "b" = rawMoves.length % 2 === 0 ? "w" : "b";
      const myColorNow: "w" | "b" = isHost
        ? (room.host_color === "w" ? "w" : "b")
        : (room.host_color === "w" ? "b" : "w");
      if (myColorNow === turnColorNow) {
        recordTurnDelivered(activeRoomId, rawMoves.length, serverNow);
      }
    }

    const reactions = parseJsonArray<StoredReaction>(room.reactions_json);
    const newReactions = reactions
      .filter((r) => r.ts > sinceReactionTs && r.senderId !== playerId)
      .map((r) => ({
        chip: r.chip,
        ts: r.ts,
        senderId: toPublicPlayerId(r.senderId),
        isSelf: false,
      }));

    let opponent = null;
    if (room.status !== "waiting") {
      if (isHost && room.guest_id && room.guest_zilla_id) {
        const d = getDistrictById(room.guest_zilla_id);
        opponent = {
          id: toPublicPlayerId(room.guest_id),
          nickname: room.guest_name || "Rival",
          zillaId: d.id,
          zillaName: d.name,
          zillaBnName: d.bnName,
          zillaCode: d.code,
          elo: Number(room.guest_elo || 1200),
          streak: 0,
          isAI: false,
        };
      } else if (!isHost) {
        const d = getDistrictById(room.host_zilla_id);
        opponent = {
          id: toPublicPlayerId(room.host_id),
          nickname: room.host_name,
          zillaId: d.id,
          zillaName: d.name,
          zillaBnName: d.bnName,
          zillaCode: d.code,
          elo: Number(room.host_elo),
          streak: 0,
          isAI: false,
        };
      }
    }

    return NextResponse.json({
      ok: true,
      roomId: room.room_id,
      status: room.status,
      timeControl: normalizedTc,
      playerColor: isHost ? room.host_color : room.host_color === "w" ? "b" : "w",
      opponent,
      newMoves,
      totalMoves: rawMoves.length,
      whiteMs: Number(room.white_ms),
      blackMs: Number(room.black_ms),
      lastMoveTs,
      serverNow,
      opponentDisconnectRemSec,
      inactivityRemSec,
      inactivityColor,
      newReactions,
      resignedByOpponent: Boolean(room.resigned_by && room.resigned_by !== playerId),
      winnerColor: room.winner_color,
      endReason: room.end_reason,
    });
  } catch (err) {
    console.error("[/api/matchmaking GET] error:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function GET(req: NextRequest) {
  const res = await handleGet(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
