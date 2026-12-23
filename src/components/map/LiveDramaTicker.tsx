"use client";

import React from "react";
import { Radio } from "lucide-react";
import { useDabaru } from "@/lib/leaderboardStore";

export function LiveDramaTicker() {
  const { ticker, totalMatches } = useDabaru();
  const items =
    ticker.length > 0
      ? ticker.slice(0, 12)
      : [
          {
            id: "empty-1",
            text:
              totalMatches === 0
                ? "⚔️ Live 64-Zilla Arena is open — play the first match to put your district on top!"
                : "🏆 Every real match updates Bangladesh's 64-Zilla live ELO standings!",
            type: "milestone" as const,
            timestamp: 0,
          },
          {
            id: "empty-2",
            text: "৬৪ ঘর, ৬৪ জেলা — তোমার জেলার মান বাঁচাও!",
            type: "milestone" as const,
            timestamp: 0,
          },
        ];

  return (
    <div className="w-full bg-[#201E1B] border-b border-[#3F3D38] h-8 flex items-center overflow-hidden">
      <div className="shrink-0 h-full px-2.5 sm:px-3 bg-[#E02828]/18 border-r border-[#3F3D38] flex items-center gap-1.5 z-10">
        <span className="relative flex h-2 w-2">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#E02828] opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-[#E02828]" />
        </span>
        <Radio className="w-3 h-3 text-[#FF6B6B] hidden sm:block" />
        <span className="text-[10px] sm:text-[11px] font-extrabold tracking-wider uppercase text-[#FF7D7D]">
          Live War
        </span>
      </div>

      <div className="flex-1 overflow-hidden">
        <div className="ticker-track items-center gap-8 text-[11px] sm:text-xs font-medium text-[#E5E3DE]">
          {[0, 1].map((dup) => (
            <div key={dup} className="flex items-center gap-8 pr-8" aria-hidden={dup === 1}>
              {items.map((item) => (
                <span key={`${dup}-${item.id}`} className="inline-flex items-center gap-2 whitespace-nowrap font-bangla">
                  <span>{item.text}</span>
                  <span className="text-[#56534D]">•</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
