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
  UserPlus,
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
  canAddFriend?: boolean;
  onSendFriendRequest?: () => Promise<{ ok: boolean; status?: string; error?: string }>;
  canRematch?: boolean;
  rematchState?: RematchState;
  rematchCountdownSec?: number | null;
  nextPlayerColor?: "w" | "b";
  onOfferRematch?: () => void;
  onCancelRematch?: () => void;
  onDeclineRematch?: () => void;
}

const CONFETTI_PIECES = [
  { x: "-130px", y: "-115px", r: "-240deg", c: "#35B57C" },
  { x: "-95px", y: "-145px", r: "180deg", c: "#F9B233" },
  { x: "-55px", y: "-125px", r: "-160deg", c: "#FFFFFF" },
  { x: "-20px", y: "-155px", r: "210deg", c: "#7BE0AE" },
  { x: "20px", y: "-150px", r: "-190deg", c: "#F9B233" },
  { x: "60px", y: "-130px", r: "240deg", c: "#35B57C" },
  { x: "100px", y: "-145px", r: "-210deg", c: "#FFFFFF" },
  { x: "135px", y: "-110px", r: "170deg", c: "#F9B233" },
  { x: "-115px", y: "-70px", r: "260deg", c: "#F9B233" },
  { x: "115px", y: "-72px", r: "-260deg", c: "#7BE0AE" },
  { x: "-72px", y: "-82px", r: "145deg", c: "#35B57C" },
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
  canAddFriend = false,
  onSendFriendRequest,
  canRematch = false,
  rematchState = "idle",
  rematchCountdownSec = null,
  nextPlayerColor,
  onOfferRematch,
  onCancelRematch,
  onDeclineRematch,
}: PostGameModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [friendReqState, setFriendReqState] = useState<"idle" | "sending" | "pending" | "accepted" | "error">("idle");
  const [friendReqError, setFriendReqError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setFriendReqState("idle");
      setFriendReqError(null);
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  const handleAddFriendClick = async () => {
    if (!onSendFriendRequest || friendReqState === "sending" || friendReqState === "pending" || friendReqState === "accepted") {
      return;
    }
    setFriendReqState("sending");
    setFriendReqError(null);
    try {
      const res = await onSendFriendRequest();
      if (!res.ok) {
        setFriendReqState("error");
        setFriendReqError(res.error || "Could not send request.");
        return;
      }
      setFriendReqState(res.status === "accepted" ? "accepted" : "pending");
    } catch {
      setFriendReqState("error");
      setFriendReqError("Network error.");
    }
  };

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
      className="w-[min(430px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-visible"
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
              ? "bg-gradient-to-b from-[#35B57C]/22 via-[#123A31] to-[#123A31]"
              : isDraw
                ? "bg-gradient-to-b from-[#F9B233]/18 via-[#123A31] to-[#123A31]"
                : "bg-gradient-to-b from-[#E8503A]/20 via-[#123A31] to-[#123A31]"
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close match summary"
            className="absolute top-3 right-3 p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          {/* Main verdict headline */}
          <h2
            id="postgame-title"
            className={`text-3xl font-black tracking-tight ${
              isWin ? "text-[#7BE0AE]" : isDraw ? "text-[#F9B233]" : "text-white"
            }`}
          >
            {isWin ? "You Won!" : isDraw ? "Draw" : "You Lost"}
          </h2>
          <p className="text-xs font-semibold text-[#E3E9D8] mt-0.5">
            {formatReasonSubtitle(reasonLabel)}
          </p>

          {/* Head-to-Head Avatar Row */}
          <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            {/* Player side */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div className="relative">
                {isWin && (
                  <Crown className="king-badge-anim absolute -top-4 left-1/2 -translate-x-1/2 w-6 h-6 text-[#F9B233] fill-[#F9B233] drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]" />
                )}
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center font-black text-sm tracking-tight border-2 transition-all ${
                    isWin
                      ? "bg-[#35B57C]/20 border-[#35B57C] text-white winner-avatar-pulse"
                      : isDraw
                        ? "bg-[#1B4A3F] border-white/[0.2] text-[#F9B233]"
                        : "bg-[#1B4A3F] border-white/[0.1] text-[#E3E9D8]"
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
                <span className="mt-1 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#F9B233]/16 border border-[#F9B233]/40 text-[#F9B233] text-[11px] font-bold">
                  <Flame className="w-3 h-3 fill-[#F9B233]" />
                  {winStreak} Streak
                </span>
              )}
            </div>

            {/* Opponent side */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div className="relative">
                {isLoss && (
                  <Crown className="king-badge-anim absolute -top-4 left-1/2 -translate-x-1/2 w-6 h-6 text-[#F9B233] fill-[#F9B233] drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]" />
                )}
                <div
                  className={`w-14 h-14 rounded-xl flex items-center justify-center font-black text-sm tracking-tight border-2 transition-all ${
                    isLoss
                      ? "bg-[#35B57C]/20 border-[#35B57C] text-white winner-avatar-pulse"
                      : isDraw
                        ? "bg-[#1B4A3F] border-white/[0.2] text-[#E3E9D8]"
                        : "bg-[#1B4A3F] border-white/[0.1] text-[#A9C2B4]"
                  }`}
                >
                  {opponentIsAI ? (
                    <Bot className="w-6 h-6 text-[#35B57C]" />
                  ) : (
                    opponentZillaCode
                  )}
                </div>
              </div>
              <span className="text-xs font-bold text-[#E3E9D8] truncate max-w-[112px]">
                {opponentName}
              </span>
              <span className="text-[11px] text-[#A9C2B4] -mt-1 truncate max-w-[112px]">
                {opponentZillaName}
              </span>
              {canAddFriend && !opponentIsAI && onSendFriendRequest && (
                <div className="flex flex-col items-center gap-0.5 mt-0.5">
                  <button
                    type="button"
                    disabled={friendReqState === "sending" || friendReqState === "pending" || friendReqState === "accepted"}
                    onClick={() => void handleAddFriendClick()}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold transition-colors whitespace-nowrap ${
                      friendReqState === "pending" || friendReqState === "accepted"
                        ? "bg-[#35B57C]/18 border-[#35B57C]/50 text-[#7BE0AE] cursor-default"
                        : "bg-[#F9B233]/16 hover:bg-[#F9B233]/26 border-[#F9B233]/50 text-[#FCD34D] cursor-pointer"
                    } disabled:opacity-80`}
                  >
                    {friendReqState === "sending" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : friendReqState === "pending" || friendReqState === "accepted" ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <UserPlus className="w-3 h-3" />
                    )}
                    <span>
                      {friendReqState === "accepted"
                        ? "Friends"
                        : friendReqState === "pending"
                          ? "Requested"
                          : "Add Friend"}
                    </span>
                  </button>
                  {friendReqError && (
                    <span className="text-[10.5px] text-[#FCA5A5] text-center max-w-[120px] leading-tight">
                      {friendReqError}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Animated Rating Counters & District Impact */}
        <div className="p-5 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[#092019] border border-white/[0.08] p-3 text-center">
              <div className="text-[11px] font-bold text-[#A9C2B4]">
                {playerZilla.name} ELO
              </div>
              <div className="flex items-baseline justify-center gap-1.5 mt-1">
                <span className="font-mono text-2xl font-black text-white tabular-nums">
                  {animZillaElo}
                </span>
                <span
                  className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                    impact.zillaDelta > 0
                      ? "bg-[#35B57C]/15 text-[#7BE0AE]"
                      : impact.zillaDelta < 0
                        ? "bg-[#E8503A]/16 text-[#FCA5A5]"
                        : "bg-[#1B4A3F] text-[#A9C2B4]"
                  }`}
                >
                  {impact.zillaDelta >= 0 ? "+" : ""}
                  {impact.zillaDelta}
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-[#092019] border border-white/[0.08] p-3 text-center">
              <div className="text-[11px] font-bold text-[#A9C2B4]">
                Your Rating
              </div>
              <div className="flex items-baseline justify-center gap-1.5 mt-1">
                <span className="font-mono text-2xl font-black text-white tabular-nums">
                  {animPersonalElo}
                </span>
                <span
                  className={`font-mono text-xs font-bold px-1.5 py-0.5 rounded ${
                    impact.personalDelta > 0
                      ? "bg-[#35B57C]/15 text-[#7BE0AE]"
                      : impact.personalDelta < 0
                        ? "bg-[#E8503A]/16 text-[#FCA5A5]"
                        : "bg-[#1B4A3F] text-[#A9C2B4]"
                  }`}
                >
                  {impact.personalDelta >= 0 ? "+" : ""}
                  {impact.personalDelta}
                </span>
              </div>
            </div>
          </div>

          {/* District Rank Change Pill */}
          <div className="rounded-xl bg-[#092019] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#E3E9D8]">
              <span className="text-[#F9B233] font-bold">{playerZilla.name}</span>{" "}
              <span className="font-bangla text-[#A9C2B4]">({playerZilla.bnName})</span> Rank
            </span>
            <div className="flex items-center gap-1.5 font-mono font-bold">
              <span className="text-[#A9C2B4]">#{impact.oldRank}</span>
              <span className="text-[#8DAA9B]">→</span>
              <span className="text-white text-sm">#{impact.newRank}</span>
              {impact.rankDelta > 0 && (
                <span className="inline-flex items-center text-[#7BE0AE] text-xs">
                  <ArrowUp className="w-3 h-3" />
                  {impact.rankDelta}
                </span>
              )}
              {impact.rankDelta < 0 && (
                <span className="inline-flex items-center text-[#F87171] text-xs">
                  <ArrowDown className="w-3 h-3" />
                  {Math.abs(impact.rankDelta)}
                </span>
              )}
            </div>
          </div>

          {impact.overtakenName && (
            <div className="rounded-lg bg-[#F9B233]/12 border border-[#F9B233]/30 px-3 py-2 text-center text-xs font-semibold text-[#F9B233]">
              {playerZilla.name} just passed {impact.overtakenName} for #{impact.newRank}!
            </div>
          )}

          {/* Primary CTA: 1-Click Rematch (for human 1v1) + Play Next Rival */}
          {canRematch && rematchState === "offered_by_opponent" ? (
            <div className="mt-1 space-y-2">
              <div className="rounded-xl bg-[#35B57C]/12 border border-[#35B57C]/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold text-[#DCFCE7] min-w-0">
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#35B57C] opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-[#35B57C]" />
                    </span>
                    <span className="truncate">{opponentName} wants a Rematch!</span>
                  </span>
                  {nextPlayerColor && (
                    <span className="shrink-0 text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/30 text-[#86EFAC] border border-[#35B57C]/30">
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
                    className="btn-chess-secondary shrink-0 px-3.5 py-2.5 rounded-lg font-semibold text-xs text-[#A9C2B4] hover:text-white cursor-pointer"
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
                <Swords className="w-3.5 h-3.5 text-[#7BE0AE]" />
                Play Next Rival
              </button>
            </div>
          ) : canRematch && (rematchState === "offering" || rematchState === "offered_by_me") ? (
            <div className="mt-1 space-y-2">
              <div className="rounded-xl bg-[#F9B233]/10 border border-[#F9B233]/35 px-3 py-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#FDE68A] min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-[#F9B233] animate-spin shrink-0" />
                  <span className="truncate">
                    Waiting for {opponentName}...
                  </span>
                  {typeof rematchCountdownSec === "number" && (
                    <span className="font-mono text-xs font-bold text-[#F9B233] tabular-nums shrink-0">
                      {rematchCountdownSec}s
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={onCancelRematch}
                  className="shrink-0 px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-[#E3E9D8] cursor-pointer transition-colors"
                >
                  Cancel
                </button>
              </div>
              <button
                type="button"
                onClick={onPlayNext}
                className="btn-chess-secondary w-full py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Swords className="w-3.5 h-3.5 text-[#7BE0AE]" />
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
                <Swords className="w-4 h-4 text-[#7BE0AE]" />
                Next Rival
              </button>
            </div>
          ) : (
            <div className="mt-1 space-y-2">
              {canRematch && (rematchState === "declined" || rematchState === "expired") && (
                <div className="rounded-lg bg-[#092019] border border-white/[0.08] px-3 py-1.5 text-center text-xs font-medium text-[#A9C2B4]">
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
              className="w-full py-2.5 px-3.5 rounded-xl bg-[#092019] hover:bg-[#1E2522] border border-[#35B57C]/40 text-[#7BE0AE] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Microscope className="w-4 h-4 shrink-0" />
                <span>Game Review</span>
              </span>
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#35B57C]/15 border border-[#35B57C]/30 text-[#86EFAC]">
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
              <Share2 className="w-3.5 h-3.5 text-[#F9B233]" />
              Share Card
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="btn-chess-secondary py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-[#A9C2B4]" /> Challenge Friend
            </button>
          </div>

          <button
            type="button"
            onClick={onReviewBoard}
            className="py-1 text-xs font-medium text-[#A9C2B4] hover:text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Eye className="w-3.5 h-3.5" /> Review Final Board &amp; Moves
          </button>

          {showSaveAccountPrompt && onOpenSignup && (
            <button
              type="button"
              onClick={onOpenSignup}
              className="py-1 text-xs font-semibold text-[#7BE0AE] hover:underline cursor-pointer"
            >
              Save your rating forever → Create free account
            </button>
          )}

          {canReportOpponent && !opponentIsAI && onOpenReport && (
            <button
              type="button"
              onClick={onOpenReport}
              disabled={alreadyReported}
              className={`py-0.5 text-xs font-medium flex items-center justify-center gap-1 transition-colors ${
                alreadyReported
                  ? "text-[#7BE0AE] cursor-default"
                  : "text-[#8DAA9B] hover:text-[#FCA5A5] cursor-pointer"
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
