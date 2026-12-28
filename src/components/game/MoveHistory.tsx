"use client";

import React, { useEffect, useRef } from "react";
import { type Color, type PieceSymbol } from "chess.js";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, BookOpen } from "lucide-react";
import { StauntonPiece } from "@/components/board/StauntonPieces";
import { CLASSIFICATION_META, type MoveClassification } from "@/engine/gameReviewer";

interface MoveHistoryProps {
  movesSan: string[];
  /** Currently viewed ply (0 = start position, movesSan.length = live position) */
  viewPly: number;
  onSelectPly: (ply: number) => void;
  compact?: boolean;
  classifications?: Record<number, MoveClassification>;
}

function MoveClassBadge({ classification }: { classification?: MoveClassification }) {
  if (!classification) return null;
  const meta = CLASSIFICATION_META[classification];
  if (classification === "good" || classification === "excellent") {
    return (
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: meta.color }}
        title={meta.label}
      />
    );
  }
  return (
    <span
      className="inline-flex items-center justify-center min-w-[15px] h-[15px] px-[3px] rounded-full text-[8.5px] font-black leading-none shrink-0"
      style={{ backgroundColor: meta.color, color: meta.badgeTextColor }}
      title={meta.label}
    >
      {classification === "book" ? (
        <BookOpen className="w-[9px] h-[9px]" />
      ) : (
        meta.shortSymbol
      )}
    </span>
  );
}

const PIECE_MAP: Record<string, PieceSymbol> = {
  K: "k",
  Q: "q",
  R: "r",
  B: "b",
  N: "n",
};

/**
 * Renders SAN moves in Chess.com's clean Figurine Notation:
 * replaces raw K/Q/R/B/N letters with crisp miniature Staunton SVGs,
 * swaps "x" for "×", and accents checks (+) / checkmate (#).
 */
function FigurineSan({
  san,
  color,
  isActive,
}: {
  san: string;
  color: Color;
  isActive: boolean;
}) {
  const isMate = san.endsWith("#");
  const isCheck = san.endsWith("+");
  const lead = san[0];
  const pieceType = PIECE_MAP[lead];
  const restRaw = pieceType ? san.slice(1) : san;
  const formattedRest = restRaw.replace("x", "×");

  return (
    <span
      className={`inline-flex items-center gap-[2px] font-sans font-semibold tracking-[-0.01em] leading-none ${
        isActive
          ? "text-white"
          : isMate
            ? "text-[#FF8C8C] font-bold"
            : isCheck
              ? "text-[#F7CE68]"
              : "text-[#EAE8E3]"
      }`}
    >
      {pieceType && (
        <span
          className={`w-[15px] h-[15px] inline-flex items-center justify-center shrink-0 rounded-full ${
            isActive ? "bg-black/20" : color === "w" ? "opacity-95" : "opacity-95"
          }`}
        >
          <StauntonPiece color={color} type={pieceType} className="w-[14px] h-[14px]" />
        </span>
      )}
      <span>{formattedRest}</span>
    </span>
  );
}

export const MoveHistory = React.memo(function MoveHistory({
  movesSan,
  viewPly,
  onSelectPly,
  compact = false,
  classifications,
}: MoveHistoryProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const latestPly = movesSan.length;

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const container = scrollRef.current;
      if (!container) return;

      if (viewPly === movesSan.length) {
        if (compact) {
          container.scrollLeft = container.scrollWidth;
        } else {
          container.scrollTop = container.scrollHeight;
        }
        return;
      }

      const active = activeRef.current;
      if (!active) return;

      // Scroll ONLY inside `container` — never call scrollIntoView(),
      // which scrolls ancestor viewports (window) and pushes the chess board off-screen.
      const cRect = container.getBoundingClientRect();
      if (cRect.width === 0 || cRect.height === 0) return;
      const aRect = active.getBoundingClientRect();

      if (compact) {
        const pad = 12;
        if (aRect.left < cRect.left + pad) {
          container.scrollLeft -= cRect.left + pad - aRect.left;
        } else if (aRect.right > cRect.right - pad) {
          container.scrollLeft += aRect.right - (cRect.right - pad);
        }
      } else {
        const pad = 8;
        if (aRect.top < cRect.top + pad) {
          container.scrollTop -= cRect.top + pad - aRect.top;
        } else if (aRect.bottom > cRect.bottom - pad) {
          container.scrollTop += aRect.bottom - (cRect.bottom - pad);
        }
      }
    });
    return () => window.cancelAnimationFrame(rafId);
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

  // Ultra-compact single-row figurine strip for mobile play
  if (compact) {
    if (movesSan.length === 0) return null;
    return (
      <div className="flex items-center gap-1 rounded-lg bg-[#131518] border border-white/[0.08] overflow-hidden h-10">
        <div
          ref={scrollRef}
          className="flex-1 flex items-center gap-1.5 overflow-x-auto dabaru-scroll px-2.5 h-full text-xs"
        >
          {rows.map((r) => (
            <div key={r.num} className="inline-flex items-center gap-1 shrink-0">
              <span className="font-mono text-[11px] text-[#6B7280] font-semibold">{r.num}.</span>
              <button
                key={`m-${r.wPly}`}
                type="button"
                ref={viewPly === r.wPly ? activeRef : null}
                onClick={() => onSelectPly(r.wPly)}
                className={`px-1.5 py-1 rounded-md cursor-pointer transition-colors inline-flex items-center gap-1 ${
                  r.wPly === latestPly ? "move-chip-enter" : ""
                } ${
                  viewPly === r.wPly
                    ? "bg-[#22C55E]/22 ring-1 ring-[#22C55E]/50"
                    : "hover:bg-[#22252B]"
                }`}
              >
                <FigurineSan san={r.wSan} color="w" isActive={viewPly === r.wPly} />
                <MoveClassBadge classification={classifications?.[r.wPly]} />
              </button>
              {r.bSan && r.bPly && (
                <button
                  key={`m-${r.bPly}`}
                  type="button"
                  ref={viewPly === r.bPly ? activeRef : null}
                  onClick={() => onSelectPly(r.bPly!)}
                  className={`px-1.5 py-1 rounded-md cursor-pointer transition-colors inline-flex items-center gap-1 ${
                    r.bPly === latestPly ? "move-chip-enter" : ""
                  } ${
                    viewPly === r.bPly
                      ? "bg-[#22C55E]/22 ring-1 ring-[#22C55E]/50"
                      : "hover:bg-[#22252B]"
                  }`}
                >
                  <FigurineSan san={r.bSan} color="b" isActive={viewPly === r.bPly} />
                  <MoveClassBadge classification={classifications?.[r.bPly]} />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="shrink-0 flex items-center border-l border-white/[0.08] bg-[#111215] h-full">
          <button
            type="button"
            disabled={viewPly <= 0}
            onClick={() => onSelectPly(Math.max(0, viewPly - 1))}
            aria-label="Previous move"
            className="w-8 h-full flex items-center justify-center text-[#9096A2] hover:text-white disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={viewPly >= movesSan.length}
            onClick={() => onSelectPly(Math.min(movesSan.length, viewPly + 1))}
            aria-label="Next move"
            className="w-8 h-full flex items-center justify-center text-[#9096A2] hover:text-white disabled:opacity-30 cursor-pointer border-l border-white/[0.08]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-xl bg-[#131518] border border-white/[0.08] overflow-hidden">
      <div
        ref={scrollRef}
        className="h-[250px] overflow-y-auto dabaru-scroll text-[13px]"
      >
        {movesSan.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[#9096A2] font-sans text-xs px-4 text-center">
            Make your first move on the board.
          </div>
        ) : (
          rows.map((r, idx) => (
            <div
              key={r.num}
              className={`grid grid-cols-[38px_1fr_1fr] items-center px-1 py-[2px] ${
                idx % 2 === 0 ? "bg-[#131518]" : "bg-[#191B1F]"
              }`}
            >
              <span className="py-1.5 pl-2 font-mono text-[11px] font-semibold text-[#6B7280]">
                {r.num}.
              </span>
              <button
                key={`d-${r.wPly}`}
                type="button"
                ref={viewPly === r.wPly ? activeRef : null}
                onClick={() => onSelectPly(r.wPly)}
                className={`py-1.5 px-2 text-left rounded-md transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                  r.wPly === latestPly ? "move-chip-enter" : ""
                } ${
                  viewPly === r.wPly
                    ? "bg-[#22C55E]/22 ring-1 ring-[#22C55E]/50"
                    : "hover:bg-[#22252B]"
                }`}
              >
                <FigurineSan san={r.wSan} color="w" isActive={viewPly === r.wPly} />
                <MoveClassBadge classification={classifications?.[r.wPly]} />
              </button>
              {r.bSan && r.bPly ? (
                <button
                  key={`d-${r.bPly}`}
                  type="button"
                  ref={viewPly === r.bPly ? activeRef : null}
                  onClick={() => onSelectPly(r.bPly!)}
                  className={`py-1.5 px-2 text-left rounded-md transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                    r.bPly === latestPly ? "move-chip-enter" : ""
                  } ${
                    viewPly === r.bPly
                      ? "bg-[#22C55E]/22 ring-1 ring-[#22C55E]/50"
                      : "hover:bg-[#22252B]"
                  }`}
                >
                  <FigurineSan san={r.bSan} color="b" isActive={viewPly === r.bPly} />
                  <MoveClassBadge classification={classifications?.[r.bPly]} />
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
        <div className="grid grid-cols-4 border-t border-white/[0.08] bg-[#111215]">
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
              className="py-2 flex items-center justify-center text-[#9096A2] hover:text-white hover:bg-[#22252B] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <btn.icon className="w-4 h-4" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
