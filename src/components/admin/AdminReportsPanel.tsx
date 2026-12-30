"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import {
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  EyeOff,
  History,
  Loader2,
  Microscope,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { analyzeGame } from "@/engine/gameReviewer";
import { stockfishBridge } from "@/engine/stockfishBridge";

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
  suspectBanRef?: string | null;
  suspectReportCount: number;
  /** Optional pre-populated SF19 accuracy for UI previews */
  previewSf19?: { accuracy: number; bestMoves: number; totalMoves: number };
}

export interface AdminBannedPlayer {
  id: string;
  nickname: string;
  zillaId: string | null;
  zillaName: string;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  isRegistered: boolean;
  banReason: string | null;
  bannedAt: string | null;
  banRef: string;
  reportCount: number;
}

export interface AdminReportsCounts {
  total: number;
  open: number;
  actioned: number;
  dismissed: number;
  bannedPlayers: number;
}

interface PlayerGameRow {
  matchId: number;
  roomId: string | null;
  isReportedRoom: boolean;
  matchMode: "ai" | "friend" | "queue";
  timeControl: string;
  createdAt: string;
  reason: string;
  movesCount: number;
  movesSan: string | null;
  suspectColor: "w" | "b" | null;
  suspectOutcome: "win" | "loss" | "draw";
  suspectElo: number | null;
  opponentName: string;
  opponentZillaId: string | null;
  opponentZillaName: string;
  opponentElo: number | null;
  suspectTabSwitches: number | null;
  suspectBlurSec: number | null;
}

interface PlayerRecentForm {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
}

interface CachedPlayerGames {
  loading: boolean;
  error?: string;
  games: PlayerGameRow[];
  recentForm: PlayerRecentForm | null;
}

interface Sf19Result {
  loading: boolean;
  accuracy?: number;
  bestMoves?: number;
  totalMoves?: number;
  error?: string;
}

interface AdminReportsPanelProps {
  onCountsChange?: (counts: AdminReportsCounts) => void;
  onUnauthorized?: () => void;
  refreshKey?: number;
  previewData?: {
    counts: AdminReportsCounts;
    reports: AdminReportItem[];
    bannedPlayers?: AdminBannedPlayer[];
  };
}

type StatusFilter = "open" | "all" | "actioned" | "dismissed" | "banned";
type GamesMode = "human" | "all";

const DEFAULT_BAN_REASON_BY_CATEGORY: Record<AdminReportItem["reason"], string> = {
  engine: "Fair Play Review: Suspected engine / external assistance.",
  stalling: "Fair Play Review: Repeated stalling or time-wasting.",
  username: "Fair Play Review: Inappropriate username.",
  other: "Fair Play Restriction: Suspended pending Fair Play verification.",
};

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

function formatTimeAgo(iso: string | null): string {
  if (!iso) return "";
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

function escapePgnHeader(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildQuickPgn(suspectName: string, game: PlayerGameRow): string {
  const isSuspectWhite = game.suspectColor !== "b";
  const whiteName = isSuspectWhite ? suspectName : game.opponentName;
  const blackName = isSuspectWhite ? game.opponentName : suspectName;
  const result =
    game.suspectOutcome === "draw"
      ? "1/2-1/2"
      : game.suspectOutcome === "win"
        ? isSuspectWhite
          ? "1-0"
          : "0-1"
        : isSuspectWhite
          ? "0-1"
          : "1-0";
  const dateStr = new Date(game.createdAt).toISOString().slice(0, 10).replace(/-/g, ".");
  const headers = [
    `[Event "Dabaru ${escapePgnHeader(game.matchMode.toUpperCase())}"]`,
    `[Site "dabaru.xyz"]`,
    `[Date "${dateStr}"]`,
    `[White "${escapePgnHeader(whiteName)}"]`,
    `[Black "${escapePgnHeader(blackName)}"]`,
    `[TimeControl "${escapePgnHeader(game.timeControl)}"]`,
    `[Result "${result}"]`,
  ].join("\n");
  return `${headers}\n\n${game.movesSan ? formatNumberedMoves(game.movesSan) : ""} ${result}`;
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

function computeAggregateVerdict(
  games: PlayerGameRow[],
  sfByMatch: Record<number, Sf19Result>
): {
  analyzedCount: number;
  avgAccuracy: number;
  bestMovesSum: number;
  totalMovesSum: number;
  bestRatePct: number;
  highAccCount: number;
  veryHighAccCount: number;
  totalTabSwitches: number;
  totalBlurSec: number;
  hasTelemetryCount: number;
  risk: "high" | "suspicious" | "normal";
} | null {
  let analyzedCount = 0;
  let accSum = 0;
  let bestMovesSum = 0;
  let totalMovesSum = 0;
  let highAccCount = 0;
  let veryHighAccCount = 0;
  let totalTabSwitches = 0;
  let totalBlurSec = 0;
  let hasTelemetryCount = 0;

  for (const g of games) {
    if (g.suspectTabSwitches !== null) {
      totalTabSwitches += g.suspectTabSwitches;
      hasTelemetryCount += 1;
    }
    if (g.suspectBlurSec !== null) {
      totalBlurSec += g.suspectBlurSec;
    }
    const sf = sfByMatch[g.matchId];
    if (sf && !sf.loading && sf.accuracy !== undefined) {
      analyzedCount += 1;
      accSum += sf.accuracy;
      bestMovesSum += sf.bestMoves ?? 0;
      totalMovesSum += sf.totalMoves ?? 0;
      if (sf.accuracy >= 90) highAccCount += 1;
      if (sf.accuracy >= 94) veryHighAccCount += 1;
    }
  }

  if (analyzedCount === 0) return null;
  const avgAccuracy = accSum / analyzedCount;
  const bestRatePct = totalMovesSum > 0 ? (bestMovesSum / totalMovesSum) * 100 : 0;

  let risk: "high" | "suspicious" | "normal" = "normal";
  if (
    (analyzedCount >= 3 && avgAccuracy >= 92) ||
    veryHighAccCount >= 3 ||
    (analyzedCount >= 2 && avgAccuracy >= 94 && totalMovesSum >= 30)
  ) {
    risk = "high";
  } else if (
    avgAccuracy >= 86 ||
    highAccCount >= 2 ||
    (totalTabSwitches >= 12 && avgAccuracy >= 80)
  ) {
    risk = "suspicious";
  }

  return {
    analyzedCount,
    avgAccuracy,
    bestMovesSum,
    totalMovesSum,
    bestRatePct,
    highAccCount,
    veryHighAccCount,
    totalTabSwitches,
    totalBlurSec,
    hasTelemetryCount,
    risk,
  };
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
  const [bannedPlayers, setBannedPlayers] = useState<AdminBannedPlayer[]>(
    previewData?.bannedPlayers ?? []
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("open");
  const [bannedSearch, setBannedSearch] = useState("");
  const [loading, setLoading] = useState<boolean>(!isPreview);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const onCountsChangeRef = useRef(onCountsChange);
  const onUnauthorizedRef = useRef(onUnauthorized);
  const loadedFilterRef = useRef<StatusFilter | null>(null);

  useEffect(() => {
    onCountsChangeRef.current = onCountsChange;
    onUnauthorizedRef.current = onUnauthorized;
  }, [onCountsChange, onUnauthorized]);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [expandedMoves, setExpandedMoves] = useState<Record<number, boolean>>({});
  const [expandedGameMoves, setExpandedGameMoves] = useState<Record<number, boolean>>({});
  const [copiedPgnId, setCopiedPgnId] = useState<number | null>(null);

  // Inline ban reason confirmation state (keyed by report.id)
  const [banDraftReportId, setBanDraftReportId] = useState<number | null>(null);
  const [banDraftReason, setBanDraftReason] = useState<string>("");

  // Single-report SF19 results
  const [sf19Results, setSf19Results] = useState<Record<number, Sf19Result>>(() => {
    if (!previewData) return {};
    const seed: Record<number, Sf19Result> = {};
    for (const r of previewData.reports) {
      if (r.previewSf19) {
        seed[r.id] = { loading: false, ...r.previewSf19 };
      }
    }
    return seed;
  });

  // Multi-match "Inspect Last 5 Games" state
  const [openInspectorKey, setOpenInspectorKey] = useState<string | null>(null);
  const [inspectorModeByKey, setInspectorModeByKey] = useState<Record<string, GamesMode>>({});
  const [gamesCache, setGamesCache] = useState<Record<string, CachedPlayerGames>>({});
  const [sf19ByMatchId, setSf19ByMatchId] = useState<Record<number, Sf19Result>>({});
  const [batchProgress, setBatchProgress] = useState<{
    key: string;
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
      stockfishBridge.stopAnalysis();
    };
  }, []);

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
        const apiStatus = filter === "banned" ? "all" : filter;
        const res = await fetch(
          `/api/admin/reports?status=${encodeURIComponent(apiStatus)}`,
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
          bannedPlayers?: AdminBannedPlayer[];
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
        setBannedPlayers(data.bannedPlayers ?? []);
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

  const fetchPlayerGames = useCallback(
    async (
      playerId: string,
      mode: GamesMode,
      highlightRoomId?: string | null,
      force = false
    ) => {
      if (isPreview) return;
      const cacheKey = `${playerId}:${mode}`;
      if (!force && gamesCache[cacheKey] && !gamesCache[cacheKey].error) return;
      setGamesCache((prev) => ({
        ...prev,
        [cacheKey]: { loading: true, games: prev[cacheKey]?.games ?? [], recentForm: prev[cacheKey]?.recentForm ?? null },
      }));
      try {
        const qs = new URLSearchParams({
          playerId,
          limit: "5",
          mode,
        });
        if (highlightRoomId) qs.set("highlightRoomId", highlightRoomId);
        const res = await fetch(`/api/admin/reports/player-games?${qs.toString()}`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          onUnauthorizedRef.current?.();
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          games?: PlayerGameRow[];
          recentForm?: PlayerRecentForm;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok) {
          setGamesCache((prev) => ({
            ...prev,
            [cacheKey]: {
              loading: false,
              error: data?.error || "Failed to load player games.",
              games: [],
              recentForm: null,
            },
          }));
          return;
        }
        setGamesCache((prev) => ({
          ...prev,
          [cacheKey]: {
            loading: false,
            games: data.games ?? [],
            recentForm: data.recentForm ?? null,
          },
        }));
      } catch {
        setGamesCache((prev) => ({
          ...prev,
          [cacheKey]: {
            loading: false,
            error: "Network error loading player games.",
            games: [],
            recentForm: null,
          },
        }));
      }
    },
    [gamesCache, isPreview]
  );

  const toggleInspector = (
    inspectorKey: string,
    playerId: string,
    highlightRoomId?: string | null
  ) => {
    if (openInspectorKey === inspectorKey) {
      setOpenInspectorKey(null);
      return;
    }
    setOpenInspectorKey(inspectorKey);
    const mode = inspectorModeByKey[inspectorKey] ?? "human";
    void fetchPlayerGames(playerId, mode, highlightRoomId);
  };

  const switchInspectorMode = (
    inspectorKey: string,
    playerId: string,
    nextMode: GamesMode,
    highlightRoomId?: string | null
  ) => {
    setInspectorModeByKey((prev) => ({ ...prev, [inspectorKey]: nextMode }));
    void fetchPlayerGames(playerId, nextMode, highlightRoomId);
  };

  const analyzeSingleGame = async (
    movesSan: string | null,
    sideColor: "w" | "b" | null,
    signal?: AbortSignal,
    onProgressLabel?: (label: string) => void
  ): Promise<Sf19Result> => {
    if (!movesSan) return { loading: false, error: "No moves" };
    const parsed = parseSanTokens(movesSan);
    if (!parsed) return { loading: false, error: "Could not parse moves" };
    const review = await analyzeGame({
      fenHistory: parsed.fenHistory,
      movesSan: parsed.movesSan,
      lastMovesHistory: parsed.lastMovesHistory as Parameters<typeof analyzeGame>[0]["lastMovesHistory"],
      signal,
      onProgress: (p) => {
        if (onProgressLabel) {
          onProgressLabel(`ply ${p.completed}/${p.total}`);
        }
      },
    });
    if (signal?.aborted) {
      return { loading: false, error: "Cancelled" };
    }
    if (!review) {
      return { loading: false, error: "Analysis unavailable" };
    }
    const targetColor: "w" | "b" = sideColor === "b" ? "b" : "w";
    const side = targetColor === "b" ? review.black : review.white;
    const sideMoves = review.moves.filter((m) => m.color === targetColor);
    const bestMoves = sideMoves.filter(
      (m) =>
        m.classification === "best" ||
        m.classification === "brilliant" ||
        m.classification === "great"
    ).length;
    return {
      loading: false,
      accuracy: side.accuracy,
      bestMoves,
      totalMoves: sideMoves.length,
    };
  };

  const handleRunSf19Check = async (report: AdminReportItem) => {
    if (!report.movesSan || sf19Results[report.id]?.loading) return;
    setSf19Results((prev) => ({ ...prev, [report.id]: { loading: true } }));
    try {
      const result = await analyzeSingleGame(report.movesSan, report.reportedColor);
      setSf19Results((prev) => ({ ...prev, [report.id]: result }));
    } catch {
      setSf19Results((prev) => ({
        ...prev,
        [report.id]: { loading: false, error: "Analysis failed" },
      }));
    }
  };

  const handleRunMatchSf19 = async (game: PlayerGameRow) => {
    if (!game.movesSan || sf19ByMatchId[game.matchId]?.loading) return;
    if (batchProgress) {
      setActionError("Wait for the batch analysis to finish or click Stop first.");
      return;
    }
    setActionError(null);
    setSf19ByMatchId((prev) => ({ ...prev, [game.matchId]: { loading: true } }));
    try {
      const result = await analyzeSingleGame(game.movesSan, game.suspectColor);
      setSf19ByMatchId((prev) => ({ ...prev, [game.matchId]: result }));
    } catch {
      setSf19ByMatchId((prev) => ({
        ...prev,
        [game.matchId]: { loading: false, error: "Analysis failed" },
      }));
    }
  };

  const handleStopBatch = () => {
    batchAbortRef.current?.abort();
    stockfishBridge.stopAnalysis();
    setBatchProgress(null);
  };

  const handleRunBatchSf19 = async (inspectorKey: string, games: PlayerGameRow[]) => {
    const queue = games.filter((g) => {
      if (!g.movesSan) return false;
      const existing = sf19ByMatchId[g.matchId];
      return !existing || existing.accuracy === undefined;
    });
    if (queue.length === 0) return;

    batchAbortRef.current?.abort();
    stockfishBridge.stopAnalysis();
    const ctrl = new AbortController();
    batchAbortRef.current = ctrl;
    setActionError(null);

    try {
      for (let i = 0; i < queue.length; i++) {
        if (ctrl.signal.aborted) break;
        const game = queue[i];
        setBatchProgress({
          key: inspectorKey,
          current: i + 1,
          total: queue.length,
          label: `Analyzing game ${i + 1}/${queue.length}...`,
        });
        setSf19ByMatchId((prev) => ({ ...prev, [game.matchId]: { loading: true } }));
        try {
          const result = await analyzeSingleGame(
            game.movesSan,
            game.suspectColor,
            ctrl.signal,
            (plyLabel) => {
              if (!ctrl.signal.aborted) {
                setBatchProgress({
                  key: inspectorKey,
                  current: i + 1,
                  total: queue.length,
                  label: `Analyzing game ${i + 1}/${queue.length} (${plyLabel})`,
                });
              }
            }
          );
          if (ctrl.signal.aborted) {
            setSf19ByMatchId((prev) => {
              const next = { ...prev };
              delete next[game.matchId];
              return next;
            });
            break;
          }
          setSf19ByMatchId((prev) => ({ ...prev, [game.matchId]: result }));
        } catch {
          if (!ctrl.signal.aborted) {
            setSf19ByMatchId((prev) => ({
              ...prev,
              [game.matchId]: { loading: false, error: "Analysis failed" },
            }));
          }
        }
      }
    } finally {
      if (batchAbortRef.current === ctrl) {
        batchAbortRef.current = null;
        setBatchProgress(null);
      }
    }
  };

  const handlePatchReport = async (
    id: number,
    payload: {
      status?: AdminReportItem["status"];
      banAction?: "ban" | "unban";
      banReason?: string;
      adminNote?: string;
    }
  ) => {
    if (previewData) return;
    setActionError(null);
    setBusyKey(`r-${id}`);
    try {
      const res = await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...payload }),
      });
      if (res.status === 401) {
        onUnauthorizedRef.current?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setActionError(data?.error || "Failed to update report.");
        return;
      }
      setBanDraftReportId(null);
      await loadReports(statusFilter, { background: true });
    } catch {
      setActionError("Network error while updating report.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDirectPlayerBanToggle = async (
    playerId: string,
    banAction: "ban" | "unban",
    banReason?: string
  ) => {
    if (previewData) return;
    setActionError(null);
    setBusyKey(`p-${playerId}`);
    try {
      const res = await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId,
          banAction,
          banReason,
          adminNote:
            banAction === "unban"
              ? "Unbanned after verification"
              : "Fair-play ban applied after review",
        }),
      });
      if (res.status === 401) {
        onUnauthorizedRef.current?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setActionError(data?.error || "Failed to update player ban status.");
        return;
      }
      await loadReports(statusFilter, { background: true });
    } catch {
      setActionError("Network error while updating ban status.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (previewData) return;
    setActionError(null);
    setBusyKey(`r-${id}`);
    try {
      const res = await fetch(`/api/admin/reports?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.status === 401) {
        onUnauthorizedRef.current?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setActionError(data?.error || "Failed to delete report.");
        return;
      }
      await loadReports(statusFilter, { background: true });
    } catch {
      setActionError("Network error while deleting report.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyPgn = async (suspectName: string, game: PlayerGameRow) => {
    try {
      await navigator.clipboard.writeText(buildQuickPgn(suspectName, game));
      setCopiedPgnId(game.matchId);
      window.setTimeout(() => {
        setCopiedPgnId((cur) => (cur === game.matchId ? null : cur));
      }, 2200);
    } catch {
      setActionError("Clipboard copy failed in this browser.");
    }
  };

  const filteredBannedPlayers = useMemo(() => {
    const q = bannedSearch.trim().toLowerCase();
    if (!q) return bannedPlayers;
    return bannedPlayers.filter(
      (p) =>
        p.nickname.toLowerCase().includes(q) ||
        p.zillaName.toLowerCase().includes(q) ||
        p.banRef.toLowerCase().includes(q) ||
        (p.banReason || "").toLowerCase().includes(q)
    );
  }, [bannedPlayers, bannedSearch]);

  const visibleReports = previewData
    ? statusFilter === "all"
      ? reports
      : statusFilter === "banned"
        ? []
        : reports.filter((r) => r.status === statusFilter)
    : reports;

  const renderLast5Inspector = (
    inspectorKey: string,
    playerId: string,
    suspectName: string,
    highlightRoomId?: string | null
  ) => {
    const mode = inspectorModeByKey[inspectorKey] ?? "human";
    const cacheKey = `${playerId}:${mode}`;
    const entry = gamesCache[cacheKey];
    const games = entry?.games ?? [];
    const aggregate = computeAggregateVerdict(games, sf19ByMatchId);
    const isThisBatchRunning = batchProgress?.key === inspectorKey;
    const unanalyzedCount = games.filter((g) => {
      if (!g.movesSan) return false;
      const sf = sf19ByMatchId[g.matchId];
      return !sf || sf.accuracy === undefined;
    }).length;

    return (
      <div className="rounded-xl bg-[#181614] border border-[#3A3833] p-3.5 space-y-3">
        {/* Inspector Header */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F5B731]">
              <History className="w-3.5 h-3.5" />
              Last 5 Games — {suspectName}
            </span>

            <div className="flex rounded-md bg-[#262421] border border-[#3A3833] p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => switchInspectorMode(inspectorKey, playerId, "human", highlightRoomId)}
                className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                  mode === "human" ? "bg-[#81B64C] text-white" : "text-[#9B9892] hover:text-white"
                }`}
              >
                Human
              </button>
              <button
                type="button"
                onClick={() => switchInspectorMode(inspectorKey, playerId, "all", highlightRoomId)}
                className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                  mode === "all" ? "bg-[#81B64C] text-white" : "text-[#9B9892] hover:text-white"
                }`}
              >
                All (incl. AI)
              </button>
            </div>

            {entry?.recentForm && entry.recentForm.games > 0 && (
              <span className="px-2 py-0.5 rounded bg-[#262421] border border-[#3A3833] font-mono text-[10.5px] text-[#CFCBC3]">
                Last {entry.recentForm.games} PvP: {entry.recentForm.wins}W-{entry.recentForm.losses}L
                {entry.recentForm.draws > 0 ? `-${entry.recentForm.draws}D` : ""} (
                {entry.recentForm.winRate}%)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {isThisBatchRunning ? (
              <button
                type="button"
                onClick={handleStopBatch}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] border border-[#B91C1C] text-white text-[11px] font-bold cursor-pointer"
              >
                <Square className="w-3 h-3 fill-current" />
                Stop ({batchProgress.current}/{batchProgress.total})
              </button>
            ) : (
              games.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress) || unanalyzedCount === 0}
                  onClick={() => void handleRunBatchSf19(inspectorKey, games)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1D2D21] hover:bg-[#253C2A] border border-[#3D6B46] text-[#86EFAC] text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <Microscope className="w-3.5 h-3.5" />
                  {unanalyzedCount === 0
                    ? "All Games Analyzed"
                    : `Analyze ${unanalyzedCount === games.length ? `All ${games.length}` : unanalyzedCount} Games (SF19)`}
                </button>
              )
            )}
            <button
              type="button"
              disabled={Boolean(entry?.loading)}
              onClick={() => void fetchPlayerGames(playerId, mode, highlightRoomId, true)}
              className="p-1.5 rounded-lg bg-[#262421] hover:bg-[#302E2B] border border-[#3A3833] text-[#CFCBC3] cursor-pointer disabled:opacity-50"
              title="Reload games"
            >
              <RefreshCw className={`w-3 h-3 ${entry?.loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Live Batch Progress */}
        {isThisBatchRunning && (
          <div className="rounded-lg bg-[#1D2D21]/70 border border-[#3D6B46] px-3 py-2 flex items-center gap-2 text-[11px] text-[#86EFAC] font-mono">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{batchProgress.label}</span>
          </div>
        )}

        {/* Aggregate Fair Play Verdict Strip */}
        {aggregate && (
          <div
            className={`rounded-lg border px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap ${
              aggregate.risk === "high"
                ? "bg-[#4A2020]/60 border-[#993B3B]"
                : aggregate.risk === "suspicious"
                  ? "bg-[#3D3118]/60 border-[#6E5624]"
                  : "bg-[#1C2E1F]/60 border-[#355A3B]"
            }`}
          >
            <div className="flex items-center gap-3 flex-wrap text-[11px] font-mono">
              <span className="font-bold text-white">
                Avg SF19:{" "}
                <span
                  className={
                    aggregate.avgAccuracy >= 92
                      ? "text-[#FCA5A5]"
                      : aggregate.avgAccuracy >= 86
                        ? "text-[#FCD34D]"
                        : "text-[#86EFAC]"
                  }
                >
                  {aggregate.avgAccuracy.toFixed(1)}%
                </span>{" "}
                <span className="text-[#9B9892]">({aggregate.analyzedCount} games)</span>
              </span>
              {aggregate.totalMovesSum > 0 && (
                <span className="text-[#E5E3DE]">
                  Best+: {aggregate.bestMovesSum}/{aggregate.totalMovesSum} (
                  {aggregate.bestRatePct.toFixed(1)}%)
                </span>
              )}
              <span className="text-[#CFCBC3]">
                ≥90%: {aggregate.highAccCount}/{aggregate.analyzedCount}
              </span>
              {aggregate.hasTelemetryCount > 0 && (
                <span className="text-[#CFCBC3]">
                  Tabs: {aggregate.totalTabSwitches} · {formatBlurDuration(aggregate.totalBlurSec)}
                </span>
              )}
            </div>

            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                aggregate.risk === "high"
                  ? "bg-[#DC2626] text-white"
                  : aggregate.risk === "suspicious"
                    ? "bg-[#D97706] text-white"
                    : "bg-[#22C55E] text-[#052010]"
              }`}
            >
              {aggregate.risk === "high"
                ? "High Engine Risk"
                : aggregate.risk === "suspicious"
                  ? "Suspicious"
                  : "Normal Pattern"}
            </span>
          </div>
        )}

        {/* Game List */}
        {entry?.loading ? (
          <div className="py-5 text-center text-xs text-[#9B9892]">
            <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1.5 text-[#81B64C]" />
            Loading recent games...
          </div>
        ) : entry?.error ? (
          <div className="rounded-lg bg-[#4A2020]/50 border border-[#7F3030] px-3 py-2 text-xs text-[#FCA5A5]">
            {entry.error}
          </div>
        ) : games.length === 0 ? (
          <div className="py-4 text-center text-xs text-[#9B9892]">
            No {mode === "human" ? "human " : ""}matches recorded yet for this player.
          </div>
        ) : (
          <div className="space-y-2">
            {games.map((g) => {
              const sf = sf19ByMatchId[g.matchId];
              const movesOpen = Boolean(expandedGameMoves[g.matchId]);
              const sw = g.suspectTabSwitches;
              const swHigh = sw !== null && sw >= 6;
              const swMed = sw !== null && sw >= 3 && sw < 6;
              const fullMoves = g.movesCount > 0 ? Math.ceil(g.movesCount / 2) : 0;

              return (
                <div
                  key={g.matchId}
                  className={`rounded-lg bg-[#201E1B] border p-2.5 space-y-2 ${
                    g.isReportedRoom ? "border-[#F5B731]/65" : "border-[#32302C]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                      {g.isReportedRoom && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F5B731] text-[#1A1405] text-[9.5px] font-black uppercase tracking-wider">
                          REPORTED
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                          g.suspectOutcome === "win"
                            ? "bg-[#22391F] text-[#86EFAC]"
                            : g.suspectOutcome === "loss"
                              ? "bg-[#4A2020] text-[#FCA5A5]"
                              : "bg-[#302E2B] text-[#CFCBC3]"
                        }`}
                      >
                        {g.suspectOutcome}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#2B2926] border border-[#3A3833] text-[10px] font-bold text-[#CFCBC3] uppercase">
                        {g.matchMode === "queue" ? "PvP" : g.matchMode}
                      </span>
                      <span className="font-mono text-[#E5E3DE] font-bold">{g.timeControl}</span>
                      <span className="text-[#9B9892]">vs</span>
                      <span className="text-white font-semibold">{g.opponentName}</span>
                      {g.opponentElo !== null && (
                        <span className="font-mono text-[#9B9892]">({g.opponentElo})</span>
                      )}
                      <span className="text-[#9B9892]">
                        · {g.suspectColor === "b" ? "Black" : "White"} · {fullMoves} moves ·{" "}
                        {formatTimeAgo(g.createdAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {sw !== null && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${
                            swHigh
                              ? "bg-[#4A2020] border-[#993B3B] text-[#FCA5A5]"
                              : swMed
                                ? "bg-[#3D3118] border-[#6E5624] text-[#FCD34D]"
                                : "bg-[#181614] border-[#3A3833] text-[#CFCBC3]"
                          }`}
                        >
                          <EyeOff className="w-3 h-3" />
                          {sw} · {formatBlurDuration(g.suspectBlurSec)}
                        </span>
                      )}

                      {sf?.accuracy !== undefined ? (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10.5px] font-bold ${
                            sf.accuracy >= 92
                              ? "bg-[#4A2020] border-[#993B3B] text-[#FCA5A5]"
                              : sf.accuracy >= 84
                                ? "bg-[#3D3118] border-[#6E5624] text-[#FCD34D]"
                                : "bg-[#1C2E1F] border-[#355A3B] text-[#86EFAC]"
                          }`}
                        >
                          {sf.accuracy.toFixed(1)}% ({sf.bestMoves}/{sf.totalMoves})
                        </span>
                      ) : sf?.error ? (
                        <span className="text-[10px] text-[#9B9892]">{sf.error}</span>
                      ) : (
                        g.movesSan && (
                          <button
                            type="button"
                            disabled={Boolean(sf?.loading || batchProgress)}
                            onClick={() => void handleRunMatchSf19(g)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1D2D21] hover:bg-[#253C2A] border border-[#3D6B46] text-[#86EFAC] text-[10.5px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {sf?.loading ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Microscope className="w-3 h-3" />
                            )}
                            SF19
                          </button>
                        )
                      )}

                      {g.movesSan && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedGameMoves((prev) => ({
                                ...prev,
                                [g.matchId]: !prev[g.matchId],
                              }))
                            }
                            className="px-2 py-0.5 rounded bg-[#262421] hover:bg-[#302E2B] border border-[#3A3833] text-[10px] font-semibold text-[#CFCBC3] cursor-pointer"
                          >
                            {movesOpen ? "Hide" : "Moves"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyPgn(suspectName, g)}
                            className="p-1 rounded bg-[#262421] hover:bg-[#302E2B] border border-[#3A3833] text-[#CFCBC3] cursor-pointer"
                            title="Copy PGN"
                          >
                            {copiedPgnId === g.matchId ? (
                              <Check className="w-3 h-3 text-[#86EFAC]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {movesOpen && g.movesSan && (
                    <div className="rounded bg-[#141311] border border-[#2F2D29] px-3 py-2 font-mono text-[10.5px] text-[#CFCBC3] leading-relaxed break-words">
                      {formatNumberedMoves(g.movesSan)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 4-Card Fair Play KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter("open")}
          className="text-left rounded-xl bg-[#262421] hover:bg-[#2C2A26] border border-[#3A3833] p-4 cursor-pointer transition-colors"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FCD34D]">
            Open Reports
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F5B731] mt-1">
            {counts.open}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">Awaiting review</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("actioned")}
          className="text-left rounded-xl bg-[#262421] hover:bg-[#2C2A26] border border-[#3A3833] p-4 cursor-pointer transition-colors"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#81B64C]">
            Actioned
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-white mt-1">
            {counts.actioned}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">Violations handled</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("banned")}
          className="text-left rounded-xl bg-[#262421] hover:bg-[#2C2A26] border border-[#3A3833] hover:border-[#7F3030] p-4 cursor-pointer transition-colors"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FCA5A5]">
            Banned Players
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#F87171] mt-1">
            {counts.bannedPlayers}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">Click to view &amp; unban</div>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className="text-left rounded-xl bg-[#262421] hover:bg-[#2C2A26] border border-[#3A3833] p-4 cursor-pointer transition-colors"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
            Total Reports
          </div>
          <div className="font-mono text-2xl sm:text-3xl font-black text-[#E5E3DE] mt-1">
            {counts.total}
          </div>
          <div className="text-[11px] text-[#9B9892] mt-0.5">All-time fair-play queue</div>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex rounded-lg bg-[#262421] border border-[#3A3833] p-0.5 flex-wrap">
          {(
            [
              { id: "open", label: `Open (${counts.open})` },
              { id: "all", label: `All (${counts.total})` },
              { id: "actioned", label: `Actioned (${counts.actioned})` },
              { id: "dismissed", label: `Dismissed (${counts.dismissed})` },
              { id: "banned", label: `Banned (${counts.bannedPlayers})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? tab.id === "banned"
                    ? "bg-[#DC2626] text-white"
                    : "bg-[#81B64C] text-white"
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

      {actionError && (
        <div className="rounded-xl bg-[#4A2020]/60 border border-[#7F3030] px-4 py-2.5 text-xs text-[#FCA5A5] flex items-center justify-between gap-2">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-[11px] font-bold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* BANNED PLAYERS VIEW */}
      {statusFilter === "banned" ? (
        loading ? (
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-10 text-center text-xs text-[#9B9892]">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#F87171]" />
            Loading banned players...
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#9B9892] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={bannedSearch}
                onChange={(e) => setBannedSearch(e.target.value)}
                placeholder="Search banned players by username, Zilla, or Appeal Ref (DBR-XXXXXX)..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#262421] border border-[#3A3833] text-xs text-white placeholder:text-[#7D7972] focus:outline-none focus:border-[#F5B731]"
              />
            </div>

            {filteredBannedPlayers.length === 0 ? (
              <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-10 text-center">
                <ShieldCheck className="w-8 h-8 text-[#81B64C] mx-auto mb-2 opacity-80" />
                <div className="text-sm font-bold text-white">No Banned Players Found</div>
                <p className="text-xs text-[#9B9892] mt-1">
                  {bannedSearch.trim()
                    ? "Try a different username, Zilla, or Appeal Ref."
                    : "No accounts are currently restricted."}
                </p>
              </div>
            ) : (
              filteredBannedPlayers.map((p) => {
                const isBusy = busyKey === `p-${p.id}`;
                const inspectorKey = `b-${p.id}`;
                const inspectorOpen = openInspectorKey === inspectorKey;
                return (
                  <div
                    key={p.id}
                    className="rounded-xl bg-[#262421] border border-[#7F3030] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-white">{p.nickname}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#302E2B] text-[#E5E3DE] border border-[#3A3833]">
                            {p.isRegistered ? "Account" : "Guest"}
                          </span>
                          <span className="text-xs font-bold text-[#F5B731]">{p.zillaName}</span>
                          <span className="font-mono text-xs text-[#9B9892]">
                            {p.elo} ELO · {p.wins}W/{p.losses}L/{p.draws}D
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[#181614] border border-[#3A3833] font-mono text-[10px] font-bold text-[#FCD34D]">
                            {p.banRef}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-[10px] font-black uppercase tracking-wider text-white">
                            BANNED
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9B9892]">
                          {p.bannedAt ? `Banned ${formatTimeAgo(p.bannedAt)}` : "Banned"}
                          {p.reportCount > 0 ? ` · ${p.reportCount} report(s)` : ""}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => toggleInspector(inspectorKey, p.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#1C1A17] hover:bg-[#2F2D29] border border-[#3A3833] text-[#F5B731] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          {inspectorOpen ? "Hide Last 5 Games" : "Inspect Last 5 Games"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDirectPlayerBanToggle(p.id, "unban")}
                          className="px-3 py-1.5 rounded-lg bg-[#22391F] hover:bg-[#2B4927] border border-[#3F6B36] text-[#86EFAC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" />
                          )}
                          Unban Player
                        </button>
                      </div>
                    </div>

                    {p.banReason && (
                      <div className="rounded-lg bg-[#181614] border border-[#3A3833] px-3 py-2 text-xs text-[#FECACA]">
                        <span className="font-bold text-[#FCA5A5]">Reason: </span>
                        {p.banReason}
                      </div>
                    )}

                    {inspectorOpen && renderLast5Inspector(inspectorKey, p.id, p.nickname)}
                  </div>
                );
              })
            )}
          </div>
        )
      ) : loading ? (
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
            const isBusy = busyKey === `r-${r.id}`;
            const inspectorKey = `r-${r.id}`;
            const inspectorOpen = openInspectorKey === inspectorKey;
            const isBanDraftOpen = banDraftReportId === r.id;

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
                        <>
                          <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-[10px] font-black uppercase tracking-wider text-white">
                            BANNED
                          </span>
                          {r.suspectBanRef && (
                            <span className="px-1.5 py-0.5 rounded bg-[#181614] border border-[#3A3833] font-mono text-[10px] font-bold text-[#FCD34D]">
                              {r.suspectBanRef}
                            </span>
                          )}
                        </>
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

                {/* Evidence Signals Strip (Tab Switches + Blur Time + SF19 Accuracy + Last 5 Games) */}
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
                        disabled={Boolean(sf?.loading || batchProgress)}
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

                  {r.reportedPlayerId && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleInspector(inspectorKey, r.reportedPlayerId!, r.roomId)
                      }
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                        inspectorOpen
                          ? "bg-[#3D3118] border-[#F5B731]/60 text-[#FCD34D]"
                          : "bg-[#1C1A17] hover:bg-[#2F2D29] border-[#3A3833] text-[#F5B731]"
                      }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      {inspectorOpen ? "Hide Last 5 Games" : "Inspect Last 5 Games"}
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

                {/* Expandable Last 5 Games Investigation Drawer */}
                {inspectorOpen &&
                  r.reportedPlayerId &&
                  renderLast5Inspector(inspectorKey, r.reportedPlayerId, r.reportedName, r.roomId)}

                {/* Inline Ban Reason Confirmation Bar */}
                {isBanDraftOpen && r.reportedPlayerId && (
                  <div className="rounded-xl bg-[#2B1919] border border-[#7F3030] p-3 space-y-2">
                    <div className="text-[11px] font-bold text-[#FCA5A5]">
                      Ban reason shown to {r.reportedName} on their appeal pop-up:
                    </div>
                    <input
                      type="text"
                      value={banDraftReason}
                      maxLength={255}
                      onChange={(e) => setBanDraftReason(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg bg-[#181212] border border-[#6E3434] text-xs text-white focus:outline-none focus:border-[#F87171]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setBanDraftReportId(null)}
                        className="px-3 py-1 rounded-lg bg-[#302E2B] hover:bg-[#3B3935] text-xs font-semibold text-[#CFCBC3] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handlePatchReport(r.id, {
                            banAction: "ban",
                            banReason:
                              banDraftReason.trim() ||
                              DEFAULT_BAN_REASON_BY_CATEGORY[r.reason],
                            adminNote: "Fair-play ban applied after review",
                          })
                        }
                        className="px-3 py-1 rounded-lg bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Ban className="w-3.5 h-3.5" />
                        )}
                        Confirm Ban
                      </button>
                    </div>
                  </div>
                )}

                {/* Action Row */}
                <div className="flex items-center justify-end gap-2 flex-wrap pt-1 border-t border-[#32302C]">
                  {r.reportedPlayerId &&
                    (r.suspectIsBanned ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePatchReport(r.id, { banAction: "unban" })}
                        className="px-3 py-1.5 rounded-lg bg-[#22391F] hover:bg-[#2B4927] border border-[#3F6B36] text-[#86EFAC] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Unban Player
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setBanDraftReportId(r.id);
                          setBanDraftReason(
                            DEFAULT_BAN_REASON_BY_CATEGORY[r.reason] ||
                              DEFAULT_BAN_REASON_BY_CATEGORY.other
                          );
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] border border-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" /> Fair-Play Ban
                      </button>
                    ))}

                  {r.status === "open" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePatchReport(r.id, { status: "dismissed" })}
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
