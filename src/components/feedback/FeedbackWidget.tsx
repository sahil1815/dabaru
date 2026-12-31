"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  Bug,
  Heart,
  Lightbulb,
  Loader2,
  MessageCircle,
  MessageSquareHeart,
  Send,
  X,
} from "lucide-react";

type FeedbackCategory = "suggestion" | "bug" | "praise" | "other";

interface FeedbackWidgetProps {
  open: boolean;
  source: "auto_prompt" | "corner_button";
  hideCornerButton: boolean;
  desktopTargetRef?: React.RefObject<HTMLButtonElement | null>;
  mobileTargetRef?: React.RefObject<HTMLButtonElement | null>;
  externalDockCue?: { pulse: boolean; showHint: boolean; hintText?: string };
  onDismissExternalHint?: () => void;
  onDockCueChange?: (cue: { pulse: boolean; showHint: boolean }) => void;
  playerId: string;
  playerName: string;
  zillaId: string;
  matchesPlayed: number;
  pageContext: string;
  onOpenManual: () => void;
  onClose: () => void;
  onSubmitted: () => void;
}

const CATEGORIES: Array<{
  id: FeedbackCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "suggestion", label: "Idea / Advice", icon: Lightbulb },
  { id: "bug", label: "Bug Report", icon: Bug },
  { id: "praise", label: "Love it", icon: Heart },
  { id: "other", label: "General", icon: MessageCircle },
];

const RATING_OPTIONS: Array<{ value: 1 | 2 | 3 | 4 | 5; label: string }> = [
  { value: 1, label: "Poor" },
  { value: 2, label: "Fair" },
  { value: 3, label: "Good" },
  { value: 4, label: "Great" },
  { value: 5, label: "Brilliant!" },
];

function HexFeedbackBadge({ className = "w-11 h-11" }: { className?: string }) {
  return (
    <div
      className={`relative ${className} flex items-center justify-center shrink-0 drop-shadow-[0_0_12px_rgba(74,222,128,0.45)]`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" className="absolute inset-0 w-full h-full">
        <polygon
          points="24,2.5 43,13.5 43,34.5 24,45.5 5,34.5 5,13.5"
          fill="#10241C"
          stroke="#5EE89A"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <polygon
          points="24,6.5 39.5,15.5 39.5,32.5 24,41.5 8.5,32.5 8.5,15.5"
          fill="none"
          stroke="#5EE89A"
          strokeOpacity="0.32"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
      <MessageSquareHeart className="relative w-5 h-5 text-[#6EE7A8]" />
    </div>
  );
}

function HexCheckBadge({ className = "w-14 h-14" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={`${className} drop-shadow-[0_0_20px_rgba(74,222,128,0.5)]`}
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

function MiniStar({ className = "w-2 h-2 sm:w-2.5 sm:h-2.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={`${className} fill-current`} aria-hidden="true">
      <path d="M10 1.4l2.55 5.17 5.7.83-4.12 4.02.97 5.68L10 14.42l-5.1 2.68.97-5.68L1.75 7.4l5.7-.83L10 1.4z" />
    </svg>
  );
}

function ChessRatingPiece({ level, className }: { level: 1 | 2 | 3 | 4 | 5; className?: string }) {
  switch (level) {
    case 1:
      // Pawn
      return (
        <svg viewBox="0 0 32 32" className={`${className} fill-current`} aria-hidden="true">
          <circle cx="16" cy="8.2" r="4" />
          <path d="M12.2 13.5c0-.6.5-1.1 1.1-1.1h5.4c.6 0 1.1.5 1.1 1.1 0 .6-.4 1-.9 1.1-.3 2.7.9 5.5 2.4 7.7.3.5.1 1.2-.5 1.4h-9.6c-.6-.2-.8-.9-.5-1.4 1.5-2.2 2.7-5 2.4-7.7-.5-.1-.9-.5-.9-1.1z" />
          <rect x="8.5" y="24.8" width="15" height="2.4" rx="1.2" />
          <rect x="7" y="27.2" width="18" height="2" rx="1" />
        </svg>
      );
    case 2:
      // Knight (Staunton silhouette)
      return (
        <svg viewBox="0 0 45 45" className={`${className} fill-current`} aria-hidden="true">
          <path
            fillRule="evenodd"
            d="M13.6 31.8 C13.9 27.6 15.3 23.4 19.8 20.3 C16.9 21.2 15.0 22.2 13.1 23.7 C11.5 25.0 9.6 24.5 9.0 22.9 C8.4 21.5 9.0 19.7 10.4 18.3 L14.5 14.2 C15.2 12.6 15.6 10.6 15.8 9.4 C17.1 8.9 18.6 9.3 19.5 10.4 C20.3 7.9 21.8 6.4 23.4 5.6 C23.8 7.2 23.6 8.6 23.1 9.7 C29.2 10.6 33.7 15.4 34.0 23.2 C34.1 26.4 33.2 29.3 31.7 31.8 Z M17.2 13.6 a1.35 1.35 0 1 0 0 2.7 a1.35 1.35 0 1 0 0 -2.7 Z"
          />
          <path d="M10.5 39.5 H34.5 V36.6 C34.5 35.1 33.0 34.2 31.2 34.0 H13.8 C12.0 34.2 10.5 35.1 10.5 36.6 Z" />
        </svg>
      );
    case 3:
      // Bishop
      return (
        <svg viewBox="0 0 32 32" className={`${className} fill-current`} aria-hidden="true">
          <circle cx="16" cy="5.2" r="2.2" />
          <path d="M16 7.8c-3.1 2.1-5.1 5.4-5.1 8.4 0 2.1.8 3.6 2.1 4.6h6c1.3-1 2.1-2.5 2.1-4.6 0-3-2-6.3-5.1-8.4zm1.9 5.5l-2.4 2.4a.8.8 0 0 1-1.1-1.1l2.4-2.4a.8.8 0 0 1 1.1 1.1z" />
          <path d="M11.6 22.1h8.8l1.2 2.4H10.4l1.2-2.4z" />
          <rect x="7.5" y="26.1" width="17" height="2.6" rx="1.2" />
        </svg>
      );
    case 4:
      // Rook
      return (
        <svg viewBox="0 0 32 32" className={`${className} fill-current`} aria-hidden="true">
          <path d="M8.5 5.5h3.2v2.7h2.7V5.5h3.2v2.7h2.7V5.5h3.2v5.4l-2.3 1.7H10.8l-2.3-1.7V5.5z" />
          <path d="M11.2 13.9h9.6l1.1 9.6H10.1l1.1-9.6z" />
          <rect x="8" y="24.6" width="16" height="2" rx="1" />
          <rect x="6.5" y="27" width="19" height="2.2" rx="1.1" />
        </svg>
      );
    case 5:
      // Royal Crown (Brilliant!)
      return (
        <svg viewBox="0 0 32 32" className={`${className} fill-current`} aria-hidden="true">
          <circle cx="4.8" cy="11.2" r="1.8" />
          <circle cx="10.2" cy="8.2" r="1.9" />
          <circle cx="16" cy="6.6" r="2.1" />
          <circle cx="21.8" cy="8.2" r="1.9" />
          <circle cx="27.2" cy="11.2" r="1.8" />
          <path d="M5.6 13.3l4.1 5.1.9-8 3.6 6.6L16 9.3l1.8 7.7 3.6-6.6.9 8 4.1-5.1-1.9 10.6H7.5L5.6 13.3z" />
          <rect x="7.5" y="25.2" width="17" height="3" rx="1.5" />
        </svg>
      );
  }
}

const MAX_MESSAGE_LEN = 1500;
const THANK_YOU_AUTO_CLOSE_MS = 1700;

export const FeedbackWidget = React.memo(function FeedbackWidget({
  open,
  source,
  hideCornerButton,
  desktopTargetRef,
  mobileTargetRef,
  externalDockCue,
  onDismissExternalHint,
  onDockCueChange,
  playerId,
  playerName,
  zillaId,
  matchesPlayed,
  pageContext,
  onOpenManual,
  onClose,
  onSubmitted,
}: FeedbackWidgetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cornerBtnRef = useRef<HTMLButtonElement | null>(null);
  const dockingRef = useRef(false);
  const programmaticCloseRef = useRef(false);
  const sourceRef = useRef(source);

  const pulseTimerRef = useRef<number | null>(null);
  const dockFinishTimerRef = useRef<number | null>(null);
  const thankYouTimerRef = useRef<number | null>(null);
  const hintTimerRef = useRef<number | null>(null);

  const [category, setCategory] = useState<FeedbackCategory>("suggestion");
  const [rating, setRating] = useState<number | null>(null);
  const [hoveredRating, setHoveredRating] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const [dockPulse, setDockPulse] = useState(false);
  const [showDiscoveryHint, setShowDiscoveryHint] = useState(false);
  const effectivePulse = dockPulse || Boolean(externalDockCue?.pulse);
  const effectiveShowHint = showDiscoveryHint || Boolean(externalDockCue?.showHint);
  const activeHintText =
    externalDockCue?.showHint && externalDockCue.hintText
      ? externalDockCue.hintText
      : "Feedback is always here";

  useEffect(() => {
    onDockCueChange?.({ pulse: dockPulse, showHint: showDiscoveryHint });
  }, [dockPulse, showDiscoveryHint, onDockCueChange]);

  useEffect(() => {
    sourceRef.current = source;
  }, [source]);

  const clearActionTimers = useCallback(() => {
    if (thankYouTimerRef.current) {
      window.clearTimeout(thankYouTimerRef.current);
      thankYouTimerRef.current = null;
    }
    if (dockFinishTimerRef.current) {
      window.clearTimeout(dockFinishTimerRef.current);
      dockFinishTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearActionTimers();
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    };
  }, [clearActionTimers]);

  const triggerDockClose = useCallback(() => {
    if (dockingRef.current) return;
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) {
      onClose();
      return;
    }

    dockingRef.current = true;
    clearActionTimers();

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const candidates = [cornerBtnRef.current, mobileTargetRef?.current ?? null];
    const targetBtn =
      candidates.find((el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }) ?? null;
    const shouldShowHint = sourceRef.current === "auto_prompt";

    const finalizeClose = () => {
      dialog.removeAttribute("data-docking");
      dialog.removeAttribute("data-dock-reduced");
      dialog.style.removeProperty("--dock-x");
      dialog.style.removeProperty("--dock-y");
      dockingRef.current = false;
      programmaticCloseRef.current = true;
      if (dialog.open || dialog.hasAttribute("open")) {
        safeCloseDialog(dialog);
      }
      programmaticCloseRef.current = false;
      onClose();
    };

    const triggerCornerCatch = () => {
      setDockPulse(true);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = window.setTimeout(() => setDockPulse(false), 720);

      if (shouldShowHint) {
        setShowDiscoveryHint(true);
        if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
        hintTimerRef.current = window.setTimeout(() => setShowDiscoveryHint(false), 3800);
      }
    };

    if (prefersReduced || !targetBtn) {
      dialog.setAttribute("data-dock-reduced", "true");
      triggerCornerCatch();
      dockFinishTimerRef.current = window.setTimeout(finalizeClose, 170);
      return;
    }

    const dRect = dialog.getBoundingClientRect();
    const bRect = targetBtn.getBoundingClientRect();
    const dx = Math.round(bRect.left + bRect.width / 2 - (dRect.left + dRect.width / 2));
    const dy = Math.round(bRect.top + bRect.height / 2 - (dRect.top + dRect.height / 2));

    dialog.style.setProperty("--dock-x", `${dx}px`);
    dialog.style.setProperty("--dock-y", `${dy}px`);
    dialog.setAttribute("data-docking", "true");

    pulseTimerRef.current = window.setTimeout(() => {
      triggerCornerCatch();
    }, 400);

    dockFinishTimerRef.current = window.setTimeout(finalizeClose, 530);
  }, [clearActionTimers, mobileTargetRef, onClose]);

  // Open/close native <dialog> and reset form on open
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      clearActionTimers();
      dockingRef.current = false;
      dialog.removeAttribute("data-docking");
      dialog.removeAttribute("data-dock-reduced");
      dialog.style.removeProperty("--dock-x");
      dialog.style.removeProperty("--dock-y");
      setCategory("suggestion");
      setRating(null);
      setHoveredRating(null);
      setMessage("");
      setTouched(false);
      setSubmitError(null);
      setSubmitted(false);
      setSubmitting(false);
      setShowDiscoveryHint(false);
      safeShowModal(dialog);
    } else if ((dialog.open || dialog.hasAttribute("open")) && !dockingRef.current) {
      programmaticCloseRef.current = true;
      safeCloseDialog(dialog);
      programmaticCloseRef.current = false;
    }
  }, [open, clearActionTimers]);

  // Route outside-click light-dismiss through fly-to-corner animation on all browsers
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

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
      if (pressedOutside && isOutside(e) && dialog.open && !dockingRef.current) {
        triggerDockClose();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, [triggerDockClose]);

  const trimmedLen = message.trim().length;
  const validationError =
    touched && trimmedLen < 3 ? "Please write at least a few words before sending." : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setSubmitError(null);

    const cleanMessage = message.trim();
    if (cleanMessage.length < 3 || submitting) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          playerName,
          zillaId,
          category,
          rating,
          message: cleanMessage,
          source,
          matchesPlayed,
          pageContext,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSubmitError(data.error || "Could not send feedback right now. Please try again.");
        return;
      }

      setSubmitted(true);
      onSubmitted();

      clearActionTimers();
      thankYouTimerRef.current = window.setTimeout(() => {
        triggerDockClose();
      }, THANK_YOU_AUTO_CLOSE_MS);
    } catch {
      setSubmitError("Network error while sending feedback. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {/* Persistent Desktop Corner Feedback Button (hidden on mobile where it lives in bottom nav, and during active play) */}
      {!hideCornerButton && (
        <div className="hidden lg:flex fixed right-5 bottom-5 z-40 flex-col items-end gap-2">
          {effectiveShowHint && (
            <button
              type="button"
              onClick={() => {
                setShowDiscoveryHint(false);
                onDismissExternalHint?.();
              }}
              className="font-bangla relative px-3 py-1.5 rounded-xl bg-[#123A31] border border-[#35B57C]/45 shadow-[0_10px_28px_rgba(0,0,0,0.65)] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer move-chip-enter whitespace-nowrap"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#35B57C] shrink-0" />
              <span>{activeHintText}</span>
              <span
                aria-hidden="true"
                className="absolute -bottom-[5px] right-6 w-2.5 h-2.5 bg-[#123A31] border-r border-b border-[#35B57C]/45 rotate-45"
              />
            </button>
          )}

          <div className="relative">
            {effectivePulse && (
              <span
                aria-hidden="true"
                className="feedback-dock-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-[#35B57C]"
              />
            )}
            <button
              ref={(el) => {
                cornerBtnRef.current = el;
                if (desktopTargetRef) {
                  desktopTargetRef.current = el;
                }
              }}
              type="button"
              onClick={() => {
                setShowDiscoveryHint(false);
                onDismissExternalHint?.();
                onOpenManual();
              }}
              aria-label="Send feedback"
              className={`group relative flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#123A31]/95 border border-white/[0.12] hover:border-[#35B57C]/55 text-xs font-semibold text-[#FBF3DF] shadow-[0_10px_28px_rgba(0,0,0,0.55)] hover:shadow-[0_12px_32px_rgba(34,197,94,0.18)] transition-colors cursor-pointer ${
                effectivePulse ? "feedback-dock-catch border-[#35B57C]/70" : ""
              }`}
            >
              <MessageSquareHeart className="w-4 h-4 text-[#7BE0AE] shrink-0 transition-transform duration-150 group-hover:scale-110" />
              <span>Feedback</span>
            </button>
          </div>
        </div>
      )}

      {/* Native <dialog> Modal with Fly-to-Corner Docking */}
      <dialog
        ref={dialogRef}
        aria-labelledby="feedback-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          triggerDockClose();
        }}
        onClose={() => {
          if (!programmaticCloseRef.current && open) {
            onClose();
          }
        }}
        className="feedback-dialog w-[min(520px,calc(100vw-1.25rem))] rounded-2xl text-white overflow-visible"
      >
        {/* Solid opaque esports neon-emerald card */}
        <div className="relative rounded-2xl bg-gradient-to-b from-[#1B2127] via-[#151A1F] to-[#12161B] border border-white/[0.13] shadow-[0_32px_84px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.08)] overflow-hidden">
          {/* Subtle top-left ambient emerald glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -left-12 w-56 h-56 rounded-full bg-[#35B57C]/[0.12] blur-3xl"
          />

          {submitted ? (
            <div className="relative px-6 py-9 text-center space-y-4">
              <div className="mx-auto w-14 h-14 flex items-center justify-center king-badge-anim">
                <HexCheckBadge className="w-14 h-14" />
              </div>

              <div className="space-y-1.5">
                <h2 id="feedback-dialog-title" className="font-display text-xl font-bold text-white tracking-tight">
                  Thank you! <span className="font-bangla text-[#6EE7A8] font-semibold">ধন্যবাদ!</span>
                </h2>
                <p className="text-xs text-[#A9C2B4] leading-relaxed max-w-[320px] mx-auto">
                  Your feedback helps make Dabaru better for all 64 Zillas. You can always reach us anytime from the Feedback button.
                </p>
              </div>

              <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div className="feedback-progress-drain h-full w-full bg-gradient-to-r from-[#5EE89A] to-[#7AF0AD] rounded-full shadow-[0_0_12px_rgba(74,222,128,0.55)]" />
              </div>

              <button
                type="button"
                onClick={triggerDockClose}
                className="px-5 py-2.5 rounded-xl bg-[#1D232A] hover:bg-[#252D36] border border-white/[0.12] text-xs font-semibold text-[#D8E0E8] hover:text-white cursor-pointer transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              {/* Header */}
              <div className="relative px-4 sm:px-6 py-4 border-b border-white/[0.08] bg-[#192026]/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <HexFeedbackBadge className="w-11 h-11" />
                  <div className="min-w-0">
                    <h2
                      id="feedback-dialog-title"
                      className="font-display text-lg sm:text-[21px] font-bold tracking-tight text-white leading-tight truncate"
                    >
                      Share your feedback
                    </h2>
                    <p className="text-xs text-[#A9C2B4] mt-0.5 leading-snug">
                      Tell us how to sharpen your match experience
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={triggerDockClose}
                  aria-label="Close feedback"
                  className="p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Body */}
              <div className="relative px-4 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5">
                {/* Chess-Piece Rating Selector */}
                <div className="space-y-2.5">
                  <div className="text-[13px] font-semibold text-[#E5EBF1]">
                    Rate your experience{" "}
                    <span className="font-normal text-[#7B8794] ml-0.5">(Optional)</span>
                  </div>
                  <div
                    className="grid grid-cols-5 gap-1.5 sm:gap-2.5"
                    role="group"
                    aria-label="Rate your experience"
                    onMouseLeave={() => setHoveredRating(null)}
                  >
                    {RATING_OPTIONS.map((opt) => {
                      const isSelected = rating === opt.value;
                      const isHovered = hoveredRating === opt.value && !isSelected;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setRating((prev) => (prev === opt.value ? null : opt.value))}
                          onMouseEnter={() => setHoveredRating(opt.value)}
                          onFocus={() => setHoveredRating(opt.value)}
                          onBlur={() => setHoveredRating(null)}
                          aria-label={`${opt.value} star${opt.value === 1 ? "" : "s"} — ${opt.label}`}
                          aria-pressed={isSelected}
                          className={`rounded-xl border px-1 py-2.5 sm:py-3 flex flex-col items-center justify-between gap-1.5 sm:gap-2 transition-all duration-150 cursor-pointer ${
                            isSelected
                              ? "bg-gradient-to-b from-[#173629] to-[#122920] border-[#6EE7A8] shadow-[0_0_22px_rgba(74,222,128,0.38),inset_0_0_16px_rgba(74,222,128,0.16)]"
                              : isHovered
                                ? "bg-[#202932] border-[#5EE89A]/55"
                                : "bg-[#1C2229] border-white/[0.1] hover:border-[#5EE89A]/50 hover:bg-[#202932]"
                          }`}
                        >
                          <span
                            className={`flex items-center justify-center gap-[1px] sm:gap-[2px] ${
                              isSelected
                                ? "text-[#7AF0AD] drop-shadow-[0_0_6px_rgba(74,222,128,0.6)]"
                                : "text-[#5EE89A]"
                            }`}
                          >
                            {Array.from({ length: opt.value }).map((_, idx) => (
                              <MiniStar key={idx} />
                            ))}
                          </span>
                          <ChessRatingPiece
                            level={opt.value}
                            className={`w-6 h-6 sm:w-7 sm:h-7 transition-transform duration-150 ${
                              isSelected
                                ? "text-[#7AF0AD] drop-shadow-[0_0_8px_rgba(74,222,128,0.55)] scale-105"
                                : "text-[#D8E0E8]"
                            }`}
                          />
                          <span
                            className={`text-[11px] sm:text-xs leading-none tracking-tight whitespace-nowrap ${
                              isSelected ? "font-bold text-white" : "font-medium text-[#C5CFD9]"
                            }`}
                          >
                            {opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Topic Pills */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[#A9C2B4]">
                    Topic
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {CATEGORIES.map((cat) => {
                      const active = category === cat.id;
                      const Icon = cat.icon;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCategory(cat.id)}
                          className={`px-2 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer whitespace-nowrap ${
                            active
                              ? "bg-[#163226] border-[#6EE7A8] text-white shadow-[0_0_16px_rgba(74,222,128,0.34),inset_0_0_12px_rgba(74,222,128,0.12)]"
                              : "bg-[#1C2229] border-white/[0.1] text-[#C5CFD9] hover:text-white hover:border-[#5EE89A]/45 hover:bg-[#222A33]"
                          }`}
                        >
                          <Icon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? "text-[#6EE7A8]" : "text-[#A9C2B4]"
                            }`}
                          />
                          <span>{cat.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Message Textarea */}
                <div className="space-y-2">
                  <label
                    htmlFor="feedback-message"
                    className="block text-xs font-bold text-[#A9C2B4]"
                  >
                    Message
                  </label>
                  <div className="relative">
                    <textarea
                      id="feedback-message"
                      rows={3}
                      maxLength={MAX_MESSAGE_LEN}
                      autoFocus={source === "corner_button"}
                      value={message}
                      onChange={(e) => {
                        setMessage(e.target.value);
                        if (submitError) setSubmitError(null);
                      }}
                      onBlur={() => setTouched(true)}
                      aria-invalid={Boolean(validationError)}
                      aria-describedby={validationError || submitError ? "feedback-error" : undefined}
                      placeholder="Got an idea, spotted a bug, or just want to say hi?"
                      className={`font-bangla w-full min-h-[104px] px-3.5 sm:px-4 py-3 pb-7 rounded-xl bg-[#1C2229] border text-sm text-white placeholder:text-[#7B8794] focus:outline-none focus:ring-2 transition-colors resize-none leading-relaxed ${
                        validationError || submitError
                          ? "border-[#E8503A]/75 focus:border-[#E8503A] focus:ring-[#E8503A]/20"
                          : "border-white/[0.11] focus:border-[#6EE7A8]/85 focus:ring-[#7BE0AE]/20"
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 bottom-2 font-mono text-[11px] text-[#7B8794]"
                    >
                      {message.length} / {MAX_MESSAGE_LEN}
                    </span>
                  </div>
                  {(validationError || submitError) && (
                    <p id="feedback-error" role="alert" className="text-xs font-medium text-[#FCA5A5]">
                      {submitError || validationError}
                    </p>
                  )}
                </div>
              </div>

              {/* Action Footer */}
              <div className="relative px-4 sm:px-6 py-4 border-t border-white/[0.08] bg-[#13181D] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={triggerDockClose}
                  className="px-5 py-2.5 rounded-xl bg-[#1D232A] hover:bg-[#252D36] border border-white/[0.12] text-xs sm:text-[13px] font-semibold text-[#D8E0E8] hover:text-white transition-colors cursor-pointer"
                >
                  Not now
                </button>
                <span className="inline-flex drop-shadow-[0_0_16px_rgba(74,222,128,0.42)] hover:drop-shadow-[0_0_22px_rgba(74,222,128,0.62)] transition-all">
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{
                      clipPath:
                        "polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px)",
                    }}
                    className="px-6 py-2.5 bg-gradient-to-r from-[#5EE89A] to-[#7AF0AD] hover:from-[#6EEFA5] hover:to-[#8CF5B9] disabled:opacity-55 text-[#06251C] font-display text-xs sm:text-[13px] font-extrabold tracking-wide flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{submitting ? "Sending..." : "Send Feedback"}</span>
                  </button>
                </span>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
});
