import { NextRequest, NextResponse } from "next/server";
import { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FeedbackStatus = "new" | "read" | "resolved";
type FeedbackCategory = "suggestion" | "bug" | "praise" | "other";

function getDhakaDateFromDate(date: Date): string {
  const bstMs = date.getTime() + 6 * 3600 * 1000;
  return new Date(bstMs).toISOString().slice(0, 10);
}

function isValidStatus(raw: unknown): raw is FeedbackStatus {
  return raw === "new" || raw === "read" || raw === "resolved";
}

function normalizeCategory(raw: unknown): FeedbackCategory {
  if (raw === "bug" || raw === "praise" || raw === "other" || raw === "suggestion") {
    return raw;
  }
  return "suggestion";
}

async function handleGet() {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured" }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const session = await getSessionFromCookies(pool, "admin");
    if (!session) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const todayBst = getDhakaDateString();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, player_id, player_name, zilla_id, is_registered, category, rating,
              message, source, matches_played, status, admin_note, resolved_at,
              user_notified_at, page_context, user_agent, created_at
       FROM user_feedback
       ORDER BY created_at DESC, id DESC
       LIMIT 500`
    );

    const byCategory: Record<FeedbackCategory, number> = {
      suggestion: 0,
      bug: 0,
      praise: 0,
      other: 0,
    };
    let unread = 0;
    let read = 0;
    let resolved = 0;
    let today = 0;
    let ratingSum = 0;
    let ratedCount = 0;
    let fromAutoPrompt = 0;
    let fromCornerButton = 0;

    const items = rows.map((r) => {
      const created = new Date(r.created_at);
      const status: FeedbackStatus = isValidStatus(r.status) ? r.status : "new";
      const category = normalizeCategory(r.category);
      const source = r.source === "auto_prompt" ? "auto_prompt" : "corner_button";
      const rawRating = r.rating !== null && r.rating !== undefined ? Number(r.rating) : null;
      const rating =
        rawRating !== null && Number.isInteger(rawRating) && rawRating >= 1 && rawRating <= 5
          ? rawRating
          : null;

      if (status === "new") unread += 1;
      else if (status === "read") read += 1;
      else resolved += 1;

      if (getDhakaDateFromDate(created) === todayBst) today += 1;
      byCategory[category] += 1;
      if (source === "auto_prompt") fromAutoPrompt += 1;
      else fromCornerButton += 1;
      if (rating !== null) {
        ratingSum += rating;
        ratedCount += 1;
      }

      const zillaId = r.zilla_id ? String(r.zilla_id) : null;
      const zillaName = zillaId && DISTRICT_MAP[zillaId] ? DISTRICT_MAP[zillaId].name : null;

      return {
        id: Number(r.id),
        playerId: r.player_id ? String(r.player_id) : null,
        playerName: String(r.player_name || "Guest"),
        zillaId,
        zillaName,
        isRegistered: Number(r.is_registered ?? 0) === 1,
        category,
        rating,
        message: String(r.message || ""),
        source,
        matchesPlayed: Math.max(0, Number(r.matches_played ?? 0)),
        status,
        adminNote: r.admin_note ? String(r.admin_note) : null,
        resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
        userNotifiedAt: r.user_notified_at ? new Date(r.user_notified_at).toISOString() : null,
        pageContext: r.page_context ? String(r.page_context) : null,
        userAgent: r.user_agent ? String(r.user_agent) : null,
        createdAt: created.toISOString(),
      };
    });

    const avgRating = ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 10) / 10 : null;

    return NextResponse.json({
      ok: true,
      summary: {
        total: items.length,
        unread,
        read,
        resolved,
        today,
        avgRating,
        ratedCount,
        fromAutoPrompt,
        fromCornerButton,
        byCategory,
      },
      items,
    });
  } catch (err) {
    console.error("[/api/admin/feedback GET] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to load feedback" }, { status: 500 });
  }
}

async function handlePatch(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured" }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const session = await getSessionFromCookies(pool, "admin");
    if (!session) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      markAllRead?: boolean;
      id?: unknown;
      status?: unknown;
      adminNote?: unknown;
    };

    if (body.markAllRead === true) {
      await pool.query("UPDATE user_feedback SET status = 'read' WHERE status = 'new'");
      return NextResponse.json({ ok: true });
    }

    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid feedback ID" }, { status: 400 });
    }
    if (!isValidStatus(body.status)) {
      return NextResponse.json({ ok: false, error: "Invalid status value" }, { status: 400 });
    }

    if (body.status === "resolved") {
      const adminNote =
        typeof body.adminNote === "string" ? body.adminNote.trim().slice(0, 500) || null : null;
      await pool.query(
        `UPDATE user_feedback
         SET status = 'resolved',
             admin_note = ?,
             resolved_at = COALESCE(resolved_at, NOW()),
             user_notified_at = NULL
         WHERE id = ?`,
        [adminNote, id]
      );
    } else {
      await pool.query(
        `UPDATE user_feedback
         SET status = ?,
             resolved_at = IF(? = 'new', NULL, resolved_at),
             user_notified_at = IF(? = 'new', NULL, user_notified_at),
             admin_note = IF(? = 'new', NULL, admin_note)
         WHERE id = ?`,
        [body.status, body.status, body.status, body.status, id]
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/admin/feedback PATCH] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to update feedback" }, { status: 500 });
  }
}

async function handleDelete(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured" }, { status: 503 });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const session = await getSessionFromCookies(pool, "admin");
    if (!session) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    let rawId: unknown = req.nextUrl.searchParams.get("id");
    if (rawId === null || rawId === "") {
      const body = (await req.json().catch(() => ({}))) as { id?: unknown };
      rawId = body.id;
    }

    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ ok: false, error: "Invalid feedback ID" }, { status: 400 });
    }

    await pool.query<ResultSetHeader>("DELETE FROM user_feedback WHERE id = ?", [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[/api/admin/feedback DELETE] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to delete feedback" }, { status: 500 });
  }
}

export async function GET() {
  const res = await handleGet();
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function PATCH(req: NextRequest) {
  const res = await handlePatch(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function DELETE(req: NextRequest) {
  const res = await handleDelete(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
