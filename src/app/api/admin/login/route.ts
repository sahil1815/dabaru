import { NextRequest, NextResponse } from "next/server";
import { createAuthSession, setSessionCookie, verifyAdminPassword } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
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
    const body = (await req.json()) as { password?: string };
    const password = typeof body.password === "string" ? body.password : "";
    if (!verifyAdminPassword(password)) {
      return NextResponse.json({ ok: false, error: "Incorrect admin password." }, { status: 401 });
    }

    await ensureSchema();
    const { token, maxAgeSec } = await createAuthSession(getPool(), {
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
