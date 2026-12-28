import { NextResponse } from "next/server";
import { clearSessionCookie, revokeSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  if (isDbConfigured()) {
    try {
      await ensureSchema();
      await revokeSessionFromCookies(getPool(), "user");
    } catch (err) {
      console.error("[/api/auth/logout] error:", err);
    }
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, "user");
  res.headers.set("Cache-Control", "no-store");
  return res;
}
