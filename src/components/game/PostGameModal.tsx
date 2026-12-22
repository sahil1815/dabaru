"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Flame, Share2, Swords, Trophy, Link2, Eye, X } from "lucide-react";
import { type MatchImpact, type RankedZilla } from "@/lib/leaderboardStore";

interface PostGameModalProps {
  open: boolean;
  onClose: () => void;
  impact: MatchImpact;
  reasonLabel: string;
  playerZilla: RankedZilla;
  opponentName: string;
  opponentZillaName: string;
  winStreak: number;
  onPlayNext: () => void;
  onOpenShareCard: () => void;
  onCopyChallenge: () => void;
  onReviewBoard: () => void;
}

export function PostGameModal({
  open,
  onClose,
  impact,
  reasonLabel,
  playerZilla,
  opponentName,
  opponentZillaName,
  winStreak,
  onPlayNext,
  onOpenShareCard,
  onCopyChallenge,
  onReviewBoard,
}: PostGameModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const isWin = impact.outcome === "win";
  const isDraw = impact.outcome === "draw";

  const handleCopy = () => {
    onCopyChallenge();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="postgame-title"
      onCancel={onClose}
      className="w-[min(430px,calc(100vw-1.25rem))] rounded-xl bg-[#262421] text-white border border-[#3F3D38] shadow-[0_24px_64px_rgba(0,0,0,0.78)] overflow-hidden"
    >
      {/* Top verdict banner */}
      <div
        className={`relative px-5 pt-6 pb-5 text-center border-b border-[#3F3D38] ${
          isWin
            ? "bg-gradient-to-b from-[#45753C]/55 to-[#262421]"
            : isDraw
              ? "bg-gradient-to-b from-[#7B6523]/45 to-[#262421]"
              : "bg-gradient-to-b from-[#7A2020]/50 to-[#262421]"
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close match summary"
          className="absolute top-3 right-3 p-1.5 rounded-md text-[#BABABA] hover:text-white hover:bg-black/25 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div
          className={`w-12 h-12 mx-auto rounded-full flex items-center justify-center mb-2.5 shadow-lg ${
            isWin ? "bg-[#81B64C]" : isDraw ? "bg-[#F5B731]" : "bg-[#C73838]"
          }`}
        >
          <Trophy className={`w-6 h-6 ${isDraw ? "text-[#1A1815]" : "text-white"}`} />
        </div>

        <h1 id="postgame-title" className="text-2xl font-black tracking-tight text-white">
          {isWin ? "Victory!" : isDraw ? "Draw!" : "Defeat!"}
        </h1>
        <p className="text-xs font-semibold text-[#D4D2CC] mt-0.5">
          {reasonLabel} · vs {opponentName} ({opponentZillaName})
        </p>

        {isWin && winStreak >= 2 && (
          <div className="mt-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5B731]/20 border border-[#F5B731]/50 text-[#F5B731] text-xs font-extrabold">
            <Flame className="w-3.5 h-3.5 fill-[#F5B731]" />
            {winStreak} Win Streak!
          </div>
        )}
      </div>

      {/* Stats Grid */}
      <div className="p-5 flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg bg-[#201E1B] border border-[#3F3D38] p-3 text-center">
            <div className="text-[10px] uppercase tracking-wider text-[#BABABA]">
              {playerZilla.name} Impact
            </div>
            <div
              className={`font-mono text-2xl font-black mt-0.5 ${
                impact.zillaDelta > 0
                  ? "text-[#81B64C]"
                  : impact.zillaDelta < 0
                    ? "text-[#E05A5A]"
                    : "text-[#F5B731]"
              }`}
            >
              {impact.zillaDelta >= 0 ? "+" : ""}
              {impact.zillaDelta}
            </div>
            <div className="text-[10px] text-[#9B9892] font-mono">
              {impact.newZillaElo} Zilla ELO
            </div>
          </div>

          <div className="rounded-lg bg-[#201E1B] border border-[#3F3D38] p-3 text-center">
            <div className="text-[10px] uppercase tracking-wider text-[#BABABA]">
              Your Rating
            </div>
            <div
              className={`font-mono text-2xl font-black mt-0.5 ${
                impact.personalDelta > 0
                  ? "text-[#81B64C]"
                  : impact.personalDelta < 0
                    ? "text-[#E05A5A]"
                    : "text-[#F5B731]"
              }`}
            >
              {impact.personalDelta >= 0 ? "+" : ""}
              {impact.personalDelta}
            </div>
            <div className="text-[10px] text-[#9B9892] font-mono">
              {impact.newPersonalElo} Personal ELO
            </div>
          </div>
        </div>

        {/* District Rank Change Pill */}
        <div className="rounded-lg bg-[#201E1B] border border-[#3F3D38] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#D4D2CC]">
            <span className="text-[#F5B731] font-bold">{playerZilla.name}</span>{" "}
            <span className="font-bangla text-[#BABABA]">({playerZilla.bnName})</span> Rank
          </span>
          <div className="flex items-center gap-1.5 font-mono font-bold">
            <span className="text-[#9B9892]">#{impact.oldRank}</span>
            <span className="text-[#66635E]">→</span>
            <span className="text-white text-sm">#{impact.newRank}</span>
            {impact.rankDelta > 0 && (
              <span className="inline-flex items-center text-[#81B64C] text-[11px]">
                <ArrowUp className="w-3 h-3" />
                {impact.rankDelta}
              </span>
            )}
            {impact.rankDelta < 0 && (
              <span className="inline-flex items-center text-[#E05A5A] text-[11px]">
                <ArrowDown className="w-3 h-3" />
                {Math.abs(impact.rankDelta)}
              </span>
            )}
          </div>
        </div>

        {impact.overtakenName && (
          <div className="rounded-lg bg-[#F5B731]/15 border border-[#F5B731]/40 px-3 py-2 text-center text-xs font-bold text-[#F5B731]">
            🚨 {playerZilla.name} just passed {impact.overtakenName} for #{impact.newRank}!
          </div>
        )}

        {/* Primary CTA: 1-Click Play Next Rival */}
        <button
          type="button"
          autoFocus
          onClick={onPlayNext}
          className="btn-chess-primary w-full py-3 rounded-lg font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer mt-1"
        >
          <Swords className="w-5 h-5" />
          Play Next Rival
        </button>

        {/* Secondary actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenShareCard}
            className="btn-chess-secondary py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-[#F5B731]" />
            Share Card
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="btn-chess-secondary py-2.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#81B64C]" /> Link Copied!
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-[#81B64C]" /> Challenge Friend
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onReviewBoard}
          className="py-1.5 text-xs font-semibold text-[#BABABA] hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" /> Review Final Board &amp; Moves
        </button>
      </div>
    </dialog>
  );
}
