"use client";

import React, { useEffect, useRef } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  History,
  LogIn,
  Microscope,
  PlaySquare,
  ShieldCheck,
  UserPlus,
  X,
} from "lucide-react";

export const MY_GAMES_ANNOUNCEMENT_KEY = "dabaru_feature_my_games_seen_v1";

export function hasSeenMyGamesAnnouncement(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(MY_GAMES_ANNOUNCEMENT_KEY) === "1";
  } catch {
    return false;
  }
}

export function markMyGamesAnnouncementSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MY_GAMES_ANNOUNCEMENT_KEY, "1");
  } catch {
    // ignore storage errors
  }
}

function HexArchiveBadge({ className = "w-14 h-14" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={`${className} drop-shadow-[0_0_20px_rgba(74,222,128,0.52)]`}
      aria-hidden="true"
    >
      <polygon
        points="24,2.5 43,13.5 43,34.5 24,45.5 5,34.5 5,13.5"
        fill="#10241C"
        stroke="#6EE7A8"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <polygon
        points="24,6.5 39.5,15.5 39.5,32.5 24,41.5 8.5,32.5 8.5,15.5"
        fill="none"
        stroke="#6EE7A8"
        strokeOpacity="0.35"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <g
        fill="none"
        stroke="#7AF0AD"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(13.5,13.5) scale(0.88)"
      >
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
        <path d="M12 7v5l4 2" />
      </g>
    </svg>
  );
}

interface MyGamesAnnouncementModalProps {
  open: boolean;
  isRegistered: boolean;
  playerName?: string;
  onOpenMyGames: () => void;
  onCreateAccount: () => void;
  onSignIn: () => void;
  onClose: () => void;
}

export function MyGamesAnnouncementModal({
  open,
  isRegistered,
  playerName,
  onOpenMyGames,
  onCreateAccount,
  onSignIn,
  onClose,
}: MyGamesAnnouncementModalProps) {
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

  const perks = isRegistered
    ? [
        { icon: PlaySquare, title: "Replay", sub: "Move by move" },
        { icon: Microscope, title: "Stockfish 19", sub: "Full analysis" },
        { icon: History, title: "Archive", sub: "All saved games" },
      ]
    : [
        { icon: ShieldCheck, title: "Save Games", sub: "From now on" },
        { icon: PlaySquare, title: "Replay", sub: "Move by move" },
        { icon: Microscope, title: "Stockfish 19", sub: "Free review" },
      ];

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="my-games-announcement-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(450px,calc(100vw-1.25rem))] rounded-[20px] p-0 overflow-visible bg-transparent"
    >
      <div className="relative rounded-[20px] bg-[#14171D] text-white border border-[#34D399]/35 shadow-[0_28px_80px_rgba(0,0,0,0.88),0_0_52px_rgba(52,211,153,0.14)] overflow-hidden">
        {/* Top ambient emerald glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[340px] h-[180px] rounded-full bg-[#34D399]/18 blur-3xl"
        />

        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close announcement"
          className="absolute top-3.5 right-3.5 z-10 p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Body */}
        <div className="relative px-5 pt-7 pb-5 text-center">
          <div className="flex justify-center mb-3">
            <HexArchiveBadge className="w-14 h-14" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#22C55E]/15 border border-[#22C55E]/35 text-[10px] font-bold uppercase tracking-[0.12em] text-[#4ADE80]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
            <span>
              {isRegistered ? "New Feature · Unlocked For You" : "New Feature · Free Account Perk"}
            </span>
          </div>

          <h2
            id="my-games-announcement-title"
            className="mt-3 font-display text-[22px] sm:text-2xl font-bold tracking-tight text-white leading-tight"
          >
            {isRegistered
              ? "My Games & Analysis Room is Live!"
              : "Save & Analyse Every Game You Play"}
          </h2>

          <p className="mt-2 text-[13px] text-[#B4BAC6] leading-relaxed max-w-[360px] mx-auto">
            {isRegistered ? (
              <>
                {playerName ? (
                  <>
                    Good news, <span className="font-semibold text-white">{playerName}</span>!{" "}
                  </>
                ) : null}
                Watch past matches move-by-move and analyse every game with{" "}
                <span className="font-semibold text-[#7AF0AD]">Stockfish 19</span> — accuracy,
                graph & best moves.
              </>
            ) : (
              <>
                We just launched the{" "}
                <span className="font-semibold text-white">My Games & Analysis Room</span>! Create a
                free account to unlock your private archive and automatically save & review your
                games from now on.
              </>
            )}
          </p>

          {/* 3 compact feature tiles */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {perks.map((perk) => {
              const Icon = perk.icon;
              return (
                <div
                  key={perk.title}
                  className="rounded-xl bg-[#0F1318] border border-white/[0.08] px-2 py-2.5 flex flex-col items-center gap-1"
                >
                  <div className="w-7 h-7 rounded-lg bg-[#22C55E]/12 border border-[#22C55E]/25 flex items-center justify-center text-[#4ADE80]">
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="text-[11px] font-bold text-white leading-tight">
                    {perk.title}
                  </div>
                  <div className="text-[9.5px] font-medium text-[#8B93A3] leading-tight">
                    {perk.sub}
                  </div>
                </div>
              );
            })}
          </div>

          {/* CTAs */}
          <div className="mt-5 flex flex-col gap-2">
            {isRegistered ? (
              <>
                <button
                  type="button"
                  onClick={onOpenMyGames}
                  className="w-full py-3 px-4 rounded-xl font-bold text-sm text-[#041D11] bg-gradient-to-r from-[#4ADE80] via-[#34D399] to-[#22C55E] hover:brightness-110 active:scale-[0.99] transition-all shadow-[0_6px_24px_rgba(34,197,94,0.34)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <History className="w-4 h-4 stroke-[2.5]" />
                  <span>Open My Games</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-[#9CA3AF] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] transition-colors cursor-pointer"
                >
                  Maybe Later
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onCreateAccount}
                  className="w-full py-3 px-4 rounded-xl font-bold text-sm text-[#041D11] bg-gradient-to-r from-[#4ADE80] via-[#34D399] to-[#22C55E] hover:brightness-110 active:scale-[0.99] transition-all shadow-[0_6px_24px_rgba(34,197,94,0.34)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 stroke-[2.5]" />
                  <span>Create Free Account</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="py-2.5 px-3 rounded-xl text-xs font-semibold text-[#D1D5DB] hover:text-white bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5 text-[#4ADE80]" />
                    <span>Sign In</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="py-2.5 px-3 rounded-xl text-xs font-semibold text-[#9CA3AF] hover:text-white bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors cursor-pointer"
                  >
                    Not Now
                  </button>
                </div>
                <p className="text-[10.5px] text-[#949CAE] mt-0.5">
                  Your current Zilla & rating transfer automatically when you sign up.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
