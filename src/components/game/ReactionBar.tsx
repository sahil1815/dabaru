"use client";

import React, { useEffect, useRef, useState } from "react";
import { Smile } from "lucide-react";
import { REACTION_CHIPS, type ReactionChip } from "@/data/rivals";

interface ReactionBarProps {
  onSend: (chip: ReactionChip) => void;
  disabled?: boolean;
  /** "popover" renders a single sleek button that opens a floating chip tray (used in mobile toolbar). */
  variant?: "popover" | "inline";
}

export function ReactionBar({
  onSend,
  disabled = false,
  variant = "inline",
}: ReactionBarProps) {
  const [cooldown, setCooldown] = useState(false);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const handleClick = (chip: ReactionChip) => {
    if (disabled || cooldown) return;
    onSend(chip);
    setOpen(false);
    setCooldown(true);
    window.setTimeout(() => setCooldown(false), 1400);
  };

  if (variant === "popover") {
    return (
      <div ref={wrapRef} className="relative flex-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          className={`w-full py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors border ${
            open
              ? "bg-[#22C55E]/15 border-[#22C55E] text-white"
              : "bg-[#22252B] hover:bg-[#2A2E36] border-white/[0.08] text-[#F5F6F8]"
          } disabled:opacity-45 disabled:cursor-not-allowed`}
        >
          <Smile className="w-4 h-4 text-[#F5B731]" />
          <span>React</span>
        </button>

        {open && (
          <div
            role="menu"
            className="absolute bottom-full left-0 mb-2 z-40 w-[min(320px,calc(100vw-1.5rem))] rounded-xl bg-[#191B1F] border border-white/[0.12] shadow-[0_14px_40px_rgba(0,0,0,0.68)] p-2 grid grid-cols-2 gap-1.5"
          >
            {REACTION_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                role="menuitem"
                disabled={cooldown}
                onClick={() => handleClick(chip)}
                className="font-bangla px-2.5 py-2 rounded-lg bg-[#22252B] hover:bg-[#22C55E]/18 border border-white/[0.08] hover:border-[#22C55E]/60 text-xs font-semibold text-white disabled:opacity-45 transition-all active:scale-95 cursor-pointer text-left truncate"
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {REACTION_CHIPS.map((chip) => (
        <button
          key={chip.id}
          type="button"
          disabled={disabled || cooldown}
          onClick={() => handleClick(chip)}
          className="font-bangla shrink-0 px-2.5 py-1.5 rounded-lg bg-[#22252B] hover:bg-[#2A2E36] border border-white/[0.08] hover:border-[#22C55E]/60 text-[11px] font-semibold text-[#E5E7EB] disabled:opacity-45 disabled:cursor-not-allowed transition-all active:scale-95 cursor-pointer whitespace-nowrap"
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}
