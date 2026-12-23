import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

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
  resigned_by: string | null;
}

function makeRoomId(): string {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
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

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");

    // Clean up old stale rooms opportunistically (>30 min old)
    await pool.query("DELETE FROM live_rooms WHERE updated_at < (NOW() - INTERVAL 30 MINUTE)");

    if (action === "seek") {
      const playerId = String(body.playerId || "").slice(0, 64);
      const nickname = String(body.nickname || "Player").slice(0, 22);
      const zillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const elo = Math.max(400, Math.min(2800, Math.round(Number(body.elo) || 1200)));
      const tc = body.timeControl === "3+0" ? "3+0" : "1+0";
      const initMs = tc === "3+0" ? 180_000 : 60_000;

      if (!playerId) return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });

      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [waiting] = await conn.query<RoomRow[]>(
          `SELECT * FROM live_rooms
           WHERE status = 'waiting' AND mode = 'queue' AND time_control = ?
             AND host_id <> ? AND updated_at >= (NOW() - INTERVAL 15 SECOND)
           ORDER BY updated_at ASC LIMIT 1 FOR UPDATE`,
          [tc, playerId]
        );

        if (waiting.length > 0) {
          const room = waiting[0];
          await conn.query(
            `UPDATE live_rooms
             SET status = 'playing', guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?
             WHERE room_id = ?`,
            [playerId, nickname, zillaId, elo, room.room_id]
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

        const roomId = makeRoomId();
        const hostColor = Math.random() < 0.5 ? "w" : "b";
        await conn.query(
          `INSERT INTO live_rooms
           (room_id, status, mode, time_control, host_id, host_name, host_zilla_id, host_elo, host_color, moves_json, reactions_json, white_ms, black_ms)
           VALUES (?, 'waiting', 'queue', ?, ?, ?, ?, ?, ?, '[]', '[]', ?, ?)`,
          [roomId, tc, playerId, nickname, zillaId, elo, hostColor, initMs, initMs]
        );
        await conn.commit();
        return NextResponse.json({ ok: true, status: "waiting", roomId, hostColor, timeControl: tc });
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
    }

    if (action === "create_friend") {
      const roomId = String(body.roomId || makeRoomId()).slice(0, 32).toUpperCase();
      const playerId = String(body.playerId || "").slice(0, 64);
      const nickname = String(body.nickname || "Friend").slice(0, 22);
      const zillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const elo = Math.max(400, Math.min(2800, Math.round(Number(body.elo) || 1200)));
      const tc = body.timeControl === "3+0" ? "3+0" : "1+0";
      const initMs = tc === "3+0" ? 180_000 : 60_000;

      await pool.query(
        `INSERT INTO live_rooms
         (room_id, status, mode, time_control, host_id, host_name, host_zilla_id, host_elo, host_color, moves_json, reactions_json, white_ms, black_ms)
         VALUES (?, 'waiting', 'friend', ?, ?, ?, ?, ?, 'w', '[]', '[]', ?, ?)
         ON DUPLICATE KEY UPDATE updated_at = NOW()`,
        [roomId, tc, playerId, nickname, zillaId, elo, initMs, initMs]
      );
      return NextResponse.json({ ok: true, roomId });
    }

    if (action === "join_friend") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = String(body.playerId || "").slice(0, 64);
      const nickname = String(body.nickname || "Friend").slice(0, 22);
      const zillaId = DISTRICT_MAP[String(body.zillaId)] ? String(body.zillaId) : "dhaka";
      const elo = Math.max(400, Math.min(2800, Math.round(Number(body.elo) || 1200)));

      const [rows] = await pool.query<RoomRow[]>(
        "SELECT * FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length === 0) {
        return NextResponse.json({ ok: true, status: "not_found" });
      }
      const room = rows[0];
      if (room.host_id === playerId) {
        return NextResponse.json({ ok: true, status: "waiting", roomId });
      }
      if (room.status === "waiting") {
        await pool.query(
          `UPDATE live_rooms
           SET status = 'playing', guest_id = ?, guest_name = ?, guest_zilla_id = ?, guest_elo = ?
           WHERE room_id = ?`,
          [playerId, nickname, zillaId, elo, roomId]
        );
        const hostDistrict = getDistrictById(room.host_zilla_id);
        return NextResponse.json({
          ok: true,
          status: "matched",
          roomId,
          playerColor: room.host_color === "w" ? "b" : "w",
          timeControl: room.time_control === "3+0" ? "3+0" : "1+0",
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
      return NextResponse.json({ ok: true, status: "unavailable" });
    }

    if (action === "cancel") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = String(body.playerId || "").slice(0, 64);
      await pool.query(
        "DELETE FROM live_rooms WHERE room_id = ? AND host_id = ? AND status = 'waiting'",
        [roomId, playerId]
      );
      return NextResponse.json({ ok: true });
    }

    if (action === "move") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = String(body.playerId || "").slice(0, 64);
      const from = String(body.from || "").slice(0, 2);
      const to = String(body.to || "").slice(0, 2);
      const promotion = body.promotion ? String(body.promotion).slice(0, 1) : undefined;
      const clockRemainingMs = Math.max(0, Math.round(Number(body.clockRemainingMs) || 0));

      const [rows] = await pool.query<RoomRow[]>(
        "SELECT moves_json, host_id, host_color FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length === 0) return NextResponse.json({ ok: false }, { status: 404 });
      const room = rows[0];
      const moves = parseJsonArray<{ from: string; to: string; promotion?: string; senderId: string; clockMs: number }>(room.moves_json);
      moves.push({ from, to, promotion, senderId: playerId, clockMs: clockRemainingMs });

      const isHost = room.host_id === playerId;
      const senderColor = isHost ? room.host_color : room.host_color === "w" ? "b" : "w";
      const clockCol = senderColor === "w" ? "white_ms" : "black_ms";

      await pool.query(
        `UPDATE live_rooms SET moves_json = ?, ${clockCol} = ? WHERE room_id = ?`,
        [JSON.stringify(moves), clockRemainingMs, roomId]
      );
      return NextResponse.json({ ok: true, movesCount: moves.length });
    }

    if (action === "reaction") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = String(body.playerId || "").slice(0, 64);
      const chip = body.chip as { id: string; label: string; shortLabel: string; category: string } | undefined;
      if (!chip) return NextResponse.json({ ok: false }, { status: 400 });

      const [rows] = await pool.query<RoomRow[]>(
        "SELECT reactions_json FROM live_rooms WHERE room_id = ? LIMIT 1",
        [roomId]
      );
      if (rows.length === 0) return NextResponse.json({ ok: false }, { status: 404 });
      const reactions = parseJsonArray<{ chip: unknown; senderId: string; ts: number }>(rows[0].reactions_json);
      reactions.push({ chip, senderId: playerId, ts: Date.now() });
      const trimmed = reactions.slice(-20);
      await pool.query("UPDATE live_rooms SET reactions_json = ? WHERE room_id = ?", [
        JSON.stringify(trimmed),
        roomId,
      ]);
      return NextResponse.json({ ok: true });
    }

    if (action === "resign") {
      const roomId = String(body.roomId || "").slice(0, 32).toUpperCase();
      const playerId = String(body.playerId || "").slice(0, 64);
      await pool.query(
        "UPDATE live_rooms SET status = 'ended', resigned_by = ? WHERE room_id = ?",
        [playerId, roomId]
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
  } catch (err) {
    console.error("[/api/matchmaking POST] error:", err);
    return NextResponse.json({ ok: false, error: "Matchmaking error" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const roomId = req.nextUrl.searchParams.get("roomId")?.trim().slice(0, 32).toUpperCase() || "";
    const playerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || "";
    const sinceMove = Math.max(0, Number(req.nextUrl.searchParams.get("sinceMove") || 0));
    const sinceReactionTs = Math.max(0, Number(req.nextUrl.searchParams.get("sinceReactionTs") || 0));

    if (!roomId) return NextResponse.json({ ok: false, error: "Missing roomId" }, { status: 400 });

    const [rows] = await pool.query<RoomRow[]>(
      "SELECT * FROM live_rooms WHERE room_id = ? LIMIT 1",
      [roomId]
    );
    if (rows.length === 0) {
      return NextResponse.json({ ok: true, status: "ended" });
    }
    const room = rows[0];
    const isHost = room.host_id === playerId;
    const moves = parseJsonArray<{ from: string; to: string; promotion?: string; senderId: string; clockMs: number }>(room.moves_json);
    const reactions = parseJsonArray<{ chip: { id: string; label: string; shortLabel: string; category: string }; senderId: string; ts: number }>(room.reactions_json);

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
      timeControl: room.time_control === "3+0" ? "3+0" : "1+0",
      playerColor: isHost ? room.host_color : room.host_color === "w" ? "b" : "w",
      opponent,
      newMoves: moves.slice(sinceMove).filter((m) => m.senderId !== playerId),
      totalMoves: moves.length,
      newReactions: reactions.filter((r) => r.ts > sinceReactionTs && r.senderId !== playerId),
      resignedByOpponent: Boolean(room.resigned_by && room.resigned_by !== playerId),
    });
  } catch (err) {
    console.error("[/api/matchmaking GET] error:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
