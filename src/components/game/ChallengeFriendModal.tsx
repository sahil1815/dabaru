"use client";

import React, { useEffect, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import { Check, Clock, Copy, Link2, Loader2, Share2, Timer, X, Zap } from "lucide-react";
import { TIME_CONTROLS, TIME_CONTROL_IDS, type TimeControlId } from "@/lib/leaderboardStore";

interface ChallengeFriendModalProps {
  open: boolean;
  creating: boolean;
  roomId: string | null;
  timeControl: TimeControlId;
  error: string | null;
  onChangeTimeControl: (tc: TimeControlId) => void;
  onCreateRoom: (tc: TimeControlId) => void;
  onCancel: () => void;
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.setAttribute("readonly", "");
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function ChallengeFriendModal({
  open,
  creating,
  roomId,
  timeControl,
  error,
  onChangeTimeControl,
  onCreateRoom,
  onCancel,
}: ChallengeFriendModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      safeShowModal(dialog);
    } else {
      safeCloseDialog(dialog);
    }
  }, [open]);

  useEffect(() => {
    if (!open) setCopied(false);
  }, [open, roomId]);

  const inviteUrl =
    typeof window !== "undefined" && roomId
      ? `${window.location.origin}${window.location.pathname}?challenge=${roomId}`
      : "";

  const handleCopy = async () => {
    if (!inviteUrl) return;
    const ok = await copyTextSafely(inviteUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2600);
    }
  };

  const handleShare = async () => {
    if (!inviteUrl) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Dabaru 1v1 Chess Challenge!",
          text: `Accept my ${timeControl} chess challenge on Dabaru (দাবারু)!`,
          url: inviteUrl,
        });
        return;
      } catch {
        // user cancelled or unavailable -> fallback to copy
      }
    }
    await handleCopy();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="challenge-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="w-[min(420px,calc(100vw-1.25rem))] rounded-2xl bg-[#191B1F] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      <div className="px-5 pt-5 pb-3.5 bg-[#131518] border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/40 flex items-center justify-center">
            <Link2 className="w-4 h-4 text-[#22C55E]" />
          </div>
          <div>
            <h2 id="challenge-modal-title" className="text-base font-bold text-white leading-tight">
              Challenge a Friend (1v1)
            </h2>
            <p className="text-[11px] text-[#9096A2]">Send the link on Messenger or WhatsApp</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel challenge"
          className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-[#22252B] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 flex flex-col gap-4">
        {/* 2×2 Time Control Selector */}
        <div className="grid grid-cols-2 gap-2">
          {TIME_CONTROL_IDS.map((id) => {
            const cfg = TIME_CONTROLS[id];
            const active = timeControl === id;
            return (
              <button
                key={id}
                type="button"
                disabled={creating}
                onClick={() => {
                  onChangeTimeControl(id);
                  if (id !== timeControl) {
                    onCreateRoom(id);
                  }
                }}
                className={`py-2 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? "bg-[#22C55E]/15 border-[#22C55E] text-white"
                    : "bg-[#22252B] border-white/[0.08] text-[#9096A2] hover:text-white"
                } disabled:opacity-50`}
              >
                {cfg.category === "bullet" ? (
                  <Zap className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#F5B731]" : ""}`} />
                ) : cfg.category === "rapid" ? (
                  <Timer className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#4ADE80]" : ""}`} />
                ) : (
                  <Clock className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#22C55E]" : ""}`} />
                )}
                <span>{cfg.label}</span>
                <span className="font-semibold text-[11px] opacity-80">{cfg.modeName}</span>
              </button>
            );
          })}
        </div>

        {/* Link Box & Status */}
        {creating ? (
          <div className="rounded-xl bg-[#131518] border border-white/[0.08] p-5 flex flex-col items-center justify-center gap-2 text-center">
            <Loader2 className="w-6 h-6 text-[#22C55E] animate-spin" />
            <span className="text-xs font-semibold text-[#D1D5DB]">
              Creating live room in database...
            </span>
          </div>
        ) : error ? (
          <div className="rounded-xl bg-[#EF4444]/12 border border-[#EF4444]/30 p-4 text-center flex flex-col gap-2">
            <p className="text-xs font-semibold text-[#FCA5A5]">{error}</p>
            <button
              type="button"
              onClick={() => onCreateRoom(timeControl)}
              className="btn-chess-primary py-2 px-4 rounded-lg text-xs font-bold self-center cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : roomId ? (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#9096A2]">
                <span>Invite Link</span>
                <span className="font-mono text-[#F5B731] font-bold">Room: {roomId}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="Challenge invite link"
                  className="flex-1 px-3 py-2.5 rounded-lg bg-[#111215] border border-white/[0.08] text-xs font-mono text-[#F5F6F8] focus:outline-none focus:border-[#22C55E]"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`shrink-0 px-3 py-2.5 rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                    copied
                      ? "bg-[#16A34A] text-white"
                      : "bg-[#22C55E] hover:bg-[#2DD469] text-[#062010]"
                  }`}
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? "Copied!" : "Copy"}
                </button>
              </div>
            </div>

            {/* Live Waiting Indicator */}
            <div className="rounded-xl bg-[#131518] border border-white/[0.08] px-3.5 py-3 flex items-center justify-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#22C55E]" />
              </span>
              <span className="text-xs font-semibold text-[#E5E7EB]">
                Waiting for your friend to open the link...
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShare}
                className="btn-chess-primary py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> Share Link
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="btn-chess-secondary py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel Room
              </button>
            </div>
          </>
        ) : null}
      </div>
    </dialog>
  );
}
