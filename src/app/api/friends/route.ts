import { NextRequest, NextResponse } from "next/server";
import { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { resolveAuthenticatedPlayer, toPublicPlayerId } from "@/lib/auth";
import { ensureSchema, getPool, hasPlayersTotalGamesColumn, isDbConfigured } from "@/lib/db";
import { logFriendEvent, normalizeFriendRequestSource } from "@/lib/friendEvents";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type FriendOnlineStatus = "online" | "playing" | "offline";

export interface FriendEntry {
  publicId: string;
  nickname: string;
  zillaId: string;
  personalElo: number;
  totalGames: number;
  onlineStatus: FriendOnlineStatus;
}

export interface FriendRequestEntry {
  requestId: number;
  publicId: string;
  nickname: string;
  zillaId: string;
  personalElo: number;
  totalGames: number;
  createdAt: string;
}

export interface FriendsListResponse {
  ok: boolean;
  dbConnected: boolean;
  authenticated: boolean;
  friends: FriendEntry[];
  incoming: FriendRequestEntry[];
  outgoing: FriendRequestEntry[];
  error?: string;
}

const MAX_ACCEPTED_FRIENDS = 100;
const MAX_OUTGOING_PENDING = 25;

interface FriendJoinRow extends RowDataPacket {
  friendship_id: number;
  requester_id: string;
  addressee_id: string;
  status: string;
  created_at: Date | string;
  other_id: string;
  nickname: string;
  zilla_id: string;
  personal_elo: number;
  wins: number;
  losses: number;
  draws: number;
  total_games?: number;
  is_banned?: number;
  online_flag: number;
  playing_flag: number;
}

function resolveOnlineStatus(onlineFlag: number, playingFlag: number): FriendOnlineStatus {
  if (Number(playingFlag) > 0) return "playing";
  if (Number(onlineFlag) > 0) return "online";
  return "offline";
}

function statusOrder(status: FriendOnlineStatus): number {
  if (status === "online") return 0;
  if (status === "playing") return 1;
  return 2;
}

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function handleGet() {
  if (!isDbConfigured()) {
    return jsonNoStore({
      ok: true,
      dbConnected: false,
      authenticated: false,
      friends: [],
      incoming: [],
      outgoing: [],
    } satisfies FriendsListResponse);
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const auth = await resolveAuthenticatedPlayer(pool);

    if (!auth.isAuthenticatedUser || !auth.playerId) {
      return jsonNoStore({
        ok: true,
        dbConnected: true,
        authenticated: false,
        friends: [],
        incoming: [],
        outgoing: [],
      } satisfies FriendsListResponse);
    }

    const me = auth.playerId;
    const totalGamesExpr = hasPlayersTotalGamesColumn()
      ? "COALESCE(p.total_games, p.wins + p.losses + p.draws)"
      : "(p.wins + p.losses + p.draws)";

    const [rows] = await pool.query<FriendJoinRow[]>(
      `SELECT
         f.id AS friendship_id,
         f.requester_id,
         f.addressee_id,
         f.status,
         f.created_at,
         p.id AS other_id,
         p.nickname,
         p.zilla_id,
         p.personal_elo,
         p.wins,
         p.losses,
         p.draws,
         ${totalGamesExpr} AS total_games,
         COALESCE(p.is_banned, 0) AS is_banned,
         MAX(CASE WHEN s.last_seen >= (NOW() - INTERVAL 90 SECOND) THEN 1 ELSE 0 END) AS online_flag,
         MAX(CASE WHEN s.last_seen >= (NOW() - INTERVAL 90 SECOND) AND s.activity = 'playing' THEN 1 ELSE 0 END) AS playing_flag
       FROM friendships f
       INNER JOIN players p
         ON p.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       LEFT JOIN active_sessions s
         ON s.player_id = p.id
         AND s.last_seen >= (NOW() - INTERVAL 90 SECOND)
       WHERE (f.requester_id = ? OR f.addressee_id = ?)
         AND f.status IN ('pending', 'accepted')
         AND COALESCE(p.is_banned, 0) = 0
       GROUP BY
         f.id, f.requester_id, f.addressee_id, f.status, f.created_at,
         p.id, p.nickname, p.zilla_id, p.personal_elo, p.wins, p.losses, p.draws, p.is_banned`,
      [me, me, me]
    );

    const friends: FriendEntry[] = [];
    const incoming: FriendRequestEntry[] = [];
    const outgoing: FriendRequestEntry[] = [];

    for (const r of rows) {
      const otherId = String(r.other_id);
      const publicId = toPublicPlayerId(otherId);
      const zillaId = DISTRICT_MAP[r.zilla_id] ? r.zilla_id : "dhaka";
      const totalGames = Math.max(0, Number(r.total_games ?? (Number(r.wins) + Number(r.losses) + Number(r.draws))));
      const personalElo = Number(r.personal_elo ?? 1200);
      const nickname = String(r.nickname || "Player");

      if (r.status === "accepted") {
        friends.push({
          publicId,
          nickname,
          zillaId,
          personalElo,
          totalGames,
          onlineStatus: resolveOnlineStatus(r.online_flag, r.playing_flag),
        });
      } else if (r.status === "pending") {
        const entry: FriendRequestEntry = {
          requestId: Number(r.friendship_id),
          publicId,
          nickname,
          zillaId,
          personalElo,
          totalGames,
          createdAt: new Date(r.created_at).toISOString(),
        };
        if (String(r.addressee_id) === me) {
          incoming.push(entry);
        } else {
          outgoing.push(entry);
        }
      }
    }

    friends.sort((a, b) => {
      const diff = statusOrder(a.onlineStatus) - statusOrder(b.onlineStatus);
      if (diff !== 0) return diff;
      if (b.personalElo !== a.personalElo) return b.personalElo - a.personalElo;
      return a.nickname.localeCompare(b.nickname);
    });

    return jsonNoStore({
      ok: true,
      dbConnected: true,
      authenticated: true,
      friends,
      incoming,
      outgoing,
    } satisfies FriendsListResponse);
  } catch (err) {
    console.error("[/api/friends GET] error:", err);
    return jsonNoStore(
      {
        ok: false,
        dbConnected: true,
        authenticated: false,
        friends: [],
        incoming: [],
        outgoing: [],
        error: "Failed to load friends list.",
      } satisfies FriendsListResponse,
      500
    );
  }
}

async function handlePost(req: NextRequest) {
  if (!isDbConfigured()) {
    return jsonNoStore({ ok: false, error: "Database is not configured." }, 503);
  }

  let body: {
    action?: unknown;
    targetUsername?: unknown;
    requestId?: unknown;
    roomId?: unknown;
    source?: unknown;
  };
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object") {
      return jsonNoStore({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    body = parsed as typeof body;
  } catch {
    return jsonNoStore({ ok: false, error: "Invalid JSON payload." }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";

  try {
    await ensureSchema();
    const pool = getPool();
    const auth = await resolveAuthenticatedPlayer(pool);

    if (!auth.isAuthenticatedUser || !auth.playerId) {
      return jsonNoStore({ ok: false, error: "Please sign in to manage friends." }, 401);
    }

    const me = auth.playerId;

    const [meRows] = await pool.query<RowDataPacket[]>(
      "SELECT id, is_registered, COALESCE(is_banned, 0) AS is_banned FROM players WHERE id = ? LIMIT 1",
      [me]
    );
    if (meRows.length === 0 || Number(meRows[0].is_registered ?? 0) !== 1) {
      return jsonNoStore({ ok: false, error: "Please sign in with a registered account." }, 403);
    }
    if (Number(meRows[0].is_banned ?? 0) === 1) {
      return jsonNoStore({ ok: false, error: "Account restricted from social features." }, 403);
    }

    const rl = await checkRateLimit(pool, {
      scope: "friends_action",
      key: me,
      limit: 30,
      windowSec: 600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.retryAfterSec, "Too many friend actions. Please wait a moment.");
    }

    if (action === "dismiss_invite") {
      const roomId =
        typeof body.roomId === "string"
          ? body.roomId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24)
          : "";
      if (!roomId) {
        return jsonNoStore({ ok: false, error: "Missing roomId." }, 400);
      }
      const [inviteRows] = await pool.query<RowDataPacket[]>(
        `SELECT host_id, time_control
         FROM live_rooms
         WHERE room_id = ? AND target_player_id = ? AND status = 'waiting'
         LIMIT 1`,
        [roomId, me]
      );
      const [dismissRes] = await pool.query<ResultSetHeader>(
        `UPDATE live_rooms
         SET target_player_id = NULL
         WHERE room_id = ? AND target_player_id = ? AND status = 'waiting'`,
        [roomId, me]
      );
      if (dismissRes.affectedRows > 0 && inviteRows.length > 0) {
        await logFriendEvent(pool, {
          eventType: "direct_challenge_dismissed",
          actorId: me,
          targetId: String(inviteRows[0].host_id),
          source: "direct_invite",
          roomId,
          timeControl: inviteRows[0].time_control ? String(inviteRows[0].time_control) : null,
        });
      }
      return jsonNoStore({ ok: true });
    }

    if (action === "accept") {
      const requestId = Number(body.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        return jsonNoStore({ ok: false, error: "Invalid request ID." }, 400);
      }
      const [cntRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM friendships
         WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`,
        [me, me]
      );
      if (Number(cntRows[0]?.cnt ?? 0) >= MAX_ACCEPTED_FRIENDS) {
        return jsonNoStore({ ok: false, error: `You can have up to ${MAX_ACCEPTED_FRIENDS} friends.` }, 400);
      }
      const [reqRows] = await pool.query<RowDataPacket[]>(
        `SELECT requester_id FROM friendships
         WHERE id = ? AND addressee_id = ? AND status = 'pending'
         LIMIT 1`,
        [requestId, me]
      );
      const [res] = await pool.query<ResultSetHeader>(
        `UPDATE friendships
         SET status = 'accepted', updated_at = NOW()
         WHERE id = ? AND addressee_id = ? AND status = 'pending'`,
        [requestId, me]
      );
      if (res.affectedRows === 0) {
        return jsonNoStore({ ok: false, error: "Friend request not found." }, 404);
      }
      if (reqRows.length > 0) {
        await logFriendEvent(pool, {
          eventType: "request_accepted",
          actorId: me,
          targetId: String(reqRows[0].requester_id),
        });
      }
      return jsonNoStore({ ok: true, status: "accepted" });
    }

    if (action === "decline") {
      const requestId = Number(body.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        return jsonNoStore({ ok: false, error: "Invalid request ID." }, 400);
      }
      const [reqRows] = await pool.query<RowDataPacket[]>(
        `SELECT requester_id FROM friendships
         WHERE id = ? AND addressee_id = ? AND status = 'pending'
         LIMIT 1`,
        [requestId, me]
      );
      const [delRes] = await pool.query<ResultSetHeader>(
        "DELETE FROM friendships WHERE id = ? AND addressee_id = ? AND status = 'pending'",
        [requestId, me]
      );
      if (delRes.affectedRows > 0 && reqRows.length > 0) {
        await logFriendEvent(pool, {
          eventType: "request_declined",
          actorId: me,
          targetId: String(reqRows[0].requester_id),
        });
      }
      return jsonNoStore({ ok: true, status: "declined" });
    }

    if (action === "cancel") {
      const requestId = Number(body.requestId);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        return jsonNoStore({ ok: false, error: "Invalid request ID." }, 400);
      }
      const [reqRows] = await pool.query<RowDataPacket[]>(
        `SELECT addressee_id FROM friendships
         WHERE id = ? AND requester_id = ? AND status = 'pending'
         LIMIT 1`,
        [requestId, me]
      );
      const [delRes] = await pool.query<ResultSetHeader>(
        "DELETE FROM friendships WHERE id = ? AND requester_id = ? AND status = 'pending'",
        [requestId, me]
      );
      if (delRes.affectedRows > 0 && reqRows.length > 0) {
        await logFriendEvent(pool, {
          eventType: "request_cancelled",
          actorId: me,
          targetId: String(reqRows[0].addressee_id),
        });
      }
      return jsonNoStore({ ok: true, status: "cancelled" });
    }

    // Actions requiring targetUsername: request, remove, block
    const rawUsername = typeof body.targetUsername === "string" ? body.targetUsername.trim() : "";
    if (!rawUsername || rawUsername.length > 32) {
      return jsonNoStore({ ok: false, error: "Please enter a valid username." }, 400);
    }
    const targetLower = rawUsername.toLowerCase();

    const [targetRows] = await pool.query<RowDataPacket[]>(
      `SELECT id, nickname, is_registered, COALESCE(is_banned, 0) AS is_banned
       FROM players
       WHERE username_lower = ?
       LIMIT 1`,
      [targetLower]
    );

    if (
      targetRows.length === 0 ||
      Number(targetRows[0].is_registered ?? 0) !== 1 ||
      Number(targetRows[0].is_banned ?? 0) === 1
    ) {
      return jsonNoStore(
        { ok: false, error: "Player not found or playing as a guest." },
        404
      );
    }

    const targetId = String(targetRows[0].id);
    if (targetId === me) {
      return jsonNoStore({ ok: false, error: "You cannot add yourself." }, 400);
    }

    if (action === "remove") {
      const [delRes] = await pool.query<ResultSetHeader>(
        `DELETE FROM friendships
         WHERE status = 'accepted'
           AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`,
        [me, targetId, targetId, me]
      );
      if (delRes.affectedRows > 0) {
        await logFriendEvent(pool, {
          eventType: "friend_removed",
          actorId: me,
          targetId,
        });
      }
      return jsonNoStore({ ok: true, status: "removed" });
    }

    if (action === "block") {
      await pool.query(
        "DELETE FROM friendships WHERE requester_id = ? AND addressee_id = ?",
        [targetId, me]
      );
      await pool.query(
        `INSERT INTO friendships (requester_id, addressee_id, status)
         VALUES (?, ?, 'blocked')
         ON DUPLICATE KEY UPDATE status = 'blocked', updated_at = NOW()`,
        [me, targetId]
      );
      await logFriendEvent(pool, {
        eventType: "player_blocked",
        actorId: me,
        targetId,
      });
      return jsonNoStore({ ok: true, status: "blocked" });
    }

    if (action === "request") {
      const reqSource = normalizeFriendRequestSource(body.source);
      const [pairRows] = await pool.query<RowDataPacket[]>(
        `SELECT id, requester_id, addressee_id, status
         FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?)
            OR (requester_id = ? AND addressee_id = ?)`,
        [me, targetId, targetId, me]
      );

      for (const row of pairRows) {
        const st = String(row.status);
        if (st === "blocked") {
          return jsonNoStore({ ok: false, error: "Cannot send a friend request to this player." }, 403);
        }
        if (st === "accepted") {
          return jsonNoStore({ ok: true, status: "accepted" });
        }
        if (st === "pending") {
          if (String(row.requester_id) === targetId) {
            await pool.query(
              "UPDATE friendships SET status = 'accepted', updated_at = NOW() WHERE id = ?",
              [Number(row.id)]
            );
            await logFriendEvent(pool, {
              eventType: "request_sent",
              actorId: me,
              targetId,
              source: reqSource,
            });
            await logFriendEvent(pool, {
              eventType: "request_accepted",
              actorId: me,
              targetId,
              source: "auto_mutual",
            });
            return jsonNoStore({ ok: true, status: "accepted", autoAccepted: true });
          }
          return jsonNoStore({ ok: true, status: "pending" });
        }
      }

      const [countsRows] = await pool.query<RowDataPacket[]>(
        `SELECT
           SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS accepted_cnt,
           SUM(CASE WHEN status = 'pending' AND requester_id = ? THEN 1 ELSE 0 END) AS outgoing_cnt
         FROM friendships
         WHERE requester_id = ? OR addressee_id = ?`,
        [me, me, me]
      );
      if (Number(countsRows[0]?.accepted_cnt ?? 0) >= MAX_ACCEPTED_FRIENDS) {
        return jsonNoStore({ ok: false, error: `You can have up to ${MAX_ACCEPTED_FRIENDS} friends.` }, 400);
      }
      if (Number(countsRows[0]?.outgoing_cnt ?? 0) >= MAX_OUTGOING_PENDING) {
        return jsonNoStore({ ok: false, error: "Too many pending friend requests." }, 400);
      }

      await pool.query(
        "INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'pending')",
        [me, targetId]
      );
      await logFriendEvent(pool, {
        eventType: "request_sent",
        actorId: me,
        targetId,
        source: reqSource,
      });
      return jsonNoStore({ ok: true, status: "pending" });
    }

    return jsonNoStore({ ok: false, error: "Unknown action." }, 400);
  } catch (err) {
    console.error("[/api/friends POST] error:", err);
    return jsonNoStore({ ok: false, error: "Could not update friends list." }, 500);
  }
}

export async function GET() {
  return handleGet();
}

export async function POST(req: NextRequest) {
  return handlePost(req);
}
