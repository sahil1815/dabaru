"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DISTRICTS, DISTRICT_MAP, type District, getDistrictById } from "@/data/districts";
import { AI_OPPONENT_ZILLA_ID, generateDefaultHandle, type TickerItem } from "@/data/rivals";
import {
  calculatePersonalEloDeltaForMatch,
  calculateZillaEloDelta,
  computeNextAiRating,
  INITIAL_AI_RATING,
  MAX_AI_RATING,
  MIN_AI_RATING,
  type MatchOutcome,
} from "./elo";

import {
  TIME_CONTROLS,
  TIME_CONTROL_IDS,
  normalizeTimeControl,
  type QueueTimeControl,
  type TimeControlId,
  type TimeControlConfig,
} from "./timeControls";

export {
  TIME_CONTROLS,
  TIME_CONTROL_IDS,
  normalizeTimeControl,
  type QueueTimeControl,
  type TimeControlId,
  type TimeControlConfig,
};

export interface PlayerProfile {
  nickname: string;
  zillaId: string;
  zillaChangesUsed: number;
  personalElo: number;
  aiRating: number;
  winStreak: number;
  bestStreak: number;
  todayZillaElo: number;
  wins: number;
  losses: number;
  draws: number;
  preferredTimeControl: TimeControlId;
  feedbackPromptSeen?: boolean;
  onboarded: boolean;
  isRegistered?: boolean;
  email?: string | null;
  isBanned?: boolean;
  banReason?: string | null;
  bannedAt?: string | null;
  banRef?: string | null;
}

export type PlayerActivity = "lobby" | "searching" | "playing";

export interface ActivityMeta {
  timeControl?: TimeControlId | null;
  isAi?: boolean;
}

export interface AuthActionResult {
  ok: boolean;
  nickname?: string;
  error?: string;
  suggestion?: string;
  code?: string;
}

export interface ZillaStanding {
  id: string;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  prevRank: number;
  activePlayers: number;
}

export interface RankedZilla extends District {
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  totalGames: number;
  winRate: number;
  rank: number;
  prevRank: number;
  rankDelta: number;
  activePlayers: number;
}

export interface MatchImpact {
  outcome: MatchOutcome;
  personalDelta: number;
  newPersonalElo: number;
  zillaDelta: number;
  newZillaElo: number;
  oldRank: number;
  newRank: number;
  rankDelta: number;
  opponentZillaId: string | null;
  opponentZillaDelta: number;
  overtakenName: string | null;
  savedToDb?: boolean;
  /** True when this pair passed the daily rated-game limit, so ratings did not move */
  unrated?: boolean;
}

const PLAYER_ID_KEY = "dabaru_player_id_v1";
const SESSION_ID_KEY = "dabaru_session_id_v1";
const PROFILE_KEY = "dabaru_profile_v1";
const STANDINGS_KEY = "dabaru_standings_v1";
const TICKER_KEY = "dabaru_ticker_v1";
const SYNC_CHANNEL = "dabaru_sync";
const AUTO_RELOAD_GUARD_KEY = "dabaru_auto_reload_v1";
const AUTO_RELOAD_COOLDOWN_MS = 30_000;
const AUTO_RELOAD_SAME_BUILD_SUPPRESS_MS = 5 * 60_000;
const VERSION_CHECK_THROTTLE_MS = 10_000;

function randomId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  return `${prefix}-${rand}`;
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms));
}

function buildBaselineStandings(): Record<string, ZillaStanding> {
  const sorted = [...DISTRICTS].sort((a, b) => a.name.localeCompare(b.name));
  const map: Record<string, ZillaStanding> = {};
  sorted.forEach((d, idx) => {
    map[d.id] = {
      id: d.id,
      elo: 1200,
      wins: 0,
      losses: 0,
      draws: 0,
      prevRank: idx + 1,
      activePlayers: 0,
    };
  });
  return map;
}

function buildDefaultProfile(): PlayerProfile {
  return {
    nickname: "DhakaKnight99",
    zillaId: "dhaka",
    zillaChangesUsed: 0,
    personalElo: 1200,
    aiRating: INITIAL_AI_RATING,
    winStreak: 0,
    bestStreak: 0,
    todayZillaElo: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    preferredTimeControl: "1+0",
    onboarded: false,
  };
}

function rankStandings(standings: Record<string, ZillaStanding>): RankedZilla[] {
  const list = DISTRICTS.map((d) => {
    const s = standings[d.id];
    const elo = s?.elo ?? 1200;
    const wins = s?.wins ?? 0;
    const losses = s?.losses ?? 0;
    const draws = s?.draws ?? 0;
    const totalGames = wins + losses + draws;
    const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 1000) / 10 : 0;
    return {
      ...d,
      elo,
      wins,
      losses,
      draws,
      totalGames,
      winRate,
      prevRank: s?.prevRank ?? 32,
      activePlayers: s?.activePlayers ?? 0,
      rank: 0,
      rankDelta: 0,
    };
  });

  list.sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.name.localeCompare(b.name);
  });

  return list.map((item, idx) => {
    const rank = idx + 1;
    return {
      ...item,
      rank,
      rankDelta: item.prevRank - rank,
    };
  });
}

export interface QueueTcActivity {
  waiting: number;
  playing: number;
}

export type QueueActivityMap = Record<TimeControlId, QueueTcActivity>;

function buildEmptyQueueActivity(): QueueActivityMap {
  return Object.fromEntries(
    TIME_CONTROL_IDS.map((tc) => [tc, { waiting: 0, playing: 0 }])
  ) as QueueActivityMap;
}

export interface IncomingFriendChallenge {
  roomId: string;
  hostName: string;
  hostZillaId: string;
  hostElo: number;
  timeControl: TimeControlId;
}

interface DabaruContextValue {
  hydrated: boolean;
  dbConnected: boolean;
  playerId: string;
  totalMatches: number;
  profile: PlayerProfile;
  rankedZillas: RankedZilla[];
  ticker: TickerItem[];
  onlineCount: number;
  queueActivity: QueueActivityMap;
  anyWaitingCount: number;
  totalWaitingRivals: number;
  pendingFriendRequests: number;
  onlineFriendsCount: number;
  incomingFriendChallenge: IncomingFriendChallenge | null;
  lastSyncError: string | null;
  updateAvailable: boolean;
  applyPendingUpdate: () => boolean;
  selectedMapZillaId: string | null;
  setSelectedMapZillaId: (id: string | null) => void;
  updateProfile: (patch: Partial<PlayerProfile>) => void;
  completeOnboarding: (zillaId: string, nickname: string, tc: TimeControlId) => Promise<AuthActionResult>;
  signupAccount: (payload: {
    username: string;
    password: string;
    email?: string;
    zillaId?: string;
    preferredTimeControl?: TimeControlId;
  }) => Promise<AuthActionResult>;
  loginAccount: (payload: { identifier: string; password: string }) => Promise<AuthActionResult>;
  logoutAccount: () => Promise<void>;
  setActivity: (activity: PlayerActivity, meta?: ActivityMeta) => void;
  recordMatchResult: (
    outcome: MatchOutcome,
    opponentElo: number,
    opponentZillaId: string,
    opponentName: string,
    timeControl: TimeControlId,
    meta?: { roomId?: string | null; reason?: string; movesCount?: number; finalFen?: string; isAI?: boolean; matchMode?: "ai" | "queue" | "friend"; playerColor?: "w" | "b"; movesSan?: string }
  ) => Promise<MatchImpact>;
  refreshState: () => Promise<void>;
  getRankedZilla: (id: string) => RankedZilla;
}

const DabaruContext = createContext<DabaruContextValue | null>(null);

export function DabaruProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [dbConnected, setDbConnected] = useState(false);
  const [playerId, setPlayerId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [totalMatches, setTotalMatches] = useState(0);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PlayerProfile>(buildDefaultProfile);
  const [standings, setStandings] = useState<Record<string, ZillaStanding>>(buildBaselineStandings);
  const [ticker, setTicker] = useState<TickerItem[]>([]);
  const [onlineCount, setOnlineCount] = useState(1);
  const [queueActivity, setQueueActivity] = useState<QueueActivityMap>(buildEmptyQueueActivity);
  const [anyWaitingCount, setAnyWaitingCount] = useState(0);
  const [totalWaitingRivals, setTotalWaitingRivals] = useState(0);
  const [pendingFriendRequests, setPendingFriendRequests] = useState(0);
  const [onlineFriendsCount, setOnlineFriendsCount] = useState(0);
  const [incomingFriendChallenge, setIncomingFriendChallenge] = useState<IncomingFriendChallenge | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [selectedMapZillaId, setSelectedMapZillaId] = useState<string | null>(null);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const playerIdRef = useRef("");
  const sessionIdRef = useRef("");
  const profileRef = useRef<PlayerProfile>(profile);
  const standingsRef = useRef<Record<string, ZillaStanding>>(standings);
  const dbConnectedRef = useRef(false);
  // Monotonic sequence guard so stale background polls never overwrite newer local mutations
  const mutationSeqRef = useRef(0);
  const savingMatchRef = useRef(false);
  const autoHealedProfileRef = useRef(false);
  const activityRef = useRef<PlayerActivity>("lobby");
  const activityMetaRef = useRef<{ timeControl: TimeControlId | null; isAi: boolean }>({
    timeControl: null,
    isAi: false,
  });
  const initialBuildIdRef = useRef<string | null>(null);
  const latestBuildIdRef = useRef<string | null>(null);
  const lastVersionCheckRef = useRef(0);
  const reloadingRef = useRef(false);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    standingsRef.current = standings;
  }, [standings]);

  useEffect(() => {
    dbConnectedRef.current = dbConnected;
  }, [dbConnected]);

  const persistProfile = useCallback((next: PlayerProfile) => {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const persistStandings = useCallback((next: Record<string, ZillaStanding>, broadcast = true) => {
    try {
      localStorage.setItem(STANDINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (broadcast) channelRef.current?.postMessage({ type: "standings", standings: next });
  }, []);

  const persistTicker = useCallback((next: TickerItem[], broadcast = true) => {
    try {
      localStorage.setItem(TICKER_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (broadcast) channelRef.current?.postMessage({ type: "ticker", ticker: next });
  }, []);

  const syncProfileToDb = useCallback(async (next: PlayerProfile): Promise<AuthActionResult> => {
    const pid = playerIdRef.current;
    if (!pid) return { ok: false, error: "Missing player ID." };
    const retryDelays = [400, 900];
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch("/api/profile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            playerId: pid,
            nickname: next.nickname,
            zillaId: next.zillaId,
            preferredTimeControl: next.preferredTimeControl,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          dbConnected?: boolean;
          code?: string;
          error?: string;
          suggestion?: string;
          playerId?: string;
          profile?: PlayerProfile;
        };
        if (res.status === 429) {
          return {
            ok: false,
            code: "RATE_LIMITED",
            error: data.error || "Too many requests. Please wait a moment and try again.",
          };
        }
        if (res.status === 409 || res.status === 403 || res.status === 400 || res.status === 401) {
          return {
            ok: false,
            code: data.code,
            error: data.error || "Could not save username.",
            suggestion: data.suggestion,
          };
        }
        if (res.ok && data.ok !== false && data.dbConnected) {
          setDbConnected(true);
          setLastSyncError(null);
          if (data.playerId) {
            playerIdRef.current = data.playerId;
            setPlayerId(data.playerId);
            try {
              localStorage.setItem(PLAYER_ID_KEY, data.playerId);
            } catch {
              // ignore
            }
          }
          if (data.profile) {
            profileRef.current = data.profile;
            setProfile(data.profile);
            persistProfile(data.profile);
          }
          return { ok: true, nickname: data.profile?.nickname ?? next.nickname };
        }
      } catch {
        // retry after brief backoff on transient network error
      }
      if (attempt < retryDelays.length) await sleep(retryDelays[attempt]);
    }
    return {
      ok: false,
      code: "NETWORK_ERROR",
      error: "Temporary server issue saving profile. Please try again.",
    };
  }, [persistProfile]);

  const observeServerBuildId = useCallback((serverBuildId?: string | null) => {
    const clean = typeof serverBuildId === "string" ? serverBuildId.trim() : "";
    if (!clean || clean === "development") return;
    if (initialBuildIdRef.current === null) {
      initialBuildIdRef.current = clean;
      return;
    }
    if (clean !== initialBuildIdRef.current) {
      latestBuildIdRef.current = clean;
      setUpdateAvailable(true);
    }
  }, []);

  const checkForAppUpdate = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && now - lastVersionCheckRef.current < VERSION_CHECK_THROTTLE_MS) {
        return;
      }
      lastVersionCheckRef.current = now;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        observeServerBuildId(data.buildId);
      } catch {
        // ignore transient network error
      }
    },
    [observeServerBuildId]
  );

  const applyPendingUpdate = useCallback((): boolean => {
    if (typeof window === "undefined") return false;
    if (reloadingRef.current) return false;
    const targetBuildId = latestBuildIdRef.current;
    if (!targetBuildId || targetBuildId === initialBuildIdRef.current) return false;
    if (activityRef.current !== "lobby" || savingMatchRef.current) return false;

    const now = Date.now();
    try {
      const raw = sessionStorage.getItem(AUTO_RELOAD_GUARD_KEY);
      if (raw) {
        const prev = JSON.parse(raw) as { buildId?: string; at?: number };
        const age = typeof prev.at === "number" ? now - prev.at : Infinity;
        if (age < AUTO_RELOAD_COOLDOWN_MS) return false;
        if (prev.buildId === targetBuildId && age < AUTO_RELOAD_SAME_BUILD_SUPPRESS_MS) {
          return false;
        }
      }
      sessionStorage.setItem(
        AUTO_RELOAD_GUARD_KEY,
        JSON.stringify({ buildId: targetBuildId, at: now })
      );
    } catch {
      // If sessionStorage is unavailable, still allow a single in-memory guarded reload
    }

    reloadingRef.current = true;
    window.location.reload();
    return true;
  }, []);

  const fetchServerState = useCallback(async (pid?: string) => {
    const idToUse = pid ?? playerIdRef.current;
    const startSeq = mutationSeqRef.current;
    try {
      const params = new URLSearchParams();
      if (idToUse) params.set("playerId", idToUse);
      if (profileRef.current.zillaId) params.set("zillaId", profileRef.current.zillaId);
      const qs = params.toString() ? `?${params.toString()}` : "";
      const res = await fetch(`/api/state${qs}`, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        dbConnected?: boolean;
        buildId?: string;
        standings?: Record<string, ZillaStanding>;
        ticker?: TickerItem[];
        onlineCount?: number;
        queueActivity?: Partial<QueueActivityMap>;
        anyWaitingCount?: number;
        totalWaitingRivals?: number;
        pendingFriendRequests?: number;
        onlineFriendsCount?: number;
        incomingFriendChallenge?: IncomingFriendChallenge | null;
        totalMatches?: number;
        playerId?: string | null;
        profile?: PlayerProfile | null;
      } | null;
      if (data) {
        observeServerBuildId(data.buildId);
      }
      if (!res.ok || !data) return false;
      if (!data.dbConnected) {
        setDbConnected(false);
        return false;
      }
      setDbConnected(true);
      setLastSyncError(null);

      // Don't clobber standings/ticker while a match write transaction is actively running
      if (!savingMatchRef.current && mutationSeqRef.current === startSeq) {
        if (data.standings) {
          setStandings(data.standings);
          persistStandings(data.standings, false);
        }
        if (Array.isArray(data.ticker)) {
          setTicker(data.ticker);
          persistTicker(data.ticker, false);
        }
        if (typeof data.totalMatches === "number") {
          setTotalMatches(data.totalMatches);
        }
      }

      if (typeof data.onlineCount === "number") {
        setOnlineCount(Math.max(1, data.onlineCount));
      }
      if (data.queueActivity) {
        const qa = data.queueActivity;
        setQueueActivity(
          Object.fromEntries(
            TIME_CONTROL_IDS.map((tc) => [
              tc,
              {
                waiting: Number(qa[tc]?.waiting ?? 0),
                playing: Number(qa[tc]?.playing ?? 0),
              },
            ])
          ) as QueueActivityMap
        );
      }
      if (typeof data.anyWaitingCount === "number") {
        setAnyWaitingCount(Math.max(0, data.anyWaitingCount));
      }
      if (typeof data.totalWaitingRivals === "number") {
        setTotalWaitingRivals(Math.max(0, data.totalWaitingRivals));
      }
      if (typeof data.pendingFriendRequests === "number") {
        setPendingFriendRequests(Math.max(0, data.pendingFriendRequests));
      }
      if (typeof data.onlineFriendsCount === "number") {
        setOnlineFriendsCount(Math.max(0, data.onlineFriendsCount));
      }
      if (data.incomingFriendChallenge !== undefined) {
        setIncomingFriendChallenge(data.incomingFriendChallenge);
      }

      // Only apply server profile if no newer local profile/match mutation occurred mid-flight
      if (mutationSeqRef.current === startSeq) {
        if (data.playerId && data.profile?.isRegistered) {
          playerIdRef.current = data.playerId;
          setPlayerId(data.playerId);
          try {
            localStorage.setItem(PLAYER_ID_KEY, data.playerId);
          } catch {
            // ignore
          }
        }
        if (data.profile) {
          profileRef.current = data.profile;
          setProfile(data.profile);
          persistProfile(data.profile);
        } else if (profileRef.current.onboarded && !profileRef.current.isRegistered && !autoHealedProfileRef.current) {
          // Auto-heal: previously onboarded local guest missing from MySQL -> persist now!
          autoHealedProfileRef.current = true;
          syncProfileToDb(profileRef.current);
        }
      }
      return true;
    } catch {
      setDbConnected(false);
      return false;
    }
  }, [observeServerBuildId, persistProfile, persistStandings, persistTicker, syncProfileToDb]);

  const sendHeartbeat = useCallback(
    async (
      sid?: string,
      zillaId?: string,
      actOverride?: PlayerActivity,
      metaOverride?: { timeControl: TimeControlId | null; isAi: boolean }
    ) => {
      const s = sid ?? sessionIdRef.current;
      const z = zillaId ?? profileRef.current.zillaId;
      const act = actOverride ?? activityRef.current;
      const meta = metaOverride ?? activityMetaRef.current;
      if (!s) return;
      try {
        const res = await fetch("/api/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: s,
            zillaId: z,
            playerId: playerIdRef.current || undefined,
            activity: act,
            timeControl: act === "playing" ? meta.timeControl : null,
            isAi: act === "playing" ? meta.isAi : false,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { dbConnected?: boolean; onlineCount?: number };
        if (data.dbConnected && typeof data.onlineCount === "number") {
          setOnlineCount(Math.max(1, data.onlineCount));
        }
      } catch {
        // ignore transient blip
      }
    },
    []
  );

  const setActivity = useCallback(
    (activity: PlayerActivity, meta?: ActivityMeta) => {
      const nextMeta = {
        timeControl: activity === "playing" ? (meta?.timeControl ?? null) : null,
        isAi: activity === "playing" && Boolean(meta?.isAi),
      };
      if (
        activityRef.current === activity &&
        activityMetaRef.current.timeControl === nextMeta.timeControl &&
        activityMetaRef.current.isAi === nextMeta.isAi
      ) {
        return;
      }
      activityRef.current = activity;
      activityMetaRef.current = nextMeta;
      sendHeartbeat(sessionIdRef.current, profileRef.current.zillaId, activity, nextMeta);
    },
    [sendHeartbeat]
  );

  // Hydrate stable IDs, local cache, then pull authoritative MySQL state
  useEffect(() => {
    let pid = "";
    let sid = "";
    try {
      // One-time guest ID handoff when arriving from dabaru.vercel.app/#pid=...
      if (typeof window !== "undefined" && window.location.hash.startsWith("#pid=")) {
        const rawIncoming = decodeURIComponent(window.location.hash.slice(5)).trim();
        const isValidPid = /^[a-zA-Z0-9_-]{6,64}$/.test(rawIncoming);
        let alreadyOnboarded = false;
        try {
          const existingRaw = localStorage.getItem(PROFILE_KEY);
          if (existingRaw) {
            const existingParsed = JSON.parse(existingRaw) as Partial<PlayerProfile>;
            alreadyOnboarded = Boolean(existingParsed.onboarded);
          }
        } catch {
          // ignore
        }
        if (isValidPid && !alreadyOnboarded) {
          localStorage.setItem(PLAYER_ID_KEY, rawIncoming);
          localStorage.removeItem(PROFILE_KEY);
        }
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }

      pid = localStorage.getItem(PLAYER_ID_KEY) || "";
      if (!pid) {
        pid = randomId("u");
        localStorage.setItem(PLAYER_ID_KEY, pid);
      }
      sid = sessionStorage.getItem(SESSION_ID_KEY) || "";
      if (!sid) {
        sid = randomId("s");
        sessionStorage.setItem(SESSION_ID_KEY, sid);
      }

      const rawProfile = localStorage.getItem(PROFILE_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile) as Partial<PlayerProfile>;
        const safeAiRating =
          typeof parsed.aiRating === "number" && Number.isFinite(parsed.aiRating)
            ? Math.max(MIN_AI_RATING, Math.min(MAX_AI_RATING, Math.round(parsed.aiRating)))
            : INITIAL_AI_RATING;
        const safeZillaChangesUsed =
          typeof parsed.zillaChangesUsed === "number" && Number.isFinite(parsed.zillaChangesUsed)
            ? Math.max(0, Math.round(parsed.zillaChangesUsed))
            : 0;
        const safePreferredTc = normalizeTimeControl(parsed.preferredTimeControl);
        setProfile((prev) => {
          const merged = {
            ...prev,
            ...parsed,
            aiRating: safeAiRating,
            zillaChangesUsed: safeZillaChangesUsed,
            preferredTimeControl: safePreferredTc,
          };
          profileRef.current = merged;
          return merged;
        });
      }
      const rawStandings = localStorage.getItem(STANDINGS_KEY);
      if (rawStandings) {
        const parsed = JSON.parse(rawStandings) as Record<string, ZillaStanding>;
        if (Object.keys(parsed).length >= 60) {
          setStandings((prev) => ({ ...prev, ...parsed }));
        }
      }
      const rawTicker = localStorage.getItem(TICKER_KEY);
      if (rawTicker) {
        const parsed = JSON.parse(rawTicker) as TickerItem[];
        if (Array.isArray(parsed)) {
          setTicker(parsed.slice(0, 18));
        }
      }
    } catch {
      if (!pid) pid = randomId("u");
      if (!sid) sid = randomId("s");
    }

    playerIdRef.current = pid;
    sessionIdRef.current = sid;
    setPlayerId(pid);
    setSessionId(sid);

    fetchServerState(pid).then((connected) => {
      if (initialBuildIdRef.current === null) {
        void checkForAppUpdate(true);
      }
      if (connected) {
        sendHeartbeat(sid, profileRef.current.zillaId);
      }
      setHydrated(true);
    });
  }, [fetchServerState, checkForAppUpdate, sendHeartbeat]);

  // Check for newly deployed frontend builds when returning to the tab, bfcache, or network recovery
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForAppUpdate();
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void checkForAppUpdate(true);
      }
    };
    const onOnline = () => {
      void checkForAppUpdate();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("online", onOnline);
    };
  }, [checkForAppUpdate]);

  // Periodic live refresh & heartbeat while tab is open (skip when hidden to conserve DB quota)
  useEffect(() => {
    if (!hydrated || !sessionId) return;
    const pollId = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        fetchServerState();
      }
    }, 30_000);
    const hbId = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        sendHeartbeat();
      }
    }, 40_000);
    return () => {
      window.clearInterval(pollId);
      window.clearInterval(hbId);
    };
  }, [hydrated, sessionId, fetchServerState, sendHeartbeat]);

  // Cross-tab live sync via BroadcastChannel
  useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
    const ch = new BroadcastChannel(SYNC_CHANNEL);
    channelRef.current = ch;
    ch.onmessage = (ev) => {
      const data = ev.data as {
        type: "standings" | "ticker" | "refresh";
        standings?: Record<string, ZillaStanding>;
        ticker?: TickerItem[];
      };
      if (data.type === "refresh") {
        fetchServerState();
      } else if (!dbConnectedRef.current && data.type === "standings" && data.standings) {
        setStandings(data.standings);
      } else if (!dbConnectedRef.current && data.type === "ticker" && data.ticker) {
        setTicker(data.ticker);
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [fetchServerState]);

  const rankedZillas = useMemo(() => rankStandings(standings), [standings]);

  const updateProfile = useCallback(
    (patch: Partial<PlayerProfile>) => {
      mutationSeqRef.current += 1;
      const prev = profileRef.current;
      // NEVER allow changing zillaId once the player is onboarded
      const safePatch = prev.onboarded ? { ...patch, zillaId: prev.zillaId } : patch;
      const next = { ...prev, ...safePatch };
      profileRef.current = next;
      setProfile(next);
      persistProfile(next);
      if (next.onboarded && (safePatch.nickname || safePatch.preferredTimeControl)) {
        void syncProfileToDb(next);
      }
    },
    [persistProfile, syncProfileToDb]
  );

  const completeOnboarding = useCallback(
    async (zillaId: string, nickname: string, tc: TimeControlId): Promise<AuthActionResult> => {
      const current = profileRef.current;
      const canChange = !current.onboarded || (current.zillaChangesUsed ?? 0) < 1;
      const effectiveZillaId = canChange ? zillaId : current.zillaId;
      const district = getDistrictById(effectiveZillaId);
      const isZillaChanging = current.onboarded && district.id !== current.zillaId;
      const cleanName = current.isRegistered ? current.nickname : nickname.trim();
      mutationSeqRef.current += 1;
      const candidate: PlayerProfile = {
        ...current,
        zillaId: district.id,
        zillaChangesUsed: isZillaChanging
          ? (current.zillaChangesUsed ?? 0) + 1
          : (current.zillaChangesUsed ?? 0),
        todayZillaElo: isZillaChanging ? 0 : current.todayZillaElo,
        nickname: cleanName || current.nickname || generateDefaultHandle(district.name),
        preferredTimeControl: tc,
        onboarded: true,
      };
      // Validate & persist globally unique username + 1-time Zilla change against MySQL first
      const result = await syncProfileToDb({ ...candidate, nickname: cleanName });
      if (!result.ok && result.code === "ZILLA_LOCKED") {
        await fetchServerState();
        return result;
      }
      if (!result.ok) {
        // Hard-block real validation / rate-limit errors AND never bypass server check on 1-time Zilla changes
        if (result.code !== "NETWORK_ERROR" || isZillaChanging) {
          return result;
        }
        // For brand-new guests hitting a transient blip (or offline), let them enter & play immediately;
        // reset auto-heal flag so the next /api/state poll silently persists their profile to MySQL.
        if (!current.onboarded || !dbConnectedRef.current) {
          profileRef.current = candidate;
          setProfile(candidate);
          persistProfile(candidate);
          autoHealedProfileRef.current = false;
          sendHeartbeat(sessionIdRef.current, district.id);
          return { ok: true, nickname: candidate.nickname };
        }
        return result;
      }
      sendHeartbeat(sessionIdRef.current, district.id);
      return { ...result, nickname: result.nickname || profileRef.current.nickname };
    },
    [persistProfile, syncProfileToDb, sendHeartbeat, fetchServerState]
  );

  const signupAccount = useCallback(
    async (payload: {
      username: string;
      password: string;
      email?: string;
      zillaId?: string;
      preferredTimeControl?: TimeControlId;
    }): Promise<AuthActionResult> => {
      mutationSeqRef.current += 1;
      try {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: payload.username,
            password: payload.password,
            email: payload.email || "",
            zillaId: payload.zillaId || profileRef.current.zillaId,
            preferredTimeControl: payload.preferredTimeControl || profileRef.current.preferredTimeControl,
            guestPlayerId: !profileRef.current.isRegistered ? playerIdRef.current : undefined,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          playerId?: string;
          profile?: PlayerProfile;
          error?: string;
          code?: string;
          suggestion?: string;
        };
        if (!res.ok || !data.ok || !data.profile || !data.playerId) {
          return {
            ok: false,
            code: data.code,
            error: data.error || "Could not create account.",
            suggestion: data.suggestion,
          };
        }
        playerIdRef.current = data.playerId;
        setPlayerId(data.playerId);
        profileRef.current = data.profile;
        setProfile(data.profile);
        setDbConnected(true);
        try {
          localStorage.setItem(PLAYER_ID_KEY, data.playerId);
        } catch {
          // ignore
        }
        persistProfile(data.profile);
        sendHeartbeat(sessionIdRef.current, data.profile.zillaId);
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error. Please try again." };
      }
    },
    [persistProfile, sendHeartbeat]
  );

  const loginAccount = useCallback(
    async (payload: { identifier: string; password: string }): Promise<AuthActionResult> => {
      mutationSeqRef.current += 1;
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          playerId?: string;
          profile?: PlayerProfile;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.profile || !data.playerId) {
          return { ok: false, error: data.error || "Invalid username/email or password." };
        }
        playerIdRef.current = data.playerId;
        setPlayerId(data.playerId);
        profileRef.current = data.profile;
        setProfile(data.profile);
        setDbConnected(true);
        try {
          localStorage.setItem(PLAYER_ID_KEY, data.playerId);
        } catch {
          // ignore
        }
        persistProfile(data.profile);
        sendHeartbeat(sessionIdRef.current, data.profile.zillaId);
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error. Please try again." };
      }
    },
    [persistProfile, sendHeartbeat]
  );

  const logoutAccount = useCallback(async () => {
    mutationSeqRef.current += 1;
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    // Start a fresh guest ID so the signed-out device doesn't reuse the account ID
    const newGuestId = randomId("u");
    playerIdRef.current = newGuestId;
    setPlayerId(newGuestId);
    const freshGuest: PlayerProfile = {
      ...buildDefaultProfile(),
      onboarded: false,
      isRegistered: false,
      email: null,
    };
    profileRef.current = freshGuest;
    setProfile(freshGuest);
    setPendingFriendRequests(0);
    setOnlineFriendsCount(0);
    setIncomingFriendChallenge(null);
    try {
      localStorage.setItem(PLAYER_ID_KEY, newGuestId);
      localStorage.removeItem(PROFILE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const recordMatchResult = useCallback(
    async (
      outcome: MatchOutcome,
      opponentElo: number,
      opponentZillaId: string,
      opponentName: string,
      timeControl: TimeControlId,
      meta?: { roomId?: string | null; reason?: string; movesCount?: number; finalFen?: string; isAI?: boolean; matchMode?: "ai" | "queue" | "friend"; playerColor?: "w" | "b"; movesSan?: string }
    ): Promise<MatchImpact> => {
      const currentProfile = profileRef.current;
      const isAIMatch =
        meta?.isAI ?? (!opponentZillaId || opponentZillaId === AI_OPPONENT_ZILLA_ID || !DISTRICT_MAP[opponentZillaId]);
      const payloadOpponentZillaId = isAIMatch ? AI_OPPONENT_ZILLA_ID : opponentZillaId;
      mutationSeqRef.current += 1;
      savingMatchRef.current = true;

      try {
        // Authoritative MySQL write with 1 automatic retry for transient cold starts
        if (playerIdRef.current) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const res = await fetch("/api/matches", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  roomId: meta?.roomId ?? null,
                  playerId: playerIdRef.current,
                  playerName: currentProfile.nickname,
                  playerZillaId: currentProfile.zillaId,
                  opponentName,
                  opponentZillaId: payloadOpponentZillaId,
                  opponentElo,
                  isAI: isAIMatch,
                  matchMode: meta?.matchMode,
                  timeControl,
                  outcome,
                  reason: meta?.reason ?? "Finished",
                  movesCount: meta?.movesCount ?? 0,
                  finalFen: meta?.finalFen ?? "",
                  playerColor: meta?.playerColor,
                  movesSan: meta?.movesSan,
                }),
              });

              if (res.status === 403) {
                const errData = (await res.json().catch(() => null)) as {
                  code?: string;
                  banned?: boolean;
                  error?: string;
                } | null;
                if (errData?.code === "PLAYER_BANNED" || errData?.banned) {
                  setLastSyncError(
                    errData.error || "Your account is restricted under Fair Play review."
                  );
                  void fetchServerState();
                  return {
                    outcome,
                    personalDelta: 0,
                    newPersonalElo: currentProfile.personalElo,
                    zillaDelta: 0,
                    newZillaElo:
                      standingsRef.current[currentProfile.zillaId]?.elo ?? 1200,
                    oldRank: 1,
                    newRank: 1,
                    rankDelta: 0,
                    opponentZillaId: isAIMatch ? null : opponentZillaId,
                    opponentZillaDelta: 0,
                    overtakenName: null,
                    savedToDb: false,
                  };
                }
              }

              if (res.ok) {
                const data = (await res.json()) as {
                  ok?: boolean;
                  dbConnected?: boolean;
                  impact?: MatchImpact;
                  profile?: PlayerProfile;
                  standings?: Record<string, ZillaStanding>;
                  ticker?: TickerItem[];
                  totalMatches?: number;
                };
                if (data.ok && data.dbConnected && data.impact) {
                  setDbConnected(true);
                  setLastSyncError(null);
                  if (data.profile) {
                    profileRef.current = data.profile;
                    setProfile(data.profile);
                    persistProfile(data.profile);
                  }
                  if (data.standings) {
                    setStandings(data.standings);
                    persistStandings(data.standings, false);
                  }
                  if (Array.isArray(data.ticker)) {
                    setTicker(data.ticker);
                    persistTicker(data.ticker, false);
                  }
                  if (typeof data.totalMatches === "number") {
                    setTotalMatches(data.totalMatches);
                  }
                  channelRef.current?.postMessage({ type: "refresh" });
                  return { ...data.impact, savedToDb: true };
                }
              }
            } catch {
              // retry once below
            }
            if (attempt === 0) await sleep(450);
          }
          setLastSyncError("Could not save match to database. Check your connection.");
        }

        // Offline / DB-unreachable local fallback so UX never breaks
        const currentRanked = rankStandings(standingsRef.current);
        const playerZillaBefore =
          currentRanked.find((z) => z.id === currentProfile.zillaId) ?? currentRanked[0];
        const oppZillaBefore = isAIMatch
          ? null
          : (currentRanked.find((z) => z.id === opponentZillaId) ?? null);
        const isSameZillaMatch =
          !isAIMatch && Boolean(oppZillaBefore) && oppZillaBefore!.id === currentProfile.zillaId;

        const nextStreak = outcome === "win" ? currentProfile.winStreak + 1 : 0;
        const personalDelta = calculatePersonalEloDeltaForMatch(
          currentProfile.personalElo,
          opponentElo,
          outcome,
          isAIMatch
        );
        const newPersonalElo = Math.max(400, currentProfile.personalElo + personalDelta);
        const nextAiRating = isAIMatch
          ? computeNextAiRating(currentProfile.aiRating, outcome)
          : currentProfile.aiRating;
        const zillaDelta = isSameZillaMatch
          ? 0
          : calculateZillaEloDelta(
              playerZillaBefore.elo,
              oppZillaBefore ? oppZillaBefore.elo : opponentElo,
              outcome,
              nextStreak,
              {
                isAI: isAIMatch,
                aiRating: isAIMatch ? opponentElo : undefined,
              }
            );
        const oppZillaDelta = isSameZillaMatch
          ? 0
          : oppZillaBefore
            ? outcome === "win"
              ? -Math.max(4, Math.round(zillaDelta * 0.65))
              : outcome === "loss"
                ? Math.max(5, Math.round(Math.abs(zillaDelta) * 0.8))
                : -zillaDelta
            : 0;

        const nextProfile: PlayerProfile = {
          ...currentProfile,
          personalElo: newPersonalElo,
          aiRating: nextAiRating,
          winStreak: nextStreak,
          bestStreak: Math.max(currentProfile.bestStreak, nextStreak),
          todayZillaElo: currentProfile.todayZillaElo + zillaDelta,
          wins: currentProfile.wins + (outcome === "win" ? 1 : 0),
          losses: currentProfile.losses + (outcome === "loss" ? 1 : 0),
          draws: currentProfile.draws + (outcome === "draw" ? 1 : 0),
        };
        profileRef.current = nextProfile;
        setProfile(nextProfile);
        persistProfile(nextProfile);

        const nextStandings: Record<string, ZillaStanding> = {};
        for (const z of currentRanked) {
          nextStandings[z.id] = {
            id: z.id,
            elo: z.elo,
            wins: z.wins,
            losses: z.losses,
            draws: z.draws,
            prevRank: z.rank,
            activePlayers: z.activePlayers,
          };
        }
        const pz = nextStandings[currentProfile.zillaId];
        if (pz && !isSameZillaMatch) {
          pz.elo = Math.max(800, pz.elo + zillaDelta);
          if (outcome === "win") pz.wins += 1;
          else if (outcome === "loss") pz.losses += 1;
          else pz.draws += 1;
        }
        if (!isAIMatch && oppZillaBefore && opponentZillaId !== currentProfile.zillaId) {
          const oz = nextStandings[opponentZillaId];
          if (oz) {
            oz.elo = Math.max(800, oz.elo + oppZillaDelta);
            if (outcome === "loss") oz.wins += 1;
            else if (outcome === "win") oz.losses += 1;
            else oz.draws += 1;
          }
        }
        setStandings(nextStandings);
        persistStandings(nextStandings);

        const afterRanked = rankStandings(nextStandings);
        const playerZillaAfter =
          afterRanked.find((z) => z.id === currentProfile.zillaId) ?? afterRanked[0];
        let overtakenName: string | null = null;
        if (playerZillaAfter.rank < playerZillaBefore.rank) {
          const justPassed = currentRanked.find((z) => z.rank === playerZillaAfter.rank);
          if (justPassed && justPassed.id !== currentProfile.zillaId) {
            overtakenName = justPassed.name;
          }
        }

        const evText = isSameZillaMatch
          ? `🤝 Friendly ${playerZillaBefore.name} duel: ${currentProfile.nickname} vs ${opponentName}!`
          : overtakenName
          ? `🚨 ${playerZillaBefore.name} just passed ${overtakenName} for #${playerZillaAfter.rank}!`
          : outcome === "win"
            ? oppZillaBefore
              ? `⚔️ ${currentProfile.nickname} (${playerZillaBefore.name}) defeated ${opponentName} (${oppZillaBefore.name})!`
              : `⚔️ ${currentProfile.nickname} (${playerZillaBefore.name}) defeated ${opponentName} (AI)!`
            : outcome === "loss"
              ? oppZillaBefore
                ? `💥 ${opponentName} (${oppZillaBefore.name}) beat ${currentProfile.nickname} (${playerZillaBefore.name})!`
                : `💥 ${opponentName} (AI) beat ${currentProfile.nickname} (${playerZillaBefore.name})!`
              : oppZillaBefore
                ? `🤝 ${playerZillaBefore.name} and ${oppZillaBefore.name} fought to a draw!`
                : `🤝 ${currentProfile.nickname} (${playerZillaBefore.name}) drew against ${opponentName} (AI)!`;
        const evType: TickerItem["type"] = overtakenName ? "overtake" : "match";

        setTicker((prev) => {
          const next: TickerItem[] = [
            { id: `loc-${Date.now()}`, text: evText, type: evType, timestamp: Date.now() },
            ...prev,
          ].slice(0, 18);
          persistTicker(next);
          return next;
        });
        setTotalMatches((prev) => prev + 1);

        return {
          outcome,
          personalDelta,
          newPersonalElo,
          zillaDelta,
          newZillaElo: playerZillaAfter.elo,
          oldRank: playerZillaBefore.rank,
          newRank: playerZillaAfter.rank,
          rankDelta: playerZillaBefore.rank - playerZillaAfter.rank,
          opponentZillaId: oppZillaBefore ? oppZillaBefore.id : null,
          opponentZillaDelta: oppZillaDelta,
          overtakenName,
          savedToDb: false,
        };
      } finally {
        savingMatchRef.current = false;
      }
    },
    [persistProfile, persistStandings, persistTicker]
  );

  const getRankedZilla = useCallback(
    (id: string): RankedZilla => {
      return rankedZillas.find((z) => z.id === id) ?? rankedZillas[0];
    },
    [rankedZillas]
  );

  const value = useMemo<DabaruContextValue>(
    () => ({
      hydrated,
      dbConnected,
      playerId,
      totalMatches,
      profile,
      rankedZillas,
      ticker,
      onlineCount,
      queueActivity,
      anyWaitingCount,
      totalWaitingRivals,
      pendingFriendRequests,
      onlineFriendsCount,
      incomingFriendChallenge,
      lastSyncError,
      updateAvailable,
      applyPendingUpdate,
      selectedMapZillaId,
      setSelectedMapZillaId,
      updateProfile,
      completeOnboarding,
      signupAccount,
      loginAccount,
      logoutAccount,
      setActivity,
      recordMatchResult,
      refreshState: async () => {
        await fetchServerState();
      },
      getRankedZilla,
    }),
    [
      hydrated,
      dbConnected,
      playerId,
      totalMatches,
      profile,
      rankedZillas,
      ticker,
      onlineCount,
      queueActivity,
      anyWaitingCount,
      totalWaitingRivals,
      pendingFriendRequests,
      onlineFriendsCount,
      incomingFriendChallenge,
      lastSyncError,
      updateAvailable,
      applyPendingUpdate,
      selectedMapZillaId,
      updateProfile,
      completeOnboarding,
      signupAccount,
      loginAccount,
      logoutAccount,
      setActivity,
      recordMatchResult,
      fetchServerState,
      getRankedZilla,
    ]
  );

  return <DabaruContext.Provider value={value}>{children}</DabaruContext.Provider>;
}

export function useDabaru(): DabaruContextValue {
  const ctx = useContext(DabaruContext);
  if (!ctx) throw new Error("useDabaru must be used inside <DabaruProvider>");
  return ctx;
}
