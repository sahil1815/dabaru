"use client";

import React, { useEffect, useRef, useState } from "react";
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
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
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
      className="w-[min(420px,calc(100vw-1.25rem))] rounded-2xl bg-[#262421] text-white border border-[#423F39] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      <div className="px-5 pt-5 pb-3.5 bg-[#201E1B] border-b border-[#3B3935] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#81B64C]/20 border border-[#81B64C]/50 flex items-center justify-center">
            <Link2 className="w-4 h-4 text-[#81B64C]" />
          </div>
          <div>
            <h1 id="challenge-modal-title" className="text-base font-extrabold text-white leading-tight">
              Challenge a Friend (1v1)
            </h1>
            <p className="text-[11px] text-[#BABABA]">Send the link on Messenger or WhatsApp</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel challenge"
          className="p-1.5 rounded-md text-[#BABABA] hover:text-white hover:bg-[#383531] cursor-pointer"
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
                className={`py-2 px-2.5 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? cfg.category === "rapid"
                      ? "bg-[#60A5FA]/18 border-[#60A5FA] text-white"
                      : "bg-[#81B64C]/22 border-[#81B64C] text-white"
                    : "bg-[#201E1B] border-[#3A3833] text-[#BABABA] hover:text-white"
                } disabled:opacity-50`}
              >
                {cfg.category === "bullet" ? (
                  <Zap className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#F5B731]" : ""}`} />
                ) : cfg.category === "rapid" ? (
                  <Timer className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#60A5FA]" : ""}`} />
                ) : (
                  <Clock className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#81B64C]" : ""}`} />
                )}
                <span>{cfg.label}</span>
                <span className="font-semibold text-[11px] opacity-80">{cfg.modeName}</span>
              </button>
            );
          })}
        </div>

        {/* Link Box & Status */}
        {creating ? (
          <div className="rounded-xl bg-[#201E1B] border border-[#3A3833] p-5 flex flex-col items-center justify-center gap-2 text-center">
            <Loader2 className="w-6 h-6 text-[#81B64C] animate-spin" />
            <span className="text-xs font-semibold text-[#D4D2CC]">
              Creating live room in database...
            </span>
          </div>
        ) : error ? (
          <div className="rounded-xl bg-[#4A2020]/60 border border-[#803737] p-4 text-center flex flex-col gap-2">
            <p className="text-xs font-semibold text-[#FFD0D0]">{error}</p>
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
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#BABABA]">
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
                  className="flex-1 px-3 py-2.5 rounded-lg bg-[#1A1815] border border-[#3F3D38] text-xs font-mono text-[#EAE8E3] focus:outline-none focus:border-[#81B64C]"
                />
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`shrink-0 px-3 py-2.5 rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                    copied
                      ? "bg-[#45753C] text-white"
                      : "bg-[#81B64C] hover:bg-[#95BB4A] text-white"
                  }`}
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copied ? "Copied!" : "Copy"}
                </button>
              </div>
            </div>

            {/* Live Waiting Indicator */}
            <div className="rounded-xl bg-[#201E1B] border border-[#3A3833] px-3.5 py-3 flex items-center justify-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#81B64C] opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#81B64C]" />
              </span>
              <span className="text-xs font-semibold text-[#E5E3DE]">
                Waiting for your friend to open the link...
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShare}
                className="btn-chess-primary py-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" /> Share Link
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="btn-chess-secondary py-2.5 rounded-lg text-xs font-bold cursor-pointer"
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
