"use client";

import React, { useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Trophy, Flame, Users } from "lucide-react";
import { BD_MAP_PATHS, BD_MAP_VIEWBOX } from "@/data/bdMapPaths";
import { useDabaru, type RankedZilla } from "@/lib/leaderboardStore";

function getTierColor(rank: number, isHome: boolean, isHovered: boolean): string {
  if (isHome) return isHovered ? "#FCD34D" : "#F5B731";
  if (isHovered) return "#B8E16F";
  if (rank <= 3) return "#D9A426";
  if (rank <= 10) return "#81B64C";
  if (rank <= 25) return "#5D8A42";
  if (rank <= 45) return "#465D41";
  return "#3D3B37";
}

interface BangladeshMapProps {
  onSelectZilla?: (zillaId: string) => void;
  compact?: boolean;
}

export function BangladeshMap({ onSelectZilla, compact = false }: BangladeshMapProps) {
  const uid = useId();
  const gridPatternId = `${uid}-bd-grid`;
  const homeGlowId = `${uid}-home-glow`;
  const { rankedZillas, profile, selectedMapZillaId, setSelectedMapZillaId } = useDabaru();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const byId = useMemo(() => {
    const map: Record<string, RankedZilla> = {};
    for (const z of rankedZillas) map[z.id] = z;
    return map;
  }, [rankedZillas]);

  const activeId = hoveredId ?? selectedMapZillaId ?? profile.zillaId;
  const activeZilla = byId[activeId] ?? rankedZillas[0];
  const homePath = BD_MAP_PATHS[profile.zillaId];

  return (
    <div className="flex flex-col gap-3">
      {/* Map canvas */}
      <div className="relative bg-[#201E1B] rounded-lg border border-[#3F3D38] p-2 overflow-hidden">
        <svg
          viewBox={BD_MAP_VIEWBOX}
          className={`w-full ${compact ? "max-h-[290px]" : "max-h-[410px]"} h-auto mx-auto block`}
          role="img"
          aria-label="Interactive Bangladesh 64-district ELO dominance map"
        >
          {/* Subtle grid backdrop */}
          <defs>
            <pattern id={gridPatternId} width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="0.7" />
            </pattern>
            <filter id={homeGlowId} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <rect x="0" y="0" width="500" height="660" fill={`url(#${gridPatternId})`} />

          {/* All 64 District paths */}
          <g>
            {rankedZillas.map((z) => {
              const p = BD_MAP_PATHS[z.id];
              if (!p) return null;
              const isHome = z.id === profile.zillaId;
              const isHovered = z.id === hoveredId || z.id === selectedMapZillaId;
              const fill = getTierColor(z.rank, isHome, isHovered);

              return (
                <path
                  key={z.id}
                  d={p.d}
                  fill={fill}
                  stroke={isHome ? "#FFF5CC" : isHovered ? "#FFFFFF" : "#1C1A17"}
                  strokeWidth={isHome ? 2.1 : isHovered ? 1.8 : 0.85}
                  strokeLinejoin="round"
                  className="cursor-pointer transition-colors duration-150"
                  onMouseEnter={() => setHoveredId(z.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    setSelectedMapZillaId(z.id);
                    onSelectZilla?.(z.id);
                  }}
                >
                  <title>{`#${z.rank} ${z.name} (${z.bnName}) — ${z.elo} ELO`}</title>
                </path>
              );
            })}
          </g>

          {/* Home Zilla golden beacon pin */}
          {homePath && (
            <g pointerEvents="none" filter={`url(#${homeGlowId})`}>
              <circle
                cx={homePath.cx}
                cy={homePath.cy}
                r="7"
                fill="none"
                stroke="#FFF0B3"
                strokeWidth="1.6"
                opacity="0.85"
              >
                <animate attributeName="r" values="5;14;5" dur="2.4s" repeatCount="indefinite" />
                <animate attributeName="opacity" values="0.9;0.1;0.9" dur="2.4s" repeatCount="indefinite" />
              </circle>
              <circle cx={homePath.cx} cy={homePath.cy} r="4.2" fill="#FFFFFF" stroke="#262421" strokeWidth="1.4" />
            </g>
          )}
        </svg>

        {/* Legend pill bar */}
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-2 border-t border-[#3F3D38]/70 text-[10px] text-[#BABABA]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[#F5B731]" /> Your Zilla
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[#D9A426]" /> Top 3
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[#81B64C]" /> Top 10
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[#5D8A42]" /> Top 25
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[#3D3B37]" /> #46–64
          </span>
        </div>
      </div>

      {/* Live Tooltip / Selected District Card */}
      {activeZilla && (
        <div className="rounded-lg bg-[#201E1B] border border-[#3F3D38] p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-[#383531] text-[#F5B731]">
                  {activeZilla.rank <= 3 && <Trophy className="w-3 h-3" />}
                  #{activeZilla.rank}
                </span>
                <span className="font-bold text-white text-sm truncate">
                  {activeZilla.name}
                </span>
                <span className="font-bangla text-xs text-[#BABABA]">
                  {activeZilla.bnName}
                </span>
                {activeZilla.id === profile.zillaId && (
                  <span className="px-1.5 py-0.5 rounded bg-[#F5B731]/20 text-[#F5B731] text-[10px] font-bold uppercase tracking-wide">
                    Home
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#BABABA] mt-0.5">
                {activeZilla.division} Division · {activeZilla.code}
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono font-bold text-base text-[#81B64C] leading-tight">
                {activeZilla.elo}
              </div>
              <div className="text-[10px] font-semibold flex items-center justify-end gap-0.5">
                {activeZilla.rankDelta > 0 ? (
                  <span className="text-[#81B64C] inline-flex items-center">
                    <ArrowUp className="w-3 h-3" /> {activeZilla.rankDelta}
                  </span>
                ) : activeZilla.rankDelta < 0 ? (
                  <span className="text-[#E05A5A] inline-flex items-center">
                    <ArrowDown className="w-3 h-3" /> {Math.abs(activeZilla.rankDelta)}
                  </span>
                ) : (
                  <span className="text-[#888580]">Steady</span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-2.5 pt-2.5 border-t border-[#3F3D38]/70 text-center">
            <div>
              <div className="text-[10px] text-[#BABABA] uppercase tracking-wider">Wins</div>
              <div className="font-mono text-xs font-bold text-white">{activeZilla.wins}</div>
            </div>
            <div>
              <div className="text-[10px] text-[#BABABA] uppercase tracking-wider">Win Rate</div>
              <div className="font-mono text-xs font-bold text-white">
                {activeZilla.totalGames > 0 ? `${activeZilla.winRate}%` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#BABABA] uppercase tracking-wider inline-flex items-center gap-0.5">
                <Users className="w-2.5 h-2.5" /> Live
              </div>
              <div className="font-mono text-xs font-bold text-[#F5B731] inline-flex items-center gap-0.5">
                <Flame className="w-3 h-3" />
                {activeZilla.activePlayers}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Lightweight static Bangladesh map highlighting a single Zilla in gold.
 * Used inside the Post-Game Share Card for crisp html-to-image export.
 */
export function MiniBangladeshMap({
  highlightZillaId,
  className = "w-full h-full",
}: {
  highlightZillaId: string;
  className?: string;
}) {
  const hp = BD_MAP_PATHS[highlightZillaId];
  return (
    <svg viewBox={BD_MAP_VIEWBOX} className={className} aria-hidden="true">
      {Object.entries(BD_MAP_PATHS).map(([id, p]) => {
        const isTarget = id === highlightZillaId;
        return (
          <path
            key={id}
            d={p.d}
            fill={isTarget ? "#F5B731" : "#404B3A"}
            stroke={isTarget ? "#FFFFFF" : "#1E1C19"}
            strokeWidth={isTarget ? 2.4 : 0.8}
            strokeLinejoin="round"
          />
        );
      })}
      {hp && (
        <circle
          cx={hp.cx}
          cy={hp.cy}
          r="9"
          fill="#FFFFFF"
          stroke="#F5B731"
          strokeWidth="4"
        />
      )}
    </svg>
  );
}
