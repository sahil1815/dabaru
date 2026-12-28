import { NextRequest, NextResponse } from "next/server";
import { type Pool, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import {
  canPairProgressiveQueue,
  clampPlayerElo,
  getQueueEloRange,
  getQueueFunnelConfig,
  QUEUE_WINDOW_MAX_SEC,
} from "@/lib/elo";
import { getTimeControlInitialMs, normalizeTimeControl, type TimeControlId } from "@/lib/timeControls";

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
  wait_sec?: number;
}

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
const LEAVE_FASTFORWARD_MS = 15_000;
const PRESENCE_WRITE_THROTTLE_MS = 4_000;
const AFK_WARN_WINDOW_MS = 20_000;
const AFK_LIMIT_BY_TC_MS: Record<TimeControlId, number | null> = {
  "1+0": null,
  "3+0": 75_000,
  "5+0": 105_000,
  "10+0": 165_000,
};

async function getLiveQueueActivity(
  pool: Pool,
  timeControl?: TimeControlId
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
    const waitingQuery = timeControl
      ? pool.query<RowDataPacket[]>(
          `SELECT
             COUNT(*) AS waiting_cnt,
             SUM(CASE WHEN time_control = ? THEN 1 ELSE 0 END) AS same_tc_waiting_cnt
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
  let out = "";
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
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
  const userSession = await getSessionFromCookies(pool, "user");
  return (userSession?.playerId || reqPlayerId).trim().slice(0, 64);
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
  const userSession = await getSessionFromCookies(pool, "user");
  const playerId = (userSession?.playerId || reqPlayerId).trim().slice(0, 64);
  const safeFallbackElo = clampPlayerElo(fallbackElo);
  if (!playerId) {
    return { playerId: "", nickname: fallbackNick, zillaId: fallbackZillaId, elo: safeFallbackElo };
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT nickname, zilla_id, personal_elo, is_registered FROM players WHERE id = ? LIMIT 1",
    [playerId]
  );
  if (rows.length > 0) {
    const isRegistered = Number(rows[0].is_registered ?? 0) === 1;
    // Never let an unauthenticated guest borrow a registered account's rating/identity
    if (!isRegistered || userSession?.playerId === playerId) {
      const dbZilla = String(rows[0].zilla_id || "");
      return {
        playerId,
        nickname: String(rows[0].nickname || fallbackNick).slice(0, 22),
        zillaId: DISTRICT_MAP[dbZilla] ? dbZilla : fallbackZillaId,
        elo: clampPlayerElo(Number(rows[0].personal_elo) || safeFallbackElo),
      };
    }
  }
  return { playerId, nickname: fallbackNick, zillaId: fallbackZillaId, elo: safeFallbackElo };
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

  // Strictly pair rival Zillas only, expanding allowed ELO gap dynamically based on live liquidity
  const [candidates] = await pool.query<RowDataPacket[]>(
    `SELECT room_id, host_elo, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec
     FROM live_rooms
     WHERE room_id <> ?
       AND status = 'waiting'
       AND mode = 'queue'
       AND time_control = ?
       AND host_id <> ?
       AND host_zilla_id <> ?
       AND updated_at >= (NOW() - INTERVAL ? SECOND)
     ORDER BY ABS(host_elo - ?) ASC, updated_at ASC
     LIMIT 10`,
    [
      currentRoom.room_id,
      currentRoom.time_control,
      currentRoom.host_id,
      currentRoom.host_zilla_id,
      QUEUE_WINDOW_MAX_SEC,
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
      otherRoom.time_control === myRoom.time_control &&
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
      const startNow = Date.now();
      await conn.query(
        `UPDATE live_rooms
         SET status = 'playing', guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?,
             host_seen_ms = ?, guest_seen_ms = ?
         WHERE room_id = ?`,
        [
          myRoom.host_id,
          myRoom.host_name,
          myRoom.host_zilla_id,
          myRoom.host_elo,
          startNow,
          startNow,
          otherRoom.room_id,
        ]
      );
      // Delete ONLY my waiting room so the other player's poll seamlessly sees otherRoom.status === 'playing'
      await conn.query("DELETE FROM live_rooms WHERE room_id = ?", [myRoom.room_id]);
      await conn.commit();

      return {
        ...otherRoom,
        status: "playing",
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
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");

    // Clean up old stale rooms opportunistically (2% of requests, non-blocking)
    if (Math.random() < 0.02) {
      pool
        .query("DELETE FROM live_rooms WHERE updated_at < (NOW() - INTERVAL 120 MINUTE)")
        .catch(() => {});
    }

    if (action === "seek") {
      const reqPlayerId = String(body.playerId || "").slice(0, 64);
      const reqNickname = String(body.nickname || "Player").slice(0, 22);
      const reqZillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const reqElo = clampPlayerElo(Number(body.elo) || 1200);
      const ident = await resolveLockedIdentity(pool, reqPlayerId, reqNickname, reqZillaId, reqElo);
      const { playerId, nickname, zillaId, elo } = ident;
      const seekActivity = await getLiveQueueActivity(pool);
      const funnel = getQueueFunnelConfig(seekActivity.onlineCount);
      const { min: minElo, max: maxElo } = getQueueEloRange(elo, funnel.stage1Diff);
      const tc = normalizeTimeControl(body.timeControl);
      const initMs = getTimeControlInitialMs(tc);

      if (!playerId) return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });

      const ban = await getBanStatus(pool, playerId);
      if (ban.banned) {
        return NextResponse.json(
          {
            ok: false,
            banned: true,
            error:
              ban.reason ||
              "Fair Play Restriction: Your account is suspended from human matches.",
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
        // Strictly pair rival Zillas only using auto-scaling progressive ELO funnel for instant 0ms joins
        const [waiting] = await conn.query<RoomRow[]>(
          `SELECT *, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS wait_sec
           FROM live_rooms
           WHERE status = 'waiting'
             AND mode = 'queue'
             AND time_control = ?
             AND host_id <> ?
             AND host_zilla_id <> ?
             AND updated_at >= (NOW() - INTERVAL ? SECOND)
           ORDER BY ABS(host_elo - ?) ASC, updated_at ASC
           LIMIT 10 FOR UPDATE`,
          [tc, playerId, zillaId, QUEUE_WINDOW_MAX_SEC, elo]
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
          const startNow = Date.now();
          await conn.query(
            `UPDATE live_rooms
             SET status = 'playing', guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?,
                 host_seen_ms = ?, guest_seen_ms = ?
             WHERE room_id = ?`,
            [playerId, nickname, zillaId, elo, startNow, startNow, room.room_id]
          );
          await conn.commit();
          const hostDistrict = getDistrictById(room.host_zilla_id);
          return NextResponse.json({
            ok: true,
            status: "matched",
            roomId: room.room_id,
            playerColor: room.host_color === "w" ? "b" : "w",
            timeControl: tc,
            opponent: {
              id: room.host_id,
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
          [roomId, tc, playerId, nickname, zillaId, elo, hostColor, initMs, initMs]
        );
        await conn.commit();
        const activity = await getLiveQueueActivity(pool, tc);
        return NextResponse.json({
          ok: true,
          status: "waiting",
          roomId,
          hostColor,
          timeControl: tc,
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
      const requested = typeof body.roomId === "string" ? body.roomId.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) : "";
      const roomId = requested.length >= 4 ? requested : makeRoomId(6);
      const reqPlayerId = String(body.playerId || "").slice(0, 64);
      const reqNickname = String(body.nickname || "Friend").slice(0, 22);
      const reqZillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const reqElo = Math.max(400, Math.min(2800, Math.round(Number(body.elo) || 1200)));
      const ident = await resolveLockedIdentity(pool, reqPlayerId, reqNickname, reqZillaId, reqElo);
      const { playerId, nickname, zillaId, elo } = ident;
      const tc = normalizeTimeControl(body.timeControl);
      const initMs = getTimeControlInitialMs(tc);
      const hostColor = Math.random() < 0.5 ? "w" : "b";

      if (!playerId) return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });

      const ban = await getBanStatus(pool, playerId);
      if (ban.banned) {
        return NextResponse.json(
          {
            ok: false,
            banned: true,
            error:
              ban.reason ||
              "Fair Play Restriction: Your account is suspended from human matches.",
          },
          { status: 403 }
        );
      }

      await pool.query(
        `INSERT INTO live_rooms
         (room_id, status, mode, time_control, host_id, host_name, host_zilla_id, host_elo, host_color, moves_json, reactions_json, white_ms, black_ms, recorded)
         VALUES (?, 'waiting', 'friend', ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?, 0)
         ON DUPLICATE KEY UPDATE
           status = IF(host_id = VALUES(host_id), 'waiting', status),
           host_name = IF(host_id = VALUES(host_id), VALUES(host_name), host_name),
           host_zilla_id = IF(host_id = VALUES(host_id), VALUES(host_zilla_id), host_zilla_id),
           host_elo = IF(host_id = VALUES(host_id), VALUES(host_elo), host_elo),
           time_control = IF(host_id = VALUES(host_id), VALUES(time_control), time_control),
           updated_at = NOW()`,
        [roomId, tc, playerId, nickname, zillaId, elo, hostColor, initMs, initMs]
      );
      await pool.query(
        `INSERT INTO friend_room_logs
           (room_id, host_id, host_name, host_zilla_id, time_control, status)
         VALUES (?, ?, ?, ?, ?, 'created')
         ON DUPLICATE KEY UPDATE
           host_name = IF(host_id = VALUES(host_id), VALUES(host_name), host_name),
           host_zilla_id = IF(host_id = VALUES(host_id), VALUES(host_zilla_id), host_zilla_id),
           time_control = IF(host_id = VALUES(host_id), VALUES(time_control), time_control),
           status = IF(host_id = VALUES(host_id) AND status = 'cancelled', 'created', status)`,
        [roomId, playerId, nickname, zillaId, tc]
      );
      return NextResponse.json({ ok: true, roomId, hostColor, timeControl: tc });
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
              "Fair Play Restriction: Your account is suspended from human matches.",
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
              id: room.host_id,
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
          const hostDistrict = getDistrictById(room.host_zilla_id);
          return NextResponse.json({
            ok: true,
            status: "matched",
            roomId,
            playerColor: room.host_color === "w" ? "b" : "w",
            timeControl: normalizeTimeControl(room.time_control),
            opponent: {
              id: room.host_id,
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
      const from = String(body.from || "").slice(0, 2);
      const to = String(body.to || "").slice(0, 2);
      const promotion = body.promotion ? String(body.promotion).slice(0, 1) : undefined;
      const plyIndex =
        typeof body.plyIndex === "number" && Number.isFinite(body.plyIndex)
          ? Math.max(0, Math.floor(body.plyIndex))
          : null;
      const rawEndGame =
        body.endGame && typeof body.endGame === "object"
          ? (body.endGame as { winnerColor?: unknown; reason?: unknown })
          : null;
      const endWinnerColor =
        rawEndGame?.winnerColor === "w" ||
        rawEndGame?.winnerColor === "b" ||
        rawEndGame?.winnerColor === "d"
          ? rawEndGame.winnerColor
          : null;
      const endReason =
        typeof rawEndGame?.reason === "string" && rawEndGame.reason.trim().length > 0
          ? rawEndGame.reason.trim().slice(0, 48)
          : null;

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT status, moves_json, host_id, guest_id, host_color, white_ms, black_ms FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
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

        // Turn & order guard so out-of-order retries or wrong-turn packets can never corrupt move history
        const isHost = room.host_id === playerId;
        const isGuest = room.guest_id === playerId;
        if (!isHost && !isGuest) {
          await conn.commit();
          return NextResponse.json({ ok: false, error: "Not a room participant" }, { status: 403 });
        }
        const senderColor = isHost ? room.host_color : room.host_color === "w" ? "b" : "w";
        const expectedTurn = moves.length % 2 === 0 ? "w" : "b";
        if (senderColor !== expectedTurn) {
          await conn.commit();
          return NextResponse.json({ ok: false, conflict: true, movesCount: moves.length });
        }
        if (plyIndex !== null && plyIndex > moves.length) {
          await conn.commit();
          return NextResponse.json({ ok: false, outOfOrder: true, movesCount: moves.length });
        }

        // 100% server-authoritative clock computation (client-sent clockRemainingMs is ignored)
        const serverNow = Date.now();
        const prevStoredClockMs = senderColor === "w" ? Number(room.white_ms) : Number(room.black_ms);
        let finalClockMs = prevStoredClockMs;
        if (moves.length >= 1) {
          const prevMove = moves[moves.length - 1];
          if (typeof prevMove?.ts === "number") {
            const elapsedMs = Math.max(0, serverNow - prevMove.ts);
            finalClockMs = Math.max(0, prevStoredClockMs - elapsedMs);
          }
        }

        const clockCol = senderColor === "w" ? "white_ms" : "black_ms";

        // Enforce server-side timeout: reject post-flag moves and atomically end the room
        if (moves.length >= 1 && finalClockMs <= 0) {
          const timeoutWinner: "w" | "b" = senderColor === "w" ? "b" : "w";
          await conn.query(
            `UPDATE live_rooms
             SET ${clockCol} = 0,
                 status = 'ended',
                 winner_color = COALESCE(winner_color, ?),
                 end_reason = COALESCE(end_reason, 'Timeout (Flagged)')
             WHERE room_id = ?`,
            [timeoutWinner, roomId]
          );
          await conn.commit();
          return NextResponse.json({
            ok: false,
            ended: true,
            flagged: true,
            winnerColor: timeoutWinner,
            endReason: "Timeout (Flagged)",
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

        const nextIndex = moves.length;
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
        const shouldEndAtomically = Boolean(
          endWinnerColor &&
            endReason &&
            (endWinnerColor === "d" || endWinnerColor === senderColor)
        );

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
             SET moves_json = ?, ${clockCol} = ?, status = 'ended',
                 winner_color = COALESCE(winner_color, ?),
                 end_reason = COALESCE(end_reason, ?)
             WHERE room_id = ?`,
            [JSON.stringify(moves), finalClockMs, endWinnerColor, endReason, roomId]
          );
          await conn.commit();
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
          });
        }

        const mySeenCol = isHost ? "host_seen_ms" : "guest_seen_ms";
        await conn.query(
          `UPDATE live_rooms SET moves_json = ?, ${clockCol} = ?, ${mySeenCol} = ? WHERE room_id = ?`,
          [JSON.stringify(moves), finalClockMs, serverNow, roomId]
        );
        await conn.commit();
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
      const chip = body.chip as StoredReaction["chip"] | undefined;
      if (!chip) return NextResponse.json({ ok: false }, { status: 400 });

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query<RoomRow[]>(
          "SELECT reactions_json FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
          [roomId]
        );
        if (rows.length === 0) {
          await conn.commit();
          return NextResponse.json({ ok: false }, { status: 404 });
        }
        const reactions = parseJsonArray<StoredReaction>(rows[0].reactions_json);
        reactions.push({ chip, senderId: playerId, ts: Date.now() });
        const trimmed = reactions.slice(-20);
        await conn.query("UPDATE live_rooms SET reactions_json = ? WHERE room_id = ?", [
          JSON.stringify(trimmed),
          roomId,
        ]);
        await conn.commit();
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
      if (rows.length > 0 && rows[0].status === "playing") {
        const isHost = rows[0].host_id === playerId;
        const isGuest = rows[0].guest_id === playerId;
        if (isHost || isGuest) {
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
      const [rows] = await pool.query<RoomRow[]>(
        "SELECT host_id, host_color FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length > 0) {
        const isHost = rows[0].host_id === playerId;
        const winnerColor = isHost
          ? rows[0].host_color === "w" ? "b" : "w"
          : rows[0].host_color;
        await pool.query(
          "UPDATE live_rooms SET status = 'ended', resigned_by = ?, winner_color = ?, end_reason = 'Opponent Resigned' WHERE room_id = ?",
          [playerId, winnerColor, roomId]
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "end_room") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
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
          "SELECT status, moves_json, white_ms, black_ms, winner_color, end_reason FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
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

        const isMoveBasedEnd =
          !isTimeoutClaim &&
          winnerColor !== "a" &&
          !lowerReason.includes("abort") &&
          !lowerReason.includes("resign");
        if (isMoveBasedEnd && expectedPly !== null && moves.length < expectedPly) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "MOVE_PENDING",
            totalMoves: moves.length,
          });
        }

        if (
          (lowerReason.includes("timeout") || lowerReason.includes("flag")) &&
          expectedPly !== null &&
          moves.length > expectedPly
        ) {
          await conn.commit();
          return NextResponse.json({
            ok: true,
            rejected: true,
            reason: "NEW_MOVE",
            totalMoves: moves.length,
          });
        }

        if (isTimeoutClaim) {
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
          if (typeof lastMove?.ts === "number") {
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
          }

          const flaggedClockCol = turnColor === "w" ? "white_ms" : "black_ms";
          await conn.query(
            `UPDATE live_rooms
             SET status = 'ended',
                 ${flaggedClockCol} = 0,
                 winner_color = COALESCE(winner_color, ?),
                 end_reason = COALESCE(end_reason, ?)
             WHERE room_id = ?`,
            [winnerColor, reason, roomId]
          );
          await conn.commit();
          return NextResponse.json({ ok: true, winnerColor, endReason: reason });
        }

        await conn.query(
          "UPDATE live_rooms SET status = 'ended', winner_color = COALESCE(winner_color, ?), end_reason = COALESCE(end_reason, ?) WHERE room_id = ?",
          [winnerColor, reason, roomId]
        );
        await conn.commit();
        return NextResponse.json({ ok: true, winnerColor, endReason: reason });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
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
      return NextResponse.json({ ok: true, status: "ended" });
    }
    let room = rows[0];
    let isHost = room.host_id === playerId;

    // Keep waiting room alive while host actively polls, and resolve simultaneous queue seeks
    if (isHost && room.status === "waiting") {
      await pool.query("UPDATE live_rooms SET updated_at = NOW() WHERE room_id = ?", [roomId]);
      if (room.mode === "queue") {
        const paired = await tryPairWaitingQueueRoom(pool, room, playerId);
        if (paired) {
          room = paired;
          isHost = room.host_id === playerId;
        }
      }
    }

    const rawMoves = parseJsonArray<StoredMove>(room.moves_json);
    const lastMoveTs =
      rawMoves.length > 0 && typeof rawMoves[rawMoves.length - 1]?.ts === "number"
        ? rawMoves[rawMoves.length - 1].ts!
        : null;
    const serverNow = Date.now();
    const isGuest = room.guest_id === playerId;
    const normalizedTc = normalizeTimeControl(room.time_control);

    let opponentDisconnectRemSec: number | null = null;
    let inactivityRemSec: number | null = null;
    let inactivityColor: "w" | "b" | null = null;

    if (room.status === "playing" && (isHost || isGuest)) {
      const mySeenCol = isHost ? "host_seen_ms" : "guest_seen_ms";
      const myPrevSeen = isHost ? room.host_seen_ms : room.guest_seen_ms;
      const oppPrevSeen = isHost ? room.guest_seen_ms : room.host_seen_ms;

      // Throttle DB writes so 400ms polling doesn't write on every tick
      if (!myPrevSeen || serverNow - Number(myPrevSeen) >= PRESENCE_WRITE_THROTTLE_MS) {
        await pool.query(
          `UPDATE live_rooms SET ${mySeenCol} = ? WHERE room_id = ? AND status = 'playing'`,
          [serverNow, roomId]
        );
      }

      // Mid-game disconnect & AFK auto-resign only apply once both sides have moved (ply >= 2)
      if (rawMoves.length >= 2) {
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
            await pool.query(
              `UPDATE live_rooms
               SET status = 'ended',
                   winner_color = COALESCE(winner_color, ?),
                   end_reason = COALESCE(end_reason, 'Opponent Abandoned')
               WHERE room_id = ? AND status = 'playing'`,
              [winColor, roomId]
            );
            room.status = "ended";
            room.winner_color = room.winner_color || winColor;
            room.end_reason = room.end_reason || "Opponent Abandoned";
          } else if (oppOfflineMs >= disconnectWarnMs) {
            opponentDisconnectRemSec = Math.max(
              1,
              Math.ceil((disconnectLimitMs - oppOfflineMs) / 1000)
            );
          }
        }

        if (room.status === "playing" && lastMoveTs !== null) {
          const afkLimitMs = AFK_LIMIT_BY_TC_MS[normalizedTc];
          if (afkLimitMs !== null) {
            const idleMs = Math.max(0, serverNow - lastMoveTs);
            if (idleMs >= afkLimitMs) {
              const winColor = turnColor === "w" ? "b" : "w";
              await pool.query(
                `UPDATE live_rooms
                 SET status = 'ended',
                     winner_color = COALESCE(winner_color, ?),
                     end_reason = COALESCE(end_reason, 'Inactivity Auto-Resign')
                 WHERE room_id = ? AND status = 'playing'`,
                [winColor, roomId]
              );
              room.status = "ended";
              room.winner_color = room.winner_color || winColor;
              room.end_reason = room.end_reason || "Inactivity Auto-Resign";
            } else if (afkLimitMs - idleMs <= AFK_WARN_WINDOW_MS) {
              inactivityRemSec = Math.max(1, Math.ceil((afkLimitMs - idleMs) / 1000));
              inactivityColor = turnColor;
            }
          }
        }
      }
    }

    const moves = rawMoves.map((m, idx) => ({
      index: typeof m.index === "number" ? m.index : idx,
      from: m.from,
      to: m.to,
      promotion: m.promotion,
      senderId: m.senderId,
      clockMs: m.clockMs,
    }));
    const reactions = parseJsonArray<StoredReaction>(room.reactions_json);

    let opponent = null;
    if (room.status !== "waiting") {
      if (isHost && room.guest_id && room.guest_zilla_id) {
        const d = getDistrictById(room.guest_zilla_id);
        opponent = {
          id: room.guest_id,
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
          id: room.host_id,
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
      newMoves: moves.filter((m) => m.index >= sinceMove && m.senderId !== playerId),
      totalMoves: moves.length,
      whiteMs: Number(room.white_ms),
      blackMs: Number(room.black_ms),
      lastMoveTs,
      serverNow,
      opponentDisconnectRemSec,
      inactivityRemSec,
      inactivityColor,
      newReactions: reactions.filter((r) => r.ts > sinceReactionTs && r.senderId !== playerId),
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
