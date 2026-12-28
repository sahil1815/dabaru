import { NextResponse } from "next/server";
import {
  clearGuestSessionCookie,
  clearSessionCookie,
  getGuestIdFromCookies,
  revokeSessionFromCookies,
} from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  if (isDbConfigured()) {
    try {
      await ensureSchema();
      const pool = getPool();
      const revokedPlayerId = await revokeSessionFromCookies(pool, "user");
      const guestId = await getGuestIdFromCookies();
      const idsToClear = Array.from(
        new Set([revokedPlayerId, guestId].filter((id): id is string => Boolean(id)))
      );
      for (const pid of idsToClear) {
        await pool.query("UPDATE active_sessions SET player_id = NULL WHERE player_id = ?", [pid]);
      }
    } catch (err) {
      console.error("[/api/auth/logout] error:", err);
    }
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, "user");
  clearGuestSessionCookie(res);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
