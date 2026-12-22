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
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    } else if (activeRef.current) {
      activeRef.current.scrollIntoView({ block: "nearest" });
    }
  }, [movesSan.length, viewPly]);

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

  return (
    <div className="flex flex-col rounded-lg bg-[#262421] border border-[#3F3D38] overflow-hidden">
      {/* Compact horizontal ribbon on mobile OR vertical two-column table on desktop */}
      {compact ? (
        <div
          ref={scrollRef}
          className="flex items-center gap-1 overflow-x-auto dabaru-scroll px-2 py-1.5 min-h-[34px] text-xs font-mono"
        >
          {movesSan.length === 0 ? (
            <span className="text-[#8E8B86] text-[11px] font-sans">Moves will appear here...</span>
          ) : (
            rows.map((r) => (
              <div key={r.num} className="inline-flex items-center gap-0.5 shrink-0">
                <span className="text-[#787570] mr-0.5">{r.num}.</span>
                <button
                  type="button"
                  ref={viewPly === r.wPly ? activeRef : null}
                  onClick={() => onSelectPly(r.wPly)}
                  className={`px-1 py-0.5 rounded cursor-pointer ${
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
                    className={`px-1 py-0.5 rounded cursor-pointer ${
                      viewPly === r.bPly
                        ? "bg-[#81B64C] text-white font-bold"
                        : "text-[#E5E3DE] hover:bg-[#383531]"
                    }`}
                  >
                    {r.bSan}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="h-[220px] overflow-y-auto dabaru-scroll text-xs font-mono"
        >
          {movesSan.length === 0 ? (
            <div className="h-full flex items-center justify-center text-[#8E8B86] font-sans text-xs px-4 text-center">
              Make your first move on the board to begin the Zilla battle!
            </div>
          ) : (
            rows.map((r, idx) => (
              <div
                key={r.num}
                className={`grid grid-cols-[36px_1fr_1fr] items-center ${
                  idx % 2 === 0 ? "bg-[#262421]" : "bg-[#2B2926]"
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
                      : "text-[#EAE8E3] hover:bg-[#3C3934]"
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
                        : "text-[#EAE8E3] hover:bg-[#3C3934]"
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
      )}

      {/* Navigation controls */}
      {movesSan.length > 0 && (
        <div className="grid grid-cols-4 border-t border-[#3F3D38] bg-[#201E1B]">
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
              className="py-1.5 flex items-center justify-center text-[#BABABA] hover:text-white hover:bg-[#302E2B] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <btn.icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
