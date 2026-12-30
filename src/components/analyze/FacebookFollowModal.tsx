"use client";

import React, { useEffect, useRef } from "react";
import { ExternalLink, X } from "lucide-react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";

export const DABARU_FACEBOOK_PAGE_URL = "https://www.facebook.com/dabaru.xyz";
export const FB_FOLLOW_PROMPT_KEY = "dabaru_analyze_fb_follow_v1";
export const FB_FOLLOW_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface StoredPromptState {
  status: "followed" | "dismissed";
  at: number;
}

export function shouldShowFacebookFollowPrompt(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(FB_FOLLOW_PROMPT_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as Partial<StoredPromptState>;
    if (parsed.status === "followed") return false;
    if (parsed.status === "dismissed" && typeof parsed.at === "number") {
      return Date.now() - parsed.at >= FB_FOLLOW_DISMISS_COOLDOWN_MS;
    }
    return true;
  } catch {
    return true;
  }
}

export function markFacebookFollowPrompt(status: "followed" | "dismissed"): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredPromptState = { status, at: Date.now() };
    window.localStorage.setItem(FB_FOLLOW_PROMPT_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function DabaruKnightMark({ className = "w-full h-full" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#45753C" />
      <rect x="2" y="2" width="60" height="54" rx="14" fill="#81B64C" />
      <g
        transform="translate(9.5,7.5) scale(1.0)"
        stroke="#233C1E"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M9.5 39.5 L35.5 39.5 L35.5 36.2 C35.5 34.4 33.8 33.4 31.8 33 L13.2 33 C11.2 33.4 9.5 34.4 9.5 36.2 Z"
          fill="#FFFFFF"
        />
        <path
          d="M12.8 33 C13.2 28.5 14.5 24 19.2 20.8 C16.2 21.8 14.2 22.8 12.3 24.4 C10.6 25.8 8.7 25.3 8 23.6 C7.4 22.1 8 20.3 9.4 18.8 L13.8 14.4 C14.6 12.8 15 10.6 15.2 9.4 C16.6 8.8 18.2 9.2 19.2 10.4 C20 7.8 21.6 6.2 23.2 5.4 C23.6 7.1 23.4 8.6 22.9 9.7 C29.5 10.5 34.4 15.5 34.7 23.8 C34.8 27.2 33.8 30.3 32.2 33 Z"
          fill="#FFFFFF"
        />
        <ellipse
          cx="16.8"
          cy="14.9"
          rx="1.2"
          ry="1.7"
          transform="rotate(24 16.8 14.9)"
          fill="#233C1E"
          stroke="none"
        />
      </g>
    </svg>
  );
}

function FacebookIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M13.5 21v-7.5h2.52l.38-2.92H13.5V8.72c0-.85.24-1.42 1.45-1.42h1.55V4.68c-.27-.04-1.19-.11-2.26-.11-2.24 0-3.77 1.37-3.77 3.88v2.13H7.94v2.92h2.53V21h3.03Z" />
    </svg>
  );
}

interface FacebookFollowModalProps {
  open: boolean;
  onFollow: () => void;
  onDismiss: () => void;
}

export function FacebookFollowModal({
  open,
  onFollow,
  onDismiss,
}: FacebookFollowModalProps) {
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
    if (
      typeof HTMLDialogElement === "undefined" ||
      "closedBy" in HTMLDialogElement.prototype
    ) {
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
        onDismiss();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onDismiss]);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="fb-follow-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onDismiss();
      }}
      onClose={() => {
        if (open) onDismiss();
      }}
      className="w-[min(430px,calc(100vw-1.25rem))] rounded-[20px] p-0 overflow-visible bg-transparent"
    >
      <div className="relative rounded-[20px] bg-[#14171D] text-white border border-white/[0.11] shadow-[0_28px_80px_rgba(0,0,0,0.88),0_0_52px_rgba(24,119,242,0.14),0_0_36px_rgba(34,197,94,0.10)] overflow-hidden">
        {/* Top subtle gradient hairline */}
        <div
          aria-hidden="true"
          className="h-[2.5px] w-full bg-gradient-to-r from-[#22C55E]/70 via-[#1877F2]/80 to-[#F5B73B]/60"
        />

        {/* Ambient radial glows */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[300px] h-[160px] rounded-full bg-[#1877F2]/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-14 right-6 w-[180px] h-[130px] rounded-full bg-[#22C55E]/12 blur-3xl"
        />

        {/* Close button */}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close"
          className="absolute top-3.5 right-3.5 z-10 p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="relative px-5 pt-7 pb-5 text-center">
          {/* Composite Dabaru Knight + Facebook badge emblem */}
          <div className="flex justify-center mb-3.5">
            <div className="relative w-14 h-14">
              <div className="w-14 h-14 rounded-2xl overflow-hidden shadow-[0_10px_28px_rgba(129,182,76,0.28)]">
                <DabaruKnightMark className="w-full h-full" />
              </div>
              <span
                aria-hidden="true"
                className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#1877F2] ring-[2.5px] ring-[#14171D] flex items-center justify-center text-white shadow-[0_4px_12px_rgba(24,119,242,0.5)]"
              >
                <FacebookIcon className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>

          {/* Status pill */}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#22C55E]/12 border border-[#22C55E]/30 text-[10px] font-bold uppercase tracking-[0.11em] text-[#4ADE80]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
            <span>Official Page · Support Dabaru</span>
          </div>

          <h2
            id="fb-follow-modal-title"
            className="mt-3 font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white leading-tight"
          >
            Enjoying Free Stockfish 19 Review?
          </h2>

          <p className="mt-2 text-[13px] text-[#B4BAC6] leading-relaxed max-w-[355px] mx-auto">
            Love analyzing your games here? Follow{" "}
            <span className="font-semibold text-white font-bangla">Dabaru - দাবারু</span> on
            Facebook for daily puzzles, 64-Zilla battles &amp; upcoming updates!
          </p>

          {/* Mini Facebook page preview card */}
          <div className="mt-4 rounded-xl bg-[#0E1116] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-[38px] h-[38px] rounded-full overflow-hidden shrink-0 ring-1 ring-white/[0.12]">
                <DabaruKnightMark className="w-full h-full" />
              </div>
              <div className="min-w-0">
                <div className="font-bold text-[13.5px] text-white leading-tight truncate font-bangla">
                  Dabaru - দাবারু
                </div>
                <div className="font-mono text-[10.5px] text-[#8B93A3] truncate mt-0.5">
                  @dabaru.xyz · 64-Zilla Chess
                </div>
              </div>
            </div>
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#1877F2]/15 border border-[#1877F2]/35 text-[10.5px] font-semibold text-[#60A5FA]">
              <FacebookIcon className="w-3 h-3" />
              <span>Page</span>
            </span>
          </div>

          {/* CTAs */}
          <div className="mt-5 flex flex-col gap-2">
            <a
              href={DABARU_FACEBOOK_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onFollow}
              className="w-full py-3 px-4 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-[#1877F2] to-[#2563EB] hover:brightness-110 active:scale-[0.99] transition-all shadow-[0_6px_24px_rgba(24,119,242,0.36)] flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#60A5FA]"
            >
              <FacebookIcon className="w-4 h-4 shrink-0" />
              <span>Follow Dabaru on Facebook</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-85 shrink-0" />
            </a>

            <button
              type="button"
              onClick={onDismiss}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-[#B4BAC6] hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] transition-colors cursor-pointer"
            >
              Continue to Analyzer
            </button>

            <p className="text-[11px] text-[#8B93A3] mt-0.5">
              No pressure — close anytime and keep analyzing your games.
            </p>
          </div>
        </div>
      </div>
    </dialog>
  );
}
