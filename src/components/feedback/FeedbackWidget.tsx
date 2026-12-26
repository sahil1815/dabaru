"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bug,
  Check,
  Heart,
  Lightbulb,
  Loader2,
  MessageCircle,
  MessageSquareHeart,
  Send,
  Star,
  X,
} from "lucide-react";

type FeedbackCategory = "suggestion" | "bug" | "praise" | "other";

interface FeedbackWidgetProps {
  open: boolean;
  source: "auto_prompt" | "corner_button";
  hideCornerButton: boolean;
  mobileTargetRef?: React.RefObject<HTMLButtonElement | null>;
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
  activeClass: string;
}> = [
  {
    id: "suggestion",
    label: "Idea / Advice",
    icon: Lightbulb,
    activeClass: "bg-[#F5B731]/16 border-[#F5B731]/65 text-[#FDE68A]",
  },
  {
    id: "bug",
    label: "Bug",
    icon: Bug,
    activeClass: "bg-[#EF4444]/16 border-[#EF4444]/65 text-[#FCA5A5]",
  },
  {
    id: "praise",
    label: "Love it",
    icon: Heart,
    activeClass: "bg-[#22C55E]/16 border-[#22C55E]/65 text-[#86EFAC]",
  },
  {
    id: "other",
    label: "Other",
    icon: MessageCircle,
    activeClass: "bg-[#60A5FA]/16 border-[#60A5FA]/65 text-[#BFDBFE]",
  },
];

const RATING_LABELS: Record<number, string> = {
  1: "Needs work",
  2: "Could be better",
  3: "Pretty good",
  4: "Really nice!",
  5: "Loved it!",
};

const MAX_MESSAGE_LEN = 1500;
const THANK_YOU_AUTO_CLOSE_MS = 1700;

export function FeedbackWidget({
  open,
  source,
  hideCornerButton,
  mobileTargetRef,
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
      if (dialog.open) {
        dialog.close();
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
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open && !dockingRef.current) {
      programmaticCloseRef.current = true;
      dialog.close();
      programmaticCloseRef.current = false;
    }
  }, [open, clearActionTimers]);

  // Safari fallback for <dialog closedby="any"> light-dismiss, routed through fly-to-corner animation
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
  const displayRating = hoveredRating ?? rating;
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
          {showDiscoveryHint && (
            <button
              type="button"
              onClick={() => setShowDiscoveryHint(false)}
              className="relative px-3 py-1.5 rounded-xl bg-[#191B1F] border border-[#22C55E]/45 shadow-[0_10px_28px_rgba(0,0,0,0.65)] text-[11px] font-semibold text-white flex items-center gap-1.5 cursor-pointer move-chip-enter"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" />
              <span>Feedback is always here</span>
              <span
                aria-hidden="true"
                className="absolute -bottom-[5px] right-6 w-2.5 h-2.5 bg-[#191B1F] border-r border-b border-[#22C55E]/45 rotate-45"
              />
            </button>
          )}

          <div className="relative">
            {dockPulse && (
              <span
                aria-hidden="true"
                className="feedback-dock-ripple pointer-events-none absolute inset-0 rounded-full border-2 border-[#22C55E]"
              />
            )}
            <button
              ref={cornerBtnRef}
              type="button"
              onClick={() => {
                setShowDiscoveryHint(false);
                onOpenManual();
              }}
              aria-label="Send feedback"
              className={`group relative flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#191B1F]/95 backdrop-blur-md border border-white/[0.12] hover:border-[#22C55E]/55 text-xs font-semibold text-[#F5F6F8] shadow-[0_10px_28px_rgba(0,0,0,0.55)] hover:shadow-[0_12px_32px_rgba(34,197,94,0.18)] transition-colors cursor-pointer ${
                dockPulse ? "feedback-dock-catch border-[#22C55E]/70" : ""
              }`}
            >
              <MessageSquareHeart className="w-4 h-4 text-[#4ADE80] shrink-0 transition-transform duration-150 group-hover:scale-110" />
              <span>Feedback</span>
            </button>
          </div>
        </div>
      )}

      {/* Native <dialog> Modal with Fly-to-Corner Docking */}
      <dialog
        ref={dialogRef}
        {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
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
        className="feedback-dialog w-[min(436px,calc(100vw-1.25rem))] rounded-2xl text-white overflow-visible"
      >
        {/* Solid opaque inner card wrapper (avoids unlayered dialog:modal { background: transparent } override) */}
        <div className="relative rounded-2xl bg-[#15171C] border border-white/[0.12] shadow-[0_32px_80px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04)_inset] overflow-hidden">
          {/* Top emerald accent line & soft ambient glow */}
          <div
            aria-hidden="true"
            className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#22C55E] to-transparent opacity-85"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_85%_70%_at_50%_0%,rgba(34,197,94,0.14),transparent_75%)]"
          />

          {submitted ? (
            <div className="relative px-6 py-8 text-center space-y-4 bg-[#15171C]">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-[#22C55E]/25 to-[#16A34A]/10 border border-[#22C55E]/45 shadow-[0_0_28px_rgba(34,197,94,0.24)] flex items-center justify-center king-badge-anim">
                <Check className="w-7 h-7 text-[#4ADE80] stroke-[2.75]" />
              </div>

              <div className="space-y-1.5">
                <h1 id="feedback-dialog-title" className="font-display text-xl font-bold text-white tracking-tight">
                  Thank you! <span className="font-bangla text-[#4ADE80] font-semibold">ধন্যবাদ!</span>
                </h1>
                <p className="text-xs text-[#9096A2] leading-relaxed max-w-[300px] mx-auto">
                  Your feedback helps make Dabaru better for all 64 Zillas. You can always reach us anytime from the Feedback button.
                </p>
              </div>

              <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden">
                <div className="feedback-progress-drain h-full w-full bg-[#22C55E] rounded-full" />
              </div>

              <button
                type="button"
                onClick={triggerDockClose}
                className="btn-chess-secondary px-5 py-2 rounded-xl text-xs font-semibold text-[#D1D5DB] hover:text-white cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              {/* Header — clean single row, identical for first match and manual open */}
              <div className="relative px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#22C55E]/25 to-[#16A34A]/10 border border-[#22C55E]/40 shadow-[0_0_20px_rgba(34,197,94,0.18)] flex items-center justify-center shrink-0">
                    <MessageSquareHeart className="w-4.5 h-4.5 text-[#4ADE80]" />
                  </div>
                  <h1 id="feedback-dialog-title" className="font-display text-lg font-bold tracking-tight text-white leading-tight truncate">
                    Share your feedback
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={triggerDockClose}
                  aria-label="Close feedback"
                  className="w-8 h-8 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[#9096A2] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="relative px-5 py-4 space-y-4 bg-[#15171C]">
                {/* Optional 5-star Rating */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-[#D1D5DB]">
                      <span>Rate your experience</span>
                      <span className="px-1.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.06] text-[10px] font-medium text-[#8A919E]">
                        Optional
                      </span>
                    </span>
                    {displayRating ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#F5B731]/14 border border-[#F5B731]/35 text-[#FCD34D] text-[10.5px] font-semibold">
                        {RATING_LABELS[displayRating]} · {displayRating}/5
                      </span>
                    ) : (
                      <span className="min-h-[20px]" aria-hidden="true" />
                    )}
                  </div>
                  <div
                    className="rounded-xl bg-[#0E1015] border border-white/[0.07] p-1.5 grid grid-cols-5 gap-1.5"
                    role="group"
                    aria-label="Rate your experience"
                    onMouseLeave={() => setHoveredRating(null)}
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = displayRating !== null && star <= displayRating;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setRating((prev) => (prev === star ? null : star))}
                          onMouseEnter={() => setHoveredRating(star)}
                          onFocus={() => setHoveredRating(star)}
                          onBlur={() => setHoveredRating(null)}
                          aria-label={`${star} star${star === 1 ? "" : "s"}`}
                          aria-pressed={rating === star}
                          className={`py-2 rounded-lg border flex items-center justify-center transition-all duration-150 cursor-pointer hover:scale-105 active:scale-95 ${
                            active
                              ? "bg-[#F5B731]/16 border-[#F5B731]/55 text-[#F5B731] shadow-[0_0_14px_rgba(245,183,49,0.15)]"
                              : "bg-transparent border-transparent text-[#5B616E] hover:text-[#D1D5DB] hover:bg-white/[0.04]"
                          }`}
                        >
                          <Star className={`w-5 h-5 ${active ? "fill-[#F5B731]" : ""}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Category Chips */}
                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#9096A2]">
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
                          className={`px-2 py-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                            active
                              ? cat.activeClass
                              : "bg-[#1C1F27] border-white/[0.08] text-[#9BA3B0] hover:text-white hover:bg-[#232732] hover:border-white/[0.15]"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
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
                    className="block text-[11px] font-semibold uppercase tracking-wider text-[#9096A2]"
                  >
                    Message
                  </label>
                  <div className="relative">
                    <textarea
                      id="feedback-message"
                      rows={4}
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
                      className={`font-bangla w-full px-4 py-3 pb-7 rounded-xl bg-[#0E1015] border text-sm text-white placeholder:text-[#6B7280] focus:outline-none focus:ring-2 transition-colors resize-none leading-relaxed ${
                        validationError || submitError
                          ? "border-[#EF4444]/70 focus:border-[#EF4444] focus:ring-[#EF4444]/15"
                          : "border-white/[0.1] focus:border-[#22C55E]/75 focus:ring-[#22C55E]/15"
                      }`}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 bottom-2 font-mono text-[10px] text-[#5B616E]"
                    >
                      {message.length}/{MAX_MESSAGE_LEN}
                    </span>
                  </div>
                  {(validationError || submitError) && (
                    <p id="feedback-error" role="alert" className="text-[11px] font-medium text-[#FCA5A5]">
                      {submitError || validationError}
                    </p>
                  )}
                </div>
              </div>

              {/* Action Footer */}
              <div className="px-5 py-3.5 bg-[#101217] border-t border-white/[0.07] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={triggerDockClose}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-[#9096A2] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer"
                >
                  Not now
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-chess-primary px-5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{submitting ? "Sending..." : "Send Feedback"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
