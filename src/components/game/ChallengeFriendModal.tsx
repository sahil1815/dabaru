"use client";

import React, { useEffect, useRef, useState } from "react";
import { safeCloseDialog, safeShowModal } from "@/lib/safeDialog";
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Share2,
  Timer,
  X,
  Zap,
} from "lucide-react";
import { TIME_CONTROLS, TIME_CONTROL_IDS, type TimeControlId } from "@/lib/leaderboardStore";
import { extractRoomCode } from "@/lib/matchmaking";

export type ChallengeModalTab = "create" | "join";

interface ChallengeFriendModalProps {
  open: boolean;
  activeTab: ChallengeModalTab;
  creating: boolean;
  roomId: string | null;
  timeControl: TimeControlId;
  error: string | null;
  onTabChange: (tab: ChallengeModalTab) => void;
  onChangeTimeControl: (tc: TimeControlId) => void;
  onCreateRoom: (tc: TimeControlId) => void;
  onJoinByCode: (rawCode: string) => Promise<string | null>;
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
  activeTab,
  creating,
  roomId,
  timeControl,
  error,
  onTabChange,
  onChangeTimeControl,
  onCreateRoom,
  onJoinByCode,
  onCancel,
}: ChallengeFriendModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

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
    if (!open) {
      setCopiedCode(false);
      setCopiedLink(false);
      setCodeInput("");
      setJoining(false);
      setJoinError(null);
    }
  }, [open]);

  useEffect(() => {
    setCopiedCode(false);
    setCopiedLink(false);
  }, [roomId]);

  useEffect(() => {
    if (open && activeTab === "join") {
      const t = window.setTimeout(() => {
        codeInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(t);
    }
  }, [open, activeTab]);

  const inviteUrl =
    typeof window !== "undefined" && roomId
      ? `${window.location.origin}${window.location.pathname}?challenge=${roomId}`
      : "";

  const parsedCode = extractRoomCode(codeInput);
  const looksLikeUrl = codeInput.includes("://") || codeInput.includes("?");

  const handleCopyCode = async () => {
    if (!roomId) return;
    const ok = await copyTextSafely(roomId);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2400);
    }
  };

  const handleCopyLink = async () => {
    if (!inviteUrl) return;
    const ok = await copyTextSafely(inviteUrl);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2600);
    }
  };

  const handleShare = async () => {
    if (!inviteUrl) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Dabaru 1v1 Chess Challenge!",
          text: `Accept my ${timeControl} chess challenge on Dabaru (দাবারু)! Room code: ${roomId}`,
          url: inviteUrl,
        });
        return;
      } catch {
        // user cancelled or unavailable -> fallback to copy
      }
    }
    await handleCopyLink();
  };

  const handleCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (joinError) setJoinError(null);
    if (!val.includes("://") && !val.includes("?")) {
      setCodeInput(val.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12));
    } else {
      setCodeInput(val);
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joining) return;
    if (parsedCode.length < 4) {
      setJoinError("Please enter a valid room code.");
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const errMsg = await onJoinByCode(codeInput);
      if (errMsg) {
        setJoinError(errMsg);
      }
    } catch {
      setJoinError("Could not join room right now. Please try again.");
    } finally {
      setJoining(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="challenge-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="w-[min(420px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-3.5 bg-[#092019] border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 shrink-0 rounded-lg bg-[#35B57C]/15 border border-[#35B57C]/40 flex items-center justify-center">
            {activeTab === "join" ? (
              <KeyRound className="w-4 h-4 text-[#35B57C]" />
            ) : (
              <Link2 className="w-4 h-4 text-[#35B57C]" />
            )}
          </div>
          <div className="min-w-0">
            <h2 id="challenge-modal-title" className="text-base font-bold text-white leading-tight truncate">
              Play with a Friend (1v1)
            </h2>
            <p className="text-xs text-[#A9C2B4] truncate">
              {activeTab === "create"
                ? "Share the room code or invite link"
                : "Enter your friend's room code to join"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Close friend challenge modal"
          className="p-1.5 rounded-lg text-[#A9C2B4] hover:text-white hover:bg-[#1B4A3F] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 flex flex-col gap-4">
        {/* Segmented Tab Switcher */}
        <div
          role="tablist"
          aria-label="Friend match mode"
          className="bg-[#092019] p-1 rounded-xl border border-white/[0.08] grid grid-cols-2 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "create"}
            onClick={() => onTabChange("create")}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === "create"
                ? "bg-[#1B4A3F] text-white border border-[#35B57C]/45 shadow-sm"
                : "text-[#A9C2B4] hover:text-white border border-transparent"
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>Create Room</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "join"}
            onClick={() => onTabChange("join")}
            className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === "join"
                ? "bg-[#1B4A3F] text-white border border-[#35B57C]/45 shadow-sm"
                : "text-[#A9C2B4] hover:text-white border border-transparent"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>Join by Code</span>
          </button>
        </div>

        {activeTab === "create" ? (
          <>
            {/* 2×3 Time Control Selector */}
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
                        ? "bg-[#35B57C]/15 border-[#35B57C] text-white"
                        : "bg-[#1B4A3F] border-white/[0.08] text-[#A9C2B4] hover:text-white"
                    } disabled:opacity-50`}
                  >
                    {cfg.category === "bullet" ? (
                      <Zap className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#F9B233]" : ""}`} />
                    ) : cfg.category === "rapid" ? (
                      <Timer className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#7BE0AE]" : ""}`} />
                    ) : (
                      <Clock className={`w-3.5 h-3.5 shrink-0 ${active ? "text-[#35B57C]" : ""}`} />
                    )}
                    <span>{cfg.label}</span>
                    <span className="font-semibold text-xs opacity-80">{cfg.modeName}</span>
                  </button>
                );
              })}
            </div>

            {/* Status / Room Code & Link */}
            {creating ? (
              <div className="rounded-xl bg-[#092019] border border-white/[0.08] p-5 flex flex-col items-center justify-center gap-2 text-center">
                <Loader2 className="w-6 h-6 text-[#35B57C] animate-spin" />
                <span className="text-xs font-semibold text-[#E3E9D8]">
                  Creating live room in database...
                </span>
              </div>
            ) : error ? (
              <div className="rounded-xl bg-[#E8503A]/12 border border-[#E8503A]/30 p-4 text-center flex flex-col gap-2">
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
                {/* Prominent Room Code Card */}
                <div className="rounded-xl bg-[#092019] border border-[#F9B233]/30 px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#A9C2B4]">
                      Room Code
                    </div>
                    <div className="text-2xl font-mono font-extrabold tracking-[0.22em] text-[#F9B233] leading-tight mt-0.5 select-all">
                      {roomId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className={`shrink-0 px-3 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                      copiedCode
                        ? "bg-[#16A34A] text-white"
                        : "bg-[#F9B233]/18 hover:bg-[#F9B233]/28 border border-[#F9B233]/40 text-[#F9B233]"
                    }`}
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? "Copied!" : "Copy Code"}
                  </button>
                </div>

                {/* Compact Invite Link Row */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold text-[#A9C2B4]">Invite Link</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={inviteUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Challenge invite link"
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#0C2A24] border border-white/[0.08] text-xs font-mono text-[#FBF3DF] focus:outline-none focus:border-[#35B57C]"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className={`shrink-0 px-3 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                        copiedLink
                          ? "bg-[#16A34A] text-white"
                          : "bg-[#35B57C] hover:bg-[#2DD469] text-[#06251C]"
                      }`}
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedLink ? "Copied!" : "Copy"}
                    </button>
                  </div>
                </div>

                {/* Live Waiting Indicator */}
                <div className="rounded-xl bg-[#092019] border border-white/[0.08] px-3.5 py-2.5 flex items-center justify-center gap-2.5">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#35B57C] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#35B57C]" />
                  </span>
                  <span className="text-xs font-semibold text-[#E3E9D8] text-center">
                    Waiting for your friend to enter the code or open the link...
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
          </>
        ) : (
          <form onSubmit={handleJoinSubmit} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="join-room-code-input" className="font-semibold text-[#E3E9D8]">
                  Room Code
                </label>
                <span className="text-[11px] text-[#A9C2B4]">6-character code or link</span>
              </div>
              <input
                ref={codeInputRef}
                id="join-room-code-input"
                type="text"
                value={codeInput}
                onChange={handleCodeChange}
                placeholder="XS32E2"
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                maxLength={120}
                disabled={joining}
                className="w-full px-4 py-3.5 rounded-xl bg-[#092019] border border-white/[0.12] focus:border-[#35B57C] text-center text-xl font-mono font-extrabold tracking-[0.22em] text-[#F9B233] placeholder:text-[#A9C2B4]/35 placeholder:tracking-[0.22em] focus:outline-none transition-colors disabled:opacity-60"
              />
              {looksLikeUrl && parsedCode.length >= 4 && (
                <div className="flex justify-center">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#35B57C]/15 border border-[#35B57C]/35 text-[11px] font-mono font-bold text-[#7BE0AE]">
                    Code: {parsedCode}
                  </span>
                </div>
              )}
            </div>

            {joinError && (
              <div
                role="alert"
                className="rounded-xl bg-[#E8503A]/12 border border-[#E8503A]/35 px-3.5 py-2.5 text-xs font-semibold text-[#FCA5A5] text-center"
              >
                {joinError}
              </div>
            )}

            <button
              type="submit"
              disabled={parsedCode.length < 4 || joining}
              className="btn-chess-primary w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {joining ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Joining room...
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" /> Join Room
                </>
              )}
            </button>

            <div className="rounded-xl bg-[#092019]/75 border border-white/[0.06] px-3.5 py-2.5 text-xs text-[#A9C2B4] text-center leading-relaxed">
              Ask your friend to tap <span className="font-semibold text-[#E3E9D8]">Challenge a Friend</span> and share their Room Code.
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
