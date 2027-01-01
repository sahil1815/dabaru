"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  UserMinus,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { getDistrictById } from "@/data/districts";
import { TIME_CONTROLS, TIME_CONTROL_IDS, type TimeControlId } from "@/lib/leaderboardStore";
import { extractRoomCode } from "@/lib/matchmaking";
import type {
  FriendEntry,
  FriendRequestEntry,
  FriendsListResponse,
} from "@/app/api/friends/route";

export type ChallengeModalTab = "friends" | "create" | "join";

interface ChallengeFriendModalProps {
  open: boolean;
  activeTab: ChallengeModalTab;
  creating: boolean;
  roomId: string | null;
  timeControl: TimeControlId;
  error: string | null;
  isRegistered: boolean;
  pendingFriendRequests?: number;
  onOpenAuth: () => void;
  onChallengeFriend: (friendUsername: string, tc: TimeControlId) => void;
  onFriendsChanged?: () => void;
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
  isRegistered,
  pendingFriendRequests = 0,
  onOpenAuth,
  onChallengeFriend,
  onFriendsChanged,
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

  // Friends tab state
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friends, setFriends] = useState<FriendEntry[]>([]);
  const [incoming, setIncoming] = useState<FriendRequestEntry[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequestEntry[]>([]);
  const [friendInput, setFriendInput] = useState("");
  const [friendSubmitting, setFriendSubmitting] = useState(false);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [friendSuccess, setFriendSuccess] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<Record<string, boolean>>({});

  const loadFriends = useCallback(async () => {
    if (!isRegistered) return;
    setFriendsLoading(true);
    setFriendError(null);
    try {
      const res = await fetch("/api/friends", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as FriendsListResponse | null;
      if (!res.ok || !data?.ok) {
        setFriendError(data?.error || "Could not load friends list.");
        return;
      }
      setFriends(data.friends ?? []);
      setIncoming(data.incoming ?? []);
      setOutgoing(data.outgoing ?? []);
    } catch {
      setFriendError("Network error while loading friends.");
    } finally {
      setFriendsLoading(false);
    }
  }, [isRegistered]);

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
      setFriendInput("");
      setFriendError(null);
      setFriendSuccess(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && activeTab === "friends" && isRegistered) {
      void loadFriends();
    }
  }, [open, activeTab, isRegistered, loadFriends]);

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

  const handleAddFriendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUsername = friendInput.trim();
    if (targetUsername.length < 3 || friendSubmitting) {
      setFriendError("Enter a username (at least 3 characters).");
      return;
    }
    setFriendSubmitting(true);
    setFriendError(null);
    setFriendSuccess(null);
    try {
      const res = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", targetUsername, source: "friends_modal" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        autoAccepted?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setFriendError(data.error || "Could not send friend request.");
        return;
      }
      setFriendInput("");
      setFriendSuccess(
        data.status === "accepted"
          ? `${targetUsername} is now in your friends list!`
          : `Friend request sent to ${targetUsername}.`
      );
      await loadFriends();
      onFriendsChanged?.();
    } catch {
      setFriendError("Network error while sending request.");
    } finally {
      setFriendSubmitting(false);
    }
  };

  const runFriendMutation = async (
    key: string,
    payload: Record<string, unknown>,
    successMsg?: string
  ) => {
    if (actionBusy[key]) return;
    setActionBusy((prev) => ({ ...prev, [key]: true }));
    setFriendError(null);
    setFriendSuccess(null);
    try {
      const res = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setFriendError(data.error || "Action failed. Please try again.");
        return;
      }
      if (successMsg) setFriendSuccess(successMsg);
      await loadFriends();
      onFriendsChanged?.();
    } catch {
      setFriendError("Network error. Please try again.");
    } finally {
      setActionBusy((prev) => ({ ...prev, [key]: false }));
    }
  };

  const effectiveIncomingCount = incoming.length > 0 ? incoming.length : pendingFriendRequests;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="challenge-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="w-[min(440px,calc(100vw-1.25rem))] rounded-2xl bg-[#123A31] text-white border border-white/[0.08] shadow-[0_28px_72px_rgba(0,0,0,0.82)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 pt-5 pb-3.5 bg-[#092019] border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 shrink-0 rounded-lg bg-[#35B57C]/15 border border-[#35B57C]/40 flex items-center justify-center">
            {activeTab === "friends" ? (
              <Users className="w-4 h-4 text-[#F9B233]" />
            ) : activeTab === "join" ? (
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
              {activeTab === "friends"
                ? "Challenge online friends or manage requests"
                : activeTab === "create"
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

      <div className="p-4 sm:p-5 flex flex-col gap-4 max-h-[calc(100dvh-7rem)] overflow-y-auto dabaru-scroll">
        {/* 3-Tab Segmented Switcher */}
        <div
          role="tablist"
          aria-label="Friend match mode"
          className="bg-[#092019] p-1 rounded-xl border border-white/[0.08] grid grid-cols-3 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "friends"}
            onClick={() => onTabChange("friends")}
            className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "friends"
                ? "bg-[#1B4A3F] text-white border border-[#F9B233]/50 shadow-sm"
                : "text-[#A9C2B4] hover:text-white border border-transparent"
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0 text-[#F9B233]" />
            <span>Friends</span>
            {effectiveIncomingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-[#F9B233] text-[#06251C] text-[10.5px] font-extrabold leading-none tabular-nums">
                {effectiveIncomingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "create"}
            onClick={() => onTabChange("create")}
            className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "create"
                ? "bg-[#1B4A3F] text-white border border-[#35B57C]/45 shadow-sm"
                : "text-[#A9C2B4] hover:text-white border border-transparent"
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>Share Link</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "join"}
            onClick={() => onTabChange("join")}
            className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "join"
                ? "bg-[#1B4A3F] text-white border border-[#35B57C]/45 shadow-sm"
                : "text-[#A9C2B4] hover:text-white border border-transparent"
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>Join Code</span>
          </button>
        </div>

        {activeTab === "friends" ? (
          !isRegistered ? (
            <div className="rounded-xl bg-[#092019] border border-white/[0.08] p-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-full mx-auto bg-[#F9B233]/16 border border-[#F9B233]/35 flex items-center justify-center text-[#F9B233]">
                <Users className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-white">Create a free account to add friends</h3>
                <p className="text-xs text-[#A9C2B4] leading-relaxed">
                  Keep your friend list, see who is online in real time, and challenge rivals in 1 click. Share Link and Join Code work for guests too!
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onCancel();
                  onOpenAuth();
                }}
                className="btn-chess-primary px-5 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer"
              >
                Create Free Account
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {/* Add friend by username */}
              <form onSubmit={handleAddFriendSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={friendInput}
                  onChange={(e) => {
                    setFriendInput(e.target.value);
                    if (friendError) setFriendError(null);
                    if (friendSuccess) setFriendSuccess(null);
                  }}
                  placeholder="Add friend by username..."
                  maxLength={22}
                  disabled={friendSubmitting}
                  className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#092019] border border-white/[0.12] focus:border-[#F9B233] text-xs text-white placeholder:text-[#8DAA9B] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={friendSubmitting || friendInput.trim().length < 3}
                  className="btn-chess-primary px-3.5 py-2 rounded-lg text-xs font-extrabold flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {friendSubmitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="w-3.5 h-3.5" />
                  )}
                  <span>Add</span>
                </button>
              </form>

              {friendError && (
                <div role="alert" className="rounded-lg bg-[#E8503A]/14 border border-[#E8503A]/35 px-3 py-2 text-xs font-semibold text-[#FCA5A5]">
                  {friendError}
                </div>
              )}
              {friendSuccess && (
                <div className="rounded-lg bg-[#35B57C]/14 border border-[#35B57C]/40 px-3 py-2 text-xs font-semibold text-[#7BE0AE]">
                  {friendSuccess}
                </div>
              )}

              {/* Compact Time Control Pills for direct challenges */}
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[11px] font-semibold text-[#A9C2B4] mr-1">Time:</span>
                {TIME_CONTROL_IDS.map((id) => {
                  const active = timeControl === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChangeTimeControl(id)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${
                        active
                          ? "bg-[#FBF3DF] border-[#FBF3DF] text-[#06251C]"
                          : "bg-[#092019] border-white/[0.1] text-[#A9C2B4] hover:text-white"
                      }`}
                    >
                      {TIME_CONTROLS[id].label}
                    </button>
                  );
                })}
              </div>

              {friendsLoading ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#A9C2B4]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#35B57C]" />
                  <span>Loading friends...</span>
                </div>
              ) : (
                <>
                  {/* Incoming Requests */}
                  {incoming.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#F9B233]">
                        Requests ({incoming.length})
                      </div>
                      <div className="space-y-1.5">
                        {incoming.map((r) => {
                          const z = getDistrictById(r.zillaId);
                          const accKey = `acc-${r.requestId}`;
                          const decKey = `dec-${r.requestId}`;
                          return (
                            <div
                              key={r.requestId}
                              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#092019] border border-[#F9B233]/40"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">{r.nickname}</div>
                                <div className="text-[11px] text-[#A9C2B4] truncate tabular-nums">
                                  {z.name} · {r.personalElo}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusy[accKey])}
                                  onClick={() =>
                                    void runFriendMutation(
                                      accKey,
                                      { action: "accept", requestId: r.requestId },
                                      `${r.nickname} added to your friends!`
                                    )
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-[#35B57C] hover:bg-[#4ADE80] text-[#06251C] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                                >
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusy[decKey])}
                                  onClick={() =>
                                    void runFriendMutation(decKey, {
                                      action: "decline",
                                      requestId: r.requestId,
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-[#1B4A3F] hover:bg-[#235749] border border-white/[0.12] text-[#E3E9D8] text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  Ignore
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Accepted Friends */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#A9C2B4]">
                      <span>Friends ({friends.length})</span>
                      {friends.some((f) => f.onlineStatus !== "offline") && (
                        <span className="text-[#7BE0AE] normal-case tracking-normal">
                          {friends.filter((f) => f.onlineStatus !== "offline").length} active now
                        </span>
                      )}
                    </div>
                    {friends.length === 0 ? (
                      <div className="rounded-xl bg-[#092019]/75 border border-white/[0.06] px-4 py-5 text-center text-xs text-[#A9C2B4] leading-relaxed">
                        No friends yet. Add a player by username above or tap <span className="font-semibold text-white">+ Add Friend</span> after a match or in <span className="font-semibold text-white">Top 50 Players</span>.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-[240px] overflow-y-auto dabaru-scroll pr-0.5">
                        {friends.map((f) => {
                          const z = getDistrictById(f.zillaId);
                          const rmKey = `rm-${f.publicId}`;
                          return (
                            <div
                              key={f.publicId}
                              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#092019] border border-white/[0.08]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {f.onlineStatus === "online" ? (
                                  <span className="relative flex h-2.5 w-2.5 shrink-0" title="Online">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#35B57C] opacity-70" />
                                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#35B57C]" />
                                  </span>
                                ) : f.onlineStatus === "playing" ? (
                                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#F9B233] shrink-0" title="In game" />
                                ) : (
                                  <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#567668] shrink-0" title="Offline" />
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-white truncate">{f.nickname}</div>
                                  <div className="text-[11px] text-[#A9C2B4] truncate tabular-nums">
                                    {z.name} · {f.personalElo}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {f.onlineStatus === "online" ? (
                                  <button
                                    type="button"
                                    onClick={() => onChallengeFriend(f.nickname, timeControl)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#1B4A3F] hover:bg-[#35B57C]/20 border border-[#35B57C]/45 text-[#7BE0AE] text-xs font-bold cursor-pointer"
                                  >
                                    Challenge
                                  </button>
                                ) : f.onlineStatus === "playing" ? (
                                  <span className="px-2 py-1 rounded-md bg-[#F9B233]/12 text-[#F9B233] text-[11px] font-semibold">
                                    In game
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[#8DAA9B] px-1.5">Offline</span>
                                )}
                                <button
                                  type="button"
                                  disabled={Boolean(actionBusy[rmKey])}
                                  onClick={() =>
                                    void runFriendMutation(rmKey, {
                                      action: "remove",
                                      targetUsername: f.nickname,
                                    })
                                  }
                                  title={`Remove ${f.nickname}`}
                                  aria-label={`Remove ${f.nickname}`}
                                  className="p-1.5 rounded-lg text-[#8DAA9B] hover:text-[#FCA5A5] hover:bg-[#E8503A]/12 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Outgoing Sent Requests */}
                  {outgoing.length > 0 && (
                    <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#8DAA9B]">
                        Sent ({outgoing.length})
                      </div>
                      <div className="space-y-1">
                        {outgoing.map((r) => {
                          const cKey = `can-${r.requestId}`;
                          return (
                            <div
                              key={r.requestId}
                              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#092019]/70 text-xs"
                            >
                              <span className="text-[#E3E9D8] truncate">{r.nickname}</span>
                              <button
                                type="button"
                                disabled={Boolean(actionBusy[cKey])}
                                onClick={() =>
                                  void runFriendMutation(cKey, {
                                    action: "cancel",
                                    requestId: r.requestId,
                                  })
                                }
                                className="text-[11px] font-semibold text-[#A9C2B4] hover:text-[#FCA5A5] cursor-pointer shrink-0"
                              >
                                Cancel
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )
        ) : activeTab === "create" ? (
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
              Ask your friend to tap <span className="font-semibold text-[#E3E9D8]">Share</span> and send you their Room Code.
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
