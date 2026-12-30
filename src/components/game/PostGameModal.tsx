"use client";

import React, { useEffect, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Crown,
  Eye,
  Flag,
  Flame,
  Link2,
  Loader2,
  Microscope,
  RotateCcw,
  Share2,
  Swords,
  X,
} from "lucide-react";
import { type MatchImpact, type RankedZilla } from "@/lib/leaderboardStore";
import { type RematchState } from "@/lib/matchmaking";

interface PostGameModalProps {
  open: boolean;
  onClose: () => void;
  impact: MatchImpact;
  reasonLabel: string;
  playerName: string;
  playerZilla: RankedZilla;
  opponentName: string;
  opponentZillaName: string;
  opponentZillaCode: string;
  opponentIsAI?: boolean;
  winStreak: number;
  onPlayNext: () => void;
  onOpenShareCard: () => void;
  onCopyChallenge: () => void;
  onReviewBoard: () => void;
  canReviewGame?: boolean;
  playerAccuracy?: number | null;
  onStartGameReview?: () => void;
  showSaveAccountPrompt?: boolean;
  onOpenSignup?: () => void;
  canReportOpponent?: boolean;
  alreadyReported?: boolean;
  onOpenReport?: () => void;
  canRematch?: boolean;
  rematchState?: RematchState;
  rematchCountdownSec?: number | null;
  nextPlayerColor?: "w" | "b";
  onOfferRematch?: () => void;
  onCancelRematch?: () => void;
  onDeclineRematch?: () => void;
}

const CONFETTI_PIECES = [
  { x: "-130px", y: "-115px", r: "-240deg", c: "#22C55E" },
  { x: "-95px", y: "-145px", r: "180deg", c: "#F5B731" },
  { x: "-55px", y: "-125px", r: "-160deg", c: "#FFFFFF" },
  { x: "-20px", y: "-155px", r: "210deg", c: "#4ADE80" },
  { x: "20px", y: "-150px", r: "-190deg", c: "#F5B731" },
  { x: "60px", y: "-130px", r: "240deg", c: "#22C55E" },
  { x: "100px", y: "-145px", r: "-210deg", c: "#FFFFFF" },
  { x: "135px", y: "-110px", r: "170deg", c: "#F5B731" },
  { x: "-115px", y: "-70px", r: "260deg", c: "#F5B731" },
  { x: "115px", y: "-72px", r: "-260deg", c: "#4ADE80" },
  { x: "-72px", y: "-82px", r: "145deg", c: "#22C55E" },
  { x: "74px", y: "-84px", r: "-145deg", c: "#FFFFFF" },
];

function useAnimatedNumber(target: number, delta: number, active: boolean, durationMs = 680): number {
  const start = target - delta;
  const [val, setVal] = useState(start);

  useEffect(() => {
    if (!active) {
      setVal(start);
      return;
    }
    if (delta === 0) {
      setVal(target);
      return;
    }
    let rafId = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(start + (target - start) * eased));
      if (p < 1) {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, delta, start, active, durationMs]);

  return val;
}

function formatReasonSubtitle(reason: string): string {
  const lower = reason.toLowerCase();
  if (lower.includes("checkmate")) return "by Checkmate";
  if (lower.includes("resign")) return "by Resignation";
  if (lower.includes("timeout") || lower.includes("flag")) return "on Time";
  if (lower.includes("stalemate")) return "by Stalemate";
  if (lower.includes("repetition")) return "by Repetition";
  if (lower.includes("insufficient")) return "by Insufficient Material";
  if (lower.includes("50")) return "by 50-Move Rule";
  return reason;
}

export function PostGameModal({
  open,
  onClose,
  impact,
  reasonLabel,
  playerName,
  playerZilla,
  opponentName,
  opponentZillaName,
  opponentZillaCode,
  opponentIsAI = false,
  winStreak,
  onPlayNext,
  onOpenShareCard,
  onCopyChallenge,
  onReviewBoard,
  canReviewGame = false,
  playerAccuracy = null,
  onStartGameReview,
  showSaveAccountPrompt = false,
  onOpenSignup,
  canReportOpponent = false,
  alreadyReported = false,
  onOpenReport,
  canRematch = false,
  rematchState = "idle",
  rematchCountdownSec = null,
  nextPlayerColor,
  onOfferRematch,
  onCancelRematch,
  onDeclineRematch,
}: PostGameModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  const isWin = impact.outcome === "win";
  const isDraw = impact.outcome === "draw";
  const isLoss = impact.outcome === "loss";

  const animPersonalElo = useAnimatedNumber(impact.newPersonalElo, impact.personalDelta, open);
  const animZillaElo = useAnimatedNumber(impact.newZillaElo, impact.zillaDelta, open);

  const handleCopy = () => {
    onCopyChallenge();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="postgame-title"
      onCancel={onClose}
      className="w-[min(430px,calc(100vw-1.25rem))] rounded-2xl bg-[#191B1F] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-visible"
    >
      <div className="relative rounded-2xl overflow-hidden">
        {/* Celebratory confetti burst on Victory */}
        {open && isWin && (
          <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-20" aria-hidden="true">
            {CONFETTI_PIECES.map((p, i) => (
              <span
                key={i}
                className="confetti-piece absolute w-2 h-3 rounded-[2px]"
                style={
                  {
                    backgroundColor: p.c,
                    "--cx": p.x,
                    "--cy": p.y,
                    "--cr": p.r,
                    animationDelay: `${i * 22}ms`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        )}

        {/* Verdict Header */}
        <div
          className={`relative px-5 pt-6 pb-5 text-center border-b border-white/[0.08] ${
            isWin
              ? "bg-gradient-to-b from-[#22C55E]/22 via-[#191B1F] to-[#191B1F]"
              : isDraw
                ? "bg-gradient-to-b from-[#F5B731]/18 via-[#191B1F] to-[#191B1F]"
                : "bg-gradient-to-b from-[#EF4444]/20 via-[#191B1F] to-[#191B1F]"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close match summary"
            className="absolute top-3 right-3 p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          {/* Main verdict headline */}
          <h2
            id="postgame-title"
            className={`text-3xl font-black tracking-tight ${
              isWin ? "text-[#4ADE80]" : isDraw ? "text-[#F5B731]" : "text-white"
            }`}
          >
            {isWin ? "You Won!" : isDraw ? "Draw" : "You Lost"}
          </h2>
          <p className="text-xs font-semibold text-[#D1D5DB] mt-0.5">
            {formatReasonSubtitle(reasonLabel)}
          </p>

          {/* Head-to-Head Avatar Row */}
          <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            {/* Player side */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div className="relative">
                {isWin && (
                  <Crown className="king-badge-anim absolute -top-4 left-1/2 -translate-x-1/2 w-6 h-6 text-[#F5B731] fill-[#F5B731] drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]" />
                )}
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center font-black text-sm tracking-tight border-2 transition-all ${
                    isWin
                      ? "bg-[#22C55E]/20 border-[#22C55E] text-white winner-avatar-pulse"
                      : isDraw
                        ? "bg-[#22252B] border-white/[0.2] text-[#F5B731]"
                        : "bg-[#22252B] border-white/[0.1] text-[#D1D5DB]"
                  }`}
                >
                  {playerZilla.code}
                </div>
              </div>
              <span className="text-xs font-bold text-white truncate max-w-[112px]">
                {playerName}
              </span>
            </div>

            {/* Score */}
            <div className="flex flex-col items-center">
              <span className="font-mono text-2xl font-black tracking-tight text-white">
                {isWin ? "1 - 0" : isDraw ? "½ - ½" : "0 - 1"}
              </span>
              {isWin && winStreak >= 2 && (
                <span className="mt-1 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#F5B731]/16 border border-[#F5B731]/40 text-[#F5B731] text-[10px] font-bold">
                  <Flame className="w-3 h-3 fill-[#F5B731]" />
                  {winStreak} Streak
                </span>
              )}
            </div>

            {/* Opponent side */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div className="relative">
                {isLoss && (
                  <Crown className="king-badge-anim absolute -top-4 left-1/2 -translate-x-1/2 w-6 h-6 text-[#F5B731] fill-[#F5B731] drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]" />
                )}
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center font-black text-sm tracking-tight border-2 transition-all ${
                    isLoss
                      ? "bg-[#22C55E]/20 border-[#22C55E] text-white winner-avatar-pulse"
                      : isDraw
                        ? "bg-[#22252B] border-white/[0.2] text-[#E5E7EB]"
                        : "bg-[#22252B] border-white/[0.1] text-[#9096A2]"
                  }`}
                >
                  {opponentIsAI ? (
                    <Bot className="w-6 h-6 text-[#22C55E]" />
                  ) : (
                    opponentZillaCode
                  )}
                </div>
              </div>
              <span className="text-xs font-bold text-[#D1D5DB] truncate max-w-[112px]">
                {opponentName}
              </span>
              <span className="text-[10px] text-[#9096A2] -mt-1 truncate max-w-[112px]">
                {opponentZillaName}
              </span>
            </div>
          </div>
        </div>

        {/* Animated Rating Counters & District Impact */}
        <div className="p-5 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[#131518] border border-white/[0.08] p-3 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
                {playerZilla.name} ELO
              </div>
              <div className="flex items-baseline justify-center gap-1.5 mt-1">
                <span className="font-mono text-2xl font-black text-white tabular-nums">
                  {animZillaElo}
                </span>
                <span
                  className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                    impact.zillaDelta > 0
                      ? "bg-[#22C55E]/15 text-[#4ADE80]"
                      : impact.zillaDelta < 0
                        ? "bg-[#EF4444]/16 text-[#FCA5A5]"
                        : "bg-[#22252B] text-[#9096A2]"
                  }`}
                >
                  {impact.zillaDelta >= 0 ? "+" : ""}
                  {impact.zillaDelta}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-[#131518] border border-white/[0.08] p-3 text-center">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
                Your Rating
              </div>
              <div className="flex items-baseline justify-center gap-1.5 mt-1">
                <span className="font-mono text-2xl font-black text-white tabular-nums">
                  {animPersonalElo}
                </span>
                <span
                  className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                    impact.personalDelta > 0
                      ? "bg-[#22C55E]/15 text-[#4ADE80]"
                      : impact.personalDelta < 0
                        ? "bg-[#EF4444]/16 text-[#FCA5A5]"
                        : "bg-[#22252B] text-[#9096A2]"
                  }`}
                >
                  {impact.personalDelta >= 0 ? "+" : ""}
                  {impact.personalDelta}
                </span>
              </div>
            </div>
          </div>

          {/* District Rank Change Pill */}
          <div className="rounded-xl bg-[#131518] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#D1D5DB]">
              <span className="text-[#F5B731] font-bold">{playerZilla.name}</span>{" "}
              <span className="font-bangla text-[#9096A2]">({playerZilla.bnName})</span> Rank
            </span>
            <div className="flex items-center gap-1.5 font-mono font-bold">
              <span className="text-[#9096A2]">#{impact.oldRank}</span>
              <span className="text-[#6B7280]">→</span>
              <span className="text-white text-sm">#{impact.newRank}</span>
              {impact.rankDelta > 0 && (
                <span className="inline-flex items-center text-[#4ADE80] text-[11px]">
                  <ArrowUp className="w-3 h-3" />
                  {impact.rankDelta}
                </span>
              )}
              {impact.rankDelta < 0 && (
                <span className="inline-flex items-center text-[#F87171] text-[11px]">
                  <ArrowDown className="w-3 h-3" />
                  {Math.abs(impact.rankDelta)}
                </span>
              )}
            </div>
          </div>

          {impact.overtakenName && (
            <div className="rounded-lg bg-[#F5B731]/12 border border-[#F5B731]/30 px-3 py-2 text-center text-xs font-semibold text-[#F5B731]">
              {playerZilla.name} just passed {impact.overtakenName} for #{impact.newRank}!
            </div>
          )}

          {/* Primary CTA: 1-Click Rematch (for human 1v1) + Play Next Rival */}
          {canRematch && rematchState === "offered_by_opponent" ? (
            <div className="mt-1 space-y-2">
              <div className="rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-[#DCFCE7] min-w-0">
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E]" />
                    </span>
                    <span className="truncate">{opponentName} wants a Rematch!</span>
                  </span>
                  {nextPlayerColor && (
                    <span className="shrink-0 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/30 text-[#86EFAC] border border-[#22C55E]/30">
                      You: {nextPlayerColor === "w" ? "White" : "Black"}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    autoFocus
                    onClick={onOfferRematch}
                    className="btn-chess-primary flex-1 py-2.5 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Accept Rematch
                  </button>
                  <button
                    type="button"
                    onClick={onDeclineRematch}
                    className="btn-chess-secondary shrink-0 px-3.5 py-2.5 rounded-lg font-semibold text-xs text-[#9096A2] hover:text-white cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={onPlayNext}
                className="btn-chess-secondary w-full py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Swords className="w-3.5 h-3.5 text-[#4ADE80]" />
                Play Next Rival
              </button>
            </div>
          ) : canRematch && (rematchState === "offering" || rematchState === "offered_by_me") ? (
            <div className="mt-1 space-y-2">
              <div className="rounded-xl bg-[#F5B731]/10 border border-[#F5B731]/35 px-3 py-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#FDE68A] min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-[#F5B731] animate-spin shrink-0" />
                  <span className="truncate">
                    Waiting for {opponentName}...
                  </span>
                  {typeof rematchCountdownSec === "number" && (
                    <span className="font-mono text-[11px] font-bold text-[#F5B731] tabular-nums shrink-0">
                      {rematchCountdownSec}s
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={onCancelRematch}
                  className="shrink-0 px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-[#E5E7EB] cursor-pointer transition-colors"
                >
                  Cancel
                </button>
              </div>
              <button
                type="button"
                onClick={onPlayNext}
                className="btn-chess-secondary w-full py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Swords className="w-3.5 h-3.5 text-[#4ADE80]" />
                Play Next Rival
              </button>
            </div>
          ) : canRematch && rematchState === "idle" ? (
            <div className="grid grid-cols-2 gap-2 mt-1">
              <button
                type="button"
                autoFocus
                onClick={onOfferRematch}
                className="btn-chess-primary py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Rematch
              </button>
              <button
                type="button"
                onClick={onPlayNext}
                className="btn-chess-secondary py-3 rounded-xl font-bold text-sm text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Swords className="w-4 h-4 text-[#4ADE80]" />
                Next Rival
              </button>
            </div>
          ) : (
            <div className="mt-1 space-y-2">
              {canRematch && (rematchState === "declined" || rematchState === "expired") && (
                <div className="rounded-lg bg-[#131518] border border-white/[0.08] px-3 py-1.5 text-center text-[11px] font-medium text-[#9096A2]">
                  {rematchState === "declined"
                    ? `${opponentName} declined the rematch`
                    : "Rematch request expired"}
                </div>
              )}
              <button
                type="button"
                autoFocus
                onClick={onPlayNext}
                className="btn-chess-primary w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Swords className="w-4 h-4" />
                Play Next Rival
              </button>
            </div>
          )}

          {/* Game Review CTA */}
          {canReviewGame && onStartGameReview && (
            <button
              type="button"
              onClick={onStartGameReview}
              className="w-full py-2.5 px-3.5 rounded-xl bg-[#131518] hover:bg-[#1E2522] border border-[#22C55E]/40 text-[#4ADE80] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Microscope className="w-4 h-4 shrink-0" />
                <span>Game Review</span>
              </span>
              <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/30 text-[#86EFAC]">
                {playerAccuracy !== null ? `${playerAccuracy.toFixed(1)}% Accuracy` : "Accuracy & Blunders"}
              </span>
            </button>
          )}

          {/* Secondary actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenShareCard}
              className="btn-chess-secondary py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-[#F5B731]" />
              Share Card
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="btn-chess-secondary py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-[#9096A2]" /> Challenge Friend
            </button>
          </div>

          <button
            type="button"
            onClick={onReviewBoard}
            className="py-1 text-xs font-medium text-[#9096A2] hover:text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Eye className="w-3.5 h-3.5" /> Review Final Board &amp; Moves
          </button>

          {showSaveAccountPrompt && onOpenSignup && (
            <button
              type="button"
              onClick={onOpenSignup}
              className="py-1 text-[11px] font-semibold text-[#4ADE80] hover:underline cursor-pointer"
            >
              Save your rating forever → Create free account
            </button>
          )}

          {canReportOpponent && !opponentIsAI && onOpenReport && (
            <button
              type="button"
              onClick={onOpenReport}
              disabled={alreadyReported}
              className={`py-0.5 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                alreadyReported
                  ? "text-[#4ADE80] cursor-default"
                  : "text-[#6B7280] hover:text-[#FCA5A5] cursor-pointer"
              }`}
            >
              {alreadyReported ? (
                <>
                  <Check className="w-3 h-3" /> Reported for fair-play review
                </>
              ) : (
                <>
                  <Flag className="w-3 h-3" /> Report opponent
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
