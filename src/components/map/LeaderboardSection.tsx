"use client";

import React, { useId, useRef, useState } from "react";
import { Swords, Trophy, Users } from "lucide-react";
import { ZillaLeaderboard } from "./ZillaLeaderboard";
import { TopPlayersLeaderboard } from "./TopPlayersLeaderboard";

type LeaderboardTab = "zillas" | "players";

interface LeaderboardSectionProps {
  variant?: "desktop" | "mobile";
  maxHeightClass?: string;
  playerZillaName?: string;
  onPlayClick?: () => void;
}

export function LeaderboardSection({
  variant = "desktop",
  maxHeightClass = "max-h-[540px]",
  playerZillaName,
  onPlayClick,
}: LeaderboardSectionProps) {
  const uid = useId();
  const [activeTab, setActiveTab] = useState<LeaderboardTab>("zillas");
  const [hasOpenedPlayers, setHasOpenedPlayers] = useState(false);

  const zillasTabRef = useRef<HTMLButtonElement | null>(null);
  const playersTabRef = useRef<HTMLButtonElement | null>(null);

  const zillasTabId = `${uid}-zillas-tab`;
  const playersTabId = `${uid}-players-tab`;
  const zillasPanelId = `${uid}-zillas-panel`;
  const playersPanelId = `${uid}-players-panel`;

  const selectTab = (tab: LeaderboardTab) => {
    setActiveTab(tab);
    if (tab === "players" && !hasOpenedPlayers) {
      setHasOpenedPlayers(true);
    }
  };

  // Selection by activation (avoids triggering API fetch merely while arrowing across tabs)
  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const key = e.key;
    if (key === "ArrowRight" || key === "End") {
      e.preventDefault();
      if (document.activeElement === zillasTabRef.current || key === "End") {
        playersTabRef.current?.focus();
      } else {
        zillasTabRef.current?.focus();
      }
    } else if (key === "ArrowLeft" || key === "Home") {
      e.preventDefault();
      if (document.activeElement === playersTabRef.current || key === "Home") {
        zillasTabRef.current?.focus();
      } else {
        playersTabRef.current?.focus();
      }
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Desktop Header (adapts cleanly to active tab; 64 Zillas stays default) */}
      {variant === "desktop" && (
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight text-white">
              {activeTab === "zillas" ? "64-Zilla Leaderboard" : "Top 50 Players"}
            </h2>
            <p className="text-xs text-[#9096A2] mt-0.5">
              {activeTab === "zillas"
                ? "Every match updates Bangladesh\u2019s district rankings"
                : "Top individual defenders across all 64 Zillas"}
            </p>
          </div>
          {onPlayClick && playerZillaName && (
            <button
              type="button"
              onClick={onPlayClick}
              className="btn-chess-primary px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Swords className="w-3.5 h-3.5" />
              Play for {playerZillaName}
            </button>
          )}
        </div>
      )}

      {/* Accessible Single-Row Tablist (64 Zillas visually primary, Top 50 Players secondary) */}
      <div
        role="tablist"
        aria-label="Leaderboard views"
        onKeyDown={handleTabKeyDown}
        className="flex items-center gap-1 border-b border-white/[0.08]"
      >
        <button
          ref={zillasTabRef}
          type="button"
          role="tab"
          id={zillasTabId}
          aria-selected={activeTab === "zillas"}
          tabIndex={activeTab === "zillas" ? 0 : -1}
          onClick={() => selectTab("zillas")}
          className={`relative shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap rounded-t-lg ${
            activeTab === "zillas"
              ? "text-[#4ADE80] bg-[#22C55E]/[0.07] after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-[#22C55E]"
              : "text-[#9096A2] hover:text-white hover:bg-white/[0.03]"
          }`}
        >
          <Trophy className="w-3.5 h-3.5 shrink-0" />
          <span>64 Zillas</span>
          <span
            className={`px-1.5 py-px rounded text-[10px] font-mono tabular-nums ${
              activeTab === "zillas"
                ? "bg-[#22C55E]/20 text-[#4ADE80]"
                : "bg-white/[0.06] text-[#9096A2]"
            }`}
          >
            64
          </span>
        </button>

        <button
          ref={playersTabRef}
          type="button"
          role="tab"
          id={playersTabId}
          aria-selected={activeTab === "players"}
          tabIndex={activeTab === "players" ? 0 : -1}
          onClick={() => selectTab("players")}
          className={`relative shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap rounded-t-lg ${
            activeTab === "players"
              ? "text-white bg-white/[0.05] after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-[#F5B731]"
              : "text-[#9096A2] hover:text-[#D1D5DB] hover:bg-white/[0.03]"
          }`}
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>Top 50 Players</span>
          <span
            className={`px-1.5 py-px rounded text-[10px] font-mono tabular-nums ${
              activeTab === "players"
                ? "bg-[#F5B731]/18 text-[#F5B731]"
                : "bg-white/[0.05] text-[#6B7280]"
            }`}
          >
            50
          </span>
        </button>
      </div>

      {/* Tab Panels */}
      <div
        role="tabpanel"
        id={zillasPanelId}
        aria-labelledby={zillasTabId}
        hidden={activeTab !== "zillas"}
      >
        <ZillaLeaderboard maxHeightClass={maxHeightClass} />
      </div>

      <div
        role="tabpanel"
        id={playersPanelId}
        aria-labelledby={playersTabId}
        hidden={activeTab !== "players"}
      >
        {hasOpenedPlayers && (
          <TopPlayersLeaderboard
            isActive={activeTab === "players"}
            maxHeightClass={variant === "mobile" ? "max-h-[calc(100dvh-390px)]" : "max-h-[450px]"}
            compact={variant === "mobile"}
          />
        )}
      </div>
    </div>
  );
}
