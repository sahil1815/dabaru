"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Gamepad2,
  Globe,
  History,
  Layers,
  Loader2,
  Microscope,
  RefreshCw,
  Swords,
  TrendingUp,
  Users,
} from "lucide-react";

interface AnalysisApiResponse {
  ok: boolean;
  error?: string;
  generatedAt: string;
  timezone: string;
  summary: {
    totalWithSample: number;
    totalRealAnalyses: number;
    todayRealAnalyses: number;
    last24hRealAnalyses: number;
    last7dRealAnalyses: number;
    uniquePlayers: number;
    uniqueToday: number;
    unique7d: number;
    uniqueRegistered: number;
    uniqueGuest: number;
    sampleTotal: number;
  };
  ingame: {
    total: number;
    today: number;
    postGame: number;
    history: number;
    uniqueMatchesReviewed: number;
    sharePct: number;
    reviewRatePct: number;
  };
  imported: {
    total: number;
    today: number;
    chesscomTotal: number;
    chesscomDirect: number;
    chesscomPgn: number;
    lichessPgn: number;
    otherPgn: number;
    sharePct: number;
    chesscomSharePct: number;
    lichessSharePct: number;
    otherSharePct: number;
  };
  combinedGames: {
    dabaruMatchesTotal: number;
    dabaruMatchesToday: number;
    importedGamesTotal: number;
    importedGamesToday: number;
    combinedTotal: number;
    combinedToday: number;
    dabaruSharePct: number;
    importedSharePct: number;
  };
  dailyTrend: Array<{
    date: string;
    label: string;
    total: number;
    ingame: number;
    chesscom: number;
    otherImported: number;
    sample: number;
    uniqueUsers: number;
  }>;
  topAnalysts: Array<{
    visitorId: string;
    playerName: string;
    zillaId: string | null;
    zillaName: string | null;
    isRegistered: boolean;
    totalAnalyses: number;
    ingameCount: number;
    importedCount: number;
    chesscomCount: number;
    lastAnalyzedAt: string;
  }>;
  events: Array<{
    id: number;
    origin: "ingame" | "imported";
    source: "post_game" | "history" | "chesscom" | "pgn_paste" | "sample";
    externalPlatform: string;
    visitorId: string;
    playerId: string | null;
    playerName: string;
    zillaId: string | null;
    zillaName: string | null;
    isRegistered: boolean;
    matchId: number | null;
    roomId: string | null;
    timeControl: string | null;
    movesCount: number;
    whiteAccuracy: number | null;
    blackAccuracy: number | null;
    whiteGameRating: number | null;
    blackGameRating: number | null;
    createdAt: string;
  }>;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

type FilterKey =
  | "all"
  | "ingame"
  | "imported"
  | "chesscom_all"
  | "other_pgn"
  | "post_game"
  | "history"
  | "sample";

const FILTER_OPTIONS: Array<{
  key: FilterKey;
  label: string;
  origin: "all" | "ingame" | "imported";
  source: string;
}> = [
  { key: "all", label: "All", origin: "all", source: "all" },
  { key: "ingame", label: "In-Game (Dabaru)", origin: "ingame", source: "all" },
  { key: "imported", label: "Imported (External)", origin: "imported", source: "all" },
  { key: "chesscom_all", label: "Chess.com", origin: "imported", source: "chesscom_all" },
  { key: "other_pgn", label: "Lichess / Other PGN", origin: "imported", source: "other_pgn" },
  { key: "post_game", label: "Post-Game", origin: "ingame", source: "post_game" },
  { key: "history", label: "My Games", origin: "ingame", source: "history" },
  { key: "sample", label: "Sample", origin: "imported", source: "sample" },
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

function getSourceBadge(ev: AnalysisApiResponse["events"][number]): {
  label: string;
  className: string;
} {
  if (ev.source === "post_game") {
    return {
      label: "Post-Game",
      className: "bg-[#81B64C]/20 border-[#81B64C]/40 text-[#9AE05E]",
    };
  }
  if (ev.source === "history") {
    return {
      label: "My Games",
      className: "bg-[#4ADE80]/15 border-[#4ADE80]/35 text-[#86EFAC]",
    };
  }
  if (ev.source === "chesscom") {
    return {
      label: "Chess.com Import",
      className: "bg-[#F5B731]/20 border-[#F5B731]/40 text-[#FDE39C]",
    };
  }
  if (ev.source === "sample") {
    return {
      label: "Sample Demo",
      className: "bg-white/[0.06] border-white/[0.12] text-[#9B9892]",
    };
  }
  if (ev.externalPlatform === "chess.com") {
    return {
      label: "Chess.com PGN",
      className: "bg-[#F5B731]/15 border-[#F5B731]/35 text-[#FDE39C]",
    };
  }
  if (ev.externalPlatform === "lichess") {
    return {
      label: "Lichess PGN",
      className: "bg-[#60A5FA]/20 border-[#60A5FA]/40 text-[#BFDBFE]",
    };
  }
  return {
    label: "Other PGN",
    className: "bg-[#60A5FA]/15 border-[#60A5FA]/35 text-[#93C5FD]",
  };
}

interface AdminAnalysisPanelProps {
  refreshKey: number;
  onUnauthorized: () => void;
  onSummaryChange?: (realTotal: number) => void;
}

export function AdminAnalysisPanel({
  refreshKey,
  onUnauthorized,
  onSummaryChange,
}: AdminAnalysisPanelProps) {
  const [data, setData] = useState<AnalysisApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [page, setPage] = useState(1);

  const loadAnalysis = useCallback(async () => {
    setLoading(true);
    setError(null);
    const active = FILTER_OPTIONS.find((f) => f.key === filter) ?? FILTER_OPTIONS[0];
    try {
      const qs = new URLSearchParams({
        origin: active.origin,
        source: active.source,
        page: String(page),
      });
      const res = await fetch(`/api/admin/analysis?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const json = (await res.json().catch(() => ({}))) as Partial<AnalysisApiResponse>;
      if (!res.ok || !json.ok) {
        setError(json.error || "Failed to load analyzer telemetry.");
        return;
      }
      const typed = json as AnalysisApiResponse;
      setData(typed);
      if (onSummaryChange) {
        onSummaryChange(typed.summary.totalRealAnalyses);
      }
    } catch {
      setError("Network error while loading analyzer analytics.");
    } finally {
      setLoading(false);
    }
  }, [filter, page, onUnauthorized, onSummaryChange]);

  useEffect(() => {
    void loadAnalysis();
  }, [loadAnalysis, refreshKey]);

  const maxTrend = Math.max(
    1,
    ...(data?.dailyTrend.map((d) => d.ingame + d.chesscom + d.otherImported) ?? [1])
  );

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl bg-[#E02828]/15 border border-[#E02828]/40 px-4 py-3 text-xs text-[#FCA5A5] flex items-center justify-between gap-3 flex-wrap">
          <span className="font-semibold">{error}</span>
          <button
            type="button"
            onClick={() => void loadAnalysis()}
            className="px-3 py-1 rounded-md bg-[#201E1B] hover:bg-[#33302C] border border-[#E02828]/40 text-white font-bold cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      {/* 1. 5-Card Executive KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Combined Games</span>
            <Layers className="w-3.5 h-3.5 text-[#F5B731]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F5B731] mt-1">
            {fmtNum(data?.combinedGames.combinedTotal ?? 0)}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            {fmtNum(data?.combinedGames.dabaruMatchesTotal ?? 0)} Dabaru +{" "}
            {fmtNum(data?.combinedGames.importedGamesTotal ?? 0)} imported · +
            {fmtNum(data?.combinedGames.combinedToday ?? 0)} today
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Analyses Run</span>
            <Microscope className="w-3.5 h-3.5 text-[#81B64C]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#81B64C] mt-1">
            {fmtNum(data?.summary.totalRealAnalyses ?? 0)}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            +{fmtNum(data?.summary.todayRealAnalyses ?? 0)} today ·{" "}
            {fmtNum(data?.summary.last7dRealAnalyses ?? 0)} last 7d ·{" "}
            {fmtNum(data?.summary.sampleTotal ?? 0)} sample
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Unique Analysts</span>
            <Users className="w-3.5 h-3.5 text-[#60A5FA]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {fmtNum(data?.summary.uniquePlayers ?? 0)}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            {fmtNum(data?.summary.uniqueToday ?? 0)} today ·{" "}
            {fmtNum(data?.summary.uniqueRegistered ?? 0)} reg ·{" "}
            {fmtNum(data?.summary.uniqueGuest ?? 0)} guest
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>In-Game (Dabaru)</span>
            <Gamepad2 className="w-3.5 h-3.5 text-[#81B64C]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {fmtNum(data?.ingame.total ?? 0)}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            {data?.ingame.sharePct ?? 0}% · {fmtNum(data?.ingame.postGame ?? 0)} post-game ·{" "}
            {fmtNum(data?.ingame.history ?? 0)} My Games
          </div>
        </div>

        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 col-span-2 md:col-span-1">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            <span>Imported (External)</span>
            <Download className="w-3.5 h-3.5 text-[#F5B731]" />
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {fmtNum(data?.imported.total ?? 0)}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-1">
            {data?.imported.sharePct ?? 0}% · {fmtNum(data?.imported.chesscomTotal ?? 0)} Chess.com ·{" "}
            {fmtNum((data?.imported.lichessPgn ?? 0) + (data?.imported.otherPgn ?? 0))} Other
          </div>
        </div>
      </div>

      {/* 2. Two-Column Breakdown */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* External Import Sources */}
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#F5B731]" />
                External Import Sources (/analyze)
              </h3>
              <span className="font-mono text-[11px] text-[#9B9892]">
                {fmtNum(data.imported.total)} real imports
              </span>
            </div>

            <div className="space-y-3">
              {/* Chess.com */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#FDE39C]">Chess.com</span>
                  <span className="font-mono text-[#D4D2CC]">
                    {fmtNum(data.imported.chesscomTotal)} ({data.imported.chesscomSharePct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#1A1815] overflow-hidden">
                  <div
                    className="h-full bg-[#F5B731] transition-all"
                    style={{ width: `${Math.min(100, data.imported.chesscomSharePct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#9B9892] font-mono">
                  <span>1-Click Import: {fmtNum(data.imported.chesscomDirect)}</span>
                  <span>PGN Paste: {fmtNum(data.imported.chesscomPgn)}</span>
                </div>
              </div>

              {/* Lichess PGN */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#BFDBFE]">Lichess PGN</span>
                  <span className="font-mono text-[#D4D2CC]">
                    {fmtNum(data.imported.lichessPgn)} ({data.imported.lichessSharePct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#1A1815] overflow-hidden">
                  <div
                    className="h-full bg-[#60A5FA] transition-all"
                    style={{ width: `${Math.min(100, data.imported.lichessSharePct)}%` }}
                  />
                </div>
              </div>

              {/* Other / Custom PGN */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#D4D2CC]">Other / Custom PGN</span>
                  <span className="font-mono text-[#D4D2CC]">
                    {fmtNum(data.imported.otherPgn)} ({data.imported.otherSharePct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-[#1A1815] overflow-hidden">
                  <div
                    className="h-full bg-[#94A3B8] transition-all"
                    style={{ width: `${Math.min(100, data.imported.otherSharePct)}%` }}
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[#3A3833] flex items-center justify-between text-[11px] text-[#9B9892]">
                <span>Sample Demo Runs (excluded from totals)</span>
                <span className="font-mono font-bold text-[#BABABA]">
                  {fmtNum(data.summary.sampleTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* In-Game vs External & Combined Match Volume */}
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
                <Swords className="w-4 h-4 text-[#81B64C]" />
                In-Game vs External &amp; Combined Volume
              </h3>
              <span className="font-mono text-[11px] text-[#9B9892]">
                Review rate: {data.ingame.reviewRatePct}%
              </span>
            </div>

            {/* Stacked Share Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-[#9AE05E]">
                  Played on Dabaru ({data.combinedGames.dabaruSharePct}%)
                </span>
                <span className="text-[#FDE39C]">
                  Imported Externally ({data.combinedGames.importedSharePct}%)
                </span>
              </div>
              <div className="h-3.5 rounded-full bg-[#1A1815] overflow-hidden flex">
                <div
                  className="h-full bg-[#81B64C] transition-all"
                  style={{ width: `${Math.min(100, data.combinedGames.dabaruSharePct)}%` }}
                />
                <div
                  className="h-full bg-[#F5B731] transition-all"
                  style={{ width: `${Math.min(100, data.combinedGames.importedSharePct)}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#9B9892]">
                  Dabaru Matches Played
                </div>
                <div className="font-mono text-xl font-black text-white mt-0.5">
                  {fmtNum(data.combinedGames.dabaruMatchesTotal)}
                </div>
                <div className="text-[10px] text-[#9B9892] font-mono">
                  +{fmtNum(data.combinedGames.dabaruMatchesToday)} today
                </div>
              </div>

              <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#9B9892]">
                  Dabaru Matches Analyzed
                </div>
                <div className="font-mono text-xl font-black text-[#81B64C] mt-0.5">
                  {fmtNum(data.ingame.total)}
                </div>
                <div className="text-[10px] text-[#9B9892] font-mono">
                  {fmtNum(data.ingame.postGame)} Post · {fmtNum(data.ingame.history)} My Games
                </div>
              </div>

              <div className="rounded-lg bg-[#201E1B] border border-[#3A3833] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#9B9892]">
                  External Games Imported
                </div>
                <div className="font-mono text-xl font-black text-[#F5B731] mt-0.5">
                  {fmtNum(data.combinedGames.importedGamesTotal)}
                </div>
                <div className="text-[10px] text-[#9B9892] font-mono">
                  +{fmtNum(data.combinedGames.importedGamesToday)} today
                </div>
              </div>

              <div className="rounded-lg bg-[#201E1B] border border-[#F5B731]/35 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#FDE39C]">
                  Combined Games Total
                </div>
                <div className="font-mono text-xl font-black text-[#F5B731] mt-0.5">
                  {fmtNum(data.combinedGames.combinedTotal)}
                </div>
                <div className="text-[10px] text-[#9B9892] font-mono">
                  +{fmtNum(data.combinedGames.combinedToday)} today
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. 7-Day Daily Trend (BST) */}
      {data && (
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#81B64C]" />
              7-Day Analysis Activity Trend (BST)
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-[#BABABA]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#81B64C]" /> In-Game
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F5B731]" /> Chess.com
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#60A5FA]" /> Other PGN
              </span>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-2 items-end h-40 pt-4">
            {data.dailyTrend.map((d) => {
              const stackTotal = d.ingame + d.chesscom + d.otherImported;
              const hPct = stackTotal > 0 ? Math.max(8, (stackTotal / maxTrend) * 100) : 0;
              const ingamePct = stackTotal > 0 ? (d.ingame / stackTotal) * 100 : 0;
              const chessPct = stackTotal > 0 ? (d.chesscom / stackTotal) * 100 : 0;
              const otherPct = stackTotal > 0 ? (d.otherImported / stackTotal) * 100 : 0;

              return (
                <div
                  key={d.date}
                  className="flex flex-col items-center gap-1.5 h-full justify-end"
                  title={`${d.date}: ${stackTotal} analyses (${d.ingame} in-game, ${d.chesscom} Chess.com, ${d.otherImported} other, ${d.sample} sample, ${d.uniqueUsers} unique users)`}
                >
                  <span className="font-mono text-[10px] font-bold text-[#D4D2CC]">
                    {stackTotal}
                  </span>
                  <div className="w-full max-w-[44px] flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-md overflow-hidden bg-[#1A1815] flex flex-col-reverse"
                      style={{ height: `${hPct}%`, minHeight: stackTotal > 0 ? 6 : 2 }}
                    >
                      {d.ingame > 0 && (
                        <div className="w-full bg-[#81B64C]" style={{ height: `${ingamePct}%` }} />
                      )}
                      {d.chesscom > 0 && (
                        <div className="w-full bg-[#F5B731]" style={{ height: `${chessPct}%` }} />
                      )}
                      {d.otherImported > 0 && (
                        <div className="w-full bg-[#60A5FA]" style={{ height: `${otherPct}%` }} />
                      )}
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-[#9B9892]">{d.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Top 10 Analysts Table */}
      {data && (
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#3A3833] flex items-center justify-between gap-2">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <History className="w-4 h-4 text-[#60A5FA]" />
              Top 10 Analysts (excluding sample runs)
            </h3>
            <span className="text-[11px] font-mono text-[#9B9892]">
              {fmtNum(data.topAnalysts.length)} shown
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#201E1B] text-[10px] uppercase tracking-wider text-[#9B9892]">
                <tr>
                  <th className="py-2.5 px-3 text-left font-bold">Player / Visitor</th>
                  <th className="py-2.5 px-2 text-left font-bold">District</th>
                  <th className="py-2.5 px-2 text-left font-bold">Type</th>
                  <th className="py-2.5 px-2 text-right font-bold">In-Game</th>
                  <th className="py-2.5 px-2 text-right font-bold">Chess.com</th>
                  <th className="py-2.5 px-2 text-right font-bold">Other</th>
                  <th className="py-2.5 px-2 text-right font-bold">Total</th>
                  <th className="py-2.5 px-3 text-right font-bold">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#33302C]">
                {data.topAnalysts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[#9B9892]">
                      No analysis events recorded yet. Once players analyze games, top analysts will appear here.
                    </td>
                  </tr>
                ) : (
                  data.topAnalysts.map((a) => (
                    <tr key={a.visitorId} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 font-bold text-white">{a.playerName}</td>
                      <td className="py-2.5 px-2 text-[#BABABA]">{a.zillaName || "—"}</td>
                      <td className="py-2.5 px-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            a.isRegistered
                              ? "bg-[#81B64C]/18 border-[#81B64C]/40 text-[#9AE05E]"
                              : "bg-white/[0.06] border-white/[0.12] text-[#BABABA]"
                          }`}
                        >
                          {a.isRegistered ? "Account" : "Guest"}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#9AE05E]">
                        {fmtNum(a.ingameCount)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#FDE39C]">
                        {fmtNum(a.chesscomCount)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#93C5FD]">
                        {fmtNum(Math.max(0, a.importedCount - a.chesscomCount))}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-black text-white">
                        {fmtNum(a.totalAnalyses)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#9B9892]">
                        {timeAgo(a.lastAnalyzedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. Recent Analysis Log (Filterable + Paginated) */}
      <div className="rounded-xl bg-[#262421] border border-[#3A3833] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#3A3833] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Microscope className="w-4 h-4 text-[#81B64C]" />
              Recent Analysis Log
            </h3>
            <button
              type="button"
              onClick={() => void loadAnalysis()}
              disabled={loading}
              className="px-2.5 py-1 rounded-md bg-[#201E1B] hover:bg-[#33302C] border border-[#3A3833] text-[11px] font-bold text-[#BABABA] hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RefreshCw className="w-3 h-3" />
              )}
              Refresh
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setFilter(opt.key);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                  filter === opt.key
                    ? "bg-[#81B64C] border-[#81B64C] text-white"
                    : "bg-[#201E1B] border-[#3A3833] text-[#BABABA] hover:text-white hover:border-[#55524C]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#201E1B] text-[10px] uppercase tracking-wider text-[#9B9892]">
              <tr>
                <th className="py-2.5 px-3 text-left font-bold">Source &amp; Platform</th>
                <th className="py-2.5 px-2 text-left font-bold">Player / Visitor</th>
                <th className="py-2.5 px-2 text-right font-bold">Moves</th>
                <th className="py-2.5 px-2 text-center font-bold">Accuracy (W / B)</th>
                <th className="py-2.5 px-2 text-center font-bold">Game Rating (W / B)</th>
                <th className="py-2.5 px-2 text-center font-bold">TC</th>
                <th className="py-2.5 px-3 text-right font-bold">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#33302C]">
              {loading && !data ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#9B9892]">
                    <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                    Loading analyzer telemetry...
                  </td>
                </tr>
              ) : !data || data.events.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[#9B9892]">
                    No analysis events match this filter yet.
                  </td>
                </tr>
              ) : (
                data.events.map((ev) => {
                  const badge = getSourceBadge(ev);
                  return (
                    <tr key={ev.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-bold text-white">{ev.playerName}</div>
                        <div className="text-[10px] text-[#9B9892]">
                          {ev.zillaName ? `${ev.zillaName} · ` : ""}
                          {ev.isRegistered ? "Account" : "Guest"}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-[#BABABA]">
                        {Math.ceil(ev.movesCount / 2)}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#E5E3DE]">
                        {ev.whiteAccuracy !== null ? `${ev.whiteAccuracy}%` : "—"} /{" "}
                        {ev.blackAccuracy !== null ? `${ev.blackAccuracy}%` : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#FDE39C]">
                        {ev.whiteGameRating !== null ? ev.whiteGameRating : "—"} /{" "}
                        {ev.blackGameRating !== null ? ev.blackGameRating : "—"}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono text-[#BABABA]">
                        {ev.timeControl || "—"}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[#9B9892] whitespace-nowrap">
                        {timeAgo(ev.createdAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && (
          <div className="px-4 py-3 border-t border-[#3A3833] flex items-center justify-between gap-2 flex-wrap text-[11px] text-[#9B9892]">
            <span className="font-mono">
              {data.pagination.total === 0
                ? "Showing 0 of 0 events"
                : `Showing ${fmtNum(
                    (data.pagination.page - 1) * data.pagination.pageSize + 1
                  )}–${fmtNum(
                    Math.min(
                      data.pagination.page * data.pagination.pageSize,
                      data.pagination.total
                    )
                  )} of ${fmtNum(data.pagination.total)} events`}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={data.pagination.page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-md bg-[#201E1B] hover:bg-[#33302C] disabled:opacity-45 disabled:cursor-not-allowed border border-[#3A3833] text-[#E5E3DE] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2 font-mono text-[#E5E3DE]">
                Page {data.pagination.page} of {data.pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={data.pagination.page >= data.pagination.totalPages || loading}
                onClick={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
                className="px-2.5 py-1 rounded-md bg-[#201E1B] hover:bg-[#33302C] disabled:opacity-45 disabled:cursor-not-allowed border border-[#3A3833] text-[#E5E3DE] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
