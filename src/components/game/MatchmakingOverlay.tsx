"use client";

import React from "react";
import { Clock, Radio, Timer, Users, X, Zap } from "lucide-react";
import { TIME_CONTROLS, type TimeControlId } from "@/lib/leaderboardStore";

interface MatchmakingOverlayProps {
  zillaName: string;
  zillaBnName: string;
  timeControl: TimeControlId;
  onlineCount: number;
  statusMessage: string;
  elapsedSec: number;
  onCancel: () => void;
}

export function MatchmakingOverlay({
  zillaName,
  zillaBnName,
  timeControl,
  onlineCount,
  statusMessage,
  elapsedSec,
  onCancel,
}: MatchmakingOverlayProps) {
  return (
    <div className="absolute inset-0 z-30 rounded-[4px] bg-[#1D1B18]/92 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center">
      {/* Radar rings */}
      <div className="relative w-24 h-24 flex items-center justify-center mb-5">
        <span className="absolute inset-0 rounded-full border-2 border-[#81B64C]/40 animate-ping" />
        <span className="absolute inset-2 rounded-full border-2 border-[#F5B731]/50 animate-pulse" />
        <div className="relative w-16 h-16 rounded-full bg-[#262421] border-2 border-[#81B64C] flex flex-col items-center justify-center shadow-[0_0_24px_rgba(129,182,76,0.35)]">
          <Radio className="w-6 h-6 text-[#81B64C]" />
          <span className="font-mono text-[10px] font-bold text-[#F5B731] mt-0.5">
            {elapsedSec}s
          </span>
        </div>
      </div>

      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#81B64C]/18 text-[#A6D66E] text-[11px] font-bold uppercase tracking-wider mb-2">
        {TIME_CONTROLS[timeControl].category === "bullet" ? (
          <Zap className="w-3 h-3 text-[#F5B731]" />
        ) : TIME_CONTROLS[timeControl].category === "rapid" ? (
          <Timer className="w-3 h-3 text-[#60A5FA]" />
        ) : (
          <Clock className="w-3 h-3 text-[#81B64C]" />
        )}
        {timeControl} {TIME_CONTROLS[timeControl].modeName} Queue
      </div>

      <h2 className="text-lg sm:text-xl font-extrabold text-white">
        Defending <span className="text-[#F5B731]">{zillaName}</span>{" "}
        <span className="font-bangla text-base text-[#BABABA]">({zillaBnName})</span>
      </h2>
      <p className="text-xs sm:text-sm text-[#BABABA] mt-1.5 max-w-[280px]">
        {statusMessage}
      </p>

      <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4D2CC] bg-[#262421] px-3 py-1.5 rounded-full border border-[#3F3D38]">
        <Users className="w-3.5 h-3.5 text-[#81B64C]" />
        <span className="font-mono">{onlineCount}</span> players online across 64 Zillas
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
