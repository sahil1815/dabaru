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
        className="feedback-dialog w-[min(430px,calc(100vw-1.25rem))] rounded-2xl bg-[#191B1F] text-white border border-white/[0.1] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
      >
        {submitted ? (
          <div className="p-6 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#22C55E]/16 border border-[#22C55E]/40 flex items-center justify-center king-badge-anim">
              <Check className="w-7 h-7 text-[#4ADE80] stroke-[2.75]" />
            </div>

            <div className="space-y-1">
              <h1 id="feedback-dialog-title" className="text-xl font-bold text-white tracking-tight">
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
              className="btn-chess-secondary px-4 py-2 rounded-xl text-xs font-semibold text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {/* Header — clean single row, identical for first match and manual open */}
            <div className="px-5 py-4 bg-[#131518] border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#22C55E]/14 border border-[#22C55E]/35 flex items-center justify-center shrink-0">
                  <MessageSquareHeart className="w-4 h-4 text-[#4ADE80]" />
                </div>
                <h1 id="feedback-dialog-title" className="text-base font-bold text-white leading-tight truncate">
                  Share your feedback
                </h1>
              </div>

              <button
                type="button"
                onClick={triggerDockClose}
                aria-label="Close feedback"
                className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-[#22252B] transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4">
              {/* Optional 5-star Rating */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#D1D5DB]">
                    Experience <span className="font-normal text-[#6B7280]">(optional)</span>
                  </span>
                  <span className="text-[#F5B731] font-medium min-h-[16px]">
                    {rating ? RATING_LABELS[rating] : ""}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2" role="group" aria-label="Rate your experience">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = rating !== null && star <= rating;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating((prev) => (prev === star ? null : star))}
                        aria-label={`${star} star${star === 1 ? "" : "s"}`}
                        aria-pressed={rating === star}
                        className={`py-2 rounded-lg border flex items-center justify-center transition-all cursor-pointer ${
                          active
                            ? "bg-[#F5B731]/14 border-[#F5B731]/55 text-[#F5B731]"
                            : "bg-[#22252B] border-white/[0.08] text-[#6B7280] hover:text-[#D1D5DB] hover:border-white/[0.16]"
                        }`}
                      >
                        <Star className={`w-4.5 h-4.5 ${active ? "fill-[#F5B731]" : ""}`} />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Category Chips */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold text-[#D1D5DB]">Topic</span>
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
                        className={`px-2 py-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? cat.activeClass
                            : "bg-[#22252B] border-white/[0.08] text-[#9096A2] hover:text-white hover:border-white/[0.16]"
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
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="feedback-message" className="font-semibold text-[#D1D5DB]">
                    Message
                  </label>
                  <span className="font-mono text-[10px] text-[#6B7280]">
                    {message.length}/{MAX_MESSAGE_LEN}
                  </span>
                </div>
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
                  className={`font-bangla w-full px-3.5 py-2.5 rounded-xl bg-[#111215] border text-sm text-white placeholder:text-[#6B7280] focus:outline-none transition-colors resize-none leading-relaxed ${
                    validationError || submitError
                      ? "border-[#EF4444]/70 focus:border-[#EF4444]"
                      : "border-white/[0.1] focus:border-[#22C55E]"
                  }`}
                />
                {(validationError || submitError) && (
                  <p id="feedback-error" role="alert" className="text-[11px] font-medium text-[#FCA5A5]">
                    {submitError || validationError}
                  </p>
                )}
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={triggerDockClose}
                  className="px-3 py-2.5 rounded-xl text-xs font-semibold text-[#9096A2] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer"
                >
                  Not now
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-chess-primary flex-1 sm:flex-none px-5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{submitting ? "Sending..." : "Send Feedback"}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
