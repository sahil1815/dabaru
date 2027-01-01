"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  Hourglass,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageSquareText,
  Microscope,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Shuffle,
  Swords,
  Timer,
  Trash2,
  TrendingUp,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { TIME_CONTROL_IDS, type TimeControlId } from "@/lib/timeControls";
import { AdminFeedbackPanel } from "./AdminFeedbackPanel";
import { AdminReportsPanel } from "./AdminReportsPanel";
import { AdminAnalysisPanel } from "./AdminAnalysisPanel";
import { AdminFriendsPanel } from "./AdminFriendsPanel";

interface OutcomeCounters {
  checkmate: number;
  resign: number;
  timeout: number;
  draw: number;
  other: number;
}

interface TimeControlStat {
  id: TimeControlId;
  label: string;
  modeName: string;
  matches: number;
  matchesToday: number;
  humanMatches: number;
  queueMatches: number;
  friendMatches: number;
  aiMatches: number;
  playSeconds: number;
  avgMoves: number;
  sharePct: number;
}

interface RecentMatchItem {
  id: number;
  roomId: string | null;
  matchMode: "ai" | "queue" | "friend";
  playerName: string;
  playerZilla: string;
  opponentName: string;
  opponentZilla: string | null;
  isAI: boolean;
  timeControl: string;
  outcome: string;
  reason: string;
  movesCount: number;
  personalDelta: number;
  zillaDelta: number;
  createdAt: string;
}

interface AdminOverview {
  generatedAt: string;
  timezone: string;
  feedbackSummary?: {
    total: number;
    unread: number;
  };
  analysisSummary?: {
    totalWithSample: number;
    realAnalyses: number;
    analysesToday: number;
    uniqueAnalysts: number;
    ingameAnalyses: number;
    ingamePostGame: number;
    ingameHistory: number;
    importedAnalyses: number;
    importedToday: number;
    chesscomAnalyses: number;
    otherImportedAnalyses: number;
    sampleAnalyses: number;
    totalPlatformMatches: number;
    combinedGamesTotal: number;
    combinedGamesToday: number;
    ingameReviewRatePct: number;
  };
  friendsSummary?: {
    totalRequestsSent: number;
    requestsSentToday: number;
    totalAccepted: number;
    totalDeclined: number;
    totalCancelled: number;
    totalRemoved: number;
    totalBlocked: number;
    pendingNow: number;
    activeFriendships: number;
    activeBlocks: number;
    playersWithFriends: number;
    socialAdoptionPct: number;
    acceptanceRatePct: number;
    directChallengesSent: number;
    directChallengesJoined: number;
  };
  live: {
    onlineNow: number;
    playingNow: number;
    searchingNow: number;
    lobbyNow: number;
    activeLiveRooms: number;
    activeQueueRooms: number;
    activeFriendRooms: number;
    waitingFriendRooms: number;
  };
  usersSummary: {
    totalUsers: number;
    registeredUsers: number;
    guestUsers: number;
    usersPlayedAtLeastOne: number;
    newUsersToday: number;
  };
  engagement: {
    activeLast1h: number;
    activeLast24h: number;
    activeLast7d: number;
    playedAtLeastOne: number;
    played3Plus: number;
    played10Plus: number;
    avgMatchesPerPlayer: number;
    activationPct: number;
    registeredPct: number;
    avgElo: number;
    avgAiRating: number;
  };
  playtime: {
    totalPlaySeconds: number;
    todayPlaySeconds: number;
    totalMoves: number;
    avgDurationSec: number;
  };
  matchesSummary: {
    totalMatches: number;
    matchesToday: number;
    humanMatches: number;
    friendMatches: number;
    queueMatches: number;
    aiMatches: number;
    bulletMatches: number;
    blitzMatches: number;
    rapidMatches: number;
    avgMoves: number;
    outcomes: OutcomeCounters;
    outcomeStats: Array<{
      key: keyof OutcomeCounters;
      count: number;
      sharePct: number;
      avgMoves: number;
    }>;
    districtsActivated: number;
  };
  byTimeControl: Record<TimeControlId, TimeControlStat>;
  matchModes: {
    friend: {
      matches: number;
      matchesToday: number;
      uniquePlayers: number;
      playSeconds: number;
      avgMoves: number;
      sharePct: number;
      pvpSharePct: number;
      outcomes: OutcomeCounters;
      roomsCreated: number;
      roomsCreatedToday: number;
      roomsJoined: number;
      roomsJoinedToday: number;
      roomsCompleted: number;
      roomsCancelled: number;
      joinRatePct: number;
      activePlayingRooms: number;
      waitingRooms: number;
    };
    randomHuman: {
      matches: number;
      matchesToday: number;
      uniquePlayers: number;
      playSeconds: number;
      avgMoves: number;
      sharePct: number;
      pvpSharePct: number;
      outcomes: OutcomeCounters;
      activePlayingRooms: number;
    };
    ai: {
      matches: number;
      matchesToday: number;
      uniquePlayers: number;
      playSeconds: number;
      avgMoves: number;
      sharePct: number;
      humanWins: number;
      humanLosses: number;
      humanDraws: number;
      humanWinRate: number;
      avgAiRating: number;
      outcomes: OutcomeCounters;
    };
    randomTotal: {
      matches: number;
      matchesToday: number;
      uniquePlayers: number;
      playSeconds: number;
      sharePct: number;
    };
  };
  pvpVsAi: {
    human: {
      matches: number;
      matchesToday: number;
      playSeconds: number;
      avgMoves: number;
      sharePct: number;
      outcomes: OutcomeCounters;
    };
    ai: {
      matches: number;
      matchesToday: number;
      playSeconds: number;
      avgMoves: number;
      sharePct: number;
      humanWins: number;
      humanLosses: number;
      humanDraws: number;
      humanWinRate: number;
      avgAiRating: number;
      outcomes: OutcomeCounters;
    };
  };
  peak: {
    peakHour: { hour: number; label: string; matches: number; humanMatches: number; queueMatches: number; friendMatches: number; aiMatches: number; playSeconds: number } | null;
    topPeakHours: Array<{ hour: number; label: string; matches: number; humanMatches: number; queueMatches: number; friendMatches: number; aiMatches: number; playSeconds: number }>;
    peakDay: { dayIdx: number; day: string; matches: number; playSeconds: number } | null;
    hourlyActivity: Array<{
      hour: number;
      label: string;
      matches: number;
      humanMatches: number;
      queueMatches: number;
      friendMatches: number;
      aiMatches: number;
      playSeconds: number;
    }>;
    timeOfDayBuckets: Array<{
      key: string;
      label: string;
      range: string;
      matches: number;
      playSeconds: number;
      sharePct: number;
    }>;
    weekdayActivity: Array<{ dayIdx: number; day: string; matches: number; playSeconds: number }>;
    dailyTrend: Array<{ date: string; label: string; matches: number; friendMatches: number; queueMatches: number; aiMatches: number; newUsers: number; playSeconds: number }>;
  };
  districts: {
    topActiveZillas: Array<{
      id: string;
      name: string;
      division: string;
      code: string;
      elo: number;
      totalGames: number;
      winRate: number;
      wins: number;
      losses: number;
      draws: number;
      online: number;
      playersCount: number;
      playSeconds: number;
      humanGames: number;
      aiGames: number;
    }>;
    topEloZillas: Array<{
      id: string;
      name: string;
      division: string;
      code: string;
      elo: number;
      totalGames: number;
      winRate: number;
      wins: number;
      losses: number;
      draws: number;
      online: number;
      playersCount: number;
      playSeconds: number;
    }>;
  };
  divisions: Array<{
    name: string;
    districtsCount: number;
    activeDistricts: number;
    totalGames: number;
    totalPlayers: number;
    playSeconds: number;
    avgElo: number;
  }>;
  unactivatedZillas: Array<{
    id: string;
    name: string;
    division: string;
    playersCount: number;
  }>;
  topPlayers: Array<{
    id: string;
    nickname: string;
    isRegistered: boolean;
    zillaId: string;
    zillaName: string;
    personalElo: number;
    aiRating: number;
    wins: number;
    losses: number;
    draws: number;
    totalGames: number;
    friendGames: number;
    randomHumanGames: number;
    aiGames: number;
    winStreak: number;
    bestStreak: number;
  }>;
  users: Array<{
    id: string;
    nickname: string;
    email: string | null;
    isRegistered: boolean;
    zillaId: string;
    zillaName: string;
    personalElo: number;
    wins: number;
    losses: number;
    draws: number;
    friendGames: number;
    randomHumanGames: number;
    aiGames: number;
    winStreak: number;
    bestStreak: number;
    online: boolean;
    activity: string | null;
    createdAt: string;
    lastSeen: string;
  }>;
  recentMatches: RecentMatchItem[];
  recentFriendMatches: RecentMatchItem[];
  recentQueueMatches: RecentMatchItem[];
}

type AdminUserItem = AdminOverview["users"][number];
type AdminUserFilter = "all" | "registered" | "guest" | "played" | "friend" | "online";
type AdminUserSort = "last_seen" | "games" | "elo" | "newest";
const ADMIN_PAGE_SIZE = 50;

function timeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatPlaytime(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe >= 3600) {
    const hrs = safe / 3600;
    return `${hrs >= 100 ? Math.round(hrs) : hrs.toFixed(1)} hrs`;
  }
  if (safe >= 60) {
    return `${Math.round(safe / 60)}m`;
  }
  return `${safe}s`;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

const TC_STYLES: Record<
  TimeControlId,
  { accentText: string; barBg: string; borderHover: string; badgeBg: string }
> = {
  "1+0": {
    accentText: "text-[#F9B233]",
    barBg: "bg-[#F9B233]",
    borderHover: "border-[#F9B233]/35",
    badgeBg: "bg-[#F9B233]/15 text-[#F9B233]",
  },
  "2+1": {
    accentText: "text-[#FB923C]",
    barBg: "bg-[#FB923C]",
    borderHover: "border-[#FB923C]/35",
    badgeBg: "bg-[#FB923C]/15 text-[#FDBA74]",
  },
  "3+0": {
    accentText: "text-[#35B57C]",
    barBg: "bg-[#35B57C]",
    borderHover: "border-[#35B57C]/35",
    badgeBg: "bg-[#35B57C]/18 text-[#7BE0AE]",
  },
  "3+2": {
    accentText: "text-[#A3E635]",
    barBg: "bg-[#A3E635]",
    borderHover: "border-[#A3E635]/35",
    badgeBg: "bg-[#A3E635]/15 text-[#BEF264]",
  },
  "5+0": {
    accentText: "text-[#34D399]",
    barBg: "bg-[#34D399]",
    borderHover: "border-[#34D399]/35",
    badgeBg: "bg-[#34D399]/16 text-[#6EE7B7]",
  },
  "10+0": {
    accentText: "text-[#60A5FA]",
    barBg: "bg-[#60A5FA]",
    borderHover: "border-[#60A5FA]/35",
    badgeBg: "bg-[#60A5FA]/16 text-[#93C5FD]",
  },
};

const OUTCOME_META: Record<keyof OutcomeCounters, { label: string; color: string; bar: string }> = {
  checkmate: { label: "Checkmates", color: "text-[#7BE0AE]", bar: "bg-[#35B57C]" },
  timeout: { label: "Timeouts", color: "text-[#F9B233]", bar: "bg-[#F9B233]" },
  resign: { label: "Resigns", color: "text-[#FF8585]", bar: "bg-[#E05A5A]" },
  draw: { label: "Draws", color: "text-[#E3E9D8]", bar: "bg-[#A9C2B4]" },
  other: { label: "Other", color: "text-[#A9C2B4]", bar: "bg-[#5C5953]" },
};

function pliesToMoves(plies: number): number {
  return Math.round((plies / 2) * 10) / 10;
}

export function AdminDashboard() {
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [userFilter, setUserFilter] = useState<AdminUserFilter>("all");
  const [userSearch, setUserSearch] = useState("");
  const [debouncedUserSearch, setDebouncedUserSearch] = useState("");
  const [usersSort, setUsersSort] = useState<AdminUserSort>("last_seen");
  const [usersPage, setUsersPage] = useState(1);
  const [usersList, setUsersList] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  const [matchModeFilter, setMatchModeFilter] = useState<"all" | "friend" | "queue" | "ai">("all");
  const [matchSearch, setMatchSearch] = useState("");
  const [debouncedMatchSearch, setDebouncedMatchSearch] = useState("");
  const [matchesPage, setMatchesPage] = useState(1);
  const [matchesList, setMatchesList] = useState<RecentMatchItem[]>([]);
  const [matchesTotal, setMatchesTotal] = useState(0);
  const [matchesTotalPages, setMatchesTotalPages] = useState(1);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"overview" | "users" | "matches" | "friends" | "analysis" | "feedback" | "reports">("overview");
  const [analysisRealTotal, setAnalysisRealTotal] = useState<number | null>(null);
  const [friendsCounts, setFriendsCounts] = useState<{
    totalRequestsSent: number;
    activeFriendships: number;
    pendingNow: number;
  }>({ totalRequestsSent: 0, activeFriendships: 0, pendingNow: 0 });
  const [reportCounts, setReportCounts] = useState<{ total: number; open: number }>({
    total: 0,
    open: 0,
  });
  const [feedbackCounts, setFeedbackCounts] = useState<{ total: number; unread: number }>({
    total: 0,
    unread: 0,
  });
  const [feedbackRefreshKey, setFeedbackRefreshKey] = useState(0);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const checkSession = useCallback(async () => {
    setSessionError(null);
    try {
      const res = await fetch("/api/admin/session", { cache: "no-store" });
      if (!res.ok && res.status !== 401) {
        setSessionError("Failed to verify admin session. Please check your connection and retry.");
        return;
      }
      const s = (await res.json()) as { configured?: boolean; authenticated?: boolean };
      setConfigured(Boolean(s.configured));
      setAuthenticated(Boolean(s.authenticated));
    } catch {
      setSessionError("Failed to verify admin session. Please check your connection and retry.");
    } finally {
      setChecking(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setOverviewError(null);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const json = (await res.json().catch(() => ({}))) as Partial<AdminOverview> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setOverviewError(json.error || "Failed to load admin overview.");
        return;
      }
      setData(json as AdminOverview);
      if (json.feedbackSummary) {
        setFeedbackCounts(json.feedbackSummary);
      }
      if (json.analysisSummary) {
        setAnalysisRealTotal(json.analysisSummary.realAnalyses);
      }
      if (json.friendsSummary) {
        setFriendsCounts({
          totalRequestsSent: json.friendsSummary.totalRequestsSent,
          activeFriendships: json.friendsSummary.activeFriendships,
          pendingNow: json.friendsSummary.pendingNow,
        });
      }
    } catch {
      setOverviewError("Network error while loading admin overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleFeedbackUnauthorized = useCallback(() => {
    setAuthenticated(false);
  }, []);

  const handleFeedbackSummaryChange = useCallback(
    (next: { total: number; unread: number }) => {
      setFeedbackCounts((prev) =>
        prev.total !== next.total || prev.unread !== next.unread ? next : prev
      );
    },
    []
  );

  const handleReportCountsChange = useCallback(
    (next: { total: number; open: number }) => {
      setReportCounts((prev) =>
        prev.total !== next.total || prev.open !== next.open
          ? { total: next.total, open: next.open }
          : prev
      );
    },
    []
  );

  const handleAnalysisSummaryChange = useCallback((realTotal: number) => {
    setAnalysisRealTotal((prev) => (prev !== realTotal ? realTotal : prev));
  }, []);

  const handleFriendsSummaryChange = useCallback(
    (next: { totalRequestsSent: number; activeFriendships: number; pendingNow: number }) => {
      setFriendsCounts((prev) =>
        prev.totalRequestsSent !== next.totalRequestsSent ||
        prev.activeFriendships !== next.activeFriendships ||
        prev.pendingNow !== next.pendingNow
          ? next
          : prev
      );
    },
    []
  );

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (!authenticated) return;
    loadOverview();
    fetch("/api/admin/reports?status=open", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; counts?: { total: number; open: number } } | null) => {
        if (j?.ok && j.counts) {
          setReportCounts({ total: j.counts.total, open: j.counts.open });
        }
      })
      .catch(() => {});
  }, [authenticated, loadOverview]);

  useEffect(() => {
    if (!authenticated || !autoRefresh || activeTab !== "overview") return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        loadOverview();
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [authenticated, autoRefresh, activeTab, loadOverview]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setLoginError(json.error || "Invalid password");
        return;
      }
      setPassword("");
      setAuthenticated(true);
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setData(null);
  };

  const handleResetDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMessage(null);
    setResetting(true);
    try {
      const res = await fetch("/api/admin/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: resetConfirmText.trim(),
          password: resetPassword,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        districtsReset?: number;
      };
      if (!res.ok || !json.ok) {
        setResetMessage({
          type: "error",
          text: json.error || "Database reset failed.",
        });
        return;
      }
      setResetConfirmText("");
      setResetPassword("");
      setResetMessage({
        type: "ok",
        text: `Database reset complete. All ${json.districtsReset ?? 64} districts restored to 1200 ELO (0 matches, 0 players).`,
      });
      await loadOverview();
    } catch {
      setResetMessage({ type: "error", text: "Network error while resetting database." });
    } finally {
      setResetting(false);
    }
  };

  useEffect(() => {
    const trimmed = userSearch.trim();
    if (trimmed === debouncedUserSearch) return;
    const id = window.setTimeout(() => {
      setDebouncedUserSearch(trimmed);
      setUsersPage(1);
    }, 250);
    return () => window.clearTimeout(id);
  }, [userSearch, debouncedUserSearch]);

  useEffect(() => {
    const trimmed = matchSearch.trim();
    if (trimmed === debouncedMatchSearch) return;
    const id = window.setTimeout(() => {
      setDebouncedMatchSearch(trimmed);
      setMatchesPage(1);
    }, 250);
    return () => window.clearTimeout(id);
  }, [matchSearch, debouncedMatchSearch]);

  useEffect(() => {
    if (!authenticated || activeTab !== "users") return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      q: debouncedUserSearch,
      filter: userFilter,
      sort: usersSort,
      page: String(usersPage),
      limit: String(ADMIN_PAGE_SIZE),
    });
    setUsersLoading(true);
    setUsersError(null);

    fetch(`/api/admin/users?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          setAuthenticated(false);
          return;
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          total?: number;
          page?: number;
          totalPages?: number;
          users?: AdminUserItem[];
        };
        if (!res.ok || !json.ok || !Array.isArray(json.users)) {
          setUsersError(json.error || "Failed to load users.");
          return;
        }
        setUsersList(json.users);
        setUsersTotal(Number(json.total ?? 0));
        setUsersTotalPages(Math.max(1, Number(json.totalPages ?? 1)));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setUsersError("Network error while loading users.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setUsersLoading(false);
        }
      });

    return () => controller.abort();
  }, [authenticated, activeTab, debouncedUserSearch, userFilter, usersSort, usersPage, feedbackRefreshKey]);

  useEffect(() => {
    if (!authenticated || activeTab !== "matches") return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      q: debouncedMatchSearch,
      mode: matchModeFilter,
      page: String(matchesPage),
      limit: String(ADMIN_PAGE_SIZE),
    });
    setMatchesLoading(true);
    setMatchesError(null);

    fetch(`/api/admin/matches?${params.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          setAuthenticated(false);
          return;
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          total?: number;
          page?: number;
          totalPages?: number;
          matches?: RecentMatchItem[];
        };
        if (!res.ok || !json.ok || !Array.isArray(json.matches)) {
          setMatchesError(json.error || "Failed to load matches.");
          return;
        }
        setMatchesList(json.matches);
        setMatchesTotal(Number(json.total ?? 0));
        setMatchesTotalPages(Math.max(1, Number(json.totalPages ?? 1)));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setMatchesError("Network error while loading matches.");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setMatchesLoading(false);
        }
      });

    return () => controller.abort();
  }, [authenticated, activeTab, debouncedMatchSearch, matchModeFilter, matchesPage, feedbackRefreshKey]);

  const handleInspectUser = (nickname: string) => {
    setUserFilter("all");
    setUserSearch(nickname);
    setDebouncedUserSearch(nickname.trim());
    setUsersPage(1);
    setActiveTab("users");
  };

  if (checking) {
    return (
      <div className="min-h-dvh bg-[#123A31] flex items-center justify-center text-[#E3E9D8]">
        <Loader2 className="w-6 h-6 animate-spin text-[#35B57C]" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-dvh bg-[#0C2A24] flex items-center justify-center p-4">
        <div className="w-full max-w-[390px] rounded-2xl bg-[#123A31] border border-[#2C6152] shadow-[0_24px_64px_rgba(0,0,0,0.6)] p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-[#35B57C]/20 border border-[#35B57C]/50 flex items-center justify-center">
              <Shield className="w-5 h-5 text-[#35B57C]" />
            </div>
            <div>
              <h1 className="text-lg font-black text-white leading-tight">Dabaru Admin Console</h1>
              <p className="text-xs text-[#E3E9D8]">Private live analytics &amp; operations</p>
            </div>
          </div>

          {sessionError ? (
            <div className="rounded-xl bg-[#E8503A]/15 border border-[#E8503A]/40 p-4 text-xs text-[#FCA5A5] space-y-3">
              <p className="font-semibold">{sessionError}</p>
              <button
                type="button"
                onClick={() => {
                  setChecking(true);
                  void checkSession();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#092019] hover:bg-[#1B4A3F] border border-[#E8503A]/40 text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </button>
            </div>
          ) : !configured ? (
            <div className="rounded-xl bg-[#4A3A1A]/50 border border-[#F9B233]/40 p-4 text-xs text-[#FDE39C] space-y-2">
              <p className="font-bold">ADMIN_PASSWORD is not set yet.</p>
              <p className="text-[#E5D4A0] leading-relaxed">
                Add <code className="px-1.5 py-0.5 rounded bg-black/30 font-mono">ADMIN_PASSWORD</code> in your Vercel (and Hostinger) Environment Variables, redeploy, and sign in here.
              </p>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <label htmlFor="admin-pw" className="block text-xs font-bold text-[#E3E9D8] mb-1.5">
                  Admin Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#A9C2B4] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-pw"
                    type="password"
                    required
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your admin password"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#0C2A24] border border-[#2C6152] text-sm text-white focus:outline-none focus:border-[#35B57C]"
                  />
                </div>
              </div>

              {loginError && (
                <p className="text-xs font-semibold text-[#FF8585]">{loginError}</p>
              )}

              <button
                type="submit"
                disabled={loggingIn}
                className="btn-chess-primary w-full py-2.5 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                {loggingIn && <Loader2 className="w-4 h-4 animate-spin" />}
                Unlock Admin Panel
              </button>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-[#2C6152] text-center">
            <Link href="/" className="text-xs font-semibold text-[#E3E9D8] hover:text-white inline-flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Dabaru Arena
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const maxHourMatches = Math.max(1, ...(data?.peak.hourlyActivity.map((h) => h.matches) ?? [1]));
  const maxDailyMatches = Math.max(1, ...(data?.peak.dailyTrend.map((d) => d.matches) ?? [1]));
  const maxWeekdayMatches = Math.max(1, ...(data?.peak.weekdayActivity.map((w) => w.matches) ?? [1]));
  const maxActiveZillaGames = Math.max(1, ...(data?.districts.topActiveZillas.map((z) => z.totalGames) ?? [1]));
  const maxDivisionGames = Math.max(1, ...(data?.divisions.map((dv) => dv.totalGames) ?? [1]));
  const inspectedHour =
    selectedHour !== null
      ? data?.peak.hourlyActivity[selectedHour] ?? null
      : data?.peak.peakHour ?? null;

  return (
    <div className="min-h-dvh bg-[#0C2A24] text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#123A31] border-b border-[#2C6152] px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#35B57C] flex items-center justify-center shadow-[0_2px_0_#45753C] shrink-0">
            <Shield className="w-4 h-4 text-white" />
          </div>
          <div className="leading-tight truncate">
            <div className="font-display font-black text-base tracking-wide text-white">Dabaru Admin</div>
            <div className="text-[11px] text-[#E3E9D8]">Live Hostinger MySQL Telemetry · BST (UTC+6)</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-2.5 py-1.5 rounded-md border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
              autoRefresh
                ? "bg-[#35B57C]/18 border-[#35B57C]/50 text-[#7BE0AE]"
                : "bg-[#092019] border-[#2C6152] text-[#E3E9D8]"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${autoRefresh ? "bg-[#35B57C] animate-pulse" : "bg-[#787570]"}`} />
            <span className="hidden sm:inline">{autoRefresh ? "Auto 20s" : "Paused"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void loadOverview();
              setFeedbackRefreshKey((k) => k + 1);
            }}
            aria-label="Refresh telemetry"
            className="p-2 rounded-md bg-[#092019] hover:bg-[#1B4A3F] border border-[#2C6152] text-[#E3E9D8] hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          <Link
            href="/"
            className="px-2.5 py-1.5 rounded-md bg-[#0C2A24] hover:bg-[#3B3935] border border-[#2C6152] text-xs font-bold text-[#E3E9D8] hidden sm:inline-flex items-center gap-1"
          >
            <Swords className="w-3.5 h-3.5 text-[#35B57C]" /> Arena
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="px-2.5 py-1.5 rounded-md bg-[#4A2020] hover:bg-[#612929] border border-[#723333] text-xs font-bold text-[#FFD0D0] flex items-center gap-1 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <main className="max-w-[1320px] mx-auto px-3 sm:px-5 py-5 space-y-6 pb-14">
        {overviewError && (
          <div className="rounded-xl bg-[#E8503A]/15 border border-[#E8503A]/40 px-4 py-3 text-xs text-[#FCA5A5] flex items-center justify-between gap-3 flex-wrap">
            <span className="font-semibold">{overviewError}</span>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="px-3 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] border border-[#E8503A]/40 text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3" /> Retry
            </button>
          </div>
        )}
        {/* Sub-Navigation */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex flex-wrap rounded-lg bg-[#123A31] border border-[#2C6152] p-0.5">
            {[
              { id: "overview" as const, label: "Overview & Peak Hours", icon: Activity, unread: 0 },
              { id: "users" as const, label: `Users (${formatNumber(data?.usersSummary.totalUsers ?? 0)})`, icon: Users, unread: 0 },
              { id: "matches" as const, label: `Matches (${formatNumber(data?.matchesSummary.totalMatches ?? 0)})`, icon: Gamepad2, unread: 0 },
              { id: "friends" as const, label: `Friends (${formatNumber(friendsCounts.totalRequestsSent)})`, icon: UserPlus, unread: 0 },
              { id: "analysis" as const, label: `Analyzer (${formatNumber(analysisRealTotal ?? data?.analysisSummary?.realAnalyses ?? 0)})`, icon: Microscope, unread: 0 },
              { id: "feedback" as const, label: `Feedback (${formatNumber(feedbackCounts.total)})`, icon: MessageSquareText, unread: feedbackCounts.unread },
              { id: "reports" as const, label: `Fair Play (${formatNumber(reportCounts.total)})`, icon: ShieldAlert, unread: reportCounts.open },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeTab === t.id ? "bg-[#35B57C] text-white" : "text-[#E3E9D8] hover:text-white"
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.unread > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#F9B233] text-[#0C2A24] font-mono text-[11px] font-black leading-tight">
                    {t.unread}
                  </span>
                )}
              </button>
            ))}
          </div>

          {data && (
            <span className="text-xs text-[#A9C2B4] font-mono">
              Updated {timeAgo(data.generatedAt)} · {data.timezone}
            </span>
          )}
        </div>

        {/* SECTION 1: 6-Card Executive KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
              <span>Online Now</span>
              <span className="w-2 h-2 rounded-full bg-[#35B57C] animate-pulse" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-[#35B57C] mt-1">
              {formatNumber(data?.live.onlineNow ?? 0)}
            </div>
            <div className="text-xs text-[#A9C2B4] mt-1">
              {data?.live.playingNow ?? 0} play · {data?.live.searchingNow ?? 0} q · {data?.live.lobbyNow ?? 0} lobby
            </div>
          </div>

          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
              <span>Total Users</span>
              <Users className="w-3.5 h-3.5 text-[#F9B233]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
              {formatNumber(data?.usersSummary.totalUsers ?? 0)}
            </div>
            <div className="text-xs text-[#A9C2B4] mt-1">
              <strong className="text-[#7BE0AE]">{data?.usersSummary.usersPlayedAtLeastOne ?? 0}</strong> played ({data?.engagement?.activationPct ?? 0}%)
            </div>
          </div>

          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
              <span>Registered</span>
              <UserCheck className="w-3.5 h-3.5 text-[#35B57C]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
              {formatNumber(data?.usersSummary.registeredUsers ?? 0)}
            </div>
            <div className="text-xs text-[#A9C2B4] mt-1">
              {data?.engagement?.registeredPct ?? 0}% conv · +{data?.usersSummary.newUsersToday ?? 0} today
            </div>
          </div>

          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
              <span>Total Matches</span>
              <Swords className="w-3.5 h-3.5 text-[#F9B233]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
              {formatNumber(data?.matchesSummary.totalMatches ?? 0)}
            </div>
            <div className="text-xs text-[#A9C2B4] mt-1">
              {formatNumber(data?.matchesSummary.matchesToday ?? 0)} today · {data?.engagement?.avgMatchesPerPlayer ?? 0}/player
            </div>
          </div>

          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
              <span>Est. Playtime</span>
              <Hourglass className="w-3.5 h-3.5 text-[#60A5FA]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-[#60A5FA] mt-1">
              {data?.playtime ? formatPlaytime(data.playtime.totalPlaySeconds) : "0m"}
            </div>
            <div className="text-xs text-[#A9C2B4] mt-1">
              {data?.playtime ? formatPlaytime(data.playtime.todayPlaySeconds) : "0m"} today · avg {formatDuration(data?.playtime?.avgDurationSec ?? 0)}
            </div>
          </div>

          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#E3E9D8]">
              <span>Peak Hour (BST)</span>
              <Flame className="w-3.5 h-3.5 text-[#F9B233]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-[#F9B233] mt-1">
              {data?.peak.peakHour ? data.peak.peakHour.label : "—"}
            </div>
            <div className="text-xs text-[#A9C2B4] mt-1">
              {data?.peak.peakHour ? `${data.peak.peakHour.matches}m` : "0m"} · {data?.matchesSummary.districtsActivated ?? 0}/64 Zillas
            </div>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === "overview" && data && (
          <div className="space-y-6">
            {/* Compact Analyzer & Combined Games Snapshot */}
            {data.analysisSummary && (
              <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <Microscope className="w-4 h-4 text-[#35B57C]" />
                    Analyzer &amp; Combined Games Snapshot
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab("analysis")}
                    className="text-xs font-bold text-[#7BE0AE] hover:text-white cursor-pointer"
                  >
                    Open Analyzer Tab →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  <div className="rounded-lg bg-[#092019] border border-[#F9B233]/30 p-3">
                    <div className="text-[11px] font-bold text-[#FDE39C]">
                      Combined Games
                    </div>
                    <div className="font-mono text-xl font-black text-[#F9B233] mt-0.5">
                      {formatNumber(data.analysisSummary.combinedGamesTotal)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {formatNumber(data.analysisSummary.totalPlatformMatches)} Dabaru +{" "}
                      {formatNumber(data.analysisSummary.importedAnalyses)} imported
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">
                      Total Analyses
                    </div>
                    <div className="font-mono text-xl font-black text-[#35B57C] mt-0.5">
                      {formatNumber(data.analysisSummary.realAnalyses)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      +{formatNumber(data.analysisSummary.analysesToday)} today
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">
                      Unique Analysts
                    </div>
                    <div className="font-mono text-xl font-black text-white mt-0.5">
                      {formatNumber(data.analysisSummary.uniqueAnalysts)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {data.analysisSummary.ingameReviewRatePct}% review rate
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">
                      In-Game Reviews
                    </div>
                    <div className="font-mono text-xl font-black text-white mt-0.5">
                      {formatNumber(data.analysisSummary.ingameAnalyses)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {formatNumber(data.analysisSummary.ingamePostGame)} post ·{" "}
                      {formatNumber(data.analysisSummary.ingameHistory)} My Games
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3 col-span-2 sm:col-span-1">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">
                      External Imports
                    </div>
                    <div className="font-mono text-xl font-black text-white mt-0.5">
                      {formatNumber(data.analysisSummary.importedAnalyses)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {formatNumber(data.analysisSummary.chesscomAnalyses)} Chess.com ·{" "}
                      {formatNumber(data.analysisSummary.otherImportedAnalyses)} other
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Compact Friends & Social Snapshot */}
            {data.friendsSummary && (
              <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-[#60A5FA]" />
                    Friends &amp; Social Snapshot
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab("friends")}
                    className="text-xs font-bold text-[#7BE0AE] hover:text-white cursor-pointer"
                  >
                    Open Friends Tab →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  <div className="rounded-lg bg-[#092019] border border-[#60A5FA]/30 p-3">
                    <div className="text-[11px] font-bold text-[#93C5FD]">Requests Sent</div>
                    <div className="font-mono text-xl font-black text-[#60A5FA] mt-0.5">
                      {formatNumber(data.friendsSummary.totalRequestsSent)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      +{formatNumber(data.friendsSummary.requestsSentToday)} today
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">Accepted</div>
                    <div className="font-mono text-xl font-black text-[#35B57C] mt-0.5">
                      {formatNumber(data.friendsSummary.totalAccepted)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {data.friendsSummary.acceptanceRatePct}% accept rate
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">Pending Now</div>
                    <div className="font-mono text-xl font-black text-[#F9B233] mt-0.5">
                      {formatNumber(data.friendsSummary.pendingNow)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {formatNumber(data.friendsSummary.activeFriendships)} pairs active
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">Rejected / Cancel</div>
                    <div className="font-mono text-xl font-black text-[#FCA5A5] mt-0.5">
                      {formatNumber(data.friendsSummary.totalDeclined)}
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {formatNumber(data.friendsSummary.totalCancelled)} cancelled ·{" "}
                      {formatNumber(data.friendsSummary.activeBlocks)} blocks
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-3 col-span-2 sm:col-span-1">
                    <div className="text-[11px] font-bold text-[#E3E9D8]">Social Adoption</div>
                    <div className="font-mono text-xl font-black text-[#C084FC] mt-0.5">
                      {data.friendsSummary.socialAdoptionPct}%
                    </div>
                    <div className="text-[11px] text-[#A9C2B4]">
                      {formatNumber(data.friendsSummary.playersWithFriends)} players connected
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 2: Dedicated Time Control Slots (1+0, 3+0, 5+0, 10+0) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                  <Timer className="w-4 h-4 text-[#F9B233]" />
                  Time Control Breakdown
                </h2>
                <span className="text-xs text-[#A9C2B4]">
                  Estimated playtime derived from mode clock, move count &amp; ending type
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {TIME_CONTROL_IDS.map((tcId) => {
                  const tc = data.byTimeControl[tcId];
                  const style = TC_STYLES[tcId];
                  const Icon = tcId === "1+0" || tcId === "2+1" ? Zap : tcId === "10+0" ? Timer : Clock;
                  return (
                    <div
                      key={tcId}
                      className={`rounded-xl bg-[#123A31] border ${style.borderHover} p-4 flex flex-col gap-3`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold ${style.badgeBg}`}>
                          <Icon className="w-3.5 h-3.5" />
                          {tc.label} {tc.modeName}
                        </span>
                        <span className="font-mono text-xs font-bold text-[#E3E9D8]">
                          {tc.sharePct}%
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <div className={`font-mono text-3xl font-black ${style.accentText}`}>
                          {formatNumber(tc.matches)}
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-xs font-bold text-white">
                            {formatPlaytime(tc.playSeconds)}
                          </div>
                          <div className="text-[11px] text-[#A9C2B4]">est. played</div>
                        </div>
                      </div>

                      <div className="h-1.5 rounded-full bg-[#1B1916] overflow-hidden">
                        <div
                          style={{ width: `${tc.sharePct > 0 ? Math.max(4, tc.sharePct) : 0}%` }}
                          className={`h-full rounded-full ${style.barBg}`}
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#2C6152] text-xs">
                        <div>
                          <div className="text-[11px] uppercase text-[#A9C2B4]">Today</div>
                          <div className="font-mono font-bold text-white">{tc.matchesToday}</div>
                        </div>
                        <div>
                          <div className="text-[11px] uppercase text-[#A9C2B4]">Avg Moves</div>
                          <div className="font-mono font-bold text-white">{pliesToMoves(tc.avgMoves)}</div>
                        </div>
                        <div
                          className="text-right"
                          title={`Friend Link: ${tc.friendMatches} · Random PvP: ${tc.queueMatches} · AI Bot: ${tc.aiMatches}`}
                        >
                          <div className="text-[11px] uppercase text-[#A9C2B4]">Frnd / PvP / AI</div>
                          <div className="font-mono font-bold">
                            <span className="text-[#C084FC]">{tc.friendMatches}</span>
                            <span className="text-[#6E6B66]"> / </span>
                            <span className="text-[#60A5FA]">{tc.queueMatches}</span>
                            <span className="text-[#6E6B66]"> / </span>
                            <span className="text-[#35B57C]">{tc.aiMatches}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* SECTION 3: Match Modes — Random vs Challenge a Friend */}
            <section className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                  <Swords className="w-4 h-4 text-[#C084FC]" />
                  Match Modes: Random vs Challenge a Friend
                </h2>
                <div className="flex items-center gap-3 text-xs font-mono font-bold flex-wrap">
                  <span className="text-[#C084FC]">Friend Link {data.matchModes.friend.sharePct}%</span>
                  <span className="text-[#60A5FA]">Random PvP {data.matchModes.randomHuman.sharePct}%</span>
                  <span className="text-[#35B57C]">AI Bot {data.matchModes.ai.sharePct}%</span>
                </div>
              </div>

              {/* 3-segment combined share bar */}
              <div className="h-3 rounded-full bg-[#1B1916] overflow-hidden flex">
                <div
                  style={{ width: `${data.matchModes.friend.sharePct}%` }}
                  className="h-full bg-[#A855F7] transition-all"
                  title={`Challenge a Friend: ${data.matchModes.friend.matches} (${data.matchModes.friend.sharePct}%)`}
                />
                <div
                  style={{ width: `${data.matchModes.randomHuman.sharePct}%` }}
                  className="h-full bg-[#60A5FA] transition-all"
                  title={`Random Player (Human PvP): ${data.matchModes.randomHuman.matches} (${data.matchModes.randomHuman.sharePct}%)`}
                />
                <div
                  style={{ width: `${data.matchModes.ai.sharePct}%` }}
                  className="h-full bg-[#35B57C] transition-all"
                  title={`Random Queue (AI Bot): ${data.matchModes.ai.matches} (${data.matchModes.ai.sharePct}%)`}
                />
              </div>

              {/* High-level 2-way comparison: Normal / Random vs Room Link */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg bg-[#092019] border border-[#2C6152] px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-[#60A5FA]/12 border border-[#60A5FA]/35 flex items-center justify-center shrink-0">
                      <Shuffle className="w-3.5 h-3.5 text-[#60A5FA]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">
                        Normal / Random Play
                      </div>
                      <div className="text-[11px] text-[#A9C2B4]">
                        Random PvP + AI Queue ·{" "}
                        <strong className="text-[#E3E9D8]">{formatNumber(data.matchModes.randomTotal.uniquePlayers)}</strong> gamers
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-base font-black text-white">
                      {formatNumber(data.matchModes.randomTotal.matches)}{" "}
                      <span className="text-xs font-bold text-[#A9C2B4]">
                        ({data.matchModes.randomTotal.sharePct}%)
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#A9C2B4]">
                      {data.matchModes.randomTotal.matchesToday} today
                    </div>
                  </div>
                </div>

                <div className="rounded-lg bg-[#092019] border border-[#A855F7]/35 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 flex items-center justify-center shrink-0">
                      <Link2 className="w-3.5 h-3.5 text-[#C084FC]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">
                        Challenge a Friend (Room Link)
                      </div>
                      <div className="text-[11px] text-[#A9C2B4]">
                        <strong className="text-[#C084FC]">{formatNumber(data.matchModes.friend.uniquePlayers)}</strong> gamers ·{" "}
                        <strong className="text-[#E3E9D8]">{data.matchModes.friend.pvpSharePct}%</strong> of human PvP
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-base font-black text-[#C084FC]">
                      {formatNumber(data.matchModes.friend.matches)}{" "}
                      <span className="text-xs font-bold text-[#A9C2B4]">
                        ({data.matchModes.friend.sharePct}%)
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#A9C2B4]">
                      {data.matchModes.friend.matchesToday} today
                    </div>
                  </div>
                </div>
              </div>

              {/* Balanced 3-Column Mode Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Card 1: Challenge a Friend (Room Link) */}
                <div className="rounded-xl bg-[#092019] border border-[#A855F7]/35 p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 flex items-center justify-center shrink-0">
                        <Link2 className="w-4 h-4 text-[#C084FC]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">Challenge a Friend</div>
                        <div className="text-xs text-[#A9C2B4]">
                          Live: <strong className="text-[#C084FC]">{data.matchModes.friend.activePlayingRooms}</strong> · Waiting: <strong className="text-white">{data.matchModes.friend.waitingRooms}</strong>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-2xl font-black text-[#C084FC]">
                        {formatNumber(data.matchModes.friend.matches)}
                      </div>
                      <div className="text-[11px] font-mono text-[#A9C2B4]">
                        {data.matchModes.friend.matchesToday} today
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Players</div>
                      <div className="font-mono text-sm font-bold text-[#C084FC]">{formatNumber(data.matchModes.friend.uniquePlayers)}</div>
                    </div>
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Est. Time</div>
                      <div className="font-mono text-sm font-bold text-white">{formatPlaytime(data.matchModes.friend.playSeconds)}</div>
                    </div>
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Avg Moves</div>
                      <div className="font-mono text-sm font-bold text-white">{pliesToMoves(data.matchModes.friend.avgMoves)}</div>
                    </div>
                  </div>

                  {/* Room Link Funnel */}
                  <div className="grid grid-cols-3 gap-2 text-center rounded-lg bg-[#1A1816] border border-[#2C6152] p-2 text-xs">
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Created</div>
                      <div className="font-mono font-bold text-white">
                        {formatNumber(data.matchModes.friend.roomsCreated)}
                        <span className="text-[11px] text-[#A9C2B4] ml-1">+{data.matchModes.friend.roomsCreatedToday}</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Joined</div>
                      <div className="font-mono font-bold text-[#7BE0AE]">
                        {formatNumber(data.matchModes.friend.roomsJoined)}
                        <span className="text-[11px] text-[#A9C2B4] ml-1">{data.matchModes.friend.joinRatePct}%</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Cancelled</div>
                      <div className="font-mono font-bold text-[#FF8585]">
                        {formatNumber(data.matchModes.friend.roomsCancelled)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#E3E9D8] pt-1 mt-auto font-mono flex-wrap gap-2">
                    <span>Mate: <strong className="text-[#7BE0AE]">{data.matchModes.friend.outcomes.checkmate}</strong></span>
                    <span>Resign: <strong className="text-[#FF8585]">{data.matchModes.friend.outcomes.resign}</strong></span>
                    <span>TO: <strong className="text-[#F9B233]">{data.matchModes.friend.outcomes.timeout}</strong></span>
                    <span>Draw: <strong className="text-white">{data.matchModes.friend.outcomes.draw}</strong></span>
                  </div>
                </div>

                {/* Card 2: Random Player (Human PvP Queue) */}
                <div className="rounded-xl bg-[#092019] border border-[#60A5FA]/35 p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#60A5FA]/15 border border-[#60A5FA]/40 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4 text-[#60A5FA]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">Random Player (PvP)</div>
                        <div className="text-xs text-[#A9C2B4]">
                          Live Queue: <strong className="text-[#60A5FA]">{data.matchModes.randomHuman.activePlayingRooms}</strong> · PvP: <strong className="text-white">{data.matchModes.randomHuman.pvpSharePct}%</strong>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-2xl font-black text-[#60A5FA]">
                        {formatNumber(data.matchModes.randomHuman.matches)}
                      </div>
                      <div className="text-[11px] font-mono text-[#A9C2B4]">
                        {data.matchModes.randomHuman.matchesToday} today
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Players</div>
                      <div className="font-mono text-sm font-bold text-[#60A5FA]">{formatNumber(data.matchModes.randomHuman.uniquePlayers)}</div>
                    </div>
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Est. Time</div>
                      <div className="font-mono text-sm font-bold text-white">{formatPlaytime(data.matchModes.randomHuman.playSeconds)}</div>
                    </div>
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Avg Moves</div>
                      <div className="font-mono text-sm font-bold text-white">{pliesToMoves(data.matchModes.randomHuman.avgMoves)}</div>
                    </div>
                  </div>

                  {/* Queue Context Strip */}
                  <div className="grid grid-cols-3 gap-2 text-center rounded-lg bg-[#1A1816] border border-[#2C6152] p-2 text-xs">
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Source</div>
                      <div className="font-mono font-bold text-[#60A5FA]">Public</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">All Games</div>
                      <div className="font-mono font-bold text-white">{data.matchModes.randomHuman.sharePct}%</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">PvP Share</div>
                      <div className="font-mono font-bold text-white">{data.matchModes.randomHuman.pvpSharePct}%</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#E3E9D8] pt-1 mt-auto font-mono flex-wrap gap-2">
                    <span>Mate: <strong className="text-[#7BE0AE]">{data.matchModes.randomHuman.outcomes.checkmate}</strong></span>
                    <span>Resign: <strong className="text-[#FF8585]">{data.matchModes.randomHuman.outcomes.resign}</strong></span>
                    <span>TO: <strong className="text-[#F9B233]">{data.matchModes.randomHuman.outcomes.timeout}</strong></span>
                    <span>Draw: <strong className="text-white">{data.matchModes.randomHuman.outcomes.draw}</strong></span>
                  </div>
                </div>

                {/* Card 3: Random Queue (AI Bot) */}
                <div className="rounded-xl bg-[#092019] border border-[#35B57C]/35 p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-[#35B57C]/18 border border-[#35B57C]/45 flex items-center justify-center shrink-0">
                        <Bot className="w-4 h-4 text-[#35B57C]" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">Random Queue (AI)</div>
                        <div className="text-xs text-[#A9C2B4]">
                          Avg AI: <strong className="text-[#F9B233]">{data.matchModes.ai.avgAiRating}</strong> · Avg ELO: <strong className="text-white">{data.engagement.avgElo}</strong>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-2xl font-black text-[#35B57C]">
                        {formatNumber(data.matchModes.ai.matches)}
                      </div>
                      <div className="text-[11px] font-mono text-[#A9C2B4]">
                        {data.matchModes.ai.matchesToday} today
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Players</div>
                      <div className="font-mono text-sm font-bold text-[#35B57C]">{formatNumber(data.matchModes.ai.uniquePlayers)}</div>
                    </div>
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Est. Time</div>
                      <div className="font-mono text-sm font-bold text-white">{formatPlaytime(data.matchModes.ai.playSeconds)}</div>
                    </div>
                    <div className="rounded-lg bg-[#123A31] p-2 border border-[#2C6152]">
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Win Rate</div>
                      <div className="font-mono text-sm font-bold text-[#7BE0AE]">{data.matchModes.ai.humanWinRate}%</div>
                    </div>
                  </div>

                  {/* AI Record Strip */}
                  <div className="grid grid-cols-3 gap-2 text-center rounded-lg bg-[#1A1816] border border-[#2C6152] p-2 text-xs">
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Player W</div>
                      <div className="font-mono font-bold text-[#7BE0AE]">{data.matchModes.ai.humanWins}</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Player L</div>
                      <div className="font-mono font-bold text-[#FF8585]">{data.matchModes.ai.humanLosses}</div>
                    </div>
                    <div>
                      <div className="text-[11px] uppercase text-[#A9C2B4]">Draws</div>
                      <div className="font-mono font-bold text-white">{data.matchModes.ai.humanDraws}</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#E3E9D8] pt-1 mt-auto font-mono flex-wrap gap-2">
                    <span>Mate: <strong className="text-[#7BE0AE]">{data.matchModes.ai.outcomes.checkmate}</strong></span>
                    <span>Resign: <strong className="text-[#FF8585]">{data.matchModes.ai.outcomes.resign}</strong></span>
                    <span>TO: <strong className="text-[#F9B233]">{data.matchModes.ai.outcomes.timeout}</strong></span>
                    <span>Draw: <strong className="text-white">{data.matchModes.ai.outcomes.draw}</strong></span>
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 4: Peak Hours & Activity Timing */}
            <section className="space-y-4">
              {/* 24-Hour Stacked Peak Chart */}
              <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
                  <div>
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#F9B233]" />
                      24-Hour Peak Playing Activity (Bangladesh Time / BST)
                    </h2>
                    <p className="text-xs text-[#A9C2B4] mt-0.5">
                      Hover or click any hour bar to inspect exact PvP, AI &amp; playtime breakdown.
                    </p>
                  </div>

                  {/* Top 3 Peak Hours */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {data.peak.topPeakHours.map((ph, idx) => (
                      <button
                        key={ph.hour}
                        type="button"
                        onClick={() => setSelectedHour(ph.hour)}
                        className={`px-2.5 py-1 rounded-md border text-xs font-mono font-bold cursor-pointer transition-colors ${
                          idx === 0
                            ? "bg-[#F9B233]/18 border-[#F9B233]/55 text-[#F9B233]"
                            : "bg-[#092019] border-[#2C6152] text-[#E3E9D8] hover:border-[#35B57C]"
                        }`}
                      >
                        #{idx + 1} {ph.label} ({ph.matches})
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected / Peak Hour Inspection Bar */}
                {inspectedHour && (
                  <div className="mb-3 rounded-lg bg-[#092019] border border-[#2C6152] px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                    <div className="flex items-center gap-2 font-bold text-white">
                      <Flame className="w-3.5 h-3.5 text-[#F9B233]" />
                      <span>{inspectedHour.label} BST</span>
                      {data.peak.peakHour?.hour === inspectedHour.hour && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F9B233]/20 text-[#F9B233] text-[11px] uppercase font-extrabold">
                          Peak
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 font-mono text-xs flex-wrap">
                      <span className="text-white">Total: <strong>{inspectedHour.matches}</strong></span>
                      <span className="text-[#C084FC]">Friend: <strong>{inspectedHour.friendMatches}</strong></span>
                      <span className="text-[#60A5FA]">Random PvP: <strong>{inspectedHour.queueMatches}</strong></span>
                      <span className="text-[#35B57C]">AI: <strong>{inspectedHour.aiMatches}</strong></span>
                      <span className="text-[#F9B233]">Est. Time: <strong>{formatPlaytime(inspectedHour.playSeconds)}</strong></span>
                    </div>
                  </div>
                )}

                {/* Legend */}
                <div className="flex items-center gap-4 text-[11px] font-bold text-[#A9C2B4] mb-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#A855F7]" /> Friend Link
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#60A5FA]" /> Random PvP
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#35B57C]" /> AI Bot
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs ring-2 ring-[#F9B233]" /> Peak Hour
                  </span>
                </div>

                {/* Stacked Bar Chart */}
                <div className="grid grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))] gap-1 items-end h-[175px] pt-2">
                  {data.peak.hourlyActivity.map((h) => {
                    const totalPct = h.matches > 0 ? Math.max(8, Math.round((h.matches / maxHourMatches) * 100)) : 3;
                    const friendShare = h.matches > 0 ? (h.friendMatches / h.matches) * 100 : 0;
                    const queueShare = h.matches > 0 ? (h.queueMatches / h.matches) * 100 : 0;
                    const isPeak = data.peak.peakHour?.hour === h.hour && h.matches > 0;
                    const isSelected = selectedHour === h.hour;
                    return (
                      <button
                        key={h.hour}
                        type="button"
                        onMouseEnter={() => setSelectedHour(h.hour)}
                        onClick={() => setSelectedHour(h.hour)}
                        title={`${h.label}: ${h.matches} matches (${h.friendMatches} Friend, ${h.queueMatches} Random PvP, ${h.aiMatches} AI, ${formatPlaytime(h.playSeconds)})`}
                        className="flex flex-col items-center justify-end h-full group cursor-pointer focus:outline-none"
                      >
                        <div
                          style={{ height: `${totalPct}%` }}
                          className={`w-full rounded-t-[3px] overflow-hidden flex flex-col justify-end transition-all ${
                            isPeak
                              ? "ring-2 ring-[#F9B233]"
                              : isSelected
                                ? "ring-1 ring-white/70"
                                : "group-hover:brightness-115"
                          } ${h.matches === 0 ? "bg-[#1B4A3F]" : "bg-[#35B57C]"}`}
                        >
                          {h.matches > 0 && friendShare > 0 && (
                            <div
                              style={{ height: `${friendShare}%` }}
                              className="w-full bg-[#A855F7]"
                            />
                          )}
                          {h.matches > 0 && queueShare > 0 && (
                            <div
                              style={{ height: `${queueShare}%` }}
                              className="w-full bg-[#60A5FA]"
                            />
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-mono mt-1 leading-none ${
                            isPeak ? "text-[#F9B233] font-bold" : "text-[#A9C2B4]"
                          }`}
                        >
                          {h.hour % 3 === 0 ? h.hour : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 7-Day Trend + Time-of-Day & Weekday */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#35B57C]" />
                      Last 7 Days (Matches, Hours &amp; New Users)
                    </h3>
                  </div>
                  <div className="space-y-2.5">
                    {data.peak.dailyTrend.map((d) => (
                      <div key={d.date} className="grid grid-cols-[50px_1fr_178px] items-center gap-2.5 text-xs">
                        <span className="font-mono text-[#E3E9D8]">{d.label}</span>
                        <div className="h-4 rounded bg-[#1E1C19] overflow-hidden">
                          <div
                            style={{ width: `${d.matches > 0 ? Math.max(5, Math.round((d.matches / maxDailyMatches) * 100)) : 0}%` }}
                            className="h-full bg-[#35B57C] rounded"
                          />
                        </div>
                        <span className="font-mono text-right text-xs text-[#E3E9D8] whitespace-nowrap">
                          {d.matches} games · <span className="text-[#60A5FA]">{formatPlaytime(d.playSeconds)}</span> · <span className="text-[#7BE0AE]">+{d.newUsers}u</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5 space-y-4">
                  <div>
                    <h3 className="font-extrabold text-sm text-white flex items-center gap-2 mb-3">
                      <Calendar className="w-4 h-4 text-[#F9B233]" />
                      Time-of-Day Windows (BST)
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      {data.peak.timeOfDayBuckets.map((b) => (
                        <div key={b.key} className="rounded-lg bg-[#092019] border border-[#2C6152] p-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-white">{b.label}</span>
                            <span className="font-mono text-[#F9B233] font-bold">{b.sharePct}%</span>
                          </div>
                          <div className="text-[11px] text-[#A9C2B4] mb-1.5">{b.range}</div>
                          <div className="flex items-baseline justify-between font-mono text-xs">
                            <span className="text-[#7BE0AE] font-bold">{b.matches} games</span>
                            <span className="text-[#60A5FA]">{formatPlaytime(b.playSeconds)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#2C6152]">
                    <div className="flex items-center justify-between text-xs font-bold text-[#A9C2B4] mb-2">
                      <span>Day of Week Activity</span>
                      <span className="text-[#F9B233]">Peak: {data.peak.peakDay?.day ?? "—"}</span>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5 items-end h-[58px]">
                      {data.peak.weekdayActivity.map((w) => {
                        const pct = w.matches > 0 ? Math.max(14, Math.round((w.matches / maxWeekdayMatches) * 100)) : 8;
                        const isPeakDay = data.peak.peakDay?.dayIdx === w.dayIdx && w.matches > 0;
                        return (
                          <div
                            key={w.dayIdx}
                            className="flex flex-col items-center justify-end h-full"
                            title={`${w.day}: ${w.matches} matches (${formatPlaytime(w.playSeconds)})`}
                          >
                            <div
                              style={{ height: `${pct}%` }}
                              className={`w-full rounded-t-[3px] ${
                                isPeakDay ? "bg-[#F9B233]" : w.matches > 0 ? "bg-[#35B57C]/85" : "bg-[#1B4A3F]"
                              }`}
                            />
                            <span className="text-[11px] font-mono text-[#A9C2B4] mt-1">{w.day}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 5: Player Retention Funnel & How Matches End */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#35B57C]" />
                    Player Retention &amp; Engagement
                  </h2>
                  <span className="text-xs font-mono text-[#A9C2B4]">
                    {formatNumber(Math.round(data.playtime.totalMoves / 2))} total moves
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-2.5">
                    <div className="text-[11px] uppercase text-[#A9C2B4]">Active 1h</div>
                    <div className="font-mono text-xl font-black text-[#35B57C]">{data.engagement.activeLast1h}</div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-2.5">
                    <div className="text-[11px] uppercase text-[#A9C2B4]">Active 24h</div>
                    <div className="font-mono text-xl font-black text-[#F9B233]">{data.engagement.activeLast24h}</div>
                  </div>
                  <div className="rounded-lg bg-[#092019] border border-[#2C6152] p-2.5">
                    <div className="text-[11px] uppercase text-[#A9C2B4]">Active 7d</div>
                    <div className="font-mono text-xl font-black text-white">{data.engagement.activeLast7d}</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {[
                    { label: "Total Players", count: data.usersSummary.totalUsers, color: "bg-[#60A5FA]" },
                    { label: "Played ≥ 1 Game", count: data.engagement.playedAtLeastOne, color: "bg-[#35B57C]" },
                    { label: "Returning (≥ 3 Games)", count: data.engagement.played3Plus, color: "bg-[#34D399]" },
                    { label: "Power Players (≥ 10)", count: data.engagement.played10Plus, color: "bg-[#F9B233]" },
                    { label: "Registered Accounts", count: data.usersSummary.registeredUsers, color: "bg-[#C084FC]" },
                  ].map((step) => {
                    const share = data.usersSummary.totalUsers > 0
                      ? Math.round((step.count / data.usersSummary.totalUsers) * 1000) / 10
                      : 0;
                    return (
                      <div key={step.label} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#E3E9D8] font-semibold">{step.label}</span>
                          <span className="font-mono text-[#E3E9D8]">
                            <strong>{formatNumber(step.count)}</strong>{" "}
                            <span className="text-[#A9C2B4]">({share}%)</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#1B1916] overflow-hidden">
                          <div
                            style={{ width: `${share > 0 ? Math.max(3, share) : 0}%` }}
                            className={`h-full rounded-full ${step.color}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <Crown className="w-4 h-4 text-[#F9B233]" />
                    How Matches End
                  </h2>
                  <span className="text-xs font-mono text-[#A9C2B4]">
                    Avg {pliesToMoves(data.matchesSummary.avgMoves)} moves/game
                  </span>
                </div>

                <div className="space-y-3">
                  {data.matchesSummary.outcomeStats
                    .filter((o) => o.key !== "other" || o.count > 0)
                    .map((o) => {
                      const meta = OUTCOME_META[o.key];
                      return (
                        <div key={o.key} className="rounded-lg bg-[#092019] border border-[#2C6152] p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className={`font-bold ${meta.color}`}>{meta.label}</span>
                            <span className="font-mono text-[#E3E9D8]">
                              <strong>{formatNumber(o.count)}</strong> ({o.sharePct}%) ·{" "}
                              <span className="text-[#A9C2B4]">avg {pliesToMoves(o.avgMoves)} moves</span>
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#0C2A24] overflow-hidden">
                            <div
                              style={{ width: `${o.sharePct > 0 ? Math.max(3, o.sharePct) : 0}%` }}
                              className={`h-full rounded-full ${meta.bar}`}
                            />
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            </section>

            {/* SECTION 6: District, Division & Top Players Intelligence */}
            <section className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Most Active Districts (Top 15) */}
                <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#35B57C]" />
                      Most Active Districts (Top 15)
                    </h2>
                    <span className="text-xs font-mono text-[#A9C2B4]">
                      {data.matchesSummary.districtsActivated}/64 active
                    </span>
                  </div>
                  <div className="space-y-2 text-xs">
                    {data.districts.topActiveZillas.map((z, i) => (
                      <div key={z.id} className="rounded-lg bg-[#092019] px-3 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">
                            <span className="font-mono text-[#A9C2B4] mr-2">#{i + 1}</span>
                            {z.name}
                            {z.online > 0 && (
                              <span className="ml-2 text-[11px] font-bold text-[#35B57C]">● {z.online}</span>
                            )}
                          </span>
                          <span className="font-mono text-xs text-[#E3E9D8] shrink-0">
                            <strong className="text-white">{z.totalGames}g</strong> · {z.playersCount}p ·{" "}
                            <span className="text-[#60A5FA]">{formatPlaytime(z.playSeconds)}</span> ·{" "}
                            <span className="text-[#35B57C]">{z.elo}</span>
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#0C2A24] overflow-hidden">
                          <div
                            style={{ width: `${z.totalGames > 0 ? Math.max(4, Math.round((z.totalGames / maxActiveZillaGames) * 100)) : 0}%` }}
                            className="h-full bg-[#35B57C] rounded-full"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top 15 Zillas by ELO */}
                <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-[#F9B233]" />
                      Top 15 Zillas by ELO
                    </h2>
                    <span className="text-xs font-mono text-[#A9C2B4]">ELO · Win% · W-L</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {data.districts.topEloZillas.map((z, i) => (
                      <div key={z.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#092019] gap-2">
                        <span className="font-semibold text-white truncate">
                          <span className={`font-mono mr-2 ${i < 3 ? "text-[#F9B233] font-bold" : "text-[#A9C2B4]"}`}>
                            #{i + 1}
                          </span>
                          {z.name}
                          <span className="ml-1.5 text-[11px] text-[#787570]">{z.division}</span>
                        </span>
                        <span className="font-mono text-xs shrink-0">
                          <span className="text-[#35B57C] font-bold">{z.elo}</span>
                          <span className="text-[#F9B233] ml-2">{z.totalGames > 0 ? `${z.winRate}%` : "—"}</span>
                          <span className="text-[#A9C2B4] ml-2">{z.wins}-{z.losses}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* 8-Division Breakdown */}
                <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5 space-y-3">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#60A5FA]" />
                    All 8 Bangladesh Divisions
                  </h2>
                  <div className="space-y-2 text-xs">
                    {data.divisions.map((dv) => (
                      <div key={dv.name} className="rounded-lg bg-[#092019] px-3 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">
                            {dv.name}
                            <span className="ml-2 text-[11px] font-mono text-[#A9C2B4]">
                              {dv.activeDistricts}/{dv.districtsCount} zillas
                            </span>
                          </span>
                          <span className="font-mono text-xs text-[#E3E9D8]">
                            <strong className="text-white">{dv.totalGames}g</strong> · {dv.totalPlayers}p ·{" "}
                            <span className="text-[#60A5FA]">{formatPlaytime(dv.playSeconds)}</span> ·{" "}
                            <span className="text-[#F9B233]">{dv.avgElo}</span>
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#0C2A24] overflow-hidden">
                          <div
                            style={{ width: `${dv.totalGames > 0 ? Math.max(4, Math.round((dv.totalGames / maxDivisionGames) * 100)) : 0}%` }}
                            className="h-full bg-[#60A5FA] rounded-full"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {data.unactivatedZillas.length > 0 && (
                    <div className="pt-3 border-t border-[#2C6152]">
                      <div className="text-xs font-bold text-[#F9B233] mb-2">
                        Unactivated Districts ({data.unactivatedZillas.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {data.unactivatedZillas.map((uz) => (
                          <span
                            key={uz.id}
                            className="px-2 py-0.5 rounded bg-[#092019] border border-[#2C6152] text-xs text-[#E3E9D8]"
                          >
                            {uz.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Top 10 Most Active Players */}
                <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <Flame className="w-4 h-4 text-[#F9B233]" />
                      Top 10 Most Active Players
                    </h2>
                    <span className="text-xs font-mono text-[#A9C2B4]">Games · W-L · ELO</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {data.topPlayers.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleInspectUser(p.nickname)}
                        className="w-full text-left flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#092019] hover:bg-[#2B2926] border border-transparent hover:border-[#2C6152] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono text-[#A9C2B4] mr-2">#{i + 1}</span>
                          <span className="font-bold text-white">{p.nickname}</span>
                          <span className="ml-1.5 text-[11px] text-[#F9B233]">{p.zillaName}</span>
                          {p.isRegistered && (
                            <span className="ml-1.5 px-1 py-0 rounded bg-[#35B57C]/20 text-[#7BE0AE] text-[11px] font-bold">
                              Acct
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs shrink-0 text-right">
                          <strong className="text-white">{p.totalGames}g</strong>
                          <span className="text-[#A9C2B4] ml-1.5">{p.wins}-{p.losses}</span>
                          <span className="text-[#35B57C] font-bold ml-1.5">{p.personalElo}</span>
                          {p.bestStreak >= 3 && (
                            <span className="text-[#F9B233] ml-1.5">🔥{p.bestStreak}</span>
                          )}
                        </div>
                      </button>
                    ))}
                    {data.topPlayers.length === 0 && (
                      <div className="py-6 text-center text-[#A9C2B4]">No player matches yet.</div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 7: Danger Zone (Collapsed by Default) */}
            <div className="rounded-xl bg-[#123A31] border border-[#E8503A]/40 p-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#FF8585] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-extrabold text-sm text-white">Danger Zone</h2>
                    <p className="text-xs text-[#A9C2B4] mt-0.5">
                      Reset database to a clean Day-1 slate (clears all matches, users, rooms, and resets all 64 districts to 1200 ELO).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetOpen((v) => !v);
                    setResetMessage(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-[#E8503A]/50 text-[#FF8585] hover:bg-[#E8503A]/15 transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {resetOpen ? "Hide Reset Form" : "Reset Database"}
                </button>
              </div>

              {resetOpen && (
                <form
                  onSubmit={handleResetDatabase}
                  className="mt-4 pt-4 border-t border-[#2C6152] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                >
                  <div>
                    <label htmlFor="admin-reset-confirm" className="block text-xs font-bold text-[#E3E9D8] mb-1">
                      Type <span className="font-mono text-[#FF8585]">RESET DABARU</span> to confirm
                    </label>
                    <input
                      id="admin-reset-confirm"
                      type="text"
                      value={resetConfirmText}
                      onChange={(e) => setResetConfirmText(e.target.value)}
                      placeholder="RESET DABARU"
                      autoComplete="off"
                      className="w-full px-3 py-2 rounded-lg bg-[#0C2A24] border border-[#2C6152] text-xs font-mono text-white focus:outline-none focus:border-[#E8503A]"
                    />
                  </div>
                  <div>
                    <label htmlFor="admin-reset-password" className="block text-xs font-bold text-[#E3E9D8] mb-1">
                      Re-enter Admin Password
                    </label>
                    <input
                      id="admin-reset-password"
                      type="password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="Admin password"
                      autoComplete="current-password"
                      className="w-full px-3 py-2 rounded-lg bg-[#0C2A24] border border-[#2C6152] text-xs text-white focus:outline-none focus:border-[#E8503A]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetting || resetConfirmText.trim() !== "RESET DABARU" || !resetPassword}
                    className="px-4 py-2 rounded-lg bg-[#C92A2A] hover:bg-[#E03131] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-extrabold text-white transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    {resetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    Reset All Data to Day-1
                  </button>
                </form>
              )}

              {resetMessage && (
                <div
                  className={`mt-3 rounded-lg px-3 py-2 text-xs font-semibold border ${
                    resetMessage.type === "ok"
                      ? "bg-[#35B57C]/15 border-[#35B57C]/40 text-[#B8E16F]"
                      : "bg-[#E8503A]/15 border-[#E8503A]/40 text-[#FF8585]"
                  }`}
                >
                  {resetMessage.text}
                </div>
              )}
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {activeTab === "users" && (
          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-[520px] flex-wrap sm:flex-nowrap">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-[#A9C2B4] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search username, Zilla, or email..."
                    className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-[#0C2A24] border border-[#2C6152] text-xs text-white focus:outline-none focus:border-[#35B57C]"
                  />
                  {usersLoading && (
                    <Loader2 className="w-3.5 h-3.5 text-[#35B57C] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                  )}
                </div>

                <select
                  aria-label="Sort users"
                  value={usersSort}
                  onChange={(e) => {
                    setUsersSort(e.target.value as AdminUserSort);
                    setUsersPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0C2A24] border border-[#2C6152] text-xs font-semibold text-[#E3E9D8] focus:outline-none focus:border-[#35B57C] cursor-pointer"
                >
                  <option value="last_seen">Sort: Last Seen</option>
                  <option value="games">Sort: Most Games</option>
                  <option value="elo">Sort: Highest ELO</option>
                  <option value="newest">Sort: Newest</option>
                </select>
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {(["all", "registered", "guest", "played", "friend", "online"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setUserFilter(f);
                      setUsersPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold capitalize cursor-pointer ${
                      userFilter === f
                        ? f === "friend"
                          ? "bg-[#A855F7] text-white"
                          : "bg-[#35B57C] text-white"
                        : "bg-[#092019] text-[#E3E9D8] hover:text-white"
                    }`}
                  >
                    {f === "played" ? "Played ≥1" : f === "friend" ? "Friend Link" : f}
                  </button>
                ))}
              </div>
            </div>

            {usersError && (
              <div className="rounded-lg bg-[#E8503A]/15 border border-[#E8503A]/40 px-3 py-2 text-xs text-[#FCA5A5]">
                {usersError}
              </div>
            )}

            <div className="overflow-x-auto dabaru-scroll rounded-lg border border-[#2C6152] bg-[#092019]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#123A31] border-b border-[#2C6152] text-[11px] text-[#E3E9D8]">
                  <tr>
                    <th className="py-2 px-3">Username</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Zilla</th>
                    <th className="py-2 px-2 text-right">ELO</th>
                    <th className="py-2 px-2 text-right">W-L-D</th>
                    <th className="py-2 px-2 text-center" title="Friend Link / Random PvP / AI Bot">Modes (F/P/A)</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-3 text-right">Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {usersLoading && usersList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#A9C2B4]">
                        <Loader2 className="w-5 h-5 animate-spin text-[#35B57C] mx-auto" />
                      </td>
                    </tr>
                  ) : usersList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-[#A9C2B4]">
                        No users match this filter.
                      </td>
                    </tr>
                  ) : (
                    usersList.map((u) => (
                      <tr key={u.id} className="border-b border-[#0C2A24] last:border-b-0 hover:bg-[#2B2926]">
                        <td className="py-2 px-3">
                          <div className="font-bold text-white">{u.nickname}</div>
                          {u.email && <div className="text-[11px] text-[#A9C2B4]">{u.email}</div>}
                        </td>
                        <td className="py-2 px-2">
                          {u.isRegistered ? (
                            <span className="px-1.5 py-0.5 rounded bg-[#35B57C]/20 text-[#7BE0AE] text-[11px] font-bold">
                              Account
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-[#1B4A3F] text-[#E3E9D8] text-[11px] font-semibold">
                              Guest
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-[#F9B233] font-semibold">{u.zillaName}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-[#35B57C]">{u.personalElo}</td>
                        <td className="py-2 px-2 text-right font-mono text-[#E3E9D8]">
                          {u.wins}-{u.losses}-{u.draws}
                        </td>
                        <td className="py-2 px-2 text-center font-mono text-xs whitespace-nowrap">
                          <span className={u.friendGames > 0 ? "text-[#C084FC] font-bold" : "text-[#6E6B66]"}>
                            {u.friendGames}
                          </span>
                          <span className="text-[#5C5953]">/</span>
                          <span className={u.randomHumanGames > 0 ? "text-[#60A5FA] font-bold" : "text-[#6E6B66]"}>
                            {u.randomHumanGames}
                          </span>
                          <span className="text-[#5C5953]">/</span>
                          <span className={u.aiGames > 0 ? "text-[#35B57C] font-bold" : "text-[#6E6B66]"}>
                            {u.aiGames}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          {u.online ? (
                            <span className="text-[#35B57C] font-bold capitalize">● {u.activity}</span>
                          ) : (
                            <span className="text-[#787570]">Offline</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#A9C2B4]">{timeAgo(u.lastSeen)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 text-xs text-[#A9C2B4]">
              <span className="font-mono">
                {usersTotal === 0
                  ? "Showing 0 of 0 users"
                  : `Showing ${formatNumber((usersPage - 1) * ADMIN_PAGE_SIZE + 1)}–${formatNumber(
                      Math.min(usersPage * ADMIN_PAGE_SIZE, usersTotal)
                    )} of ${formatNumber(usersTotal)} users`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={usersPage <= 1 || usersLoading}
                  onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] disabled:opacity-45 disabled:cursor-not-allowed border border-[#2C6152] text-[#E3E9D8] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <span className="px-2 font-mono text-[#E3E9D8]">
                  Page {usersPage} of {usersTotalPages}
                </span>
                <button
                  type="button"
                  disabled={usersPage >= usersTotalPages || usersLoading}
                  onClick={() => setUsersPage((p) => Math.min(usersTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] disabled:opacity-45 disabled:cursor-not-allowed border border-[#2C6152] text-[#E3E9D8] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MATCHES TAB */}
        {activeTab === "matches" && (
          <div className="rounded-xl bg-[#123A31] border border-[#2C6152] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="relative flex-1 min-w-[200px] max-w-[340px]">
                <Search className="w-3.5 h-3.5 text-[#A9C2B4] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={matchSearch}
                  onChange={(e) => setMatchSearch(e.target.value)}
                  placeholder="Search player, Zilla, or room code..."
                  className="w-full pl-8 pr-8 py-1.5 rounded-lg bg-[#0C2A24] border border-[#2C6152] text-xs text-white focus:outline-none focus:border-[#35B57C]"
                />
                {matchesLoading && (
                  <Loader2 className="w-3.5 h-3.5 text-[#35B57C] animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                )}
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {([
                  { id: "all" as const, label: "All", activeCls: "bg-[#35B57C] text-white" },
                  { id: "friend" as const, label: `Friend Link (${data?.matchModes.friend.matches ?? 0})`, activeCls: "bg-[#A855F7] text-white" },
                  { id: "queue" as const, label: `Random PvP (${data?.matchModes.randomHuman.matches ?? 0})`, activeCls: "bg-[#60A5FA] text-[#0B1220]" },
                  { id: "ai" as const, label: `AI Bot (${data?.matchModes.ai.matches ?? 0})`, activeCls: "bg-[#35B57C] text-white" },
                ]).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setMatchModeFilter(f.id);
                      setMatchesPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                      matchModeFilter === f.id ? f.activeCls : "bg-[#092019] text-[#E3E9D8] hover:text-white"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {matchesError && (
              <div className="rounded-lg bg-[#E8503A]/15 border border-[#E8503A]/40 px-3 py-2 text-xs text-[#FCA5A5]">
                {matchesError}
              </div>
            )}

            <div className="overflow-x-auto dabaru-scroll rounded-lg border border-[#2C6152] bg-[#092019]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#123A31] border-b border-[#2C6152] text-[11px] text-[#E3E9D8]">
                  <tr>
                    <th className="py-2 px-3">Source</th>
                    <th className="py-2 px-2">Player</th>
                    <th className="py-2 px-2">Opponent</th>
                    <th className="py-2 px-2">Mode</th>
                    <th className="py-2 px-2">Result</th>
                    <th className="py-2 px-2 text-right">Moves</th>
                    <th className="py-2 px-2 text-right">Zilla Δ</th>
                    <th className="py-2 px-3 text-right">When</th>
                  </tr>
                </thead>
                <tbody>
                  {matchesLoading && matchesList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#A9C2B4]">
                        <Loader2 className="w-5 h-5 animate-spin text-[#35B57C] mx-auto" />
                      </td>
                    </tr>
                  ) : matchesList.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-[#A9C2B4]">
                        {matchModeFilter === "all" && !debouncedMatchSearch
                          ? "No matches recorded yet."
                          : "No matches match this filter."}
                      </td>
                    </tr>
                  ) : (
                    matchesList.map((m) => (
                      <tr key={m.id} className="border-b border-[#0C2A24] last:border-b-0 hover:bg-[#2B2926]">
                        <td className="py-2 px-3 whitespace-nowrap">
                          {m.matchMode === "friend" ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#A855F7]/20 border border-[#A855F7]/35 text-[#D8B4FE] text-[11px] font-bold">
                              <Link2 className="w-3 h-3" />
                              <span>Friend</span>
                              {m.roomId && (
                                <span className="font-mono text-[11px] text-[#C084FC] opacity-90">{m.roomId}</span>
                              )}
                            </span>
                          ) : m.matchMode === "queue" ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#60A5FA]/15 border border-[#60A5FA]/35 text-[#93C5FD] text-[11px] font-bold">
                              Random PvP
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1B4A3F] text-[#E3E9D8] text-[11px] font-bold">
                              AI Bot
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <span className="font-bold text-white">{m.playerName}</span>{" "}
                          <span className="text-[#A9C2B4]">({m.playerZilla})</span>
                        </td>
                        <td className="py-2 px-2">
                          <span className="text-[#E3E9D8]">{m.opponentName}</span>
                          {m.opponentZilla && (
                            <span className="ml-1 text-[#A9C2B4]">({m.opponentZilla})</span>
                          )}
                        </td>
                        <td className="py-2 px-2 font-mono text-[#F9B233]">{m.timeControl}</td>
                        <td className="py-2 px-2">
                          <span
                            className={`font-bold uppercase text-[11px] ${
                              m.outcome === "win"
                                ? "text-[#35B57C]"
                                : m.outcome === "loss"
                                  ? "text-[#FF8585]"
                                  : "text-[#F9B233]"
                            }`}
                          >
                            {m.outcome}
                          </span>{" "}
                          <span className="text-[#A9C2B4]">{m.reason}</span>
                        </td>
                        <td
                          className="py-2 px-2 text-right font-mono text-[#E3E9D8]"
                          title={`${m.movesCount} plies`}
                        >
                          {Math.ceil(m.movesCount / 2)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold">
                          <span className={m.zillaDelta >= 0 ? "text-[#35B57C]" : "text-[#FF8585]"}>
                            {m.zillaDelta >= 0 ? `+${m.zillaDelta}` : m.zillaDelta}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#A9C2B4]">{timeAgo(m.createdAt)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 text-xs text-[#A9C2B4]">
              <span className="font-mono">
                {matchesTotal === 0
                  ? "Showing 0 of 0 matches"
                  : `Showing ${formatNumber((matchesPage - 1) * ADMIN_PAGE_SIZE + 1)}–${formatNumber(
                      Math.min(matchesPage * ADMIN_PAGE_SIZE, matchesTotal)
                    )} of ${formatNumber(matchesTotal)} matches`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={matchesPage <= 1 || matchesLoading}
                  onClick={() => setMatchesPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] disabled:opacity-45 disabled:cursor-not-allowed border border-[#2C6152] text-[#E3E9D8] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <span className="px-2 font-mono text-[#E3E9D8]">
                  Page {matchesPage} of {matchesTotalPages}
                </span>
                <button
                  type="button"
                  disabled={matchesPage >= matchesTotalPages || matchesLoading}
                  onClick={() => setMatchesPage((p) => Math.min(matchesTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded-md bg-[#092019] hover:bg-[#1B4A3F] disabled:opacity-45 disabled:cursor-not-allowed border border-[#2C6152] text-[#E3E9D8] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* FRIENDS TAB */}
        {activeTab === "friends" && (
          <AdminFriendsPanel
            refreshKey={feedbackRefreshKey}
            onUnauthorized={handleFeedbackUnauthorized}
            onInspectUser={handleInspectUser}
            onSummaryChange={handleFriendsSummaryChange}
          />
        )}

        {/* ANALYZER TAB */}
        {activeTab === "analysis" && (
          <AdminAnalysisPanel
            refreshKey={feedbackRefreshKey}
            onUnauthorized={handleFeedbackUnauthorized}
            onSummaryChange={handleAnalysisSummaryChange}
          />
        )}

        {/* FEEDBACK TAB */}
        {activeTab === "feedback" && (
          <AdminFeedbackPanel
            refreshKey={feedbackRefreshKey}
            onSummaryChange={handleFeedbackSummaryChange}
            onUnauthorized={handleFeedbackUnauthorized}
          />
        )}

        {/* FAIR PLAY / REPORTS TAB */}
        {activeTab === "reports" && (
          <AdminReportsPanel
            refreshKey={feedbackRefreshKey}
            onCountsChange={handleReportCountsChange}
            onUnauthorized={handleFeedbackUnauthorized}
          />
        )}
      </main>
    </div>
  );
}
