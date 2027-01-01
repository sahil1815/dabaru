import { NextRequest, NextResponse } from "next/server";
import { DISTRICTS } from "@/data/districts";
import { getSessionFromCookies, verifyAdminPassword } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const session = await getSessionFromCookies(pool, "admin");
    if (!session) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const rl = await checkRateLimit(pool, {
      scope: "admin_reset",
      key: getClientIpHash(req),
      limit: 5,
      windowSec: 900,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "Too many reset attempts. Please wait 15 minutes and try again."
      );
    }

    let body: { password?: string; confirm?: string };
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
      }
      body = parsed as { password?: string; confirm?: string };
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }
    if (body.confirm !== "RESET DABARU") {
      return NextResponse.json(
        { ok: false, error: 'Please type "RESET DABARU" exactly to confirm.' },
        { status: 400 }
      );
    }

    const password = typeof body.password === "string" ? body.password : "";
    if (!verifyAdminPassword(password)) {
      return NextResponse.json({ ok: false, error: "Incorrect admin password." }, { status: 401 });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      await conn.query("DELETE FROM matches");
      await conn.query("DELETE FROM analysis_events");
      await conn.query("DELETE FROM friend_events");
      await conn.query("DELETE FROM friendships");
      await conn.query("DELETE FROM ticker_events");
      await conn.query("DELETE FROM live_rooms");
      await conn.query("DELETE FROM friend_room_logs");
      await conn.query("DELETE FROM active_sessions");
      await conn.query("DELETE FROM players");
      await conn.query("DELETE FROM auth_sessions WHERE role = 'user'");
      await conn.query("DELETE FROM rate_limits WHERE bucket_key NOT LIKE 'admin_%'");

      const ordered = [...DISTRICTS].sort((a, b) => a.name.localeCompare(b.name));
      const seedValues = ordered.map((d, idx) => [
        d.id,
        d.name,
        d.bnName,
        d.division,
        d.code,
        1200,
        0,
        0,
        0,
        idx + 1,
      ]);
      await conn.query(
        `INSERT IGNORE INTO districts (id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank)
         VALUES ?`,
        [seedValues]
      );

      const caseParts: string[] = [];
      const params: Array<string | number> = [];
      ordered.forEach((d, idx) => {
        caseParts.push("WHEN ? THEN ?");
        params.push(d.id, idx + 1);
      });
      await conn.query(
        `UPDATE districts
         SET elo = 1200,
             wins = 0,
             losses = 0,
             draws = 0,
             prev_rank = CASE id ${caseParts.join(" ")} ELSE prev_rank END`,
        params
      );

      await conn.commit();
      (globalThis as { __dabaruSharedStateCache?: unknown }).__dabaruSharedStateCache = undefined;
      (globalThis as { __dabaruTopPlayersCache?: unknown }).__dabaruTopPlayersCache = undefined;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    return NextResponse.json({
      ok: true,
      resetAt: new Date().toISOString(),
      districtsReset: DISTRICTS.length,
    });
  } catch (err) {
    console.error("[/api/admin/reset] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to reset database." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
