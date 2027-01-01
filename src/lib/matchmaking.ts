// Real cross-device MySQL matchmaking & 1v1 Friend Challenge provider via /api/matchmaking.
// Uses clean short 6-character room codes (?challenge=ABCDEF), awaits room creation before
// showing invite links, tracks moves by explicit ply index (zero duplicates/drops),
// and falls back to calibrated Stockfish 19 AI only in open matchmaking queues (never silently
// faking a bot when a friend challenge link is invalid or expired).

import { type Color } from "chess.js";
import { pickRivalForMatch, type ReactionChip } from "@/data/rivals";
import { getQueueEloRange, getQueueFunnelConfig, INITIAL_AI_RATING } from "./elo";
import {
  DEFAULT_ANY_FALLBACK_TC,
  normalizeTimeControl,
  type QueueTimeControl,
  type TimeControlId,
} from "./timeControls";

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

export type MatchMode = "ai" | "queue" | "friend";

export type RematchState =
  | "idle"
  | "offering"
  | "offered_by_me"
  | "offered_by_opponent"
  | "accepted"
  | "declined"
  | "expired";

export interface MatchFoundPayload {
  roomId: string;
  playerColor: Color;
  timeControl: TimeControlId;
  opponent: PlayerSummary;
  isHuman: boolean;
  matchMode: MatchMode;
}

export interface ActiveRoomSnapshot {
  roomId: string;
  playerColor: Color;
  timeControl: TimeControlId;
  matchMode: "queue" | "friend";
  opponent: PlayerSummary;
  moves: Array<{ index?: number; from: string; to: string; promotion?: string }>;
  whiteMs: number;
  blackMs: number;
  lastMoveTs: number | null;
  serverNow: number;
}

export interface RemoteMovePayload {
  roomId: string;
  index?: number;
  from: string;
  to: string;
  promotion?: string;
  clockRemainingMs: number;
  clientThinkMs?: number;
  tabSwitches?: number;
  blurMs?: number;
  endGame?: {
    winnerColor: "w" | "b" | "d";
    reason: string;
  };
}

export interface FriendRoomPreview {
  exists: boolean;
  roomId: string;
  status: "waiting" | "playing" | "ended";
  timeControl: TimeControlId;
  hostName: string;
  hostZillaId: string;
  hostZillaName: string;
  hostZillaBnName: string;
  hostElo: number;
}

export type JoinFriendResult =
  | { status: "matched"; match: MatchFoundPayload }
  | { status: "expired" | "self" | "unavailable" | "error"; message: string };

export interface MatchmakingCallbacks {
  onStatus?: (message: string) => void;
  onRemoteMove?: (move: RemoteMovePayload) => void;
  onRemoteReaction?: (chip: ReactionChip, roomId: string) => void;
  onRemoteResign?: (roomId: string) => void;
  onRemoteEnd?: (info: { roomId: string; winnerColor: string | null; reason: string }) => void;
  getLocalPly?: (roomId: string) => number;
  onClockSync?: (info: {
    roomId: string;
    whiteMs: number;
    blackMs: number;
    totalMoves: number;
    lastMoveTs: number | null;
    serverNow: number;
  }) => void;
  onRoomStatus?: (status: RoomPresenceStatus) => void;
}

export interface RoomPresenceStatus {
  roomId: string;
  opponentDisconnectRemSec: number | null;
  inactivityRemSec: number | null;
  inactivityColor: "w" | "b" | null;
}

export interface MoveAckResult {
  ok: boolean;
  flagged?: boolean;
  ended?: boolean;
  illegal?: boolean;
  winnerColor?: string | null;
  endReason?: string | null;
}

export interface FlagVerifyResult {
  canFlag: boolean;
  totalMoves: number;
  status: string;
  winnerColor: string | null;
  endReason: string | null;
  whiteMs?: number;
  blackMs?: number;
  lastMoveTs?: number | null;
  serverNow?: number;
  networkError?: boolean;
}

export interface EndRoomResult {
  rejected?: boolean;
  alreadyEnded?: boolean;
  winnerColor?: string | null;
  endReason?: string | null;
  reason?: string;
  serverRemainingMs?: number;
}

export interface FindMatchOptions {
  onlineCount?: number;
  aiRating?: number;
  humansOnly?: boolean;
  totalMatches?: number;
}

export const HUMANS_ONLY_KEY = "dabaru_humans_only_v1";

export function readHumansOnlyPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(HUMANS_ONLY_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeHumansOnlyPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HUMANS_ONLY_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

export class MatchmakingUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MatchmakingUnavailableError";
  }
}

export interface MatchmakingProvider {
  findMatch(
    player: PlayerSummary,
    timeControl: QueueTimeControl,
    signal: AbortSignal,
    callbacks?: MatchmakingCallbacks,
    options?: FindMatchOptions
  ): Promise<MatchFoundPayload>;
  createFriendRoom(
    player: PlayerSummary,
    timeControl: TimeControlId,
    targetUsername?: string
  ): Promise<{ roomId: string; hostColor: Color; timeControl: TimeControlId } | null>;
  previewFriendRoom(rawCode: string): Promise<FriendRoomPreview | null>;
  waitForFriend(
    roomId: string,
    playerId: string,
    timeControl: TimeControlId,
    signal: AbortSignal,
    callbacks?: MatchmakingCallbacks
  ): Promise<MatchFoundPayload>;
  joinFriendRoom(
    rawCode: string,
    player: PlayerSummary,
    callbacks?: MatchmakingCallbacks
  ): Promise<JoinFriendResult>;
  sendMove(move: RemoteMovePayload): void;
  sendMoveAndAwaitAck(move: RemoteMovePayload, timeoutMs?: number): Promise<MoveAckResult>;
  sendReaction(roomId: string, chip: ReactionChip): void;
  resign(roomId: string): void;
  endRoom(
    roomId: string,
    winnerColor: "w" | "b" | "d" | "a",
    reason: string,
    expectedPly?: number
  ): Promise<EndRoomResult>;
  verifyRoomBeforeFlag(roomId: string, playerId: string, expectedPly: number): Promise<FlagVerifyResult>;
  setFastPolling(fast: boolean): void;
  setPollingState(fast: boolean, isMyTurn: boolean): void;
  playAiNow(): boolean;
  notifyPageLeave(roomId: string): void;
  cancelRoom(roomId: string, playerId: string): void;
  offerRematch(
    roomId: string,
    playerId: string,
    callbacks?: MatchmakingCallbacks
  ): Promise<{
    status: "offered" | "accepted" | "declined" | "unavailable";
    match?: MatchFoundPayload;
  }>;
  pollRematchStatus(
    roomId: string,
    playerId: string,
    callbacks?: MatchmakingCallbacks
  ): Promise<{
    status: "idle" | "offered_by_me" | "offered_by_opponent" | "accepted" | "declined" | "unavailable";
    match?: MatchFoundPayload;
  }>;
  cancelRematch(roomId: string, playerId: string): void;
  declineRematch(roomId: string, playerId: string): void;
  resumeActiveRoom(
    playerId: string,
    callbacks?: MatchmakingCallbacks
  ): Promise<ActiveRoomSnapshot | null>;
  cleanup(): void;
}

export function extractRoomCode(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/[?&]challenge=([^&#\s]+)/i);
  const source = urlMatch ? urlMatch[1] : trimmed;
  const cleaned = source.toUpperCase();
  // Backward compatibility if someone opens an older ?challenge=CODE_zilla_tc_name link
  const firstSegment = cleaned.split("_")[0] || cleaned;
  return firstSegment.replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

const MOVE_RETRY_BACKOFF_MS = [400, 900, 1600, 2500, 4000];

export class ApiMatchmakingProvider implements MatchmakingProvider {
  private activeRoomId: string | null = null;
  private activePlayerId: string | null = null;
  private pollTimer: number | null = null;
  private activePollAbort: AbortController | null = null;
  private visCleanup: (() => void) | null = null;
  private pollEpoch = 0;
  private fastPolling = false;
  private isMyTurn = false;
  private nextPollScheduledAt = 0;
  private scheduleTickFn: ((delayOverrideMs?: number) => void) | null = null;
  private seenMoves = 0;
  private seenReactionTs = 0;
  private endedNotified = false;
  private callbacks: MatchmakingCallbacks = {};
  private pendingMoves = new Map<number, RemoteMovePayload>();
  private retryTimers = new Map<number, number>();
  private moveAckWaiters = new Map<number, (res: MoveAckResult) => void>();
  private triggerAiNowFn: (() => void) | null = null;

  private resolveMoveAck(plyKey: number, result: MoveAckResult) {
    if (plyKey < 0) return;
    const waiter = this.moveAckWaiters.get(plyKey);
    if (!waiter) return;
    this.moveAckWaiters.delete(plyKey);
    waiter(result);
  }

  public playAiNow(): boolean {
    if (!this.triggerAiNowFn) return false;
    const fn = this.triggerAiNowFn;
    this.triggerAiNowFn = null;
    fn();
    return true;
  }

  private clearRetryTimers() {
    for (const timer of this.retryTimers.values()) {
      window.clearTimeout(timer);
    }
    this.retryTimers.clear();
  }

  private stopPolling() {
    this.pollEpoch += 1;
    this.clearRetryTimers();
    this.scheduleTickFn = null;
    this.nextPollScheduledAt = 0;
    if (this.visCleanup) {
      this.visCleanup();
      this.visCleanup = null;
    }
    if (this.activePollAbort) {
      this.activePollAbort.abort();
      this.activePollAbort = null;
    }
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public setFastPolling(fast: boolean): void {
    this.setPollingState(fast, this.isMyTurn);
  }

  public setPollingState(fast: boolean, isMyTurn: boolean): void {
    const wasMyTurn = this.isMyTurn;
    this.fastPolling = fast;
    this.isMyTurn = isMyTurn;
    // Transitioning from our turn to opponent's turn -> arm long-poll immediately
    if (
      wasMyTurn &&
      !isMyTurn &&
      this.activeRoomId &&
      !this.endedNotified &&
      this.scheduleTickFn
    ) {
      const targetDelay = 40;
      const remaining = this.nextPollScheduledAt - Date.now();
      if (this.pollTimer !== null && remaining > targetDelay + 20) {
        this.scheduleTickFn(targetDelay);
      }
    } else if (!wasMyTurn && isMyTurn && this.activePollAbort) {
      // Abort any waiting long-poll cleanly when it becomes our turn
      this.activePollAbort.abort();
      this.activePollAbort = null;
    }
  }

  private startRoomPolling(roomId: string, playerId: string, initialSeenMoves = 0) {
    this.stopPolling();
    this.pendingMoves.clear();
    const epoch = this.pollEpoch;
    this.activeRoomId = roomId;
    this.activePlayerId = playerId;
    this.fastPolling = false;
    this.isMyTurn = false;
    this.seenMoves = Math.max(0, initialSeenMoves);
    this.seenReactionTs = Date.now() - 1500;
    this.endedNotified = false;

    const scheduleNext = (delayOverrideMs?: number) => {
      if (this.pollEpoch !== epoch || this.activeRoomId !== roomId || this.endedNotified) return;
      if (this.pollTimer !== null) {
        window.clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
      const delay =
        typeof delayOverrideMs === "number"
          ? delayOverrideMs
          : this.isMyTurn
            ? 1500
            : this.fastPolling
              ? 300
              : 400;
      this.nextPollScheduledAt = Date.now() + delay;
      this.pollTimer = window.setTimeout(() => {
        this.pollTimer = null;
        this.nextPollScheduledAt = 0;
        void tick();
      }, delay);
    };
    this.scheduleTickFn = scheduleNext;

    if (typeof document !== "undefined") {
      const onVisibilityChange = () => {
        if (
          document.visibilityState === "visible" &&
          this.pollEpoch === epoch &&
          this.activeRoomId === roomId &&
          !this.endedNotified
        ) {
          // Drop any half-open socket immediately when returning to the tab
          if (this.activePollAbort) {
            this.activePollAbort.abort();
            this.activePollAbort = null;
          }
          scheduleNext(30);
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      this.visCleanup = () => document.removeEventListener("visibilitychange", onVisibilityChange);
    }

    const tick = async () => {
      if (this.pollEpoch !== epoch || this.activeRoomId !== roomId || !this.activePlayerId) return;
      const waitingOnOpponent = !this.isMyTurn;
      const ctrl = new AbortController();
      this.activePollAbort = ctrl;
      const pollTimeout = window.setTimeout(() => ctrl.abort(), 7_500);
      let nextDelayOverride: number | undefined;
      try {
        const sinceMove = this.callbacks.getLocalPly
          ? this.callbacks.getLocalPly(roomId)
          : this.seenMoves;
        const waitParam = waitingOnOpponent ? "&wait=1" : "";
        const bgParam =
          typeof document !== "undefined" && document.visibilityState === "hidden"
            ? "&bg=1"
            : "";
        const res = await fetch(
          `/api/matchmaking?roomId=${encodeURIComponent(roomId)}&playerId=${encodeURIComponent(
            this.activePlayerId
          )}&sinceMove=${sinceMove}&sinceReactionTs=${this.seenReactionTs}${waitParam}${bgParam}`,
          { cache: "no-store", signal: ctrl.signal }
        );
        if (this.pollEpoch !== epoch || this.activeRoomId !== roomId) return;
        if (!res.ok) {
          scheduleNext(waitingOnOpponent ? 400 : undefined);
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          status?: string;
          totalMoves?: number;
          whiteMs?: number;
          blackMs?: number;
          lastMoveTs?: number | null;
          serverNow?: number;
          newMoves?: Array<{ index?: number; from: string; to: string; promotion?: string; clockMs: number }>;
          newReactions?: Array<{ chip: ReactionChip; ts: number }>;
          resignedByOpponent?: boolean;
          winnerColor?: string | null;
          endReason?: string | null;
          opponentDisconnectRemSec?: number | null;
          inactivityRemSec?: number | null;
          inactivityColor?: "w" | "b" | null;
        };
        if (this.pollEpoch !== epoch || this.activeRoomId !== roomId) return;
        if (!data.ok) {
          scheduleNext(waitingOnOpponent ? 400 : undefined);
          return;
        }
        if (waitingOnOpponent && !this.isMyTurn) {
          nextDelayOverride = 60;
        }

        if (Array.isArray(data.newMoves) && data.newMoves.length > 0) {
          let maxDeliveredIndex = -1;
          for (const m of data.newMoves) {
            if (typeof m.index === "number" && m.index > maxDeliveredIndex) {
              maxDeliveredIndex = m.index;
            }
            if (this.activeRoomId !== roomId) return;
            this.callbacks.onRemoteMove?.({
              roomId,
              index: m.index,
              from: m.from,
              to: m.to,
              promotion: m.promotion,
              clockRemainingMs: m.clockMs,
            });
          }
          this.seenMoves = this.callbacks.getLocalPly
            ? this.callbacks.getLocalPly(roomId)
            : Math.max(this.seenMoves, maxDeliveredIndex + 1);
        } else if (this.callbacks.getLocalPly) {
          this.seenMoves = this.callbacks.getLocalPly(roomId);
        }
        if (
          this.pendingMoves.size === 0 &&
          typeof data.whiteMs === "number" &&
          typeof data.blackMs === "number" &&
          typeof data.totalMoves === "number" &&
          typeof data.serverNow === "number"
        ) {
          this.callbacks.onClockSync?.({
            roomId,
            whiteMs: data.whiteMs,
            blackMs: data.blackMs,
            totalMoves: data.totalMoves,
            lastMoveTs: data.lastMoveTs ?? null,
            serverNow: data.serverNow,
          });
        }
        // Self-healing sync: clear confirmed pending moves & retransmit earliest unconfirmed move
        if (typeof data.totalMoves === "number" && this.pendingMoves.size > 0) {
          for (const key of Array.from(this.pendingMoves.keys())) {
            if (key < data.totalMoves) {
              this.pendingMoves.delete(key);
              const timer = this.retryTimers.get(key);
              if (timer !== undefined) {
                window.clearTimeout(timer);
                this.retryTimers.delete(key);
              }
            }
          }
          if (this.pendingMoves.size > 0) {
            const earliestPly = Math.min(...Array.from(this.pendingMoves.keys()));
            if (!this.retryTimers.has(earliestPly)) {
              const pendingMove = this.pendingMoves.get(earliestPly);
              if (pendingMove) {
                void this.transmitMove(pendingMove, 0);
              }
            }
          }
        }
        if (Array.isArray(data.newReactions)) {
          for (const r of data.newReactions) {
            if (r.ts > this.seenReactionTs) this.seenReactionTs = r.ts;
            if (this.activeRoomId !== roomId) return;
            this.callbacks.onRemoteReaction?.(r.chip, roomId);
          }
        }
        if (data.resignedByOpponent && !this.endedNotified) {
          this.endedNotified = true;
          this.stopPolling();
          this.callbacks.onRemoteResign?.(roomId);
          return;
        }
        if (data.status === "ended" && !this.endedNotified) {
          this.endedNotified = true;
          this.stopPolling();
          this.callbacks.onRemoteEnd?.({
            roomId,
            winnerColor: data.winnerColor ?? null,
            reason: data.endReason ?? "Game Over",
          });
          return;
        }
        if (data.status === "playing") {
          this.callbacks.onRoomStatus?.({
            roomId,
            opponentDisconnectRemSec:
              typeof data.opponentDisconnectRemSec === "number"
                ? data.opponentDisconnectRemSec
                : null,
            inactivityRemSec:
              typeof data.inactivityRemSec === "number" ? data.inactivityRemSec : null,
            inactivityColor:
              data.inactivityColor === "w" || data.inactivityColor === "b"
                ? data.inactivityColor
                : null,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          nextDelayOverride = 120;
        } else {
          // ignore transient poll error with backoff so we never spin-loop
          nextDelayOverride = 400;
        }
      } finally {
        window.clearTimeout(pollTimeout);
        if (this.activePollAbort === ctrl) {
          this.activePollAbort = null;
        }
      }
      scheduleNext(nextDelayOverride);
    };

    scheduleNext();
  }

  public findMatch(
    player: PlayerSummary,
    timeControl: QueueTimeControl,
    signal: AbortSignal,
    callbacks: MatchmakingCallbacks = {},
    options: FindMatchOptions = {}
  ): Promise<MatchFoundPayload> {
    this.callbacks = callbacks;
    this.stopPolling();
    const isAny = timeControl === "any";
    const fallbackTc: TimeControlId = isAny ? DEFAULT_ANY_FALLBACK_TC : timeControl;
    const onlineCount = options.onlineCount ?? 1;
    const humansOnly = Boolean(options.humansOnly);
    const totalMatches = Math.max(0, Number(options.totalMatches ?? 0));
    const seekStartedAt = Date.now();
    const initialWindowMs = totalMatches === 0 ? 5_000 : onlineCount >= 2 ? 7_500 : 5_000;

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      let settled = false;
      let waitingRoomId: string | null = null;
      let queuePollTimer: number | null = null;
      let aiFallbackTimer: number | null = null;
      const timers: number[] = [];

      const cancelWaiting = () => {
        if (waitingRoomId) {
          this.cancelRoom(waitingRoomId, player.id);
          waitingRoomId = null;
        }
      };

      const onPageHide = () => {
        if (!settled) cancelWaiting();
      };

      const cleanupTimers = () => {
        this.triggerAiNowFn = null;
        timers.forEach((t) => window.clearTimeout(t));
        timers.length = 0;
        if (aiFallbackTimer !== null) {
          window.clearTimeout(aiFallbackTimer);
          aiFallbackTimer = null;
        }
        if (queuePollTimer !== null) {
          window.clearTimeout(queuePollTimer);
          queuePollTimer = null;
        }
        signal.removeEventListener("abort", onAbort);
        window.removeEventListener("pagehide", onPageHide);
      };

      const launchAiMatch = () => {
        if (settled) return;
        settled = true;
        this.triggerAiNowFn = null;
        cleanupTimers();
        cancelWaiting();
        const rival = pickRivalForMatch(
          player.zillaId,
          options.aiRating ?? INITIAL_AI_RATING
        );
        this.activeRoomId = `ai-${rival.id}`;
        this.activePlayerId = player.id;
        resolve({
          roomId: `ai-${rival.id}`,
          playerColor: Math.random() < 0.52 ? "w" : "b",
          timeControl: fallbackTc,
          opponent: rival,
          isHuman: false,
          matchMode: "ai",
        });
      };

      const scheduleAiFallback = (totalWindowMs: number) => {
        if (humansOnly) return;
        if (aiFallbackTimer !== null) {
          window.clearTimeout(aiFallbackTimer);
          aiFallbackTimer = null;
        }
        const remainingMs = Math.max(500, totalWindowMs - (Date.now() - seekStartedAt));
        aiFallbackTimer = window.setTimeout(launchAiMatch, remainingMs);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        cancelWaiting();
        reject(new DOMException("Aborted", "AbortError"));
      };

      signal.addEventListener("abort", onAbort, { once: true });
      window.addEventListener("pagehide", onPageHide);
      this.triggerAiNowFn = launchAiMatch;

      const initialFunnel = getQueueFunnelConfig(onlineCount);
      const { min: minElo, max: maxElo } = getQueueEloRange(player.elo, initialFunnel.stage1Diff);

      callbacks.onStatus?.(
        isAny
          ? `Searching all formats for rivals rated ${minElo}–${maxElo} ELO...`
          : `Searching ${timeControl} rivals rated ${minElo}–${maxElo} ELO...`
      );
      timers.push(
        window.setTimeout(() => {
          if (!settled) callbacks.onStatus?.(`Matching closest skill rating near ${player.elo} ELO...`);
        }, Math.min(2500, Math.max(1200, initialFunnel.stage1EndSec * 1000 - 500)))
      );

      if (humansOnly) {
        timers.push(
          window.setTimeout(() => {
            if (!settled) {
              callbacks.onStatus?.(`Expanding to ±${initialFunnel.stage2Diff} ELO across rivals...`);
            }
          }, initialFunnel.stage1EndSec * 1000)
        );
        timers.push(
          window.setTimeout(() => {
            if (!settled) {
              callbacks.onStatus?.(
                isAny
                  ? "Opening to any rival human across all formats..."
                  : `Opening to any rival human in ${timeControl}...`
              );
            }
          }, initialFunnel.stage2EndSec * 1000)
        );
        timers.push(
          window.setTimeout(() => {
            if (!settled) {
              callbacks.onStatus?.(
                isAny
                  ? "Waiting for a real rival in any format (no bots)..."
                  : `Waiting for a real rival in ${timeControl} (no bots)...`
              );
            }
          }, 15_000)
        );
      } else {
        scheduleAiFallback(initialWindowMs);
      }

      const failUnavailable = (message: string) => {
        if (settled) return;
        settled = true;
        cleanupTimers();
        cancelWaiting();
        reject(new MatchmakingUnavailableError(message));
      };

      const runSeek = (attempt: number, reseekCount: number) => {
        if (settled) return;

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
          .then(async (res) => {
            if (settled) return null;
            if (res.status === 403) {
              const errData = (await res.json().catch(() => null)) as
                | { banned?: boolean; error?: string }
                | null;
              if (errData?.banned) {
                failUnavailable(
                  errData.error ||
                    "Fair Play Restriction: Your account is suspended from human matches."
                );
                return null;
              }
            }
            if (res.status === 503) {
              if (humansOnly) {
                failUnavailable(
                  "Live human queue is currently unavailable. Please try again in a moment."
                );
              } else {
                scheduleAiFallback(1500);
              }
              return null;
            }
            if (!res.ok) {
              if (humansOnly) {
                if (attempt < 2) {
                  timers.push(window.setTimeout(() => runSeek(attempt + 1, reseekCount), 2_500));
                } else {
                  failUnavailable(
                    "Could not reach the live matchmaking server. Please try again."
                  );
                }
              }
              return null;
            }
            return res.json();
          })
          .then(
            (
              data:
                | {
                    ok?: boolean;
                    status?: string;
                    roomId?: string;
                    playerColor?: Color;
                    timeControl?: string;
                    opponent?: PlayerSummary;
                    onlineCount?: number;
                    playingCount?: number;
                    searchingCount?: number;
                    sameTcWaitingCount?: number;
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
                  timeControl: normalizeTimeControl(data.timeControl, fallbackTc),
                  opponent: { ...data.opponent, isAI: false },
                  isHuman: true,
                  matchMode: "queue",
                });
                return;
              }
              if (data.status === "waiting" && data.roomId) {
                waitingRoomId = data.roomId;

                if (!humansOnly) {
                  const liveOnline = Math.max(onlineCount, Number(data.onlineCount ?? 1));
                  const livePlaying = Number(data.playingCount ?? 0);
                  const liveSearching = Number(data.searchingCount ?? 0);
                  const liveSameTcWaiting = Number(data.sameTcWaitingCount ?? 0);
                  const targetWindowMs =
                    liveSameTcWaiting >= 2
                      ? 14_000
                      : liveSearching >= 2
                        ? 9_000
                        : totalMatches === 0
                          ? 5_000
                          : liveOnline >= 2 || livePlaying >= 1
                            ? 7_500
                            : 5_000;
                  scheduleAiFallback(targetWindowMs);

                  const liveFunnel = getQueueFunnelConfig(liveOnline);
                  const stage1Ms = liveFunnel.stage1EndSec * 1000;
                  const stage2Ms = liveFunnel.stage2EndSec * 1000;
                  const elapsedMs = Date.now() - seekStartedAt;
                  if (targetWindowMs >= 12_000) {
                    if (elapsedMs < stage1Ms) {
                      timers.push(
                        window.setTimeout(() => {
                          if (!settled) {
                            callbacks.onStatus?.(
                              `Expanding to ±${liveFunnel.stage2Diff} ELO across rivals...`
                            );
                          }
                        }, stage1Ms - elapsedMs)
                      );
                    }
                    if (elapsedMs < stage2Ms) {
                      timers.push(
                        window.setTimeout(() => {
                          if (!settled) {
                            callbacks.onStatus?.(
                              isAny
                                ? "Opening to any rival human across all formats..."
                                : `Opening to any rival human in ${timeControl}...`
                            );
                          }
                        }, stage2Ms - elapsedMs)
                      );
                    }
                    const finalCheckMs = targetWindowMs - 2_000;
                    if (elapsedMs < finalCheckMs) {
                      timers.push(
                        window.setTimeout(() => {
                          if (!settled) {
                            callbacks.onStatus?.(`Final check for a human rival...`);
                          }
                        }, finalCheckMs - elapsedMs)
                      );
                    }
                  } else if (targetWindowMs >= 7_000) {
                    if (elapsedMs < stage1Ms) {
                      timers.push(
                        window.setTimeout(() => {
                          if (!settled) {
                            callbacks.onStatus?.(
                              `Expanding to ±${liveFunnel.stage2Diff} ELO across rivals...`
                            );
                          }
                        }, stage1Ms - elapsedMs)
                      );
                    }
                    const aiNoticeMs = targetWindowMs - 1_800;
                    if (elapsedMs < aiNoticeMs) {
                      timers.push(
                        window.setTimeout(() => {
                          if (!settled) {
                            callbacks.onStatus?.(
                              isAny
                                ? "No human waiting right now — pairing calibrated AI..."
                                : `No human in ${timeControl} queue — pairing calibrated AI...`
                            );
                          }
                        }, aiNoticeMs - elapsedMs)
                      );
                    }
                  } else {
                    const aiNoticeMs = Math.max(2_500, targetWindowMs - 1_600);
                    if (elapsedMs < aiNoticeMs) {
                      timers.push(
                        window.setTimeout(() => {
                          if (!settled) {
                            callbacks.onStatus?.(
                              isAny
                                ? "No human waiting right now — pairing calibrated AI..."
                                : `No human in ${timeControl} queue — pairing calibrated AI...`
                            );
                          }
                        }, aiNoticeMs - elapsedMs)
                      );
                    }
                  }
                }

                const schedulePoll = () => {
                  if (settled || !waitingRoomId) return;
                  const delayMs =
                    humansOnly && Date.now() - seekStartedAt >= 15_000 ? 1500 : 700;
                  queuePollTimer = window.setTimeout(() => {
                    queuePollTimer = null;
                    void pollWaiting();
                  }, delayMs);
                };

                const pollWaiting = async () => {
                  if (settled || !waitingRoomId) return;
                  const activeWaitId = waitingRoomId;
                  try {
                    const pr = await fetch(
                      `/api/matchmaking?roomId=${encodeURIComponent(activeWaitId)}&playerId=${encodeURIComponent(player.id)}`,
                      { cache: "no-store" }
                    );
                    if (settled || waitingRoomId !== activeWaitId) return;
                    if (!pr.ok) {
                      schedulePoll();
                      return;
                    }
                    const pd = (await pr.json()) as {
                      roomId?: string;
                      status?: string;
                      timeControl?: string;
                      playerColor?: Color;
                      opponent?: PlayerSummary | null;
                    };
                    if (settled || waitingRoomId !== activeWaitId) return;
                    if (pd.status === "playing" && pd.opponent) {
                      settled = true;
                      const rid = pd.roomId || activeWaitId;
                      waitingRoomId = null;
                      cleanupTimers();
                      this.startRoomPolling(rid, player.id);
                      resolve({
                        roomId: rid,
                        playerColor: pd.playerColor ?? "w",
                        timeControl: normalizeTimeControl(pd.timeControl, fallbackTc),
                        opponent: { ...pd.opponent, isAI: false },
                        isHuman: true,
                        matchMode: "queue",
                      });
                      return;
                    }
                    if (pd.status === "ended" && humansOnly) {
                      waitingRoomId = null;
                      if (reseekCount < 3) {
                        runSeek(0, reseekCount + 1);
                      } else {
                        failUnavailable(
                          "Live queue session expired. Please try searching again."
                        );
                      }
                      return;
                    }
                  } catch {
                    // ignore transient poll blip
                  }
                  schedulePoll();
                };

                schedulePoll();
              }
            }
          )
          .catch(() => {
            if (settled) return;
            if (humansOnly) {
              if (attempt < 2) {
                timers.push(window.setTimeout(() => runSeek(attempt + 1, reseekCount), 2_500));
              } else {
                failUnavailable(
                  "Could not reach the live matchmaking server. Please try again."
                );
              }
            }
            // when !humansOnly, fall back seamlessly via scheduled aiFallbackTimer
          });
      };

      runSeek(0, 0);
    });
  }

  public async createFriendRoom(
    player: PlayerSummary,
    timeControl: TimeControlId,
    targetUsername?: string
  ): Promise<{ roomId: string; hostColor: Color; timeControl: TimeControlId } | null> {
    try {
      const res = await fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_friend",
          playerId: player.id,
          nickname: player.nickname,
          zillaId: player.zillaId,
          elo: player.elo,
          timeControl,
          ...(targetUsername ? { targetUsername } : {}),
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        ok?: boolean;
        roomId?: string;
        hostColor?: Color;
        timeControl?: TimeControlId;
      };
      if (!data.ok || !data.roomId) return null;
      return {
        roomId: data.roomId,
        hostColor: data.hostColor ?? "w",
        timeControl: data.timeControl ?? timeControl,
      };
    } catch {
      return null;
    }
  }

  public async previewFriendRoom(rawCode: string): Promise<FriendRoomPreview | null> {
    const code = extractRoomCode(rawCode);
    if (!code) return null;
    try {
      const res = await fetch(
        `/api/matchmaking?roomId=${encodeURIComponent(code)}&preview=1`,
        { cache: "no-store" }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as FriendRoomPreview & { ok?: boolean };
      if (!data.ok) return null;
      return data;
    } catch {
      return null;
    }
  }

  public waitForFriend(
    roomId: string,
    playerId: string,
    timeControl: TimeControlId,
    signal: AbortSignal,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<MatchFoundPayload> {
    this.callbacks = callbacks;
    this.stopPolling();

    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        this.cancelRoom(roomId, playerId);
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      let settled = false;
      let pollTimer: number | null = null;

      const clearPollTimer = () => {
        if (pollTimer !== null) {
          window.clearTimeout(pollTimer);
          pollTimer = null;
        }
      };

      const scheduleNext = () => {
        if (settled) return;
        clearPollTimer();
        pollTimer = window.setTimeout(() => {
          pollTimer = null;
          void pollOnce();
        }, 1200);
      };

      const pollOnce = async () => {
        if (settled) return;
        try {
          const res = await fetch(
            `/api/matchmaking?roomId=${encodeURIComponent(roomId)}&playerId=${encodeURIComponent(playerId)}`,
            { cache: "no-store" }
          );
          if (!res.ok) {
            scheduleNext();
            return;
          }
          const data = (await res.json()) as {
            ok?: boolean;
            status?: string;
            playerColor?: Color;
            timeControl?: TimeControlId;
            opponent?: PlayerSummary | null;
          };
          if (!settled && data.ok && data.status === "playing" && data.opponent) {
            settled = true;
            clearPollTimer();
            signal.removeEventListener("abort", onAbort);
            this.startRoomPolling(roomId, playerId);
            resolve({
              roomId,
              playerColor: data.playerColor ?? "w",
              timeControl: data.timeControl ?? timeControl,
              opponent: { ...data.opponent, isAI: false },
              isHuman: true,
              matchMode: "friend",
            });
            return;
          } else if (!settled && data.status === "ended") {
            settled = true;
            clearPollTimer();
            signal.removeEventListener("abort", onAbort);
            reject(new Error("Challenge room closed"));
            return;
          }
        } catch {
          // keep polling
        }
        scheduleNext();
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        clearPollTimer();
        this.cancelRoom(roomId, playerId);
        reject(new DOMException("Aborted", "AbortError"));
      };

      signal.addEventListener("abort", onAbort, { once: true });
      scheduleNext();
    });
  }

  public async joinFriendRoom(
    rawCode: string,
    player: PlayerSummary,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<JoinFriendResult> {
    this.callbacks = callbacks;
    this.stopPolling();
    const roomCode = extractRoomCode(rawCode);
    if (!roomCode) {
      return { status: "expired", message: "Please enter a valid room code." };
    }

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
      if (!res.ok) {
        return { status: "error", message: "Could not reach the game server. Please try again." };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        status?: string;
        roomId?: string;
        playerColor?: Color;
        timeControl?: TimeControlId;
        opponent?: PlayerSummary;
      };
      if (data.ok && data.status === "matched" && data.opponent) {
        this.startRoomPolling(roomCode, player.id);
        return {
          status: "matched",
          match: {
            roomId: roomCode,
            playerColor: data.playerColor ?? "b",
            timeControl: data.timeControl ?? "1+0",
            opponent: { ...data.opponent, isAI: false },
            isHuman: true,
            matchMode: "friend",
          },
        };
      }
      if (data.status === "self") {
        return {
          status: "self",
          message: "You created this room! Share the code or link with a friend to join.",
        };
      }
      if (data.status === "unavailable") {
        return {
          status: "unavailable",
          message: "This room has already started or ended.",
        };
      }
      return {
        status: "expired",
        message: "Room code not found or expired. Double-check the code and try again.",
      };
    } catch {
      return { status: "error", message: "Network error joining challenge. Please try again." };
    }
  }

  private async transmitMove(move: RemoteMovePayload, attempt: number): Promise<void> {
    if (!this.activePlayerId || this.activeRoomId !== move.roomId || this.endedNotified) return;
    const epoch = this.pollEpoch;
    const plyKey = typeof move.index === "number" ? move.index : -1;

    if (plyKey >= 0) {
      const existingTimer = this.retryTimers.get(plyKey);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        this.retryTimers.delete(plyKey);
      }
      this.pendingMoves.set(plyKey, move);
    }

    const scheduleRetry = () => {
      if (
        plyKey < 0 ||
        this.pollEpoch !== epoch ||
        this.activeRoomId !== move.roomId ||
        this.endedNotified ||
        !this.pendingMoves.has(plyKey)
      ) {
        return;
      }
      const delay = MOVE_RETRY_BACKOFF_MS[Math.min(attempt, MOVE_RETRY_BACKOFF_MS.length - 1)];
      const timer = window.setTimeout(() => {
        this.retryTimers.delete(plyKey);
        void this.transmitMove(move, attempt + 1);
      }, delay);
      this.retryTimers.set(plyKey, timer);
    };

    const moveCtrl = new AbortController();
    const moveTimer = window.setTimeout(() => moveCtrl.abort(), 6_000);
    try {
      const res = await fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: Boolean(move.endGame),
        signal: moveCtrl.signal,
        body: JSON.stringify({
          action: "move",
          roomId: move.roomId,
          playerId: this.activePlayerId,
          plyIndex: move.index,
          from: move.from,
          to: move.to,
          promotion: move.promotion,
          clockRemainingMs: move.clockRemainingMs,
          clientThinkMs: move.clientThinkMs,
          tabSwitches: move.tabSwitches,
          blurMs: move.blurMs,
          endGame: move.endGame,
        }),
      });
      if (this.pollEpoch !== epoch || this.activeRoomId !== move.roomId) return;
      if (!res.ok) {
        if (res.status === 400) {
          const errData = (await res.json().catch(() => null)) as
            | { illegal?: boolean; ended?: boolean; winnerColor?: string | null; endReason?: string | null }
            | null;
          if (errData?.illegal) {
            if (plyKey >= 0) {
              this.pendingMoves.delete(plyKey);
              const timer = this.retryTimers.get(plyKey);
              if (timer !== undefined) {
                window.clearTimeout(timer);
                this.retryTimers.delete(plyKey);
              }
            }
            this.resolveMoveAck(plyKey, { ok: false, illegal: true });
            return;
          }
        }
        scheduleRetry();
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        ended?: boolean;
        flagged?: boolean;
        conflict?: boolean;
        outOfOrder?: boolean;
        movesCount?: number;
        winnerColor?: string | null;
        endReason?: string | null;
        whiteMs?: number;
        blackMs?: number;
        lastMoveTs?: number | null;
        serverNow?: number;
      };
      if (this.pollEpoch !== epoch || this.activeRoomId !== move.roomId) return;
      if (data.ok) {
        if (plyKey >= 0) {
          this.pendingMoves.delete(plyKey);
          const timer = this.retryTimers.get(plyKey);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            this.retryTimers.delete(plyKey);
          }
          this.seenMoves = Math.max(this.seenMoves, plyKey + 1);
          if (
            typeof data.whiteMs === "number" &&
            typeof data.blackMs === "number" &&
            typeof data.movesCount === "number" &&
            typeof data.serverNow === "number"
          ) {
            this.callbacks.onClockSync?.({
              roomId: move.roomId,
              whiteMs: data.whiteMs,
              blackMs: data.blackMs,
              totalMoves: data.movesCount,
              lastMoveTs: data.lastMoveTs ?? null,
              serverNow: data.serverNow,
            });
          }
          this.resolveMoveAck(plyKey, {
            ok: true,
            ended: Boolean(data.ended),
            winnerColor: data.winnerColor ?? null,
            endReason: data.endReason ?? null,
          });
          if (data.ended || move.endGame) {
            this.endedNotified = true;
            this.stopPolling();
            return;
          }
          if (typeof data.movesCount === "number" && data.movesCount > plyKey + 1) {
            this.scheduleTickFn?.(50);
          }
        } else if (data.ended || move.endGame) {
          this.endedNotified = true;
          this.stopPolling();
        }
        return;
      }
      if (data.flagged) {
        if (plyKey >= 0) {
          this.pendingMoves.delete(plyKey);
          const timer = this.retryTimers.get(plyKey);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            this.retryTimers.delete(plyKey);
          }
        }
        this.resolveMoveAck(plyKey, {
          ok: false,
          flagged: true,
          ended: true,
          winnerColor: data.winnerColor ?? null,
          endReason: data.endReason ?? "Timeout (Flagged)",
        });
        if (
          typeof data.whiteMs === "number" &&
          typeof data.blackMs === "number" &&
          typeof data.movesCount === "number" &&
          typeof data.serverNow === "number"
        ) {
          this.callbacks.onClockSync?.({
            roomId: move.roomId,
            whiteMs: data.whiteMs,
            blackMs: data.blackMs,
            totalMoves: data.movesCount,
            lastMoveTs: data.lastMoveTs ?? null,
            serverNow: data.serverNow,
          });
        }
        if (!this.endedNotified) {
          this.endedNotified = true;
          this.stopPolling();
          this.callbacks.onRemoteEnd?.({
            roomId: move.roomId,
            winnerColor: data.winnerColor ?? null,
            reason: data.endReason ?? "Timeout (Flagged)",
          });
        }
        return;
      }
      if (data.ended || data.conflict) {
        if (plyKey >= 0) {
          this.pendingMoves.delete(plyKey);
          const timer = this.retryTimers.get(plyKey);
          if (timer !== undefined) {
            window.clearTimeout(timer);
            this.retryTimers.delete(plyKey);
          }
        }
        this.resolveMoveAck(plyKey, {
          ok: false,
          ended: Boolean(data.ended),
          winnerColor: data.winnerColor ?? null,
          endReason: data.endReason ?? null,
        });
        this.scheduleTickFn?.(50);
        return;
      }
      if (data.outOfOrder) {
        scheduleRetry();
      }
    } catch {
      scheduleRetry();
    } finally {
      window.clearTimeout(moveTimer);
    }
  }

  public sendMove(move: RemoteMovePayload): void {
    if (!this.activePlayerId || move.roomId.startsWith("ai-") || move.roomId.startsWith("friend-")) return;
    this.setPollingState(this.fastPolling, false);
    void this.transmitMove(move, 0);
  }

  public sendMoveAndAwaitAck(move: RemoteMovePayload, timeoutMs = 4500): Promise<MoveAckResult> {
    if (!this.activePlayerId || move.roomId.startsWith("ai-") || move.roomId.startsWith("friend-")) {
      return Promise.resolve({ ok: true });
    }
    const plyKey = typeof move.index === "number" ? move.index : -1;
    if (plyKey < 0) {
      this.sendMove(move);
      return Promise.resolve({ ok: true });
    }
    return new Promise<MoveAckResult>((resolve) => {
      let settled = false;
      const done = (result: MoveAckResult) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (this.moveAckWaiters.get(plyKey) === done) {
          this.moveAckWaiters.delete(plyKey);
        }
        resolve(result);
      };
      const timer = window.setTimeout(() => done({ ok: false, ended: false }), timeoutMs);
      this.moveAckWaiters.set(plyKey, done);
      this.setPollingState(this.fastPolling, false);
      void this.transmitMove(move, 0);
    });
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
    const playerId = this.activePlayerId;
    this.stopPolling();
    if (!playerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) return;
    const payload = JSON.stringify({
      action: "resign",
      roomId,
      playerId,
    });
    const send = (retriesLeft: number) => {
      fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        keepalive: true,
      }).catch(() => {
        if (retriesLeft > 0) {
          window.setTimeout(() => send(retriesLeft - 1), 600);
        }
      });
    };
    send(1);
  }

  public async endRoom(
    roomId: string,
    winnerColor: "w" | "b" | "d" | "a",
    reason: string,
    expectedPly?: number
  ): Promise<EndRoomResult> {
    if (roomId.startsWith("ai-") || roomId.startsWith("friend-")) {
      this.stopPolling();
      return {};
    }
    try {
      const res = await fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "end_room",
          roomId,
          playerId: this.activePlayerId ?? undefined,
          winnerColor,
          reason,
          ...(typeof expectedPly === "number" ? { expectedPly } : {}),
        }),
      });
      if (!res.ok) return { rejected: true, reason: "NETWORK_ERROR" };
      const data = (await res.json()) as EndRoomResult & { ok?: boolean };
      if (!data.rejected) {
        this.stopPolling();
      }
      return data;
    } catch {
      return { rejected: true, reason: "NETWORK_ERROR" };
    }
  }

  public async verifyRoomBeforeFlag(
    roomId: string,
    playerId: string,
    expectedPly: number
  ): Promise<FlagVerifyResult> {
    // Never falsely flag the opponent if one of our own moves has not yet been confirmed by the server
    if (this.pendingMoves.size > 0) {
      const earliestPly = Math.min(...Array.from(this.pendingMoves.keys()));
      if (!this.retryTimers.has(earliestPly)) {
        const pendingMove = this.pendingMoves.get(earliestPly);
        if (pendingMove) {
          void this.transmitMove(pendingMove, 0);
        }
      }
      return { canFlag: false, totalMoves: expectedPly, status: "playing", winnerColor: null, endReason: null };
    }
    try {
      const sinceMove = this.callbacks.getLocalPly
        ? this.callbacks.getLocalPly(roomId)
        : expectedPly;
      const res = await fetch(
        `/api/matchmaking?roomId=${encodeURIComponent(roomId)}&playerId=${encodeURIComponent(
          playerId
        )}&sinceMove=${sinceMove}&sinceReactionTs=${this.seenReactionTs}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        return {
          canFlag: false,
          totalMoves: expectedPly,
          status: "playing",
          winnerColor: null,
          endReason: null,
          networkError: true,
        };
      }
      const data = (await res.json()) as {
        ok?: boolean;
        status?: string;
        totalMoves?: number;
        whiteMs?: number;
        blackMs?: number;
        lastMoveTs?: number | null;
        serverNow?: number;
        newMoves?: Array<{ index?: number; from: string; to: string; promotion?: string; clockMs: number }>;
        winnerColor?: string | null;
        endReason?: string | null;
      };
      if (!data.ok) {
        return { canFlag: false, totalMoves: expectedPly, status: "playing", winnerColor: null, endReason: null };
      }
      if (Array.isArray(data.newMoves) && data.newMoves.length > 0 && this.activeRoomId === roomId) {
        let maxDeliveredIndex = -1;
        for (const m of data.newMoves) {
          if (typeof m.index === "number" && m.index > maxDeliveredIndex) {
            maxDeliveredIndex = m.index;
          }
          if (this.activeRoomId !== roomId) break;
          this.callbacks.onRemoteMove?.({
            roomId,
            index: m.index,
            from: m.from,
            to: m.to,
            promotion: m.promotion,
            clockRemainingMs: m.clockMs,
          });
        }
        this.seenMoves = this.callbacks.getLocalPly
          ? this.callbacks.getLocalPly(roomId)
          : Math.max(this.seenMoves, maxDeliveredIndex + 1);
      }
      if (
        this.pendingMoves.size === 0 &&
        this.activeRoomId === roomId &&
        typeof data.whiteMs === "number" &&
        typeof data.blackMs === "number" &&
        typeof data.totalMoves === "number" &&
        typeof data.serverNow === "number"
      ) {
        this.callbacks.onClockSync?.({
          roomId,
          whiteMs: data.whiteMs,
          blackMs: data.blackMs,
          totalMoves: data.totalMoves,
          lastMoveTs: data.lastMoveTs ?? null,
          serverNow: data.serverNow,
        });
      }
      const totalMoves = typeof data.totalMoves === "number" ? data.totalMoves : expectedPly;
      return {
        canFlag: data.status === "playing" && totalMoves <= expectedPly,
        totalMoves,
        status: data.status ?? "playing",
        winnerColor: data.winnerColor ?? null,
        endReason: data.endReason ?? null,
        whiteMs: data.whiteMs,
        blackMs: data.blackMs,
        lastMoveTs: data.lastMoveTs ?? null,
        serverNow: data.serverNow,
      };
    } catch {
      return {
        canFlag: false,
        totalMoves: expectedPly,
        status: "playing",
        winnerColor: null,
        endReason: null,
        networkError: true,
      };
    }
  }

  public notifyPageLeave(roomId: string): void {
    if (!roomId || !this.activePlayerId || this.endedNotified) return;
    const payload = JSON.stringify({
      action: "leave_playing",
      roomId,
      playerId: this.activePlayerId,
    });
    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const blob = new Blob([payload], { type: "application/json" });
        if (navigator.sendBeacon("/api/matchmaking", blob)) {
          return;
        }
      }
    } catch {
      // fall through to keepalive fetch
    }
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  }

  public cancelRoom(roomId: string, playerId: string): void {
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", roomId, playerId }),
      keepalive: true,
    }).catch(() => {});
  }

  public async offerRematch(
    roomId: string,
    playerId: string,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<{
    status: "offered" | "accepted" | "declined" | "unavailable";
    match?: MatchFoundPayload;
  }> {
    if (!roomId || !playerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) {
      return { status: "unavailable" };
    }
    try {
      const res = await fetch("/api/matchmaking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rematch_offer", roomId, playerId }),
      });
      if (!res.ok) return { status: "unavailable" };
      const data = (await res.json()) as {
        ok?: boolean;
        status?: "offered" | "accepted" | "declined" | "unavailable";
        roomId?: string;
        playerColor?: Color;
        timeControl?: TimeControlId;
        mode?: "queue" | "friend";
        opponent?: PlayerSummary;
      };
      if (!data.ok) return { status: "unavailable" };
      if (data.status === "accepted" && data.roomId && data.opponent && data.timeControl) {
        this.callbacks = callbacks;
        this.startRoomPolling(data.roomId, playerId);
        return {
          status: "accepted",
          match: {
            roomId: data.roomId,
            playerColor: data.playerColor ?? "w",
            timeControl: data.timeControl,
            opponent: { ...data.opponent, isAI: false },
            isHuman: true,
            matchMode: data.mode ?? "queue",
          },
        };
      }
      if (data.status === "declined") return { status: "declined" };
      if (data.status === "offered") return { status: "offered" };
      return { status: "unavailable" };
    } catch {
      return { status: "unavailable" };
    }
  }

  public async pollRematchStatus(
    roomId: string,
    playerId: string,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<{
    status: "idle" | "offered_by_me" | "offered_by_opponent" | "accepted" | "declined" | "unavailable";
    match?: MatchFoundPayload;
  }> {
    if (!roomId || !playerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) {
      return { status: "unavailable" };
    }
    try {
      const res = await fetch(
        `/api/matchmaking?roomId=${encodeURIComponent(roomId)}&playerId=${encodeURIComponent(playerId)}&rematch=1`,
        { cache: "no-store" }
      );
      if (!res.ok) return { status: "unavailable" };
      const data = (await res.json()) as {
        ok?: boolean;
        rematchState?:
          | "idle"
          | "offered_by_me"
          | "offered_by_opponent"
          | "accepted"
          | "declined"
          | "unavailable";
        roomId?: string;
        playerColor?: Color;
        timeControl?: TimeControlId;
        mode?: "queue" | "friend";
        opponent?: PlayerSummary;
      };
      if (!data.ok || !data.rematchState) return { status: "unavailable" };
      if (data.rematchState === "accepted" && data.roomId && data.opponent && data.timeControl) {
        this.callbacks = callbacks;
        this.startRoomPolling(data.roomId, playerId);
        return {
          status: "accepted",
          match: {
            roomId: data.roomId,
            playerColor: data.playerColor ?? "w",
            timeControl: data.timeControl,
            opponent: { ...data.opponent, isAI: false },
            isHuman: true,
            matchMode: data.mode ?? "queue",
          },
        };
      }
      return { status: data.rematchState };
    } catch {
      return { status: "unavailable" };
    }
  }

  public cancelRematch(roomId: string, playerId: string): void {
    if (!roomId || !playerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) return;
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rematch_cancel", roomId, playerId }),
      keepalive: true,
    }).catch(() => {});
  }

  public declineRematch(roomId: string, playerId: string): void {
    if (!roomId || !playerId || roomId.startsWith("ai-") || roomId.startsWith("friend-")) return;
    fetch("/api/matchmaking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rematch_decline", roomId, playerId }),
      keepalive: true,
    }).catch(() => {});
  }

  public async resumeActiveRoom(
    playerId: string,
    callbacks: MatchmakingCallbacks = {}
  ): Promise<ActiveRoomSnapshot | null> {
    if (!playerId) return null;
    try {
      const res = await fetch(
        `/api/matchmaking?active=1&playerId=${encodeURIComponent(playerId)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return null;
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        activeRoom?: ActiveRoomSnapshot | null;
      } | null;
      if (!data?.ok || !data.activeRoom || !data.activeRoom.roomId || !data.activeRoom.opponent) {
        return null;
      }
      const room = data.activeRoom;
      const normalizedMoves = Array.isArray(room.moves) ? room.moves : [];
      const snapshot: ActiveRoomSnapshot = {
        ...room,
        timeControl: normalizeTimeControl(room.timeControl),
        matchMode: room.matchMode === "friend" ? "friend" : "queue",
        opponent: { ...room.opponent, isAI: false },
        moves: normalizedMoves,
      };
      this.callbacks = callbacks;
      this.startRoomPolling(snapshot.roomId, playerId, normalizedMoves.length);
      return snapshot;
    } catch {
      return null;
    }
  }

  public cleanup(): void {
    this.stopPolling();
    this.triggerAiNowFn = null;
    this.pendingMoves.clear();
    this.moveAckWaiters.clear();
    this.fastPolling = false;
    this.isMyTurn = false;
    this.activeRoomId = null;
    this.callbacks = {};
  }
}

export const matchmakingProvider: MatchmakingProvider = new ApiMatchmakingProvider();
