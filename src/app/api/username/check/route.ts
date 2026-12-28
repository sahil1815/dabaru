import { NextRequest, NextResponse } from "next/server";
import { checkUsernameAvailability, generateUniqueUsername, validateUsername } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleGet(req: NextRequest) {
  const username = req.nextUrl.searchParams.get("username") || "";
  const playerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || undefined;
  const zillaId = req.nextUrl.searchParams.get("zillaId")?.trim().slice(0, 40) || undefined;

  if (!isDbConfigured()) {
    const v = validateUsername(username);
    return NextResponse.json({
      valid: v.valid,
      available: v.valid,
      username: v.display,
      ...(v.error ? { error: v.error } : {}),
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
    const v = validateUsername(username);
    return NextResponse.json({
      valid: v.valid,
      available: v.valid,
      username: v.display,
      ...(v.error ? { error: v.error } : {}),
      dbConnected: false,
    });
  }
}

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const rl = await checkRateLimit(pool, {
      scope: "username_generate",
      key: getClientIpHash(req),
      limit: 20,
      windowSec: 300,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.retryAfterSec, "Too many username requests. Please wait a moment.");
    }

    const body = (await req.json().catch(() => ({}))) as { zillaId?: string; playerId?: string };
    const username = await generateUniqueUsername(pool, body.zillaId, body.playerId);
    return NextResponse.json({ ok: true, username });
  } catch (err) {
    console.error("[/api/username/check POST] error:", err);
    return NextResponse.json({ ok: false, error: "Could not generate username" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const res = await handleGet(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
