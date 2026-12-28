"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Flame,
  MapPin,
  RefreshCw,
  Search,
  Trophy,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { DISTRICT_MAP, getDistrictById } from "@/data/districts";
import { useDabaru } from "@/lib/leaderboardStore";
import type {
  MyPlayerStanding,
  PlayersLeaderboardResponse,
  PublicTopPlayer,
} from "@/app/api/leaderboard/players/route";

interface TopPlayersLeaderboardProps {
  maxHeightClass?: string;
  compact?: boolean;
  isActive?: boolean;
}

const MIN_GAMES_FALLBACK = 3;

function formatRecord(wins: number, losses: number, draws: number): string {
  return draws > 0 ? `${wins}W-${losses}L-${draws}D` : `${wins}W-${losses}L`;
}

export function TopPlayersLeaderboard({
  maxHeightClass = "max-h-[460px]",
  compact = false,
  isActive = true,
}: TopPlayersLeaderboardProps) {
  const { profile, playerId, dbConnected, totalMatches } = useDabaru();
  const homeZilla = getDistrictById(profile.zillaId);

  const [players, setPlayers] = useState<PublicTopPlayer[]>([]);
  const [totalQualified, setTotalQualified] = useState(0);
  const [minGames, setMinGames] = useState(MIN_GAMES_FALLBACK);
  const [myStanding, setMyStanding] = useState<MyPlayerStanding | null>(null);
  const [serverDbConnected, setServerDbConnected] = useState<boolean>(dbConnected);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [zillaFilter, setZillaFilter] = useState<string | null>(null);
  const myRowRef = useRef<HTMLTableRowElement | null>(null);
  const prevMatchesRef = useRef<number>(totalMatches);

  const fetchPlayers = useCallback(
    async (opts?: { silent?: boolean; signal?: AbortSignal }) => {
      const silent = Boolean(opts?.silent);
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const qs = playerId ? `?playerId=${encodeURIComponent(playerId)}` : "";
        const res = await fetch(`/api/leaderboard/players${qs}`, {
          cache: "no-store",
          signal: opts?.signal,
        });
        if (!res.ok) {
          throw new Error("Could not load player rankings right now.");
        }
        const data = (await res.json()) as PlayersLeaderboardResponse;
        setServerDbConnected(Boolean(data.dbConnected));
        setMinGames(data.minGames || MIN_GAMES_FALLBACK);
        setPlayers(Array.isArray(data.players) ? data.players : []);
        setTotalQualified(typeof data.totalQualified === "number" ? data.totalQualified : 0);
        setMyStanding(data.myStanding ?? null);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Could not load top players right now. Please try again.");
      } finally {
        if (!opts?.signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [playerId]
  );

  // Initial load on mount (component is lazy-mounted when user selects Top 50 Players tab)
  useEffect(() => {
    const ctrl = new AbortController();
    void fetchPlayers({ signal: ctrl.signal });
    return () => ctrl.abort();
  }, [fetchPlayers]);

  // Quietly refresh when totalMatches increases while this tab is active
  useEffect(() => {
    if (!isActive) return;
    if (totalMatches > prevMatchesRef.current) {
      prevMatchesRef.current = totalMatches;
      const ctrl = new AbortController();
      void fetchPlayers({ silent: true, signal: ctrl.signal });
      return () => ctrl.abort();
    }
    prevMatchesRef.current = totalMatches;
  }, [isActive, totalMatches, fetchPlayers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return players.filter((p) => {
      if (zillaFilter && p.zillaId !== zillaFilter) return false;
      if (!q) return true;
      const z = getDistrictById(p.zillaId);
      return (
        p.nickname.toLowerCase().includes(q) ||
        z.name.toLowerCase().includes(q) ||
        z.bnName.includes(q) ||
        z.code.toLowerCase().includes(q) ||
        String(p.rank) === q
      );
    });
  }, [players, query, zillaFilter]);

  const showPodium = !loading && !zillaFilter && !query.trim() && players.length >= 3;
  const topThree = useMemo(() => players.slice(0, 3), [players]);
  const isFilteringMyZilla = zillaFilter === profile.zillaId;
  const activeFilterZilla = zillaFilter ? DISTRICT_MAP[zillaFilter] ?? getDistrictById(zillaFilter) : null;

  const isInTop50 = Boolean(myStanding?.qualified && myStanding.rank && myStanding.rank <= 50);

  const jumpToMe = () => {
    setQuery("");
    setZillaFilter(null);
    window.setTimeout(() => {
      myRowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  const toggleZillaFilter = (zid: string) => {
    setZillaFilter((prev) => (prev === zid ? null : zid));
  };

  // Fallback local progress summary when server hasn't returned myStanding
  const localTotalGames = profile.wins + profile.losses + profile.draws;
  const localGamesRemaining = Math.max(0, minGames - localTotalGames);

  if (!loading && !serverDbConnected && !error) {
    return (
      <div className="rounded-xl border border-white/[0.08] bg-[#131518] px-4 py-8 text-center flex flex-col items-center gap-2">
        <Users className="w-6 h-6 text-[#6B7280]" />
        <p className="text-sm font-semibold text-white">Live rankings unavailable offline</p>
        <p className="text-xs text-[#9096A2] max-w-xs">
          Top 50 player standings require the live Dabaru server database. Your 64-Zilla standings remain available.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      {/* 1. Context Strip */}
      <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-[#9096A2]">
        <p className="min-w-0 truncate">
          Top defenders fighting for their districts · Min. {minGames} matches · Ranked by ELO
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          {!loading && (
            <span className="font-mono text-[10.5px] text-[#9096A2] tabular-nums">
              {totalQualified} ranked
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchPlayers({ silent: true })}
            disabled={loading || refreshing}
            aria-label="Refresh top players"
            title="Refresh rankings"
            className="p-1 rounded-md text-[#9096A2] hover:text-white hover:bg-white/[0.06] disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-[#4ADE80]" : ""}`} />
          </button>
        </div>
      </div>

      {/* 2. Compact Top 3 Podium Strip (hidden while filtering/searching) */}
      {showPodium && (
        <div className="grid grid-cols-3 gap-2">
          {topThree.map((p) => {
            const z = getDistrictById(p.zillaId);
            const isFirst = p.rank === 1;
            const isSecond = p.rank === 2;
            const accent = isFirst
              ? {
                  border: "border-[#F5B731]/35",
                  bg: "bg-[#F5B731]/[0.07]",
                  medal: "text-[#F5B731]",
                }
              : isSecond
                ? {
                    border: "border-white/[0.14]",
                    bg: "bg-white/[0.03]",
                    medal: "text-[#D4D4D8]",
                  }
                : {
                    border: "border-[#CD7F32]/30",
                    bg: "bg-[#CD7F32]/[0.06]",
                    medal: "text-[#CD7F32]",
                  };
            return (
              <div
                key={`podium-${p.rank}`}
                className={`rounded-xl border ${accent.border} ${accent.bg} px-2.5 ${compact ? "py-2" : "py-2.5"} flex flex-col gap-1 min-w-0`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-bold ${accent.medal}`}>
                    <Trophy className="w-3 h-3 shrink-0" />#{p.rank}
                  </span>
                  {p.winStreak >= 3 && (
                    <span className="inline-flex items-center text-[10px] font-bold text-[#F5B731] tabular-nums">
                      <Flame className="w-2.5 h-2.5 fill-[#F5B731]" />
                      {p.winStreak}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 min-w-0">
                  <span className={`text-xs font-bold truncate ${p.isCurrentPlayer ? "text-[#F5B731]" : "text-white"}`}>
                    {p.nickname}
                  </span>
                  {p.isRegistered && (
                    <UserCheck
                      className="w-3 h-3 text-[#4ADE80] shrink-0"
                      aria-label="Registered account"
                    />
                  )}
                </div>
                <div className="flex items-center justify-between gap-1 mt-0.5">
                  <button
                    type="button"
                    onClick={() => toggleZillaFilter(p.zillaId)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#131518]/80 hover:bg-[#131518] border border-white/[0.08] text-[10px] font-semibold text-[#D1D5DB] truncate max-w-[68%] cursor-pointer transition-colors"
                    title={`Filter by ${z.name}`}
                  >
                    <span className="truncate">{z.name}</span>
                  </button>
                  <span className="font-mono text-[11px] font-bold text-[#4ADE80] tabular-nums shrink-0">
                    {p.personalElo}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Search + My Zilla Filter + Jump to Me */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#9096A2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search player or Zilla..."
            aria-label="Search top 50 players or districts"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#131518] border border-white/[0.08] text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#22C55E]"
          />
        </div>

        <button
          type="button"
          onClick={() => toggleZillaFilter(profile.zillaId)}
          aria-pressed={isFilteringMyZilla}
          className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer max-w-[120px] ${
            isFilteringMyZilla
              ? "bg-[#22C55E]/18 border-[#22C55E]/50 text-[#4ADE80]"
              : "bg-[#22252B] border-white/[0.08] text-[#D1D5DB] hover:text-white hover:border-white/[0.16]"
          }`}
          title={`Show only ${homeZilla.name} players in Top 50`}
        >
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="truncate">{homeZilla.name}</span>
        </button>

        {isInTop50 && myStanding?.rank && (
          <button
            type="button"
            onClick={jumpToMe}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F5B731]/14 hover:bg-[#F5B731]/22 text-[#F5B731] border border-[#F5B731]/30 text-[11px] font-bold font-mono transition-colors cursor-pointer tabular-nums"
            title="Jump to your rank"
          >
            #{myStanding.rank}
          </button>
        )}
      </div>

      {/* Removable active district filter pill (when filtering a rival district) */}
      {activeFilterZilla && !isFilteringMyZilla && (
        <div className="flex items-center gap-1.5 text-[11px]">
          <span className="text-[#9096A2]">Filtering district:</span>
          <button
            type="button"
            onClick={() => setZillaFilter(null)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/40 text-[#4ADE80] font-semibold cursor-pointer hover:bg-[#22C55E]/22 transition-colors"
          >
            <span>{activeFilterZilla.name}</span>
            <span className="font-bangla text-[10px] opacity-80">{activeFilterZilla.bnName}</span>
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* 4. Accessible Responsive Table */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Top 50 players leaderboard"
        className={`rounded-xl border border-white/[0.08] bg-[#131518] overflow-y-auto dabaru-scroll focus:outline-none focus-visible:ring-1 focus-visible:ring-[#22C55E]/60 ${maxHeightClass}`}
      >
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-[#191B1F] border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-[#9096A2]">
            <tr>
              <th scope="col" className="py-2 pl-2.5 pr-1 font-semibold w-12">Rank</th>
              <th scope="col" className="py-2 px-1.5 font-semibold">Player</th>
              <th scope="col" className="py-2 px-1.5 font-semibold hidden sm:table-cell">Zilla</th>
              <th scope="col" className="py-2 px-1.5 font-semibold text-right">ELO</th>
              <th scope="col" className="py-2 px-1.5 font-semibold text-right hidden md:table-cell">W–L</th>
              <th scope="col" className="py-2 pr-2.5 pl-1 font-semibold text-right">Win%</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <tr key={`skel-${idx}`} className="border-b border-white/[0.05] last:border-b-0">
                  <td className="py-2.5 pl-2.5 pr-1">
                    <div className="h-3.5 w-6 rounded bg-white/[0.06] animate-pulse" />
                  </td>
                  <td className="py-2.5 px-1.5">
                    <div className="h-3.5 w-28 rounded bg-white/[0.06] animate-pulse" />
                  </td>
                  <td className="py-2.5 px-1.5 hidden sm:table-cell">
                    <div className="h-4 w-20 rounded bg-white/[0.06] animate-pulse" />
                  </td>
                  <td className="py-2.5 px-1.5">
                    <div className="h-3.5 w-10 ml-auto rounded bg-white/[0.06] animate-pulse" />
                  </td>
                  <td className="py-2.5 px-1.5 hidden md:table-cell">
                    <div className="h-3.5 w-14 ml-auto rounded bg-white/[0.06] animate-pulse" />
                  </td>
                  <td className="py-2.5 pr-2.5 pl-1">
                    <div className="h-3.5 w-8 ml-auto rounded bg-white/[0.06] animate-pulse" />
                  </td>
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={6} className="py-8 px-4 text-center">
                  <p className="text-xs text-[#FCA5A5] mb-2">{error}</p>
                  <button
                    type="button"
                    onClick={() => void fetchPlayers()}
                    className="px-3 py-1.5 rounded-lg bg-[#22252B] hover:bg-[#2A2E36] border border-white/[0.08] text-xs font-semibold text-white cursor-pointer transition-colors"
                  >
                    Try Again
                  </button>
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 px-4 text-center text-[#9096A2]">
                  {players.length === 0 ? (
                    <span>
                      No players have completed {minGames} matches yet. Be the first to claim #1 for{" "}
                      <span className="font-semibold text-white">{homeZilla.name}</span>!
                    </span>
                  ) : zillaFilter && !query.trim() ? (
                    <span>
                      No players from{" "}
                      <span className="font-semibold text-white">
                        {activeFilterZilla?.name ?? zillaFilter}
                      </span>{" "}
                      are in the Top 50 yet.
                    </span>
                  ) : (
                    <span>No player matches &ldquo;{query}&rdquo;</span>
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const z = getDistrictById(p.zillaId);
                const isSameZilla = p.zillaId === profile.zillaId;
                const isMe = p.isCurrentPlayer;
                return (
                  <tr
                    key={`${p.rank}-${p.nickname}`}
                    ref={isMe ? myRowRef : null}
                    className={`border-b border-white/[0.05] last:border-b-0 transition-colors ${
                      isMe
                        ? "bg-[#F5B731]/10 hover:bg-[#F5B731]/16"
                        : "hover:bg-white/[0.03]"
                    }`}
                  >
                    <td className="py-2 pl-2.5 pr-1 whitespace-nowrap">
                      <span
                        className={`font-mono font-bold inline-flex items-center gap-0.5 tabular-nums ${
                          p.rank === 1
                            ? "text-[#F5B731]"
                            : p.rank === 2
                              ? "text-[#D4D4D8]"
                              : p.rank === 3
                                ? "text-[#CD7F32]"
                                : "text-[#9096A2]"
                        }`}
                      >
                        {p.rank <= 3 && <Trophy className="w-3 h-3 shrink-0" />}
                        {p.rank}
                      </span>
                    </td>

                    <td className="py-2 px-1.5 min-w-0">
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={`font-semibold truncate max-w-[140px] sm:max-w-[170px] ${
                              isMe ? "text-[#F5B731]" : "text-white"
                            }`}
                          >
                            {p.nickname}
                          </span>
                          {isMe && (
                            <span className="shrink-0 px-1 py-px rounded bg-[#F5B731]/20 text-[#F5B731] text-[9px] font-bold uppercase tracking-wide leading-tight">
                              You
                            </span>
                          )}
                          {p.isRegistered && (
                            <span title="Registered account" className="shrink-0 inline-flex">
                              <UserCheck className="w-3 h-3 text-[#4ADE80]" aria-label="Registered account" />
                            </span>
                          )}
                          {p.winStreak >= 3 && (
                            <span
                              title={`${p.winStreak}-win streak`}
                              className="shrink-0 inline-flex items-center text-[10px] font-bold text-[#F5B731] tabular-nums"
                            >
                              <Flame className="w-2.5 h-2.5 fill-[#F5B731]" />
                              {p.winStreak}
                            </span>
                          )}
                        </div>
                        {/* Compact clickable Zilla badge on mobile (< sm) */}
                        <button
                          type="button"
                          onClick={() => toggleZillaFilter(p.zillaId)}
                          className={`sm:hidden self-start inline-flex items-center gap-1 text-[10px] font-medium cursor-pointer transition-colors ${
                            isSameZilla ? "text-[#F5D07A]" : "text-[#9096A2] hover:text-white"
                          }`}
                        >
                          {isSameZilla && <span className="w-1.5 h-1.5 rounded-full bg-[#F5B731]" />}
                          <span>{z.name}</span>
                        </button>
                      </div>
                    </td>

                    <td className="py-2 px-1.5 hidden sm:table-cell">
                      <button
                        type="button"
                        onClick={() => toggleZillaFilter(p.zillaId)}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer max-w-[175px] ${
                          zillaFilter === p.zillaId
                            ? "bg-[#22C55E]/15 border-[#22C55E]/40 text-[#4ADE80]"
                            : isSameZilla
                              ? "bg-[#F5B731]/10 border-[#F5B731]/25 text-[#F5D07A] hover:bg-[#F5B731]/16"
                              : "bg-[#1C1F25] border-white/[0.06] text-[#D1D5DB] hover:border-white/[0.16] hover:text-white"
                        }`}
                        title={`Filter Top 50 by ${z.name}`}
                      >
                        {isSameZilla && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[#F5B731] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{z.name}</span>
                        <span className="font-bangla text-[10px] text-[#9096A2] shrink-0">
                          {z.bnName}
                        </span>
                      </button>
                    </td>

                    <td className="py-2 px-1.5 text-right font-mono font-bold text-[#4ADE80] tabular-nums">
                      {p.personalElo}
                    </td>

                    <td className="py-2 px-1.5 text-right font-mono text-[#9096A2] tabular-nums hidden md:table-cell whitespace-nowrap">
                      {formatRecord(p.wins, p.losses, p.draws)}
                    </td>

                    <td className="py-2 pr-2.5 pl-1 text-right font-mono text-[#9096A2] tabular-nums">
                      {p.totalGames > 0 ? `${p.winRate.toFixed(0)}%` : "—"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* 5. Pinned "Your Standing" Footer Card */}
      {!loading && serverDbConnected && !error && (
        <div className="rounded-xl border border-white/[0.08] bg-[#131518] px-3 py-2.5 text-xs">
          {myStanding?.qualified && myStanding.rank && myStanding.rank <= 50 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-bold text-[#F5B731] shrink-0">
                  #{myStanding.rank}
                </span>
                <span className="text-[#D1D5DB] truncate">
                  You are <span className="font-bold text-white">#{myStanding.rank}</span> of{" "}
                  <span className="font-mono text-white">{totalQualified}</span> qualified players ·
                  Fighting for <span className="font-semibold text-[#F5D07A]">{homeZilla.name}</span>
                </span>
              </div>
              <span className="font-mono font-bold text-[#4ADE80] tabular-nums shrink-0">
                {myStanding.personalElo} ELO
              </span>
            </div>
          ) : myStanding?.qualified && myStanding.rank && myStanding.rank > 50 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono font-bold text-[#F5B731] shrink-0">
                  #{myStanding.rank}
                </span>
                <span className="font-semibold text-white truncate">{myStanding.nickname}</span>
                <span className="text-[11px] text-[#9096A2] truncate">{homeZilla.name}</span>
                <span className="font-mono text-[11px] text-[#9096A2] hidden sm:inline tabular-nums">
                  {formatRecord(myStanding.wins, myStanding.losses, myStanding.draws)} ·{" "}
                  {myStanding.winRate.toFixed(0)}%
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono font-bold text-[#4ADE80] tabular-nums">
                  {myStanding.personalElo}
                </span>
                {myStanding.eloToTop50 !== null && myStanding.eloToTop50 > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F5B731]/12 border border-[#F5B731]/25 text-[#F5D07A] font-mono text-[10px] font-bold tabular-nums">
                    +{myStanding.eloToTop50} ELO to Top 50
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[#9096A2]">
              {(() => {
                const remaining = myStanding ? myStanding.gamesRemaining : localGamesRemaining;
                if (remaining === 0) {
                  return <span>Play 1 more match to sync your rank</span>;
                }
                return (
                  <span>
                    Play <span className="font-bold text-white font-mono">{remaining}</span> more{" "}
                    {remaining === 1 ? "match" : "matches"} to enter Top 50
                  </span>
                );
              })()}
              <span className="font-mono text-[#D1D5DB] tabular-nums">
                Your ELO: {myStanding ? myStanding.personalElo : profile.personalElo}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
