"use client";

import React, { useEffect, useRef } from "react";
import { Check, Users, X } from "lucide-react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";

export interface FriendsAnnouncementModalProps {
  open: boolean;
  isRegistered: boolean;
  onOpenFriends: () => void;
  onOpenAuth: (tab: "signup" | "login") => void;
  onClose: () => void;
}

export const FriendsAnnouncementModal = React.memo(function FriendsAnnouncementModal({
  open,
  isRegistered,
  onOpenFriends,
  onOpenAuth,
  onClose,
}: FriendsAnnouncementModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
      cardRef.current?.focus({ preventScroll: true });
    } else if (dialog.open || dialog.hasAttribute("open")) {
      safeCloseDialog(dialog);
    }
  }, [open]);

  // Close cleanly on backdrop click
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

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="friends-announce-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(430px,calc(100vw-1.25rem))] rounded-2xl text-white overflow-visible"
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="relative flex flex-col max-h-[calc(100dvh-2rem)] rounded-2xl bg-[#123A31] border border-[#F9B233]/40 shadow-[0_32px_84px_rgba(0,0,0,0.88)] overflow-hidden focus:outline-none"
      >
        {/* Rickshaw-paint top accent ribbon */}
        <div
          aria-hidden="true"
          className="h-1.5 w-full shrink-0 bg-gradient-to-r from-[#F9B233] via-[#35B57C] to-[#E8503A]"
        />

        {/* Soft ambient glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-14 w-48 h-48 rounded-full bg-[#35B57C]/[0.12] blur-3xl"
        />

        <div className="relative overflow-y-auto dabaru-scroll p-4 sm:p-5 space-y-3.5 font-bangla">
          {/* Badge + Close */}
          <div className="flex items-start justify-between gap-2.5">
            <div className="space-y-1.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F9B233]/16 border border-[#F9B233]/45 text-[#FCD34D] text-xs font-bold leading-none">
                <Users className="w-3.5 h-3.5 text-[#F9B233] shrink-0" />
                <span>নতুন ফিচার</span>
              </span>
              <h2
                id="friends-announce-title"
                className="font-bangla font-extrabold text-[1.45rem] sm:text-[1.6rem] leading-[1.16] text-white"
              >
                {isRegistered
                  ? "এখন বন্ধুদের সাথে সরাসরি খেলুন!"
                  : "ফ্রেন্ডস ও লাইভ স্ট্যাটাস চালু হয়েছে!"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="p-1.5 -mt-0.5 -mr-1 rounded-lg bg-[#1B4A3F] border border-white/[0.08] text-[#E3E9D8] hover:text-white hover:bg-[#235749] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Main copy */}
          <p className="text-[14px] leading-relaxed text-[#E3E9D8]">
            {isRegistered ? (
              <>
                আপনার অ্যাকাউন্টে এখন <strong className="text-white">Friends</strong> যোগ করা
                হয়েছে। বন্ধুদের রিকোয়েস্ট পাঠান, কে অনলাইনে বা খেলছে দেখুন, আর এক ক্লিকেই লাইভ
                চ্যালেঞ্জ পাঠান!
              </>
            ) : (
              <>
                দাবারুতে এখন ফ্রেন্ড রিকোয়েস্ট পাঠানো, কে অনলাইনে আছে দেখা আর এক ক্লিকে চ্যালেঞ্জ
                পাঠানো যাবে। ফ্রি অ্যাকাউন্ট খুললেই{" "}
                <strong className="text-[#FCD34D]">আপনার বর্তমান ELO ও গেম সেভ থাকবে!</strong>
              </>
            )}
          </p>

          {/* Compact visual card */}
          {isRegistered ? (
            <div
              aria-hidden="true"
              className="rounded-xl p-3 bg-[#092019] border border-white/[0.1] space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#35B57C] opacity-70" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#35B57C]" />
                  </span>
                  <span className="text-xs font-bold text-white truncate">JKSAYOM67</span>
                  <span className="text-[11px] text-[#A9C2B4] truncate">Joypurhat</span>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-[#1B4A3F] border border-[#35B57C]/45 text-[#7BE0AE] text-xs font-bold shrink-0">
                  চ্যালেঞ্জ
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#F9B233] shrink-0" />
                  <span className="text-xs font-bold text-white truncate">Saynav-</span>
                  <span className="text-[11px] text-[#A9C2B4] truncate">Khulna</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#F9B233]/12 text-[#F9B233] text-xs font-semibold shrink-0">
                  খেলছে
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl p-3 bg-[#092019] border border-white/[0.1] space-y-2 text-xs text-[#E3E9D8]">
              <div className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#35B57C]/18 text-[#7BE0AE] flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
                <span>বন্ধুদের ফ্রেন্ড রিকোয়েস্ট পাঠান ও গ্রহণ করুন</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#35B57C]/18 text-[#7BE0AE] flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
                <span>কে এখন অনলাইন বা খেলছে রিয়েল-টাইমে দেখুন</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-5 h-5 rounded-full bg-[#35B57C]/18 text-[#7BE0AE] flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
                <span>এক ক্লিকে চ্যালেঞ্জ + আপনার গেম হিস্ট্রি সেভ থাকবে</span>
              </div>
            </div>
          )}

          {/* Corrected hint / reassurance */}
          <p className="text-xs leading-relaxed text-[#A9C2B4]">
            {isRegistered ? (
              <>
                <strong className="text-[#E3E9D8]">Play</strong> বাটনের নিচের{" "}
                <strong className="text-[#E3E9D8]">Friends</strong>, ম্যাচ শেষে{" "}
                <strong className="text-[#E3E9D8]">+ Add Friend</strong> অথবা{" "}
                <strong className="text-[#E3E9D8]">Top 50</strong> থেকে ফ্রেন্ড রিকোয়েস্ট পাঠাতে
                পারবেন।
              </>
            ) : (
              <>
                অ্যাকাউন্ট ছাড়াও আগের মতো <strong className="text-[#E3E9D8]">Share</strong> ও{" "}
                <strong className="text-[#E3E9D8]">Join Code</strong> দিয়ে খেলতে পারবেন।
              </>
            )}
          </p>

          {/* CTA Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-chess-secondary px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold shrink-0 cursor-pointer whitespace-nowrap"
            >
              {isRegistered ? "পরে দেখবো" : "পরে খুলবো"}
            </button>
            {isRegistered ? (
              <button
                type="button"
                onClick={onOpenFriends}
                className="btn-chess-primary flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold cursor-pointer whitespace-nowrap"
              >
                Friends দেখুন
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth("signup")}
                className="btn-chess-primary flex-1 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold cursor-pointer whitespace-nowrap"
              >
                ফ্রি অ্যাকাউন্ট খুলুন
              </button>
            )}
          </div>

          {!isRegistered && (
            <button
              type="button"
              onClick={() => onOpenAuth("login")}
              className="w-full text-center text-xs font-semibold text-[#A9C2B4] hover:text-white pt-0.5 cursor-pointer"
            >
              আগে থেকেই অ্যাকাউন্ট আছে?{" "}
              <span className="text-[#7BE0AE] underline underline-offset-2">লগইন করুন</span>
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
});
