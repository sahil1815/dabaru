"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DISTRICTS, type District, getDistrictById } from "@/data/districts";
import { generateDefaultHandle, INITIAL_TICKER_ITEMS, type TickerItem } from "@/data/rivals";
import { calculatePersonalEloDelta, calculateZillaEloDelta, type MatchOutcome } from "./elo";

export type TimeControlId = "1+0" | "3+0";

export interface TimeControlConfig {
  id: TimeControlId;
  label: string;
  bnLabel: string;
  initialMs: number;
  incrementMs: number;
  modeName: string;
}

export const TIME_CONTROLS: Record<TimeControlId, TimeControlConfig> = {
  "1+0": {
    id: "1+0",
    label: "1+0",
    bnLabel: "১+০ বুলেট",
    initialMs: 60_000,
    incrementMs: 0,
    modeName: "Bullet",
  },
  "3+0": {
    id: "3+0",
    label: "3+0",
    bnLabel: "৩+০ ব্লিটজ",
    initialMs: 180_000,
    incrementMs: 0,
    modeName: "Blitz",
  },
};

export interface PlayerProfile {
  nickname: string;
  zillaId: string;
  personalElo: number;
  winStreak: number;
  bestStreak: number;
  todayZillaElo: number;
  wins: number;
  losses: number;
  draws: number;
  preferredTimeControl: TimeControlId;
  onboarded: boolean;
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
  winRate: number;
  rank: number;
  prevRank: number;
  rankDelta: number; // positive = moved UP (e.g. +2 means #7 -> #5)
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
  opponentZillaId: string;
  opponentZillaDelta: number;
  overtakenName: string | null;
}

const PROFILE_KEY = "dabaru_profile_v1";
const STANDINGS_KEY = "dabaru_standings_v1";
const TICKER_KEY = "dabaru_ticker_v1";
const SYNC_CHANNEL = "dabaru_sync";

function buildInitialStandings(): Record<string, ZillaStanding> {
  const sorted = [...DISTRICTS].sort((a, b) => b.seedElo - a.seedElo);
  const map: Record<string, ZillaStanding> = {};
  sorted.forEach((d, idx) => {
    map[d.id] = {
      id: d.id,
      elo: d.seedElo,
      wins: d.seedWins,
      losses: d.seedLosses,
      draws: d.seedDraws,
      prevRank: idx + 1,
      activePlayers: d.seedActivePlayers,
    };
  });
  return map;
}

function buildDefaultProfile(): PlayerProfile {
  return {
    nickname: "DhakaKnight99",
    zillaId: "dhaka",
    personalElo: 1200,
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
    const elo = s?.elo ?? d.seedElo;
    const wins = s?.wins ?? d.seedWins;
    const losses = s?.losses ?? d.seedLosses;
    const draws = s?.draws ?? d.seedDraws;
    const total = Math.max(1, wins + losses + draws);
    const winRate = Math.round((wins / total) * 1000) / 10;
    return {
      ...d,
      elo,
      wins,
      losses,
      draws,
      winRate,
      prevRank: s?.prevRank ?? 32,
      activePlayers: s?.activePlayers ?? d.seedActivePlayers,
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

interface DabaruContextValue {
  hydrated: boolean;
  profile: PlayerProfile;
  rankedZillas: RankedZilla[];
  ticker: TickerItem[];
  onlineCount: number;
  selectedMapZillaId: string | null;
  setSelectedMapZillaId: (id: string | null) => void;
  updateProfile: (patch: Partial<PlayerProfile>) => void;
  completeOnboarding: (zillaId: string, nickname: string, tc: TimeControlId) => void;
  recordMatchResult: (
    outcome: MatchOutcome,
    opponentElo: number,
    opponentZillaId: string,
    opponentName: string,
    timeControl: TimeControlId
  ) => MatchImpact;
  pushTickerEvent: (text: string, type?: TickerItem["type"]) => void;
  getRankedZilla: (id: string) => RankedZilla;
}

const DabaruContext = createContext<DabaruContextValue | null>(null);

export function DabaruProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [profile, setProfile] = useState<PlayerProfile>(buildDefaultProfile);
  const [standings, setStandings] = useState<Record<string, ZillaStanding>>(buildInitialStandings);
  const [ticker, setTicker] = useState<TickerItem[]>(INITIAL_TICKER_ITEMS);
  const [selectedMapZillaId, setSelectedMapZillaId] = useState<string | null>(null);
  const [onlineJitter, setOnlineJitter] = useState(0);
  const channelRef = useRef<BroadcastChannel | null>(null);

  // Hydrate from localStorage on client mount
  useEffect(() => {
    try {
      const rawProfile = localStorage.getItem(PROFILE_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile) as Partial<PlayerProfile>;
        setProfile((prev) => ({ ...prev, ...parsed }));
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
        if (Array.isArray(parsed) && parsed.length > 0) {
          setTicker(parsed.slice(0, 18));
        }
      }
    } catch {
      // ignore corrupted storage
    } finally {
      setHydrated(true);
    }
  }, []);

  // Cross-tab live sync via BroadcastChannel
  useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
    const ch = new BroadcastChannel(SYNC_CHANNEL);
    channelRef.current = ch;
    ch.onmessage = (ev) => {
      const data = ev.data as {
        type: "standings" | "ticker";
        standings?: Record<string, ZillaStanding>;
        ticker?: TickerItem[];
      };
      if (data.type === "standings" && data.standings) {
        setStandings(data.standings);
      } else if (data.type === "ticker" && data.ticker) {
        setTicker(data.ticker);
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, []);

  // Gentle online player count pulse so the lobby feels alive
  useEffect(() => {
    const id = window.setInterval(() => {
      setOnlineJitter((prev) => {
        const step = Math.floor(Math.random() * 17) - 8;
        return Math.max(-42, Math.min(86, prev + step));
      });
    }, 5500);
    return () => window.clearInterval(id);
  }, []);

  const rankedZillas = useMemo(() => rankStandings(standings), [standings]);

  const onlineCount = useMemo(() => {
    const base = rankedZillas.reduce((sum, z) => sum + z.activePlayers, 0);
    return Math.max(180, base + onlineJitter);
  }, [rankedZillas, onlineJitter]);

  const persistProfile = useCallback((next: PlayerProfile) => {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const persistStandings = useCallback((next: Record<string, ZillaStanding>) => {
    try {
      localStorage.setItem(STANDINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    channelRef.current?.postMessage({ type: "standings", standings: next });
  }, []);

  const persistTicker = useCallback((next: TickerItem[]) => {
    try {
      localStorage.setItem(TICKER_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    channelRef.current?.postMessage({ type: "ticker", ticker: next });
  }, []);

  const updateProfile = useCallback(
    (patch: Partial<PlayerProfile>) => {
      setProfile((prev) => {
        const next = { ...prev, ...patch };
        persistProfile(next);
        return next;
      });
    },
    [persistProfile]
  );

  const completeOnboarding = useCallback(
    (zillaId: string, nickname: string, tc: TimeControlId) => {
      const district = getDistrictById(zillaId);
      const cleanName = nickname.trim() || generateDefaultHandle(district.name);
      setProfile((prev) => {
        const next: PlayerProfile = {
          ...prev,
          zillaId: district.id,
          nickname: cleanName.slice(0, 22),
          preferredTimeControl: tc,
          onboarded: true,
        };
        persistProfile(next);
        return next;
      });
    },
    [persistProfile]
  );

  const pushTickerEvent = useCallback(
    (text: string, type: TickerItem["type"] = "match") => {
      setTicker((prev) => {
        const item: TickerItem = {
          id: `ev-${Date.now()}-${Math.floor(Math.random() * 999)}`,
          text,
          type,
          timestamp: Date.now(),
        };
        const next = [item, ...prev].slice(0, 18);
        persistTicker(next);
        return next;
      });
    },
    [persistTicker]
  );

  const recordMatchResult = useCallback(
    (
      outcome: MatchOutcome,
      opponentElo: number,
      opponentZillaId: string,
      opponentName: string,
      timeControl: TimeControlId
    ): MatchImpact => {
      const currentRanked = rankStandings(standings);
      const playerZillaBefore =
        currentRanked.find((z) => z.id === profile.zillaId) ?? currentRanked[0];
      const oppZillaBefore =
        currentRanked.find((z) => z.id === opponentZillaId) ?? currentRanked[1];

      const nextStreak = outcome === "win" ? profile.winStreak + 1 : 0;
      const personalDelta = calculatePersonalEloDelta(profile.personalElo, opponentElo, outcome);
      const newPersonalElo = Math.max(400, profile.personalElo + personalDelta);

      const zillaDelta = calculateZillaEloDelta(
        playerZillaBefore.elo,
        oppZillaBefore.elo,
        outcome,
        nextStreak
      );
      const oppZillaDelta =
        outcome === "win"
          ? -Math.max(4, Math.round(zillaDelta * 0.65))
          : outcome === "loss"
            ? Math.max(5, Math.round(Math.abs(zillaDelta) * 0.8))
            : -zillaDelta;

      // Update profile
      const nextProfile: PlayerProfile = {
        ...profile,
        personalElo: newPersonalElo,
        winStreak: nextStreak,
        bestStreak: Math.max(profile.bestStreak, nextStreak),
        todayZillaElo: profile.todayZillaElo + zillaDelta,
        wins: profile.wins + (outcome === "win" ? 1 : 0),
        losses: profile.losses + (outcome === "loss" ? 1 : 0),
        draws: profile.draws + (outcome === "draw" ? 1 : 0),
      };
      setProfile(nextProfile);
      persistProfile(nextProfile);

      // Snapshot previous ranks across all 64 districts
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

      const pz = nextStandings[profile.zillaId];
      if (pz) {
        pz.elo = Math.max(800, pz.elo + zillaDelta);
        if (outcome === "win") pz.wins += 1;
        else if (outcome === "loss") pz.losses += 1;
        else pz.draws += 1;
      }

      if (opponentZillaId !== profile.zillaId) {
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
        afterRanked.find((z) => z.id === profile.zillaId) ?? afterRanked[0];

      let overtakenName: string | null = null;
      if (playerZillaAfter.rank < playerZillaBefore.rank) {
        const justPassed = currentRanked.find((z) => z.rank === playerZillaAfter.rank);
        if (justPassed && justPassed.id !== profile.zillaId) {
          overtakenName = justPassed.name;
        }
      }

      const pName = playerZillaBefore.name;
      const oName = oppZillaBefore.name;
      if (overtakenName) {
        pushTickerEvent(
          `🚨 ${pName} just passed ${overtakenName} for #${playerZillaAfter.rank} after ${profile.nickname}'s win!`,
          "overtake"
        );
      } else if (outcome === "win" && nextStreak >= 3) {
        pushTickerEvent(
          `🔥 ${profile.nickname} is on a ${nextStreak}-game streak for ${pName} (+${zillaDelta} ELO)!`,
          "streak"
        );
      } else if (outcome === "win") {
        pushTickerEvent(
          `⚔️ ${profile.nickname} (${pName}) defeated ${opponentName} (${oName}) in ${timeControl} (+${zillaDelta} ELO)!`,
          "match"
        );
      } else if (outcome === "loss") {
        pushTickerEvent(
          `💥 ${opponentName} (${oName}) stunned ${pName} in a tense ${timeControl} clash!`,
          "upset"
        );
      } else {
        pushTickerEvent(
          `🤝 ${pName} and ${oName} fought to a gritty draw in ${timeControl}!`,
          "match"
        );
      }

      return {
        outcome,
        personalDelta,
        newPersonalElo,
        zillaDelta,
        newZillaElo: playerZillaAfter.elo,
        oldRank: playerZillaBefore.rank,
        newRank: playerZillaAfter.rank,
        rankDelta: playerZillaBefore.rank - playerZillaAfter.rank,
        opponentZillaId,
        opponentZillaDelta: oppZillaDelta,
        overtakenName,
      };
    },
    [profile, standings, persistProfile, persistStandings, pushTickerEvent]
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
      profile,
      rankedZillas,
      ticker,
      onlineCount,
      selectedMapZillaId,
      setSelectedMapZillaId,
      updateProfile,
      completeOnboarding,
      recordMatchResult,
      pushTickerEvent,
      getRankedZilla,
    }),
    [
      hydrated,
      profile,
      rankedZillas,
      ticker,
      onlineCount,
      selectedMapZillaId,
      updateProfile,
      completeOnboarding,
      recordMatchResult,
      pushTickerEvent,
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
