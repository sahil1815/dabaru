import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function resolveZillaName(zillaId: unknown): string | null {
  if (typeof zillaId !== "string" || !zillaId.trim()) return null;
  try {
    return getDistrictById(zillaId.trim().toLowerCase()).name;
  } catch {
    return null;
  }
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

    const { searchParams } = new URL(req.url);
    const rawOrigin = (searchParams.get("origin") || "all").toLowerCase();
    const origin =
      rawOrigin === "ingame" || rawOrigin === "imported" ? rawOrigin : "all";
    const rawSource = (searchParams.get("source") || "all").toLowerCase();
    const validSources = new Set([
      "all",
      "post_game",
      "history",
      "chesscom",
      "chesscom_all",
      "pgn_paste",
      "other_pgn",
      "sample",
    ]);
    const source = validSources.has(rawSource) ? rawSource : "all";
    const rawPage = Number(searchParams.get("page") || 1);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const todayBst = getDhakaDateString();

    // 1. Summary & Breakdown on analysis_events
    const [summaryRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_with_sample,
         SUM(CASE WHEN source <> 'sample' THEN 1 ELSE 0 END) AS real_total,
         SUM(CASE WHEN source <> 'sample' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS real_today,
         SUM(CASE WHEN source <> 'sample' AND created_at >= (NOW() - INTERVAL 24 HOUR) THEN 1 ELSE 0 END) AS real_24h,
         SUM(CASE WHEN source <> 'sample' AND created_at >= (NOW() - INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS real_7d,
         COUNT(DISTINCT CASE WHEN source <> 'sample' THEN visitor_id END) AS unique_all,
         COUNT(DISTINCT CASE WHEN source <> 'sample' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN visitor_id END) AS unique_today,
         COUNT(DISTINCT CASE WHEN source <> 'sample' AND created_at >= (NOW() - INTERVAL 7 DAY) THEN visitor_id END) AS unique_7d,
         COUNT(DISTINCT CASE WHEN source <> 'sample' AND is_registered = 1 THEN visitor_id END) AS unique_registered,
         COUNT(DISTINCT CASE WHEN source <> 'sample' AND is_registered = 0 THEN visitor_id END) AS unique_guest,
         SUM(CASE WHEN origin = 'ingame' THEN 1 ELSE 0 END) AS ingame_total,
         SUM(CASE WHEN origin = 'ingame' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS ingame_today,
         SUM(CASE WHEN source = 'post_game' THEN 1 ELSE 0 END) AS post_game_total,
         SUM(CASE WHEN source = 'history' THEN 1 ELSE 0 END) AS history_total,
         COUNT(DISTINCT CASE WHEN origin = 'ingame' AND match_id IS NOT NULL THEN match_id END) AS unique_matches_reviewed,
         SUM(CASE WHEN origin = 'imported' AND source <> 'sample' THEN 1 ELSE 0 END) AS imported_total,
         SUM(CASE WHEN origin = 'imported' AND source <> 'sample' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS imported_today,
         SUM(CASE WHEN source = 'chesscom' THEN 1 ELSE 0 END) AS chesscom_direct,
         SUM(CASE WHEN source = 'pgn_paste' AND external_platform = 'chess.com' THEN 1 ELSE 0 END) AS chesscom_pgn,
         SUM(CASE WHEN source = 'pgn_paste' AND external_platform = 'lichess' THEN 1 ELSE 0 END) AS lichess_pgn,
         SUM(CASE WHEN source = 'pgn_paste' AND COALESCE(external_platform, 'other') NOT IN ('chess.com','lichess') THEN 1 ELSE 0 END) AS other_pgn,
         SUM(CASE WHEN source = 'sample' THEN 1 ELSE 0 END) AS sample_total
       FROM analysis_events`,
      [todayBst, todayBst, todayBst, todayBst]
    );
    const s = summaryRows[0] ?? {};
    const totalWithSample = Number(s.total_with_sample ?? 0);
    const realTotal = Number(s.real_total ?? 0);
    const ingameTotal = Number(s.ingame_total ?? 0);
    const importedTotal = Number(s.imported_total ?? 0);
    const importedToday = Number(s.imported_today ?? 0);
    const chesscomDirect = Number(s.chesscom_direct ?? 0);
    const chesscomPgn = Number(s.chesscom_pgn ?? 0);
    const chesscomTotal = chesscomDirect + chesscomPgn;
    const lichessPgn = Number(s.lichess_pgn ?? 0);
    const otherPgn = Number(s.other_pgn ?? 0);
    const sampleTotal = Number(s.sample_total ?? 0);

    // 2. Platform Match Totals
    const [matchRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_matches,
         SUM(CASE WHEN DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS matches_today
       FROM matches`,
      [todayBst]
    );
    const dabaruMatchesTotal = Number(matchRows[0]?.total_matches ?? 0);
    const dabaruMatchesToday = Number(matchRows[0]?.matches_today ?? 0);

    // 3. 7-Day Daily Trend (BST)
    const last7Dates: string[] = [];
    const nowBstMs = Date.now() + 6 * 3600 * 1000;
    for (let i = 6; i >= 0; i--) {
      last7Dates.push(new Date(nowBstMs - i * 86400 * 1000).toISOString().slice(0, 10));
    }
    const trendMap = new Map(
      last7Dates.map((date) => [
        date,
        {
          date,
          label: date.slice(5),
          total: 0,
          ingame: 0,
          chesscom: 0,
          otherImported: 0,
          sample: 0,
          uniqueUsers: 0,
        },
      ])
    );

    const [dailyRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) AS bst_date,
         SUM(CASE WHEN source <> 'sample' THEN 1 ELSE 0 END) AS total,
         SUM(CASE WHEN origin = 'ingame' THEN 1 ELSE 0 END) AS ingame,
         SUM(CASE WHEN origin = 'imported' AND (source = 'chesscom' OR (source = 'pgn_paste' AND external_platform = 'chess.com')) THEN 1 ELSE 0 END) AS chesscom,
         SUM(CASE WHEN origin = 'imported' AND source = 'pgn_paste' AND COALESCE(external_platform, '') <> 'chess.com' THEN 1 ELSE 0 END) AS other_imported,
         SUM(CASE WHEN source = 'sample' THEN 1 ELSE 0 END) AS sample,
         COUNT(DISTINCT CASE WHEN source <> 'sample' THEN visitor_id END) AS unique_users
       FROM analysis_events
       WHERE created_at >= (NOW() - INTERVAL 8 DAY)
       GROUP BY bst_date`
    );
    for (const r of dailyRows) {
      const ds =
        r.bst_date instanceof Date
          ? r.bst_date.toISOString().slice(0, 10)
          : String(r.bst_date).slice(0, 10);
      const bucket = trendMap.get(ds);
      if (!bucket) continue;
      bucket.total = Number(r.total ?? 0);
      bucket.ingame = Number(r.ingame ?? 0);
      bucket.chesscom = Number(r.chesscom ?? 0);
      bucket.otherImported = Number(r.other_imported ?? 0);
      bucket.sample = Number(r.sample ?? 0);
      bucket.uniqueUsers = Number(r.unique_users ?? 0);
    }

    // 4. Top 10 Analysts (excluding sample demo runs)
    const [topRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         visitor_id,
         SUBSTRING_INDEX(GROUP_CONCAT(NULLIF(player_name, '') ORDER BY id DESC SEPARATOR '||'), '||', 1) AS latest_name,
         SUBSTRING_INDEX(GROUP_CONCAT(NULLIF(zilla_id, '') ORDER BY id DESC SEPARATOR '||'), '||', 1) AS latest_zilla,
         MAX(is_registered) AS is_registered,
         COUNT(*) AS total_analyses,
         SUM(CASE WHEN origin = 'ingame' THEN 1 ELSE 0 END) AS ingame_count,
         SUM(CASE WHEN origin = 'imported' THEN 1 ELSE 0 END) AS imported_count,
         SUM(CASE WHEN origin = 'imported' AND (source = 'chesscom' OR (source = 'pgn_paste' AND external_platform = 'chess.com')) THEN 1 ELSE 0 END) AS chesscom_count,
         MAX(created_at) AS last_analyzed_at
       FROM analysis_events
       WHERE source <> 'sample'
       GROUP BY visitor_id
       ORDER BY total_analyses DESC, last_analyzed_at DESC
       LIMIT 10`
    );

    const topAnalysts = topRows.map((r) => {
      const zId = typeof r.latest_zilla === "string" && r.latest_zilla ? r.latest_zilla : null;
      return {
        visitorId: String(r.visitor_id),
        playerName: r.latest_name ? String(r.latest_name) : "Anonymous Visitor",
        zillaId: zId,
        zillaName: resolveZillaName(zId),
        isRegistered: Number(r.is_registered ?? 0) === 1,
        totalAnalyses: Number(r.total_analyses ?? 0),
        ingameCount: Number(r.ingame_count ?? 0),
        importedCount: Number(r.imported_count ?? 0),
        chesscomCount: Number(r.chesscom_count ?? 0),
        lastAnalyzedAt: new Date(r.last_analyzed_at).toISOString(),
      };
    });

    // 5. Filtered & Paginated Recent Events
    const whereClauses: string[] = [];
    const whereParams: Array<string | number> = [];

    if (origin !== "all") {
      whereClauses.push("origin = ?");
      whereParams.push(origin);
    }
    if (source === "post_game" || source === "history" || source === "chesscom" || source === "pgn_paste" || source === "sample") {
      whereClauses.push("source = ?");
      whereParams.push(source);
    } else if (source === "chesscom_all") {
      whereClauses.push(
        "origin = 'imported' AND (source = 'chesscom' OR (source = 'pgn_paste' AND external_platform = 'chess.com'))"
      );
    } else if (source === "other_pgn") {
      whereClauses.push(
        "origin = 'imported' AND source = 'pgn_paste' AND COALESCE(external_platform, '') <> 'chess.com'"
      );
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const [cntRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM analysis_events ${whereSql}`,
      whereParams
    );
    const totalFiltered = Number(cntRows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const safeOffset = (safePage - 1) * PAGE_SIZE;

    const [eventRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         id, origin, source, external_platform, visitor_id, player_id, player_name,
         zilla_id, is_registered, match_id, room_id, time_control, moves_count,
         white_accuracy, black_accuracy, white_game_rating, black_game_rating, created_at
       FROM analysis_events
       ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`,
      [...whereParams, PAGE_SIZE, safeOffset]
    );

    const events = eventRows.map((r) => {
      const zId = r.zilla_id ? String(r.zilla_id) : null;
      return {
        id: Number(r.id),
        origin: String(r.origin) as "ingame" | "imported",
        source: String(r.source) as "post_game" | "history" | "chesscom" | "pgn_paste" | "sample",
        externalPlatform: r.external_platform ? String(r.external_platform) : "other",
        visitorId: String(r.visitor_id),
        playerId: r.player_id ? String(r.player_id) : null,
        playerName: r.player_name ? String(r.player_name) : "Anonymous Visitor",
        zillaId: zId,
        zillaName: resolveZillaName(zId),
        isRegistered: Number(r.is_registered ?? 0) === 1,
        matchId: r.match_id !== null && r.match_id !== undefined ? Number(r.match_id) : null,
        roomId: r.room_id ? String(r.room_id) : null,
        timeControl: r.time_control ? String(r.time_control) : null,
        movesCount: Number(r.moves_count ?? 0),
        whiteAccuracy:
          r.white_accuracy !== null && r.white_accuracy !== undefined
            ? Number(r.white_accuracy)
            : null,
        blackAccuracy:
          r.black_accuracy !== null && r.black_accuracy !== undefined
            ? Number(r.black_accuracy)
            : null,
        whiteGameRating:
          r.white_game_rating !== null && r.white_game_rating !== undefined
            ? Number(r.white_game_rating)
            : null,
        blackGameRating:
          r.black_game_rating !== null && r.black_game_rating !== undefined
            ? Number(r.black_game_rating)
            : null,
        createdAt: new Date(r.created_at).toISOString(),
      };
    });

    const combinedTotal = dabaruMatchesTotal + importedTotal;
    const combinedToday = dabaruMatchesToday + importedToday;

    const res = NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Dhaka (BST, UTC+6)",
      summary: {
        totalWithSample,
        totalRealAnalyses: realTotal,
        todayRealAnalyses: Number(s.real_today ?? 0),
        last24hRealAnalyses: Number(s.real_24h ?? 0),
        last7dRealAnalyses: Number(s.real_7d ?? 0),
        uniquePlayers: Number(s.unique_all ?? 0),
        uniqueToday: Number(s.unique_today ?? 0),
        unique7d: Number(s.unique_7d ?? 0),
        uniqueRegistered: Number(s.unique_registered ?? 0),
        uniqueGuest: Number(s.unique_guest ?? 0),
        sampleTotal,
      },
      ingame: {
        total: ingameTotal,
        today: Number(s.ingame_today ?? 0),
        postGame: Number(s.post_game_total ?? 0),
        history: Number(s.history_total ?? 0),
        uniqueMatchesReviewed: Number(s.unique_matches_reviewed ?? 0),
        sharePct: pct(ingameTotal, realTotal),
        reviewRatePct: pct(ingameTotal, dabaruMatchesTotal),
      },
      imported: {
        total: importedTotal,
        today: importedToday,
        chesscomTotal,
        chesscomDirect,
        chesscomPgn,
        lichessPgn,
        otherPgn,
        sharePct: pct(importedTotal, realTotal),
        chesscomSharePct: pct(chesscomTotal, importedTotal),
        lichessSharePct: pct(lichessPgn, importedTotal),
        otherSharePct: pct(otherPgn, importedTotal),
      },
      combinedGames: {
        dabaruMatchesTotal,
        dabaruMatchesToday,
        importedGamesTotal: importedTotal,
        importedGamesToday: importedToday,
        combinedTotal,
        combinedToday,
        dabaruSharePct: pct(dabaruMatchesTotal, combinedTotal),
        importedSharePct: pct(importedTotal, combinedTotal),
      },
      dailyTrend: Array.from(trendMap.values()),
      topAnalysts,
      events,
      pagination: {
        page: safePage,
        pageSize: PAGE_SIZE,
        total: totalFiltered,
        totalPages,
      },
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err) {
    console.error("[/api/admin/analysis] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to load analyzer analytics" },
      { status: 500 }
    );
  }
}
