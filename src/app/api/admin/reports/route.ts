import { NextRequest, NextResponse } from "next/server";
import { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies, toBanAppealRef } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ReportStatus = "open" | "reviewed" | "actioned" | "dismissed";

function isValidStatus(raw: unknown): raw is ReportStatus {
  return raw === "open" || raw === "reviewed" || raw === "actioned" || raw === "dismissed";
}

export async function GET(req: NextRequest) {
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

    const statusParam = req.nextUrl.searchParams.get("status") || "all";
    const whereClause =
      statusParam === "open"
        ? "WHERE r.status = 'open'"
        : statusParam === "actioned"
          ? "WHERE r.status = 'actioned'"
          : statusParam === "dismissed"
            ? "WHERE r.status = 'dismissed'"
            : "";

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_cnt,
         SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_cnt,
         SUM(CASE WHEN status = 'actioned' THEN 1 ELSE 0 END) AS actioned_cnt,
         SUM(CASE WHEN status = 'dismissed' THEN 1 ELSE 0 END) AS dismissed_cnt
       FROM player_reports`
    );
    const [bannedCountRows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM players WHERE COALESCE(is_banned, 0) = 1"
    );
    const [bannedPlayerRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         p.id, p.nickname, p.zilla_id, p.personal_elo, p.wins, p.losses, p.draws,
         p.is_registered, p.ban_reason, p.banned_at,
         (
           SELECT COUNT(*) FROM player_reports pr
           WHERE pr.reported_player_id = p.id
         ) AS report_count
       FROM players p
       WHERE COALESCE(p.is_banned, 0) = 1
       ORDER BY COALESCE(p.banned_at, p.last_seen, p.created_at) DESC
       LIMIT 200`
    );

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         r.id, r.reporter_id, r.reporter_name,
         r.reported_player_id, r.reported_name, r.reported_zilla_id,
         r.room_id, r.match_id, r.time_control,
         r.reason, r.note, r.moves_san, r.reported_color,
         r.reported_tab_switches, r.reported_blur_sec,
         r.status, r.admin_note, r.reviewed_at, r.created_at,
         p.personal_elo AS suspect_elo,
         p.wins AS suspect_wins,
         p.losses AS suspect_losses,
         p.is_registered AS suspect_is_registered,
         p.is_banned AS suspect_is_banned,
         p.ban_reason AS suspect_ban_reason,
         (
           SELECT COUNT(*) FROM player_reports pr2
           WHERE pr2.reported_player_id IS NOT NULL
             AND pr2.reported_player_id = r.reported_player_id
         ) AS suspect_report_count
       FROM player_reports r
       LEFT JOIN players p ON p.id = r.reported_player_id
       ${whereClause}
       ORDER BY FIELD(r.status, 'open', 'reviewed', 'actioned', 'dismissed'), r.created_at DESC
       LIMIT 100`
    );

    const reports = rows.map((r) => {
      const zId = r.reported_zilla_id ? String(r.reported_zilla_id) : null;
      return {
        id: Number(r.id),
        reporterId: r.reporter_id ? String(r.reporter_id) : null,
        reporterName: String(r.reporter_name || "Player"),
        reportedPlayerId: r.reported_player_id ? String(r.reported_player_id) : null,
        reportedName: String(r.reported_name || "Rival"),
        reportedZillaId: zId,
        reportedZillaName: zId && DISTRICT_MAP[zId] ? DISTRICT_MAP[zId].name : zId || "Unknown",
        roomId: r.room_id ? String(r.room_id) : null,
        matchId: r.match_id !== null ? Number(r.match_id) : null,
        timeControl: r.time_control ? String(r.time_control) : null,
        reason: String(r.reason || "engine") as "engine" | "stalling" | "username" | "other",
        note: r.note ? String(r.note) : null,
        movesSan: r.moves_san ? String(r.moves_san) : null,
        reportedColor:
          r.reported_color === "w" || r.reported_color === "b"
            ? (r.reported_color as "w" | "b")
            : null,
        reportedTabSwitches:
          r.reported_tab_switches !== null && r.reported_tab_switches !== undefined
            ? Number(r.reported_tab_switches)
            : null,
        reportedBlurSec:
          r.reported_blur_sec !== null && r.reported_blur_sec !== undefined
            ? Number(r.reported_blur_sec)
            : null,
        status: String(r.status || "open") as ReportStatus,
        adminNote: r.admin_note ? String(r.admin_note) : null,
        reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        suspectElo: r.suspect_elo !== null && r.suspect_elo !== undefined ? Number(r.suspect_elo) : null,
        suspectWins: r.suspect_wins !== null && r.suspect_wins !== undefined ? Number(r.suspect_wins) : null,
        suspectLosses:
          r.suspect_losses !== null && r.suspect_losses !== undefined ? Number(r.suspect_losses) : null,
        suspectIsRegistered: Number(r.suspect_is_registered ?? 0) === 1,
        suspectIsBanned: Number(r.suspect_is_banned ?? 0) === 1,
        suspectBanReason: r.suspect_ban_reason ? String(r.suspect_ban_reason) : null,
        suspectBanRef: r.reported_player_id ? toBanAppealRef(String(r.reported_player_id)) : null,
        suspectReportCount: Number(r.suspect_report_count ?? 1),
      };
    });

    const bannedPlayers = bannedPlayerRows.map((p) => {
      const zId = p.zilla_id ? String(p.zilla_id) : null;
      const pid = String(p.id);
      return {
        id: pid,
        nickname: String(p.nickname || "Player"),
        zillaId: zId,
        zillaName: zId && DISTRICT_MAP[zId] ? DISTRICT_MAP[zId].name : zId || "Unknown",
        elo: Number(p.personal_elo ?? 1200),
        wins: Number(p.wins ?? 0),
        losses: Number(p.losses ?? 0),
        draws: Number(p.draws ?? 0),
        isRegistered: Number(p.is_registered ?? 0) === 1,
        banReason: p.ban_reason ? String(p.ban_reason) : null,
        bannedAt: p.banned_at ? new Date(p.banned_at).toISOString() : null,
        banRef: toBanAppealRef(pid),
        reportCount: Number(p.report_count ?? 0),
      };
    });

    return NextResponse.json(
      {
        ok: true,
        counts: {
          total: Number(countRows[0]?.total_cnt ?? 0),
          open: Number(countRows[0]?.open_cnt ?? 0),
          actioned: Number(countRows[0]?.actioned_cnt ?? 0),
          dismissed: Number(countRows[0]?.dismissed_cnt ?? 0),
          bannedPlayers: Number(bannedCountRows[0]?.cnt ?? 0),
        },
        reports,
        bannedPlayers,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[/api/admin/reports GET] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to load reports" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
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
      id?: number;
      playerId?: unknown;
      status?: unknown;
      adminNote?: unknown;
      banAction?: "ban" | "unban";
      banReason?: unknown;
    };
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object") {
        return NextResponse.json(
          { ok: false, error: "Invalid JSON payload" },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
      body = parsed as typeof body;
    } catch {
      return NextResponse.json(
        { ok: false, error: "Invalid JSON payload" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const directPlayerId =
      typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
    if (directPlayerId && (body.banAction === "ban" || body.banAction === "unban")) {
      if (body.banAction === "ban") {
        const banReason =
          (typeof body.banReason === "string" ? body.banReason.trim().slice(0, 255) : "") ||
          "Fair Play Restriction: Suspended from Dabaru matches pending Fair Play verification.";
        const [upd] = await pool.query<ResultSetHeader>(
          "UPDATE players SET is_banned = 1, ban_reason = ?, banned_at = NOW() WHERE id = ?",
          [banReason, directPlayerId]
        );
        if (upd.affectedRows === 0) {
          return NextResponse.json(
            { ok: false, error: "Player not found" },
            { status: 404, headers: { "Cache-Control": "no-store" } }
          );
        }
        await pool.query(
          "UPDATE player_reports SET status = 'actioned', reviewed_at = NOW(), admin_note = COALESCE(?, admin_note) WHERE reported_player_id = ? AND status = 'open'",
          [
            typeof body.adminNote === "string" && body.adminNote.trim()
              ? body.adminNote.trim().slice(0, 500)
              : "Fair-play ban applied",
            directPlayerId,
          ]
        );
        globalThis.__dabaruTopPlayersCache = undefined;
        return NextResponse.json(
          { ok: true, banned: true },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      const [upd] = await pool.query<ResultSetHeader>(
        "UPDATE players SET is_banned = 0, ban_reason = NULL, banned_at = NULL WHERE id = ?",
        [directPlayerId]
      );
      if (upd.affectedRows === 0) {
        return NextResponse.json(
          { ok: false, error: "Player not found" },
          { status: 404, headers: { "Cache-Control": "no-store" } }
        );
      }
      globalThis.__dabaruTopPlayersCache = undefined;
      return NextResponse.json(
        { ok: true, banned: false },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const id = Number(body.id);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json(
        { ok: false, error: "Invalid report ID" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const [existingRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, reported_player_id, status FROM player_reports WHERE id = ? LIMIT 1",
      [id]
    );
    if (existingRows.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Report not found" },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    const reportedPlayerId = existingRows[0].reported_player_id
      ? String(existingRows[0].reported_player_id)
      : null;

    if (body.banAction === "ban" && reportedPlayerId) {
      const banReason =
        (typeof body.banReason === "string" ? body.banReason.trim().slice(0, 255) : "") ||
        "Fair Play Restriction: Suspended from Dabaru matches pending Fair Play verification.";
      await pool.query(
        "UPDATE players SET is_banned = 1, ban_reason = ?, banned_at = NOW() WHERE id = ?",
        [banReason, reportedPlayerId]
      );
      await pool.query(
        "UPDATE player_reports SET status = 'actioned', reviewed_at = NOW(), admin_note = COALESCE(?, admin_note) WHERE reported_player_id = ? AND status = 'open'",
        [
          typeof body.adminNote === "string" && body.adminNote.trim()
            ? body.adminNote.trim().slice(0, 500)
            : "Fair-play ban applied",
          reportedPlayerId,
        ]
      );
      globalThis.__dabaruTopPlayersCache = undefined;
      return NextResponse.json(
        { ok: true, banned: true },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (body.banAction === "unban" && reportedPlayerId) {
      await pool.query(
        "UPDATE players SET is_banned = 0, ban_reason = NULL, banned_at = NULL WHERE id = ?",
        [reportedPlayerId]
      );
      globalThis.__dabaruTopPlayersCache = undefined;
      return NextResponse.json(
        { ok: true, banned: false },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const updates: string[] = [];
    const values: Array<string | number | null> = [];

    if (body.status !== undefined && isValidStatus(body.status)) {
      updates.push("status = ?");
      values.push(body.status);
      if (body.status !== "open") {
        updates.push("reviewed_at = NOW()");
      }
    }
    if (body.adminNote !== undefined) {
      updates.push("admin_note = ?");
      values.push(
        typeof body.adminNote === "string" ? body.adminNote.trim().slice(0, 500) || null : null
      );
    }

    if (updates.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Nothing to update" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    values.push(id);
    await pool.query<ResultSetHeader>(
      `UPDATE player_reports SET ${updates.join(", ")} WHERE id = ?`,
      values
    );

    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[/api/admin/reports PATCH] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to update report" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const session = await getSessionFromCookies(pool, "admin");
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const idParam = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isFinite(idParam) || idParam <= 0) {
      return NextResponse.json(
        { ok: false, error: "Invalid report ID" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    await pool.query("DELETE FROM player_reports WHERE id = ?", [idParam]);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[/api/admin/reports DELETE] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to delete report" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
