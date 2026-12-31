"use client";

import React, { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Search, Trophy, MapPin } from "lucide-react";
import { DIVISIONS, type Division } from "@/data/districts";
import { useDabaru } from "@/lib/leaderboardStore";

interface ZillaLeaderboardProps {
  maxHeightClass?: string;
  onPickZilla?: (zillaId: string) => void;
}

export function ZillaLeaderboard({
  maxHeightClass = "max-h-[380px]",
  onPickZilla,
}: ZillaLeaderboardProps) {
  const { rankedZillas, profile, setSelectedMapZillaId } = useDabaru();
  const [query, setQuery] = useState("");
  const [division, setDivision] = useState<Division | "All">("All");
  const homeRowRef = useRef<HTMLTableRowElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rankedZillas.filter((z) => {
      if (division !== "All" && z.division !== division) return false;
      if (!q) return true;
      return (
        z.name.toLowerCase().includes(q) ||
        z.bnName.includes(q) ||
        z.code.toLowerCase().includes(q) ||
        z.aliases.some((a) => a.toLowerCase().includes(q)) ||
        String(z.rank) === q
      );
    });
  }, [rankedZillas, query, division]);

  const homeZilla = useMemo(
    () => rankedZillas.find((z) => z.id === profile.zillaId) ?? rankedZillas[0],
    [rankedZillas, profile.zillaId]
  );

  const jumpToHome = () => {
    setQuery("");
    setDivision("All");
    setSelectedMapZillaId(profile.zillaId);
    window.setTimeout(() => {
      homeRowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Search + Jump to My Zilla */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-[#A9C2B4] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search 64 Zillas (বাংলা / English)..."
            aria-label="Search Bangladesh districts"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#092019] border border-white/[0.08] text-xs text-white placeholder:text-[#8DAA9B] focus:outline-none focus:border-[#35B57C]"
          />
        </div>
        <button
          type="button"
          onClick={jumpToHome}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F9B233]/14 hover:bg-[#F9B233]/22 text-[#F9B233] border border-[#F9B233]/30 text-xs font-bold transition-colors cursor-pointer"
        >
          <MapPin className="w-3 h-3" />
          #{homeZilla.rank}
        </button>
      </div>

      {/* Division Filter Pills */}
      <div className="flex items-center gap-1 overflow-x-auto dabaru-scroll pb-0.5">
        <button
          type="button"
          onClick={() => setDivision("All")}
          className={`shrink-0 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            division === "All"
              ? "bg-[#35B57C] text-[#06251C]"
              : "bg-[#1B4A3F] text-[#A9C2B4] hover:text-white"
          }`}
        >
          All (64)
        </button>
        {DIVISIONS.map((div) => (
          <button
            key={div}
            type="button"
            onClick={() => setDivision(div)}
            className={`shrink-0 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              division === div
                ? "bg-[#35B57C] text-[#06251C]"
                : "bg-[#1B4A3F] text-[#A9C2B4] hover:text-white"
            }`}
          >
            {div}
          </button>
        ))}
      </div>

      {/* Standings Table */}
      <div className={`rounded-xl border border-white/[0.08] bg-[#092019] overflow-y-auto dabaru-scroll ${maxHeightClass}`}>
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-[#123A31] border-b border-white/[0.08] text-[11px] text-[#A9C2B4]">
            <tr>
              <th scope="col" className="py-2 pl-2.5 pr-1 font-semibold w-12">Rank</th>
              <th scope="col" className="py-2 px-1.5 font-semibold">Zilla</th>
              <th scope="col" className="py-2 px-1.5 font-semibold text-right">ELO</th>
              <th scope="col" className="py-2 pr-2.5 pl-1 font-semibold text-right">Win%</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-6 text-center text-[#A9C2B4]">
                  No district matches &ldquo;{query}&rdquo;
                </td>
              </tr>
            ) : (
              filtered.map((z) => {
                const isHome = z.id === profile.zillaId;
                return (
                  <tr
                    key={z.id}
                    ref={isHome ? homeRowRef : null}
                    tabIndex={0}
                    onClick={() => {
                      setSelectedMapZillaId(z.id);
                      onPickZilla?.(z.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedMapZillaId(z.id);
                        onPickZilla?.(z.id);
                      }
                    }}
                    className={`border-b border-white/[0.05] last:border-b-0 cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#35B57C] ${
                      isHome
                        ? "bg-[#F9B233]/10 hover:bg-[#F9B233]/16"
                        : "hover:bg-white/[0.03]"
                    }`}
                  >
                    <td className="py-2 pl-2.5 pr-1 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span
                          className={`font-mono font-bold inline-flex items-center gap-0.5 ${
                            z.rank === 1
                              ? "text-[#F9B233]"
                              : z.rank === 2
                                ? "text-[#D4D4D8]"
                                : z.rank === 3
                                  ? "text-[#CD7F32]"
                                  : "text-[#A9C2B4]"
                          }`}
                        >
                          {z.rank <= 3 && <Trophy className="w-3 h-3" />}
                          {z.rank}
                        </span>
                        {z.rankDelta > 0 && (
                          <span className="text-[11px] font-bold text-[#7BE0AE] inline-flex items-center">
                            <ArrowUp className="w-2.5 h-2.5" />
                            {z.rankDelta}
                          </span>
                        )}
                        {z.rankDelta < 0 && (
                          <span className="text-[11px] font-bold text-[#F87171] inline-flex items-center">
                            <ArrowDown className="w-2.5 h-2.5" />
                            {Math.abs(z.rankDelta)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-1.5">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className={`font-semibold truncate ${isHome ? "text-[#F9B233]" : "text-white"}`}>
                          {z.name}
                        </span>
                        <span className="font-bangla text-[11px] text-[#A9C2B4] hidden sm:inline shrink-0">
                          {z.bnName}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono font-bold text-[#7BE0AE] tabular-nums">
                      {z.elo}
                    </td>
                    <td className="py-2 pr-2.5 pl-1 text-right font-mono text-[#A9C2B4] tabular-nums">
                      {z.totalGames > 0 ? `${z.winRate.toFixed(0)}%` : "—"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
