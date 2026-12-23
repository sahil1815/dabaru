import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const configured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
  if (!configured || !isDbConfigured()) {
    return NextResponse.json({ configured, authenticated: false });
  }

  try {
    await ensureSchema();
    const session = await getSessionFromCookies(getPool(), "admin");
    return NextResponse.json({ configured: true, authenticated: Boolean(session) });
  } catch (err) {
    console.error("[/api/admin/session] error:", err);
    return NextResponse.json({ configured, authenticated: false });
  }
}
