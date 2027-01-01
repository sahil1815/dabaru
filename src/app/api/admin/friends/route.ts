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

function resolveOnlineStatus(onlineFlag: number, playingFlag: number): "online" | "playing" | "offline" {
  if (Number(playingFlag) > 0) return "playing";
  if (Number(onlineFlag) > 0) return "online";
  return "offline";
}

function escapeLike(input: string): string {
  return input.replace(/[%_\\]/g, "\\$&");
}

function toDateKey(val: unknown): string {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val ?? "").slice(0, 10);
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
    const rawView = (searchParams.get("view") || "events").toLowerCase();
    const view: "events" | "relationships" = rawView === "relationships" ? "relationships" : "events";
    const rawType = (searchParams.get("type") || "all").toLowerCase();
    const q = (searchParams.get("q") || "").trim().slice(0, 40);
    const rawPage = Number(searchParams.get("page") || 1);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const todayBst = getDhakaDateString();

    // 1. Event totals & time windows from friend_events
    const [evRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN event_type = 'request_sent' THEN 1 ELSE 0 END) AS total_requests_sent,
         SUM(CASE WHEN event_type = 'request_sent' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS requests_sent_today,
         SUM(CASE WHEN event_type = 'request_sent' AND created_at >= (NOW() - INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS requests_sent_7d,
         COUNT(DISTINCT CASE WHEN event_type = 'request_sent' THEN actor_id END) AS unique_senders,
         COUNT(DISTINCT CASE WHEN event_type = 'request_sent' THEN target_id END) AS unique_receivers,
         SUM(CASE WHEN event_type = 'request_accepted' THEN 1 ELSE 0 END) AS total_accepted,
         SUM(CASE WHEN event_type = 'request_accepted' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS accepted_today,
         SUM(CASE WHEN event_type = 'request_declined' THEN 1 ELSE 0 END) AS total_declined,
         SUM(CASE WHEN event_type = 'request_declined' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS declined_today,
         SUM(CASE WHEN event_type = 'request_cancelled' THEN 1 ELSE 0 END) AS total_cancelled,
         SUM(CASE WHEN event_type = 'request_cancelled' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS cancelled_today,
         SUM(CASE WHEN event_type = 'friend_removed' THEN 1 ELSE 0 END) AS total_removed,
         SUM(CASE WHEN event_type = 'friend_removed' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS removed_today,
         SUM(CASE WHEN event_type = 'player_blocked' THEN 1 ELSE 0 END) AS total_blocked,
         SUM(CASE WHEN event_type = 'player_blocked' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS blocked_today,
         SUM(CASE WHEN event_type = 'direct_challenge_sent' THEN 1 ELSE 0 END) AS dc_sent,
         SUM(CASE WHEN event_type = 'direct_challenge_sent' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS dc_sent_today,
         SUM(CASE WHEN event_type = 'direct_challenge_joined' THEN 1 ELSE 0 END) AS dc_joined,
         SUM(CASE WHEN event_type = 'direct_challenge_joined' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS dc_joined_today,
         SUM(CASE WHEN event_type = 'direct_challenge_dismissed' THEN 1 ELSE 0 END) AS dc_dismissed,
         SUM(CASE WHEN event_type = 'direct_challenge_dismissed' AND DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS dc_dismissed_today
       FROM friend_events`,
      [todayBst, todayBst, todayBst, todayBst, todayBst, todayBst, todayBst, todayBst, todayBst]
    );
    const ev = evRows[0] ?? {};

    const totalRequestsSent = Number(ev.total_requests_sent ?? 0);
    const totalAccepted = Number(ev.total_accepted ?? 0);
    const totalDeclined = Number(ev.total_declined ?? 0);
    const totalCancelled = Number(ev.total_cancelled ?? 0);
    const resolvedDecisions = totalAccepted + totalDeclined;

    const dcSent = Number(ev.dc_sent ?? 0);
    const dcJoined = Number(ev.dc_joined ?? 0);
    const dcDismissed = Number(ev.dc_dismissed ?? 0);

    // 2. Live state from friendships
    const [fsRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_now,
         SUM(CASE WHEN status = 'pending' AND created_at < (NOW() - INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS stale_pending_7d,
         MIN(CASE WHEN status = 'pending' THEN created_at ELSE NULL END) AS oldest_pending_at,
         SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS active_friendships,
         SUM(CASE WHEN status = 'blocked' THEN 1 ELSE 0 END) AS active_blocks,
         AVG(CASE WHEN status = 'accepted' AND updated_at > created_at THEN TIMESTAMPDIFF(SECOND, created_at, updated_at) ELSE NULL END) AS avg_response_sec
       FROM friendships`
    );
    const fs = fsRows[0] ?? {};
    const pendingNow = Number(fs.pending_now ?? 0);
    const activeFriendships = Number(fs.active_friendships ?? 0);
    const activeBlocks = Number(fs.active_blocks ?? 0);
    const avgResponseSec =
      fs.avg_response_sec !== null && fs.avg_response_sec !== undefined
        ? Math.max(0, Math.round(Number(fs.avg_response_sec)))
        : null;

    // 3. Registered users, network adoption, and live online friends
    const [regRows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS registered_users FROM players WHERE is_registered = 1"
    );
    const registeredUsers = Number(regRows[0]?.registered_users ?? 0);

    const [connectedRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS players_with_friends
       FROM (
         SELECT requester_id AS pid FROM friendships WHERE status = 'accepted'
         UNION
         SELECT addressee_id AS pid FROM friendships WHERE status = 'accepted'
       ) u`
    );
    const playersWithFriends = Number(connectedRows[0]?.players_with_friends ?? 0);
    const avgFriendsPerConnected =
      playersWithFriends > 0
        ? Math.round(((activeFriendships * 2) / playersWithFriends) * 10) / 10
        : 0;

    const [onlineConnectedRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT s.player_id) AS online_connected
       FROM active_sessions s
       INNER JOIN (
         SELECT requester_id AS pid FROM friendships WHERE status = 'accepted'
         UNION
         SELECT addressee_id AS pid FROM friendships WHERE status = 'accepted'
       ) u ON u.pid = s.player_id
       WHERE s.last_seen >= (NOW() - INTERVAL 90 SECOND)`
    );
    const onlineConnectedPlayers = Number(onlineConnectedRows[0]?.online_connected ?? 0);

    const [bothOnlineRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS both_online_pairs
       FROM friendships f
       WHERE f.status = 'accepted'
         AND EXISTS (
           SELECT 1 FROM active_sessions s1
           WHERE s1.player_id = f.requester_id
             AND s1.last_seen >= (NOW() - INTERVAL 90 SECOND)
         )
         AND EXISTS (
           SELECT 1 FROM active_sessions s2
           WHERE s2.player_id = f.addressee_id
             AND s2.last_seen >= (NOW() - INTERVAL 90 SECOND)
         )`
    );
    const bothOnlinePairs = Number(bothOnlineRows[0]?.both_online_pairs ?? 0);

    // 4. Live direct challenge invites waiting & total friend matches
    const [waitRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS waiting_now
       FROM live_rooms
       WHERE target_player_id IS NOT NULL
         AND status = 'waiting'
         AND updated_at >= (NOW() - INTERVAL 10 MINUTE)`
    );
    const waitingNow = Number(waitRows[0]?.waiting_now ?? 0);

    const [fmRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_friend_matches,
         SUM(CASE WHEN DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) = ? THEN 1 ELSE 0 END) AS friend_matches_today
       FROM matches
       WHERE match_mode = 'friend'`,
      [todayBst]
    );
    const friendMatchesTotal = Number(fmRows[0]?.total_friend_matches ?? 0);
    const friendMatchesToday = Number(fmRows[0]?.friend_matches_today ?? 0);

    // 5. Request sources breakdown
    const [srcRows] = await pool.query<RowDataPacket[]>(
      `SELECT COALESCE(NULLIF(source, ''), 'other') AS src_key, COUNT(*) AS cnt
       FROM friend_events
       WHERE event_type = 'request_sent'
       GROUP BY src_key`
    );
    const sourceCounts = {
      post_game: 0,
      top_players: 0,
      friends_modal: 0,
      legacy: 0,
      other: 0,
    };
    for (const r of srcRows) {
      const key = String(r.src_key || "other");
      const cnt = Number(r.cnt ?? 0);
      if (key === "post_game" || key === "top_players" || key === "friends_modal" || key === "legacy") {
        sourceCounts[key] += cnt;
      } else {
        sourceCounts.other += cnt;
      }
    }
    const sourcesTotal =
      sourceCounts.post_game +
      sourceCounts.top_players +
      sourceCounts.friends_modal +
      sourceCounts.legacy +
      sourceCounts.other;

    const sources = {
      post_game: { count: sourceCounts.post_game, sharePct: pct(sourceCounts.post_game, sourcesTotal) },
      top_players: { count: sourceCounts.top_players, sharePct: pct(sourceCounts.top_players, sourcesTotal) },
      friends_modal: { count: sourceCounts.friends_modal, sharePct: pct(sourceCounts.friends_modal, sourcesTotal) },
      legacy: { count: sourceCounts.legacy, sharePct: pct(sourceCounts.legacy, sourcesTotal) },
      other: { count: sourceCounts.other, sharePct: pct(sourceCounts.other, sourcesTotal) },
      total: sourcesTotal,
    };

    // 6. 7-day daily trend (BST)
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
          sent: 0,
          accepted: 0,
          declined: 0,
          cancelled: 0,
          directChallenges: 0,
        },
      ])
    );
    const [dailyRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         DATE(DATE_ADD(created_at, INTERVAL 6 HOUR)) AS bst_date,
         SUM(CASE WHEN event_type = 'request_sent' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN event_type = 'request_accepted' THEN 1 ELSE 0 END) AS accepted,
         SUM(CASE WHEN event_type = 'request_declined' THEN 1 ELSE 0 END) AS declined,
         SUM(CASE WHEN event_type = 'request_cancelled' THEN 1 ELSE 0 END) AS cancelled,
         SUM(CASE WHEN event_type = 'direct_challenge_sent' THEN 1 ELSE 0 END) AS direct_challenges
       FROM friend_events
       WHERE created_at >= (NOW() - INTERVAL 8 DAY)
       GROUP BY bst_date`
    );
    for (const r of dailyRows) {
      const ds = toDateKey(r.bst_date);
      const bucket = trendMap.get(ds);
      if (!bucket) continue;
      bucket.sent = Number(r.sent ?? 0);
      bucket.accepted = Number(r.accepted ?? 0);
      bucket.declined = Number(r.declined ?? 0);
      bucket.cancelled = Number(r.cancelled ?? 0);
      bucket.directChallenges = Number(r.direct_challenges ?? 0);
    }

    // 7. Most connected players (Top 10 by accepted friend count)
    const [mostConnRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         p.id AS player_id,
         p.nickname,
         p.zilla_id,
         p.personal_elo,
         COUNT(DISTINCT CASE WHEN f.status = 'accepted' THEN f.id END) AS accepted_friends,
         COUNT(DISTINCT CASE WHEN f.status = 'pending' AND f.addressee_id = p.id THEN f.id END) AS pending_incoming,
         COUNT(DISTINCT CASE WHEN f.status = 'pending' AND f.requester_id = p.id THEN f.id END) AS pending_outgoing,
         COALESCE(MAX(dc.dc_cnt), 0) AS dc_sent,
         MAX(CASE WHEN s.last_seen >= (NOW() - INTERVAL 90 SECOND) THEN 1 ELSE 0 END) AS online_flag,
         MAX(CASE WHEN s.last_seen >= (NOW() - INTERVAL 90 SECOND) AND s.activity = 'playing' THEN 1 ELSE 0 END) AS playing_flag
       FROM players p
       INNER JOIN friendships f
         ON f.status IN ('accepted', 'pending')
        AND (f.requester_id = p.id OR f.addressee_id = p.id)
       LEFT JOIN (
         SELECT actor_id, COUNT(*) AS dc_cnt
         FROM friend_events
         WHERE event_type = 'direct_challenge_sent'
         GROUP BY actor_id
       ) dc ON dc.actor_id = p.id
       LEFT JOIN active_sessions s
         ON s.player_id = p.id
        AND s.last_seen >= (NOW() - INTERVAL 90 SECOND)
       GROUP BY p.id, p.nickname, p.zilla_id, p.personal_elo
       HAVING accepted_friends > 0 OR pending_incoming > 0 OR pending_outgoing > 0
       ORDER BY accepted_friends DESC, pending_incoming DESC, p.personal_elo DESC
       LIMIT 10`
    );
    const mostConnected = mostConnRows.map((r) => ({
      playerId: String(r.player_id),
      nickname: String(r.nickname || "Player"),
      zillaId: String(r.zilla_id || "dhaka"),
      zillaName: resolveZillaName(r.zilla_id) || "Dhaka",
      personalElo: Number(r.personal_elo ?? 1200),
      acceptedFriends: Number(r.accepted_friends ?? 0),
      pendingIncoming: Number(r.pending_incoming ?? 0),
      pendingOutgoing: Number(r.pending_outgoing ?? 0),
      directChallengesSent: Number(r.dc_sent ?? 0),
      onlineStatus: resolveOnlineStatus(Number(r.online_flag ?? 0), Number(r.playing_flag ?? 0)),
    }));

    // 8. Top requesters & moderation watchlist (Top 10 by request_sent)
    const [watchRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         p.id AS player_id,
         p.nickname,
         p.zilla_id,
         SUM(CASE WHEN fe.event_type = 'request_sent' THEN 1 ELSE 0 END) AS sent,
         SUM(CASE WHEN fe.event_type = 'request_cancelled' THEN 1 ELSE 0 END) AS cancelled,
         COALESCE(MAX(acc.acc_cnt), 0) AS accepted_out,
         COALESCE(MAX(dec_tbl.dec_cnt), 0) AS declined_out,
         COALESCE(MAX(pend.pend_cnt), 0) AS pending_now,
         COALESCE(MAX(blk.blk_cnt), 0) AS blocks_received
       FROM friend_events fe
       INNER JOIN players p ON p.id = fe.actor_id
       LEFT JOIN (
         SELECT target_id AS pid, COUNT(*) AS acc_cnt
         FROM friend_events
         WHERE event_type = 'request_accepted'
         GROUP BY target_id
       ) acc ON acc.pid = p.id
       LEFT JOIN (
         SELECT target_id AS pid, COUNT(*) AS dec_cnt
         FROM friend_events
         WHERE event_type = 'request_declined'
         GROUP BY target_id
       ) dec_tbl ON dec_tbl.pid = p.id
       LEFT JOIN (
         SELECT requester_id AS pid, COUNT(*) AS pend_cnt
         FROM friendships
         WHERE status = 'pending'
         GROUP BY requester_id
       ) pend ON pend.pid = p.id
       LEFT JOIN (
         SELECT addressee_id AS pid, COUNT(*) AS blk_cnt
         FROM friendships
         WHERE status = 'blocked'
         GROUP BY addressee_id
       ) blk ON blk.pid = p.id
       WHERE fe.event_type IN ('request_sent', 'request_cancelled')
       GROUP BY p.id, p.nickname, p.zilla_id
       HAVING sent > 0
       ORDER BY sent DESC, blocks_received DESC, declined_out DESC
       LIMIT 10`
    );
    const requestWatchlist = watchRows.map((r) => {
      const sent = Number(r.sent ?? 0);
      const accepted = Number(r.accepted_out ?? 0);
      const declined = Number(r.declined_out ?? 0);
      const cancelled = Number(r.cancelled ?? 0);
      const pending = Number(r.pending_now ?? 0);
      const blocksReceived = Number(r.blocks_received ?? 0);
      const decided = accepted + declined;
      const acceptRatePct = pct(accepted, decided);
      const flagged =
        blocksReceived >= 2 || (sent >= 5 && declined >= 3 && acceptRatePct < 25);
      return {
        playerId: String(r.player_id),
        nickname: String(r.nickname || "Player"),
        zillaId: String(r.zilla_id || "dhaka"),
        zillaName: resolveZillaName(r.zilla_id) || "Dhaka",
        sent,
        accepted,
        declined,
        cancelled,
        pendingNow: pending,
        blocksReceived,
        acceptRatePct,
        flagged,
      };
    });

    // 9. Paginated Activity Log (friend_events)
    const evWhere: string[] = [];
    const evParams: Array<string | number> = [];
    if (view === "events") {
      const validTypes = new Set([
        "request_sent",
        "request_accepted",
        "request_declined",
        "request_cancelled",
        "friend_removed",
        "player_blocked",
      ]);
      if (rawType === "direct_challenges") {
        evWhere.push(
          "fe.event_type IN ('direct_challenge_sent','direct_challenge_joined','direct_challenge_dismissed')"
        );
      } else if (validTypes.has(rawType)) {
        evWhere.push("fe.event_type = ?");
        evParams.push(rawType);
      }
      if (q) {
        const like = `%${escapeLike(q)}%`;
        evWhere.push("(pa.nickname LIKE ? OR pt.nickname LIKE ? OR fe.room_id LIKE ?)");
        evParams.push(like, like, like);
      }
    }
    const evWhereSql = evWhere.length > 0 ? `WHERE ${evWhere.join(" AND ")}` : "";
    const [evCntRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM friend_events fe
       LEFT JOIN players pa ON pa.id = fe.actor_id
       LEFT JOIN players pt ON pt.id = fe.target_id
       ${evWhereSql}`,
      evParams
    );
    const evTotal = Number(evCntRows[0]?.cnt ?? 0);
    const evTotalPages = Math.max(1, Math.ceil(evTotal / PAGE_SIZE));
    const evPage = view === "events" ? Math.min(page, evTotalPages) : 1;
    const evOffset = (evPage - 1) * PAGE_SIZE;

    const [eventRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         fe.id,
         fe.event_type,
         fe.actor_id,
         pa.nickname AS actor_name,
         pa.zilla_id AS actor_zilla,
         fe.target_id,
         pt.nickname AS target_name,
         pt.zilla_id AS target_zilla,
         fe.source,
         fe.room_id,
         fe.time_control,
         fe.created_at
       FROM friend_events fe
       LEFT JOIN players pa ON pa.id = fe.actor_id
       LEFT JOIN players pt ON pt.id = fe.target_id
       ${evWhereSql}
       ORDER BY fe.id DESC
       LIMIT ? OFFSET ?`,
      [...evParams, PAGE_SIZE, evOffset]
    );
    const events = eventRows.map((r) => ({
      id: Number(r.id),
      eventType: String(r.event_type),
      actorId: String(r.actor_id),
      actorName: r.actor_name ? String(r.actor_name) : "Deleted Player",
      actorZilla: resolveZillaName(r.actor_zilla),
      targetId: String(r.target_id),
      targetName: r.target_name ? String(r.target_name) : "Deleted Player",
      targetZilla: resolveZillaName(r.target_zilla),
      source: r.source ? String(r.source) : null,
      roomId: r.room_id ? String(r.room_id) : null,
      timeControl: r.time_control ? String(r.time_control) : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));

    // 10. Paginated Live Relationships (friendships)
    const relWhere: string[] = [];
    const relParams: Array<string | number> = [];
    if (view === "relationships") {
      if (rawType === "pending" || rawType === "accepted" || rawType === "blocked") {
        relWhere.push("f.status = ?");
        relParams.push(rawType);
      }
      if (q) {
        const like = `%${escapeLike(q)}%`;
        relWhere.push("(pr.nickname LIKE ? OR pa.nickname LIKE ?)");
        relParams.push(like, like);
      }
    }
    const relWhereSql = relWhere.length > 0 ? `WHERE ${relWhere.join(" AND ")}` : "";
    const [relCntRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM friendships f
       LEFT JOIN players pr ON pr.id = f.requester_id
       LEFT JOIN players pa ON pa.id = f.addressee_id
       ${relWhereSql}`,
      relParams
    );
    const relTotal = Number(relCntRows[0]?.cnt ?? 0);
    const relTotalPages = Math.max(1, Math.ceil(relTotal / PAGE_SIZE));
    const relPage = view === "relationships" ? Math.min(page, relTotalPages) : 1;
    const relOffset = (relPage - 1) * PAGE_SIZE;

    const [relRows] = await pool.query<RowDataPacket[]>(
      `SELECT
         f.id,
         f.status,
         f.requester_id,
         pr.nickname AS requester_name,
         pr.zilla_id AS requester_zilla,
         pr.personal_elo AS requester_elo,
         f.addressee_id,
         pa.nickname AS addressee_name,
         pa.zilla_id AS addressee_zilla,
         pa.personal_elo AS addressee_elo,
         f.created_at,
         f.updated_at,
         MAX(CASE WHEN sr.last_seen >= (NOW() - INTERVAL 90 SECOND) THEN 1 ELSE 0 END) AS req_online,
         MAX(CASE WHEN sr.last_seen >= (NOW() - INTERVAL 90 SECOND) AND sr.activity = 'playing' THEN 1 ELSE 0 END) AS req_playing,
         MAX(CASE WHEN sa.last_seen >= (NOW() - INTERVAL 90 SECOND) THEN 1 ELSE 0 END) AS add_online,
         MAX(CASE WHEN sa.last_seen >= (NOW() - INTERVAL 90 SECOND) AND sa.activity = 'playing' THEN 1 ELSE 0 END) AS add_playing
       FROM friendships f
       LEFT JOIN players pr ON pr.id = f.requester_id
       LEFT JOIN players pa ON pa.id = f.addressee_id
       LEFT JOIN active_sessions sr
         ON sr.player_id = f.requester_id
        AND sr.last_seen >= (NOW() - INTERVAL 90 SECOND)
       LEFT JOIN active_sessions sa
         ON sa.player_id = f.addressee_id
        AND sa.last_seen >= (NOW() - INTERVAL 90 SECOND)
       ${relWhereSql}
       GROUP BY
         f.id, f.status, f.requester_id, pr.nickname, pr.zilla_id, pr.personal_elo,
         f.addressee_id, pa.nickname, pa.zilla_id, pa.personal_elo, f.created_at, f.updated_at
       ORDER BY f.updated_at DESC, f.id DESC
       LIMIT ? OFFSET ?`,
      [...relParams, PAGE_SIZE, relOffset]
    );
    const relationships = relRows.map((r) => ({
      id: Number(r.id),
      status: String(r.status) as "pending" | "accepted" | "blocked",
      requesterId: String(r.requester_id),
      requesterName: r.requester_name ? String(r.requester_name) : "Deleted Player",
      requesterZilla: resolveZillaName(r.requester_zilla),
      requesterElo: Number(r.requester_elo ?? 1200),
      requesterOnline: resolveOnlineStatus(Number(r.req_online ?? 0), Number(r.req_playing ?? 0)),
      addresseeId: String(r.addressee_id),
      addresseeName: r.addressee_name ? String(r.addressee_name) : "Deleted Player",
      addresseeZilla: resolveZillaName(r.addressee_zilla),
      addresseeElo: Number(r.addressee_elo ?? 1200),
      addresseeOnline: resolveOnlineStatus(Number(r.add_online ?? 0), Number(r.add_playing ?? 0)),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));

    const res = NextResponse.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      timezone: "Asia/Dhaka (BST, UTC+6)",
      summary: {
        totalRequestsSent,
        requestsSentToday: Number(ev.requests_sent_today ?? 0),
        requestsSent7d: Number(ev.requests_sent_7d ?? 0),
        uniqueSenders: Number(ev.unique_senders ?? 0),
        uniqueReceivers: Number(ev.unique_receivers ?? 0),
        totalAccepted,
        acceptedToday: Number(ev.accepted_today ?? 0),
        totalDeclined,
        declinedToday: Number(ev.declined_today ?? 0),
        totalCancelled,
        cancelledToday: Number(ev.cancelled_today ?? 0),
        totalRemoved: Number(ev.total_removed ?? 0),
        removedToday: Number(ev.removed_today ?? 0),
        totalBlocked: Number(ev.total_blocked ?? 0),
        blockedToday: Number(ev.blocked_today ?? 0),
        pendingNow,
        stalePending7d: Number(fs.stale_pending_7d ?? 0),
        oldestPendingAt: fs.oldest_pending_at ? new Date(fs.oldest_pending_at).toISOString() : null,
        activeFriendships,
        activeBlocks,
        acceptanceRatePct: pct(totalAccepted, resolvedDecisions),
        overallAcceptRatePct: pct(totalAccepted, totalRequestsSent),
        rejectionRatePct: pct(totalDeclined, resolvedDecisions),
        cancelRatePct: pct(totalCancelled, totalRequestsSent),
        avgResponseSec,
        registeredUsers,
        playersWithFriends,
        socialAdoptionPct: pct(playersWithFriends, registeredUsers),
        avgFriendsPerConnected,
        onlineConnectedPlayers,
        bothOnlinePairs,
      },
      sources,
      directChallenges: {
        sent: dcSent,
        sentToday: Number(ev.dc_sent_today ?? 0),
        joined: dcJoined,
        joinedToday: Number(ev.dc_joined_today ?? 0),
        dismissed: dcDismissed,
        dismissedToday: Number(ev.dc_dismissed_today ?? 0),
        joinRatePct: pct(dcJoined, dcSent),
        waitingNow,
        friendMatchesTotal,
        friendMatchesToday,
      },
      dailyTrend: Array.from(trendMap.values()),
      mostConnected,
      requestWatchlist,
      events,
      eventsPagination: {
        page: evPage,
        pageSize: PAGE_SIZE,
        total: evTotal,
        totalPages: evTotalPages,
      },
      relationships,
      relationshipsPagination: {
        page: relPage,
        pageSize: PAGE_SIZE,
        total: relTotal,
        totalPages: relTotalPages,
      },
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err) {
    console.error("[/api/admin/friends] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to load friends analytics" },
      { status: 500 }
    );
  }
}
