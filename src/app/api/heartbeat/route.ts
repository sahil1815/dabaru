import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { resolveAuthenticatedPlayer } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";
import { TIME_CONTROL_IDS } from "@/lib/timeControls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false, onlineCount: 1, playingCount: 0 });
  }

  try {
    let body: {
      sessionId?: string;
      zillaId?: string;
      playerId?: string;
      activity?: string;
      timeControl?: string | null;
      isAi?: boolean;
    };
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
      }
      body = parsed as typeof body;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }

    const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim().slice(0, 64) : "";
    const zillaId = typeof body.zillaId === "string" && DISTRICT_MAP[body.zillaId] ? body.zillaId : "dhaka";
    const activity =
      body.activity === "playing" || body.activity === "searching" ? body.activity : "lobby";
    const activeTimeControl =
      activity === "playing" &&
      typeof body.timeControl === "string" &&
      (TIME_CONTROL_IDS as readonly string[]).includes(body.timeControl)
        ? body.timeControl
        : null;
    const activeIsAi = activity === "playing" && body.isAi === true && activeTimeControl !== null ? 1 : 0;

    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "Missing sessionId" }, { status: 400 });
    }

    await ensureSchema();
    const pool = getPool();

    const rl = await checkRateLimit(pool, {
      scope: "heartbeat",
      key: getClientIpHash(req),
      limit: 20,
      windowSec: 60,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.retryAfterSec, "Heartbeat rate limit exceeded.");
    }

    const auth = await resolveAuthenticatedPlayer(pool);
    const playerId = auth.playerId;

    await pool.query(
      `INSERT INTO active_sessions (session_id, zilla_id, player_id, activity, time_control, is_ai, last_seen)
       VALUES (?, ?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE
         zilla_id = VALUES(zilla_id),
         player_id = VALUES(player_id),
         activity = VALUES(activity),
         time_control = VALUES(time_control),
         is_ai = VALUES(is_ai),
         last_seen = NOW()`,
      [sessionId, zillaId, playerId, activity, activeTimeControl, activeIsAi]
    );

    if (playerId) {
      pool.query("UPDATE players SET last_seen = NOW() WHERE id = ?", [playerId]).catch(() => {});
    }

    // Opportunistically prune stale sessions (10% of heartbeats to reduce write churn)
    if (Math.random() < 0.1) {
      pool.query("DELETE FROM active_sessions WHERE last_seen < (NOW() - INTERVAL 120 SECOND)").catch(() => {});
    }

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS online_cnt,
         SUM(CASE WHEN activity = 'playing' THEN 1 ELSE 0 END) AS playing_cnt
       FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 90 SECOND)`
    );

    return NextResponse.json({
      ok: true,
      dbConnected: true,
      onlineCount: Math.max(1, Number(rows[0]?.online_cnt ?? 1)),
      playingCount: Number(rows[0]?.playing_cnt ?? 0),
    });
  } catch (err) {
    console.error("[/api/heartbeat] DB error:", err);
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
