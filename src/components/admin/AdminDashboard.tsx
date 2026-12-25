"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Calendar,
  Clock,
  Crown,
  Flame,
  Gamepad2,
  Hourglass,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Shield,
  Swords,
  Timer,
  Trash2,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Zap,
} from "lucide-react";
import { TIME_CONTROL_IDS, type TimeControlId } from "@/lib/timeControls";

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
  aiMatches: number;
  playSeconds: number;
  avgMoves: number;
  sharePct: number;
}

interface AdminOverview {
  generatedAt: string;
  timezone: string;
  live: {
    onlineNow: number;
    playingNow: number;
    searchingNow: number;
    lobbyNow: number;
    activeLiveRooms: number;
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
    peakHour: { hour: number; label: string; matches: number; humanMatches: number; aiMatches: number; playSeconds: number } | null;
    topPeakHours: Array<{ hour: number; label: string; matches: number; humanMatches: number; aiMatches: number; playSeconds: number }>;
    peakDay: { dayIdx: number; day: string; matches: number; playSeconds: number } | null;
    hourlyActivity: Array<{
      hour: number;
      label: string;
      matches: number;
      humanMatches: number;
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
    dailyTrend: Array<{ date: string; label: string; matches: number; newUsers: number; playSeconds: number }>;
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
    winStreak: number;
    bestStreak: number;
    online: boolean;
    activity: string | null;
    createdAt: string;
    lastSeen: string;
  }>;
  recentMatches: Array<{
    id: number;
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
  }>;
}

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
    accentText: "text-[#F5B731]",
    barBg: "bg-[#F5B731]",
    borderHover: "border-[#F5B731]/35",
    badgeBg: "bg-[#F5B731]/15 text-[#F5B731]",
  },
  "3+0": {
    accentText: "text-[#81B64C]",
    barBg: "bg-[#81B64C]",
    borderHover: "border-[#81B64C]/35",
    badgeBg: "bg-[#81B64C]/18 text-[#9AE05E]",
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
  checkmate: { label: "Checkmates", color: "text-[#9AE05E]", bar: "bg-[#81B64C]" },
  timeout: { label: "Timeouts", color: "text-[#F5B731]", bar: "bg-[#F5B731]" },
  resign: { label: "Resigns", color: "text-[#FF8585]", bar: "bg-[#E05A5A]" },
  draw: { label: "Draws", color: "text-[#D4D2CC]", bar: "bg-[#9B9892]" },
  other: { label: "Other", color: "text-[#9B9892]", bar: "bg-[#5C5953]" },
};

export function AdminDashboard() {
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [userFilter, setUserFilter] = useState<"all" | "registered" | "guest" | "played" | "online">("all");
  const [userSearch, setUserSearch] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "users" | "matches">("overview");

  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const checkSession = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/session", { cache: "no-store" });
      const s = (await res.json()) as { configured?: boolean; authenticated?: boolean };
      setConfigured(Boolean(s.configured));
      setAuthenticated(Boolean(s.authenticated));
    } finally {
      setChecking(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as AdminOverview;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (!authenticated) return;
    loadOverview();
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        loadOverview();
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [authenticated, autoRefresh, loadOverview]);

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

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    return data.users.filter((u) => {
      if (userFilter === "registered" && !u.isRegistered) return false;
      if (userFilter === "guest" && u.isRegistered) return false;
      if (userFilter === "played" && u.wins + u.losses + u.draws === 0) return false;
      if (userFilter === "online" && !u.online) return false;
      if (!q) return true;
      return (
        u.nickname.toLowerCase().includes(q) ||
        u.zillaName.toLowerCase().includes(q) ||
        (u.email?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [data, userFilter, userSearch]);

  if (checking) {
    return (
      <div className="min-h-dvh bg-[#262421] flex items-center justify-center text-[#BABABA]">
        <Loader2 className="w-6 h-6 animate-spin text-[#81B64C]" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-dvh bg-[#302E2B] flex items-center justify-center p-4">
        <div className="w-full max-w-[390px] rounded-2xl bg-[#262421] border border-[#3F3D38] shadow-[0_24px_64px_rgba(0,0,0,0.6)] p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-[#81B64C]/20 border border-[#81B64C]/50 flex items-center justify-center">
              <Shield className="w-5 h-5 text-[#81B64C]" />
            </div>
            <div>
              <h1 className="text-lg font-black text-white leading-tight">Dabaru Admin Console</h1>
              <p className="text-xs text-[#BABABA]">Private live analytics &amp; operations</p>
            </div>
          </div>

          {!configured ? (
            <div className="rounded-xl bg-[#4A3A1A]/50 border border-[#F5B731]/40 p-4 text-xs text-[#FDE39C] space-y-2">
              <p className="font-bold">ADMIN_PASSWORD is not set yet.</p>
              <p className="text-[#E5D4A0] leading-relaxed">
                Add <code className="px-1.5 py-0.5 rounded bg-black/30 font-mono">ADMIN_PASSWORD</code> in your Vercel (and Hostinger) Environment Variables, redeploy, and sign in here.
              </p>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <label htmlFor="admin-pw" className="block text-[11px] font-bold uppercase tracking-wider text-[#BABABA] mb-1.5">
                  Admin Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8E8B86] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-pw"
                    type="password"
                    required
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your admin password"
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-[#1A1815] border border-[#3F3D38] text-sm text-white focus:outline-none focus:border-[#81B64C]"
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

          <div className="mt-5 pt-4 border-t border-[#3A3833] text-center">
            <Link href="/" className="text-xs font-semibold text-[#BABABA] hover:text-white inline-flex items-center gap-1">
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
    <div className="min-h-dvh bg-[#302E2B] text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-[#262421] border-b border-[#3A3833] px-4 h-14 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#81B64C] flex items-center justify-center shadow-[0_2px_0_#45753C] shrink-0">
            <Shield className="w-4 h-4 text-white" />
          </div>
          <div className="leading-tight truncate">
            <div className="font-black text-base text-white">Dabaru Admin</div>
            <div className="text-[10px] text-[#BABABA]">Live Hostinger MySQL Telemetry · BST (UTC+6)</div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-2.5 py-1.5 rounded-md border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
              autoRefresh
                ? "bg-[#81B64C]/18 border-[#81B64C]/50 text-[#9AE05E]"
                : "bg-[#201E1B] border-[#3A3833] text-[#BABABA]"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${autoRefresh ? "bg-[#81B64C] animate-pulse" : "bg-[#787570]"}`} />
            <span className="hidden sm:inline">{autoRefresh ? "Auto 20s" : "Paused"}</span>
          </button>

          <button
            type="button"
            onClick={loadOverview}
            aria-label="Refresh telemetry"
            className="p-2 rounded-md bg-[#201E1B] hover:bg-[#383531] border border-[#3A3833] text-[#BABABA] hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          <Link
            href="/"
            className="px-2.5 py-1.5 rounded-md bg-[#302E2B] hover:bg-[#3B3935] border border-[#3A3833] text-xs font-bold text-[#E5E3DE] hidden sm:inline-flex items-center gap-1"
          >
            <Swords className="w-3.5 h-3.5 text-[#81B64C]" /> Arena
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
        {/* Sub-Navigation */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex rounded-lg bg-[#262421] border border-[#3A3833] p-0.5">
            {[
              { id: "overview" as const, label: "Overview & Peak Hours", icon: Activity },
              { id: "users" as const, label: `Users (${formatNumber(data?.usersSummary.totalUsers ?? 0)})`, icon: Users },
              { id: "matches" as const, label: `Matches (${formatNumber(data?.matchesSummary.totalMatches ?? 0)})`, icon: Gamepad2 },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeTab === t.id ? "bg-[#81B64C] text-white" : "text-[#BABABA] hover:text-white"
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>

          {data && (
            <span className="text-[11px] text-[#9B9892] font-mono">
              Updated {timeAgo(data.generatedAt)} · {data.timezone}
            </span>
          )}
        </div>

        {/* SECTION 1: 6-Card Executive KPI Strip */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Online Now</span>
              <span className="w-2 h-2 rounded-full bg-[#81B64C] animate-pulse" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-[#81B64C] mt-1">
              {formatNumber(data?.live.onlineNow ?? 0)}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.live.playingNow ?? 0} play · {data?.live.searchingNow ?? 0} q · {data?.live.lobbyNow ?? 0} lobby
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Total Users</span>
              <Users className="w-3.5 h-3.5 text-[#F5B731]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
              {formatNumber(data?.usersSummary.totalUsers ?? 0)}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              <strong className="text-[#9AE05E]">{data?.usersSummary.usersPlayedAtLeastOne ?? 0}</strong> played ({data?.engagement?.activationPct ?? 0}%)
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Registered</span>
              <UserCheck className="w-3.5 h-3.5 text-[#81B64C]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
              {formatNumber(data?.usersSummary.registeredUsers ?? 0)}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.engagement?.registeredPct ?? 0}% conv · +{data?.usersSummary.newUsersToday ?? 0} today
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Total Matches</span>
              <Swords className="w-3.5 h-3.5 text-[#F5B731]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
              {formatNumber(data?.matchesSummary.totalMatches ?? 0)}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {formatNumber(data?.matchesSummary.matchesToday ?? 0)} today · {data?.engagement?.avgMatchesPerPlayer ?? 0}/player
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Est. Playtime</span>
              <Hourglass className="w-3.5 h-3.5 text-[#60A5FA]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-[#60A5FA] mt-1">
              {data?.playtime ? formatPlaytime(data.playtime.totalPlaySeconds) : "0m"}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.playtime ? formatPlaytime(data.playtime.todayPlaySeconds) : "0m"} today · avg {formatDuration(data?.playtime?.avgDurationSec ?? 0)}
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Peak Hour (BST)</span>
              <Flame className="w-3.5 h-3.5 text-[#F5B731]" />
            </div>
            <div className="font-mono text-2xl sm:text-3xl font-black text-[#F5B731] mt-1">
              {data?.peak.peakHour ? data.peak.peakHour.label : "—"}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.peak.peakHour ? `${data.peak.peakHour.matches}m` : "0m"} · {data?.matchesSummary.districtsActivated ?? 0}/64 Zillas
            </div>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === "overview" && data && (
          <div className="space-y-6">
            {/* SECTION 2: Dedicated Time Control Slots (1+0, 3+0, 5+0, 10+0) */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                  <Timer className="w-4 h-4 text-[#F5B731]" />
                  Time Control Breakdown
                </h2>
                <span className="text-[11px] text-[#9B9892]">
                  Estimated playtime derived from mode clock, move count &amp; ending type
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {TIME_CONTROL_IDS.map((tcId) => {
                  const tc = data.byTimeControl[tcId];
                  const style = TC_STYLES[tcId];
                  const Icon = tcId === "1+0" ? Zap : tcId === "10+0" ? Timer : Clock;
                  return (
                    <div
                      key={tcId}
                      className={`rounded-xl bg-[#262421] border ${style.borderHover} p-4 flex flex-col gap-3`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-extrabold ${style.badgeBg}`}>
                          <Icon className="w-3.5 h-3.5" />
                          {tc.label} {tc.modeName}
                        </span>
                        <span className="font-mono text-xs font-bold text-[#D4D2CC]">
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
                          <div className="text-[10px] text-[#9B9892]">est. played</div>
                        </div>
                      </div>

                      <div className="h-1.5 rounded-full bg-[#1B1916] overflow-hidden">
                        <div
                          style={{ width: `${tc.sharePct > 0 ? Math.max(4, tc.sharePct) : 0}%` }}
                          className={`h-full rounded-full ${style.barBg}`}
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#34322D] text-[11px]">
                        <div>
                          <div className="text-[9px] uppercase text-[#8E8B86]">Today</div>
                          <div className="font-mono font-bold text-white">{tc.matchesToday}</div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-[#8E8B86]">Avg Moves</div>
                          <div className="font-mono font-bold text-white">{tc.avgMoves}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[9px] uppercase text-[#8E8B86]">PvP / AI</div>
                          <div className="font-mono font-bold">
                            <span className="text-[#60A5FA]">{tc.humanMatches}</span>
                            <span className="text-[#6E6B66]"> / </span>
                            <span className="text-[#81B64C]">{tc.aiMatches}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* SECTION 3: Human vs Human (PvP) vs AI Bot Split */}
            <section className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                  <Swords className="w-4 h-4 text-[#60A5FA]" />
                  Human vs Human (PvP) vs AI Bot Matches
                </h2>
                <div className="flex items-center gap-3 text-[11px] font-mono font-bold">
                  <span className="text-[#60A5FA]">PvP {data.pvpVsAi.human.sharePct}%</span>
                  <span className="text-[#81B64C]">AI {data.pvpVsAi.ai.sharePct}%</span>
                </div>
              </div>

              {/* Combined share bar */}
              <div className="h-3 rounded-full bg-[#1B1916] overflow-hidden flex">
                <div
                  style={{ width: `${data.pvpVsAi.human.sharePct}%` }}
                  className="h-full bg-[#60A5FA] transition-all"
                  title={`Human vs Human: ${data.pvpVsAi.human.matches} (${data.pvpVsAi.human.sharePct}%)`}
                />
                <div
                  style={{ width: `${data.pvpVsAi.ai.sharePct}%` }}
                  className="h-full bg-[#81B64C] transition-all"
                  title={`Player vs AI: ${data.pvpVsAi.ai.matches} (${data.pvpVsAi.ai.sharePct}%)`}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Human vs Human Card */}
                <div className="rounded-xl bg-[#201E1B] border border-[#60A5FA]/35 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-[#60A5FA]/15 border border-[#60A5FA]/40 flex items-center justify-center">
                        <Users className="w-4 h-4 text-[#60A5FA]" />
                      </div>
                      <div>
                        <div className="text-sm font-extrabold text-white">Human vs Human (PvP)</div>
                        <div className="text-[11px] text-[#9B9892]">
                          Live PvP Rooms: <strong className="text-[#60A5FA]">{data.live.activeLiveRooms}</strong> · Waiting Friend Links: <strong className="text-white">{data.live.waitingFriendRooms}</strong>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-2xl font-black text-[#60A5FA]">
                        {formatNumber(data.pvpVsAi.human.matches)}
                      </div>
                      <div className="text-[10px] font-mono text-[#9B9892]">
                        {data.pvpVsAi.human.matchesToday} today
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#262421] p-2 border border-[#34322D]">
                      <div className="text-[10px] uppercase text-[#8E8B86]">Est. Time</div>
                      <div className="font-mono text-sm font-bold text-white">{formatPlaytime(data.pvpVsAi.human.playSeconds)}</div>
                    </div>
                    <div className="rounded-lg bg-[#262421] p-2 border border-[#34322D]">
                      <div className="text-[10px] uppercase text-[#8E8B86]">Avg Moves</div>
                      <div className="font-mono text-sm font-bold text-white">{data.pvpVsAi.human.avgMoves}</div>
                    </div>
                    <div className="rounded-lg bg-[#262421] p-2 border border-[#34322D]">
                      <div className="text-[10px] uppercase text-[#8E8B86]">Timeouts</div>
                      <div className="font-mono text-sm font-bold text-[#F5B731]">{data.pvpVsAi.human.outcomes.timeout}</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#BABABA] pt-1 font-mono flex-wrap gap-2">
                    <span>Mate: <strong className="text-[#9AE05E]">{data.pvpVsAi.human.outcomes.checkmate}</strong></span>
                    <span>Resign: <strong className="text-[#FF8585]">{data.pvpVsAi.human.outcomes.resign}</strong></span>
                    <span>Timeout: <strong className="text-[#F5B731]">{data.pvpVsAi.human.outcomes.timeout}</strong></span>
                    <span>Draw: <strong className="text-white">{data.pvpVsAi.human.outcomes.draw}</strong></span>
                  </div>
                </div>

                {/* Player vs AI Bot Card */}
                <div className="rounded-xl bg-[#201E1B] border border-[#81B64C]/35 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-lg bg-[#81B64C]/18 border border-[#81B64C]/45 flex items-center justify-center">
                        <Bot className="w-4 h-4 text-[#81B64C]" />
                      </div>
                      <div>
                        <div className="text-sm font-extrabold text-white">Player vs AI Bot</div>
                        <div className="text-[11px] text-[#9B9892]">
                          Avg AI Ladder Rating: <strong className="text-[#F5B731]">{data.pvpVsAi.ai.avgAiRating}</strong> · Avg Player ELO: <strong className="text-white">{data.engagement.avgElo}</strong>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-2xl font-black text-[#81B64C]">
                        {formatNumber(data.pvpVsAi.ai.matches)}
                      </div>
                      <div className="text-[10px] font-mono text-[#9B9892]">
                        {data.pvpVsAi.ai.matchesToday} today
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#262421] p-2 border border-[#34322D]">
                      <div className="text-[10px] uppercase text-[#8E8B86]">Est. Time</div>
                      <div className="font-mono text-sm font-bold text-white">{formatPlaytime(data.pvpVsAi.ai.playSeconds)}</div>
                    </div>
                    <div className="rounded-lg bg-[#262421] p-2 border border-[#34322D]">
                      <div className="text-[10px] uppercase text-[#8E8B86]">Avg Moves</div>
                      <div className="font-mono text-sm font-bold text-white">{data.pvpVsAi.ai.avgMoves}</div>
                    </div>
                    <div className="rounded-lg bg-[#262421] p-2 border border-[#34322D]">
                      <div className="text-[10px] uppercase text-[#8E8B86]">Human Win%</div>
                      <div className="font-mono text-sm font-bold text-[#9AE05E]">{data.pvpVsAi.ai.humanWinRate}%</div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#BABABA] pt-1 font-mono flex-wrap gap-2">
                    <span>Player W: <strong className="text-[#9AE05E]">{data.pvpVsAi.ai.humanWins}</strong></span>
                    <span>Player L: <strong className="text-[#FF8585]">{data.pvpVsAi.ai.humanLosses}</strong></span>
                    <span>Draw: <strong className="text-white">{data.pvpVsAi.ai.humanDraws}</strong></span>
                    <span>Timeout: <strong className="text-[#F5B731]">{data.pvpVsAi.ai.outcomes.timeout}</strong></span>
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 4: Peak Hours & Activity Timing */}
            <section className="space-y-4">
              {/* 24-Hour Stacked Peak Chart */}
              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3 mb-4 flex-wrap">
                  <div>
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#F5B731]" />
                      24-Hour Peak Playing Activity (Bangladesh Time / BST)
                    </h2>
                    <p className="text-[11px] text-[#9B9892] mt-0.5">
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
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                          idx === 0
                            ? "bg-[#F5B731]/18 border-[#F5B731]/55 text-[#F5B731]"
                            : "bg-[#201E1B] border-[#3A3833] text-[#D4D2CC] hover:border-[#81B64C]"
                        }`}
                      >
                        #{idx + 1} {ph.label} ({ph.matches})
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected / Peak Hour Inspection Bar */}
                {inspectedHour && (
                  <div className="mb-3 rounded-lg bg-[#201E1B] border border-[#3A3833] px-3.5 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                    <div className="flex items-center gap-2 font-bold text-white">
                      <Flame className="w-3.5 h-3.5 text-[#F5B731]" />
                      <span>{inspectedHour.label} BST</span>
                      {data.peak.peakHour?.hour === inspectedHour.hour && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F5B731]/20 text-[#F5B731] text-[9px] uppercase font-extrabold">
                          Peak
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 font-mono text-[11px] flex-wrap">
                      <span className="text-white">Total: <strong>{inspectedHour.matches}</strong></span>
                      <span className="text-[#60A5FA]">PvP: <strong>{inspectedHour.humanMatches}</strong></span>
                      <span className="text-[#81B64C]">AI: <strong>{inspectedHour.aiMatches}</strong></span>
                      <span className="text-[#F5B731]">Est. Time: <strong>{formatPlaytime(inspectedHour.playSeconds)}</strong></span>
                    </div>
                  </div>
                )}

                {/* Legend */}
                <div className="flex items-center gap-4 text-[10px] font-bold uppercase tracking-wider text-[#9B9892] mb-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#60A5FA]" /> Human PvP
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#81B64C]" /> AI Bot
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs ring-2 ring-[#F5B731]" /> Peak Hour
                  </span>
                </div>

                {/* Stacked Bar Chart */}
                <div className="grid grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))] gap-1 items-end h-[175px] pt-2">
                  {data.peak.hourlyActivity.map((h) => {
                    const totalPct = h.matches > 0 ? Math.max(8, Math.round((h.matches / maxHourMatches) * 100)) : 3;
                    const pvpShare = h.matches > 0 ? (h.humanMatches / h.matches) * 100 : 0;
                    const isPeak = data.peak.peakHour?.hour === h.hour && h.matches > 0;
                    const isSelected = selectedHour === h.hour;
                    return (
                      <button
                        key={h.hour}
                        type="button"
                        onMouseEnter={() => setSelectedHour(h.hour)}
                        onClick={() => setSelectedHour(h.hour)}
                        title={`${h.label}: ${h.matches} matches (${h.humanMatches} PvP, ${h.aiMatches} AI, ${formatPlaytime(h.playSeconds)})`}
                        className="flex flex-col items-center justify-end h-full group cursor-pointer focus:outline-none"
                      >
                        <div
                          style={{ height: `${totalPct}%` }}
                          className={`w-full rounded-t-[3px] overflow-hidden flex flex-col justify-end transition-all ${
                            isPeak
                              ? "ring-2 ring-[#F5B731]"
                              : isSelected
                                ? "ring-1 ring-white/70"
                                : "group-hover:brightness-115"
                          } ${h.matches === 0 ? "bg-[#383531]" : "bg-[#81B64C]"}`}
                        >
                          {h.matches > 0 && (
                            <div
                              style={{ height: `${pvpShare}%` }}
                              className="w-full bg-[#60A5FA]"
                            />
                          )}
                        </div>
                        <span
                          className={`text-[9px] font-mono mt-1 leading-none ${
                            isPeak ? "text-[#F5B731] font-bold" : "text-[#8E8B86]"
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
                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#81B64C]" />
                      Last 7 Days (Matches, Hours &amp; New Users)
                    </h3>
                  </div>
                  <div className="space-y-2.5">
                    {data.peak.dailyTrend.map((d) => (
                      <div key={d.date} className="grid grid-cols-[50px_1fr_148px] items-center gap-2.5 text-xs">
                        <span className="font-mono text-[#BABABA]">{d.label}</span>
                        <div className="h-4 rounded bg-[#1E1C19] overflow-hidden">
                          <div
                            style={{ width: `${d.matches > 0 ? Math.max(5, Math.round((d.matches / maxDailyMatches) * 100)) : 0}%` }}
                            className="h-full bg-[#81B64C] rounded"
                          />
                        </div>
                        <span className="font-mono text-right text-[11px] text-[#E5E3DE] whitespace-nowrap">
                          {d.matches}m · <span className="text-[#60A5FA]">{formatPlaytime(d.playSeconds)}</span> · <span className="text-[#9AE05E]">+{d.newUsers}u</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5 space-y-4">
                  <div>
                    <h3 className="font-extrabold text-sm text-white flex items-center gap-2 mb-3">
                      <Calendar className="w-4 h-4 text-[#F5B731]" />
                      Time-of-Day Windows (BST)
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      {data.peak.timeOfDayBuckets.map((b) => (
                        <div key={b.key} className="rounded-lg bg-[#201E1B] border border-[#34322D] p-3">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-white">{b.label}</span>
                            <span className="font-mono text-[#F5B731] font-bold">{b.sharePct}%</span>
                          </div>
                          <div className="text-[10px] text-[#8E8B86] mb-1.5">{b.range}</div>
                          <div className="flex items-baseline justify-between font-mono text-xs">
                            <span className="text-[#9AE05E] font-bold">{b.matches}m</span>
                            <span className="text-[#60A5FA]">{formatPlaytime(b.playSeconds)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#34322D]">
                    <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#9B9892] mb-2">
                      <span>Day of Week Activity</span>
                      <span className="text-[#F5B731]">Peak: {data.peak.peakDay?.day ?? "—"}</span>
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
                                isPeakDay ? "bg-[#F5B731]" : w.matches > 0 ? "bg-[#81B64C]/85" : "bg-[#383531]"
                              }`}
                            />
                            <span className="text-[9px] font-mono text-[#9B9892] mt-1">{w.day}</span>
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
              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#81B64C]" />
                    Player Retention &amp; Engagement
                  </h2>
                  <span className="text-[11px] font-mono text-[#9B9892]">
                    {formatNumber(data.playtime.totalMoves)} total moves
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-lg bg-[#201E1B] border border-[#34322D] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Active 1h</div>
                    <div className="font-mono text-xl font-black text-[#81B64C]">{data.engagement.activeLast1h}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#34322D] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Active 24h</div>
                    <div className="font-mono text-xl font-black text-[#F5B731]">{data.engagement.activeLast24h}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#34322D] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Active 7d</div>
                    <div className="font-mono text-xl font-black text-white">{data.engagement.activeLast7d}</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {[
                    { label: "Total Players", count: data.usersSummary.totalUsers, color: "bg-[#60A5FA]" },
                    { label: "Played ≥ 1 Game", count: data.engagement.playedAtLeastOne, color: "bg-[#81B64C]" },
                    { label: "Returning (≥ 3 Games)", count: data.engagement.played3Plus, color: "bg-[#34D399]" },
                    { label: "Power Players (≥ 10)", count: data.engagement.played10Plus, color: "bg-[#F5B731]" },
                    { label: "Registered Accounts", count: data.usersSummary.registeredUsers, color: "bg-[#C084FC]" },
                  ].map((step) => {
                    const share = data.usersSummary.totalUsers > 0
                      ? Math.round((step.count / data.usersSummary.totalUsers) * 1000) / 10
                      : 0;
                    return (
                      <div key={step.label} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="text-[#D4D2CC] font-semibold">{step.label}</span>
                          <span className="font-mono text-[#E5E3DE]">
                            <strong>{formatNumber(step.count)}</strong>{" "}
                            <span className="text-[#8E8B86]">({share}%)</span>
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

              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <Crown className="w-4 h-4 text-[#F5B731]" />
                    How Matches End
                  </h2>
                  <span className="text-[11px] font-mono text-[#9B9892]">
                    Avg {data.matchesSummary.avgMoves} moves/game
                  </span>
                </div>

                <div className="space-y-3">
                  {data.matchesSummary.outcomeStats
                    .filter((o) => o.key !== "other" || o.count > 0)
                    .map((o) => {
                      const meta = OUTCOME_META[o.key];
                      return (
                        <div key={o.key} className="rounded-lg bg-[#201E1B] border border-[#34322D] p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className={`font-bold ${meta.color}`}>{meta.label}</span>
                            <span className="font-mono text-[#E5E3DE]">
                              <strong>{formatNumber(o.count)}</strong> ({o.sharePct}%) ·{" "}
                              <span className="text-[#9B9892]">avg {o.avgMoves}m</span>
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#181614] overflow-hidden">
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
                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#81B64C]" />
                      Most Active Districts (Top 15)
                    </h2>
                    <span className="text-[11px] font-mono text-[#9B9892]">
                      {data.matchesSummary.districtsActivated}/64 active
                    </span>
                  </div>
                  <div className="space-y-2 text-xs">
                    {data.districts.topActiveZillas.map((z, i) => (
                      <div key={z.id} className="rounded-lg bg-[#201E1B] px-3 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">
                            <span className="font-mono text-[#9B9892] mr-2">#{i + 1}</span>
                            {z.name}
                            {z.online > 0 && (
                              <span className="ml-2 text-[10px] font-bold text-[#81B64C]">● {z.online}</span>
                            )}
                          </span>
                          <span className="font-mono text-[11px] text-[#BABABA] shrink-0">
                            <strong className="text-white">{z.totalGames}g</strong> · {z.playersCount}p ·{" "}
                            <span className="text-[#60A5FA]">{formatPlaytime(z.playSeconds)}</span> ·{" "}
                            <span className="text-[#81B64C]">{z.elo}</span>
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#181614] overflow-hidden">
                          <div
                            style={{ width: `${z.totalGames > 0 ? Math.max(4, Math.round((z.totalGames / maxActiveZillaGames) * 100)) : 0}%` }}
                            className="h-full bg-[#81B64C] rounded-full"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top 15 Zillas by ELO */}
                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-[#F5B731]" />
                      Top 15 Zillas by ELO
                    </h2>
                    <span className="text-[11px] font-mono text-[#9B9892]">ELO · Win% · W-L</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {data.districts.topEloZillas.map((z, i) => (
                      <div key={z.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#201E1B] gap-2">
                        <span className="font-semibold text-white truncate">
                          <span className={`font-mono mr-2 ${i < 3 ? "text-[#F5B731] font-bold" : "text-[#9B9892]"}`}>
                            #{i + 1}
                          </span>
                          {z.name}
                          <span className="ml-1.5 text-[10px] text-[#787570]">{z.division}</span>
                        </span>
                        <span className="font-mono text-[11px] shrink-0">
                          <span className="text-[#81B64C] font-bold">{z.elo}</span>
                          <span className="text-[#F5B731] ml-2">{z.totalGames > 0 ? `${z.winRate}%` : "—"}</span>
                          <span className="text-[#9B9892] ml-2">{z.wins}-{z.losses}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* 8-Division Breakdown */}
                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5 space-y-3">
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#60A5FA]" />
                    All 8 Bangladesh Divisions
                  </h2>
                  <div className="space-y-2 text-xs">
                    {data.divisions.map((dv) => (
                      <div key={dv.name} className="rounded-lg bg-[#201E1B] px-3 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white">
                            {dv.name}
                            <span className="ml-2 text-[10px] font-mono text-[#8E8B86]">
                              {dv.activeDistricts}/{dv.districtsCount} zillas
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-[#BABABA]">
                            <strong className="text-white">{dv.totalGames}g</strong> · {dv.totalPlayers}p ·{" "}
                            <span className="text-[#60A5FA]">{formatPlaytime(dv.playSeconds)}</span> ·{" "}
                            <span className="text-[#F5B731]">{dv.avgElo}</span>
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#181614] overflow-hidden">
                          <div
                            style={{ width: `${dv.totalGames > 0 ? Math.max(4, Math.round((dv.totalGames / maxDivisionGames) * 100)) : 0}%` }}
                            className="h-full bg-[#60A5FA] rounded-full"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {data.unactivatedZillas.length > 0 && (
                    <div className="pt-3 border-t border-[#34322D]">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#F5B731] mb-2">
                        Unactivated Districts ({data.unactivatedZillas.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {data.unactivatedZillas.map((uz) => (
                          <span
                            key={uz.id}
                            className="px-2 py-0.5 rounded bg-[#201E1B] border border-[#3A3833] text-[11px] text-[#BABABA]"
                          >
                            {uz.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Top 10 Most Active Players */}
                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 sm:p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
                      <Flame className="w-4 h-4 text-[#F5B731]" />
                      Top 10 Most Active Players
                    </h2>
                    <span className="text-[11px] font-mono text-[#9B9892]">Games · W-L · ELO</span>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {data.topPlayers.map((p, i) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#201E1B]">
                        <div className="min-w-0 truncate">
                          <span className="font-mono text-[#9B9892] mr-2">#{i + 1}</span>
                          <span className="font-bold text-white">{p.nickname}</span>
                          <span className="ml-1.5 text-[10px] text-[#F5B731]">{p.zillaName}</span>
                          {p.isRegistered && (
                            <span className="ml-1.5 px-1 py-0 rounded bg-[#81B64C]/20 text-[#9AE05E] text-[9px] font-bold">
                              Acct
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] shrink-0 text-right">
                          <strong className="text-white">{p.totalGames}g</strong>
                          <span className="text-[#9B9892] ml-1.5">{p.wins}-{p.losses}</span>
                          <span className="text-[#81B64C] font-bold ml-1.5">{p.personalElo}</span>
                          {p.bestStreak >= 3 && (
                            <span className="text-[#F5B731] ml-1.5">🔥{p.bestStreak}</span>
                          )}
                        </div>
                      </div>
                    ))}
                    {data.topPlayers.length === 0 && (
                      <div className="py-6 text-center text-[#9B9892]">No player matches yet.</div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 7: Danger Zone (Collapsed by Default) */}
            <div className="rounded-xl bg-[#262421] border border-[#E02828]/40 p-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#FF8585] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-extrabold text-sm text-white">Danger Zone</h2>
                    <p className="text-xs text-[#9B9892] mt-0.5">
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
                  className="px-3 py-1.5 rounded-lg text-xs font-bold border border-[#E02828]/50 text-[#FF8585] hover:bg-[#E02828]/15 transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {resetOpen ? "Hide Reset Form" : "Reset Database"}
                </button>
              </div>

              {resetOpen && (
                <form
                  onSubmit={handleResetDatabase}
                  className="mt-4 pt-4 border-t border-[#3A3833] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                >
                  <div>
                    <label className="block text-[11px] font-bold text-[#BABABA] mb-1">
                      Type <span className="font-mono text-[#FF8585]">RESET DABARU</span> to confirm
                    </label>
                    <input
                      type="text"
                      value={resetConfirmText}
                      onChange={(e) => setResetConfirmText(e.target.value)}
                      placeholder="RESET DABARU"
                      autoComplete="off"
                      className="w-full px-3 py-2 rounded-lg bg-[#1A1815] border border-[#3A3833] text-xs font-mono text-white focus:outline-none focus:border-[#E02828]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#BABABA] mb-1">
                      Re-enter Admin Password
                    </label>
                    <input
                      type="password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="Admin password"
                      autoComplete="current-password"
                      className="w-full px-3 py-2 rounded-lg bg-[#1A1815] border border-[#3A3833] text-xs text-white focus:outline-none focus:border-[#E02828]"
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
                      ? "bg-[#81B64C]/15 border-[#81B64C]/40 text-[#B8E16F]"
                      : "bg-[#E02828]/15 border-[#E02828]/40 text-[#FF8585]"
                  }`}
                >
                  {resetMessage.text}
                </div>
              )}
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {activeTab === "users" && data && (
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="relative flex-1 min-w-[200px] max-w-[340px]">
                <Search className="w-3.5 h-3.5 text-[#9B9892] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search username, Zilla, or email..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#1A1815] border border-[#3A3833] text-xs text-white focus:outline-none focus:border-[#81B64C]"
                />
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {(["all", "registered", "guest", "played", "online"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setUserFilter(f)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold capitalize cursor-pointer ${
                      userFilter === f ? "bg-[#81B64C] text-white" : "bg-[#201E1B] text-[#BABABA] hover:text-white"
                    }`}
                  >
                    {f === "played" ? "Played ≥1" : f}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto dabaru-scroll rounded-lg border border-[#3A3833] bg-[#201E1B]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#262421] border-b border-[#3A3833] text-[10px] uppercase tracking-wider text-[#BABABA]">
                  <tr>
                    <th className="py-2 px-3">Username</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Zilla</th>
                    <th className="py-2 px-2 text-right">ELO</th>
                    <th className="py-2 px-2 text-right">W-L-D</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-3 text-right">Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="border-b border-[#302E2B] last:border-b-0 hover:bg-[#2B2926]">
                      <td className="py-2 px-3">
                        <div className="font-bold text-white">{u.nickname}</div>
                        {u.email && <div className="text-[10px] text-[#9B9892]">{u.email}</div>}
                      </td>
                      <td className="py-2 px-2">
                        {u.isRegistered ? (
                          <span className="px-1.5 py-0.5 rounded bg-[#81B64C]/20 text-[#9AE05E] text-[10px] font-bold">
                            Account
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-[#383531] text-[#BABABA] text-[10px] font-semibold">
                            Guest
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-[#F5B731] font-semibold">{u.zillaName}</td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-[#81B64C]">{u.personalElo}</td>
                      <td className="py-2 px-2 text-right font-mono text-[#E5E3DE]">
                        {u.wins}-{u.losses}-{u.draws}
                      </td>
                      <td className="py-2 px-2">
                        {u.online ? (
                          <span className="text-[#81B64C] font-bold capitalize">● {u.activity}</span>
                        ) : (
                          <span className="text-[#787570]">Offline</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[#9B9892]">{timeAgo(u.lastSeen)}</td>
                    </tr>
                  ))}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[#9B9892]">
                        No users match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* MATCHES TAB */}
        {activeTab === "matches" && data && (
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="overflow-x-auto dabaru-scroll rounded-lg border border-[#3A3833] bg-[#201E1B]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#262421] border-b border-[#3A3833] text-[10px] uppercase tracking-wider text-[#BABABA]">
                  <tr>
                    <th className="py-2 px-3">Player</th>
                    <th className="py-2 px-2">Opponent</th>
                    <th className="py-2 px-2">Mode</th>
                    <th className="py-2 px-2">Result</th>
                    <th className="py-2 px-2 text-right">Moves</th>
                    <th className="py-2 px-2 text-right">Zilla Δ</th>
                    <th className="py-2 px-3 text-right">When</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentMatches.map((m) => (
                    <tr key={m.id} className="border-b border-[#302E2B] last:border-b-0 hover:bg-[#2B2926]">
                      <td className="py-2 px-3">
                        <span className="font-bold text-white">{m.playerName}</span>{" "}
                        <span className="text-[#9B9892]">({m.playerZilla})</span>
                      </td>
                      <td className="py-2 px-2">
                        <span className="text-[#E5E3DE]">{m.opponentName}</span>
                        {m.opponentZilla && (
                          <span className="ml-1 text-[#9B9892]">({m.opponentZilla})</span>
                        )}
                        {m.isAI && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-[#383531] text-[9px] font-bold text-[#BABABA]">
                            AI
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2 font-mono text-[#F5B731]">{m.timeControl}</td>
                      <td className="py-2 px-2">
                        <span
                          className={`font-bold uppercase text-[10px] ${
                            m.outcome === "win"
                              ? "text-[#81B64C]"
                              : m.outcome === "loss"
                                ? "text-[#FF8585]"
                                : "text-[#F5B731]"
                          }`}
                        >
                          {m.outcome}
                        </span>{" "}
                        <span className="text-[#9B9892]">{m.reason}</span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-[#BABABA]">{m.movesCount}</td>
                      <td className="py-2 px-2 text-right font-mono font-bold">
                        <span className={m.zillaDelta >= 0 ? "text-[#81B64C]" : "text-[#FF8585]"}>
                          {m.zillaDelta >= 0 ? `+${m.zillaDelta}` : m.zillaDelta}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[#9B9892]">{timeAgo(m.createdAt)}</td>
                    </tr>
                  ))}
                  {data.recentMatches.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-[#9B9892]">
                        No matches recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
