import { NextRequest, NextResponse } from "next/server";
import { DISTRICT_MAP } from "@/data/districts";
import {
  clearGuestSessionCookie,
  createAuthSession,
  DUMMY_SCRYPT_HASH,
  hashToken,
  mapPlayerRowToProfile,
  MAX_PASSWORD_LENGTH,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured, type DbPlayerRow } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }

  try {
    let body: { identifier?: string; password?: string };
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
      }
      body = parsed as { identifier?: string; password?: string };
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }

    const identifier = String(body.identifier || "").trim().toLowerCase();
    const password = typeof body.password === "string" ? body.password : "";

    if (!identifier || !password) {
      return NextResponse.json(
        { ok: false, error: "Enter your username (or email) and password." },
        { status: 400 }
      );
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json(
        { ok: false, error: "Password must be 128 characters or fewer." },
        { status: 400 }
      );
    }

    await ensureSchema();
    const pool = getPool();

    const rl = await checkRateLimit(pool, {
      scope: "auth_login",
      key: getClientIpHash(req),
      limit: 15,
      windowSec: 900,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "Too many sign-in attempts. Please wait a few minutes and try again."
      );
    }

    // Second limit per account, so rotating IP addresses cannot be used to guess one password
    const accountRl = await checkRateLimit(pool, {
      scope: "auth_login_account",
      key: hashToken(identifier),
      limit: 30,
      windowSec: 900,
    });
    if (!accountRl.allowed) {
      return rateLimitResponse(
        accountRl.retryAfterSec,
        "Too many sign-in attempts for this account. Please wait a few minutes and try again."
      );
    }

    const isEmail = identifier.includes("@");

    const [rows] = await pool.query<DbPlayerRow[]>(
      isEmail
        ? `SELECT id, nickname, email, password_hash, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating,
                  win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
                  is_banned, ban_reason, banned_at
           FROM players WHERE email = ? AND is_registered = 1 LIMIT 1`
        : `SELECT id, nickname, email, password_hash, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating,
                  win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
                  is_banned, ban_reason, banned_at
           FROM players WHERE username_lower = ? AND is_registered = 1 LIMIT 1`,
      [identifier]
    );

    const storedHash = rows.length > 0 ? rows[0].password_hash : null;
    const passwordValid = storedHash
      ? await verifyPassword(password, storedHash)
      : (await verifyPassword(password, DUMMY_SCRYPT_HASH), false);

    if (rows.length === 0 || !passwordValid) {
      return NextResponse.json(
        { ok: false, error: "Invalid username/email or password." },
        { status: 401 }
      );
    }

    const p = rows[0];
    await pool.query("UPDATE players SET last_seen = NOW() WHERE id = ?", [p.id]);

    const { token, maxAgeSec } = await createAuthSession(pool, {
      playerId: String(p.id),
      role: "user",
      ttlDays: 30,
    });

    const today = getDhakaDateString();
    const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
    const res = NextResponse.json({
      ok: true,
      playerId: String(p.id),
      profile: mapPlayerRowToProfile(p, today, validZilla),
    });
    setSessionCookie(res, "user", token, maxAgeSec);
    clearGuestSessionCookie(res);
    return res;
  } catch (err) {
    console.error("[/api/auth/login] error:", err);
    return NextResponse.json({ ok: false, error: "Sign in failed." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
