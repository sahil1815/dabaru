import { NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured } from "@/lib/db";
import { normalizeTimeControl, TIME_CONTROLS, TIME_CONTROL_IDS, type TimeControlId } from "@/lib/timeControls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const TIME_CONTROL_PACING: Record<TimeControlId, { initSec: number; secPerPly: number; minSec: number }> = {
  "1+0": { initSec: 60, secPerPly: 1.8, minSec: 12 },
  "3+0": { initSec: 180, secPerPly: 4.2, minSec: 18 },
  "5+0": { initSec: 300, secPerPly: 6.5, minSec: 22 },
  "10+0": { initSec: 600, secPerPly: 10.5, minSec: 28 },
};

function formatHourLabel(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

function getDhakaParts(date: Date): { dateStr: string; hour: number; dayIdx: number } {
  // Convert to UTC+6 (Asia/Dhaka has no DST)
  const bstMs = date.getTime() + 6 * 3600 * 1000;
  const d = new Date(bstMs);
  return {
    dateStr: d.toISOString().slice(0, 10),
    hour: d.getUTCHours(),
    dayIdx: d.getUTCDay(),
  };
}

function estimateMatchDurationSec(timeControl: string, movesCount: number, reason: string): number {
  const tc = normalizeTimeControl(timeControl);
  const cfg = TIME_CONTROL_PACING[tc];
  const moves = Math.max(0, Number.isFinite(movesCount) ? movesCount : 0);
  const lower = reason.toLowerCase();

  if (lower.includes("timeout") || lower.includes("flag")) {
    return Math.round(Math.min(cfg.initSec * 1.9, cfg.initSec + Math.min(cfg.initSec * 0.65, moves * cfg.secPerPly * 0.5)));
  }
  return Math.round(Math.max(cfg.minSec, Math.min(cfg.initSec * 1.85, Math.max(4, moves) * cfg.secPerPly)));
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

    const [playerLookupRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, username_lower FROM players"
    );
    const usernameToPlayerId = new Map<string, string>();
    for (const r of playerLookupRows) {
      const uname = typeof r.username_lower === "string" ? r.username_lower.trim().toLowerCase() : "";
      if (uname) usernameToPlayerId.set(uname, String(r.id));
    }

    // 4. All matches for accurate BST peak-time, playtime, time controls, match modes & outcomes
    const [matchRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, room_id, player_id, player_name, player_zilla_id, opponent_id, opponent_name, opponent_zilla_id,
              is_ai, match_mode, time_control, outcome, reason, moves_count, personal_delta, zilla_delta, created_at
       FROM matches
       ORDER BY id DESC`
    );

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

    const tcBuckets: Record<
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
    > = {
      "1+0": { id: "1+0", label: "1+0", modeName: TIME_CONTROLS["1+0"].modeName, matches: 0, matchesToday: 0, humanMatches: 0, queueMatches: 0, friendMatches: 0, aiMatches: 0, playSeconds: 0, movesSum: 0 },
      "3+0": { id: "3+0", label: "3+0", modeName: TIME_CONTROLS["3+0"].modeName, matches: 0, matchesToday: 0, humanMatches: 0, queueMatches: 0, friendMatches: 0, aiMatches: 0, playSeconds: 0, movesSum: 0 },
      "5+0": { id: "5+0", label: "5+0", modeName: TIME_CONTROLS["5+0"].modeName, matches: 0, matchesToday: 0, humanMatches: 0, queueMatches: 0, friendMatches: 0, aiMatches: 0, playSeconds: 0, movesSum: 0 },
      "10+0": { id: "10+0", label: "10+0", modeName: TIME_CONTROLS["10+0"].modeName, matches: 0, matchesToday: 0, humanMatches: 0, queueMatches: 0, friendMatches: 0, aiMatches: 0, playSeconds: 0, movesSum: 0 },
    };

    const districtMatchStats = new Map<string, { playSeconds: number; humanGames: number; aiGames: number }>();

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
    const friendPlayers = new Set<string>();

    let queueMatches = 0;
    let queueMatchesToday = 0;
    let queuePlaySeconds = 0;
    let queueMovesSum = 0;
    const queueOutcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };
    const queuePlayers = new Set<string>();

    let aiMatches = 0;
    let aiMatchesToday = 0;
    let aiPlaySeconds = 0;
    let aiMovesSum = 0;
    let aiHumanWins = 0;
    let aiHumanLosses = 0;
    let aiHumanDraws = 0;
    const aiOutcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };
    const aiPlayers = new Set<string>();
    const randomAllPlayers = new Set<string>();

    const playerModeCounts = new Map<
      string,
      { friendGames: number; randomHumanGames: number; aiGames: number }
    >();
    const addPlayerModeCount = (pid: string, mode: "friend" | "queue" | "ai") => {
      if (!pid) return;
      const cur = playerModeCounts.get(pid) ?? { friendGames: 0, randomHumanGames: 0, aiGames: 0 };
      if (mode === "friend") cur.friendGames += 1;
      else if (mode === "queue") cur.randomHumanGames += 1;
      else cur.aiGames += 1;
      playerModeCounts.set(pid, cur);
    };

    const outcomes: OutcomeCounters = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };
    const outcomeMoves = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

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
    const recentMatchesList: FormattedMatch[] = [];
    const recentFriendMatchesList: FormattedMatch[] = [];
    const recentQueueMatchesList: FormattedMatch[] = [];

    for (const m of matchRows) {
      const created = new Date(m.created_at);
      const parts = getDhakaParts(created);
      const isToday = parts.dateStr === todayBst;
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

      const pId = String(m.player_id || "");
      const oppNameRaw = String(m.opponent_name || "");
      const oppKey = !isAI
        ? (m.opponent_id
            ? String(m.opponent_id)
            : usernameToPlayerId.get(oppNameRaw.trim().toLowerCase()) || `name:${oppNameRaw.trim().toLowerCase()}`)
        : "";
      const resolvedOppPlayerId = !isAI
        ? (m.opponent_id
            ? String(m.opponent_id)
            : usernameToPlayerId.get(oppNameRaw.trim().toLowerCase()) || "")
        : "";

      const tc = normalizeTimeControl(m.time_control);
      const moves = Math.max(0, Number(m.moves_count ?? 0));
      const reason = String(m.reason || "");
      const lowerReason = reason.toLowerCase();
      const durationSec = estimateMatchDurationSec(tc, moves, reason);

      if (isToday) {
        matchesToday += 1;
        todayPlaySeconds += durationSec;
      }
      totalPlaySeconds += durationSec;
      totalMoves += moves;

      // Time control bucket
      const tb = tcBuckets[tc];
      tb.matches += 1;
      if (isToday) tb.matchesToday += 1;
      if (matchMode === "ai") tb.aiMatches += 1;
      else if (matchMode === "friend") {
        tb.humanMatches += 1;
        tb.friendMatches += 1;
      } else {
        tb.humanMatches += 1;
        tb.queueMatches += 1;
      }
      tb.playSeconds += durationSec;
      tb.movesSum += moves;

      // Outcome classification
      let outcomeKey: keyof OutcomeCounters = "other";
      if (m.outcome === "draw") outcomeKey = "draw";
      else if (lowerReason.includes("checkmate")) outcomeKey = "checkmate";
      else if (lowerReason.includes("resign")) outcomeKey = "resign";
      else if (lowerReason.includes("timeout") || lowerReason.includes("flag")) outcomeKey = "timeout";
      outcomes[outcomeKey] += 1;
      outcomeMoves[outcomeKey] += moves;

      // Per-mode stats & unique player sets
      if (matchMode === "ai") {
        aiMatches += 1;
        if (isToday) aiMatchesToday += 1;
        aiPlaySeconds += durationSec;
        aiMovesSum += moves;
        aiOutcomes[outcomeKey] += 1;
        if (m.outcome === "win") aiHumanWins += 1;
        else if (m.outcome === "loss") aiHumanLosses += 1;
        else aiHumanDraws += 1;
        if (pId) {
          aiPlayers.add(pId);
          randomAllPlayers.add(pId);
          addPlayerModeCount(pId, "ai");
        }
      } else {
        humanMatches += 1;
        if (isToday) humanMatchesToday += 1;
        humanPlaySeconds += durationSec;
        humanMovesSum += moves;
        humanOutcomes[outcomeKey] += 1;

        if (matchMode === "friend") {
          friendMatches += 1;
          if (isToday) friendMatchesToday += 1;
          friendPlaySeconds += durationSec;
          friendMovesSum += moves;
          friendOutcomes[outcomeKey] += 1;
          if (pId) {
            friendPlayers.add(pId);
            addPlayerModeCount(pId, "friend");
          }
          if (oppKey) friendPlayers.add(oppKey);
          if (resolvedOppPlayerId && resolvedOppPlayerId !== pId) {
            addPlayerModeCount(resolvedOppPlayerId, "friend");
          }
        } else {
          queueMatches += 1;
          if (isToday) queueMatchesToday += 1;
          queuePlaySeconds += durationSec;
          queueMovesSum += moves;
          queueOutcomes[outcomeKey] += 1;
          if (pId) {
            queuePlayers.add(pId);
            randomAllPlayers.add(pId);
            addPlayerModeCount(pId, "queue");
          }
          if (oppKey) {
            queuePlayers.add(oppKey);
            randomAllPlayers.add(oppKey);
          }
          if (resolvedOppPlayerId && resolvedOppPlayerId !== pId) {
            addPlayerModeCount(resolvedOppPlayerId, "queue");
          }
        }
      }

      // Timing buckets
      hourly[parts.hour].matches += 1;
      hourly[parts.hour].playSeconds += durationSec;
      if (matchMode === "ai") hourly[parts.hour].aiMatches += 1;
      else if (matchMode === "friend") {
        hourly[parts.hour].humanMatches += 1;
        hourly[parts.hour].friendMatches += 1;
      } else {
        hourly[parts.hour].humanMatches += 1;
        hourly[parts.hour].queueMatches += 1;
      }

      const tod = timeOfDay[getTimeOfDayBucketIdx(parts.hour)];
      tod.matches += 1;
      tod.playSeconds += durationSec;

      weekday[parts.dayIdx].matches += 1;
      weekday[parts.dayIdx].playSeconds += durationSec;

      const dBucket = dailyMap.get(parts.dateStr);
      if (dBucket) {
        dBucket.matches += 1;
        dBucket.playSeconds += durationSec;
        if (matchMode === "friend") dBucket.friendMatches += 1;
        else if (matchMode === "queue") dBucket.queueMatches += 1;
        else dBucket.aiMatches += 1;
      }

      // Collect recent match slices
      const needGeneral = recentMatchesList.length < 100;
      const needFriend = matchMode === "friend" && recentFriendMatchesList.length < 50;
      const needQueue = matchMode === "queue" && recentQueueMatchesList.length < 50;
      if (needGeneral || needFriend || needQueue) {
        const oppZillaId = String(m.opponent_zilla_id || "");
        const opponentZilla = isAI || !DISTRICT_MAP[oppZillaId] ? null : DISTRICT_MAP[oppZillaId].name;
        const formatted: FormattedMatch = {
          id: Number(m.id),
          roomId: rawRoomId || null,
          matchMode,
          playerName: String(m.player_name),
          playerZilla: getDistrictById(String(m.player_zilla_id)).name,
          opponentName: oppNameRaw,
          opponentZilla,
          isAI,
          timeControl: String(m.time_control),
          outcome: String(m.outcome),
          reason,
          movesCount: moves,
          personalDelta: Number(m.personal_delta ?? 0),
          zillaDelta: Number(m.zilla_delta ?? 0),
          createdAt: created.toISOString(),
        };
        if (needGeneral) recentMatchesList.push(formatted);
        if (needFriend) recentFriendMatchesList.push(formatted);
        if (needQueue) recentQueueMatchesList.push(formatted);
      }

      // Per-district playtime & PvP/AI game counts
      const pZid = String(m.player_zilla_id || "");
      if (DISTRICT_MAP[pZid]) {
        const ds = districtMatchStats.get(pZid) ?? { playSeconds: 0, humanGames: 0, aiGames: 0 };
        ds.playSeconds += durationSec;
        if (isAI) ds.aiGames += 1;
        else ds.humanGames += 1;
        districtMatchStats.set(pZid, ds);
      }
      const oZid = String(m.opponent_zilla_id || "");
      if (!isAI && DISTRICT_MAP[oZid] && oZid !== pZid) {
        const ods = districtMatchStats.get(oZid) ?? { playSeconds: 0, humanGames: 0, aiGames: 0 };
        ods.playSeconds += durationSec;
        ods.humanGames += 1;
        districtMatchStats.set(oZid, ods);
      }
    }

    const totalMatches = matchRows.length;
    const bulletMatches = tcBuckets["1+0"].matches;
    const blitzMatches = tcBuckets["3+0"].matches + tcBuckets["5+0"].matches;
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

    return NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Dhaka (BST, UTC+6)",
      feedbackSummary,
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
          uniquePlayers: friendPlayers.size,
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
          uniquePlayers: queuePlayers.size,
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
          uniquePlayers: aiPlayers.size,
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
          uniquePlayers: randomAllPlayers.size,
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
