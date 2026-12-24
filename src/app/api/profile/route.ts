import { NextRequest, NextResponse } from "next/server";
import { DISTRICT_MAP } from "@/data/districts";
import {
  checkUsernameAvailability,
  generateUniqueUsername,
  getSessionFromCookies,
  mapPlayerRowToProfile,
} from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured, type DbPlayerRow } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false });
  }

  try {
    const body = (await req.json()) as {
      playerId?: string;
      nickname?: string;
      zillaId?: string;
      preferredTimeControl?: string;
    };

    await ensureSchema();
    const pool = getPool();

    const rl = await checkRateLimit(pool, {
      scope: "profile_save",
      key: getClientIpHash(req),
      limit: 30,
      windowSec: 600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "Too many profile updates. Please wait a moment and try again."
      );
    }

    const userSession = await getSessionFromCookies(pool, "user");
    const bodyPlayerId = typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
    const playerId = userSession?.playerId || bodyPlayerId;
    const zillaId = typeof body.zillaId === "string" && DISTRICT_MAP[body.zillaId] ? body.zillaId : "dhaka";
    const rawNick = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 22) : "";
    const tc = body.preferredTimeControl === "3+0" ? "3+0" : "1+0";
    const today = getDhakaDateString();

    if (!playerId) {
      return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });
    }

    // Protect registered accounts & permanently lock Zilla for existing players
    const [existingRows] = await pool.query<DbPlayerRow[]>(
      "SELECT id, zilla_id, is_registered FROM players WHERE id = ? LIMIT 1",
      [playerId]
    );
    const isExistingPlayer = existingRows.length > 0;
    const lockedZillaId = isExistingPlayer
      ? DISTRICT_MAP[existingRows[0].zilla_id]
        ? existingRows[0].zilla_id
        : "dhaka"
      : zillaId;

    if (
      isExistingPlayer &&
      Number(existingRows[0].is_registered ?? 0) === 1 &&
      userSession?.playerId !== playerId
    ) {
      return NextResponse.json(
        { ok: false, error: "Sign in required to edit this registered account." },
        { status: 401 }
      );
    }

    // Reject any attempt to switch home Zilla for an existing username/player
    if (
      isExistingPlayer &&
      typeof body.zillaId === "string" &&
      body.zillaId.trim().length > 0 &&
      body.zillaId !== lockedZillaId
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: "ZILLA_LOCKED",
          error: "Your home Zilla is permanently locked to your username and cannot be changed.",
          lockedZillaId,
        },
        { status: 403 }
      );
    }

    // Enforce globally unique username (generate a unique one if left blank)
    let finalNick = rawNick;
    if (!finalNick) {
      finalNick = await generateUniqueUsername(pool, lockedZillaId, playerId);
    } else {
      const avail = await checkUsernameAvailability(pool, finalNick, playerId, lockedZillaId);
      if (!avail.valid) {
        return NextResponse.json({ ok: false, error: avail.error }, { status: 400 });
      }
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
      finalNick = avail.username;
    }

    if (isExistingPlayer) {
      // NEVER update zilla_id on an existing player
      await pool.query(
        `UPDATE players
         SET nickname = ?,
             username_lower = ?,
             preferred_tc = ?,
             last_seen = NOW()
         WHERE id = ?`,
        [finalNick, finalNick.toLowerCase(), tc, playerId]
      );
    } else {
      await pool.query(
        `INSERT INTO players (id, nickname, username_lower, zilla_id, personal_elo, win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, last_seen)
         VALUES (?, ?, ?, ?, 1200, 0, 0, 0, ?, 0, 0, 0, ?, NOW())`,
        [playerId, finalNick, finalNick.toLowerCase(), lockedZillaId, today, tc]
      );
    }

    const [rows] = await pool.query<DbPlayerRow[]>(
      `SELECT id, nickname, email, is_registered, zilla_id, personal_elo, ai_rating, win_streak,
              best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc
       FROM players WHERE id = ? LIMIT 1`,
      [playerId]
    );

    const p = rows[0];
    const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
    return NextResponse.json({
      ok: true,
      dbConnected: true,
      playerId: String(p.id),
      profile: mapPlayerRowToProfile(p, today, validZilla),
    });
  } catch (err: unknown) {
    const mysqlErr = err as { code?: string };
    if (mysqlErr?.code === "ER_DUP_ENTRY") {
      return NextResponse.json(
        { ok: false, code: "USERNAME_TAKEN", error: "That username is already taken." },
        { status: 409 }
      );
    }
    console.error("[/api/profile] DB error:", err);
    return NextResponse.json({ ok: false, error: "Profile save failed" }, { status: 500 });
  }
}
