import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICTS, DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies, mapPlayerRowToProfile } from "@/lib/auth";
import { getServerBuildId } from "@/lib/buildId";
import { QUEUE_WINDOW_MAX_SEC } from "@/lib/elo";
import {
  TIME_CONTROL_IDS,
  normalizeTimeControl,
  type TimeControlId,
} from "@/lib/timeControls";
import {
  ensureSchema,
  getDhakaDateString,
  getPool,
  isDbConfigured,
  type DbDistrictRow,
  type DbPlayerRow,
  type DbTickerRow,
} from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SharedStateSnapshot {
  ts: number;
  standings: Record<
    string,
    {
      id: string;
      elo: number;
      wins: number;
      losses: number;
      draws: number;
      prevRank: number;
      activePlayers: number;
    }
  >;
  ticker: Array<{
    id: string;
    text: string;
    type: "overtake" | "streak" | "upset" | "match" | "milestone";
    timestamp: number;
  }>;
  onlineCount: number;
  totalMatches: number;
  queueActivity: Record<TimeControlId, { waiting: number; playing: number }>;
}

const SHARED_CACHE_TTL_MS = 5_000;

declare global {
  // eslint-disable-next-line no-var
  var __dabaruSharedStateCache: SharedStateSnapshot | undefined;
}

export async function GET(req: NextRequest) {
  const buildId = getServerBuildId();

  if (!isDbConfigured()) {
    return NextResponse.json(
      { dbConnected: false, dbConfigured: false, buildId },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const queryPlayerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || null;
    const today = getDhakaDateString();

    let shared = globalThis.__dabaruSharedStateCache;
    if (!shared || Date.now() - shared.ts >= SHARED_CACHE_TTL_MS) {
      const [districtRows] = await pool.query<DbDistrictRow[]>(
        "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts"
      );

      const [sessionRows] = await pool.query<RowDataPacket[]>(
        `SELECT zilla_id, activity, is_ai, time_control
         FROM active_sessions
         WHERE last_seen >= (NOW() - INTERVAL 90 SECOND)`
      );

      const activeByZilla: Record<string, number> = {};
      const aiPlayingByTc: Record<TimeControlId, number> = {
        "1+0": 0,
        "3+0": 0,
        "5+0": 0,
        "10+0": 0,
      };
      let totalOnline = 0;
      for (const r of sessionRows) {
        const zillaId = String(r.zilla_id);
        activeByZilla[zillaId] = (activeByZilla[zillaId] ?? 0) + 1;
        totalOnline += 1;
        if (
          String(r.activity || "") === "playing" &&
          Number(r.is_ai ?? 0) === 1 &&
          typeof r.time_control === "string" &&
          r.time_control
        ) {
          const tc = normalizeTimeControl(r.time_control);
          aiPlayingByTc[tc] = (aiPlayingByTc[tc] ?? 0) + 1;
        }
      }

      const [matchCountRows] = await pool.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM matches"
      );
      const totalMatches = Number(matchCountRows[0]?.cnt ?? 0);

      const [tickerRows] = await pool.query<DbTickerRow[]>(
        "SELECT id, text, type, created_at FROM ticker_events ORDER BY id DESC LIMIT 18"
      );

      const queueActivity = Object.fromEntries(
        TIME_CONTROL_IDS.map((tc) => [tc, { waiting: 0, playing: 0 }])
      ) as Record<TimeControlId, { waiting: number; playing: number }>;

      const [queueRows] = await pool.query<RowDataPacket[]>(
        `SELECT time_control,
                SUM(CASE WHEN status = 'waiting' AND mode = 'queue' AND updated_at >= (NOW() - INTERVAL ? SECOND) THEN 1 ELSE 0 END) AS waiting_cnt,
                SUM(CASE WHEN status = 'playing' AND updated_at >= (NOW() - INTERVAL 15 MINUTE) THEN 1 ELSE 0 END) AS playing_cnt
         FROM live_rooms
         WHERE status IN ('waiting', 'playing')
         GROUP BY time_control`,
        [QUEUE_WINDOW_MAX_SEC]
      );
      for (const r of queueRows) {
        const tc = normalizeTimeControl(r.time_control);
        queueActivity[tc].waiting += Number(r.waiting_cnt ?? 0);
        queueActivity[tc].playing += Number(r.playing_cnt ?? 0);
      }
      for (const tc of TIME_CONTROL_IDS) {
        queueActivity[tc].playing += aiPlayingByTc[tc] ?? 0;
      }

      const ticker = tickerRows.map((t) => ({
        id: `db-${t.id}`,
        text: t.text,
        type: t.type as "overtake" | "streak" | "upset" | "match" | "milestone",
        timestamp: new Date(t.created_at).getTime(),
      }));

      const districtById = new Map(districtRows.map((r) => [r.id, r]));
      const standings: SharedStateSnapshot["standings"] = {};

      for (const d of DISTRICTS) {
        const row = districtById.get(d.id);
        standings[d.id] = {
          id: d.id,
          elo: row ? Number(row.elo) : 1200,
          wins: row ? Number(row.wins) : 0,
          losses: row ? Number(row.losses) : 0,
          draws: row ? Number(row.draws) : 0,
          prevRank: row ? Number(row.prev_rank) : 32,
          activePlayers: activeByZilla[d.id] ?? 0,
        };
      }

      shared = {
        ts: Date.now(),
        standings,
        ticker,
        onlineCount: Math.max(1, totalOnline),
        totalMatches,
        queueActivity,
      };
      globalThis.__dabaruSharedStateCache = shared;
    }

    const { standings, ticker, onlineCount, totalMatches, queueActivity } = shared;

    // Prefer authenticated user session cookie over guest localStorage playerId
    const userSession = await getSessionFromCookies(pool, "user");
    let effectivePlayerId: string | null = null;
    let profile = null;

    if (userSession?.playerId) {
      const [pRows] = await pool.query<DbPlayerRow[]>(
        `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak,
                best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen
         FROM players WHERE id = ? LIMIT 1`,
        [userSession.playerId]
      );
      if (pRows.length > 0) {
        const p = pRows[0];
        effectivePlayerId = String(p.id);
        const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
        profile = mapPlayerRowToProfile(p, today, validZilla);
      }
    }

    if (!profile && queryPlayerId) {
      const [pRows] = await pool.query<DbPlayerRow[]>(
        `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak,
                best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen
         FROM players WHERE id = ? LIMIT 1`,
        [queryPlayerId]
      );
      // Only return unauthenticated profile if it is a guest (never leak registered profile without session cookie)
      if (pRows.length > 0 && Number(pRows[0].is_registered ?? 0) === 0) {
        const p = pRows[0];
        effectivePlayerId = String(p.id);
        const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
        profile = mapPlayerRowToProfile(p, today, validZilla);
      }
    }

    return NextResponse.json(
      {
        dbConnected: true,
        dbConfigured: true,
        buildId,
        standings,
        ticker,
        onlineCount,
        totalMatches,
        queueActivity,
        playerId: effectivePlayerId,
        profile,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[/api/state] DB error:", err);
    return NextResponse.json(
      { dbConnected: false, dbConfigured: true, buildId, error: "Query failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
