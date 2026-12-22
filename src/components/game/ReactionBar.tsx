"use client";

import React, { useState } from "react";
import { REACTION_CHIPS, type ReactionChip } from "@/data/rivals";

interface ReactionBarProps {
  onSend: (chip: ReactionChip) => void;
  disabled?: boolean;
}

export function ReactionBar({ onSend, disabled = false }: ReactionBarProps) {
  const [cooldown, setCooldown] = useState(false);

  const handleClick = (chip: ReactionChip) => {
    if (disabled || cooldown) return;
    onSend(chip);
    setCooldown(true);
    window.setTimeout(() => setCooldown(false), 1400);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 py-1 px-0.5">
      {REACTION_CHIPS.map((chip) => (
        <button
          key={chip.id}
          type="button"
          disabled={disabled || cooldown}
          onClick={() => handleClick(chip)}
          className="font-bangla shrink-0 px-2.5 py-1 rounded-full bg-[#262421] hover:bg-[#383531] border border-[#3F3D38] hover:border-[#81B64C] text-[11px] font-semibold text-[#E5E3DE] disabled:opacity-45 disabled:cursor-not-allowed transition-all active:scale-95 cursor-pointer whitespace-nowrap"
        >
          <span>{chip.label}</span>
        </button>
      ))}
    </div>
  );
}
