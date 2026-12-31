import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import {
  checkUsernameAvailability,
  clearGuestSessionCookie,
  createAuthSession,
  getGuestIdFromCookies,
  hashPassword,
  mapPlayerRowToProfile,
  MAX_PASSWORD_LENGTH,
  setSessionCookie,
  validateEmail,
  validateUsername,
} from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured, type DbPlayerRow } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";
import { normalizeTimeControl } from "@/lib/timeControls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }

  try {
    const parsed: unknown = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object") {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }
    const body = parsed as {
      username?: string;
      password?: string;
      email?: string;
      zillaId?: string;
      guestPlayerId?: string;
      preferredTimeControl?: string;
    };

    const usernameCheck = validateUsername(String(body.username || ""));
    if (!usernameCheck.valid) {
      return NextResponse.json({ ok: false, error: usernameCheck.error }, { status: 400 });
    }

    const password = typeof body.password === "string" ? body.password : "";
    if (password.length < 6) {
      return NextResponse.json(
        { ok: false, error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return NextResponse.json(
        { ok: false, error: "Password must be 128 characters or fewer." },
        { status: 400 }
      );
    }

    const emailCheck = validateEmail(String(body.email || ""));
    if (!emailCheck.valid) {
      return NextResponse.json({ ok: false, error: emailCheck.error }, { status: 400 });
    }

    const zillaId =
      typeof body.zillaId === "string" && DISTRICT_MAP[body.zillaId] ? body.zillaId : "dhaka";
    const tc = normalizeTimeControl(body.preferredTimeControl);
    const guestId =
      typeof body.guestPlayerId === "string" ? body.guestPlayerId.trim().slice(0, 64) : "";
    const today = getDhakaDateString();

    await ensureSchema();
    const pool = getPool();

    const rl = await checkRateLimit(pool, {
      scope: "auth_signup",
      key: getClientIpHash(req),
      limit: 10,
      windowSec: 3600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "Too many sign-up attempts from this network. Please try again later."
      );
    }

    // Only allow in-place guest upgrade when the signed guest cookie matches guestPlayerId
    let upgradeGuestId: string | null = null;
    let lockedGuestZillaId: string | null = null;
    const verifiedGuestId = await getGuestIdFromCookies();
    if (guestId && verifiedGuestId && verifiedGuestId === guestId) {
      const [gRows] = await pool.query<DbPlayerRow[]>(
        "SELECT id, zilla_id, is_registered FROM players WHERE id = ? LIMIT 1",
        [verifiedGuestId]
      );
      if (gRows.length > 0 && Number(gRows[0].is_registered ?? 0) === 0) {
        upgradeGuestId = String(gRows[0].id);
        lockedGuestZillaId = DISTRICT_MAP[gRows[0].zilla_id] ? String(gRows[0].zilla_id) : zillaId;
      }
    }

    const effectiveZillaId = lockedGuestZillaId ?? zillaId;

    // Verify global username uniqueness
    const avail = await checkUsernameAvailability(
      pool,
      usernameCheck.display,
      upgradeGuestId ?? undefined,
      effectiveZillaId
    );
    if (!avail.available) {
      return NextResponse.json(
        {
          ok: false,
          code: "USERNAME_TAKEN",
          error: avail.error || "That username is already taken.",
          suggestion: avail.suggestion,
        },
        { status: 409 }
      );
    }

    // Verify optional email uniqueness
    if (emailCheck.normalized) {
      const [eRows] = await pool.query<RowDataPacket[]>(
        upgradeGuestId
          ? "SELECT id FROM players WHERE email = ? AND id <> ? LIMIT 1"
          : "SELECT id FROM players WHERE email = ? LIMIT 1",
        upgradeGuestId ? [emailCheck.normalized, upgradeGuestId] : [emailCheck.normalized]
      );
      if (eRows.length > 0) {
        return NextResponse.json(
          { ok: false, code: "EMAIL_TAKEN", error: "An account with this email already exists." },
          { status: 409 }
        );
      }
    }

    const passwordHash = await hashPassword(password);
    let finalPlayerId: string;

    if (upgradeGuestId) {
      finalPlayerId = upgradeGuestId;
      // NEVER overwrite zilla_id when upgrading a guest to a registered account
      await pool.query(
        `UPDATE players
         SET nickname = ?, username_lower = ?, email = ?, password_hash = ?,
             is_registered = 1, preferred_tc = ?, last_seen = NOW()
         WHERE id = ?`,
        [
          usernameCheck.display,
          usernameCheck.lower,
          emailCheck.normalized,
          passwordHash,
          tc,
          finalPlayerId,
        ]
      );
    } else {
      finalPlayerId = `u-${crypto.randomBytes(8).toString("hex")}`;
      await pool.query(
        `INSERT INTO players
         (id, nickname, username_lower, email, password_hash, is_registered, zilla_id,
          personal_elo, win_streak, best_streak, today_zilla_elo, today_date,
          wins, losses, draws, preferred_tc, last_seen)
         VALUES (?, ?, ?, ?, ?, 1, ?, 1200, 0, 0, 0, ?, 0, 0, 0, ?, NOW())`,
        [
          finalPlayerId,
          usernameCheck.display,
          usernameCheck.lower,
          emailCheck.normalized,
          passwordHash,
          zillaId,
          today,
          tc,
        ]
      );
    }

    const [rows] = await pool.query<DbPlayerRow[]>(
      `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak,
              best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
              is_banned, ban_reason, banned_at
       FROM players WHERE id = ? LIMIT 1`,
      [finalPlayerId]
    );
    const p = rows[0];
    const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";

    const { token, maxAgeSec } = await createAuthSession(pool, {
      playerId: finalPlayerId,
      role: "user",
      ttlDays: 30,
    });

    const res = NextResponse.json({
      ok: true,
      playerId: finalPlayerId,
      profile: mapPlayerRowToProfile(p, today, validZilla),
    });
    setSessionCookie(res, "user", token, maxAgeSec);
    clearGuestSessionCookie(res);
    return res;
  } catch (err: unknown) {
    const mysqlErr = err as { code?: string };
    if (mysqlErr?.code === "ER_DUP_ENTRY") {
      return NextResponse.json(
        { ok: false, error: "Username or email is already taken." },
        { status: 409 }
      );
    }
    console.error("[/api/auth/signup] error:", err);
    return NextResponse.json({ ok: false, error: "Could not create account." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
