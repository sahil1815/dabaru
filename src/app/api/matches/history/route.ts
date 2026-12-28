import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { type MatchOutcome } from "@/lib/elo";
import { type HistoryMatchItem, type HistorySummary } from "@/lib/matchReplay";
import { normalizeTimeControl } from "@/lib/timeControls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface MatchHistoryRow extends RowDataPacket {
  id: number;
  room_id: string | null;
  player_id: string;
  player_name: string;
  player_zilla_id: string;
  opponent_id: string | null;
  opponent_name: string;
  opponent_zilla_id: string;
  opponent_elo: number;
  is_ai: number;
  match_mode: string;
  time_control: string;
  outcome: MatchOutcome;
  reason: string;
  personal_delta: number;
  opponent_personal_delta: number | null;
  player_color: string | null;
  player_elo: number | null;
  moves_count: number;
  final_fen: string;
  moves_san: string | null;
  created_at: Date | string;
}

interface SummaryRow extends RowDataPacket {
  total_cnt: number;
  win_cnt: number;
  loss_cnt: number;
  draw_cnt: number;
  human_cnt: number;
  ai_cnt: number;
  replay_cnt: number;
}

export async function GET(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();

    // Strictly account-gated: require a valid signed-in user session cookie
    const userSession = await getSessionFromCookies(pool, "user");
    if (!userSession?.playerId) {
      return NextResponse.json(
        { ok: false, authRequired: true, error: "Sign in to access My Games." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const viewerId = userSession.playerId;
    const [acctRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, is_registered FROM players WHERE id = ? LIMIT 1",
      [viewerId]
    );
    if (acctRows.length === 0 || Number(acctRows[0].is_registered ?? 0) !== 1) {
      return NextResponse.json(
        { ok: false, authRequired: true, error: "Sign in with a registered account to access My Games." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const params = req.nextUrl.searchParams;
    const limitRaw = Number(params.get("limit") || 25);
    const offsetRaw = Number(params.get("offset") || 0);
    const limit = Math.max(1, Math.min(50, Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 25));
    const offset = Math.max(0, Number.isFinite(offsetRaw) ? Math.floor(offsetRaw) : 0);

    const filter = params.get("filter") || "all";
    const mode = params.get("mode") || "all";

    // 1. Career summary normalized to viewer perspective (covers both player_id and opponent_id rows)
    const [summaryRows] = await pool.query<SummaryRow[]>(
      `SELECT
         COUNT(*) AS total_cnt,
         SUM(CASE
           WHEN (player_id = ? AND outcome = 'win') OR (opponent_id = ? AND player_id <> ? AND outcome = 'loss')
           THEN 1 ELSE 0 END) AS win_cnt,
         SUM(CASE
           WHEN (player_id = ? AND outcome = 'loss') OR (opponent_id = ? AND player_id <> ? AND outcome = 'win')
           THEN 1 ELSE 0 END) AS loss_cnt,
         SUM(CASE WHEN outcome = 'draw' THEN 1 ELSE 0 END) AS draw_cnt,
         SUM(CASE WHEN is_ai = 0 THEN 1 ELSE 0 END) AS human_cnt,
         SUM(CASE WHEN is_ai = 1 THEN 1 ELSE 0 END) AS ai_cnt,
         SUM(CASE WHEN moves_san IS NOT NULL AND moves_san <> '' THEN 1 ELSE 0 END) AS replay_cnt
       FROM matches
       WHERE player_id = ? OR opponent_id = ?`,
      [viewerId, viewerId, viewerId, viewerId, viewerId, viewerId, viewerId, viewerId]
    );

    const sRow = summaryRows[0];
    const summary: HistorySummary = {
      total: Number(sRow?.total_cnt ?? 0),
      wins: Number(sRow?.win_cnt ?? 0),
      losses: Number(sRow?.loss_cnt ?? 0),
      draws: Number(sRow?.draw_cnt ?? 0),
      humanGames: Number(sRow?.human_cnt ?? 0),
      aiGames: Number(sRow?.ai_cnt ?? 0),
      replayableGames: Number(sRow?.replay_cnt ?? 0),
    };

    // 2. Build filtered paginated query (fetch limit + 1 to detect hasMore accurately)
    const whereParts: string[] = ["(player_id = ? OR opponent_id = ?)"];
    const queryArgs: Array<string | number> = [viewerId, viewerId];

    if (mode === "human") {
      whereParts.push("is_ai = 0");
    } else if (mode === "ai") {
      whereParts.push("is_ai = 1");
    }

    if (filter === "win") {
      whereParts.push(
        "((player_id = ? AND outcome = 'win') OR (opponent_id = ? AND player_id <> ? AND outcome = 'loss'))"
      );
      queryArgs.push(viewerId, viewerId, viewerId);
    } else if (filter === "loss") {
      whereParts.push(
        "((player_id = ? AND outcome = 'loss') OR (opponent_id = ? AND player_id <> ? AND outcome = 'win'))"
      );
      queryArgs.push(viewerId, viewerId, viewerId);
    } else if (filter === "draw") {
      whereParts.push("outcome = 'draw'");
    }

    queryArgs.push(limit + 1, offset);

    const [rows] = await pool.query<MatchHistoryRow[]>(
      `SELECT id, room_id, player_id, player_name, player_zilla_id, opponent_id, opponent_name,
              opponent_zilla_id, opponent_elo, is_ai, match_mode, time_control, outcome, reason,
              personal_delta, opponent_personal_delta, player_color, player_elo, moves_count,
              final_fen, moves_san, created_at
       FROM matches
       WHERE ${whereParts.join(" AND ")}
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
      queryArgs
    );

    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;

    const matches: HistoryMatchItem[] = sliced.map((r) => {
      const isPrimary = String(r.player_id) === viewerId;
      const storedOutcome: MatchOutcome =
        r.outcome === "win" || r.outcome === "loss" || r.outcome === "draw"
          ? r.outcome
          : "draw";

      const viewerOutcome: MatchOutcome = isPrimary
        ? storedOutcome
        : storedOutcome === "win"
          ? "loss"
          : storedOutcome === "loss"
            ? "win"
            : "draw";

      const primaryColor: "w" | "b" =
        r.player_color === "w" || r.player_color === "b" ? r.player_color : "w";
      const viewerColor: "w" | "b" = isPrimary
        ? primaryColor
        : primaryColor === "w"
          ? "b"
          : "w";

      const movesSan =
        typeof r.moves_san === "string" && r.moves_san.trim().length > 0
          ? r.moves_san.trim().split(/\s+/).filter(Boolean)
          : [];

      const createdIso =
        r.created_at instanceof Date
          ? r.created_at.toISOString()
          : new Date(r.created_at).toISOString();

      const rawMode = String(r.match_mode || "");
      const isAI = Number(r.is_ai) === 1;
      const matchMode: "ai" | "queue" | "friend" = isAI
        ? "ai"
        : rawMode === "friend"
          ? "friend"
          : rawMode === "queue"
            ? "queue"
            : "queue";

      return {
        id: Number(r.id),
        roomId: r.room_id ? String(r.room_id) : null,
        createdAt: createdIso,
        timeControl: normalizeTimeControl(r.time_control),
        matchMode,
        isAI: Number(r.is_ai) === 1,
        outcome: viewerOutcome,
        reason: String(r.reason || "Finished"),
        playerColor: viewerColor,
        playerName: isPrimary ? String(r.player_name) : String(r.opponent_name),
        playerZillaId: isPrimary ? String(r.player_zilla_id) : String(r.opponent_zilla_id),
        playerElo: isPrimary
          ? r.player_elo !== null && r.player_elo !== undefined
            ? Number(r.player_elo)
            : null
          : Number(r.opponent_elo),
        personalDelta: isPrimary
          ? Number(r.personal_delta)
          : r.opponent_personal_delta !== null && r.opponent_personal_delta !== undefined
            ? Number(r.opponent_personal_delta)
            : null,
        opponentName: isPrimary ? String(r.opponent_name) : String(r.player_name),
        opponentZillaId: isPrimary ? String(r.opponent_zilla_id) : String(r.player_zilla_id),
        opponentElo: isPrimary
          ? Number(r.opponent_elo)
          : r.player_elo !== null && r.player_elo !== undefined
            ? Number(r.player_elo)
            : 1200,
        movesCount: Number(r.moves_count ?? movesSan.length),
        finalFen: String(r.final_fen || ""),
        movesSan,
        hasReplay: movesSan.length > 0,
      };
    });

    return NextResponse.json(
      { ok: true, summary, matches, hasMore },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[/api/matches/history GET] DB error:", err);
    return NextResponse.json(
      { ok: false, error: "Could not load match history." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
