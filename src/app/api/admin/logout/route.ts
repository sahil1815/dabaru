import { NextResponse } from "next/server";
import { clearSessionCookie, revokeSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  if (isDbConfigured()) {
    try {
      await ensureSchema();
      await revokeSessionFromCookies(getPool(), "admin");
    } catch (err) {
      console.error("[/api/admin/logout] error:", err);
    }
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res, "admin");
  return res;
}
