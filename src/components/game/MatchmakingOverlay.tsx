"use client";

import React from "react";
import { Bot, Clock, Radio, ShieldCheck, Shuffle, Timer, Users, X, Zap } from "lucide-react";
import {
  getProgressiveQueueStage,
  getQueueEloRange,
  getQueueFunnelConfig,
} from "@/lib/elo";
import {
  TIME_CONTROLS,
  type QueueTimeControl,
  type TimeControlId,
} from "@/lib/leaderboardStore";

interface MatchmakingOverlayProps {
  zillaName: string;
  zillaBnName: string;
  timeControl: QueueTimeControl;
  playerElo: number;
  onlineCount: number;
  statusMessage: string;
  elapsedSec: number;
  humansOnly?: boolean;
  otherWaitingTc?: { tc: TimeControlId; count: number } | null;
  onSwitchTimeControl?: (tc: TimeControlId) => void;
  onPlayAiNow?: () => void;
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
  otherWaitingTc = null,
  onSwitchTimeControl,
  onPlayAiNow,
  onCancel,
}: MatchmakingOverlayProps) {
  const showPlayAiNow = Boolean(onPlayAiNow) && elapsedSec >= 3;
  const funnel = getQueueFunnelConfig(onlineCount);
  const { min: minStage1, max: maxStage1 } = getQueueEloRange(playerElo, funnel.stage1Diff);
  const { min: minStage2, max: maxStage2 } = getQueueEloRange(playerElo, funnel.stage2Diff);
  const stageInfo = getProgressiveQueueStage(elapsedSec, onlineCount);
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
      label: `±${funnel.stage1Diff}`,
      activeClass: "text-[#4ADE80]",
      barClass: "bg-[#22C55E]",
    },
    {
      key: "expanded",
      label: `±${funnel.stage2Diff}`,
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
    <div className="absolute inset-0 z-30 rounded-none sm:rounded-[6px] bg-[#111215]/92 backdrop-blur-sm flex flex-col items-center justify-center p-4 sm:p-5 text-center overflow-hidden">
      {/* Radar ring */}
      <div className="relative w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center mb-2.5 sm:mb-3 shrink-0">
        <span className="absolute inset-0 rounded-full border-2 border-[#22C55E]/30 animate-ping" />
        <span className="absolute inset-1.5 rounded-full border border-[#F5B731]/35 animate-pulse" />
        <div className="relative w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-[#191B1F] border-2 border-[#22C55E] flex flex-col items-center justify-center shadow-[0_0_24px_rgba(34,197,94,0.28)]">
          <Radio className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-[#22C55E]" />
          <span className="font-mono text-[10px] font-bold text-[#F5B731] mt-0.5 tabular-nums leading-none">
            {elapsedLabel}
          </span>
        </div>
      </div>

      {/* Quiet inline eyebrow (replaces filled queue & Humans Only pills) */}
      <div className="flex items-center justify-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#9096A2] shrink-0">
        {timeControl === "any" ? (
          <>
            <Shuffle className="w-3 h-3 text-[#4ADE80] shrink-0" />
            <span className="text-[#DCFCE7]">Any Format · All Queues</span>
          </>
        ) : (
          <>
            {TIME_CONTROLS[timeControl].category === "bullet" ? (
              <Zap className="w-3 h-3 text-[#F5B731] shrink-0" />
            ) : TIME_CONTROLS[timeControl].category === "rapid" ? (
              <Timer className="w-3 h-3 text-[#4ADE80] shrink-0" />
            ) : (
              <Clock className="w-3 h-3 text-[#22C55E] shrink-0" />
            )}
            <span>
              {timeControl} {TIME_CONTROLS[timeControl].modeName}
            </span>
          </>
        )}
        {humansOnly && (
          <>
            <span className="text-white/25" aria-hidden="true">
              ·
            </span>
            <span className="text-[#4ADE80]">Wait for Human</span>
          </>
        )}
      </div>

      <h2 className="text-base sm:text-lg font-bold text-white leading-snug mt-1">
        Defending <span className="text-[#F5B731]">{zillaName}</span>{" "}
        <span className="font-bangla text-sm sm:text-base font-medium text-[#9096A2]">
          ({zillaBnName})
        </span>
      </h2>
      <p className="text-[11.5px] sm:text-xs text-[#9096A2] mt-0.5 max-w-[300px] truncate leading-snug">
        {statusMessage}
      </p>

      {/* Unified Search Telemetry Card */}
      <div
        className="mt-3 w-full max-w-[300px] rounded-xl bg-[#191B1F]/95 border border-white/[0.08] px-3.5 py-2.5 shrink-0"
        aria-label="ELO search expansion progress"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          {stageInfo.stage === "fair" ? (
            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#E5E7EB] min-w-0 truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
              Fair · {minStage1}–{maxStage1}
            </span>
          ) : stageInfo.stage === "expanded" ? (
            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#FDE68A] min-w-0 truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-[#F5B731] shrink-0" />
              Expanding · {minStage2}–{maxStage2}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#BAE6FD] min-w-0 truncate">
              <Users className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              Open · Any rival
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#9096A2] shrink-0 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
            {onlineCount} online
          </span>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-1.5">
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

      {/* Aligned Action Stack */}
      <div className="mt-2.5 w-full max-w-[300px] flex flex-col items-center gap-2 shrink-0">
        {otherWaitingTc && onSwitchTimeControl && (
          <button
            type="button"
            onClick={() => onSwitchTimeControl(otherWaitingTc.tc)}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#22C55E]/14 hover:bg-[#22C55E]/22 border border-[#22C55E]/40 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0 text-xs font-semibold text-[#DCFCE7]">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-70" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E]" />
              </span>
              <span className="truncate">
                {otherWaitingTc.count} {otherWaitingTc.count === 1 ? "rival" : "rivals"} waiting in{" "}
                {TIME_CONTROLS[otherWaitingTc.tc].shortLabel}
              </span>
            </span>
            <span className="text-xs font-bold text-[#4ADE80] shrink-0 whitespace-nowrap">
              Switch →
            </span>
          </button>
        )}

        {showPlayAiNow ? (
          <div className="w-full flex items-center gap-2">
            <button
              type="button"
              onClick={onPlayAiNow}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-[#FDE68A] bg-[#F5B731]/14 hover:bg-[#F5B731]/24 border border-[#F5B731]/40 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bot className="w-3.5 h-3.5 text-[#F5B731] shrink-0" /> Play vs AI Now
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="shrink-0 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[#9096A2] hover:text-white hover:bg-white/[0.06] border border-white/[0.08] transition-colors cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" /> Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-[#9096A2] hover:text-white hover:bg-white/[0.06] border border-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> Cancel Search
          </button>
        )}
      </div>
    </div>
  );
}
