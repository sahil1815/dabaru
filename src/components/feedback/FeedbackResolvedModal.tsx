"use client";

import React, { useEffect, useRef } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  Bug,
  Check,
  Heart,
  Lightbulb,
  MessageCircle,
  MessageSquareHeart,
  Sparkles,
  Swords,
  X,
} from "lucide-react";

export type ResolvedFeedbackCategory = "suggestion" | "bug" | "praise" | "other";

export interface ResolvedFeedbackItem {
  id: number;
  category: ResolvedFeedbackCategory;
  message: string;
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string;
}

interface FeedbackResolvedModalProps {
  open: boolean;
  items: ResolvedFeedbackItem[];
  onAcknowledge: () => void;
  onSendMore: () => void;
}

const CONFETTI_PIECES = [
  { x: "-135px", y: "-95px", r: "-220deg", c: "#5EE89A" },
  { x: "-95px", y: "-125px", r: "160deg", c: "#F5B731" },
  { x: "-52px", y: "-110px", r: "-180deg", c: "#FFFFFF" },
  { x: "-15px", y: "-130px", r: "200deg", c: "#7AF0AD" },
  { x: "22px", y: "-126px", r: "-170deg", c: "#F5B731" },
  { x: "64px", y: "-108px", r: "230deg", c: "#5EE89A" },
  { x: "102px", y: "-120px", r: "-190deg", c: "#FFFFFF" },
  { x: "138px", y: "-92px", r: "150deg", c: "#F5B731" },
];

const CATEGORY_META: Record<
  ResolvedFeedbackCategory,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  suggestion: { label: "Idea / Advice", icon: Lightbulb },
  bug: { label: "Bug Report", icon: Bug },
  praise: { label: "Love it", icon: Heart },
  other: { label: "General", icon: MessageCircle },
};

function getHeading(items: ResolvedFeedbackItem[]): string {
  if (items.length > 1) return `${items.length} of your updates are live!`;
  const cat = items[0]?.category;
  if (cat === "bug") return "Your reported bug is fixed!";
  if (cat === "suggestion") return "We acted on your idea!";
  if (cat === "praise") return "Thank you from the Dabaru team!";
  return "Your feedback has been resolved!";
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function HexCheckBadge({ className = "w-14 h-14" }: { className?: string }) {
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
      <path
        d="M16 24.5l5.2 5.2L32.5 18.4"
        fill="none"
        stroke="#7AF0AD"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FeedbackResolvedModal({
  open,
  items,
  onAcknowledge,
  onSendMore,
}: FeedbackResolvedModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && items.length > 0) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open, items.length]);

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
        onAcknowledge();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [onAcknowledge]);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="resolved-feedback-title"
      onCancel={(e) => {
        e.preventDefault();
        onAcknowledge();
      }}
      onClose={() => {
        if (open) onAcknowledge();
      }}
      className="w-[min(480px,calc(100vw-1.25rem))] rounded-2xl text-white overflow-visible"
    >
      <div className="relative rounded-2xl bg-gradient-to-b from-[#1B2127] via-[#151A1F] to-[#12161B] border border-[#5EE89A]/35 shadow-[0_32px_84px_rgba(0,0,0,0.92),0_0_40px_rgba(74,222,128,0.14)] overflow-hidden">
        {/* Top emerald accent line & glow */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#5EE89A] to-transparent opacity-90"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[radial-gradient(ellipse_75%_80%_at_50%_0%,rgba(74,222,128,0.18),transparent_75%)]"
        />

        {/* Subtle celebration confetti burst */}
        {open && items.length > 0 && (
          <div
            className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-20"
            aria-hidden="true"
          >
            {CONFETTI_PIECES.map((p, i) => (
              <span
                key={i}
                className="confetti-piece absolute w-1.5 h-2.5 rounded-[2px]"
                style={
                  {
                    backgroundColor: p.c,
                    "--cx": p.x,
                    "--cy": p.y,
                    "--cr": p.r,
                    animationDelay: `${i * 30}ms`,
                  } as React.CSSProperties
                }
              />
            ))}
          </div>
        )}

        {/* Close Button */}
        <button
          type="button"
          onClick={onAcknowledge}
          aria-label="Close update notification"
          className="absolute top-3.5 right-3.5 z-10 p-1.5 rounded-lg text-[#94A0AD] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <X className="w-4.5 h-4.5" />
        </button>

        {/* Celebratory Header */}
        <div className="relative px-5 pt-6 pb-4 text-center space-y-2.5">
          <div className="mx-auto w-14 h-14 flex items-center justify-center king-badge-anim">
            <HexCheckBadge className="w-14 h-14" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#163226] border border-[#5EE89A]/40 text-[#7AF0AD] text-[10px] font-bold uppercase tracking-[0.12em]">
            <Sparkles className="w-3 h-3" />
            <span>Update from Dabaru Team</span>
          </div>

          <h2
            id="resolved-feedback-title"
            className="font-display text-xl sm:text-[22px] font-bold text-white tracking-tight leading-tight px-4"
          >
            {getHeading(items)}
          </h2>

          <p className="text-xs text-[#94A0AD] leading-relaxed max-w-[340px] mx-auto">
            Thank you for helping sharpen Dabaru for all 64 Zillas —{" "}
            <span className="font-bangla text-[#6EE7A8] font-semibold">ধন্যবাদ!</span>
          </p>
        </div>

        {/* Resolved Feedback Cards */}
        <div className="relative px-4 sm:px-5 pb-4 max-h-[44dvh] overflow-y-auto dabaru-scroll space-y-3">
          {items.map((item) => {
            const meta = CATEGORY_META[item.category] ?? CATEGORY_META.other;
            const Icon = meta.icon;
            return (
              <div
                key={item.id}
                className="rounded-xl bg-[#11161C] border border-white/[0.09] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#C5CFD9]">
                    <Icon className="w-3.5 h-3.5 text-[#5EE89A] shrink-0" />
                    <span>{meta.label}</span>
                    <span className="text-[#6B7684] font-mono text-[10.5px]">
                      · {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#163226] border border-[#6EE7A8]/45 text-[#7AF0AD] text-[10px] font-bold uppercase tracking-wider">
                    <Check className="w-3 h-3 stroke-[3]" />
                    Resolved
                  </span>
                </div>

                {/* Original user message */}
                <p className="font-bangla text-xs sm:text-[13px] text-[#C5CFD9] leading-relaxed whitespace-pre-wrap break-words pl-3 border-l-2 border-white/[0.14]">
                  {item.message}
                </p>

                {/* Admin reply callout */}
                <div className="rounded-lg bg-[#132920] border border-[#5EE89A]/35 px-3 py-2.5 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#6EE7A8]">
                    Dabaru Team
                  </div>
                  <p className="font-bangla text-xs sm:text-[13px] text-[#ECFDF5] leading-relaxed whitespace-pre-wrap break-words">
                    {item.adminNote ||
                      "We've resolved your feedback and shipped the update. Jump back in and enjoy the arena!"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="relative px-4 sm:px-5 py-4 border-t border-white/[0.08] bg-[#13181D] flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onSendMore}
            className="px-3.5 sm:px-4 py-2.5 rounded-xl bg-[#1D232A] hover:bg-[#252D36] border border-white/[0.12] text-xs font-semibold text-[#D8E0E8] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <MessageSquareHeart className="w-3.5 h-3.5 text-[#5EE89A]" />
            <span>Send Feedback</span>
          </button>

          <span className="inline-flex drop-shadow-[0_0_16px_rgba(74,222,128,0.42)] hover:drop-shadow-[0_0_22px_rgba(74,222,128,0.62)] transition-all">
            <button
              type="button"
              autoFocus
              onClick={onAcknowledge}
              style={{
                clipPath:
                  "polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px)",
              }}
              className="px-4 sm:px-5 py-2.5 bg-gradient-to-r from-[#5EE89A] to-[#7AF0AD] hover:from-[#6EEFA5] hover:to-[#8CF5B9] text-[#062010] font-display text-xs sm:text-[13px] font-extrabold tracking-wide inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Swords className="w-3.5 h-3.5" />
              <span>Awesome, Let&apos;s Play!</span>
            </button>
          </span>
        </div>
      </div>
    </dialog>
  );
}
