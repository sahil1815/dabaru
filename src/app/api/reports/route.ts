import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ReportReason = "engine" | "stalling" | "username" | "other";

function normalizeReason(raw: unknown): ReportReason {
  if (raw === "engine" || raw === "stalling" || raw === "username" || raw === "other") {
    return raw;
  }
  return "engine";
}

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Fair-play reporting is currently unavailable." },
      { status: 503 }
    );
  }

  let body: {
    playerId?: string;
    reporterName?: string;
    roomId?: string | null;
    matchId?: number | null;
    reportedPlayerId?: string | null;
    reportedName?: string | null;
    reportedZillaId?: string | null;
    reportedColor?: "w" | "b" | null;
    timeControl?: string | null;
    reason?: unknown;
    note?: unknown;
    movesSan?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body." }, { status: 400 });
  }

  try {
    await ensureSchema();
    const pool = getPool();

    const userSession = await getSessionFromCookies(pool, "user");
    const rawReporterId =
      typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
    const reporterId = (userSession?.playerId || rawReporterId).slice(0, 64);

    if (!reporterId) {
      return NextResponse.json({ ok: false, error: "Missing player identity." }, { status: 400 });
    }

    const rl = await checkRateLimit(pool, {
      scope: "player_report",
      key: `${getClientIpHash(req)}:${reporterId.slice(0, 24)}`,
      limit: 5,
      windowSec: 3600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSec,
        "You have reached the hourly report limit. Please try again later."
      );
    }

    const rawRoomId =
      typeof body.roomId === "string"
        ? body.roomId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32)
        : "";
    const matchId =
      typeof body.matchId === "number" && Number.isFinite(body.matchId) && body.matchId > 0
        ? Math.floor(body.matchId)
        : null;
    const rawReportedId =
      typeof body.reportedPlayerId === "string"
        ? body.reportedPlayerId.trim().slice(0, 64)
        : "";

    // Never allow reporting AI bots
    if (
      rawRoomId.startsWith("AI-") ||
      rawReportedId.toLowerCase() === "ai" ||
      rawReportedId.startsWith("ai-")
    ) {
      return NextResponse.json(
        { ok: false, error: "Reports are only available for human matches." },
        { status: 400 }
      );
    }

    const reason = normalizeReason(body.reason);
    const note =
      typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : null;

    let reporterName =
      (typeof body.reporterName === "string" ? body.reporterName.trim().slice(0, 32) : "") ||
      "Player";
    let reportedPlayerId: string | null = rawReportedId || null;
    let reportedName =
      (typeof body.reportedName === "string" ? body.reportedName.trim().slice(0, 32) : "") ||
      "Rival";
    let reportedZillaId: string | null =
      typeof body.reportedZillaId === "string" && DISTRICT_MAP[body.reportedZillaId]
        ? body.reportedZillaId
        : null;
    let reportedColor: "w" | "b" | null =
      body.reportedColor === "w" || body.reportedColor === "b" ? body.reportedColor : null;
    let timeControl: string | null =
      typeof body.timeControl === "string" ? body.timeControl.trim().slice(0, 12) : null;
    let movesSan: string | null =
      typeof body.movesSan === "string"
        ? body.movesSan.trim().slice(0, 8000) || null
        : Array.isArray(body.movesSan)
          ? body.movesSan.map(String).join(" ").trim().slice(0, 8000) || null
          : null;
    let reportedTabSwitches: number | null = null;
    let reportedBlurSec: number | null = null;
    let resolvedRoomId: string | null = rawRoomId || null;

    // Fetch reporter's canonical name if known
    const [repRows] = await pool.query<RowDataPacket[]>(
      "SELECT nickname FROM players WHERE id = ? LIMIT 1",
      [reporterId]
    );
    if (repRows.length > 0 && repRows[0].nickname) {
      reporterName = String(repRows[0].nickname).slice(0, 32);
    }

    // 1. Authoritative lookup from live_rooms when available
    if (resolvedRoomId) {
      const [roomRows] = await pool.query<RowDataPacket[]>(
        `SELECT room_id, time_control, host_id, host_name, host_zilla_id, host_color,
                guest_id, guest_name, guest_zilla_id,
                host_tab_switches, guest_tab_switches, host_blur_ms, guest_blur_ms
         FROM live_rooms WHERE room_id = ? LIMIT 1`,
        [resolvedRoomId]
      );
      if (roomRows.length > 0) {
        const room = roomRows[0];
        const reporterIsHost = String(room.host_id) === reporterId;
        const reporterIsGuest = Boolean(room.guest_id) && String(room.guest_id) === reporterId;
        if (reporterIsHost && room.guest_id) {
          reportedPlayerId = String(room.guest_id);
          reportedName = String(room.guest_name || reportedName).slice(0, 32);
          reportedZillaId = DISTRICT_MAP[String(room.guest_zilla_id)]
            ? String(room.guest_zilla_id)
            : reportedZillaId;
          reportedColor = room.host_color === "w" ? "b" : "w";
          timeControl = String(room.time_control || timeControl || "").slice(0, 12) || null;
          reportedTabSwitches = Math.max(0, Number(room.guest_tab_switches ?? 0));
          reportedBlurSec = Math.max(0, Math.round(Number(room.guest_blur_ms ?? 0) / 1000));
        } else if (reporterIsGuest) {
          reportedPlayerId = String(room.host_id);
          reportedName = String(room.host_name || reportedName).slice(0, 32);
          reportedZillaId = DISTRICT_MAP[String(room.host_zilla_id)]
            ? String(room.host_zilla_id)
            : reportedZillaId;
          reportedColor = room.host_color === "w" ? "w" : "b";
          timeControl = String(room.time_control || timeControl || "").slice(0, 12) || null;
          reportedTabSwitches = Math.max(0, Number(room.host_tab_switches ?? 0));
          reportedBlurSec = Math.max(0, Math.round(Number(room.host_blur_ms ?? 0) / 1000));
        }
      }
    }

    // 2. Authoritative enrichment from matches (covers My Games replay reports & pruned rooms)
    if (matchId || resolvedRoomId) {
      const [matchRows] = await pool.query<RowDataPacket[]>(
        matchId
          ? `SELECT id, room_id, player_id, player_name, player_zilla_id, player_color,
                    opponent_id, opponent_name, opponent_zilla_id, is_ai, time_control, moves_san,
                    host_tab_switches, guest_tab_switches, host_blur_sec, guest_blur_sec
             FROM matches WHERE id = ? LIMIT 1`
          : `SELECT id, room_id, player_id, player_name, player_zilla_id, player_color,
                    opponent_id, opponent_name, opponent_zilla_id, is_ai, time_control, moves_san,
                    host_tab_switches, guest_tab_switches, host_blur_sec, guest_blur_sec
             FROM matches WHERE room_id = ? LIMIT 1`,
        [matchId || resolvedRoomId]
      );
      if (matchRows.length > 0) {
        const m = matchRows[0];
        if (Number(m.is_ai ?? 0) === 1) {
          return NextResponse.json(
            { ok: false, error: "Reports are only available for human matches." },
            { status: 400 }
          );
        }
        resolvedRoomId = resolvedRoomId || (m.room_id ? String(m.room_id) : null);
        timeControl = timeControl || (m.time_control ? String(m.time_control).slice(0, 12) : null);
        if (!movesSan && m.moves_san) {
          movesSan = String(m.moves_san).slice(0, 8000);
        }
        if (String(m.player_id) === reporterId) {
          reportedPlayerId = m.opponent_id ? String(m.opponent_id) : reportedPlayerId;
          reportedName = String(m.opponent_name || reportedName).slice(0, 32);
          reportedZillaId = DISTRICT_MAP[String(m.opponent_zilla_id)]
            ? String(m.opponent_zilla_id)
            : reportedZillaId;
          reportedColor =
            m.player_color === "w" ? "b" : m.player_color === "b" ? "w" : reportedColor;
          if (reportedTabSwitches === null && m.guest_tab_switches !== null && m.guest_tab_switches !== undefined) {
            reportedTabSwitches = Math.max(0, Number(m.guest_tab_switches));
          }
          if (reportedBlurSec === null && m.guest_blur_sec !== null && m.guest_blur_sec !== undefined) {
            reportedBlurSec = Math.max(0, Number(m.guest_blur_sec));
          }
        } else if (m.opponent_id && String(m.opponent_id) === reporterId) {
          reportedPlayerId = String(m.player_id);
          reportedName = String(m.player_name || reportedName).slice(0, 32);
          reportedZillaId = DISTRICT_MAP[String(m.player_zilla_id)]
            ? String(m.player_zilla_id)
            : reportedZillaId;
          reportedColor =
            m.player_color === "w" || m.player_color === "b" ? m.player_color : reportedColor;
          if (reportedTabSwitches === null && m.host_tab_switches !== null && m.host_tab_switches !== undefined) {
            reportedTabSwitches = Math.max(0, Number(m.host_tab_switches));
          }
          if (reportedBlurSec === null && m.host_blur_sec !== null && m.host_blur_sec !== undefined) {
            reportedBlurSec = Math.max(0, Number(m.host_blur_sec));
          }
        }
      }
    }

    if (reportedPlayerId && reportedPlayerId === reporterId) {
      return NextResponse.json(
        { ok: false, error: "You cannot report yourself." },
        { status: 400 }
      );
    }

    const dedupeRoomId = resolvedRoomId || (matchId ? `M-${matchId}` : `N-${Date.now()}`);

    try {
      await pool.query(
        `INSERT INTO player_reports
           (reporter_id, reporter_name, reported_player_id, reported_name, reported_zilla_id,
            room_id, match_id, time_control, reason, note, moves_san, reported_color,
            reported_tab_switches, reported_blur_sec, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
        [
          reporterId,
          reporterName,
          reportedPlayerId,
          reportedName,
          reportedZillaId,
          dedupeRoomId,
          matchId,
          timeControl,
          reason,
          note,
          movesSan,
          reportedColor,
          reportedTabSwitches,
          reportedBlurSec,
        ]
      );
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "ER_DUP_ENTRY") {
        return NextResponse.json({
          ok: true,
          alreadyReported: true,
          message: "You already reported this match. Our team will review it.",
        });
      }
      throw err;
    }

    return NextResponse.json({
      ok: true,
      alreadyReported: false,
      message: "Report submitted for fair-play review.",
    });
  } catch (err) {
    console.error("[/api/reports POST] error:", err);
    return NextResponse.json(
      { ok: false, error: "Could not submit report right now. Please try again." },
      { status: 500 }
    );
  }
}
