import { type Pool } from "mysql2/promise";

export type FriendEventType =
  | "request_sent"
  | "request_accepted"
  | "request_declined"
  | "request_cancelled"
  | "friend_removed"
  | "player_blocked"
  | "direct_challenge_sent"
  | "direct_challenge_joined"
  | "direct_challenge_dismissed";

export type FriendRequestSource =
  | "friends_modal"
  | "post_game"
  | "top_players"
  | "auto_mutual"
  | "friends_tab"
  | "direct_invite"
  | "legacy"
  | "other";

export function normalizeFriendRequestSource(raw: unknown): FriendRequestSource {
  if (raw === "friends_modal" || raw === "post_game" || raw === "top_players") {
    return raw;
  }
  return "other";
}

export async function logFriendEvent(
  pool: Pool,
  params: {
    eventType: FriendEventType;
    actorId: string;
    targetId: string;
    source?: string | null;
    roomId?: string | null;
    timeControl?: string | null;
  }
): Promise<void> {
  try {
    const actorId = params.actorId.trim().slice(0, 64);
    const targetId = params.targetId.trim().slice(0, 64);
    if (!actorId || !targetId) return;

    const source =
      typeof params.source === "string" && params.source.trim().length > 0
        ? params.source.trim().slice(0, 24)
        : null;
    const roomId =
      typeof params.roomId === "string" && params.roomId.trim().length > 0
        ? params.roomId.trim().slice(0, 32)
        : null;
    const timeControl =
      typeof params.timeControl === "string" && params.timeControl.trim().length > 0
        ? params.timeControl.trim().slice(0, 12)
        : null;

    await pool.query(
      `INSERT INTO friend_events (event_type, actor_id, target_id, source, room_id, time_control)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [params.eventType, actorId, targetId, source, roomId, timeControl]
    );
  } catch (err) {
    console.error("[friendEvents] failed to log event:", params.eventType, err);
  }
}
