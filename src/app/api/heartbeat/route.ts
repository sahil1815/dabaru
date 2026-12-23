import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false, onlineCount: 1 });
  }

  try {
    const body = (await req.json()) as { sessionId?: string; zillaId?: string };
    const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim().slice(0, 64) : "";
    const zillaId = typeof body.zillaId === "string" && DISTRICT_MAP[body.zillaId] ? body.zillaId : "dhaka";

    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "Missing sessionId" }, { status: 400 });
    }

    await ensureSchema();
    const pool = getPool();

    await pool.query(
      `INSERT INTO active_sessions (session_id, zilla_id, last_seen)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE zilla_id = VALUES(zilla_id), last_seen = NOW()`,
      [sessionId, zillaId]
    );

    // Opportunistically prune stale sessions older than 90 seconds
    await pool.query("DELETE FROM active_sessions WHERE last_seen < (NOW() - INTERVAL 90 SECOND)");

    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM active_sessions WHERE last_seen >= (NOW() - INTERVAL 60 SECOND)"
    );

    return NextResponse.json({
      ok: true,
      dbConnected: true,
      onlineCount: Math.max(1, Number(rows[0]?.cnt ?? 1)),
    });
  } catch (err) {
    console.error("[/api/heartbeat] DB error:", err);
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 500 });
  }
}
