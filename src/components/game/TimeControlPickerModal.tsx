"use client";

import React, { useEffect, useRef } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import { Clock, Flame, Shuffle, Timer, Users, X, Zap } from "lucide-react";
import {
  TIME_CONTROLS,
  TIME_CONTROL_IDS,
  type QueueActivityMap,
  type QueueTimeControl,
  type TimeControlId,
} from "@/lib/leaderboardStore";

interface TimeControlPickerModalProps {
  open: boolean;
  zillaName: string;
  zillaBnName: string;
  queueActivity?: QueueActivityMap;
  totalWaitingRivals?: number;
  humansOnly?: boolean;
  onToggleHumansOnly?: (enabled: boolean) => void;
  onSelect: (tc: QueueTimeControl) => void;
  onClose: () => void;
}

const MODE_STYLE: Record<
  TimeControlId,
  {
    iconBg: string;
    iconColor: string;
    badgeBg: string;
    badgeText: string;
    hoverBorder: string;
    hoverBg: string;
    notationText: string;
  }
> = {
  "1+0": {
    iconBg: "bg-[#F5B731]/14 border-[#F5B731]/30",
    iconColor: "text-[#F5B731]",
    badgeBg: "bg-[#F5B731]/12 border-[#F5B731]/25",
    badgeText: "text-[#F5D07A]",
    hoverBorder: "hover:border-[#F5B731]/70",
    hoverBg: "hover:bg-[#F5B731]/[0.08]",
    notationText: "text-[#F5B731]",
  },
  "2+1": {
    iconBg: "bg-[#FB923C]/14 border-[#FB923C]/30",
    iconColor: "text-[#FB923C]",
    badgeBg: "bg-[#FB923C]/12 border-[#FB923C]/25",
    badgeText: "text-[#FDBA74]",
    hoverBorder: "hover:border-[#FB923C]/70",
    hoverBg: "hover:bg-[#FB923C]/[0.08]",
    notationText: "text-[#FB923C]",
  },
  "3+0": {
    iconBg: "bg-[#22C55E]/14 border-[#22C55E]/30",
    iconColor: "text-[#22C55E]",
    badgeBg: "bg-[#22C55E]/12 border-[#22C55E]/25",
    badgeText: "text-[#4ADE80]",
    hoverBorder: "hover:border-[#22C55E]/70",
    hoverBg: "hover:bg-[#22C55E]/[0.08]",
    notationText: "text-[#4ADE80]",
  },
  "3+2": {
    iconBg: "bg-[#A3E635]/14 border-[#A3E635]/30",
    iconColor: "text-[#A3E635]",
    badgeBg: "bg-[#A3E635]/12 border-[#A3E635]/25",
    badgeText: "text-[#BEF264]",
    hoverBorder: "hover:border-[#A3E635]/70",
    hoverBg: "hover:bg-[#A3E635]/[0.08]",
    notationText: "text-[#A3E635]",
  },
  "5+0": {
    iconBg: "bg-[#2DD4BF]/14 border-[#2DD4BF]/30",
    iconColor: "text-[#2DD4BF]",
    badgeBg: "bg-[#2DD4BF]/12 border-[#2DD4BF]/25",
    badgeText: "text-[#5EEAD4]",
    hoverBorder: "hover:border-[#2DD4BF]/70",
    hoverBg: "hover:bg-[#2DD4BF]/[0.08]",
    notationText: "text-[#5EEAD4]",
  },
  "10+0": {
    iconBg: "bg-[#38BDF8]/14 border-[#38BDF8]/30",
    iconColor: "text-[#38BDF8]",
    badgeBg: "bg-[#38BDF8]/12 border-[#38BDF8]/25",
    badgeText: "text-[#7DD3FC]",
    hoverBorder: "hover:border-[#38BDF8]/70",
    hoverBg: "hover:bg-[#38BDF8]/[0.08]",
    notationText: "text-[#7DD3FC]",
  },
};

function renderModeIcon(id: TimeControlId, className: string) {
  switch (id) {
    case "1+0":
    case "2+1":
      return <Zap className={className} />;
    case "3+0":
    case "3+2":
      return <Flame className={className} />;
    case "5+0":
      return <Clock className={className} />;
    case "10+0":
      return <Timer className={className} />;
  }
}

export function TimeControlPickerModal({
  open,
  zillaName,
  zillaBnName,
  queueActivity,
  totalWaitingRivals = 0,
  humansOnly,
  onToggleHumansOnly,
  onSelect,
  onClose,
}: TimeControlPickerModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  // Sync native modal open/close state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  // Safari fallback for <dialog closedby="any"> light-dismiss
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement === "undefined" || "closedBy" in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        onClose();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="tc-picker-title"
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(480px,calc(100vw-1.25rem))] rounded-2xl bg-[#191B1F] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-4 bg-[#131518] border-b border-white/[0.08] flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/35 flex items-center justify-center shrink-0 mt-0.5">
            <Timer className="w-4.5 h-4.5 text-[#4ADE80]" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#4ADE80]">
              Choose Your Pace
            </div>
            <h2 id="tc-picker-title" className="text-xl font-bold text-white leading-tight mt-0.5">
              Pick Game Time
            </h2>
            <p className="text-xs text-[#9096A2] mt-0.5 truncate">
              Playing for <span className="text-[#E5E7EB] font-semibold">{zillaName}</span>{" "}
              <span className="font-bangla text-[#9096A2]">({zillaBnName})</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close time control picker"
          className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-[#22252B] transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4.5 h-4.5" />
        </button>
      </div>

      {/* Humans Only + 2x3 Time Control Cards + Any Format */}
      <div className="p-4 sm:p-5 space-y-3">
        {typeof humansOnly === "boolean" && onToggleHumansOnly && (
          <div
            className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors ${
              humansOnly
                ? "bg-[#22C55E]/[0.08] border-[#22C55E]/35"
                : "bg-[#131518] border-white/[0.06]"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Users
                className={`w-3.5 h-3.5 shrink-0 ${
                  humansOnly ? "text-[#4ADE80]" : "text-[#9096A2]"
                }`}
              />
              <span className="text-xs font-semibold text-[#F5F6F8] whitespace-nowrap">
                Wait for Human
              </span>
              <span
                className={`text-[11px] truncate ${
                  humansOnly ? "text-[#4ADE80] font-medium" : "text-[#9096A2]"
                }`}
              >
                {humansOnly ? "· No auto-AI" : "· Auto-AI if empty"}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={humansOnly}
              aria-label="Toggle wait for human matchmaking"
              onClick={() => onToggleHumansOnly(!humansOnly)}
              className={`relative w-10 h-5.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
                humansOnly
                  ? "bg-[#22C55E] border-[#4ADE80]/60"
                  : "bg-[#22252B] border-white/[0.14]"
              }`}
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-150 ${
                  humansOnly ? "left-[20px]" : "left-0.5"
                }`}
              />
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          {TIME_CONTROL_IDS.map((id, idx) => {
            const cfg = TIME_CONTROLS[id];
            const style = MODE_STYLE[id];
            const tcAct = queueActivity?.[id];
            const hasWaiting = Boolean(tcAct && tcAct.waiting > 0);
            const hasPlaying = Boolean(tcAct && tcAct.playing > 0);
            return (
              <button
                key={id}
                type="button"
                autoFocus={idx === 0}
                onClick={() => onSelect(id)}
                className={`group p-3.5 sm:p-4 rounded-xl bg-[#22252B]/90 border text-left transition-all duration-150 cursor-pointer hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22C55E] ${
                  hasWaiting ? "border-[#22C55E]/45" : "border-white/[0.08]"
                } ${style.hoverBorder} ${style.hoverBg}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${style.iconBg}`}
                  >
                    {renderModeIcon(id, `w-4.5 h-4.5 ${style.iconColor}`)}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${style.badgeBg} ${style.badgeText}`}
                  >
                    {cfg.modeName}
                  </span>
                </div>

                <div className="mt-3.5">
                  <div className="font-display text-lg sm:text-xl font-bold text-white leading-tight tracking-tight whitespace-nowrap">
                    {cfg.fullLabel}
                  </div>
                  <div className="mt-1.5 min-h-[18px] flex items-center flex-wrap gap-1.5">
                    {hasWaiting && tcAct && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full bg-[#22C55E]/16 border border-[#22C55E]/35 text-[#4ADE80] text-[9.5px] font-bold leading-none shrink-0 tabular-nums whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                        {tcAct.waiting} waiting
                      </span>
                    )}
                    {hasPlaying && tcAct && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full bg-white/[0.06] border border-white/[0.1] text-[#D1D5DB] text-[9.5px] font-semibold leading-none shrink-0 tabular-nums whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#9096A2] shrink-0" />
                        {tcAct.playing} live
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#9096A2] group-hover:text-[#D1D5DB] transition-colors truncate">
                    {cfg.tagline}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#131518] border border-white/[0.06] shrink-0 ${style.notationText}`}
                  >
                    {cfg.label}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onSelect("any")}
          className={`w-full px-3.5 py-3 rounded-xl border text-left transition-all duration-150 cursor-pointer flex items-center justify-between gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22C55E] ${
            totalWaitingRivals > 0
              ? "bg-[#22C55E]/[0.11] border-[#22C55E]/50 hover:bg-[#22C55E]/[0.17] hover:border-[#4ADE80]"
              : "bg-[#22252B]/90 border-white/[0.1] hover:border-[#22C55E]/55 hover:bg-[#22C55E]/[0.08]"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8.5 h-8.5 rounded-lg bg-[#22C55E]/16 border border-[#22C55E]/35 flex items-center justify-center shrink-0">
              <Shuffle className="w-4 h-4 text-[#4ADE80]" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-[15px] font-bold text-white leading-tight">
                Any Format
              </div>
              <div className="text-[11px] text-[#9096A2] truncate mt-0.5">
                Fastest human match · joins any open queue
              </div>
            </div>
          </div>
          {totalWaitingRivals > 0 ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#13291E] border border-[#22C55E]/50 text-[#4ADE80] text-[10px] font-bold leading-none shrink-0 tabular-nums whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
              {totalWaitingRivals} waiting
            </span>
          ) : (
            <span className="text-xs font-bold text-[#4ADE80] shrink-0 whitespace-nowrap">
              Any →
            </span>
          )}
        </button>
      </div>

      {/* Footer note */}
      <div className="px-5 pb-4 pt-0 text-center">
        <p className="text-[11px] text-[#9096A2]">
          Tap any mode to start matchmaking immediately
        </p>
      </div>
    </dialog>
  );
}
