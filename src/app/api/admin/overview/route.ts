import { NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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

export async function GET() {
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

    // 1. Live active sessions
    const [activeRows] = await pool.query<RowDataPacket[]>(
      `SELECT session_id, zilla_id, player_id, activity, last_seen
       FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 60 SECOND)`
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
         SUM(CASE WHEN status = 'waiting' AND mode = 'friend' AND updated_at >= (NOW() - INTERVAL 30 MINUTE) THEN 1 ELSE 0 END) AS waiting_friend
       FROM live_rooms`
    );

    // 3. Players metrics + recent 200 directory
    const [pStatsRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN is_registered = 1 THEN 1 ELSE 0 END) AS registered_users,
         SUM(CASE WHEN is_registered = 0 THEN 1 ELSE 0 END) AS guest_users,
         SUM(CASE WHEN (wins + losses + draws) > 0 THEN 1 ELSE 0 END) AS played_at_least_one
       FROM players`
    );

    const [playerRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, nickname, email, is_registered, zilla_id, personal_elo,
              wins, losses, draws, win_streak, best_streak, created_at, last_seen
       FROM players
       ORDER BY COALESCE(last_seen, created_at) DESC
       LIMIT 200`
    );

    // 4. All matches for accurate BST peak-time, 7-day trend & outcome breakdown
    const [matchRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, player_id, player_name, player_zilla_id, opponent_name, opponent_zilla_id,
              is_ai, time_control, outcome, reason, moves_count, personal_delta, zilla_delta, created_at
       FROM matches
       ORDER BY id DESC`
    );

    const hourly = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: formatHourLabel(hour),
      matches: 0,
      humanMatches: 0,
      aiMatches: 0,
    }));
    const weekday = Array.from({ length: 7 }, (_, idx) => ({
      dayIdx: idx,
      day: DAY_NAMES[idx],
      matches: 0,
    }));

    // Build last 7 BST date buckets
    const last7Dates: string[] = [];
    const nowBstMs = Date.now() + 6 * 3600 * 1000;
    for (let i = 6; i >= 0; i--) {
      last7Dates.push(new Date(nowBstMs - i * 86400 * 1000).toISOString().slice(0, 10));
    }
    const dailyMap = new Map(
      last7Dates.map((date) => [date, { date, label: date.slice(5), matches: 0, newUsers: 0 }])
    );

    let matchesToday = 0;
    let humanMatches = 0;
    let aiMatches = 0;
    let bulletMatches = 0;
    let blitzMatches = 0;
    let rapidMatches = 0;
    let totalMoves = 0;
    const outcomes = { checkmate: 0, resign: 0, timeout: 0, draw: 0, other: 0 };

    for (const m of matchRows) {
      const created = new Date(m.created_at);
      const parts = getDhakaParts(created);
      if (parts.dateStr === todayBst) matchesToday += 1;
      const isAI = Number(m.is_ai) === 1;
      if (isAI) aiMatches += 1;
      else humanMatches += 1;
      if (m.time_control === "10+0") rapidMatches += 1;
      else if (m.time_control === "3+0" || m.time_control === "5+0") blitzMatches += 1;
      else bulletMatches += 1;
      totalMoves += Number(m.moves_count ?? 0);

      hourly[parts.hour].matches += 1;
      if (isAI) hourly[parts.hour].aiMatches += 1;
      else hourly[parts.hour].humanMatches += 1;
      weekday[parts.dayIdx].matches += 1;

      const dBucket = dailyMap.get(parts.dateStr);
      if (dBucket) dBucket.matches += 1;

      const reason = String(m.reason || "").toLowerCase();
      if (m.outcome === "draw") outcomes.draw += 1;
      else if (reason.includes("checkmate")) outcomes.checkmate += 1;
      else if (reason.includes("resign")) outcomes.resign += 1;
      else if (reason.includes("timeout") || reason.includes("flag")) outcomes.timeout += 1;
      else outcomes.other += 1;
    }

    let newUsersToday = 0;
    for (const p of playerRows) {
      const parts = getDhakaParts(new Date(p.created_at));
      if (parts.dateStr === todayBst) newUsersToday += 1;
      const dBucket = dailyMap.get(parts.dateStr);
      if (dBucket) dBucket.newUsers += 1;
    }

    const peakHour = hourly.reduce(
      (best, cur) => (cur.matches > best.matches ? cur : best),
      hourly[0]
    );
    const peakDay = weekday.reduce(
      (best, cur) => (cur.matches > best.matches ? cur : best),
      weekday[0]
    );

    // 5. District intelligence
    const [districtRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, name, bn_name, code, elo, wins, losses, draws FROM districts"
    );
    const districts = districtRows.map((d) => {
      const wins = Number(d.wins);
      const losses = Number(d.losses);
      const draws = Number(d.draws);
      const totalGames = wins + losses + draws;
      return {
        id: String(d.id),
        name: String(d.name),
        bnName: String(d.bn_name),
        code: String(d.code),
        elo: Number(d.elo),
        wins,
        losses,
        draws,
        totalGames,
        winRate: totalGames > 0 ? Math.round((wins / totalGames) * 1000) / 10 : 0,
        online: onlineByZilla[String(d.id)] ?? 0,
      };
    });

    const districtsActivated = districts.filter((d) => d.totalGames > 0).length;
    const topActiveZillas = [...districts]
      .sort((a, b) => b.totalGames - a.totalGames || b.elo - a.elo)
      .slice(0, 10);
    const topEloZillas = [...districts]
      .sort((a, b) => b.elo - a.elo || b.wins - a.wins)
      .slice(0, 10);

    const pStats = pStatsRows[0] ?? {};
    const totalMatches = matchRows.length;

    return NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Dhaka (BST, UTC+6)",
      live: {
        onlineNow: activeRows.length,
        playingNow,
        searchingNow,
        lobbyNow,
        activeLiveRooms: Number(roomRows[0]?.playing_rooms ?? 0),
        waitingFriendRooms: Number(roomRows[0]?.waiting_friend ?? 0),
      },
      usersSummary: {
        totalUsers: Number(pStats.total_users ?? 0),
        registeredUsers: Number(pStats.registered_users ?? 0),
        guestUsers: Number(pStats.guest_users ?? 0),
        usersPlayedAtLeastOne: Number(pStats.played_at_least_one ?? 0),
        newUsersToday,
      },
      matchesSummary: {
        totalMatches,
        matchesToday,
        humanMatches,
        aiMatches,
        bulletMatches,
        blitzMatches,
        rapidMatches,
        avgMoves: totalMatches > 0 ? Math.round((totalMoves / totalMatches) * 10) / 10 : 0,
        outcomes,
        districtsActivated,
      },
      peak: {
        peakHour: peakHour.matches > 0 ? peakHour : null,
        peakDay: peakDay.matches > 0 ? peakDay : null,
        hourlyActivity: hourly,
        weekdayActivity: weekday,
        dailyTrend: Array.from(dailyMap.values()),
      },
      districts: {
        topActiveZillas,
        topEloZillas,
      },
      users: playerRows.map((p) => {
        const d = getDistrictById(String(p.zilla_id));
        const act = onlinePlayerMap.get(String(p.id)) ?? null;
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
          winStreak: Number(p.win_streak),
          bestStreak: Number(p.best_streak),
          online: Boolean(act),
          activity: act,
          createdAt: new Date(p.created_at).toISOString(),
          lastSeen: new Date(p.last_seen || p.created_at).toISOString(),
        };
      }),
      recentMatches: matchRows.slice(0, 40).map((m) => {
        const isAI = Number(m.is_ai) === 1;
        const oppZillaId = String(m.opponent_zilla_id || "");
        const opponentZilla = isAI || !DISTRICT_MAP[oppZillaId] ? null : DISTRICT_MAP[oppZillaId].name;
        return {
          id: Number(m.id),
          playerName: String(m.player_name),
          playerZilla: getDistrictById(String(m.player_zilla_id)).name,
          opponentName: String(m.opponent_name),
          opponentZilla,
          isAI,
          timeControl: String(m.time_control),
          outcome: String(m.outcome),
          reason: String(m.reason),
          movesCount: Number(m.moves_count ?? 0),
          personalDelta: Number(m.personal_delta ?? 0),
          zillaDelta: Number(m.zilla_delta ?? 0),
          createdAt: new Date(m.created_at).toISOString(),
        };
      }),
    });
  } catch (err) {
    console.error("[/api/admin/overview] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to load admin analytics" }, { status: 500 });
  }
}
