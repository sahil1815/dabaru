"use client";

import React from "react";
import { Clock, Radio, ShieldCheck, Timer, Users, X, Zap } from "lucide-react";
import {
  getProgressiveQueueStage,
  getQueueEloRange,
  QUEUE_STAGE1_ELO_DIFF,
  QUEUE_STAGE2_ELO_DIFF,
} from "@/lib/elo";
import { TIME_CONTROLS, type TimeControlId } from "@/lib/leaderboardStore";

interface MatchmakingOverlayProps {
  zillaName: string;
  zillaBnName: string;
  timeControl: TimeControlId;
  playerElo: number;
  onlineCount: number;
  statusMessage: string;
  elapsedSec: number;
  humansOnly?: boolean;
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
  humansOnly = false,
  onCancel,
}: MatchmakingOverlayProps) {
  const { min: min100, max: max100 } = getQueueEloRange(playerElo, QUEUE_STAGE1_ELO_DIFF);
  const { min: min250, max: max250 } = getQueueEloRange(playerElo, QUEUE_STAGE2_ELO_DIFF);
  const stageInfo = getProgressiveQueueStage(elapsedSec);
  const elapsedLabel =
    elapsedSec < 60
      ? `${elapsedSec}s`
      : `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const stageSteps: Array<{
    key: "fair" | "expanded" | "open";
    label: string;
    activeClass: string;
    barClass: string;
  }> = [
    {
      key: "fair",
      label: "±100",
      activeClass: "text-[#4ADE80]",
      barClass: "bg-[#22C55E]",
    },
    {
      key: "expanded",
      label: "±250",
      activeClass: "text-[#F5D07A]",
      barClass: "bg-[#F5B731]",
    },
    {
      key: "open",
      label: "Open",
      activeClass: "text-[#7DD3FC]",
      barClass: "bg-[#38BDF8]",
    },
  ];
  const activeStepIdx =
    stageInfo.stage === "fair" ? 0 : stageInfo.stage === "expanded" ? 1 : 2;

  return (
    <div className="absolute inset-0 z-30 rounded-none sm:rounded-[6px] bg-[#111215]/92 backdrop-blur-sm flex flex-col items-center justify-center p-3.5 sm:p-5 text-center overflow-hidden">
      {/* Radar rings */}
      <div className="relative w-16 h-16 sm:w-20 sm:h-20 flex items-center justify-center mb-2.5 sm:mb-3.5 shrink-0">
        <span className="absolute inset-0 rounded-full border-2 border-[#22C55E]/35 animate-ping" />
        <span className="absolute inset-1.5 sm:inset-2 rounded-full border-2 border-[#F5B731]/40 animate-pulse" />
        <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#191B1F] border-2 border-[#22C55E] flex flex-col items-center justify-center shadow-[0_0_24px_rgba(34,197,94,0.3)]">
          <Radio className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-[#22C55E]" />
          <span className="font-mono text-[10px] font-bold text-[#F5B731] mt-0.5 tabular-nums leading-none">
            {elapsedLabel}
          </span>
        </div>
      </div>

      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:py-1 rounded-full bg-[#22C55E]/15 text-[#4ADE80] text-[10px] sm:text-[11px] font-bold uppercase tracking-wider mb-1.5 shrink-0">
        {TIME_CONTROLS[timeControl].category === "bullet" ? (
          <Zap className="w-3 h-3 text-[#F5B731]" />
        ) : TIME_CONTROLS[timeControl].category === "rapid" ? (
          <Timer className="w-3 h-3 text-[#4ADE80]" />
        ) : (
          <Clock className="w-3 h-3 text-[#22C55E]" />
        )}
        {timeControl} {TIME_CONTROLS[timeControl].modeName} Queue
      </div>

      <h2 className="text-base sm:text-lg font-bold text-white leading-snug">
        Defending <span className="text-[#F5B731]">{zillaName}</span>{" "}
        <span className="font-bangla text-sm sm:text-base text-[#9096A2]">({zillaBnName})</span>
      </h2>
      <p className="text-[11.5px] sm:text-xs text-[#9096A2] mt-1 max-w-[300px] leading-snug">
        {statusMessage}
      </p>

      {/* 3-step progressive range funnel */}
      <div className="mt-2.5 sm:mt-3 w-full max-w-[230px]" aria-label="ELO search expansion progress">
        <div className="grid grid-cols-3 gap-1.5">
          {stageSteps.map((step, idx) => {
            const reached = idx <= activeStepIdx;
            const current = idx === activeStepIdx;
            return (
              <div key={step.key} className="flex flex-col items-center gap-1">
                <div className="w-full h-1 rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      reached ? step.barClass : "w-0"
                    } ${current ? "animate-pulse" : ""}`}
                    style={{ width: reached ? "100%" : "0%" }}
                  />
                </div>
                <span
                  className={`font-mono text-[10px] font-bold tracking-tight transition-colors ${
                    current
                      ? step.activeClass
                      : reached
                        ? "text-[#D1D5DB]"
                        : "text-[#6B7280]"
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-2.5 sm:mt-3 flex flex-wrap items-center justify-center gap-1.5">
        {stageInfo.stage === "fair" ? (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#86EFAC] bg-[#22C55E]/10 px-2.5 py-1 rounded-full border border-[#22C55E]/30">
            <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
            <span className="font-mono">
              Fair Match · {min100}–{max100} (±{QUEUE_STAGE1_ELO_DIFF})
            </span>
          </div>
        ) : stageInfo.stage === "expanded" ? (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#FDE68A] bg-[#F5B731]/12 px-2.5 py-1 rounded-full border border-[#F5B731]/35">
            <ShieldCheck className="w-3.5 h-3.5 text-[#F5B731] shrink-0" />
            <span className="font-mono">
              Expanding · {min250}–{max250} (±{QUEUE_STAGE2_ELO_DIFF})
            </span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#BAE6FD] bg-[#38BDF8]/12 px-2.5 py-1 rounded-full border border-[#38BDF8]/35">
            <Users className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            <span className="font-mono">Any Rival Human · Open ELO</span>
          </div>
        )}

        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D1D5DB] bg-[#191B1F] px-2.5 py-1 rounded-full border border-white/[0.08]">
          <Users className="w-3.5 h-3.5 text-[#22C55E]" />
          <span className="font-mono">{onlineCount}</span> online across 64 Zillas
        </div>

        {humansOnly && (
          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/35 text-[#4ADE80] text-[11px] font-bold">
            No Bots · Humans Only
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onCancel}
        className="mt-3 sm:mt-4 btn-chess-secondary px-4.5 py-1.5 sm:py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" /> Cancel Search
      </button>
    </div>
  );
}
