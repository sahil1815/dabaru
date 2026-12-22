// Clean pluggable MatchmakingProvider interface.
// Default implementation attempts real human peer discovery via BroadcastChannel across tabs
// for 5–6.5 seconds, then seamlessly pairs against a realistic Bangladeshi Zilla rival AI
// so the player never sits waiting in an empty lobby.
// Swap in Supabase Realtime or PartyKit by implementing MatchmakingProvider.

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

type ChannelMsg =
  | { kind: "seek"; seekId: string; player: PlayerSummary; timeControl: TimeControlId }
  | { kind: "accept"; seekId: string; roomId: string; hostColor: Color; host: PlayerSummary; timeControl: TimeControlId }
  | { kind: "move"; move: RemoteMovePayload; senderId: string }
  | { kind: "reaction"; roomId: string; chip: ReactionChip; senderId: string }
  | { kind: "resign"; roomId: string; senderId: string }
  | { kind: "friend_join"; roomId: string; guest: PlayerSummary; timeControl: TimeControlId }
  | { kind: "friend_accept"; roomId: string; host: PlayerSummary; guestColor: Color; timeControl: TimeControlId };

const MATCH_CHANNEL = "dabaru_matchmaking_v1";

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

export class LocalHybridMatchmakingProvider implements MatchmakingProvider {
  private channel: BroadcastChannel | null = null;
  private senderId = `p-${Math.random().toString(36).slice(2, 10)}`;
  private activeRoomId: string | null = null;
  private callbacks: MatchmakingCallbacks = {};

  private ensureChannel(): BroadcastChannel | null {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return null;
    if (!this.channel) {
      this.channel = new BroadcastChannel(MATCH_CHANNEL);
      this.channel.onmessage = (ev) => this.handleMessage(ev.data as ChannelMsg);
    }
    return this.channel;
  }

  private handleMessage(msg: ChannelMsg) {
    if (!this.activeRoomId) return;
    if (msg.kind === "move" && msg.move.roomId === this.activeRoomId && msg.senderId !== this.senderId) {
      this.callbacks.onRemoteMove?.(msg.move);
    } else if (msg.kind === "reaction" && msg.roomId === this.activeRoomId && msg.senderId !== this.senderId) {
      this.callbacks.onRemoteReaction?.(msg.chip);
    } else if (msg.kind === "resign" && msg.roomId === this.activeRoomId && msg.senderId !== this.senderId) {
      this.callbacks.onRemoteResign?.();
    }
  }

  public findMatch(
    player: PlayerSummary,
    timeControl: TimeControlId,
    signal: AbortSignal,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<MatchFoundPayload> {
    this.callbacks = callbacks;
    const ch = this.ensureChannel();
    const seekId = `seek-${Math.random().toString(36).slice(2, 9)}`;
    const queueWindowMs = 5200 + Math.floor(Math.random() * 1400); // 5.2s – 6.6s

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      let settled = false;
      const statusTimers: number[] = [];

      const cleanupListeners = () => {
        statusTimers.forEach((t) => window.clearTimeout(t));
        signal.removeEventListener("abort", onAbort);
        if (ch) {
          ch.onmessage = (ev) => this.handleMessage(ev.data as ChannelMsg);
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanupListeners();
        reject(new DOMException("Aborted", "AbortError"));
      };

      signal.addEventListener("abort", onAbort, { once: true });

      callbacks.onStatus?.(`Searching live ${timeControl} players across 64 Zillas...`);
      statusTimers.push(
        window.setTimeout(() => {
          if (!settled) callbacks.onStatus?.("Matching skill rating near " + player.elo + " ELO...");
        }, 1800)
      );
      statusTimers.push(
        window.setTimeout(() => {
          if (!settled) callbacks.onStatus?.("Locking rival Zilla challenger...");
        }, 3900)
      );

      // Listen for real human peer in another tab
      if (ch) {
        ch.onmessage = (ev) => {
          const msg = ev.data as ChannelMsg;
          if (settled) {
            this.handleMessage(msg);
            return;
          }
          if (msg.kind === "seek" && msg.seekId !== seekId && msg.timeControl === timeControl) {
            const roomId = `live-${Date.now()}-${Math.floor(Math.random() * 999)}`;
            const hostColor: Color = Math.random() < 0.5 ? "w" : "b";
            ch.postMessage({
              kind: "accept",
              seekId: msg.seekId,
              roomId,
              hostColor: hostColor === "w" ? "b" : "w",
              host: player,
              timeControl,
            } satisfies ChannelMsg);

            settled = true;
            this.activeRoomId = roomId;
            cleanupListeners();
            resolve({
              roomId,
              playerColor: hostColor,
              timeControl,
              opponent: { ...msg.player, isAI: false },
              isHuman: true,
            });
          } else if (msg.kind === "accept" && msg.seekId === seekId) {
            settled = true;
            this.activeRoomId = msg.roomId;
            cleanupListeners();
            resolve({
              roomId: msg.roomId,
              playerColor: msg.hostColor,
              timeControl,
              opponent: { ...msg.host, isAI: false },
              isHuman: true,
            });
          }
        };

        ch.postMessage({ kind: "seek", seekId, player, timeControl } satisfies ChannelMsg);
      }

      // Seamless fallback to realistic Bangladeshi Zilla rival AI
      statusTimers.push(
        window.setTimeout(() => {
          if (settled) return;
          settled = true;
          const rival = pickRivalForMatch(player.zillaId, player.elo);
          const roomId = `ai-${rival.id}`;
          this.activeRoomId = roomId;
          cleanupListeners();
          resolve({
            roomId,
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
    return encodeChallengeParam(code, player.zillaId, timeControl, player.nickname);
  }

  public joinFriendRoom(
    rawCode: string,
    player: PlayerSummary,
    timeControl: TimeControlId,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<MatchFoundPayload> {
    this.callbacks = callbacks;
    const parsed = decodeChallengeParam(rawCode);
    const roomCode = parsed?.roomCode ?? rawCode.slice(0, 8).toUpperCase();
    const targetZilla = parsed?.zillaId ?? "chattogram";
    const targetTc = parsed?.timeControl ?? timeControl;
    const hostName = parsed?.hostName ?? "RivalFriend";

    const ch = this.ensureChannel();
    return new Promise((resolve) => {
      let settled = false;
      if (ch) {
        ch.onmessage = (ev) => {
          const msg = ev.data as ChannelMsg;
          if (!settled && msg.kind === "friend_accept" && msg.roomId === roomCode) {
            settled = true;
            this.activeRoomId = roomCode;
            ch.onmessage = (e) => this.handleMessage(e.data as ChannelMsg);
            resolve({
              roomId: roomCode,
              playerColor: msg.guestColor,
              timeControl: msg.timeControl,
              opponent: { ...msg.host, isAI: false },
              isHuman: true,
            });
          } else {
            this.handleMessage(msg);
          }
        };
        ch.postMessage({
          kind: "friend_join",
          roomId: roomCode,
          guest: player,
          timeControl: targetTc,
        } satisfies ChannelMsg);
      }

      // If opened on a different device without a live host, immediately launch a rival from the friend's Zilla
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        const d = getDistrictById(targetZilla);
        const rival = pickRivalForMatch(player.zillaId, player.elo, d.id);
        this.activeRoomId = `friend-${roomCode}`;
        resolve({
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
        });
      }, 1400);
    });
  }

  public sendMove(move: RemoteMovePayload): void {
    this.channel?.postMessage({ kind: "move", move, senderId: this.senderId } satisfies ChannelMsg);
  }

  public sendReaction(roomId: string, chip: ReactionChip): void {
    this.channel?.postMessage({ kind: "reaction", roomId, chip, senderId: this.senderId } satisfies ChannelMsg);
  }

  public resign(roomId: string): void {
    this.channel?.postMessage({ kind: "resign", roomId, senderId: this.senderId } satisfies ChannelMsg);
  }

  public cleanup(): void {
    this.activeRoomId = null;
  }
}

export const matchmakingProvider: MatchmakingProvider = new LocalHybridMatchmakingProvider();
