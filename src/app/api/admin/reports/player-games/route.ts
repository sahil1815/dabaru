import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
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

    const sp = req.nextUrl.searchParams;
    const playerId = (sp.get("playerId") ?? "").trim().slice(0, 64);
    if (!playerId) {
      return NextResponse.json(
        { ok: false, error: "Missing playerId" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rawLimit = Number(sp.get("limit") ?? "5");
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(10, Math.floor(rawLimit)))
      : 5;
    const mode = sp.get("mode") === "all" ? "all" : "human";
    const highlightRoomId = (sp.get("highlightRoomId") ?? "").trim().toUpperCase().slice(0, 32);

    const modeFilter = mode === "human" ? "AND m.is_ai = 0" : "";

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         m.id, m.room_id, m.player_id, m.player_name, m.player_zilla_id,
         m.opponent_id, m.opponent_name, m.opponent_zilla_id,
         m.opponent_elo, m.is_ai, m.match_mode, m.time_control,
         m.outcome, m.reason, m.moves_count, m.player_color, m.player_elo,
         m.moves_san,
         m.host_tab_switches, m.guest_tab_switches, m.host_blur_sec, m.guest_blur_sec,
         m.created_at,
         lr.host_id AS lr_host_id,
         lr.host_tab_switches AS lr_host_sw,
         lr.guest_tab_switches AS lr_guest_sw,
         lr.host_blur_ms AS lr_host_blur_ms,
         lr.guest_blur_ms AS lr_guest_blur_ms
       FROM matches m
       LEFT JOIN live_rooms lr ON lr.room_id = m.room_id
       WHERE (m.player_id = ? OR m.opponent_id = ?)
         ${modeFilter}
       ORDER BY m.id DESC
       LIMIT ?`,
      [playerId, playerId, limit]
    );

    const [formRows] = await pool.query<RowDataPacket[]>(
      `SELECT m.player_id, m.outcome
       FROM matches m
       WHERE (m.player_id = ? OR m.opponent_id = ?)
         AND m.is_ai = 0
       ORDER BY m.id DESC
       LIMIT 10`,
      [playerId, playerId]
    );

    let formWins = 0;
    let formLosses = 0;
    let formDraws = 0;
    for (const r of formRows) {
      const isPrimary = String(r.player_id) === playerId;
      const rawOut = String(r.outcome || "draw");
      const suspectOut =
        rawOut === "draw"
          ? "draw"
          : isPrimary
            ? rawOut
            : rawOut === "win"
              ? "loss"
              : "win";
      if (suspectOut === "win") formWins += 1;
      else if (suspectOut === "loss") formLosses += 1;
      else formDraws += 1;
    }
    const formGames = formWins + formLosses + formDraws;
    const formWinRate = formGames > 0 ? Math.round((formWins / formGames) * 100) : 0;

    const games = rows.map((r) => {
      const isPrimary = String(r.player_id) === playerId;
      const isAi = Number(r.is_ai ?? 0) === 1;
      const rawMode = String(r.match_mode || "");
      const matchMode: "ai" | "friend" | "queue" =
        rawMode === "ai" || rawMode === "friend" || rawMode === "queue"
          ? rawMode
          : isAi
            ? "ai"
            : "queue";

      const rawColor = r.player_color === "w" || r.player_color === "b" ? r.player_color : null;
      const suspectColor: "w" | "b" | null =
        rawColor === null ? null : isPrimary ? rawColor : rawColor === "w" ? "b" : "w";

      const rawOut = String(r.outcome || "draw");
      const suspectOutcome: "win" | "loss" | "draw" =
        rawOut === "draw"
          ? "draw"
          : rawOut === "win"
            ? isPrimary
              ? "win"
              : "loss"
            : isPrimary
              ? "loss"
              : "win";

      const oppZillaId = isPrimary
        ? r.opponent_zilla_id
          ? String(r.opponent_zilla_id)
          : null
        : r.player_zilla_id
          ? String(r.player_zilla_id)
          : null;
      const oppZillaName = isAi
        ? "AI Bot"
        : oppZillaId && DISTRICT_MAP[oppZillaId]
          ? DISTRICT_MAP[oppZillaId].name
          : oppZillaId || "Unknown";

      const rawSuspectElo = isPrimary ? r.player_elo : r.opponent_elo;
      const rawOppElo = isPrimary ? r.opponent_elo : r.player_elo;

      let suspectTabSwitches: number | null = null;
      let suspectBlurSec: number | null = null;
      if (!isAi) {
        const mSw = isPrimary ? r.host_tab_switches : r.guest_tab_switches;
        const mBlur = isPrimary ? r.host_blur_sec : r.guest_blur_sec;
        if (mSw !== null && mSw !== undefined) {
          suspectTabSwitches = Math.max(0, Number(mSw));
        }
        if (mBlur !== null && mBlur !== undefined) {
          suspectBlurSec = Math.max(0, Number(mBlur));
        }
        // Fallback to live_rooms if matches row predated telemetry persistence
        if (suspectTabSwitches === null && r.lr_host_id) {
          const isLrHost = String(r.lr_host_id) === playerId;
          const lrSw = isLrHost ? r.lr_host_sw : r.lr_guest_sw;
          const lrBlurMs = isLrHost ? r.lr_host_blur_ms : r.lr_guest_blur_ms;
          if (lrSw !== null && lrSw !== undefined) {
            suspectTabSwitches = Math.max(0, Number(lrSw));
          }
          if (lrBlurMs !== null && lrBlurMs !== undefined) {
            suspectBlurSec = Math.max(0, Math.round(Number(lrBlurMs) / 1000));
          }
        }
      }

      const roomId = r.room_id ? String(r.room_id) : null;
      const isReportedRoom =
        Boolean(highlightRoomId && roomId && roomId.toUpperCase() === highlightRoomId);

      return {
        matchId: Number(r.id),
        roomId,
        isReportedRoom,
        matchMode,
        timeControl: String(r.time_control || "1+0"),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        reason: String(r.reason || "Finished"),
        movesCount: Number(r.moves_count ?? 0),
        movesSan: r.moves_san ? String(r.moves_san) : null,
        suspectColor,
        suspectOutcome,
        suspectElo:
          rawSuspectElo !== null && rawSuspectElo !== undefined ? Number(rawSuspectElo) : null,
        opponentName: isPrimary
          ? String(r.opponent_name || (isAi ? "AI Bot" : "Rival"))
          : String(r.player_name || "Rival"),
        opponentZillaId: oppZillaId,
        opponentZillaName: oppZillaName,
        opponentElo: rawOppElo !== null && rawOppElo !== undefined ? Number(rawOppElo) : null,
        suspectTabSwitches,
        suspectBlurSec,
      };
    });

    return NextResponse.json(
      {
        ok: true,
        playerId,
        mode,
        games,
        recentForm: {
          games: formGames,
          wins: formWins,
          losses: formLosses,
          draws: formDraws,
          winRate: formWinRate,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[/api/admin/reports/player-games GET] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to load player games" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
