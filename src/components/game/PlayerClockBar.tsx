"use client";

import React, { useSyncExternalStore } from "react";
import { type Color, type PieceSymbol } from "chess.js";
import { Flame, Bot, Clock } from "lucide-react";
import { StauntonPiece } from "@/components/board/StauntonPieces";
import { type ReactionChip } from "@/data/rivals";

export interface ClockStore {
  subscribe: (listener: () => void) => () => void;
  getMs: (color: Color) => number;
}

const NOOP_SUBSCRIBE = () => () => {};

const LiveClockDisplay = React.memo(function LiveClockDisplay({
  clockStore,
  pieceColor,
  fallbackMs,
  isActiveTurn,
  nickname,
}: {
  clockStore?: ClockStore;
  pieceColor: Color;
  fallbackMs: number;
  isActiveTurn: boolean;
  nickname: string;
}) {
  const clockMs = useSyncExternalStore(
    clockStore ? clockStore.subscribe : NOOP_SUBSCRIBE,
    () => (clockStore ? clockStore.getMs(pieceColor) : fallbackMs),
    () => fallbackMs
  );
  const isLowTime = clockMs <= 10_000;
  const formatted = formatChessClock(clockMs);

  return (
    <div
      className={`shrink-0 min-w-[92px] sm:min-w-[106px] px-3 py-1.5 rounded-lg font-mono font-bold text-xl sm:text-2xl tabular-nums leading-none flex items-center justify-end gap-1.5 transition-colors ${
        isLowTime && isActiveTurn
          ? "bg-[#EF4444] text-white clock-danger"
          : isActiveTurn
            ? "bg-white text-[#111215] shadow-[0_2px_12px_rgba(0,0,0,0.35)]"
            : isLowTime
              ? "bg-[#EF4444]/20 text-[#FCA5A5] border border-[#EF4444]/30"
              : "bg-[#191B1F] text-[#9096A2] border border-white/[0.08]"
      }`}
      aria-label={`${nickname} clock ${formatted}`}
    >
      {isActiveTurn && <Clock className="w-3.5 h-3.5 opacity-65 shrink-0" />}
      <span>{formatted}</span>
    </div>
  );
});

export function formatChessClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped > 0 && clamped < 100) {
    return "0:00.1";
  }
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (clamped < 20_000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

interface PlayerClockBarProps {
  nickname: string;
  zillaName: string;
  zillaBnName: string;
  zillaCode: string;
  elo: number;
  streak: number;
  pieceColor: Color;
  capturedPieces: Array<Exclude<PieceSymbol, "k">>;
  materialAdvantage: number; // positive if THIS player is ahead
  clockMs?: number;
  clockStore?: ClockStore;
  isActiveTurn: boolean;
  isThinking?: boolean;
  isAI?: boolean;
  reaction?: { chip: ReactionChip; key: number } | null;
  position: "top" | "bottom";
}

export const PlayerClockBar = React.memo(function PlayerClockBar({
  nickname,
  zillaName,
  zillaCode,
  elo,
  streak,
  pieceColor,
  capturedPieces,
  materialAdvantage,
  clockMs = 0,
  clockStore,
  isActiveTurn,
  isThinking = false,
  isAI = false,
  reaction = null,
  position,
}: PlayerClockBarProps) {
  const capturedColor: Color = pieceColor === "w" ? "b" : "w";

  return (
    <div className="relative flex items-center justify-between gap-2.5 py-2 px-2.5 sm:px-0.5">
      {/* Floating Reaction Speech Bubble */}
      {reaction && (
        <div
          key={reaction.key}
          className={`animate-reaction pointer-events-none absolute left-12 z-30 ${
            position === "top" ? "top-full mt-1" : "bottom-full mb-1"
          }`}
        >
          <div className="font-bangla px-3 py-1.5 rounded-full bg-white text-[#111215] text-xs font-extrabold shadow-[0_6px_18px_rgba(0,0,0,0.45)] border-2 border-[#22C55E] whitespace-nowrap">
            {reaction.chip.label}
          </div>
        </div>
      )}

      {/* Left: Avatar + Nameplate + Material strip */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {/* Square avatar with Zilla badge (or neutral AI Bot icon) */}
        <div
          className={`relative shrink-0 w-9 h-9 rounded-lg flex items-center justify-center font-extrabold text-[11px] tracking-tight border ${
            position === "bottom"
              ? "bg-[#F5B731]/14 border-[#F5B731]/35 text-[#F5B731]"
              : isAI
                ? "bg-[#22252B] border-white/[0.08] text-[#22C55E]"
                : "bg-[#22252B] border-white/[0.08] text-[#E5E7EB]"
          }`}
          title={isAI ? "AI Opponent (no human available)" : zillaName}
        >
          {isAI ? (
            <Bot className="w-4 h-4 text-[#22C55E]" />
          ) : (
            <span>{zillaCode}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-sm text-white truncate leading-tight">
              {nickname}
            </span>
            <span className="font-mono text-xs text-[#9096A2] shrink-0">
              ({elo})
            </span>
            {streak >= 2 && (
              <span
                className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-[#F5B731]/15 text-[#F5B731] text-[10px] font-bold shrink-0"
                title={`${streak}-game win streak`}
              >
                <Flame className="w-2.5 h-2.5 fill-[#F5B731]" />
                {streak}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 h-[18px] overflow-hidden mt-0.5">
            <span className="text-[10px] font-semibold text-[#9096A2] truncate">
              {zillaName}
            </span>

            {isThinking && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[#22C55E] font-semibold">
                <span className="flex gap-0.5">
                  <span className="w-1 h-1 rounded-full bg-[#22C55E] animate-bounce [animation-delay:-0.2s]" />
                  <span className="w-1 h-1 rounded-full bg-[#22C55E] animate-bounce [animation-delay:-0.1s]" />
                  <span className="w-1 h-1 rounded-full bg-[#22C55E] animate-bounce" />
                </span>
              </span>
            )}

            {/* Captured piece Staunton mini-icons + material advantage */}
            {capturedPieces.length > 0 && (
              <div className="flex items-center -space-x-1.5 ml-1 overflow-hidden">
                {capturedPieces.slice(0, 10).map((pt, idx) => (
                  <div key={`${pt}-${idx}`} className="w-3.5 h-3.5 shrink-0 opacity-90">
                    <StauntonPiece color={capturedColor} type={pt} className="w-full h-full" />
                  </div>
                ))}
              </div>
            )}
            {materialAdvantage > 0 && (
              <span className="font-mono text-[10px] font-bold text-[#D1D5DB] bg-[#22252B] px-1 rounded leading-tight">
                +{materialAdvantage}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Right: Digital clock (isolated via useSyncExternalStore so 10Hz ticks never re-render parent) */}
      <LiveClockDisplay
        clockStore={clockStore}
        pieceColor={pieceColor}
        fallbackMs={clockMs}
        isActiveTurn={isActiveTurn}
        nickname={nickname}
      />
    </div>
  );
});
