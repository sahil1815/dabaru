"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, PartyPopper, Send, X } from "lucide-react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";

type ReactionId = "amazing" | "good" | "okay" | "old";

interface ReactionOption {
  id: ReactionId;
  title: string;
  subtitle: string;
  rating: 2 | 3 | 4 | 5;
  category: "praise" | "suggestion";
  emoji: string;
}

const REACTIONS: ReactionOption[] = [
  {
    id: "amazing",
    title: "অসাধারণ!",
    subtitle: "নতুন ডিজাইন দারুণ লেগেছে",
    rating: 5,
    category: "praise",
    emoji: "🌟",
  },
  {
    id: "good",
    title: "ভালো লেগেছে",
    subtitle: "সুন্দর ও পরিষ্কার",
    rating: 4,
    category: "praise",
    emoji: "😊",
  },
  {
    id: "okay",
    title: "মোটামুটি",
    subtitle: "আরও সুন্দর করা যায়",
    rating: 3,
    category: "suggestion",
    emoji: "🤔",
  },
  {
    id: "old",
    title: "আগেরটা ভালো ছিল",
    subtitle: "আগের ডিজাইন পছন্দ",
    rating: 2,
    category: "suggestion",
    emoji: "↩️",
  },
];

const MAX_MESSAGE_LEN = 1500;
const THANK_YOU_AUTO_CLOSE_MS = 1700;

export interface NewYearUiFeedbackModalProps {
  open: boolean;
  desktopTargetRef?: React.RefObject<HTMLButtonElement | null>;
  mobileTargetRef?: React.RefObject<HTMLButtonElement | null>;
  onDockCatch?: () => void;
  playerId: string;
  playerName: string;
  zillaId: string;
  matchesPlayed: number;
  onClose: () => void;
  onSubmitted?: () => void;
}

export const NewYearUiFeedbackModal = React.memo(function NewYearUiFeedbackModal({
  open,
  desktopTargetRef,
  mobileTargetRef,
  onDockCatch,
  playerId,
  playerName,
  zillaId,
  matchesPlayed,
  onClose,
  onSubmitted,
}: NewYearUiFeedbackModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const dockingRef = useRef(false);
  const programmaticCloseRef = useRef(false);
  const dockFinishTimerRef = useRef<number | null>(null);
  const catchTimerRef = useRef<number | null>(null);
  const thankYouTimerRef = useRef<number | null>(null);

  const [selectedId, setSelectedId] = useState<ReactionId | null>(null);
  const [message, setMessage] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const clearTimers = useCallback(() => {
    if (thankYouTimerRef.current) {
      window.clearTimeout(thankYouTimerRef.current);
      thankYouTimerRef.current = null;
    }
    if (dockFinishTimerRef.current) {
      window.clearTimeout(dockFinishTimerRef.current);
      dockFinishTimerRef.current = null;
    }
    if (catchTimerRef.current) {
      window.clearTimeout(catchTimerRef.current);
      catchTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const triggerDockClose = useCallback(() => {
    if (dockingRef.current) return;
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) {
      onClose();
      return;
    }

    dockingRef.current = true;
    clearTimers();

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const candidates = [desktopTargetRef?.current ?? null, mobileTargetRef?.current ?? null];
    const targetBtn =
      candidates.find((el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }) ?? null;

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

    if (prefersReduced || !targetBtn) {
      dialog.setAttribute("data-dock-reduced", "true");
      onDockCatch?.();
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

    catchTimerRef.current = window.setTimeout(() => {
      onDockCatch?.();
    }, 400);

    dockFinishTimerRef.current = window.setTimeout(finalizeClose, 530);
  }, [clearTimers, desktopTargetRef, mobileTargetRef, onClose, onDockCatch]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      clearTimers();
      dockingRef.current = false;
      dialog.removeAttribute("data-docking");
      dialog.removeAttribute("data-dock-reduced");
      dialog.style.removeProperty("--dock-x");
      dialog.style.removeProperty("--dock-y");
      setSelectedId(null);
      setMessage("");
      setValidationError(null);
      setSubmitError(null);
      setSubmitting(false);
      setSubmitted(false);
      safeShowModal(dialog);
      cardRef.current?.focus({ preventScroll: true });
    } else if ((dialog.open || dialog.hasAttribute("open")) && !dockingRef.current) {
      programmaticCloseRef.current = true;
      safeCloseDialog(dialog);
      programmaticCloseRef.current = false;
    }
  }, [open, clearTimers]);

  // Route outside-click light-dismiss through the exact fly-to-corner animation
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const chosen = REACTIONS.find((r) => r.id === selectedId) ?? null;
    const cleanText = message.trim();

    if (!chosen && cleanText.length < 3) {
      setValidationError("দয়া করে একটি অপশন বেছে নিন অথবা কিছু লিখুন।");
      return;
    }

    setValidationError(null);
    if (submitting) return;

    const parts = ["[নববর্ষ ২০২৭ · নতুন UI]"];
    if (chosen) parts.push(`${chosen.title} (${chosen.subtitle})`);
    if (cleanText) parts.push(`— ${cleanText}`);
    const finalMessage = parts.join(" ").slice(0, MAX_MESSAGE_LEN);

    setSubmitting(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          playerName,
          zillaId,
          category: chosen ? chosen.category : "suggestion",
          rating: chosen ? chosen.rating : null,
          message: finalMessage,
          source: "auto_prompt",
          matchesPlayed,
          pageContext: "new_year_2027_ui",
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSubmitError(data.error || "এই মুহূর্তে মতামত পাঠানো যায়নি। আবার চেষ্টা করুন।");
        return;
      }

      setSubmitted(true);
      onSubmitted?.();
      clearTimers();
      thankYouTimerRef.current = window.setTimeout(() => {
        triggerDockClose();
      }, THANK_YOU_AUTO_CLOSE_MS);
    } catch {
      setSubmitError("ইন্টারনেট সমস্যার কারণে মতামত পাঠানো যায়নি। আবার চেষ্টা করুন।");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="ny2027-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        triggerDockClose();
      }}
      onClose={() => {
        if (!programmaticCloseRef.current && open) {
          onClose();
        }
      }}
      className="feedback-dialog w-[min(490px,calc(100vw-1.25rem))] rounded-2xl text-white overflow-visible"
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="relative flex flex-col max-h-[calc(100dvh-2rem)] rounded-2xl bg-[#123A31] border border-[#F9B233]/35 shadow-[0_32px_84px_rgba(0,0,0,0.88)] overflow-hidden focus:outline-none"
      >
        {/* Festive top rickshaw-paint accent ribbon */}
        <div
          aria-hidden="true"
          className="h-1.5 w-full shrink-0 bg-gradient-to-r from-[#F9B233] via-[#E8503A] to-[#35B57C]"
        />

        {/* Soft marigold ambient glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-14 w-52 h-52 rounded-full bg-[#F9B233]/[0.12] blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 -left-12 w-48 h-48 rounded-full bg-[#E8503A]/[0.09] blur-3xl"
        />

        {submitted ? (
          <div className="relative px-6 py-9 text-center space-y-4 font-bangla">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-[#F9B233]/18 border border-[#F9B233]/55 flex items-center justify-center text-3xl king-badge-anim">
              🎉
            </div>

            <div className="space-y-1.5">
              <h2
                id="ny2027-dialog-title"
                className="font-bangla font-extrabold text-2xl sm:text-[1.75rem] leading-tight text-white"
              >
                অসংখ্য ধন্যবাদ!
              </h2>
              <p className="text-sm text-[#E3E9D8] leading-relaxed max-w-[330px] mx-auto">
                আপনার মূল্যবান মতামত পৌঁছে গেছে। নতুন বছর আপনার জন্য সুন্দর, সুস্থ ও আনন্দময় হোক!
              </p>
            </div>

            <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div className="feedback-progress-drain h-full w-full bg-gradient-to-r from-[#F9B233] via-[#E8503A] to-[#35B57C] rounded-full" />
            </div>

            <button
              type="button"
              onClick={triggerDockClose}
              className="btn-chess-secondary px-5 py-2.5 rounded-xl text-sm font-bold cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="relative flex flex-col min-h-0">
            {/* Scrollable body so short mobile screens never clip buttons */}
            <div className="overflow-y-auto dabaru-scroll px-5 pt-5 pb-4 space-y-4">
              {/* Top badge + close */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F9B233]/16 border border-[#F9B233]/45 text-[#FCD34D] font-bangla text-xs font-bold leading-none">
                    <PartyPopper className="w-3.5 h-3.5 text-[#F9B233] shrink-0" />
                    নতুন বছর · নতুন দাবারু
                  </span>
                  <h2
                    id="ny2027-dialog-title"
                    className="font-bangla font-extrabold text-[1.75rem] sm:text-[2.1rem] leading-[1.08] text-white tracking-tight"
                  >
                    Happy New Year 2027!
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={triggerDockClose}
                  aria-label="বন্ধ করুন"
                  className="p-1.5 -mt-0.5 -mr-1 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="font-bangla text-[14.5px] leading-relaxed text-[#E3E9D8]">
                নতুন বছরে দাবারুকে একদম নতুন রূপে সাজানো হয়েছে। আমাদের এই নতুন ডিজাইন আর{" "}
                <span className="font-bold text-[#FCD34D]">৬৪ জেলার বোর্ড</span> আপনার কেমন লাগছে?
              </p>

              {/* 4 quick Bangla 1-tap reaction cards */}
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="নতুন ডিজাইন কেমন লেগেছে">
                  {REACTIONS.map((opt) => {
                    const active = selectedId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedId((prev) => (prev === opt.id ? null : opt.id));
                          if (validationError) setValidationError(null);
                        }}
                        className={`font-bangla px-3 py-2.5 rounded-xl border text-left transition-all duration-150 cursor-pointer flex items-start gap-2.5 min-w-0 ${
                          active
                            ? "bg-[#FBF3DF] border-[#F9B233] text-[#06251C] shadow-[0_0_0_2px_rgba(249,178,51,0.35)]"
                            : "bg-[#092019]/85 border-white/[0.1] text-white hover:border-[#F9B233]/55 hover:bg-[#1B4A3F]"
                        }`}
                      >
                        <span className="text-lg leading-none mt-0.5 shrink-0" aria-hidden="true">
                          {opt.emoji}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[14px] font-extrabold leading-tight">
                            {opt.title}
                          </span>
                          <span
                            className={`block text-[11.5px] leading-snug mt-0.5 ${
                              active ? "text-[#1B4A3F] font-semibold" : "text-[#A9C2B4]"
                            }`}
                          >
                            {opt.subtitle}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Bangla feedback box */}
              <div className="space-y-1.5">
                <label
                  htmlFor="ny2027-message"
                  className="block font-bangla text-xs font-bold text-[#E3E9D8]"
                >
                  আপনার মতামত বা পরামর্শ লিখুন{" "}
                  <span className="font-normal text-[#A9C2B4]">(ঐচ্ছিক)</span>
                </label>
                <div className="relative">
                  <textarea
                    id="ny2027-message"
                    rows={3}
                    maxLength={MAX_MESSAGE_LEN}
                    value={message}
                    onChange={(e) => {
                      setMessage(e.target.value);
                      if (validationError) setValidationError(null);
                      if (submitError) setSubmitError(null);
                    }}
                    placeholder="নতুন রঙ, ৬৪ জেলার বোর্ড বা যেকোনো কিছু নিয়ে আপনার অনুভূতি লিখুন..."
                    className={`font-bangla w-full min-h-[84px] px-3.5 py-2.5 pb-6 rounded-xl bg-[#092019] border text-sm text-white placeholder:text-[#7D9C8C] focus:outline-none focus:ring-2 transition-colors resize-none leading-relaxed ${
                      validationError || submitError
                        ? "border-[#E8503A]/80 focus:border-[#E8503A] focus:ring-[#E8503A]/20"
                        : "border-white/[0.12] focus:border-[#F9B233] focus:ring-[#F9B233]/20"
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 bottom-1.5 font-mono text-[10.5px] text-[#7D9C8C]"
                  >
                    {message.length}/{MAX_MESSAGE_LEN}
                  </span>
                </div>
                {(validationError || submitError) && (
                  <p role="alert" className="font-bangla text-xs font-semibold text-[#FCA5A5]">
                    {submitError || validationError}
                  </p>
                )}
              </div>
            </div>

            {/* Fixed footer actions */}
            <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#092019]/90 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={triggerDockClose}
                className="btn-chess-secondary font-bangla px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                পরে জানাবো
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn-chess-primary font-bangla px-5 py-2.5 rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Send className="w-4 h-4 shrink-0" />
                )}
                <span>{submitting ? "পাঠানো হচ্ছে..." : "মতামত পাঠান"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
});
