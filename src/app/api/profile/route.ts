import { NextRequest, NextResponse } from "next/server";
import { DISTRICT_MAP } from "@/data/districts";
import {
  checkUsernameAvailability,
  generateUniqueUsername,
  mapPlayerRowToProfile,
  resolveAuthenticatedPlayer,
  setGuestSessionCookie,
  VALID_GUEST_ID_RE,
} from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured, type DbPlayerRow } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";
import { normalizeTimeControl } from "@/lib/timeControls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false });
  }

  let conn: Awaited<ReturnType<ReturnType<typeof getPool>["getConnection"]>> | null = null;
  try {
    const body = (await req.json()) as {
      playerId?: string;
      nickname?: string;
      zillaId?: string;
      preferredTimeControl?: string;
    };

    await ensureSchema();
    const pool = getPool();

    const bodyPlayerId = typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
    const rl = await checkRateLimit(pool, {
      scope: "profile_save",
      key: `${getClientIpHash(req)}:${(bodyPlayerId || "anon").slice(0, 24)}`,
      limit: 30,
      windowSec: 600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "Too many profile updates. Please wait a moment and try again."
      );
    }

    const auth = await resolveAuthenticatedPlayer(pool);
    const playerId = auth.playerId || (VALID_GUEST_ID_RE.test(bodyPlayerId) ? bodyPlayerId : "");
    const reqZillaRaw = typeof body.zillaId === "string" ? body.zillaId.trim() : "";
    const reqZillaValid = reqZillaRaw.length > 0 && Boolean(DISTRICT_MAP[reqZillaRaw]);
    const fallbackZillaId = reqZillaValid ? reqZillaRaw : "dhaka";
    const rawNick = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 22) : "";
    const hasPreferredTc = body.preferredTimeControl !== undefined;
    const requestedTc = hasPreferredTc ? normalizeTimeControl(body.preferredTimeControl) : null;
    const today = getDhakaDateString();

    if (!playerId) {
      return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Row-lock player record so concurrent requests cannot race to use the 1-time Zilla change twice
    const [existingRows] = await conn.query<DbPlayerRow[]>(
      "SELECT id, nickname, zilla_id, is_registered, zilla_changes_used, preferred_tc FROM players WHERE id = ? LIMIT 1 FOR UPDATE",
      [playerId]
    );

    const isExistingPlayer = existingRows.length > 0;

    if (isExistingPlayer) {
      const existing = existingRows[0];
      const isRegistered = Number(existing.is_registered ?? 0) === 1;
      const currentZillaId = DISTRICT_MAP[existing.zilla_id] ? existing.zilla_id : "dhaka";
      const changesUsed = Math.max(0, Number(existing.zilla_changes_used ?? 0));
      const nextTc = requestedTc ?? normalizeTimeControl(existing.preferred_tc);

      if (isRegistered && (!auth.isAuthenticatedUser || auth.playerId !== playerId)) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: "Sign in required to edit this registered account." },
          { status: 401 }
        );
      }

      const wantsZillaChange = reqZillaValid && reqZillaRaw !== currentZillaId;

      if (wantsZillaChange && changesUsed >= 1) {
        await conn.rollback();
        return NextResponse.json(
          {
            ok: false,
            code: "ZILLA_LOCKED",
            error:
              "You have already used your 1-time Zilla change. Your home Zilla is now permanently locked.",
            lockedZillaId: currentZillaId,
          },
          { status: 403 }
        );
      }

      const nextZillaId = wantsZillaChange ? reqZillaRaw : currentZillaId;
      const nextChangesUsed = wantsZillaChange ? changesUsed + 1 : changesUsed;

      // Preserve locked username for registered accounts; validate uniqueness for guests
      let finalNick = String(existing.nickname);
      if (!isRegistered) {
        if (!rawNick) {
          finalNick = await generateUniqueUsername(conn, nextZillaId, playerId);
        } else {
          const avail = await checkUsernameAvailability(conn, rawNick, playerId, nextZillaId);
          if (!avail.valid) {
            await conn.rollback();
            return NextResponse.json({ ok: false, error: avail.error }, { status: 400 });
          }
          if (!avail.available) {
            await conn.rollback();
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
      }

      if (wantsZillaChange) {
        await conn.query(
          `UPDATE players
           SET nickname = ?,
               username_lower = ?,
               zilla_id = ?,
               zilla_changes_used = ?,
               today_zilla_elo = 0,
               preferred_tc = ?,
               last_seen = NOW()
           WHERE id = ?`,
          [finalNick, finalNick.toLowerCase(), nextZillaId, nextChangesUsed, nextTc, playerId]
        );
      } else {
        await conn.query(
          `UPDATE players
           SET nickname = ?,
               username_lower = ?,
               preferred_tc = ?,
               last_seen = NOW()
           WHERE id = ?`,
          [finalNick, finalNick.toLowerCase(), nextTc, playerId]
        );
      }
    } else {
      // Brand-new player: starts with zilla_changes_used = 0 (1 free correction later)
      const initialTc = requestedTc ?? normalizeTimeControl(undefined);
      let finalNick = rawNick;
      if (!finalNick) {
        finalNick = await generateUniqueUsername(conn, fallbackZillaId, playerId);
      } else {
        const avail = await checkUsernameAvailability(conn, finalNick, playerId, fallbackZillaId);
        if (!avail.valid) {
          await conn.rollback();
          return NextResponse.json({ ok: false, error: avail.error }, { status: 400 });
        }
        if (!avail.available) {
          await conn.rollback();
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

      await conn.query(
        `INSERT INTO players
         (id, nickname, username_lower, zilla_id, zilla_changes_used, personal_elo, ai_rating,
          win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, last_seen)
         VALUES (?, ?, ?, ?, 0, 1200, 350, 0, 0, 0, ?, 0, 0, 0, ?, NOW())`,
        [playerId, finalNick, finalNick.toLowerCase(), fallbackZillaId, today, initialTc]
      );
    }

    const [rows] = await conn.query<DbPlayerRow[]>(
      `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating,
              win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
              is_banned, ban_reason, banned_at
       FROM players WHERE id = ? LIMIT 1`,
      [playerId]
    );

    await conn.commit();

    const p = rows[0];
    const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
    const res = NextResponse.json({
      ok: true,
      dbConnected: true,
      playerId: String(p.id),
      profile: mapPlayerRowToProfile(p, today, validZilla),
    });
    if (Number(p.is_registered ?? 0) === 0) {
      setGuestSessionCookie(res, String(p.id));
    }
    return res;
  } catch (err: unknown) {
    if (conn) {
      await conn.rollback().catch(() => {});
    }
    const mysqlErr = err as { code?: string };
    if (mysqlErr?.code === "ER_DUP_ENTRY") {
      return NextResponse.json(
        { ok: false, code: "USERNAME_TAKEN", error: "That username is already taken." },
        { status: 409 }
      );
    }
    console.error("[/api/profile] DB error:", err);
    return NextResponse.json({ ok: false, error: "Profile save failed" }, { status: 500 });
  } finally {
    conn?.release();
  }
}

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
