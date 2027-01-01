"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Swords,
  TrendingUp,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";

type OnlineStatus = "online" | "playing" | "offline";

interface FriendsApiResponse {
  ok: boolean;
  error?: string;
  generatedAt: string;
  timezone: string;
  summary: {
    totalRequestsSent: number;
    requestsSentToday: number;
    requestsSent7d: number;
    uniqueSenders: number;
    uniqueReceivers: number;
    totalAccepted: number;
    acceptedToday: number;
    totalDeclined: number;
    declinedToday: number;
    totalCancelled: number;
    cancelledToday: number;
    totalRemoved: number;
    removedToday: number;
    totalBlocked: number;
    blockedToday: number;
    pendingNow: number;
    stalePending7d: number;
    oldestPendingAt: string | null;
    activeFriendships: number;
    activeBlocks: number;
    acceptanceRatePct: number;
    overallAcceptRatePct: number;
    rejectionRatePct: number;
    cancelRatePct: number;
    avgResponseSec: number | null;
    registeredUsers: number;
    playersWithFriends: number;
    socialAdoptionPct: number;
    avgFriendsPerConnected: number;
    onlineConnectedPlayers: number;
    bothOnlinePairs: number;
  };
  sources: {
    post_game: { count: number; sharePct: number };
    top_players: { count: number; sharePct: number };
    friends_modal: { count: number; sharePct: number };
    legacy: { count: number; sharePct: number };
    other: { count: number; sharePct: number };
    total: number;
  };
  directChallenges: {
    sent: number;
    sentToday: number;
    joined: number;
    joinedToday: number;
    dismissed: number;
    dismissedToday: number;
    joinRatePct: number;
    waitingNow: number;
    friendMatchesTotal: number;
    friendMatchesToday: number;
  };
  dailyTrend: Array<{
    date: string;
    label: string;
    sent: number;
    accepted: number;
    declined: number;
    cancelled: number;
    directChallenges: number;
  }>;
  mostConnected: Array<{
    playerId: string;
    nickname: string;
    zillaId: string;
    zillaName: string;
    personalElo: number;
    acceptedFriends: number;
    pendingIncoming: number;
    pendingOutgoing: number;
    directChallengesSent: number;
    onlineStatus: OnlineStatus;
  }>;
  requestWatchlist: Array<{
    playerId: string;
    nickname: string;
    zillaId: string;
    zillaName: string;
    sent: number;
    accepted: number;
    declined: number;
    cancelled: number;
    pendingNow: number;
    blocksReceived: number;
    acceptRatePct: number;
    flagged: boolean;
  }>;
  events: Array<{
    id: number;
    eventType: string;
    actorId: string;
    actorName: string;
    actorZilla: string | null;
    targetId: string;
    targetName: string;
    targetZilla: string | null;
    source: string | null;
    roomId: string | null;
    timeControl: string | null;
    createdAt: string;
  }>;
  eventsPagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  relationships: Array<{
    id: number;
    status: "pending" | "accepted" | "blocked";
    requesterId: string;
    requesterName: string;
    requesterZilla: string | null;
    requesterElo: number;
    requesterOnline: OnlineStatus;
    addresseeId: string;
    addresseeName: string;
    addresseeZilla: string | null;
    addresseeElo: number;
    addresseeOnline: OnlineStatus;
    createdAt: string;
    updatedAt: string;
  }>;
  relationshipsPagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

interface AdminFriendsPanelProps {
  refreshKey: number;
  onUnauthorized: () => void;
  onInspectUser?: (nickname: string) => void;
  onSummaryChange?: (summary: {
    totalRequestsSent: number;
    activeFriendships: number;
    pendingNow: number;
  }) => void;
}

const EVENT_FILTERS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All Events" },
  { key: "request_sent", label: "Sent" },
  { key: "request_accepted", label: "Accepted" },
  { key: "request_declined", label: "Declined" },
  { key: "request_cancelled", label: "Cancelled" },
  { key: "friend_removed", label: "Removed" },
  { key: "player_blocked", label: "Blocked" },
  { key: "direct_challenges", label: "Direct Challenges" },
];

const REL_FILTERS: Array<{ key: string; label: string }> = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "accepted", label: "Accepted" },
  { key: "blocked", label: "Blocked" },
];

function fmtNum(n: number): string {
  return n.toLocaleString("en-US");
}

function timeAgo(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function formatDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.round(sec / 60)}m`;
  if (sec < 86400) return `${(sec / 3600).toFixed(1)}h`;
  return `${(sec / 86400).toFixed(1)}d`;
}

function getEventBadge(eventType: string): { label: string; className: string } {
  switch (eventType) {
    case "request_sent":
      return {
        label: "Request Sent",
        className: "bg-[#60A5FA]/15 border-[#60A5FA]/35 text-[#93C5FD]",
      };
    case "request_accepted":
      return {
        label: "Accepted",
        className: "bg-[#35B57C]/20 border-[#35B57C]/40 text-[#7BE0AE]",
      };
    case "request_declined":
      return {
        label: "Declined",
        className: "bg-[#E8503A]/15 border-[#E8503A]/40 text-[#FCA5A5]",
      };
    case "request_cancelled":
      return {
        label: "Cancelled",
        className: "bg-[#F9B233]/15 border-[#F9B233]/35 text-[#FDE39C]",
      };
    case "friend_removed":
      return {
        label: "Unfriended",
        className: "bg-white/[0.08] border-white/[0.14] text-[#E3E9D8]",
      };
    case "player_blocked":
      return {
        label: "Blocked",
        className: "bg-[#E8503A]/25 border-[#E8503A]/55 text-[#FECACA]",
      };
    case "direct_challenge_sent":
      return {
        label: "Challenge Sent",
        className: "bg-[#C084FC]/18 border-[#C084FC]/40 text-[#E9D5FF]",
      };
    case "direct_challenge_joined":
      return {
        label: "Challenge Joined",
        className: "bg-[#35B57C]/18 border-[#35B57C]/40 text-[#86EFAC]",
      };
    case "direct_challenge_dismissed":
      return {
        label: "Challenge Dismissed",
        className: "bg-white/[0.08] border-white/[0.14] text-[#A9C2B4]",
      };
    default:
      return {
        label: eventType,
        className: "bg-white/[0.08] border-white/[0.14] text-[#A9C2B4]",
      };
  }
}

function getSourceLabel(source: string | null): string {
  switch (source) {
    case "post_game":
      return "Post-Game";
    case "top_players":
      return "Top 50";
    case "friends_modal":
      return "Friends Modal";
    case "auto_mutual":
      return "Auto-Mutual";
    case "friends_tab":
      return "Friends Tab";
    case "direct_invite":
      return "Direct Invite";
    case "legacy":
      return "Legacy";
    case "other":
      return "Other";
    default:
      return "—";
  }
}

function OnlineDot({ status }: { status: OnlineStatus }) {
  if (status === "playing") {
    return (
      <span
        className="w-2 h-2 rounded-full bg-[#F9B233] shrink-0"
        title="Playing now"
      />
    );
  }
  if (status === "online") {
    return (
      <span
        className="w-2 h-2 rounded-full bg-[#35B57C] shrink-0"
        title="Online now"
      />
    );
  }
  return (
    <span
      className="w-2 h-2 rounded-full bg-[#5C776E] shrink-0"
      title="Offline"
    />
  );
}

export function AdminFriendsPanel({
  refreshKey,
  onUnauthorized,
  onInspectUser,
  onSummaryChange,
}: AdminFriendsPanelProps) {
  const [data, setData] = useState<FriendsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [view, setView] = useState<"events" | "relationships">("events");
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === debouncedSearch) return;
    const id = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(id);
  }, [search, debouncedSearch]);

  const loadFriends = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        view,
        type: typeFilter,
        q: debouncedSearch,
        page: String(page),
      });
      const res = await fetch(`/api/admin/friends?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = (await res.json().catch(() => ({}))) as Partial<FriendsApiResponse>;
      if (!res.ok || !json.ok || !json.summary) {
        setError(json.error || "Failed to load friends analytics.");
        return;
      }
      const typed = json as FriendsApiResponse;
      setData(typed);
      onSummaryChange?.({
        totalRequestsSent: typed.summary.totalRequestsSent,
        activeFriendships: typed.summary.activeFriendships,
        pendingNow: typed.summary.pendingNow,
      });
    } catch {
      setError("Network error while loading friends analytics.");
    } finally {
      setLoading(false);
    }
  }, [view, typeFilter, debouncedSearch, page, onUnauthorized, onSummaryChange]);

  useEffect(() => {
    void loadFriends();
  }, [loadFriends, refreshKey]);

  const handleViewChange = (next: "events" | "relationships") => {
    if (next === view) return;
    setView(next);
    setTypeFilter("all");
    setPage(1);
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl bg-[#123A31] border border-[#2C6152] py-16 flex items-center justify-center gap-2 text-sm text-[#E3E9D8]">
        <Loader2 className="w-5 h-5 animate-spin text-[#35B57C]" />
        Loading friends &amp; social analytics…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl bg-[#E8503A]/15 border border-[#E8503A]/40 p-5 text-xs text-[#FCA5A5] flex items-center justify-between gap-3 flex-wrap">
        <span className="font-semibold">{error}</span>
        <button
          type="button"
          onClick={() => void loadFriends()}
          className="px-3 py-1.5 rounded-lg bg-[#092019] hover:bg-[#1B4A3F] border border-[#E8503A]/40 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { summary, sources, directChallenges, dailyTrend, mostConnected, requestWatchlist } = data;
  const funnelTotal =
    summary.totalAccepted + summary.pendingNow + summary.totalDeclined + summary.totalCancelled;
  const funnelPct = (n: number) =>
    funnelTotal > 0 ? Math.round((n / funnelTotal) * 1000) / 10 : 0;

  const maxTrend = Math.max(
    1,
    ...dailyTrend.map((d) =>
      Math.max(d.sent, d.accepted + d.declined + d.cancelled, d.directChallenges)
    )
  );
  const inspectedDay =
    selectedDate !== null
      ? dailyTrend.find((d) => d.date === selectedDate) ?? dailyTrend[dailyTrend.length - 1]
      : dailyTrend[dailyTrend.length - 1];

  const sourceRows = [
    { key: "post_game", label: "Post-Game Modal", bar: "bg-[#35B57C]", data: sources.post_game },
    { key: "top_players", label: "Top 50 Rankings", bar: "bg-[#F9B233]", data: sources.top_players },
    { key: "friends_modal", label: "Friends Modal", bar: "bg-[#60A5FA]", data: sources.friends_modal },
    { key: "legacy", label: "Legacy / Earlier", bar: "bg-[#A9C2B4]", data: sources.legacy },
    ...(sources.other.count > 0
      ? [{ key: "other", label: "Other", bar: "bg-[#C084FC]", data: sources.other }]
      : []),
  ];

  const activeFilters = view === "events" ? EVENT_FILTERS : REL_FILTERS;
  const pagination = view === "events" ? data.eventsPagination : data.relationshipsPagination;

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl bg-[#E8503A]/15 border border-[#E8503A]/40 px-4 py-2.5 text-xs text-[#FCA5A5] flex items-center justify-between gap-2">
          <span className="font-semibold">{error}</span>
          <button
            type="button"
            onClick={() => void loadFriends()}
            className="underline font-bold text-white cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* 1. 6-Card Hero KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
            <span>Requests Sent</span>
            <UserPlus className="w-3.5 h-3.5 text-[#60A5FA]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#60A5FA] mt-1">
            {fmtNum(summary.totalRequestsSent)}
          </div>
          <div className="text-xs text-[#A9C2B4] mt-1">
            +{fmtNum(summary.requestsSentToday)} today · {fmtNum(summary.requestsSent7d)} 7d ·{" "}
            {fmtNum(summary.uniqueSenders)} senders
          </div>
        </div>

        <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
            <span>Accepted</span>
            <UserCheck className="w-3.5 h-3.5 text-[#35B57C]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#35B57C] mt-1">
            {fmtNum(summary.totalAccepted)}
          </div>
          <div className="text-xs text-[#A9C2B4] mt-1">
            {summary.acceptanceRatePct}% rate · {fmtNum(summary.activeFriendships)} pairs active
          </div>
        </div>

        <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
            <span>Pending Now</span>
            <Clock className="w-3.5 h-3.5 text-[#F9B233]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F9B233] mt-1">
            {fmtNum(summary.pendingNow)}
          </div>
          <div className="text-xs text-[#A9C2B4] mt-1">
            {fmtNum(summary.stalePending7d)} &gt;7d old
            {summary.oldestPendingAt ? ` · oldest ${timeAgo(summary.oldestPendingAt)}` : ""}
          </div>
        </div>

        <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
            <span>Rejected / Cancel</span>
            <XCircle className="w-3.5 h-3.5 text-[#E8503A]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#FCA5A5] mt-1">
            {fmtNum(summary.totalDeclined)}
          </div>
          <div className="text-xs text-[#A9C2B4] mt-1">
            {summary.rejectionRatePct}% rej · {fmtNum(summary.totalCancelled)} cancelled
          </div>
        </div>

        <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
            <span>Removed / Block</span>
            <UserMinus className="w-3.5 h-3.5 text-[#E3E9D8]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {fmtNum(summary.totalRemoved)}
            <span className="text-base text-[#FCA5A5]"> / {fmtNum(summary.totalBlocked)}</span>
          </div>
          <div className="text-xs text-[#A9C2B4] mt-1">
            {fmtNum(summary.activeBlocks)} active blocks
          </div>
        </div>

        <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
            <span>Social Adoption</span>
            <Users className="w-3.5 h-3.5 text-[#C084FC]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#C084FC] mt-1">
            {fmtNum(summary.playersWithFriends)}
          </div>
          <div className="text-xs text-[#A9C2B4] mt-1">
            {summary.socialAdoptionPct}% of reg · {summary.avgFriendsPerConnected} avg ·{" "}
            {fmtNum(summary.bothOnlinePairs)} pairs live
          </div>
        </div>
      </div>

      {/* 2. Request Outcome Funnel & Response Speed */}
      <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#35B57C]" />
            Friend Request Outcome Funnel
          </h2>
          <div className="flex items-center gap-3 text-xs text-[#A9C2B4] font-mono">
            <span>
              Overall Accept: <strong className="text-[#7BE0AE]">{summary.overallAcceptRatePct}%</strong>
            </span>
            <span>
              Avg Accept Speed:{" "}
              <strong className="text-[#F9B233]">{formatDuration(summary.avgResponseSec)}</strong>
            </span>
          </div>
        </div>

        <div className="h-4 w-full rounded-full bg-[#092019] overflow-hidden flex border border-[#2C6152]">
          {funnelTotal > 0 ? (
            <>
              {summary.totalAccepted > 0 && (
                <div
                  style={{ width: `${funnelPct(summary.totalAccepted)}%` }}
                  className="bg-[#35B57C] h-full"
                  title={`Accepted: ${summary.totalAccepted} (${funnelPct(summary.totalAccepted)}%)`}
                />
              )}
              {summary.pendingNow > 0 && (
                <div
                  style={{ width: `${funnelPct(summary.pendingNow)}%` }}
                  className="bg-[#F9B233] h-full"
                  title={`Pending: ${summary.pendingNow} (${funnelPct(summary.pendingNow)}%)`}
                />
              )}
              {summary.totalDeclined > 0 && (
                <div
                  style={{ width: `${funnelPct(summary.totalDeclined)}%` }}
                  className="bg-[#E8503A] h-full"
                  title={`Declined: ${summary.totalDeclined} (${funnelPct(summary.totalDeclined)}%)`}
                />
              )}
              {summary.totalCancelled > 0 && (
                <div
                  style={{ width: `${funnelPct(summary.totalCancelled)}%` }}
                  className="bg-[#64748B] h-full"
                  title={`Cancelled: ${summary.totalCancelled} (${funnelPct(summary.totalCancelled)}%)`}
                />
              )}
            </>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[11px] text-[#A9C2B4]">
              No friend requests recorded yet
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg bg-[#092019] border border-[#2C6152] px-3 py-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[#E3E9D8]">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#35B57C]" /> Accepted
            </span>
            <span className="font-mono font-bold text-[#7BE0AE]">
              {fmtNum(summary.totalAccepted)} ({funnelPct(summary.totalAccepted)}%)
            </span>
          </div>
          <div className="rounded-lg bg-[#092019] border border-[#2C6152] px-3 py-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[#E3E9D8]">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F9B233]" /> Pending
            </span>
            <span className="font-mono font-bold text-[#F9B233]">
              {fmtNum(summary.pendingNow)} ({funnelPct(summary.pendingNow)}%)
            </span>
          </div>
          <div className="rounded-lg bg-[#092019] border border-[#2C6152] px-3 py-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[#E3E9D8]">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#E8503A]" /> Declined
            </span>
            <span className="font-mono font-bold text-[#FCA5A5]">
              {fmtNum(summary.totalDeclined)} ({funnelPct(summary.totalDeclined)}%)
            </span>
          </div>
          <div className="rounded-lg bg-[#092019] border border-[#2C6152] px-3 py-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[#E3E9D8]">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#64748B]" /> Cancelled
            </span>
            <span className="font-mono font-bold text-[#CBD5E1]">
              {fmtNum(summary.totalCancelled)} ({funnelPct(summary.totalCancelled)}%)
            </span>
          </div>
        </div>
      </section>

      {/* 3. 2-Column Mid Row: Request Sources + Direct Challenges */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#60A5FA]" />
              Where Requests Come From
            </h3>
            <span className="text-xs font-mono text-[#A9C2B4]">
              {fmtNum(sources.total)} total
            </span>
          </div>
          <div className="space-y-2.5">
            {sourceRows.map((row) => (
              <div key={row.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#E3E9D8]">{row.label}</span>
                  <span className="font-mono text-[#A9C2B4]">
                    <strong className="text-white">{fmtNum(row.data.count)}</strong> · {row.data.sharePct}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#092019] overflow-hidden">
                  <div
                    style={{ width: `${row.data.count > 0 ? Math.max(3, row.data.sharePct) : 0}%` }}
                    className={`h-full rounded-full ${row.bar}`}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#2C6152] flex items-center justify-between text-[11px] text-[#A9C2B4]">
            <span>Unique receivers: <strong className="text-white">{fmtNum(summary.uniqueReceivers)}</strong></span>
            <span>Online connected players: <strong className="text-[#7BE0AE]">{fmtNum(summary.onlineConnectedPlayers)}</strong></span>
          </div>
        </section>

        <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Swords className="w-4 h-4 text-[#C084FC]" />
              Direct Challenges vs Friend Games
            </h3>
            <span className="text-xs font-mono text-[#7BE0AE]">
              {directChallenges.waitingNow > 0 ? `${directChallenges.waitingNow} waiting live` : "0 waiting live"}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
              <div className="text-[11px] font-bold text-[#E3E9D8]">Direct Sent</div>
              <div className="font-mono text-xl font-black text-[#C084FC] mt-0.5">
                {fmtNum(directChallenges.sent)}
              </div>
              <div className="text-[11px] text-[#A9C2B4]">+{fmtNum(directChallenges.sentToday)} today</div>
            </div>
            <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
              <div className="text-[11px] font-bold text-[#E3E9D8]">Direct Joined</div>
              <div className="font-mono text-xl font-black text-[#35B57C] mt-0.5">
                {fmtNum(directChallenges.joined)}
              </div>
              <div className="text-[11px] text-[#A9C2B4]">
                {directChallenges.joinRatePct}% join rate
              </div>
            </div>
            <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3 col-span-2 sm:col-span-1">
              <div className="text-[11px] font-bold text-[#E3E9D8]">Dismissed</div>
              <div className="font-mono text-xl font-black text-[#FCA5A5] mt-0.5">
                {fmtNum(directChallenges.dismissed)}
              </div>
              <div className="text-[11px] text-[#A9C2B4]">+{fmtNum(directChallenges.dismissedToday)} today</div>
            </div>
          </div>
          <div className="rounded-lg bg-[#092019] border border-[#F9B233]/30 px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#FDE39C]">Total Friend Mode Matches</span>
            <span className="font-mono font-bold text-[#F9B233]">
              {fmtNum(directChallenges.friendMatchesTotal)}{" "}
              <span className="text-[#A9C2B4] font-normal">
                (+{fmtNum(directChallenges.friendMatchesToday)} today)
              </span>
            </span>
          </div>
        </section>
      </div>

      {/* 4. 7-Day Daily Trend (BST) */}
      <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#F9B233]" />
            7-Day Social Activity Trend (BST)
          </h3>
          {inspectedDay && (
            <div className="flex items-center gap-3 text-[11px] font-mono text-[#A9C2B4] flex-wrap">
              <span className="text-white font-bold">{inspectedDay.date}</span>
              <span className="text-[#60A5FA]">Sent {inspectedDay.sent}</span>
              <span className="text-[#7BE0AE]">Acc {inspectedDay.accepted}</span>
              <span className="text-[#FCA5A5]">Dec {inspectedDay.declined}</span>
              <span className="text-[#CBD5E1]">Cxl {inspectedDay.cancelled}</span>
              <span className="text-[#C084FC]">Chal {inspectedDay.directChallenges}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-7 gap-2 items-end h-36 pt-2">
          {dailyTrend.map((d) => {
            const isActive = inspectedDay?.date === d.date;
            const sentH = d.sent > 0 ? Math.max(6, Math.round((d.sent / maxTrend) * 100)) : 0;
            const outTotal = d.accepted + d.declined + d.cancelled;
            const outH = outTotal > 0 ? Math.max(6, Math.round((outTotal / maxTrend) * 100)) : 0;
            const dcH =
              d.directChallenges > 0
                ? Math.max(6, Math.round((d.directChallenges / maxTrend) * 100))
                : 0;
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => setSelectedDate(d.date)}
                onMouseEnter={() => setSelectedDate(d.date)}
                className={`h-full flex flex-col justify-end items-center gap-1.5 rounded-lg p-1.5 transition-colors cursor-pointer ${
                  isActive ? "bg-[#092019] ring-1 ring-[#F9B233]/50" : "hover:bg-[#092019]/60"
                }`}
              >
                <div className="w-full flex-1 flex items-end justify-center gap-1">
                  <div
                    className="w-2.5 sm:w-3.5 rounded-t bg-[#60A5FA]"
                    style={{ height: `${sentH}%` }}
                    title={`Sent: ${d.sent}`}
                  />
                  <div
                    className="w-2.5 sm:w-3.5 rounded-t overflow-hidden flex flex-col justify-end"
                    style={{ height: `${outH}%` }}
                    title={`Accepted: ${d.accepted}, Declined: ${d.declined}, Cancelled: ${d.cancelled}`}
                  >
                    {d.cancelled > 0 && (
                      <div
                        className="w-full bg-[#64748B]"
                        style={{ height: `${(d.cancelled / outTotal) * 100}%` }}
                      />
                    )}
                    {d.declined > 0 && (
                      <div
                        className="w-full bg-[#E8503A]"
                        style={{ height: `${(d.declined / outTotal) * 100}%` }}
                      />
                    )}
                    {d.accepted > 0 && (
                      <div
                        className="w-full bg-[#35B57C]"
                        style={{ height: `${(d.accepted / outTotal) * 100}%` }}
                      />
                    )}
                  </div>
                  <div
                    className="w-2 sm:w-2.5 rounded-t bg-[#C084FC]"
                    style={{ height: `${dcH}%` }}
                    title={`Direct challenges: ${d.directChallenges}`}
                  />
                </div>
                <span className="text-[11px] font-mono text-[#A9C2B4]">{d.label}</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-4 text-[11px] text-[#A9C2B4] flex-wrap pt-1 border-t border-[#2C6152]">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#60A5FA]" /> Sent</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#35B57C]" /> Accepted</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#E8503A]" /> Declined</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#64748B]" /> Cancelled</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#C084FC]" /> Direct Challenges</span>
        </div>
      </section>

      {/* 5. 2-Column People Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl bg-[#123A31] border border-[#2C6152] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2C6152] flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-[#35B57C]" />
              Most Connected Players (Top 10)
            </h3>
            <span className="text-[11px] text-[#A9C2B4]">Accepted · In / Out</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#092019] text-[#A9C2B4] border-b border-[#2C6152]">
                <tr>
                  <th className="py-2 px-3 text-left font-bold">Player</th>
                  <th className="py-2 px-2 text-right font-bold">ELO</th>
                  <th className="py-2 px-2 text-right font-bold">Friends</th>
                  <th className="py-2 px-2 text-right font-bold">In/Out</th>
                  <th className="py-2 px-3 text-right font-bold">Chal</th>
                </tr>
              </thead>
              <tbody>
                {mostConnected.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#A9C2B4]">
                      No friendships yet.
                    </td>
                  </tr>
                ) : (
                  mostConnected.map((p) => (
                    <tr
                      key={p.playerId}
                      className="border-b border-[#0C2A24] last:border-b-0 hover:bg-[#1B4A3F]/50"
                    >
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <OnlineDot status={p.onlineStatus} />
                          <div className="min-w-0">
                            {onInspectUser ? (
                              <button
                                type="button"
                                onClick={() => onInspectUser(p.nickname)}
                                className="font-bold text-white hover:text-[#F9B233] cursor-pointer truncate block"
                              >
                                {p.nickname}
                              </button>
                            ) : (
                              <span className="font-bold text-white truncate block">{p.nickname}</span>
                            )}
                            <span className="text-[11px] text-[#A9C2B4]">{p.zillaName}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#E3E9D8]">{p.personalElo}</td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-[#7BE0AE]">
                        {p.acceptedFriends}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#F9B233]">
                        {p.pendingIncoming}/{p.pendingOutgoing}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[#C084FC]">
                        {p.directChallengesSent}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl bg-[#123A31] border border-[#2C6152] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2C6152] flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#F9B233]" />
              Top Requesters &amp; Safety Watchlist
            </h3>
            <span className="text-[11px] text-[#A9C2B4]">Spam / Block signals</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#092019] text-[#A9C2B4] border-b border-[#2C6152]">
                <tr>
                  <th className="py-2 px-3 text-left font-bold">Player</th>
                  <th className="py-2 px-2 text-right font-bold">Sent</th>
                  <th className="py-2 px-2 text-right font-bold">Acc / Dec</th>
                  <th className="py-2 px-2 text-right font-bold">Pend</th>
                  <th className="py-2 px-3 text-right font-bold">Blocks</th>
                </tr>
              </thead>
              <tbody>
                {requestWatchlist.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#A9C2B4]">
                      No request senders recorded yet.
                    </td>
                  </tr>
                ) : (
                  requestWatchlist.map((w) => (
                    <tr
                      key={w.playerId}
                      className={`border-b border-[#0C2A24] last:border-b-0 ${
                        w.flagged ? "bg-[#E8503A]/10 hover:bg-[#E8503A]/15" : "hover:bg-[#1B4A3F]/50"
                      }`}
                    >
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {onInspectUser ? (
                            <button
                              type="button"
                              onClick={() => onInspectUser(w.nickname)}
                              className="font-bold text-white hover:text-[#F9B233] cursor-pointer"
                            >
                              {w.nickname}
                            </button>
                          ) : (
                            <span className="font-bold text-white">{w.nickname}</span>
                          )}
                          {w.flagged && (
                            <span className="px-1.5 py-0.5 rounded bg-[#E8503A]/25 border border-[#E8503A]/50 text-[#FCA5A5] text-[10px] font-black uppercase">
                              Watch
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#A9C2B4]">
                          {w.zillaName} · {w.acceptRatePct}% acc
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-[#60A5FA]">{w.sent}</td>
                      <td className="py-2 px-2 text-right font-mono whitespace-nowrap">
                        <span className="text-[#7BE0AE]">{w.accepted}</span>
                        <span className="text-[#5C776E]"> / </span>
                        <span className="text-[#FCA5A5]">{w.declined}</span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#F9B233]">{w.pendingNow}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#FCA5A5]">
                        {w.blocksReceived}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* 6. Filterable Explorer: Activity Log vs Live Relationships */}
      <section className="rounded-xl bg-[#123A31] border border-[#2C6152] overflow-hidden">
        <div className="p-4 border-b border-[#2C6152] space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex rounded-lg bg-[#092019] border border-[#2C6152] p-0.5">
              <button
                type="button"
                onClick={() => handleViewChange("events")}
                className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                  view === "events" ? "bg-[#35B57C] text-white" : "text-[#E3E9D8] hover:text-white"
                }`}
              >
                Activity Log ({fmtNum(data.eventsPagination.total)})
              </button>
              <button
                type="button"
                onClick={() => handleViewChange("relationships")}
                className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                  view === "relationships" ? "bg-[#35B57C] text-white" : "text-[#E3E9D8] hover:text-white"
                }`}
              >
                Live Relationships ({fmtNum(data.relationshipsPagination.total)})
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#A9C2B4] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={view === "events" ? "Search player or room code…" : "Search player name…"}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#092019] border border-[#2C6152] text-xs text-white placeholder:text-[#7F9E92] focus:outline-none focus:border-[#35B57C]"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {activeFilters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setTypeFilter(f.key);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-bold border cursor-pointer transition-colors ${
                  typeFilter === f.key
                    ? "bg-[#F9B233] border-[#F9B233] text-[#0C2A24]"
                    : "bg-[#092019] border-[#2C6152] text-[#E3E9D8] hover:bg-[#1B4A3F]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {view === "events" ? (
            <table className="w-full text-xs">
              <thead className="bg-[#092019] text-[#A9C2B4] border-b border-[#2C6152]">
                <tr>
                  <th className="py-2.5 px-3 text-left font-bold">Event</th>
                  <th className="py-2.5 px-2 text-left font-bold">Actor</th>
                  <th className="py-2.5 px-2 text-left font-bold">Target</th>
                  <th className="py-2.5 px-2 text-left font-bold">Source / Room</th>
                  <th className="py-2.5 px-3 text-right font-bold">Time</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#A9C2B4]">
                      <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#35B57C]" />
                      Loading events…
                    </td>
                  </tr>
                ) : data.events.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#A9C2B4]">
                      No friend events match this filter.
                    </td>
                  </tr>
                ) : (
                  data.events.map((ev) => {
                    const badge = getEventBadge(ev.eventType);
                    return (
                      <tr
                        key={ev.id}
                        className="border-b border-[#0C2A24] last:border-b-0 hover:bg-[#1B4A3F]/45"
                      >
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-bold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <span className="font-bold text-white">{ev.actorName}</span>
                          {ev.actorZilla && (
                            <span className="ml-1 text-[#A9C2B4]">({ev.actorZilla})</span>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <span className="text-[#E3E9D8]">{ev.targetName}</span>
                          {ev.targetZilla && (
                            <span className="ml-1 text-[#A9C2B4]">({ev.targetZilla})</span>
                          )}
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px] text-[#A9C2B4] whitespace-nowrap">
                          {getSourceLabel(ev.source)}
                          {ev.roomId && (
                            <span className="ml-1.5 text-[#C084FC]">
                              {ev.roomId}
                              {ev.timeControl ? ` · ${ev.timeControl}` : ""}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#A9C2B4] whitespace-nowrap">
                          {timeAgo(ev.createdAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-[#092019] text-[#A9C2B4] border-b border-[#2C6152]">
                <tr>
                  <th className="py-2.5 px-3 text-left font-bold">Status</th>
                  <th className="py-2.5 px-2 text-left font-bold">Requester</th>
                  <th className="py-2.5 px-2 text-left font-bold">Addressee</th>
                  <th className="py-2.5 px-2 text-right font-bold">Created</th>
                  <th className="py-2.5 px-3 text-right font-bold">Updated</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#A9C2B4]">
                      <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-[#35B57C]" />
                      Loading relationships…
                    </td>
                  </tr>
                ) : data.relationships.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#A9C2B4]">
                      No relationships match this filter.
                    </td>
                  </tr>
                ) : (
                  data.relationships.map((rel) => (
                    <tr
                      key={rel.id}
                      className="border-b border-[#0C2A24] last:border-b-0 hover:bg-[#1B4A3F]/45"
                    >
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-bold uppercase ${
                            rel.status === "accepted"
                              ? "bg-[#35B57C]/20 border-[#35B57C]/40 text-[#7BE0AE]"
                              : rel.status === "pending"
                                ? "bg-[#F9B233]/18 border-[#F9B233]/40 text-[#FDE39C]"
                                : "bg-[#E8503A]/20 border-[#E8503A]/45 text-[#FCA5A5]"
                          }`}
                        >
                          {rel.status}
                        </span>
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-1.5">
                          <OnlineDot status={rel.requesterOnline} />
                          <span className="font-bold text-white">{rel.requesterName}</span>
                          {rel.requesterZilla && (
                            <span className="text-[#A9C2B4]">({rel.requesterZilla})</span>
                          )}
                          <span className="font-mono text-[11px] text-[#7F9E92]">
                            {rel.requesterElo}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center gap-1.5">
                          <OnlineDot status={rel.addresseeOnline} />
                          <span className="text-[#E3E9D8] font-semibold">{rel.addresseeName}</span>
                          {rel.addresseeZilla && (
                            <span className="text-[#A9C2B4]">({rel.addresseeZilla})</span>
                          )}
                          <span className="font-mono text-[11px] text-[#7F9E92]">
                            {rel.addresseeElo}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#A9C2B4] whitespace-nowrap">
                        {timeAgo(rel.createdAt)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[#A9C2B4] whitespace-nowrap">
                        {timeAgo(rel.updatedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-4 py-3 border-t border-[#2C6152] flex items-center justify-between gap-2 flex-wrap text-xs text-[#A9C2B4]">
          <span className="font-mono">
            {pagination.total === 0
              ? "Showing 0 of 0"
              : `Showing ${fmtNum((pagination.page - 1) * pagination.pageSize + 1)}–${fmtNum(
                  Math.min(pagination.page * pagination.pageSize, pagination.total)
                )} of ${fmtNum(pagination.total)}`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] disabled:opacity-45 disabled:cursor-not-allowed border border-[#2C6152] text-[#E3E9D8] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <span className="px-2 font-mono text-[#E3E9D8]">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="px-2.5 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] disabled:opacity-45 disabled:cursor-not-allowed border border-[#2C6152] text-[#E3E9D8] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
