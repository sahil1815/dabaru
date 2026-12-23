import { NextRequest, NextResponse } from "next/server";
import { checkUsernameAvailability, generateUniqueUsername } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const username = req.nextUrl.searchParams.get("username") || "";
  const playerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || undefined;
  const zillaId = req.nextUrl.searchParams.get("zillaId")?.trim().slice(0, 40) || undefined;

  if (!isDbConfigured()) {
    return NextResponse.json({
      valid: username.trim().length >= 3,
      available: true,
      username: username.trim(),
      dbConnected: false,
    });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const result = await checkUsernameAvailability(pool, username, playerId, zillaId);
    return NextResponse.json({ ...result, dbConnected: true });
  } catch (err) {
    console.error("[/api/username/check GET] error:", err);
    return NextResponse.json({ valid: true, available: true, username: username.trim(), dbConnected: false });
  }
}

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  try {
    const body = (await req.json()) as { zillaId?: string; playerId?: string };
    await ensureSchema();
    const pool = getPool();
    const username = await generateUniqueUsername(pool, body.zillaId, body.playerId);
    return NextResponse.json({ ok: true, username });
  } catch (err) {
    console.error("[/api/username/check POST] error:", err);
    return NextResponse.json({ ok: false, error: "Could not generate username" }, { status: 500 });
  }
}
