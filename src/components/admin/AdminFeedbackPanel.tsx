"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bug,
  CheckCircle2,
  Eye,
  Heart,
  Lightbulb,
  Loader2,
  MessageCircle,
  MessageSquareText,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from "lucide-react";

type FeedbackStatus = "new" | "read" | "resolved";
type FeedbackCategory = "suggestion" | "bug" | "praise" | "other";

interface FeedbackItem {
  id: number;
  playerId: string | null;
  playerName: string;
  zillaId: string | null;
  zillaName: string | null;
  isRegistered: boolean;
  category: FeedbackCategory;
  rating: number | null;
  message: string;
  source: "auto_prompt" | "corner_button";
  matchesPlayed: number;
  status: FeedbackStatus;
  adminNote: string | null;
  resolvedAt: string | null;
  userNotifiedAt: string | null;
  pageContext: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface FeedbackSummary {
  total: number;
  unread: number;
  read: number;
  resolved: number;
  today: number;
  avgRating: number | null;
  ratedCount: number;
  fromAutoPrompt: number;
  fromCornerButton: number;
  byCategory: Record<FeedbackCategory, number>;
}

interface AdminFeedbackPanelProps {
  refreshKey: number;
  onSummaryChange: (counts: { total: number; unread: number }) => void;
  onUnauthorized: () => void;
}

const CATEGORY_META: Record<
  FeedbackCategory,
  { label: string; icon: React.ComponentType<{ className?: string }>; badgeCls: string }
> = {
  suggestion: {
    label: "Idea / Advice",
    icon: Lightbulb,
    badgeCls: "bg-[#F5B731]/15 border-[#F5B731]/35 text-[#FDE68A]",
  },
  bug: {
    label: "Bug",
    icon: Bug,
    badgeCls: "bg-[#E02828]/16 border-[#E02828]/40 text-[#FCA5A5]",
  },
  praise: {
    label: "Love it",
    icon: Heart,
    badgeCls: "bg-[#81B64C]/18 border-[#81B64C]/40 text-[#B8E16F]",
  },
  other: {
    label: "Other",
    icon: MessageCircle,
    badgeCls: "bg-[#60A5FA]/15 border-[#60A5FA]/35 text-[#93C5FD]",
  },
};

const STATUS_META: Record<FeedbackStatus, { label: string; badgeCls: string }> = {
  new: {
    label: "New",
    badgeCls: "bg-[#F5B731]/20 border-[#F5B731]/45 text-[#FDE68A]",
  },
  read: {
    label: "Read",
    badgeCls: "bg-[#383531] border-[#4A4741] text-[#D4D2CC]",
  },
  resolved: {
    label: "Resolved",
    badgeCls: "bg-[#81B64C]/18 border-[#81B64C]/40 text-[#9AE05E]",
  },
};

function timeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatBstTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Dhaka",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}

export function AdminFeedbackPanel({
  refreshKey,
  onSummaryChange,
  onUnauthorized,
}: AdminFeedbackPanelProps) {
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [summary, setSummary] = useState<FeedbackSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | FeedbackStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | FeedbackCategory>("all");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [resolvingId, setResolvingId] = useState<number | null>(null);
  const [resolveNote, setResolveNote] = useState("");

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/feedback", { cache: "no-store" });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        summary?: FeedbackSummary;
        items?: FeedbackItem[];
      };
      if (!res.ok || !json.ok || !json.summary || !Array.isArray(json.items)) {
        setError(json.error || "Failed to load feedback inbox.");
        return;
      }
      setItems(json.items);
      setSummary(json.summary);
      onSummaryChange({ total: json.summary.total, unread: json.summary.unread });
    } catch {
      setError("Network error while loading feedback.");
    } finally {
      setLoading(false);
    }
  }, [onSummaryChange, onUnauthorized]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback, refreshKey]);

  const handleUpdateStatus = async (
    id: number,
    status: FeedbackStatus,
    adminNote?: string | null
  ) => {
    setBusyId(id);
    setError(null);
    try {
      const payload: { id: number; status: FeedbackStatus; adminNote?: string | null } = {
        id,
        status,
      };
      if (status === "resolved") {
        payload.adminNote = adminNote ?? null;
      }
      const res = await fetch("/api/admin/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error || "Failed to update feedback status.");
        return;
      }
      if (status === "resolved") {
        setResolvingId(null);
        setResolveNote("");
      }
      await loadFeedback();
    } catch {
      setError("Network error while updating feedback status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!summary || summary.unread === 0) return;
    setMarkingAll(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllRead: true }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error || "Failed to mark feedback as read.");
        return;
      }
      await loadFeedback();
    } catch {
      setError("Network error while updating feedback.");
    } finally {
      setMarkingAll(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      window.setTimeout(() => setConfirmDeleteId((curr) => (curr === id ? null : curr)), 3500);
      return;
    }
    setConfirmDeleteId(null);
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch("/api/admin/feedback", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error || "Failed to delete feedback.");
        return;
      }
      await loadFeedback();
    } catch {
      setError("Network error while deleting feedback.");
    } finally {
      setBusyId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.message.toLowerCase().includes(q) ||
        item.playerName.toLowerCase().includes(q) ||
        (item.zillaName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [items, statusFilter, categoryFilter, search]);

  return (
    <div className="space-y-4">
      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Total Messages</span>
            <MessageSquareText className="w-3.5 h-3.5 text-[#81B64C]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {summary?.total ?? 0}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            <strong className="text-[#9AE05E]">+{summary?.today ?? 0}</strong> received today
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Unread</span>
            <span
              className={`w-2 h-2 rounded-full ${
                (summary?.unread ?? 0) > 0 ? "bg-[#F5B731] animate-pulse" : "bg-[#5C5953]"
              }`}
            />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F5B731] mt-1">
            {summary?.unread ?? 0}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            {summary?.read ?? 0} read · {summary?.resolved ?? 0} resolved
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Avg Rating</span>
            <Star className="w-3.5 h-3.5 text-[#F5B731] fill-[#F5B731]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {summary?.avgRating !== null && summary?.avgRating !== undefined
              ? `${summary.avgRating.toFixed(1)}`
              : "—"}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            from {summary?.ratedCount ?? 0} rated submission{summary?.ratedCount === 1 ? "" : "s"}
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Source Split</span>
            <Lightbulb className="w-3.5 h-3.5 text-[#60A5FA]" />
          </div>
          <div className="font-mono text-xl sm:text-2xl font-black text-white mt-1.5">
            {summary?.fromAutoPrompt ?? 0}
            <span className="text-sm font-bold text-[#6E6B66] mx-1.5">/</span>
            {summary?.fromCornerButton ?? 0}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            1st-match prompt · Corner btn
          </div>
        </div>
      </div>

      {/* Filters & Messages Container */}
      <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
          <div className="relative flex-1 min-w-[210px] max-w-[360px]">
            <Search className="w-3.5 h-3.5 text-[#9B9892] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search message, username, or Zilla..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#1A1815] border border-[#3A3833] text-xs text-white focus:outline-none focus:border-[#81B64C]"
            />
          </div>

          <button
            type="button"
            disabled={markingAll || !summary || summary.unread === 0}
            onClick={handleMarkAllRead}
            className="px-3 py-1.5 rounded-lg bg-[#201E1B] hover:bg-[#33302C] disabled:opacity-45 disabled:cursor-not-allowed border border-[#3A3833] text-[11px] font-bold text-[#E5E3DE] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {markingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5 text-[#81B64C]" />}
            Mark All Read
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          {/* Status filter */}
          <div className="flex items-center gap-1 flex-wrap">
            {(["all", "new", "read", "resolved"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold capitalize cursor-pointer transition-colors ${
                  statusFilter === st
                    ? st === "new"
                      ? "bg-[#F5B731] text-[#1A1815]"
                      : "bg-[#81B64C] text-white"
                    : "bg-[#201E1B] text-[#BABABA] hover:text-white"
                }`}
              >
                {st === "all"
                  ? `All (${summary?.total ?? 0})`
                  : st === "new"
                    ? `Unread (${summary?.unread ?? 0})`
                    : st === "read"
                      ? `Read (${summary?.read ?? 0})`
                      : `Resolved (${summary?.resolved ?? 0})`}
              </button>
            ))}
          </div>

          {/* Category filter */}
          <div className="flex items-center gap-1 flex-wrap">
            {(["all", "suggestion", "bug", "praise", "other"] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors ${
                  categoryFilter === cat
                    ? "bg-[#383531] border-[#6E6B66] text-white"
                    : "bg-transparent border-[#3A3833] text-[#9B9892] hover:text-white"
                }`}
              >
                {cat === "all" ? "All Topics" : CATEGORY_META[cat].label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-[#E02828]/15 border border-[#E02828]/40 px-3 py-2 text-xs text-[#FCA5A5]">
            {error}
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="py-12 flex items-center justify-center text-[#9B9892]">
            <Loader2 className="w-5 h-5 animate-spin text-[#81B64C]" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center space-y-1.5 rounded-lg bg-[#201E1B] border border-[#34322D]">
            <MessageSquareText className="w-6 h-6 text-[#6E6B66] mx-auto" />
            <p className="text-sm font-bold text-[#D4D2CC]">
              {items.length === 0 ? "No feedback messages yet" : "No messages match this filter"}
            </p>
            <p className="text-xs text-[#9B9892]">
              {items.length === 0
                ? "New players will see the feedback prompt automatically after their first match."
                : "Try clearing your search or switching filters."}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((item) => {
              const cat = CATEGORY_META[item.category];
              const CatIcon = cat.icon;
              const st = STATUS_META[item.status];
              const isBusy = busyId === item.id;
              const isDeleting = confirmDeleteId === item.id;

              return (
                <article
                  key={item.id}
                  className={`rounded-xl bg-[#201E1B] border p-4 space-y-2.5 transition-colors ${
                    item.status === "new" ? "border-[#F5B731]/40" : "border-[#34322D]"
                  }`}
                >
                  {/* Top metadata row */}
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="font-bold text-sm text-white">{item.playerName}</span>
                      {item.isRegistered ? (
                        <span className="px-1.5 py-0.5 rounded bg-[#81B64C]/20 text-[#9AE05E] text-[10px] font-bold">
                          Account
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-[#383531] text-[#BABABA] text-[10px] font-semibold">
                          Guest
                        </span>
                      )}
                      {item.zillaName && (
                        <span className="text-xs font-semibold text-[#F5B731]">{item.zillaName}</span>
                      )}
                      <span className="text-[11px] font-mono text-[#9B9892]">
                        {item.matchesPlayed} match{item.matchesPlayed === 1 ? "" : "es"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${cat.badgeCls}`}
                      >
                        <CatIcon className="w-3 h-3" />
                        {cat.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#2B2926] border border-[#3F3D38] text-[10px] font-semibold text-[#BABABA]">
                        {item.source === "auto_prompt" ? "After 1st Match" : "Corner Button"}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${st.badgeCls}`}
                      >
                        {st.label}
                      </span>
                    </div>
                  </div>

                  {/* Optional Star Rating */}
                  {item.rating !== null && (
                    <div className="flex items-center gap-0.5" aria-label={`Rated ${item.rating} out of 5`}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-3.5 h-3.5 ${
                            s <= item.rating!
                              ? "text-[#F5B731] fill-[#F5B731]"
                              : "text-[#4A4741]"
                          }`}
                        />
                      ))}
                      <span className="ml-1.5 font-mono text-[11px] font-bold text-[#F5B731]">
                        {item.rating}/5
                      </span>
                    </div>
                  )}

                  {/* Message Body */}
                  <p className="font-bangla text-sm text-[#F1F0EC] leading-relaxed whitespace-pre-wrap break-words bg-[#181614] border border-[#2F2D29] rounded-lg px-3.5 py-2.5">
                    {item.message}
                  </p>

                  {/* Admin reply shown to player when resolved */}
                  {item.status === "resolved" && item.adminNote && (
                    <div className="rounded-lg bg-[#16271C] border border-[#81B64C]/35 px-3.5 py-2 text-xs text-[#D9F99D] space-y-0.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#9AE05E]">
                        Your note to player
                      </div>
                      <p className="font-bangla whitespace-pre-wrap break-words text-[#ECFCCB]">
                        {item.adminNote}
                      </p>
                    </div>
                  )}

                  {/* Inline Resolve & Notify panel */}
                  {resolvingId === item.id && (
                    <div className="rounded-lg bg-[#1A241D] border border-[#81B64C]/45 p-3 space-y-2.5">
                      <label
                        htmlFor={`resolve-note-${item.id}`}
                        className="block text-[11px] font-bold text-[#B8E16F]"
                      >
                        Notify player on next visit (optional message)
                      </label>
                      <input
                        id={`resolve-note-${item.id}`}
                        type="text"
                        maxLength={500}
                        autoFocus
                        value={resolveNote}
                        onChange={(e) => setResolveNote(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !isBusy) {
                            e.preventDefault();
                            void handleUpdateStatus(item.id, "resolved", resolveNote.trim() || null);
                          } else if (e.key === "Escape") {
                            setResolvingId(null);
                            setResolveNote("");
                          }
                        }}
                        placeholder='Optional reply shown to the player (e.g. "Fixed! Added ±100 ELO matchmaking")'
                        className="font-bangla w-full px-3 py-2 rounded-lg bg-[#111512] border border-[#3E4F42] text-xs text-white placeholder:text-[#7E8C80] focus:outline-none focus:border-[#81B64C]"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingId(null);
                            setResolveNote("");
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-[#262421] hover:bg-[#35322E] border border-[#3F3D38] text-[11px] font-semibold text-[#BABABA] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateStatus(item.id, "resolved", resolveNote.trim() || null)
                          }
                          className="px-3 py-1.5 rounded-md bg-[#81B64C] hover:bg-[#93C95D] disabled:opacity-50 text-[11px] font-extrabold text-[#111A09] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" />
                          )}
                          Confirm Resolve &amp; Notify
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-[#9B9892]">
                      <span>
                        {timeAgo(item.createdAt)} · {formatBstTimestamp(item.createdAt)} BST
                        {item.pageContext && (
                          <span className="ml-2 text-[#6E6B66]">({item.pageContext})</span>
                        )}
                      </span>
                      {item.status === "resolved" && (
                        item.userNotifiedAt ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#81B64C]/18 border border-[#81B64C]/40 text-[#9AE05E] font-sans text-[10px] font-bold">
                            Player saw it · {timeAgo(item.userNotifiedAt)}
                          </span>
                        ) : item.playerId ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#F5B731]/16 border border-[#F5B731]/35 text-[#FDE68A] font-sans text-[10px] font-bold">
                            Will notify on next visit
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-[#383531] border border-[#4A4741] text-[#9B9892] font-sans text-[10px] font-semibold">
                            No player ID
                          </span>
                        )
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {item.status === "new" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(item.id, "read")}
                          className="px-2.5 py-1 rounded-md bg-[#2B2926] hover:bg-[#3A3833] border border-[#45423C] text-[11px] font-bold text-[#E5E3DE] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Eye className="w-3 h-3 text-[#BABABA]" /> Mark Read
                        </button>
                      )}
                      {item.status !== "resolved" ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (resolvingId === item.id) {
                              setResolvingId(null);
                              setResolveNote("");
                            } else {
                              setResolvingId(item.id);
                              setResolveNote(item.adminNote || "");
                            }
                          }}
                          className="px-2.5 py-1 rounded-md bg-[#81B64C]/18 hover:bg-[#81B64C]/28 border border-[#81B64C]/40 text-[11px] font-bold text-[#B8E16F] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Resolve
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(item.id, "new")}
                          className="px-2.5 py-1 rounded-md bg-[#2B2926] hover:bg-[#3A3833] border border-[#45423C] text-[11px] font-bold text-[#BABABA] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" /> Reopen
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDelete(item.id)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 transition-colors ${
                          isDeleting
                            ? "bg-[#C92A2A] border-[#E03131] text-white"
                            : "bg-[#4A2020]/60 hover:bg-[#612929] border-[#723333] text-[#FFD0D0]"
                        }`}
                      >
                        <Trash2 className="w-3 h-3" />
                        {isDeleting ? "Confirm?" : "Delete"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
