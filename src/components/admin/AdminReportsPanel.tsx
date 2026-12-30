"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  EyeOff,
  Loader2,
  Microscope,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { analyzeGame } from "@/engine/gameReviewer";

export interface AdminReportItem {
  id: number;
  reporterId: string | null;
  reporterName: string;
  reportedPlayerId: string | null;
  reportedName: string;
  reportedZillaId: string | null;
  reportedZillaName: string;
  roomId: string | null;
  matchId: number | null;
  timeControl: string | null;
  reason: "engine" | "stalling" | "username" | "other";
  note: string | null;
  movesSan: string | null;
  reportedColor: "w" | "b" | null;
  reportedTabSwitches: number | null;
  reportedBlurSec: number | null;
  status: "open" | "reviewed" | "actioned" | "dismissed";
  adminNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  suspectElo: number | null;
  suspectWins: number | null;
  suspectLosses: number | null;
  suspectIsRegistered: boolean;
  suspectIsBanned: boolean;
  suspectBanReason: string | null;
  suspectReportCount: number;
  /** Optional pre-populated SF19 accuracy for UI previews */
  previewSf19?: { accuracy: number; bestMoves: number; totalMoves: number };
}

export interface AdminReportsCounts {
  total: number;
  open: number;
  actioned: number;
  dismissed: number;
  bannedPlayers: number;
}

interface AdminReportsPanelProps {
  onCountsChange?: (counts: AdminReportsCounts) => void;
  onUnauthorized?: () => void;
  refreshKey?: number;
  previewData?: {
    counts: AdminReportsCounts;
    reports: AdminReportItem[];
  };
}

type StatusFilter = "open" | "all" | "actioned" | "dismissed";

const REASON_META: Record<
  AdminReportItem["reason"],
  { label: string; cls: string; icon: React.ComponentType<{ className?: string }> }
> = {
  engine: {
    label: "Engine / Cheating",
    cls: "bg-[#4A2020] border-[#7F3030] text-[#FCA5A5]",
    icon: Cpu,
  },
  stalling: {
    label: "Stalling",
    cls: "bg-[#3D3118] border-[#6E5624] text-[#FCD34D]",
    icon: Clock,
  },
  username: {
    label: "Bad Username",
    cls: "bg-[#3F291A] border-[#784A27] text-[#FDBA74]",
    icon: UserX,
  },
  other: {
    label: "Other",
    cls: "bg-[#1E2E3B] border-[#31506B] text-[#7DD3FC]",
    icon: ShieldAlert,
  },
};

function formatTimeAgo(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const m = Math.floor(diffSec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function formatBlurDuration(sec: number | null): string {
  if (sec === null || sec <= 0) return "0s away";
  if (sec < 60) return `${sec}s away`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s away` : `${m}m away`;
}

function formatNumberedMoves(raw: string): string {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const pairs: string[] = [];
  for (let i = 0; i < tokens.length; i += 2) {
    const num = Math.floor(i / 2) + 1;
    pairs.push(`${num}. ${tokens[i]}${tokens[i + 1] ? ` ${tokens[i + 1]}` : ""}`);
  }
  return pairs.join("  ");
}

function parseSanTokens(raw: string): {
  fenHistory: string[];
  movesSan: string[];
  lastMovesHistory: Array<{ from: string; to: string } | null>;
} | null {
  const tokens = raw
    .replace(/\d+\.(\.\.)?/g, " ")
    .trim()
    .split(/\s+/)
    .filter((t) => t && !["1-0", "0-1", "1/2-1/2", "*"].includes(t));
  if (tokens.length === 0) return null;
  const chess = new Chess();
  const fenHistory = [chess.fen()];
  const movesSan: string[] = [];
  const lastMovesHistory: Array<{ from: string; to: string } | null> = [null];
  for (const tok of tokens) {
    try {
      const mv = chess.move(tok);
      if (!mv) break;
      fenHistory.push(chess.fen());
      movesSan.push(mv.san);
      lastMovesHistory.push({ from: mv.from, to: mv.to });
    } catch {
      break;
    }
  }
  if (movesSan.length === 0) return null;
  return { fenHistory, movesSan, lastMovesHistory };
}

export function AdminReportsPanel({
  onCountsChange,
  onUnauthorized,
  refreshKey = 0,
  previewData,
}: AdminReportsPanelProps) {
  const isPreview = Boolean(previewData);
  const [counts, setCounts] = useState<AdminReportsCounts>(
    previewData?.counts ?? {
      total: 0,
      open: 0,
      actioned: 0,
      dismissed: 0,
      bannedPlayers: 0,
    }
  );
  const [reports, setReports] = useState<AdminReportItem[]>(previewData?.reports ?? []);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("open");
  const [loading, setLoading] = useState<boolean>(!isPreview);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const onCountsChangeRef = useRef(onCountsChange);
  const onUnauthorizedRef = useRef(onUnauthorized);
  const loadedFilterRef = useRef<StatusFilter | null>(null);

  useEffect(() => {
    onCountsChangeRef.current = onCountsChange;
    onUnauthorizedRef.current = onUnauthorized;
  }, [onCountsChange, onUnauthorized]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [expandedMoves, setExpandedMoves] = useState<Record<number, boolean>>({});
  const [sf19Results, setSf19Results] = useState<
    Record<
      number,
      { loading: boolean; accuracy?: number; bestMoves?: number; totalMoves?: number; error?: string }
    >
  >(() => {
    if (!previewData) return {};
    const seed: Record<
      number,
      { loading: boolean; accuracy?: number; bestMoves?: number; totalMoves?: number }
    > = {};
    for (const r of previewData.reports) {
      if (r.previewSf19) {
        seed[r.id] = { loading: false, ...r.previewSf19 };
      }
    }
    return seed;
  });

  const loadReports = useCallback(
    async (
      filter: StatusFilter,
      options?: { signal?: AbortSignal; background?: boolean }
    ) => {
      if (isPreview) return;
      const isBackground = Boolean(options?.background);
      if (isBackground) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetch(
          `/api/admin/reports?status=${encodeURIComponent(filter)}`,
          {
            cache: "no-store",
            signal: options?.signal,
          }
        );
        if (options?.signal?.aborted) return;
        if (res.status === 401) {
          onUnauthorizedRef.current?.();
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          counts?: AdminReportsCounts;
          reports?: AdminReportItem[];
          error?: string;
        } | null;
        if (options?.signal?.aborted) return;
        if (!res.ok || !data?.ok) {
          setError(data?.error || "Failed to load fair-play reports.");
          return;
        }
        loadedFilterRef.current = filter;
        if (data.counts) {
          setCounts(data.counts);
          onCountsChangeRef.current?.(data.counts);
        }
        setReports(data.reports ?? []);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (options?.signal?.aborted) return;
        setError("Network error loading reports.");
      } finally {
        if (!options?.signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isPreview]
  );

  useEffect(() => {
    if (isPreview) return;
    const controller = new AbortController();
    const isSameFilter = loadedFilterRef.current === statusFilter;
    void loadReports(statusFilter, {
      signal: controller.signal,
      background: isSameFilter,
    });
    return () => controller.abort();
  }, [statusFilter, refreshKey, loadReports, isPreview]);

  const handleRunSf19Check = async (report: AdminReportItem) => {
    if (!report.movesSan || sf19Results[report.id]?.loading) return;
    const parsed = parseSanTokens(report.movesSan);
    if (!parsed) {
      setSf19Results((prev) => ({
        ...prev,
        [report.id]: { loading: false, error: "Could not parse moves" },
      }));
      return;
    }
    setSf19Results((prev) => ({ ...prev, [report.id]: { loading: true } }));
    try {
      const review = await analyzeGame({
        fenHistory: parsed.fenHistory,
        movesSan: parsed.movesSan,
        lastMovesHistory: parsed.lastMovesHistory as Parameters<typeof analyzeGame>[0]["lastMovesHistory"],
      });
      if (!review) {
        setSf19Results((prev) => ({
          ...prev,
          [report.id]: { loading: false, error: "Analysis unavailable" },
        }));
        return;
      }
      const side = report.reportedColor === "b" ? review.black : review.white;
      const sideMoves = review.moves.filter(
        (m) => m.color === (report.reportedColor || "w")
      );
      const bestMoves = sideMoves.filter(
        (m) => m.classification === "best" || m.classification === "brilliant" || m.classification === "great"
      ).length;
      setSf19Results((prev) => ({
        ...prev,
        [report.id]: {
          loading: false,
          accuracy: side.accuracy,
          bestMoves,
          totalMoves: sideMoves.length,
        },
      }));
    } catch {
      setSf19Results((prev) => ({
        ...prev,
        [report.id]: { loading: false, error: "Analysis failed" },
      }));
    }
  };

  const handlePatch = async (
    id: number,
    payload: {
      status?: AdminReportItem["status"];
      banAction?: "ban" | "unban";
      banReason?: string;
      adminNote?: string;
    }
  ) => {
    if (previewData) return;
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...payload }),
      });
      if (res.ok) {
        await loadReports(statusFilter, { background: true });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (previewData) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/admin/reports?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await loadReports(statusFilter, { background: true });
      }
    } finally {
      setBusyId(null);
    }
  };

  const visibleReports = previewData
    ? statusFilter === "all"
      ? reports
      : reports.filter((r) => r.status === statusFilter)
    : reports;

  return (
    <div className="space-y-4">
      {/* 4-Card Fair Play KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FCD34D]">
            Open Reports
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F5B731] mt-1">
            {counts.open}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">Awaiting review</div>
        </div>
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#81B64C]">
            Actioned
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {counts.actioned}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">Violations handled</div>
        </div>
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5]">
            Banned Players
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F87171] mt-1">
            {counts.bannedPlayers}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">Hidden from Top 50 &amp; PvP</div>
        </div>
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-4">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            Total Reports
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#E5E3DE] mt-1">
            {counts.total}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">All-time fair-play queue</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex rounded-lg bg-[#262421] border border-[#3A3833] p-0.5">
          {(
            [
              { id: "open", label: `Open (${counts.open})` },
              { id: "all", label: `All (${counts.total})` },
              { id: "actioned", label: `Actioned (${counts.actioned})` },
              { id: "dismissed", label: `Dismissed (${counts.dismissed})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? "bg-[#81B64C] text-white"
                  : "text-[#BABABA] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadReports(statusFilter, { background: true })}
          className="px-3 py-1.5 rounded-lg bg-[#262421] hover:bg-[#302E2B] border border-[#3A3833] text-xs font-bold text-[#E5E3DE] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-[#4A2020]/60 border border-[#7F3030] px-4 py-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Report Cards */}
      {loading ? (
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-10 text-center text-xs text-[#9B9892]">
          <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#81B64C]" />
          Loading fair-play queue...
        </div>
      ) : visibleReports.length === 0 ? (
        <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-10 text-center">
          <ShieldCheck className="w-8 h-8 text-[#81B64C] mx-auto mb-2 opacity-80" />
          <div className="text-sm font-bold text-white">Fair Play Queue Is Clear</div>
          <p className="text-xs text-[#9B9892] mt-1">
            No {statusFilter === "all" ? "" : `${statusFilter} `}player reports right now.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleReports.map((r) => {
            const meta = REASON_META[r.reason] ?? REASON_META.other;
            const ReasonIcon = meta.icon;
            const sw = r.reportedTabSwitches;
            const swHigh = sw !== null && sw >= 6;
            const swMed = sw !== null && sw >= 3 && sw < 6;
            const sf = sf19Results[r.id];
            const isExpanded = Boolean(expandedMoves[r.id]);
            const isBusy = busyId === r.id;

            return (
              <div
                key={r.id}
                className={`rounded-xl bg-[#262421] border p-4 space-y-3 ${
                  r.suspectIsBanned
                    ? "border-[#7F3030]"
                    : r.status === "open"
                      ? "border-[#6E5624]"
                      : "border-[#3A3833]"
                }`}
              >
                {/* Header Row: Suspect + Badges */}
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-white">{r.reportedName}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#302E2B] text-[#E5E3DE] border border-[#3A3833]">
                        {r.suspectIsRegistered ? "Account" : "Guest"}
                      </span>
                      <span className="text-xs font-bold text-[#F5B731]">
                        {r.reportedZillaName}
                      </span>
                      {r.suspectElo !== null && (
                        <span className="font-mono text-xs text-[#9B9892]">
                          {r.suspectElo} ELO
                          {r.suspectWins !== null && r.suspectLosses !== null
                            ? ` · ${r.suspectWins}W/${r.suspectLosses}L`
                            : ""}
                        </span>
                      )}
                      {r.suspectReportCount >= 2 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#4A2020] border border-[#7F3030] text-[10px] font-bold text-[#FCA5A5]">
                          {r.suspectReportCount} reports
                        </span>
                      )}
                      {r.suspectIsBanned && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-[10px] font-black uppercase tracking-wider text-white">
                          BANNED
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#9B9892]">
                      Reported by <span className="text-[#E5E3DE] font-semibold">{r.reporterName}</span>
                      {r.timeControl ? ` · ${r.timeControl}` : ""}
                      {r.roomId ? ` · Room ${r.roomId}` : ""}
                      {" · "}
                      {formatTimeAgo(r.createdAt)}
                    </div>
                  </div>

                  {/* Right Badges: Reason + Status */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold ${meta.cls}`}
                    >
                      <ReasonIcon className="w-3 h-3" />
                      {meta.label}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                        r.status === "open"
                          ? "bg-[#3D3118] border-[#6E5624] text-[#FCD34D]"
                          : r.status === "actioned"
                            ? "bg-[#22391F] border-[#3F6B36] text-[#86EFAC]"
                            : "bg-[#302E2B] border-[#3A3833] text-[#9B9892]"
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                </div>

                {/* Evidence Signals Strip (Tab Switches + Blur Time + SF19 Accuracy) */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold ${
                      sw === null
                        ? "bg-[#1C1A17] border-[#3A3833] text-[#9B9892]"
                        : swHigh
                          ? "bg-[#4A2020] border-[#993B3B] text-[#FCA5A5]"
                          : swMed
                            ? "bg-[#3D3118] border-[#6E5624] text-[#FCD34D]"
                            : "bg-[#1C1A17] border-[#3A3833] text-[#E5E3DE]"
                    }`}
                  >
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    {sw === null ? "No tab telemetry" : `${sw} tab switches`}
                    {r.reportedBlurSec !== null && sw !== null
                      ? ` · ${formatBlurDuration(r.reportedBlurSec)}`
                      : ""}
                  </span>

                  {sf?.accuracy !== undefined ? (
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold ${
                        sf.accuracy >= 92
                          ? "bg-[#4A2020] border-[#993B3B] text-[#FCA5A5]"
                          : sf.accuracy >= 82
                            ? "bg-[#3D3118] border-[#6E5624] text-[#FCD34D]"
                            : "bg-[#1C2E1F] border-[#355A3B] text-[#86EFAC]"
                      }`}
                    >
                      <Microscope className="w-3.5 h-3.5 shrink-0" />
                      SF19 Accuracy: {sf.accuracy.toFixed(1)}%
                      {sf.bestMoves !== undefined && sf.totalMoves
                        ? ` (${sf.bestMoves}/${sf.totalMoves} best)`
                        : ""}
                    </span>
                  ) : sf?.error ? (
                    <span className="px-2.5 py-1 rounded-lg bg-[#1C1A17] border border-[#3A3833] text-[11px] text-[#9B9892]">
                      SF19: {sf.error}
                    </span>
                  ) : (
                    r.movesSan && (
                      <button
                        type="button"
                        disabled={Boolean(sf?.loading)}
                        onClick={() => void handleRunSf19Check(r)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1D2D21] hover:bg-[#253C2A] border border-[#3D6B46] text-[#86EFAC] text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60"
                      >
                        {sf?.loading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Running SF19...
                          </>
                        ) : (
                          <>
                            <Microscope className="w-3.5 h-3.5" /> Run SF19 Check
                          </>
                        )}
                      </button>
                    )
                  )}

                  {r.movesSan && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMoves((prev) => ({ ...prev, [r.id]: !prev[r.id] }))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1C1A17] hover:bg-[#2F2D29] border border-[#3A3833] text-[11px] font-semibold text-[#BABABA] cursor-pointer"
                    >
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      {isExpanded ? "Hide Moves" : "View Moves"}
                    </button>
                  )}
                </div>

                {/* Reporter Note */}
                {r.note && (
                  <div className="rounded-lg bg-[#181614] border border-[#2F2D29] px-3.5 py-2.5 text-xs text-[#F1F0EC] leading-relaxed">
                    {r.note}
                  </div>
                )}

                {/* Expanded Move List */}
                {isExpanded && r.movesSan && (
                  <div className="rounded-lg bg-[#141311] border border-[#2F2D29] px-3.5 py-2.5 font-mono text-[11px] text-[#CFCBC3] leading-relaxed break-words">
                    {formatNumberedMoves(r.movesSan)}
                  </div>
                )}

                {/* Action Row */}
                <div className="flex items-center justify-end gap-2 flex-wrap pt-1 border-t border-[#32302C]">
                  {r.reportedPlayerId && (
                    r.suspectIsBanned ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePatch(r.id, { banAction: "unban" })}
                        className="px-3 py-1.5 rounded-lg bg-[#22391F] hover:bg-[#2B4927] border border-[#3F6B36] text-[#86EFAC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Unban Player
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handlePatch(r.id, {
                            banAction: "ban",
                            adminNote: "Fair-play ban applied after review",
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] border border-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" /> Fair-Play Ban
                      </button>
                    )
                  )}

                  {r.status === "open" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePatch(r.id, { status: "dismissed" })}
                      className="px-3 py-1.5 rounded-lg bg-[#302E2B] hover:bg-[#3B3935] border border-[#3A3833] text-[#E5E3DE] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#9B9892]" /> Dismiss
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDelete(r.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-[#3B1E1E] hover:bg-[#4E2626] border border-[#6E3434] text-[#FCA5A5] text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Delete report"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
