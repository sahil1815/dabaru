"use client";

import React, { useEffect, useRef } from "react";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";

interface MoveHistoryProps {
  movesSan: string[];
  /** Currently viewed ply (0 = start position, movesSan.length = live position) */
  viewPly: number;
  onSelectPly: (ply: number) => void;
  compact?: boolean;
}

export function MoveHistory({
  movesSan,
  viewPly,
  onSelectPly,
  compact = false,
}: MoveHistoryProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (viewPly === movesSan.length && scrollRef.current) {
      if (compact) {
        scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
      } else {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    } else if (activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [movesSan.length, viewPly, compact]);

  // Pair SAN moves into rows: [{ num, white, black }]
  const rows: Array<{ num: number; wSan: string; wPly: number; bSan?: string; bPly?: number }> = [];
  for (let i = 0; i < movesSan.length; i += 2) {
    rows.push({
      num: i / 2 + 1,
      wSan: movesSan[i],
      wPly: i + 1,
      bSan: movesSan[i + 1],
      bPly: movesSan[i + 1] ? i + 2 : undefined,
    });
  }

  // Ultra-compact single-row strip for mobile play (moves + inline < / > controls)
  if (compact) {
    if (movesSan.length === 0) return null;
    return (
      <div className="flex items-center gap-1 rounded-lg bg-[#262421] border border-[#3B3935] overflow-hidden h-9">
        <div
          ref={scrollRef}
          className="flex-1 flex items-center gap-1 overflow-x-auto dabaru-scroll px-2.5 h-full text-xs font-mono"
        >
          {rows.map((r) => (
            <div key={r.num} className="inline-flex items-center gap-0.5 shrink-0">
              <span className="text-[#787570] mr-0.5">{r.num}.</span>
              <button
                type="button"
                ref={viewPly === r.wPly ? activeRef : null}
                onClick={() => onSelectPly(r.wPly)}
                className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                  viewPly === r.wPly
                    ? "bg-[#81B64C] text-white font-bold"
                    : "text-[#E5E3DE] hover:bg-[#383531]"
                }`}
              >
                {r.wSan}
              </button>
              {r.bSan && r.bPly && (
                <button
                  type="button"
                  ref={viewPly === r.bPly ? activeRef : null}
                  onClick={() => onSelectPly(r.bPly!)}
                  className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
                    viewPly === r.bPly
                      ? "bg-[#81B64C] text-white font-bold"
                      : "text-[#E5E3DE] hover:bg-[#383531]"
                  }`}
                >
                  {r.bSan}
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="shrink-0 flex items-center border-l border-[#3B3935] bg-[#201E1B] h-full">
          <button
            type="button"
            disabled={viewPly <= 0}
            onClick={() => onSelectPly(Math.max(0, viewPly - 1))}
            aria-label="Previous move"
            className="w-8 h-full flex items-center justify-center text-[#BABABA] hover:text-white disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={viewPly >= movesSan.length}
            onClick={() => onSelectPly(Math.min(movesSan.length, viewPly + 1))}
            aria-label="Next move"
            className="w-8 h-full flex items-center justify-center text-[#BABABA] hover:text-white disabled:opacity-30 cursor-pointer border-l border-[#3B3935]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-lg bg-[#201E1B] border border-[#3B3935] overflow-hidden">
      <div
        ref={scrollRef}
        className="h-[270px] overflow-y-auto dabaru-scroll text-xs font-mono"
      >
        {movesSan.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[#8E8B86] font-sans text-xs px-4 text-center">
            Make your first move on the board.
          </div>
        ) : (
          rows.map((r, idx) => (
            <div
              key={r.num}
              className={`grid grid-cols-[36px_1fr_1fr] items-center ${
                idx % 2 === 0 ? "bg-[#201E1B]" : "bg-[#272522]"
              }`}
            >
              <span className="py-1.5 pl-2.5 text-[#787570]">{r.num}.</span>
              <button
                type="button"
                ref={viewPly === r.wPly ? activeRef : null}
                onClick={() => onSelectPly(r.wPly)}
                className={`py-1.5 px-2 text-left rounded-[3px] transition-colors cursor-pointer ${
                  viewPly === r.wPly
                    ? "bg-[#81B64C] text-white font-bold"
                    : "text-[#EAE8E3] hover:bg-[#383531]"
                }`}
              >
                {r.wSan}
              </button>
              {r.bSan && r.bPly ? (
                <button
                  type="button"
                  ref={viewPly === r.bPly ? activeRef : null}
                  onClick={() => onSelectPly(r.bPly!)}
                  className={`py-1.5 px-2 text-left rounded-[3px] transition-colors cursor-pointer ${
                    viewPly === r.bPly
                      ? "bg-[#81B64C] text-white font-bold"
                      : "text-[#EAE8E3] hover:bg-[#383531]"
                  }`}
                >
                  {r.bSan}
                </button>
              ) : (
                <span />
              )}
            </div>
          ))
        )}
      </div>

      {/* Navigation controls */}
      {movesSan.length > 0 && (
        <div className="grid grid-cols-4 border-t border-[#3B3935] bg-[#1B1916]">
          {[
            { icon: ChevronFirst, label: "Start", target: 0, disabled: viewPly <= 0 },
            { icon: ChevronLeft, label: "Previous move", target: Math.max(0, viewPly - 1), disabled: viewPly <= 0 },
            { icon: ChevronRight, label: "Next move", target: Math.min(movesSan.length, viewPly + 1), disabled: viewPly >= movesSan.length },
            { icon: ChevronLast, label: "Latest move", target: movesSan.length, disabled: viewPly >= movesSan.length },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              disabled={btn.disabled}
              onClick={() => onSelectPly(btn.target)}
              aria-label={btn.label}
              className="py-2 flex items-center justify-center text-[#BABABA] hover:text-white hover:bg-[#2C2A27] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <btn.icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
