"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { getDistrictById } from "@/data/districts";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";

const DEFAULT_WHATSAPP_NUMBER = "8801873404313";
const DEFAULT_MESSENGER_URL = "https://m.me/sanzidalam.sahil";

function getWhatsAppNumber(): string {
  const raw = process.env.NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER || DEFAULT_WHATSAPP_NUMBER;
  return raw.replace(/[^0-9]/g, "") || DEFAULT_WHATSAPP_NUMBER;
}

function getMessengerUrl(): string {
  const raw = process.env.NEXT_PUBLIC_ADMIN_MESSENGER_URL || DEFAULT_MESSENGER_URL;
  return raw.trim() || DEFAULT_MESSENGER_URL;
}

function formatBanDate(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
}

interface BannedAppealModalProps {
  open: boolean;
  onClose: () => void;
  nickname: string;
  zillaId: string;
  personalElo: number;
  isRegistered?: boolean;
  banReason?: string | null;
  bannedAt?: string | null;
  banRef?: string | null;
  onRecheckStatus: () => Promise<void>;
}

export function BannedAppealModal({
  open,
  onClose,
  nickname,
  zillaId,
  personalElo,
  isRegistered,
  banReason,
  bannedAt,
  banRef,
  onRecheckStatus,
}: BannedAppealModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [messengerCopied, setMessengerCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [stillBannedMsg, setStillBannedMsg] = useState<string | null>(null);

  const district = useMemo(() => getDistrictById(zillaId), [zillaId]);
  const formattedDate = useMemo(() => formatBanDate(bannedAt), [bannedAt]);
  const safeRef = banRef || "DBR-REVIEW";

  const appealText = useMemo(() => {
    const lines = [
      "Assalamu Alaikum Dabaru Admin,",
      "My account is currently restricted under Fair Play review and I would like to verify my account for an unban.",
      "",
      `• Username: ${nickname} (${isRegistered ? "Registered" : "Guest"})`,
      `• Zilla: ${district.name}`,
      `• ELO: ${personalElo}`,
      `• Appeal Ref: ${safeRef}`,
    ];
    if (banReason) lines.push(`• Reason: ${banReason}`);
    return lines.join("\n");
  }, [nickname, isRegistered, district.name, personalElo, safeRef, banReason]);

  const whatsappUrl = useMemo(() => {
    const num = getWhatsAppNumber();
    return `https://wa.me/${num}?text=${encodeURIComponent(appealText)}`;
  }, [appealText]);

  const messengerUrl = useMemo(() => getMessengerUrl(), []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setStillBannedMsg(null);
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

  const copyAppeal = async (mode: "copy" | "messenger") => {
    try {
      await navigator.clipboard.writeText(appealText);
      if (mode === "messenger") {
        setMessengerCopied(true);
        window.setTimeout(() => setMessengerCopied(false), 4000);
      } else {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2600);
      }
    } catch {
      // Clipboard may be blocked in some in-app browsers; WhatsApp pre-fills natively
    }
  };

  const handleRecheck = async () => {
    if (checking) return;
    setChecking(true);
    setStillBannedMsg(null);
    try {
      await onRecheckStatus();
      setStillBannedMsg("Still under review — once the admin unbans you, tap again.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="banned-appeal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      className="w-[min(500px,calc(100vw-1.25rem))] rounded-2xl text-white overflow-visible"
    >
      <div className="relative rounded-2xl bg-gradient-to-b from-[#231B1C] via-[#17191D] to-[#12151A] border border-[#F87171]/35 shadow-[0_32px_84px_rgba(0,0,0,0.92),0_0_44px_rgba(239,68,68,0.16)] overflow-hidden">
        {/* Top crimson-amber accent line & glow */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-gradient-to-r from-transparent via-[#F87171] to-transparent opacity-90"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[radial-gradient(ellipse_75%_80%_at_50%_0%,rgba(239,68,68,0.20),transparent_75%)]"
        />

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close restriction notice"
          className="absolute top-3.5 right-3.5 z-10 p-1.5 rounded-lg text-[#94A0AD] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
        >
          <X className="w-4.5 h-4.5" />
        </button>

        {/* Header */}
        <div className="relative px-5 pt-6 pb-4 text-center space-y-2.5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#3A1919] border border-[#F87171]/45 flex items-center justify-center shadow-[0_0_24px_rgba(239,68,68,0.25)]">
            <ShieldAlert className="w-7 h-7 text-[#FCA5A5]" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#3A1919] border border-[#F87171]/40 text-[#FCA5A5] text-[10px] font-bold uppercase tracking-[0.12em]">
            <span>Fair Play Restriction</span>
          </div>

          <h2
            id="banned-appeal-title"
            className="font-display text-xl sm:text-[22px] font-bold text-white tracking-tight leading-tight px-3"
          >
            Account Temporarily Restricted
          </h2>

          <p className="text-xs text-[#B8C0CA] leading-relaxed max-w-[380px] mx-auto">
            Your account is currently suspended from playing Dabaru matches due to a Fair Play review.
            If you believe this is a mistake, message our admin directly to verify and get unbanned.
          </p>
          <p className="font-bangla text-[11.5px] text-[#FCD34D]/90 leading-relaxed max-w-[380px] mx-auto">
            ভুলবশত ব্যান হয়ে থাকলে যাচাইয়ের জন্য নিচে WhatsApp বা Messenger-এ অ্যাডমিনের সাথে যোগাযোগ করুন।
          </p>
        </div>

        {/* Body */}
        <div className="relative px-4 sm:px-5 pb-5 space-y-3.5 max-h-[58dvh] overflow-y-auto dabaru-scroll">
          {/* Account & Ban Details Card */}
          <div className="rounded-xl bg-[#111419] border border-white/10 p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-white truncate">{nickname}</span>
                  <span className="px-1.5 py-0.5 rounded bg-white/[0.07] border border-white/10 text-[10px] font-semibold text-[#C8D0DA]">
                    {isRegistered ? "Account" : "Guest"}
                  </span>
                </div>
                <div className="text-[11px] text-[#94A0AD] mt-0.5">
                  <span className="text-[#F5B731] font-semibold">{district.name}</span>
                  {" · "}
                  <span className="font-mono">{personalElo} ELO</span>
                  {formattedDate ? ` · ${formattedDate} BST` : ""}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void copyAppeal("copy")}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1D222B] hover:bg-[#252C37] border border-white/10 text-[10.5px] font-mono font-bold text-[#FCD34D] cursor-pointer transition-colors shrink-0"
                title="Copy full appeal message"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-[#6EE7A8]" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" /> {safeRef}
                  </>
                )}
              </button>
            </div>

            {banReason && (
              <div className="rounded-lg bg-[#2A1818]/70 border border-[#F87171]/25 px-3 py-2 text-[11.5px] text-[#FECACA] leading-snug">
                <span className="font-bold text-[#FCA5A5]">Reason: </span>
                {banReason}
              </div>
            )}
          </div>

          {/* Direct Contact CTAs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1F9D55] hover:bg-[#22B05F] border border-[#34D378]/50 text-white text-xs sm:text-[13px] font-bold shadow-[0_8px_22px_rgba(31,157,85,0.28)] transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Message on WhatsApp</span>
              <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
            </a>

            <a
              href={messengerUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void copyAppeal("messenger")}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1877F2] hover:bg-[#2684FF] border border-[#60A5FA]/50 text-white text-xs sm:text-[13px] font-bold shadow-[0_8px_22px_rgba(24,119,242,0.28)] transition-colors"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span>Message on Messenger</span>
              <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
            </a>
          </div>

          {messengerCopied && (
            <div className="rounded-lg bg-[#163226] border border-[#5EE89A]/35 px-3 py-2 text-[11px] text-[#86EFAC] text-center font-medium">
              Appeal details copied! Paste them in the Messenger chat so the admin can verify you quickly.
            </div>
          )}

          {/* Verification Guide */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-2.5 text-[11px] text-[#9AA6B4] leading-relaxed space-y-1">
            <div className="font-bold text-[#E2E8F0]">How to get unbanned quickly:</div>
            <p>
              Include your Appeal Ref (<span className="font-mono text-[#FCD34D]">{safeRef}</span>).
              The admin may review your recent games, ask for your Chess.com / Lichess profile, or
              do a quick verification chat before restoring your account.
            </p>
          </div>

          {/* Recheck Status Feedback */}
          {stillBannedMsg && (
            <div className="text-[11px] text-[#FCA5A5] text-center">{stillBannedMsg}</div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={checking}
              onClick={() => void handleRecheck()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#242933] hover:bg-[#2E3542] border border-white/10 text-xs font-bold text-white cursor-pointer transition-colors disabled:opacity-60"
            >
              {checking ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" /> Check Unban Status
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-transparent hover:bg-white/[0.06] border border-white/10 text-xs font-semibold text-[#A3AEBC] hover:text-white cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
