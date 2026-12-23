// Pluggable MatchmakingProvider supporting real cross-device MySQL matchmaking
// via /api/matchmaking (with seamless 5.5s AI rival fallback so players never wait
// in an empty lobby).

import { type Color } from "chess.js";
import { getDistrictById } from "@/data/districts";
import { pickRivalForMatch, type ReactionChip } from "@/data/rivals";
import { type TimeControlId } from "./leaderboardStore";

export interface PlayerSummary {
  id: string;
  nickname: string;
  zillaId: string;
  zillaName: string;
  zillaBnName: string;
  zillaCode: string;
  elo: number;
  streak: number;
  isAI: boolean;
}

export interface MatchFoundPayload {
  roomId: string;
  playerColor: Color;
  timeControl: TimeControlId;
  opponent: PlayerSummary;
  isHuman: boolean;
}

export interface RemoteMovePayload {
  roomId: string;
  from: string;
  to: string;
  promotion?: string;
  clockRemainingMs: number;
}

export interface MatchmakingCallbacks {
  onStatus?: (message: string) => void;
  onRemoteMove?: (move: RemoteMovePayload) => void;
  onRemoteReaction?: (chip: ReactionChip) => void;
  onRemoteResign?: () => void;
}

export interface MatchmakingProvider {
  findMatch(
    player: PlayerSummary,
    timeControl: TimeControlId,
    signal: AbortSignal,
    callbacks?: MatchmakingCallbacks
  ): Promise<MatchFoundPayload>;
  createFriendRoom(player: PlayerSummary, timeControl: TimeControlId): string;
  joinFriendRoom(
    roomCode: string,
    player: PlayerSummary,
    timeControl: TimeControlId,
    callbacks?: MatchmakingCallbacks
  ): Promise<MatchFoundPayload>;
  sendMove(move: RemoteMovePayload): void;
  sendReaction(roomId: string, chip: ReactionChip): void;
  resign(roomId: string): void;
  cleanup(): void;
}

export function encodeChallengeParam(roomCode: string, zillaId: string, tc: TimeControlId, name: string): string {
  const safeName = encodeURIComponent(name.slice(0, 18));
  return `${roomCode}_${zillaId}_${tc}_${safeName}`;
}

export function decodeChallengeParam(raw: string): {
  roomCode: string;
  zillaId: string;
  timeControl: TimeControlId;
  hostName: string;
} | null {
  const parts = raw.split("_");
  if (parts.length < 3) return null;
  const roomCode = parts[0];
  const zillaId = parts[1];
  const tc = parts[2] === "3+0" ? "3+0" : "1+0";
  const hostName = decodeURIComponent(parts.slice(3).join("_") || "Friend");
  return { roomCode, zillaId, timeControl: tc, hostName };
}

export class ApiMatchmakingProvider implements MatchmakingProvider {
  private activeRoomId: string | null = null;
  private activePlayerId: string | null = null;
  private pollTimer: number | null = null;
  private seenMoves = 0;
  private seenReactionTs = 0;
  private callbacks: MatchmakingCallbacks = {};

  private stopPolling() {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private startRoomPolling(roomId: string, playerId: string) {
    this.stopPolling();
    this.activeRoomId = roomId;
    this.activePlayerId = playerId;
    this.seenMoves = 0;
    this.seenReactionTs = Date.now() - 1000;

    this.pollTimer = window.setInterval(async () => {
      if (!this.activeRoomId || !this.activePlayerId) return;
      try {
        const res = await fetch(
          `/api/matchmaking?roomId=${encodeURIComponent(this.activeRoomId)}&playerId=${encodeURIComponent(
            this.activePlayerId
          )}&sinceMove=${this.seenMoves}&sinceReactionTs=${this.seenReactionTs}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          totalMoves?: number;
          newMoves?: Array<{ from: string; to: string; promotion?: string; clockMs: number }>;
          newReactions?: Array<{ chip: ReactionChip; ts: number }>;
          resignedByOpponent?: boolean;
        };
        if (!data.ok) return;
        if (typeof data.totalMoves === "number" && data.totalMoves > this.seenMoves) {
          this.seenMoves = data.totalMoves;
        }
        if (Array.isArray(data.newMoves)) {
          for (const m of data.newMoves) {
            this.callbacks.onRemoteMove?.({
              roomId: this.activeRoomId,
              from: m.from,
              to: m.to,
              promotion: m.promotion,
              clockRemainingMs: m.clockMs,
            });
          }
        }
        if (Array.isArray(data.newReactions)) {
          for (const r of data.newReactions) {
            if (r.ts > this.seenReactionTs) this.seenReactionTs = r.ts;
            this.callbacks.onRemoteReaction?.(r.chip);
          }
        }
        if (data.resignedByOpponent) {
          this.stopPolling();
          this.callbacks.onRemoteResign?.();
        }
      } catch {
        // ignore transient poll error
      }
    }, 900);
  }

  public findMatch(
    player: PlayerSummary,
    timeControl: TimeControlId,
    signal: AbortSignal,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<MatchFoundPayload> {
    this.callbacks = callbacks;
    this.stopPolling();
    const queueWindowMs = 5200 + Math.floor(Math.random() * 1200);

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      let settled = false;
      let waitingRoomId: string | null = null;
      let queuePoll: number | null = null;
      const timers: number[] = [];

      const cleanupTimers = () => {
        timers.forEach((t) => window.clearTimeout(t));
        if (queuePoll !== null) window.clearInterval(queuePoll);
        signal.removeEventListener("abort", onAbort);
      };

      const cancelWaitingRoom = () => {
        if (waitingRoomId) {
          fetch("/api/matchmaking", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cancel", roomId: waitingRoomId, playerId: player.id }),
          }).catch(() => {});
          waitingRoomId = null;
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        cancelWaitingRoom();
        reject(new DOMException("Aborted", "AbortError"));
      };

      signal.addEventListener("abort", onAbort, { once: true });

      callbacks.onStatus?.(`Searching live ${timeControl} players across 64 Zillas...`);
      timers.push(
        window.setTimeout(() => {
          if (!settled) callbacks.onStatus?.(`Matching skill rating near ${player.elo} ELO...`);
        }, 1800)
      );
      timers.push(
        window.setTimeout(() => {
          if (!settled) callbacks.onStatus?.("Locking rival Zilla challenger...");
        }, 3800)
      );

      // Attempt real cross-device matchmaking via Hostinger MySQL API
      fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "seek",
          playerId: player.id,
          nickname: player.nickname,
          zillaId: player.zillaId,
          elo: player.elo,
          timeControl,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data:
              | {
                  ok?: boolean;
                  status?: string;
                  roomId?: string;
                  playerColor?: Color;
                  opponent?: PlayerSummary;
                }
              | null
          ) => {
            if (settled || !data?.ok) return;
            if (data.status === "matched" && data.roomId && data.opponent) {
              settled = true;
              cleanupTimers();
              this.startRoomPolling(data.roomId, player.id);
              resolve({
                roomId: data.roomId,
                playerColor: data.playerColor ?? "b",
                timeControl,
                opponent: { ...data.opponent, isAI: false },
                isHuman: true,
              });
              return;
            }
            if (data.status === "waiting" && data.roomId) {
              waitingRoomId = data.roomId;
              queuePoll = window.setInterval(async () => {
                if (settled || !waitingRoomId) return;
                try {
                  const pr = await fetch(
                    `/api/matchmaking?roomId=${encodeURIComponent(waitingRoomId)}&playerId=${encodeURIComponent(player.id)}`,
                    { cache: "no-store" }
                  );
                  if (!pr.ok) return;
                  const pd = (await pr.json()) as {
                    status?: string;
                    playerColor?: Color;
                    opponent?: PlayerSummary | null;
                  };
                  if (!settled && pd.status === "playing" && pd.opponent) {
                    settled = true;
                    const rid = waitingRoomId;
                    waitingRoomId = null;
                    cleanupTimers();
                    this.startRoomPolling(rid, player.id);
                    resolve({
                      roomId: rid,
                      playerColor: pd.playerColor ?? "w",
                      timeControl,
                      opponent: { ...pd.opponent, isAI: false },
                      isHuman: true,
                    });
                  }
                } catch {
                  // ignore poll blip
                }
              }, 1100);
            }
          }
        )
        .catch(() => {
          // Will gracefully fall back to Stockfish rival below
        });

      // Seamless fallback to calibrated Bangladeshi Zilla rival AI
      timers.push(
        window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanupTimers();
          cancelWaitingRoom();
          const rival = pickRivalForMatch(player.zillaId, player.elo);
          this.activeRoomId = `ai-${rival.id}`;
          this.activePlayerId = player.id;
          resolve({
            roomId: `ai-${rival.id}`,
            playerColor: Math.random() < 0.52 ? "w" : "b",
            timeControl,
            opponent: rival,
            isHuman: false,
          });
        }, queueWindowMs)
      );
    });
  }

  public createFriendRoom(player: PlayerSummary, timeControl: TimeControlId): string {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    // Best-effort register room in MySQL for cross-device Messenger friend challenges
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_friend",
        roomId: code,
        playerId: player.id,
        nickname: player.nickname,
        zillaId: player.zillaId,
        elo: player.elo,
        timeControl,
      }),
    }).catch(() => {});
    return encodeChallengeParam(code, player.zillaId, timeControl, player.nickname);
  }

  public async joinFriendRoom(
    rawCode: string,
    player: PlayerSummary,
    timeControl: TimeControlId,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<MatchFoundPayload> {
    this.callbacks = callbacks;
    const parsed = decodeChallengeParam(rawCode);
    const roomCode = (parsed?.roomCode ?? rawCode.slice(0, 8)).toUpperCase();
    const targetZilla = parsed?.zillaId ?? "chattogram";
    const targetTc = parsed?.timeControl ?? timeControl;
    const hostName = parsed?.hostName ?? "RivalFriend";

    try {
      const res = await fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "join_friend",
          roomId: roomCode,
          playerId: player.id,
          nickname: player.nickname,
          zillaId: player.zillaId,
          elo: player.elo,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          status?: string;
          playerColor?: Color;
          timeControl?: TimeControlId;
          opponent?: PlayerSummary;
        };
        if (data.ok && data.status === "matched" && data.opponent) {
          this.startRoomPolling(roomCode, player.id);
          return {
            roomId: roomCode,
            playerColor: data.playerColor ?? "b",
            timeControl: data.timeControl ?? targetTc,
            opponent: { ...data.opponent, isAI: false },
            isHuman: true,
          };
        }
      }
    } catch {
      // fall back to instant rival from inviter's Zilla
    }

    const d = getDistrictById(targetZilla);
    const rival = pickRivalForMatch(player.zillaId, player.elo, d.id);
    this.activeRoomId = `friend-${roomCode}`;
    this.activePlayerId = player.id;
    return {
      roomId: `friend-${roomCode}`,
      playerColor: "w",
      timeControl: targetTc,
      opponent: {
        ...rival,
        nickname: hostName || rival.nickname,
        zillaId: d.id,
        zillaName: d.name,
        zillaBnName: d.bnName,
        zillaCode: d.code,
      },
      isHuman: false,
    };
  }

  public sendMove(move: RemoteMovePayload): void {
    if (!this.activePlayerId || move.roomId.startsWith("ai-") || move.roomId.startsWith("friend-")) return;
    this.seenMoves += 1;
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "move",
        roomId: move.roomId,
        playerId: this.activePlayerId,
        from: move.from,
        to: move.to,
        promotion: move.promotion,
        clockRemainingMs: move.clockRemainingMs,
      }),
    }).catch(() => {});
  }

  public sendReaction(roomId: string, chip: ReactionChip): void {
    if (!this.activePlayerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) return;
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reaction",
        roomId,
        playerId: this.activePlayerId,
        chip,
      }),
    }).catch(() => {});
  }

  public resign(roomId: string): void {
    this.stopPolling();
    if (!this.activePlayerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) return;
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "resign",
        roomId,
        playerId: this.activePlayerId,
      }),
    }).catch(() => {});
  }

  public cleanup(): void {
    this.stopPolling();
    this.activeRoomId = null;
  }
}

export const matchmakingProvider: MatchmakingProvider = new ApiMatchmakingProvider();
