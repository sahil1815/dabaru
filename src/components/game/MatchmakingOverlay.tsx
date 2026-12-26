"use client";

import React from "react";
import { Clock, Radio, ShieldCheck, Timer, Users, X, Zap } from "lucide-react";
import { getQueueEloRange, MAX_QUEUE_ELO_DIFF } from "@/lib/elo";
import { TIME_CONTROLS, type TimeControlId } from "@/lib/leaderboardStore";

interface MatchmakingOverlayProps {
  zillaName: string;
  zillaBnName: string;
  timeControl: TimeControlId;
  playerElo: number;
  onlineCount: number;
  statusMessage: string;
  elapsedSec: number;
  onCancel: () => void;
}

export function MatchmakingOverlay({
  zillaName,
  zillaBnName,
  timeControl,
  playerElo,
  onlineCount,
  statusMessage,
  elapsedSec,
  onCancel,
}: MatchmakingOverlayProps) {
  const { min: minElo, max: maxElo } = getQueueEloRange(playerElo, MAX_QUEUE_ELO_DIFF);

  return (
    <div className="absolute inset-0 z-30 rounded-none sm:rounded-[6px] bg-[#111215]/92 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
      {/* Radar rings */}
      <div className="relative w-24 h-24 flex items-center justify-center mb-5">
        <span className="absolute inset-0 rounded-full border-2 border-[#22C55E]/35 animate-ping" />
        <span className="absolute inset-2 rounded-full border-2 border-[#F5B731]/40 animate-pulse" />
        <div className="relative w-16 h-16 rounded-full bg-[#191B1F] border-2 border-[#22C55E] flex flex-col items-center justify-center shadow-[0_0_24px_rgba(34,197,94,0.3)]">
          <Radio className="w-6 h-6 text-[#22C55E]" />
          <span className="font-mono text-[10px] font-bold text-[#F5B731] mt-0.5">
            {elapsedSec}s
          </span>
        </div>
      </div>

      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#22C55E]/15 text-[#4ADE80] text-[11px] font-bold uppercase tracking-wider mb-2">
        {TIME_CONTROLS[timeControl].category === "bullet" ? (
          <Zap className="w-3 h-3 text-[#F5B731]" />
        ) : TIME_CONTROLS[timeControl].category === "rapid" ? (
          <Timer className="w-3 h-3 text-[#4ADE80]" />
        ) : (
          <Clock className="w-3 h-3 text-[#22C55E]" />
        )}
        {timeControl} {TIME_CONTROLS[timeControl].modeName} Queue
      </div>

      <h2 className="text-lg sm:text-xl font-bold text-white">
        Defending <span className="text-[#F5B731]">{zillaName}</span>{" "}
        <span className="font-bangla text-base text-[#9096A2]">({zillaBnName})</span>
      </h2>
      <p className="text-xs sm:text-sm text-[#9096A2] mt-1.5 max-w-[300px]">
        {statusMessage}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#86EFAC] bg-[#22C55E]/10 px-3 py-1.5 rounded-full border border-[#22C55E]/30">
          <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
          <span className="font-mono">
            Fair Match: {minElo}–{maxElo} ELO (±{MAX_QUEUE_ELO_DIFF})
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D1D5DB] bg-[#191B1F] px-3 py-1.5 rounded-full border border-white/[0.08]">
          <Users className="w-3.5 h-3.5 text-[#22C55E]" />
          <span className="font-mono">{onlineCount}</span> online across 64 Zillas
        </div>
      </div>

      <button
        type="button"
        onClick={onCancel}
        className="mt-6 btn-chess-secondary px-5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" /> Cancel Search
      </button>
    </div>
  );
}
