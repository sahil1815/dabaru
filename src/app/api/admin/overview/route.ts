import { NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured } from "@/lib/db";
import { normalizeTimeControl, TIME_CONTROLS, TIME_CONTROL_IDS, type TimeControlId } from "@/lib/timeControls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const MODE_SQL = `CASE
  WHEN is_ai = 1 THEN 'ai'
  WHEN match_mode IN ('friend','queue') THEN match_mode
  WHEN room_id LIKE 'FRIEND-%' OR CHAR_LENGTH(room_id) = 6 THEN 'friend'
  ELSE 'queue'
END`;

const TC_SQL = `CASE
  WHEN time_control IN ('1+0','2+1','3+0','3+2','5+0','10+0') THEN time_control
  ELSE '1+0'
END`;

const OUTCOME_KEY_SQL = `CASE
  WHEN outcome = 'draw' THEN 'draw'
  WHEN LOWER(reason) LIKE '%checkmate%' THEN 'checkmate'
  WHEN LOWER(reason) LIKE '%resign%' THEN 'resign'
  WHEN LOWER(reason) LIKE '%timeout%' OR LOWER(reason) LIKE '%flag%' THEN 'timeout'
  ELSE 'other'
END`;

const DURATION_SQL = `CASE
  WHEN LOWER(reason) LIKE '%timeout%' OR LOWER(reason) LIKE '%flag%' THEN
    CASE time_control
      WHEN '2+1' THEN ROUND(LEAST(240, GREATEST(126, GREATEST(0, moves_count) * 2.8)))
      WHEN '3+0' THEN ROUND(LEAST(360, GREATEST(189, GREATEST(0, moves_count) * 4.2)))
      WHEN '3+2' THEN ROUND(LEAST(360, GREATEST(189, GREATEST(0, moves_count) * 5.0)))
      WHEN '5+0' THEN ROUND(LEAST(600, GREATEST(315, GREATEST(0, moves_count) * 6.5)))
      WHEN '10+0' THEN ROUND(LEAST(1200, GREATEST(630, GREATEST(0, moves_count) * 10.5)))
      ELSE ROUND(LEAST(120, GREATEST(63, GREATEST(0, moves_count) * 1.8)))
    END
  ELSE
    CASE time_control
      WHEN '2+1' THEN ROUND(LEAST(228, GREATEST(16, GREATEST(0, moves_count) * 2.8)))
      WHEN '3+0' THEN ROUND(LEAST(342, GREATEST(18, GREATEST(0, moves_count) * 4.2)))
      WHEN '3+2' THEN ROUND(LEAST(342, GREATEST(20, GREATEST(0, moves_count) * 5.0)))
      WHEN '5+0' THEN ROUND(LEAST(570, GREATEST(22, GREATEST(0, moves_count) * 6.5)))
      WHEN '10+0' THEN ROUND(LEAST(1140, GREATEST(28, GREATEST(0, moves_count) * 10.5)))
      ELSE ROUND(LEAST(114, GREATEST(12, GREATEST(0, moves_count) * 1.8)))
    END
END`;

function formatHourLabel(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

function getTimeOfDayBucketIdx(hour: number): 0 | 1 | 2 | 3 {
  if (hour < 6) return 0; // Late Night 12a-6a
  if (hour < 12) return 1; // Morning 6a-12p
  if (hour < 18) return 2; // Afternoon 12p-6p
  return 3; // Evening 6p-12a
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

interface OutcomeCounters {
  checkmate: number;
  resign: number;
  timeout: number;
  draw: number;
  other: number;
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

    // 1. Live active sessions (90s window matches 40s heartbeat interval)
    const [activeRows] = await pool.query<RowDataPacket[]>(
      `SELECT session_id, zilla_id, player_id, activity, last_seen
       FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 90 SECOND)`
    );

    let playingNow = 0;
    let searchingNow = 0;
    let lobbyNow = 0;
    const onlineByZilla: Record<string, number> = {};
    const onlinePlayerMap = new Map<string, string>();
    for (const r of activeRows) {
      const act = String(r.activity || "lobby");
      if (act === "playing") playingNow += 1;
      else if (act === "searching") searchingNow += 1;
      else lobbyNow += 1;
      const zid = String(r.zilla_id || "dhaka");
      onlineByZilla[zid] = (onlineByZilla[zid] ?? 0) + 1;
      if (r.player_id) onlinePlayerMap.set(String(r.player_id), act);
    }

    // 2. Live rooms
    const [roomRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN status = 'playing' THEN 1 ELSE 0 END) AS playing_rooms,
         SUM(CASE WHEN status = 'playing' AND mode = 'queue' THEN 1 ELSE 0 END) AS playing_queue_rooms,
         SUM(CASE WHEN status = 'playing' AND mode = 'friend' THEN 1 ELSE 0 END) AS playing_friend_rooms,
         SUM(CASE WHEN status = 'waiting' AND mode = 'friend' AND updated_at >= (NOW() - INTERVAL 30 MINUTE) THEN 1 ELSE 0 END) AS waiting_friend
       FROM live_rooms`
    );

    // 2b. Persistent friend room link funnel
    const [frlRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS rooms_created,
         SUM(CASE WHEN DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS rooms_created_today,
         SUM(CASE WHEN status IN ('joined','completed') THEN 1 ELSE 0 END) AS rooms_joined,
         SUM(CASE WHEN status IN ('joined','completed') AND DATE(DATE_ADD(COALESCE(joined_at, created_at), INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS rooms_joined_today,
         SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS rooms_completed,
         SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS rooms_cancelled
       FROM friend_room_logs`,
      [todayBst, todayBst]
    );
    const frl = frlRows[0] ?? {};
    const friendRoomsCreated = Number(frl.rooms_created ?? 0);
    const friendRoomsCreatedToday = Number(frl.rooms_created_today ?? 0);
    const friendRoomsJoined = Number(frl.rooms_joined ?? 0);
    const friendRoomsJoinedToday = Number(frl.rooms_joined_today ?? 0);
    const friendRoomsCompleted = Number(frl.rooms_completed ?? 0);
    const friendRoomsCancelled = Number(frl.rooms_cancelled ?? 0);

    // 3. Full players table stats (no LIMIT 200 bias!)
    const [pStatsRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN is_registered = 1 THEN 1 ELSE 0 END) AS registered_users,
         SUM(CASE WHEN is_registered = 0 THEN 1 ELSE 0 END) AS guest_users,
         SUM(CASE WHEN (wins + losses + draws) > 0 THEN 1 ELSE 0 END) AS played_at_least_one,
         SUM(CASE WHEN (wins + losses + draws) >= 3 THEN 1 ELSE 0 END) AS played_3_plus,
         SUM(CASE WHEN (wins + losses + draws) >= 10 THEN 1 ELSE 0 END) AS played_10_plus,
         SUM(CASE WHEN COALESCE(last_seen, created_at) >= (NOW() - INTERVAL 1 HOUR) THEN 1 ELSE 0 END) AS active_last_1h,
         SUM(CASE WHEN COALESCE(last_seen, created_at) >= (NOW() - INTERVAL 24 HOUR) THEN 1 ELSE 0 END) AS active_last_24h,
         SUM(CASE WHEN COALESCE(last_seen, created_at) >= (NOW() - INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS active_last_7d,
         AVG(ai_rating) AS avg_ai_rating,
         AVG(personal_elo) AS avg_elo
       FROM players`
    );

    const [playersByZillaRows] = await pool.query<RowDataPacket[]>(
      "SELECT zilla_id, COUNT(*) AS cnt FROM players GROUP BY zilla_id"
    );
    const playersByZilla = new Map<string, number>();
    for (const r of playersByZillaRows) {
      playersByZilla.set(String(r.zilla_id), Number(r.cnt ?? 0));
    }

    const [dailyNewUsersRows] = await pool.query<RowDataPacket[]>(
      `SELECT DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) AS bst_date, COUNT(*) AS cnt
       FROM players
       WHERE created_at >= (NOW() - INTERVAL 8 DAY)
       GROUP BY bst_date`
    );
    const newUsersByDate = new Map<string, number>();
    for (const r of dailyNewUsersRows) {
      const ds = r.bst_date instanceof Date ? r.bst_date.toISOString().slice(0, 10) : String(r.bst_date).slice(0, 10);
      newUsersByDate.set(ds, Number(r.cnt ?? 0));
    }

    const [topPlayerRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, nickname, is_registered, zilla_id, personal_elo, ai_rating,
              wins, losses, draws, win_streak, best_streak
       FROM players
       ORDER BY (wins + losses + draws) DESC, personal_elo DESC
       LIMIT 10`
    );

    const [playerRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, nickname, email, is_registered, zilla_id, personal_elo,
              wins, losses, draws, win_streak, best_streak, created_at, last_seen
       FROM players
       ORDER BY COALESCE(last_seen, created_at) DESC
       LIMIT 200`
    );

    // 4. SQL-aggregated matches for BST peak-time, playtime, time controls, match modes & outcomes
    // (No unbounded full-table row loads into JS RAM.)
    const hourly = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: formatHourLabel(hour),
      matches: 0,
      humanMatches: 0,
      queueMatches: 0,
      friendMatches: 0,
      aiMatches: 0,
      playSeconds: 0,
    }));

    const timeOfDay = [
      { key: "night", label: "Late Night", range: "12 AM – 6 AM", matches: 0, playSeconds: 0 },
      { key: "morning", label: "Morning", range: "6 AM – 12 PM", matches: 0, playSeconds: 0 },
      { key: "afternoon", label: "Afternoon", range: "12 PM – 6 PM", matches: 0, playSeconds: 0 },
      { key: "evening", label: "Evening", range: "6 PM – 12 AM", matches: 0, playSeconds: 0 },
    ];

    const weekday = Array.from({ length: 7 }, (_, idx) => ({
      dayIdx: idx,
      day: DAY_NAMES[idx],
      matches: 0,
      playSeconds: 0,
    }));

    // Build last 7 BST date buckets
    const last7Dates: string[] = [];
    const nowBstMs = Date.now() + 6 * 3600 * 1000;
    for (let i = 6; i >= 0; i--) {
      last7Dates.push(new Date(nowBstMs - i * 86400 * 1000).toISOString().slice(0, 10));
    }
    const dailyMap = new Map(
      last7Dates.map((date) => [
        date,
        {
          date,
          label: date.slice(5),
          matches: 0,
          friendMatches: 0,
          queueMatches: 0,
          aiMatches: 0,
          newUsers: newUsersByDate.get(date) ?? 0,
          playSeconds: 0,
        },
      ])
    );

    const tcBuckets = Object.fromEntries(
      TIME_CONTROL_IDS.map((id) => [
        id,
        {
          id,
          label: id,
          modeName: TIME_CONTROLS[id].modeName,
          matches: 0,
          matchesToday: 0,
          humanMatches: 0,
          queueMatches: 0,
          friendMatches: 0,
          aiMatches: 0,
          playSeconds: 0,
          movesSum: 0,
        },
      ])
    ) as Record<
      TimeControlId,
      {
        id: TimeControlId;
        label: string;
        modeName: string;
        matches: number;
        matchesToday: number;
        humanMatches: number;
        queueMatches: number;
        friendMatches: number;
        aiMatches: number;
        playSeconds: number;
        movesSum: number;
      }
    >;

    const districtMatchStats = new Map<string, { playSeconds: number; humanGames: number; aiGames: number }>();

    let totalMatches = 0;
    let matchesToday = 0;
    let totalPlaySeconds = 0;
    let todayPlaySeconds = 0;
    let totalMoves = 0;

    let humanMatches = 0;
    let humanMatchesToday = 0;
    let humanPlaySeconds = 0;
    let humanMovesSum = 0;
    const humanOutcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

    let friendMatches = 0;
    let friendMatchesToday = 0;
    let friendPlaySeconds = 0;
    let friendMovesSum = 0;
    const friendOutcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

    let queueMatches = 0;
    let queueMatchesToday = 0;
    let queuePlaySeconds = 0;
    let queueMovesSum = 0;
    const queueOutcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

    let aiMatches = 0;
    let aiMatchesToday = 0;
    let aiPlaySeconds = 0;
    let aiMovesSum = 0;
    let aiHumanWins = 0;
    let aiHumanLosses = 0;
    let aiHumanDraws = 0;
    const aiOutcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

    const outcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };
    const outcomeMoves = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

    // 4a. Core mode x time_control x outcome aggregate (<= ~270 rows)
    const [aggRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         (${MODE_SQL}) AS mode_eff,
         (${TC_SQL}) AS tc_eff,
         (${OUTCOME_KEY_SQL}) AS outcome_key,
         outcome,
         COUNT(*) AS cnt,
         SUM(CASE WHEN DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS today_cnt,
         SUM(GREATEST(0, moves_count)) AS moves_sum,
         SUM(${DURATION_SQL}) AS play_sec,
         SUM(CASE WHEN DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN ${DURATION_SQL} ELSE 0 END) AS today_play_sec
       FROM matches
       GROUP BY mode_eff, tc_eff, outcome_key, outcome`,
      [todayBst, todayBst]
    );

    for (const r of aggRows) {
      const modeRaw = String(r.mode_eff || "queue");
      const matchMode: "ai" | "queue" | "friend" =
        modeRaw === "ai" ? "ai" : modeRaw === "friend" ? "friend" : "queue";
      const tc = normalizeTimeControl(String(r.tc_eff || "1+0"));
      const okRaw = String(r.outcome_key || "other");
      const outcomeKey: keyof OutcomeCounters =
        okRaw === "checkmate" || okRaw === "resign" || okRaw === "timeout" || okRaw === "draw"
          ? okRaw
          : "other";
      const outcomeVal = String(r.outcome || "");
      const cnt = Number(r.cnt ?? 0);
      const todayCnt = Number(r.today_cnt ?? 0);
      const movesSum = Number(r.moves_sum ?? 0);
      const playSec = Number(r.play_sec ?? 0);
      const todayPlaySec = Number(r.today_play_sec ?? 0);

      totalMatches += cnt;
      matchesToday += todayCnt;
      totalPlaySeconds += playSec;
      todayPlaySeconds += todayPlaySec;
      totalMoves += movesSum;

      const tb = tcBuckets[tc];
      tb.matches += cnt;
      tb.matchesToday += todayCnt;
      tb.playSeconds += playSec;
      tb.movesSum += movesSum;
      if (matchMode === "ai") tb.aiMatches += cnt;
      else if (matchMode === "friend") {
        tb.humanMatches += cnt;
        tb.friendMatches += cnt;
      } else {
        tb.humanMatches += cnt;
        tb.queueMatches += cnt;
      }

      outcomes[outcomeKey] += cnt;
      outcomeMoves[outcomeKey] += movesSum;

      if (matchMode === "ai") {
        aiMatches += cnt;
        aiMatchesToday += todayCnt;
        aiPlaySeconds += playSec;
        aiMovesSum += movesSum;
        aiOutcomes[outcomeKey] += cnt;
        if (outcomeVal === "win") aiHumanWins += cnt;
        else if (outcomeVal === "loss") aiHumanLosses += cnt;
        else aiHumanDraws += cnt;
      } else {
        humanMatches += cnt;
        humanMatchesToday += todayCnt;
        humanPlaySeconds += playSec;
        humanMovesSum += movesSum;
        humanOutcomes[outcomeKey] += cnt;

        if (matchMode === "friend") {
          friendMatches += cnt;
          friendMatchesToday += todayCnt;
          friendPlaySeconds += playSec;
          friendMovesSum += movesSum;
          friendOutcomes[outcomeKey] += cnt;
        } else {
          queueMatches += cnt;
          queueMatchesToday += todayCnt;
          queuePlaySeconds += playSec;
          queueMovesSum += movesSum;
          queueOutcomes[outcomeKey] += cnt;
        }
      }
    }

    // 4b. Unique players per mode (4 scalar SQL queries)
    const [
      [friendUniqueRows],
      [queueUniqueRows],
      [aiUniqueRows],
      [randomTotalUniqueRows],
    ] = await Promise.all([
      pool.query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT pid) AS cnt FROM (
           SELECT player_id AS pid FROM matches WHERE (${MODE_SQL}) = 'friend' AND player_id <> ''
           UNION
           SELECT opponent_id AS pid FROM matches WHERE (${MODE_SQL}) = 'friend' AND opponent_id IS NOT NULL AND opponent_id <> ''
         ) t`
      ),
      pool.query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT pid) AS cnt FROM (
           SELECT player_id AS pid FROM matches WHERE (${MODE_SQL}) = 'queue' AND player_id <> ''
           UNION
           SELECT opponent_id AS pid FROM matches WHERE (${MODE_SQL}) = 'queue' AND opponent_id IS NOT NULL AND opponent_id <> ''
         ) t`
      ),
      pool.query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT player_id) AS cnt FROM matches WHERE (${MODE_SQL}) = 'ai' AND player_id <> ''`
      ),
      pool.query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT pid) AS cnt FROM (
           SELECT player_id AS pid FROM matches WHERE (${MODE_SQL}) IN ('queue','ai') AND player_id <> ''
           UNION
           SELECT opponent_id AS pid FROM matches WHERE (${MODE_SQL}) = 'queue' AND opponent_id IS NOT NULL AND opponent_id <> ''
         ) t`
      ),
    ]);
    const friendUniquePlayers = Number(friendUniqueRows[0]?.cnt ?? 0);
    const queueUniquePlayers = Number(queueUniqueRows[0]?.cnt ?? 0);
    const aiUniquePlayers = Number(aiUniqueRows[0]?.cnt ?? 0);
    const randomTotalUniquePlayers = Number(randomTotalUniqueRows[0]?.cnt ?? 0);

    // 4c. 24-hour BST hourly activity & Time-of-Day buckets (<= 72 rows)
    const [hourlyRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         HOUR(DATE_ADD(created_at, INTERVAL 6 HOUR)) AS hr,
         (${MODE_SQL}) AS mode_eff,
         COUNT(*) AS cnt,
         SUM(${DURATION_SQL}) AS play_sec
       FROM matches
       GROUP BY hr, mode_eff`
    );
    for (const r of hourlyRows) {
      const hr = Number(r.hr ?? 0);
      if (hr < 0 || hr > 23) continue;
      const modeRaw = String(r.mode_eff || "queue");
      const cnt = Number(r.cnt ?? 0);
      const playSec = Number(r.play_sec ?? 0);

      hourly[hr].matches += cnt;
      hourly[hr].playSeconds += playSec;
      if (modeRaw === "ai") hourly[hr].aiMatches += cnt;
      else if (modeRaw === "friend") {
        hourly[hr].humanMatches += cnt;
        hourly[hr].friendMatches += cnt;
      } else {
        hourly[hr].humanMatches += cnt;
        hourly[hr].queueMatches += cnt;
      }

      const tod = timeOfDay[getTimeOfDayBucketIdx(hr)];
      tod.matches += cnt;
      tod.playSeconds += playSec;
    }

    // 4d. Weekday BST activity (<= 7 rows)
    const [weekdayRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         (DAYOFWEEK(DATE_ADD(created_at, INTERVAL 6 HOUR)) - 1) AS day_idx,
         COUNT(*) AS cnt,
         SUM(${DURATION_SQL}) AS play_sec
       FROM matches
       GROUP BY day_idx`
    );
    for (const r of weekdayRows) {
      const dayIdx = Number(r.day_idx ?? -1);
      if (dayIdx < 0 || dayIdx > 6) continue;
      weekday[dayIdx].matches += Number(r.cnt ?? 0);
      weekday[dayIdx].playSeconds += Number(r.play_sec ?? 0);
    }

    // 4e. Last 7 BST days trend (<= ~27 rows)
    const [dailyMatchRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) AS bst_date,
         (${MODE_SQL}) AS mode_eff,
         COUNT(*) AS cnt,
         SUM(${DURATION_SQL}) AS play_sec
       FROM matches
       WHERE created_at >= (NOW() - INTERVAL 8 DAY)
       GROUP BY bst_date, mode_eff`
    );
    for (const r of dailyMatchRows) {
      const ds =
        r.bst_date instanceof Date
          ? r.bst_date.toISOString().slice(0, 10)
          : String(r.bst_date).slice(0, 10);
      const dBucket = dailyMap.get(ds);
      if (!dBucket) continue;
      const modeRaw = String(r.mode_eff || "queue");
      const cnt = Number(r.cnt ?? 0);
      const playSec = Number(r.play_sec ?? 0);
      dBucket.matches += cnt;
      dBucket.playSeconds += playSec;
      if (modeRaw === "friend") dBucket.friendMatches += cnt;
      else if (modeRaw === "queue") dBucket.queueMatches += cnt;
      else dBucket.aiMatches += cnt;
    }

    // 4f. Per-district match stats (2 queries, <= 64 rows each)
    const [[districtPlayerRows], [districtOppRows]] = await Promise.all([
      pool.query<RowDataPacket[]>(
        `SELECT
           player_zilla_id AS zid,
           SUM(${DURATION_SQL}) AS play_sec,
           SUM(CASE WHEN is_ai = 1 THEN 1 ELSE 0 END) AS ai_games,
           SUM(CASE WHEN is_ai = 0 THEN 1 ELSE 0 END) AS human_games
         FROM matches
         GROUP BY player_zilla_id`
      ),
      pool.query<RowDataPacket[]>(
        `SELECT
           opponent_zilla_id AS zid,
           SUM(${DURATION_SQL}) AS play_sec,
           COUNT(*) AS human_games
         FROM matches
         WHERE is_ai = 0
           AND opponent_zilla_id IS NOT NULL
           AND opponent_zilla_id <> ''
           AND opponent_zilla_id <> player_zilla_id
         GROUP BY opponent_zilla_id`
      ),
    ]);
    for (const r of districtPlayerRows) {
      const zid = String(r.zid || "");
      if (!DISTRICT_MAP[zid]) continue;
      const ds = districtMatchStats.get(zid) ?? { playSeconds: 0, humanGames: 0, aiGames: 0 };
      ds.playSeconds += Number(r.play_sec ?? 0);
      ds.aiGames += Number(r.ai_games ?? 0);
      ds.humanGames += Number(r.human_games ?? 0);
      districtMatchStats.set(zid, ds);
    }
    for (const r of districtOppRows) {
      const zid = String(r.zid || "");
      if (!DISTRICT_MAP[zid]) continue;
      const ds = districtMatchStats.get(zid) ?? { playSeconds: 0, humanGames: 0, aiGames: 0 };
      ds.playSeconds += Number(r.play_sec ?? 0);
      ds.humanGames += Number(r.human_games ?? 0);
      districtMatchStats.set(zid, ds);
    }

    // 4g. Bounded recent match slices
    type FormattedMatch = {
      id: number;
      roomId: string | null;
      matchMode: "ai" | "queue" | "friend";
      playerName: string;
      playerZilla: string;
      opponentName: string;
      opponentZilla: string | null;
      isAI: boolean;
      timeControl: string;
      outcome: string;
      reason: string;
      movesCount: number;
      personalDelta: number;
      zillaDelta: number;
      createdAt: string;
    };
    const formatMatchRow = (m: RowDataPacket): FormattedMatch => {
      const isAI = Number(m.is_ai) === 1;
      const rawRoomId = m.room_id ? String(m.room_id).trim().toUpperCase() : "";
      const rawMode = typeof m.match_mode === "string" ? m.match_mode : "";
      const matchMode: "ai" | "queue" | "friend" = isAI
        ? "ai"
        : rawMode === "friend"
          ? "friend"
          : rawMode === "queue"
            ? "queue"
            : rawRoomId.startsWith("FRIEND-") || rawRoomId.length === 6
              ? "friend"
              : "queue";
      const oppZillaId = String(m.opponent_zilla_id || "");
      const opponentZilla =
        isAI || !DISTRICT_MAP[oppZillaId] ? null : DISTRICT_MAP[oppZillaId].name;
      return {
        id: Number(m.id),
        roomId: rawRoomId || null,
        matchMode,
        playerName: String(m.player_name),
        playerZilla: getDistrictById(String(m.player_zilla_id)).name,
        opponentName: String(m.opponent_name || ""),
        opponentZilla,
        isAI,
        timeControl: String(m.time_control),
        outcome: String(m.outcome),
        reason: String(m.reason || ""),
        movesCount: Math.max(0, Number(m.moves_count ?? 0)),
        personalDelta: Number(m.personal_delta ?? 0),
        zillaDelta: Number(m.zilla_delta ?? 0),
        createdAt: new Date(m.created_at).toISOString(),
      };
    };

    const RECENT_COLS = `id, room_id, player_name, player_zilla_id, opponent_name, opponent_zilla_id,
      is_ai, match_mode, time_control, outcome, reason, moves_count, personal_delta, zilla_delta, created_at`;
    const [[recentGeneralRows], [recentFriendRows], [recentQueueRows]] = await Promise.all([
      pool.query<RowDataPacket[]>(`SELECT ${RECENT_COLS} FROM matches ORDER BY id DESC LIMIT 100`),
      pool.query<RowDataPacket[]>(
        `SELECT ${RECENT_COLS} FROM matches WHERE (${MODE_SQL}) = 'friend' ORDER BY id DESC LIMIT 50`
      ),
      pool.query<RowDataPacket[]>(
        `SELECT ${RECENT_COLS} FROM matches WHERE (${MODE_SQL}) = 'queue' ORDER BY id DESC LIMIT 50`
      ),
    ]);
    const recentMatchesList = recentGeneralRows.map(formatMatchRow);
    const recentFriendMatchesList = recentFriendRows.map(formatMatchRow);
    const recentQueueMatchesList = recentQueueRows.map(formatMatchRow);

    // 4h. Per-mode counts ONLY for the displayed topPlayers (10) + recent users (200) IDs
    const playerModeCounts = new Map<
      string,
      { friendGames: number; randomHumanGames: number; aiGames: number }
    >();
    const addPlayerModeCount = (pid: string, modeRaw: string, cnt: number) => {
      if (!pid || cnt <= 0) return;
      const cur = playerModeCounts.get(pid) ?? { friendGames: 0, randomHumanGames: 0, aiGames: 0 };
      if (modeRaw === "friend") cur.friendGames += cnt;
      else if (modeRaw === "queue") cur.randomHumanGames += cnt;
      else cur.aiGames += cnt;
      playerModeCounts.set(pid, cur);
    };
    const displayIds = Array.from(
      new Set([
        ...topPlayerRows.map((p) => String(p.id)).filter(Boolean),
        ...playerRows.map((p) => String(p.id)).filter(Boolean),
      ])
    );
    if (displayIds.length > 0) {
      const idPh = displayIds.map(() => "?").join(",");
      const [[pModeRows], [oModeRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT player_id AS pid, (${MODE_SQL}) AS mode_eff, COUNT(*) AS cnt
           FROM matches
           WHERE player_id IN (${idPh})
           GROUP BY player_id, mode_eff`,
          displayIds
        ),
        pool.query<RowDataPacket[]>(
          `SELECT opponent_id AS pid, (${MODE_SQL}) AS mode_eff, COUNT(*) AS cnt
           FROM matches
           WHERE is_ai = 0
             AND opponent_id IN (${idPh})
             AND opponent_id <> player_id
           GROUP BY opponent_id, mode_eff`,
          displayIds
        ),
      ]);
      for (const r of pModeRows) {
        addPlayerModeCount(String(r.pid || ""), String(r.mode_eff || "queue"), Number(r.cnt ?? 0));
      }
      for (const r of oModeRows) {
        addPlayerModeCount(String(r.pid || ""), String(r.mode_eff || "queue"), Number(r.cnt ?? 0));
      }
    }

    const bulletMatches = tcBuckets["1+0"].matches + tcBuckets["2+1"].matches;
    const blitzMatches = tcBuckets["3+0"].matches + tcBuckets["3+2"].matches + tcBuckets["5+0"].matches;
    const rapidMatches = tcBuckets["10+0"].matches;

    const byTimeControl = Object.fromEntries(
      TIME_CONTROL_IDS.map((id) => {
        const b = tcBuckets[id];
        return [
          id,
          {
            id: b.id,
            label: b.label,
            modeName: b.modeName,
            matches: b.matches,
            matchesToday: b.matchesToday,
            humanMatches: b.humanMatches,
            queueMatches: b.queueMatches,
            friendMatches: b.friendMatches,
            aiMatches: b.aiMatches,
            playSeconds: b.playSeconds,
            avgMoves: b.matches > 0 ? Math.round((b.movesSum / b.matches) * 10) / 10 : 0,
            sharePct: pct(b.matches, totalMatches),
          },
        ];
      })
    );

    const sortedPeakHours = [...hourly]
      .filter((h) => h.matches > 0)
      .sort((a, b) => b.matches - a.matches);
    const peakHour = sortedPeakHours[0] ?? hourly[0];
    const topPeakHours = sortedPeakHours.slice(0, 3);
    const peakDay = weekday.reduce(
      (best, cur) => (cur.matches > best.matches ? cur : best),
      weekday[0]
    );

    // 5. District & Division intelligence
    const [districtRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, name, bn_name, division, code, elo, wins, losses, draws FROM districts"
    );
    const divisionMap = new Map<
      string,
      {
        name: string;
        districtsCount: number;
        activeDistricts: number;
        totalGames: number;
        totalPlayers: number;
        playSeconds: number;
        eloSum: number;
      }
    >();

    const districts = districtRows.map((d) => {
      const id = String(d.id);
      const division = String(d.division || "Other");
      const wins = Number(d.wins);
      const losses = Number(d.losses);
      const draws = Number(d.draws);
      const totalGames = wins + losses + draws;
      const elo = Number(d.elo);
      const playersCount = playersByZilla.get(id) ?? 0;
      const mStats = districtMatchStats.get(id) ?? { playSeconds: 0, humanGames: 0, aiGames: 0 };

      const div = divisionMap.get(division) ?? {
        name: division,
        districtsCount: 0,
        activeDistricts: 0,
        totalGames: 0,
        totalPlayers: 0,
        playSeconds: 0,
        eloSum: 0,
      };
      div.districtsCount += 1;
      if (totalGames > 0) div.activeDistricts += 1;
      div.totalGames += totalGames;
      div.totalPlayers += playersCount;
      div.playSeconds += mStats.playSeconds;
      div.eloSum += elo;
      divisionMap.set(division, div);

      return {
        id,
        name: String(d.name),
        bnName: String(d.bn_name),
        division,
        code: String(d.code),
        elo,
        wins,
        losses,
        draws,
        totalGames,
        winRate: totalGames > 0 ? Math.round((wins / totalGames) * 1000) / 10 : 0,
        online: onlineByZilla[id] ?? 0,
        playersCount,
        playSeconds: mStats.playSeconds,
        humanGames: mStats.humanGames,
        aiGames: mStats.aiGames,
      };
    });

    const districtsActivated = districts.filter((d) => d.totalGames > 0).length;
    const topActiveZillas = [...districts]
      .sort((a, b) => b.totalGames - a.totalGames || b.elo - a.elo)
      .slice(0, 15);
    const topEloZillas = [...districts]
      .sort((a, b) => b.elo - a.elo || b.wins - a.wins)
      .slice(0, 15);
    const unactivatedZillas = districts
      .filter((d) => d.totalGames === 0)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((d) => ({ id: d.id, name: d.name, division: d.division, playersCount: d.playersCount }));

    const divisions = Array.from(divisionMap.values())
      .map((dv) => ({
        name: dv.name,
        districtsCount: dv.districtsCount,
        activeDistricts: dv.activeDistricts,
        totalGames: dv.totalGames,
        totalPlayers: dv.totalPlayers,
        playSeconds: dv.playSeconds,
        avgElo: dv.districtsCount > 0 ? Math.round(dv.eloSum / dv.districtsCount) : 1200,
      }))
      .sort((a, b) => b.totalGames - a.totalGames);

    const pStats = pStatsRows[0] ?? {};
    const totalUsers = Number(pStats.total_users ?? 0);
    const registeredUsers = Number(pStats.registered_users ?? 0);
    const guestUsers = Number(pStats.guest_users ?? 0);
    const playedAtLeastOne = Number(pStats.played_at_least_one ?? 0);
    const played3Plus = Number(pStats.played_3_plus ?? 0);
    const played10Plus = Number(pStats.played_10_plus ?? 0);
    const avgAiRating = Math.round(Number(pStats.avg_ai_rating ?? 350));
    const avgElo = Math.round(Number(pStats.avg_elo ?? 1200));
    const newUsersToday = newUsersByDate.get(todayBst) ?? 0;
    const activeQueueRooms = Number(roomRows[0]?.playing_queue_rooms ?? 0);
    const activeFriendRooms = Number(roomRows[0]?.playing_friend_rooms ?? 0);
    const waitingFriendRooms = Number(roomRows[0]?.waiting_friend ?? 0);

    // Defensive consistency guard in case any friend room completed before room logging deployed
    const effectiveFriendRoomsCompleted = Math.max(friendRoomsCompleted, friendMatches);
    const effectiveFriendRoomsJoined = Math.max(friendRoomsJoined, friendMatches);
    const effectiveFriendRoomsCreated = Math.max(friendRoomsCreated, effectiveFriendRoomsJoined);
    const effectiveFriendRoomsJoinedToday = Math.max(friendRoomsJoinedToday, friendMatchesToday);
    const effectiveFriendRoomsCreatedToday = Math.max(
      friendRoomsCreatedToday,
      effectiveFriendRoomsJoinedToday
    );

    const [mcRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total_feedback,
              SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS unread_feedback
       FROM user_feedback`
    );
    const fbRow = mcRows[0] ?? {};
    const feedbackSummary = {
      total: Number(fbRow.total_feedback ?? 0),
      unread: Number(fbRow.unread_feedback ?? 0),
    };

    const [aeRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_with_sample,
         SUM(CASE WHEN source <> 'sample' THEN 1 ELSE 0 END) AS real_analyses,
         SUM(CASE WHEN source <> 'sample' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS analyses_today,
         COUNT(DISTINCT CASE WHEN source <> 'sample' THEN visitor_id END) AS unique_analysts,
         SUM(CASE WHEN origin = 'ingame' THEN 1 ELSE 0 END) AS ingame_analyses,
         SUM(CASE WHEN source = 'post_game' THEN 1 ELSE 0 END) AS ingame_post_game,
         SUM(CASE WHEN source = 'history' THEN 1 ELSE 0 END) AS ingame_history,
         SUM(CASE WHEN origin = 'imported' AND source <> 'sample' THEN 1 ELSE 0 END) AS imported_analyses,
         SUM(CASE WHEN origin = 'imported' AND source <> 'sample' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS imported_today,
         SUM(CASE WHEN origin = 'imported' AND (source = 'chesscom' OR (source = 'pgn_paste' AND external_platform = 'chess.com')) THEN 1 ELSE 0 END) AS chesscom_analyses,
         SUM(CASE WHEN origin = 'imported' AND source = 'pgn_paste' AND COALESCE(external_platform, '') <> 'chess.com' THEN 1 ELSE 0 END) AS other_imported_analyses,
         SUM(CASE WHEN source = 'sample' THEN 1 ELSE 0 END) AS sample_analyses
       FROM analysis_events`,
      [todayBst, todayBst]
    );
    const ae = aeRows[0] ?? {};
    const ingameAnalyses = Number(ae.ingame_analyses ?? 0);
    const importedAnalyses = Number(ae.imported_analyses ?? 0);
    const importedToday = Number(ae.imported_today ?? 0);
    const analysisSummary = {
      totalWithSample: Number(ae.total_with_sample ?? 0),
      realAnalyses: Number(ae.real_analyses ?? 0),
      analysesToday: Number(ae.analyses_today ?? 0),
      uniqueAnalysts: Number(ae.unique_analysts ?? 0),
      ingameAnalyses,
      ingamePostGame: Number(ae.ingame_post_game ?? 0),
      ingameHistory: Number(ae.ingame_history ?? 0),
      importedAnalyses,
      importedToday,
      chesscomAnalyses: Number(ae.chesscom_analyses ?? 0),
      otherImportedAnalyses: Number(ae.other_imported_analyses ?? 0),
      sampleAnalyses: Number(ae.sample_analyses ?? 0),
      totalPlatformMatches: totalMatches,
      combinedGamesTotal: totalMatches + importedAnalyses,
      combinedGamesToday: matchesToday + importedToday,
      ingameReviewRatePct: pct(ingameAnalyses, totalMatches),
    };

    const [feSummaryRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN event_type = 'request_sent' THEN 1 ELSE 0 END) AS total_requests_sent,
         SUM(CASE WHEN event_type = 'request_sent' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS requests_sent_today,
         SUM(CASE WHEN event_type = 'request_accepted' THEN 1 ELSE 0 END) AS total_accepted,
         SUM(CASE WHEN event_type = 'request_declined' THEN 1 ELSE 0 END) AS total_declined,
         SUM(CASE WHEN event_type = 'request_cancelled' THEN 1 ELSE 0 END) AS total_cancelled,
         SUM(CASE WHEN event_type = 'friend_removed' THEN 1 ELSE 0 END) AS total_removed,
         SUM(CASE WHEN event_type = 'player_blocked' THEN 1 ELSE 0 END) AS total_blocked,
         SUM(CASE WHEN event_type = 'direct_challenge_sent' THEN 1 ELSE 0 END) AS dc_sent,
         SUM(CASE WHEN event_type = 'direct_challenge_joined' THEN 1 ELSE 0 END) AS dc_joined
       FROM friend_events`,
      [todayBst]
    );
    const feSum = feSummaryRows[0] ?? {};
    const [fsSummaryRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_now,
         SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS active_friendships,
         SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS active_blocks
       FROM friendships`
    );
    const fsSum = fsSummaryRows[0] ?? {};
    const [connUsersRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS players_with_friends
       FROM (
         SELECT requester_id AS pid FROM friendships WHERE status = 'accepted'
         UNION
         SELECT addressee_id AS pid FROM friendships WHERE status = 'accepted'
       ) u`
    );
    const frTotalAccepted = Number(feSum.total_accepted ?? 0);
    const frTotalDeclined = Number(feSum.total_declined ?? 0);
    const playersWithFriends = Number(connUsersRows[0]?.players_with_friends ?? 0);
    const friendsSummary = {
      totalRequestsSent: Number(feSum.total_requests_sent ?? 0),
      requestsSentToday: Number(feSum.requests_sent_today ?? 0),
      totalAccepted: frTotalAccepted,
      totalDeclined: frTotalDeclined,
      totalCancelled: Number(feSum.total_cancelled ?? 0),
      totalRemoved: Number(feSum.total_removed ?? 0),
      totalBlocked: Number(feSum.total_blocked ?? 0),
      pendingNow: Number(fsSum.pending_now ?? 0),
      activeFriendships: Number(fsSum.active_friendships ?? 0),
      activeBlocks: Number(fsSum.active_blocks ?? 0),
      playersWithFriends,
      socialAdoptionPct: pct(playersWithFriends, registeredUsers),
      acceptanceRatePct: pct(frTotalAccepted, frTotalAccepted + frTotalDeclined),
      directChallengesSent: Number(feSum.dc_sent ?? 0),
      directChallengesJoined: Number(feSum.dc_joined ?? 0),
    };

    return NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Dhaka (BST, UTC+6)",
      feedbackSummary,
      analysisSummary,
      friendsSummary,
      live: {
        onlineNow: activeRows.length,
        playingNow,
        searchingNow,
        lobbyNow,
        activeLiveRooms: Number(roomRows[0]?.playing_rooms ?? 0),
        activeQueueRooms,
        activeFriendRooms,
        waitingFriendRooms,
      },
      usersSummary: {
        totalUsers,
        registeredUsers,
        guestUsers,
        usersPlayedAtLeastOne: playedAtLeastOne,
        newUsersToday,
      },
      engagement: {
        activeLast1h: Number(pStats.active_last_1h ?? 0),
        activeLast24h: Number(pStats.active_last_24h ?? 0),
        activeLast7d: Number(pStats.active_last_7d ?? 0),
        playedAtLeastOne,
        played3Plus,
        played10Plus,
        avgMatchesPerPlayer: playedAtLeastOne > 0 ? Math.round((totalMatches / playedAtLeastOne) * 10) / 10 : 0,
        activationPct: pct(playedAtLeastOne, totalUsers),
        registeredPct: pct(registeredUsers, totalUsers),
        avgElo,
        avgAiRating,
      },
      playtime: {
        totalPlaySeconds,
        todayPlaySeconds,
        totalMoves,
        avgDurationSec: totalMatches > 0 ? Math.round(totalPlaySeconds / totalMatches) : 0,
      },
      matchesSummary: {
        totalMatches,
        matchesToday,
        humanMatches,
        friendMatches,
        queueMatches,
        aiMatches,
        bulletMatches,
        blitzMatches,
        rapidMatches,
        avgMoves: totalMatches > 0 ? Math.round((totalMoves / totalMatches) * 10) / 10 : 0,
        outcomes,
        outcomeStats: (["checkmate", "timeout", "resign", "draw", "other"] as const).map((key) => ({
          key,
          count: outcomes[key],
          sharePct: pct(outcomes[key], totalMatches),
          avgMoves: outcomes[key] > 0 ? Math.round((outcomeMoves[key] / outcomes[key]) * 10) / 10 : 0,
        })),
        districtsActivated,
      },
      byTimeControl,
      matchModes: {
        friend: {
          matches: friendMatches,
          matchesToday: friendMatchesToday,
          uniquePlayers: friendUniquePlayers,
          playSeconds: friendPlaySeconds,
          avgMoves: friendMatches > 0 ? Math.round((friendMovesSum / friendMatches) * 10) / 10 : 0,
          sharePct: pct(friendMatches, totalMatches),
          pvpSharePct: pct(friendMatches, humanMatches),
          outcomes: friendOutcomes,
          roomsCreated: effectiveFriendRoomsCreated,
          roomsCreatedToday: effectiveFriendRoomsCreatedToday,
          roomsJoined: effectiveFriendRoomsJoined,
          roomsJoinedToday: effectiveFriendRoomsJoinedToday,
          roomsCompleted: effectiveFriendRoomsCompleted,
          roomsCancelled: friendRoomsCancelled,
          joinRatePct: pct(effectiveFriendRoomsJoined, effectiveFriendRoomsCreated),
          activePlayingRooms: activeFriendRooms,
          waitingRooms: waitingFriendRooms,
        },
        randomHuman: {
          matches: queueMatches,
          matchesToday: queueMatchesToday,
          uniquePlayers: queueUniquePlayers,
          playSeconds: queuePlaySeconds,
          avgMoves: queueMatches > 0 ? Math.round((queueMovesSum / queueMatches) * 10) / 10 : 0,
          sharePct: pct(queueMatches, totalMatches),
          pvpSharePct: pct(queueMatches, humanMatches),
          outcomes: queueOutcomes,
          activePlayingRooms: activeQueueRooms,
        },
        ai: {
          matches: aiMatches,
          matchesToday: aiMatchesToday,
          uniquePlayers: aiUniquePlayers,
          playSeconds: aiPlaySeconds,
          avgMoves: aiMatches > 0 ? Math.round((aiMovesSum / aiMatches) * 10) / 10 : 0,
          sharePct: pct(aiMatches, totalMatches),
          humanWins: aiHumanWins,
          humanLosses: aiHumanLosses,
          humanDraws: aiHumanDraws,
          humanWinRate: pct(aiHumanWins, aiMatches),
          avgAiRating,
          outcomes: aiOutcomes,
        },
        randomTotal: {
          matches: queueMatches + aiMatches,
          matchesToday: queueMatchesToday + aiMatchesToday,
          uniquePlayers: randomTotalUniquePlayers,
          playSeconds: queuePlaySeconds + aiPlaySeconds,
          sharePct: pct(queueMatches + aiMatches, totalMatches),
        },
      },
      pvpVsAi: {
        human: {
          matches: humanMatches,
          matchesToday: humanMatchesToday,
          playSeconds: humanPlaySeconds,
          avgMoves: humanMatches > 0 ? Math.round((humanMovesSum / humanMatches) * 10) / 10 : 0,
          sharePct: pct(humanMatches, totalMatches),
          outcomes: humanOutcomes,
        },
        ai: {
          matches: aiMatches,
          matchesToday: aiMatchesToday,
          playSeconds: aiPlaySeconds,
          avgMoves: aiMatches > 0 ? Math.round((aiMovesSum / aiMatches) * 10) / 10 : 0,
          sharePct: pct(aiMatches, totalMatches),
          humanWins: aiHumanWins,
          humanLosses: aiHumanLosses,
          humanDraws: aiHumanDraws,
          humanWinRate: pct(aiHumanWins, aiMatches),
          avgAiRating,
          outcomes: aiOutcomes,
        },
      },
      peak: {
        peakHour: peakHour.matches > 0 ? peakHour : null,
        topPeakHours,
        peakDay: peakDay.matches > 0 ? peakDay : null,
        hourlyActivity: hourly,
        timeOfDayBuckets: timeOfDay.map((b) => ({
          ...b,
          sharePct: pct(b.matches, totalMatches),
        })),
        weekdayActivity: weekday,
        dailyTrend: Array.from(dailyMap.values()),
      },
      districts: {
        topActiveZillas,
        topEloZillas,
      },
      divisions,
      unactivatedZillas,
      topPlayers: topPlayerRows.map((p) => {
        const d = getDistrictById(String(p.zilla_id));
        const wins = Number(p.wins ?? 0);
        const losses = Number(p.losses ?? 0);
        const draws = Number(p.draws ?? 0);
        const mc = playerModeCounts.get(String(p.id)) ?? { friendGames: 0, randomHumanGames: 0, aiGames: 0 };
        return {
          id: String(p.id),
          nickname: String(p.nickname),
          isRegistered: Number(p.is_registered ?? 0) === 1,
          zillaId: d.id,
          zillaName: d.name,
          personalElo: Number(p.personal_elo ?? 1200),
          aiRating: Number(p.ai_rating ?? 350),
          wins,
          losses,
          draws,
          totalGames: wins + losses + draws,
          friendGames: mc.friendGames,
          randomHumanGames: mc.randomHumanGames,
          aiGames: mc.aiGames,
          winStreak: Number(p.win_streak ?? 0),
          bestStreak: Number(p.best_streak ?? 0),
        };
      }),
      users: playerRows.map((p) => {
        const d = getDistrictById(String(p.zilla_id));
        const act = onlinePlayerMap.get(String(p.id)) ?? null;
        const mc = playerModeCounts.get(String(p.id)) ?? { friendGames: 0, randomHumanGames: 0, aiGames: 0 };
        return {
          id: String(p.id),
          nickname: String(p.nickname),
          email: p.email ? String(p.email) : null,
          isRegistered: Number(p.is_registered ?? 0) === 1,
          zillaId: d.id,
          zillaName: d.name,
          personalElo: Number(p.personal_elo),
          wins: Number(p.wins),
          losses: Number(p.losses),
          draws: Number(p.draws),
          friendGames: mc.friendGames,
          randomHumanGames: mc.randomHumanGames,
          aiGames: mc.aiGames,
          winStreak: Number(p.win_streak),
          bestStreak: Number(p.best_streak),
          online: Boolean(act),
          activity: act,
          createdAt: new Date(p.created_at).toISOString(),
          lastSeen: new Date(p.last_seen || p.created_at).toISOString(),
        };
      }),
      recentMatches: recentMatchesList,
      recentFriendMatches: recentFriendMatchesList,
      recentQueueMatches: recentQueueMatchesList,
    });
  } catch (err) {
    console.error("[/api/admin/overview] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to load admin analytics" }, { status: 500 });
  }
}

export async function GET() {
  const res = await handleGet();
  res.headers.set("Cache-Control", "no-store");
  return res;
}
