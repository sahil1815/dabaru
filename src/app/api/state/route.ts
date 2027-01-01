import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICTS, DISTRICT_MAP } from "@/data/districts";
import {
  mapPlayerRowToProfile,
  resolveAuthenticatedPlayer,
  setGuestSessionCookie,
  VALID_GUEST_ID_RE,
} from "@/lib/auth";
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
  getTotalMatches,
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
  playingByTc: Record<TimeControlId, number>;
  waitingRooms: Array<{ tc: TimeControlId | "any"; zillaId: string; hostId: string }>;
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
    const queryZillaRaw = req.nextUrl.searchParams.get("zillaId")?.trim().slice(0, 64) || "";
    const today = getDhakaDateString();

    let shared = globalThis.__dabaruSharedStateCache;
    if (
      !shared ||
      !Array.isArray(shared.waitingRooms) ||
      !shared.playingByTc ||
      Date.now() - shared.ts >= SHARED_CACHE_TTL_MS
    ) {
      const [districtRows] = await pool.query<DbDistrictRow[]>(
        "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts"
      );

      const [sessionRows] = await pool.query<RowDataPacket[]>(
        `SELECT zilla_id, activity, is_ai, time_control
         FROM active_sessions
         WHERE last_seen >= (NOW() - INTERVAL 90 SECOND)`
      );

      const activeByZilla: Record<string, number> = {};
      const aiPlayingByTc = Object.fromEntries(
        TIME_CONTROL_IDS.map((tc) => [tc, 0])
      ) as Record<TimeControlId, number>;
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

      const totalMatches = await getTotalMatches(pool);

      const [tickerRows] = await pool.query<DbTickerRow[]>(
        "SELECT id, text, type, created_at FROM ticker_events ORDER BY id DESC LIMIT 18"
      );

      const playingByTc = Object.fromEntries(
        TIME_CONTROL_IDS.map((tc) => [tc, 0])
      ) as Record<TimeControlId, number>;

      const [playingRows] = await pool.query<RowDataPacket[]>(
        `SELECT time_control, COUNT(*) AS playing_cnt
         FROM live_rooms
         WHERE status = 'playing'
           AND updated_at >= (NOW() - INTERVAL 15 MINUTE)
         GROUP BY time_control`
      );
      for (const r of playingRows) {
        const tc = normalizeTimeControl(r.time_control);
        playingByTc[tc] += Number(r.playing_cnt ?? 0);
      }
      for (const tc of TIME_CONTROL_IDS) {
        playingByTc[tc] += aiPlayingByTc[tc] ?? 0;
      }

      const [waitingRoomRows] = await pool.query<RowDataPacket[]>(
        `SELECT time_control, host_zilla_id, host_id
         FROM live_rooms
         WHERE status = 'waiting'
           AND mode = 'queue'
           AND updated_at >= (NOW() - INTERVAL ? SECOND)`,
        [QUEUE_WINDOW_MAX_SEC]
      );
      const waitingRooms = waitingRoomRows.map((r) => ({
        tc: r.time_control === "any" ? ("any" as const) : normalizeTimeControl(r.time_control),
        zillaId: String(r.host_zilla_id || ""),
        hostId: String(r.host_id || ""),
      }));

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
        playingByTc,
        waitingRooms,
      };
      globalThis.__dabaruSharedStateCache = shared;
    }

    const { standings, ticker, onlineCount, totalMatches, playingByTc, waitingRooms } = shared;

    // Prefer authenticated user session cookie, then verified guest cookie, then legacy localStorage guest ID
    const auth = await resolveAuthenticatedPlayer(pool);
    let effectivePlayerId: string | null = null;
    let profile = null;
    let upgradeGuestCookieId: string | null = null;

    if (auth.isAuthenticatedUser && auth.playerId) {
      const [pRows] = await pool.query<DbPlayerRow[]>(
        `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak,
                best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
                is_banned, ban_reason, banned_at
         FROM players WHERE id = ? LIMIT 1`,
        [auth.playerId]
      );
      if (pRows.length > 0) {
        const p = pRows[0];
        effectivePlayerId = String(p.id);
        const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
        profile = mapPlayerRowToProfile(p, today, validZilla);
      }
    } else if (auth.hasVerifiedGuestCookie && auth.playerId) {
      const [pRows] = await pool.query<DbPlayerRow[]>(
        `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak,
                best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
                is_banned, ban_reason, banned_at
         FROM players WHERE id = ? LIMIT 1`,
        [auth.playerId]
      );
      // Only return unauthenticated profile if it is a guest (never leak registered profile via guest cookie)
      if (pRows.length > 0 && Number(pRows[0].is_registered ?? 0) === 0) {
        const p = pRows[0];
        effectivePlayerId = String(p.id);
        upgradeGuestCookieId = effectivePlayerId;
        const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
        profile = mapPlayerRowToProfile(p, today, validZilla);
      }
    } else if (queryPlayerId && VALID_GUEST_ID_RE.test(queryPlayerId)) {
      const [pRows] = await pool.query<DbPlayerRow[]>(
        `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak,
                best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
                is_banned, ban_reason, banned_at
         FROM players WHERE id = ? LIMIT 1`,
        [queryPlayerId]
      );
      // Only return unauthenticated profile if it is a guest and transparently issue a signed guest cookie
      if (pRows.length > 0 && Number(pRows[0].is_registered ?? 0) === 0) {
        const p = pRows[0];
        effectivePlayerId = String(p.id);
        upgradeGuestCookieId = effectivePlayerId;
        const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
        profile = mapPlayerRowToProfile(p, today, validZilla);
      }
    }

    // Build rival-only waiting counts per viewer (exclude own room and same-Zilla rooms)
    const viewerZillaId = profile?.zillaId || (DISTRICT_MAP[queryZillaRaw] ? queryZillaRaw : null);
    const viewerPlayerId = effectivePlayerId || auth.playerId || queryPlayerId;
    const queueActivity = Object.fromEntries(
      TIME_CONTROL_IDS.map((tc) => [tc, { waiting: 0, playing: playingByTc[tc] ?? 0 }])
    ) as Record<TimeControlId, { waiting: number; playing: number }>;
    let anyWaitingCount = 0;
    let totalWaitingRivals = 0;
    for (const r of waitingRooms) {
      if (viewerPlayerId && r.hostId === viewerPlayerId) continue;
      if (viewerZillaId && r.zillaId === viewerZillaId) continue;
      totalWaitingRivals += 1;
      if (r.tc === "any") {
        anyWaitingCount += 1;
      } else {
        queueActivity[r.tc].waiting += 1;
      }
    }

    // Friend request badge, online friends count, and direct live friend invite (registered accounts only)
    let pendingFriendRequests = 0;
    let onlineFriendsCount = 0;
    let incomingFriendChallenge: {
      roomId: string;
      hostName: string;
      hostZillaId: string;
      hostElo: number;
      timeControl: TimeControlId;
    } | null = null;

    if (auth.isAuthenticatedUser && effectivePlayerId) {
      try {
        const [reqRows] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt
           FROM friendships f
           INNER JOIN players p ON p.id = f.requester_id
           WHERE f.addressee_id = ? AND f.status = 'pending' AND COALESCE(p.is_banned, 0) = 0`,
          [effectivePlayerId]
        );
        pendingFriendRequests = Number(reqRows[0]?.cnt ?? 0);

        const [onRows] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(DISTINCT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END) AS cnt
           FROM friendships f
           INNER JOIN active_sessions s
             ON s.player_id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
             AND s.last_seen >= (NOW() - INTERVAL 90 SECOND)
           WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)`,
          [effectivePlayerId, effectivePlayerId, effectivePlayerId, effectivePlayerId]
        );
        onlineFriendsCount = Number(onRows[0]?.cnt ?? 0);

        const [invRows] = await pool.query<RowDataPacket[]>(
          `SELECT room_id, host_name, host_zilla_id, host_elo, time_control
           FROM live_rooms
           WHERE target_player_id = ?
             AND status = 'waiting'
             AND mode = 'friend'
             AND updated_at >= (NOW() - INTERVAL 3 MINUTE)
           ORDER BY created_at DESC
           LIMIT 1`,
          [effectivePlayerId]
        );
        if (invRows.length > 0) {
          const inv = invRows[0];
          incomingFriendChallenge = {
            roomId: String(inv.room_id),
            hostName: String(inv.host_name || "Friend"),
            hostZillaId: DISTRICT_MAP[inv.host_zilla_id] ? String(inv.host_zilla_id) : "dhaka",
            hostElo: Number(inv.host_elo ?? 1200),
            timeControl: normalizeTimeControl(inv.time_control),
          };
        }
      } catch {
        // Non-fatal: keep /api/state healthy even if social tables are still bootstrapping
      }
    }

    const res = NextResponse.json(
      {
        dbConnected: true,
        dbConfigured: true,
        buildId,
        standings,
        ticker,
        onlineCount,
        totalMatches,
        queueActivity,
        anyWaitingCount,
        totalWaitingRivals,
        pendingFriendRequests,
        onlineFriendsCount,
        incomingFriendChallenge,
        playerId: effectivePlayerId,
        profile,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    if (upgradeGuestCookieId) {
      setGuestSessionCookie(res, upgradeGuestCookieId);
    }
    return res;
  } catch (err) {
    console.error("[/api/state] DB error:", err);
    return NextResponse.json(
      { dbConnected: false, dbConfigured: true, buildId, error: "Query failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
