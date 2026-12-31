"use client";

import React, { useEffect, useRef } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import { Users, X } from "lucide-react";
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
      className="w-[min(480px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-4 bg-[#092019] border-b border-white/[0.08] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="tc-picker-title" className="text-2xl font-extrabold text-white leading-tight">
            Choose a time
          </h2>
          <p className="text-sm text-[#A9C2B4] mt-0.5 truncate">
            You are playing for {zillaName}{" "}
            <span className="font-bangla">{zillaBnName}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close time control picker"
          className="p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-[#1B4A3F] transition-colors cursor-pointer shrink-0"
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
                ? "bg-[#35B57C]/[0.08] border-[#35B57C]/35"
                : "bg-[#092019] border-white/[0.06]"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Users
                className={`w-3.5 h-3.5 shrink-0 ${
                  humansOnly ? "text-[#7BE0AE]" : "text-[#A9C2B4]"
                }`}
              />
              <span className="text-xs font-semibold text-[#FBF3DF] whitespace-nowrap">
                Wait for Human
              </span>
              <span
                className={`text-xs truncate ${
                  humansOnly ? "text-[#7BE0AE] font-medium" : "text-[#A9C2B4]"
                }`}
              >
                {humansOnly ? "No bots" : "Bot if nobody joins"}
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
                  ? "bg-[#35B57C] border-[#7BE0AE]/60"
                  : "bg-[#1B4A3F] border-white/[0.14]"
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

        {(() => {
          const totalPlaying = TIME_CONTROL_IDS.reduce(
            (sum, id) => sum + (queueActivity?.[id]?.playing ?? 0),
            0
          );
          const waitingPillClass =
            "inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full border text-[11px] font-bold leading-none tabular-nums whitespace-nowrap bg-[#092019]/80 border-[#F9B233]/60 text-[#FCD34D] group-hover:bg-[#B36A12]/15 group-hover:border-[#B36A12]/40 group-hover:text-[#7A4407] group-active:bg-[#06251C]/12 group-active:border-[#06251C]/25 group-active:text-[#06251C]";
          const livePillClass =
            "inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full border text-[11px] font-semibold leading-none tabular-nums whitespace-nowrap bg-[#092019]/75 border-[#35B57C]/45 text-[#7BE0AE] group-hover:bg-[#1B4A3F]/12 group-hover:border-[#1B4A3F]/30 group-hover:text-[#123A31] group-active:bg-[#06251C]/12 group-active:border-[#06251C]/25 group-active:text-[#06251C]";

          return (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                {TIME_CONTROL_IDS.map((id, idx) => {
                  const cfg = TIME_CONTROLS[id];
                  const waiting = queueActivity?.[id]?.waiting ?? 0;
                  const playing = queueActivity?.[id]?.playing ?? 0;
                  return (
                    <button
                      key={id}
                      type="button"
                      autoFocus={idx === 0}
                      onClick={() => onSelect(id)}
                      className={`group flex flex-col justify-between px-4 py-3.5 rounded-lg border text-left bg-[#1B4A3F] text-white transition-colors cursor-pointer hover:bg-[#FBF3DF] hover:text-[#06251C] active:bg-[#F9B233] active:text-[#06251C] min-w-0 ${
                        waiting > 0
                          ? "border-[#F9B233]/80"
                          : playing > 0
                            ? "border-[#35B57C]/45"
                            : "border-white/[0.06]"
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="flex items-baseline gap-1.5 leading-none tabular-nums">
                          <span className="text-4xl font-extrabold">{cfg.minutes}</span>
                          <span className="text-base font-bold">
                            {cfg.incrementMs > 0 ? `min +${cfg.incrementMs / 1000}s` : "min"}
                          </span>
                        </span>
                        <span className="block mt-1.5 text-sm leading-tight opacity-80 truncate">
                          {cfg.tagline}
                        </span>
                      </div>
                      {(waiting > 0 || playing > 0) && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {waiting > 0 && (
                            <span className={waitingPillClass}>
                              <span className="w-1.5 h-1.5 rounded-full bg-[#F9B233] animate-pulse shrink-0" />
                              {waiting} waiting
                            </span>
                          )}
                          {playing > 0 && (
                            <span className={livePillClass}>
                              <span className="w-1.5 h-1.5 rounded-full bg-[#35B57C] shrink-0" />
                              {playing} live
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onSelect("any")}
                className={`group w-full px-4 py-3.5 rounded-lg border text-left bg-[#1B4A3F] text-white transition-colors cursor-pointer hover:bg-[#FBF3DF] hover:text-[#06251C] flex items-center justify-between gap-3 ${
                  totalWaitingRivals > 0
                    ? "border-[#F9B233]/80"
                    : totalPlaying > 0
                      ? "border-[#35B57C]/45"
                      : "border-white/[0.06]"
                }`}
              >
                <span className="text-base font-bold shrink-0">Any time</span>
                {totalWaitingRivals > 0 || totalPlaying > 0 ? (
                  <span className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                    {totalWaitingRivals > 0 && (
                      <span className={waitingPillClass}>
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F9B233] animate-pulse shrink-0" />
                        {totalWaitingRivals} waiting
                      </span>
                    )}
                    {totalPlaying > 0 && (
                      <span className={livePillClass}>
                        <span className="w-1.5 h-1.5 rounded-full bg-[#35B57C] shrink-0" />
                        {totalPlaying} live
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-sm opacity-80">Fastest way to a real player</span>
                )}
              </button>
            </>
          );
        })()}
      </div>
    </dialog>
  );
}
