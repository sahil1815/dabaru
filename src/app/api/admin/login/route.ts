import { NextRequest, NextResponse } from "next/server";
import { createAuthSession, setSessionCookie, verifyAdminPassword } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlePost(req: NextRequest) {
  const configured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim().length > 0);
  if (!configured) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_PASSWORD is not configured in environment variables." },
      { status: 503 }
    );
  }
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const rl = await checkRateLimit(pool, {
      scope: "admin_login",
      key: getClientIpHash(req),
      limit: 10,
      windowSec: 900,
      failClosed: true,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "Too many admin login attempts. Please wait 15 minutes and try again."
      );
    }

    const globalRl = await checkRateLimit(pool, {
      scope: "admin_login_global",
      key: "all",
      limit: 30,
      windowSec: 900,
      failClosed: true,
    });
    if (!globalRl.allowed) {
      return rateLimitResponse(
        globalRl.retryAfterSec,
        "Too many admin login attempts. Please wait 15 minutes and try again."
      );
    }

    let body: { password?: string };
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
      }
      body = parsed as { password?: string };
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }

    const password = typeof body.password === "string" ? body.password : "";
    if (!verifyAdminPassword(password)) {
      return NextResponse.json({ ok: false, error: "Incorrect admin password." }, { status: 401 });
    }

    const { token, maxAgeSec } = await createAuthSession(pool, {
      playerId: null,
      role: "admin",
      ttlDays: 1,
    });

    const res = NextResponse.json({ ok: true });
    setSessionCookie(res, "admin", token, maxAgeSec);
    return res;
  } catch (err) {
    console.error("[/api/admin/login] error:", err);
    return NextResponse.json({ ok: false, error: "Admin login failed." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
