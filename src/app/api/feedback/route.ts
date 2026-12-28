import { NextRequest, NextResponse } from "next/server";
import { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import {
  resolveAuthenticatedPlayer,
  setGuestSessionCookie,
  VALID_GUEST_ID_RE,
} from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FeedbackCategory = "suggestion" | "bug" | "praise" | "other";
type FeedbackSource = "auto_prompt" | "corner_button";

function normalizeCategory(raw: unknown): FeedbackCategory {
  if (raw === "bug" || raw === "praise" || raw === "other" || raw === "suggestion") {
    return raw;
  }
  return "suggestion";
}

function normalizeSource(raw: unknown): FeedbackSource {
  return raw === "auto_prompt" ? "auto_prompt" : "corner_button";
}

function normalizeRating(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 5) return null;
  return num;
}

async function handleGet(_req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false, resolvedItems: [] });
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const auth = await resolveAuthenticatedPlayer(pool);

    let rows: RowDataPacket[] = [];
    if (auth.isAuthenticatedUser && auth.playerId) {
      const [res] = await pool.query<RowDataPacket[]>(
        `SELECT id, category, message, admin_note, created_at, resolved_at
         FROM user_feedback
         WHERE player_id = ?
           AND status = 'resolved'
           AND user_notified_at IS NULL
         ORDER BY COALESCE(resolved_at, created_at) DESC, id DESC
         LIMIT 5`,
        [auth.playerId]
      );
      rows = res;
    } else if (auth.hasVerifiedGuestCookie && auth.playerId) {
      const [res] = await pool.query<RowDataPacket[]>(
        `SELECT id, category, message, admin_note, created_at, resolved_at
         FROM user_feedback
         WHERE player_id = ?
           AND is_registered = 0
           AND status = 'resolved'
           AND user_notified_at IS NULL
         ORDER BY COALESCE(resolved_at, created_at) DESC, id DESC
         LIMIT 5`,
        [auth.playerId]
      );
      rows = res;
    }

    const resolvedItems = rows.map((r) => ({
      id: Number(r.id),
      category: normalizeCategory(r.category),
      message: String(r.message || ""),
      adminNote: r.admin_note ? String(r.admin_note) : null,
      createdAt: new Date(r.created_at).toISOString(),
      resolvedAt: new Date(r.resolved_at || r.created_at).toISOString(),
    }));

    return NextResponse.json({ ok: true, dbConnected: true, resolvedItems });
  } catch (err) {
    console.error("[/api/feedback GET] error:", err);
    return NextResponse.json(
      { ok: false, dbConnected: true, resolvedItems: [] },
      { status: 500 }
    );
  }
}

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured." },
      { status: 503 }
    );
  }

  let body: {
    playerId?: unknown;
    playerName?: unknown;
    zillaId?: unknown;
    category?: unknown;
    rating?: unknown;
    message?: unknown;
    source?: unknown;
    matchesPlayed?: unknown;
    pageContext?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (message.length < 3) {
    return NextResponse.json(
      { ok: false, error: "Please write at least 3 characters of feedback." },
      { status: 400 }
    );
  }
  if (message.length > 1500) {
    return NextResponse.json(
      { ok: false, error: "Feedback must be 1,500 characters or fewer." },
      { status: 400 }
    );
  }

  const category = normalizeCategory(body.category);
  const rating = normalizeRating(body.rating);
  const source = normalizeSource(body.source);
  const pageContext =
    typeof body.pageContext === "string" ? body.pageContext.trim().slice(0, 32) || null : null;
  const bodyPlayerId =
    typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
  const bodyPlayerName =
    typeof body.playerName === "string" ? body.playerName.trim().slice(0, 32) : "";
  const bodyZillaId =
    typeof body.zillaId === "string" && DISTRICT_MAP[body.zillaId.trim()]
      ? body.zillaId.trim()
      : null;
  const bodyMatchesPlayed = Math.max(
    0,
    Math.min(1_000_000, Math.round(Number(body.matchesPlayed) || 0))
  );
  const userAgent = (req.headers.get("user-agent") || "").trim().slice(0, 255) || null;

  try {
    await ensureSchema();
    const pool = getPool();
    const ipHash = getClientIpHash(req);

    const ipRl = await checkRateLimit(pool, {
      scope: "feedback_ip",
      key: ipHash,
      limit: 12,
      windowSec: 3600,
    });
    if (!ipRl.allowed) {
      return rateLimitResponse(
        ipRl.retryAfterSec,
        "You have sent feedback several times recently. Please try again later."
      );
    }

    const auth = await resolveAuthenticatedPlayer(pool);
    const validFallbackGuestId =
      !auth.playerId && VALID_GUEST_ID_RE.test(bodyPlayerId) ? bodyPlayerId : "";
    const effectivePlayerId = auth.playerId || validFallbackGuestId;

    const playerRl = await checkRateLimit(pool, {
      scope: "feedback_player",
      key: effectivePlayerId || ipHash,
      limit: 6,
      windowSec: 3600,
    });
    if (!playerRl.allowed) {
      return rateLimitResponse(
        playerRl.retryAfterSec,
        "Too many feedback messages in a short time. Please try again later."
      );
    }

    let resolvedPlayerId: string | null = null;
    let resolvedPlayerName = bodyPlayerName || "Guest";
    let resolvedZillaId: string | null = bodyZillaId;
    let resolvedIsRegistered = 0;
    let resolvedMatchesPlayed = bodyMatchesPlayed;
    let authorizedPlayerRowId: string | null = null;
    let guestCookieToSet: string | null = null;

    if (effectivePlayerId) {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, nickname, zilla_id, is_registered, wins, losses, draws
         FROM players WHERE id = ? LIMIT 1`,
        [effectivePlayerId]
      );
      if (rows.length > 0) {
        const row = rows[0];
        const rowIsReg = Number(row.is_registered ?? 0) === 1;
        const isAuthorized =
          (auth.isAuthenticatedUser && auth.playerId === String(row.id)) ||
          (auth.hasVerifiedGuestCookie && !rowIsReg) ||
          (!auth.playerId && !rowIsReg);
        if (isAuthorized) {
          authorizedPlayerRowId = String(row.id);
          resolvedPlayerId = String(row.id);
          resolvedPlayerName = String(row.nickname || bodyPlayerName || "Guest").slice(0, 32);
          resolvedZillaId = DISTRICT_MAP[String(row.zilla_id)]
            ? String(row.zilla_id)
            : bodyZillaId;
          resolvedIsRegistered = rowIsReg ? 1 : 0;
          const dbMatches =
            Number(row.wins ?? 0) + Number(row.losses ?? 0) + Number(row.draws ?? 0);
          resolvedMatchesPlayed = Math.max(dbMatches, bodyMatchesPlayed);
          if (!auth.playerId && !rowIsReg) {
            guestCookieToSet = String(row.id);
          }
        }
      } else if (!auth.isAuthenticatedUser && VALID_GUEST_ID_RE.test(effectivePlayerId)) {
        // Brand-new guest not yet persisted to players table: keep guest player_id and issue signed guest cookie
        resolvedPlayerId = effectivePlayerId;
        if (!auth.hasVerifiedGuestCookie) {
          guestCookieToSet = effectivePlayerId;
        }
      }
    }

    const [insertRes] = await pool.query<ResultSetHeader>(
      `INSERT INTO user_feedback
         (player_id, player_name, zilla_id, is_registered, category, rating, message,
          source, matches_played, status, page_context, user_agent)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)`,
      [
        resolvedPlayerId,
        resolvedPlayerName,
        resolvedZillaId,
        resolvedIsRegistered,
        category,
        rating,
        message,
        source,
        resolvedMatchesPlayed,
        pageContext,
        userAgent,
      ]
    );

    if (authorizedPlayerRowId) {
      await pool.query(
        "UPDATE players SET feedback_prompt_seen = 1 WHERE id = ?",
        [authorizedPlayerRowId]
      );
    }

    const res = NextResponse.json({
      ok: true,
      id: Number(insertRes.insertId),
      createdAt: new Date().toISOString(),
    });
    if (guestCookieToSet) {
      setGuestSessionCookie(res, guestCookieToSet);
    }
    return res;
  } catch (err) {
    console.error("[/api/feedback POST] error:", err);
    return NextResponse.json(
      { ok: false, error: "Could not save your feedback. Please try again." },
      { status: 500 }
    );
  }
}

async function handlePatch(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false });
  }

  let body: { playerId?: unknown; ackResolvedIds?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // Allow empty body when user is authenticated via session cookie
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const auth = await resolveAuthenticatedPlayer(pool);

    if (Array.isArray(body.ackResolvedIds)) {
      const rl = await checkRateLimit(pool, {
        scope: "feedback_ack",
        key: getClientIpHash(req),
        limit: 30,
        windowSec: 3600,
      });
      if (!rl.allowed) {
        return rateLimitResponse(rl.retryAfterSec);
      }

      const cleanIds = Array.from(
        new Set(
          body.ackResolvedIds
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n > 0)
        )
      ).slice(0, 20);

      if (cleanIds.length === 0) {
        return NextResponse.json({ ok: true, acknowledged: 0 });
      }

      const placeholders = cleanIds.map(() => "?").join(",");
      if (auth.isAuthenticatedUser && auth.playerId) {
        await pool.query(
          `UPDATE user_feedback
           SET user_notified_at = COALESCE(user_notified_at, NOW())
           WHERE player_id = ? AND status = 'resolved' AND id IN (${placeholders})`,
          [auth.playerId, ...cleanIds]
        );
      } else if (auth.hasVerifiedGuestCookie && auth.playerId) {
        await pool.query(
          `UPDATE user_feedback
           SET user_notified_at = COALESCE(user_notified_at, NOW())
           WHERE player_id = ? AND is_registered = 0 AND status = 'resolved' AND id IN (${placeholders})`,
          [auth.playerId, ...cleanIds]
        );
      }

      return NextResponse.json({ ok: true, acknowledged: cleanIds.length });
    }

    const rl = await checkRateLimit(pool, {
      scope: "feedback_dismiss",
      key: getClientIpHash(req),
      limit: 20,
      windowSec: 3600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.retryAfterSec);
    }

    if (auth.isAuthenticatedUser && auth.playerId) {
      await pool.query(
        "UPDATE players SET feedback_prompt_seen = 1 WHERE id = ?",
        [auth.playerId]
      );
    } else if (auth.hasVerifiedGuestCookie && auth.playerId) {
      await pool.query(
        "UPDATE players SET feedback_prompt_seen = 1 WHERE id = ? AND is_registered = 0",
        [auth.playerId]
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/feedback PATCH] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to update status." }, { status: 500 });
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

export async function PATCH(req: NextRequest) {
  const res = await handlePatch(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
