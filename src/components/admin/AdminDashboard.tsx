"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Clock,
  Flame,
  Gamepad2,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Shield,
  Swords,
  Trash2,
  Trophy,
  UserCheck,
  Users,
} from "lucide-react";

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
  matchesSummary: {
    totalMatches: number;
    matchesToday: number;
    humanMatches: number;
    aiMatches: number;
    bulletMatches: number;
    blitzMatches: number;
    rapidMatches?: number;
    avgMoves: number;
    outcomes: {
      checkmate: number;
      resign: number;
      timeout: number;
      draw: number;
      other: number;
    };
    districtsActivated: number;
  };
  peak: {
    peakHour: { hour: number; label: string; matches: number } | null;
    peakDay: { dayIdx: number; day: string; matches: number } | null;
    hourlyActivity: Array<{
      hour: number;
      label: string;
      matches: number;
      humanMatches: number;
      aiMatches: number;
    }>;
    weekdayActivity: Array<{ dayIdx: number; day: string; matches: number }>;
    dailyTrend: Array<{ date: string; label: string; matches: number; newUsers: number }>;
  };
  districts: {
    topActiveZillas: Array<{
      id: string;
      name: string;
      code: string;
      elo: number;
      totalGames: number;
      winRate: number;
      online: number;
    }>;
    topEloZillas: Array<{
      id: string;
      name: string;
      code: string;
      elo: number;
      totalGames: number;
      winRate: number;
      online: number;
    }>;
  };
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
    const id = window.setInterval(loadOverview, 10_000);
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
            <span className="hidden sm:inline">{autoRefresh ? "Auto 10s" : "Paused"}</span>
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

      <main className="max-w-[1320px] mx-auto px-3 sm:px-5 py-5 space-y-5">
        {/* Sub-Navigation */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex rounded-lg bg-[#262421] border border-[#3A3833] p-0.5">
            {[
              { id: "overview" as const, label: "Overview & Peak Hours", icon: Activity },
              { id: "users" as const, label: `Users (${data?.usersSummary.totalUsers ?? 0})`, icon: Users },
              { id: "matches" as const, label: `Matches (${data?.matchesSummary.totalMatches ?? 0})`, icon: Gamepad2 },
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
              Updated {timeAgo(data.generatedAt)}
            </span>
          )}
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Online Now</span>
              <span className="w-2 h-2 rounded-full bg-[#81B64C] animate-pulse" />
            </div>
            <div className="font-mono text-3xl font-black text-[#81B64C] mt-1">
              {data?.live.onlineNow ?? 0}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.live.playingNow ?? 0} playing · {data?.live.searchingNow ?? 0} queue
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Total Users</span>
              <Users className="w-4 h-4 text-[#F5B731]" />
            </div>
            <div className="font-mono text-3xl font-black text-white mt-1">
              {data?.usersSummary.totalUsers ?? 0}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              <strong className="text-[#9AE05E]">{data?.usersSummary.usersPlayedAtLeastOne ?? 0}</strong> played ≥1 game
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Registered</span>
              <UserCheck className="w-4 h-4 text-[#81B64C]" />
            </div>
            <div className="font-mono text-3xl font-black text-white mt-1">
              {data?.usersSummary.registeredUsers ?? 0}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.usersSummary.guestUsers ?? 0} guests · +{data?.usersSummary.newUsersToday ?? 0} today
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Total Matches</span>
              <Swords className="w-4 h-4 text-[#F5B731]" />
            </div>
            <div className="font-mono text-3xl font-black text-white mt-1">
              {data?.matchesSummary.totalMatches ?? 0}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.matchesSummary.matchesToday ?? 0} today · {data?.matchesSummary.humanMatches ?? 0} PvP
            </div>
          </div>

          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Peak Hour (BST)</span>
              <Flame className="w-4 h-4 text-[#F5B731]" />
            </div>
            <div className="font-mono text-2xl font-black text-[#F5B731] mt-1.5">
              {data?.peak.peakHour ? data.peak.peakHour.label : "—"}
            </div>
            <div className="text-[11px] text-[#9B9892] mt-1">
              {data?.peak.peakHour ? `${data.peak.peakHour.matches} matches` : "No matches yet"} · {data?.matchesSummary.districtsActivated ?? 0}/64 Zillas
            </div>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === "overview" && data && (
          <div className="space-y-4">
            {/* 24-Hour Peak Time Chart */}
            <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
              <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
                <div>
                  <h2 className="font-extrabold text-sm text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#F5B731]" />
                    24-Hour Playing Activity (Bangladesh Time / BST)
                  </h2>
                  <p className="text-[11px] text-[#9B9892]">
                    Peak Day: <strong className="text-white">{data.peak.peakDay?.day ?? "—"}</strong> · Active Friend Rooms: <strong className="text-white">{data.live.waitingFriendRooms}</strong> · Live PvP Rooms: <strong className="text-[#81B64C]">{data.live.activeLiveRooms}</strong>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-12 sm:grid-cols-[repeat(24,minmax(0,1fr))] gap-1 items-end h-[150px] pt-4">
                {data.peak.hourlyActivity.map((h) => {
                  const pct = h.matches > 0 ? Math.max(10, Math.round((h.matches / maxHourMatches) * 100)) : 3;
                  const isPeak = data.peak.peakHour?.hour === h.hour && h.matches > 0;
                  return (
                    <div key={h.hour} className="flex flex-col items-center justify-end h-full group relative">
                      <div
                        title={`${h.label}: ${h.matches} matches (${h.humanMatches} PvP, ${h.aiMatches} AI)`}
                        style={{ height: `${pct}%` }}
                        className={`w-full rounded-t-[3px] transition-all ${
                          isPeak
                            ? "bg-[#F5B731]"
                            : h.matches > 0
                              ? "bg-[#81B64C] hover:bg-[#95BB4A]"
                              : "bg-[#383531]"
                        }`}
                      />
                      <span className="text-[9px] font-mono text-[#8E8B86] mt-1 leading-none">
                        {h.hour % 3 === 0 ? h.hour : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 7-Day Trend + Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
                <h2 className="font-extrabold text-sm text-white mb-3">Last 7 Days (Matches &amp; New Players)</h2>
                <div className="space-y-2">
                  {data.peak.dailyTrend.map((d) => (
                    <div key={d.date} className="grid grid-cols-[54px_1fr_92px] items-center gap-2 text-xs">
                      <span className="font-mono text-[#BABABA]">{d.label}</span>
                      <div className="h-4 rounded bg-[#1E1C19] overflow-hidden">
                        <div
                          style={{ width: `${d.matches > 0 ? Math.max(6, Math.round((d.matches / maxDailyMatches) * 100)) : 0}%` }}
                          className="h-full bg-[#81B64C] rounded"
                        />
                      </div>
                      <span className="font-mono text-right text-[11px] text-[#E5E3DE]">
                        {d.matches}m · +{d.newUsers}u
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
                <h2 className="font-extrabold text-sm text-white mb-3">Match Breakdown</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">1+0 Bullet</div>
                    <div className="font-mono text-lg font-bold text-[#F5B731]">{data.matchesSummary.bulletMatches}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">3+0 / 5+0 Blitz</div>
                    <div className="font-mono text-lg font-bold text-[#81B64C]">{data.matchesSummary.blitzMatches}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">10+0 Rapid</div>
                    <div className="font-mono text-lg font-bold text-[#60A5FA]">{data.matchesSummary.rapidMatches ?? 0}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Avg Moves</div>
                    <div className="font-mono text-lg font-bold text-white">{data.matchesSummary.avgMoves}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Checkmates</div>
                    <div className="font-mono text-lg font-bold text-[#9AE05E]">{data.matchesSummary.outcomes.checkmate}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Resigns</div>
                    <div className="font-mono text-lg font-bold text-[#FF8585]">{data.matchesSummary.outcomes.resign}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Timeouts</div>
                    <div className="font-mono text-lg font-bold text-[#F5B731]">{data.matchesSummary.outcomes.timeout}</div>
                  </div>
                  <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-2.5">
                    <div className="text-[10px] uppercase text-[#9B9892]">Draws</div>
                    <div className="font-mono text-lg font-bold text-[#D4D2CC]">{data.matchesSummary.outcomes.draw}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Top Active & Top ELO Zillas */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
                <h2 className="font-extrabold text-sm text-white mb-3 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#81B64C]" /> Most Active Districts
                </h2>
                <div className="space-y-1.5 text-xs">
                  {data.districts.topActiveZillas.map((z, i) => (
                    <div key={z.id} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#201E1B]">
                      <span className="font-semibold text-white">
                        <span className="font-mono text-[#9B9892] mr-2">#{i + 1}</span>
                        {z.name}
                        {z.online > 0 && <span className="ml-2 text-[10px] text-[#81B64C]">● {z.online}</span>}
                      </span>
                      <span className="font-mono text-[#BABABA]">
                        {z.totalGames} games · <span className="text-[#81B64C]">{z.elo}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
                <h2 className="font-extrabold text-sm text-white mb-3 flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-[#F5B731]" /> Top 10 Zillas by ELO
                </h2>
                <div className="space-y-1.5 text-xs">
                  {data.districts.topEloZillas.map((z, i) => (
                    <div key={z.id} className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#201E1B]">
                      <span className="font-semibold text-white">
                        <span className="font-mono text-[#F5B731] mr-2">#{i + 1}</span>
                        {z.name}
                      </span>
                      <span className="font-mono">
                        <span className="text-[#81B64C] font-bold">{z.elo}</span>
                        <span className="text-[#9B9892] ml-2">{z.totalGames > 0 ? `${z.winRate}%` : "—"}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Danger Zone (Collapsed by Default) */}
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
