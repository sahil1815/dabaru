"use client";

import React from "react";
import { type Color } from "chess.js";
import { formatEvalLabel } from "@/engine/gameReviewer";

interface EvalBarProps {
  whiteCp: number;
  whiteMate: number | null;
  whiteWinPct: number;
  orientation: Color;
}

export function EvalBar({
  whiteCp,
  whiteMate,
  whiteWinPct,
  orientation,
}: EvalBarProps) {
  const isMateDelivered = whiteMate === 0;
  const whiteHeightPct = isMateDelivered
    ? whiteCp >= 0
      ? 100
      : 0
    : Math.max(4, Math.min(96, whiteWinPct));

  const whiteAdvantage = whiteMate !== null ? (whiteMate > 0 || (whiteMate === 0 && whiteCp >= 0)) : whiteCp >= 0;
  const label = formatEvalLabel(whiteCp, whiteMate);

  // Position White fill at bottom when playing White, top when playing Black
  const whiteAtBottom = orientation === "w";
  const labelAtBottom = whiteAdvantage ? whiteAtBottom : !whiteAtBottom;

  return (
    <div
      className="relative w-6 sm:w-7 self-stretch rounded-[6px] overflow-hidden bg-[#1D2026] border border-white/[0.1] select-none shrink-0"
      aria-label={`Evaluation ${label}`}
      title={`Evaluation: ${label}`}
    >
      {/* White advantage fill */}
      <div
        className={`absolute inset-x-0 bg-[#F5F6F8] transition-[height] duration-300 ease-out ${
          whiteAtBottom ? "bottom-0" : "top-0"
        }`}
        style={{ height: `${whiteHeightPct}%` }}
      />

      {/* Midpoint hairline */}
      <div className="absolute inset-x-0 top-1/2 -translate-y-px h-[1.5px] bg-[#22C55E]/40 pointer-events-none" />

      {/* Score label pinned inside the winning side's end */}
      <span
        className={`absolute inset-x-0 text-center font-mono text-[8.5px] sm:text-[9.5px] font-bold leading-none tabular-nums px-[1px] pointer-events-none ${
          labelAtBottom ? "bottom-1.5" : "top-1.5"
        } ${whiteAdvantage ? "text-[#111215]" : "text-[#F5F6F8]"}`}
      >
        {label}
      </span>
    </div>
  );
}
