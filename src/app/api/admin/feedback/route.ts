import { NextRequest, NextResponse } from "next/server";
import { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FeedbackStatus = "new" | "read" | "resolved";
type FeedbackCategory = "suggestion" | "bug" | "praise" | "other";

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
    const [[summaryRows], [rows]] = await Promise.all([
      pool.query<RowDataPacket[]>(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS unread,
           SUM(CASE WHEN status = 'read' THEN 1 ELSE 0 END) AS read_cnt,
           SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolved_cnt,
           SUM(CASE WHEN DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS today_cnt,
           SUM(CASE WHEN rating BETWEEN 1 AND 5 THEN rating ELSE 0 END) AS rating_sum,
           SUM(CASE WHEN rating BETWEEN 1 AND 5 THEN 1 ELSE 0 END) AS rated_cnt,
           SUM(CASE WHEN source = 'auto_prompt' THEN 1 ELSE 0 END) AS from_auto_prompt,
           SUM(CASE WHEN source <> 'auto_prompt' THEN 1 ELSE 0 END) AS from_corner_button,
           SUM(CASE WHEN category = 'bug' THEN 1 ELSE 0 END) AS cat_bug,
           SUM(CASE WHEN category = 'praise' THEN 1 ELSE 0 END) AS cat_praise,
           SUM(CASE WHEN category = 'other' THEN 1 ELSE 0 END) AS cat_other,
           SUM(CASE WHEN category NOT IN ('bug','praise','other') OR category IS NULL THEN 1 ELSE 0 END) AS cat_suggestion
         FROM user_feedback`,
        [todayBst]
      ),
      pool.query<RowDataPacket[]>(
        `SELECT id, player_id, player_name, zilla_id, is_registered, category, rating,
                message, source, matches_played, status, admin_note, resolved_at,
                user_notified_at, page_context, user_agent, created_at
         FROM user_feedback
         ORDER BY created_at DESC, id DESC
         LIMIT 500`
      ),
    ]);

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

    const sr = summaryRows[0] ?? {};
    const ratingSum = Number(sr.rating_sum ?? 0);
    const ratedCount = Number(sr.rated_cnt ?? 0);
    const avgRating = ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 10) / 10 : null;
    const byCategory: Record<FeedbackCategory, number> = {
      suggestion: Number(sr.cat_suggestion ?? 0),
      bug: Number(sr.cat_bug ?? 0),
      praise: Number(sr.cat_praise ?? 0),
      other: Number(sr.cat_other ?? 0),
    };

    return NextResponse.json({
      ok: true,
      summary: {
        total: Number(sr.total ?? 0),
        unread: Number(sr.unread ?? 0),
        read: Number(sr.read_cnt ?? 0),
        resolved: Number(sr.resolved_cnt ?? 0),
        today: Number(sr.today_cnt ?? 0),
        avgRating,
        ratedCount,
        fromAutoPrompt: Number(sr.from_auto_prompt ?? 0),
        fromCornerButton: Number(sr.from_corner_button ?? 0),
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

    let body: {
      markAllRead?: boolean;
      id?: unknown;
      status?: unknown;
      adminNote?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
    }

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
