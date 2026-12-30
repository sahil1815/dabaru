"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Color, type PieceSymbol } from "chess.js";
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  History,
  Microscope,
  Pause,
  Play,
  RefreshCw,
  RotateCw,
  ScanSearch,
  Swords,
} from "lucide-react";
import { ChessBoard, type KingOutcomeBadges } from "@/components/board/ChessBoard";
import { EvalBar } from "@/components/board/EvalBar";
import { StauntonPiece } from "@/components/board/StauntonPieces";
import { GameReviewPanel } from "@/components/game/GameReviewPanel";
import { MoveHistory } from "@/components/game/MoveHistory";
import { ReportPlayerModal } from "@/components/game/ReportPlayerModal";
import { getDistrictById } from "@/data/districts";
import { AI_OPPONENT_ZILLA_ID } from "@/data/rivals";
import {
  analyzeGame,
  type GameReviewReport,
  type ReviewProgress,
} from "@/engine/gameReviewer";
import { stockfishBridge } from "@/engine/stockfishBridge";
import { trackAnalysisEvent } from "@/lib/analysisTelemetry";
import { computeCapturedMaterial } from "@/lib/elo";
import {
  reconstructGameFromMatch,
  type HistoryMatchItem,
  type HistorySummary,
} from "@/lib/matchReplay";

interface GameHistoryViewProps {
  playerId?: string;
  playerName: string;
  playerZillaId: string;
  playerElo: number;
  onPlayNow: () => void;
  /** Optional preloaded data for preview/testing without a live DB */
  initialData?: {
    summary: HistorySummary;
    matches: HistoryMatchItem[];
    hasMore?: boolean;
  };
  initialSelectedId?: number | null;
}

type OutcomeFilter = "all" | "win" | "loss" | "draw";
type ModeFilter = "all" | "human" | "ai";

const EMPTY_SUMMARY: HistorySummary = {
  total: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  humanGames: 0,
  aiGames: 0,
  replayableGames: 0,
};

function formatRelativeDate(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function formatShortReason(reason: string): string {
  const lower = reason.toLowerCase();
  if (lower.includes("checkmate")) return "Checkmate";
  if (lower.includes("timeout") || lower.includes("flag")) return "Timeout";
  if (lower.includes("opponent resigned")) return "Opponent resigned";
  if (lower.includes("resign")) return "Resigned";
  if (lower.includes("stalemate")) return "Stalemate";
  if (lower.includes("repetition")) return "Repetition";
  if (lower.includes("insufficient")) return "Insufficient mat.";
  if (lower.includes("50")) return "50-move draw";
  return reason;
}

function ReplayPlayerBar({
  nickname,
  zillaCode,
  zillaName,
  elo,
  isAI,
  pieceColor,
  capturedPieces,
  materialAdvantage,
}: {
  nickname: string;
  zillaCode: string;
  zillaName: string;
  elo: number | null;
  isAI: boolean;
  pieceColor: Color;
  capturedPieces: Array<Exclude<PieceSymbol, "k">>;
  materialAdvantage: number;
}) {
  const capturedColor: Color = pieceColor === "w" ? "b" : "w";
  return (
    <div className="flex items-center justify-between gap-2.5 py-2 px-1">
      <div className="flex items-center gap-2 min-w-0">
        <div
          className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center font-extrabold text-[11px] tracking-tight border ${
            isAI
              ? "bg-[#22252B] border-[#22C55E]/30 text-[#22C55E]"
              : "bg-[#22252B] border-white/[0.1] text-[#E5E7EB]"
          }`}
        >
          {isAI ? <Bot className="w-4 h-4" /> : zillaCode}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-sm text-white truncate leading-tight">
              {nickname}
            </span>
            {elo !== null && (
              <span className="font-mono text-xs text-[#9096A2] shrink-0">({elo})</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 h-[18px] overflow-hidden mt-0.5">
            <span className="text-[10.5px] font-medium text-[#9096A2] truncate">
              {isAI ? "AI Opponent" : zillaName}
            </span>
            {capturedPieces.length > 0 && (
              <div className="flex items-center -space-x-1.5 ml-1 overflow-hidden">
                {capturedPieces.slice(0, 9).map((pt, idx) => (
                  <div key={`${pt}-${idx}`} className="w-3.5 h-3.5 shrink-0 opacity-90">
                    <StauntonPiece color={capturedColor} type={pt} className="w-full h-full" />
                  </div>
                ))}
              </div>
            )}
            {materialAdvantage > 0 && (
              <span className="font-mono text-[10px] font-bold text-[#D1D5DB] bg-[#22252B] px-1 rounded leading-tight">
                +{materialAdvantage}
              </span>
            )}
          </div>
        </div>
      </div>

      <span
        className={`shrink-0 inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[10px] font-bold uppercase tracking-wider ${
          pieceColor === "w"
            ? "bg-[#EEEED2]/12 border-[#EEEED2]/30 text-[#EEEED2]"
            : "bg-white/[0.05] border-white/[0.14] text-[#CBD5E1]"
        }`}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full border ${
            pieceColor === "w"
              ? "bg-[#EEEED2] border-[#111215]/40"
              : "bg-[#1A1C20] border-white/40"
          }`}
        />
        {pieceColor === "w" ? "White" : "Black"}
      </span>
    </div>
  );
}

export function GameHistoryView({
  playerId = "",
  playerName,
  playerZillaId,
  playerElo,
  onPlayNow,
  initialData,
  initialSelectedId = null,
}: GameHistoryViewProps) {
  const [summary, setSummary] = useState<HistorySummary>(initialData?.summary ?? EMPTY_SUMMARY);
  const [matches, setMatches] = useState<HistoryMatchItem[]>(initialData?.matches ?? []);
  const [hasMore, setHasMore] = useState<boolean>(initialData?.hasMore ?? false);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");

  const [selectedMatch, setSelectedMatch] = useState<HistoryMatchItem | null>(() => {
    if (!initialData || initialSelectedId === null) return null;
    return initialData.matches.find((m) => m.id === initialSelectedId) ?? null;
  });

  // Replay state
  const [viewPly, setViewPly] = useState<number>(0);
  const [orientation, setOrientation] = useState<Color>("w");
  const [autoPlaying, setAutoPlaying] = useState<boolean>(false);
  const [copiedPgn, setCopiedPgn] = useState<boolean>(false);
  const [reportModalOpen, setReportModalOpen] = useState<boolean>(false);
  const [reportedMatchIds, setReportedMatchIds] = useState<Record<number, boolean>>({});

  // Stockfish 19 Review state
  const [reviewActive, setReviewActive] = useState<boolean>(false);
  const [reviewLoading, setReviewLoading] = useState<boolean>(false);
  const [reviewProgress, setReviewProgress] = useState<ReviewProgress>({
    completed: 0,
    total: 0,
    partialEvals: [],
  });
  const [reviewReport, setReviewReport] = useState<GameReviewReport | null>(null);
  const reviewAbortRef = useRef<AbortController | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);

  const stopReview = useCallback(() => {
    if (reviewAbortRef.current) {
      reviewAbortRef.current.abort();
      reviewAbortRef.current = null;
    }
    stockfishBridge.stopAnalysis();
    setReviewActive(false);
    setReviewLoading(false);
    setReviewReport(null);
    setReviewProgress({ completed: 0, total: 0, partialEvals: [] });
  }, []);

  useEffect(() => {
    return () => {
      stopReview();
      if (historyAbortRef.current) {
        historyAbortRef.current.abort();
        historyAbortRef.current = null;
      }
    };
  }, [stopReview]);

  const fetchHistory = useCallback(
    async (opts?: { offset?: number; append?: boolean }) => {
      if (initialData && !opts?.append && opts?.offset === undefined) {
        return;
      }
      if (historyAbortRef.current) {
        historyAbortRef.current.abort();
      }
      const ctrl = new AbortController();
      historyAbortRef.current = ctrl;

      const offset = opts?.offset ?? 0;
      const append = opts?.append ?? false;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const qs = new URLSearchParams({
          limit: "25",
          offset: String(offset),
          filter: outcomeFilter,
          mode: modeFilter,
        });
        const res = await fetch(`/api/matches/history?${qs.toString()}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          summary?: HistorySummary;
          matches?: HistoryMatchItem[];
          hasMore?: boolean;
        } | null;
        if (ctrl.signal.aborted) return;

        if (!res.ok || !data?.ok) {
          setError(data?.error || "Could not load your saved games.");
          return;
        }
        if (data.summary) setSummary(data.summary);
        const incoming = Array.isArray(data.matches) ? data.matches : [];
        setMatches((prev) => (append ? [...prev, ...incoming] : incoming));
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        if (ctrl.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
        setError("Network error loading your games. Please try again.");
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
        if (historyAbortRef.current === ctrl) {
          historyAbortRef.current = null;
        }
      }
    },
    [initialData, outcomeFilter, modeFilter]
  );

  useEffect(() => {
    if (initialData) return;
    void fetchHistory({ offset: 0, append: false });
  }, [fetchHistory, initialData]);

  // Client-side filtering when using preview `initialData`
  const visibleMatches = useMemo(() => {
    if (!initialData) return matches;
    return matches.filter((m) => {
      if (outcomeFilter !== "all" && m.outcome !== outcomeFilter) return false;
      if (modeFilter === "human" && m.isAI) return false;
      if (modeFilter === "ai" && !m.isAI) return false;
      return true;
    });
  }, [initialData, matches, outcomeFilter, modeFilter]);

  const reconstructed = useMemo(
    () => (selectedMatch ? reconstructGameFromMatch(selectedMatch) : null),
    [selectedMatch]
  );

  // Sync orientation and jump to final ply when opening a game
  const openMatch = useCallback(
    (match: HistoryMatchItem) => {
      stopReview();
      setAutoPlaying(false);
      setCopiedPgn(false);
      setSelectedMatch(match);
      setOrientation(match.playerColor);
      const rec = reconstructGameFromMatch(match);
      setViewPly(rec.movesSan.length);
    },
    [stopReview]
  );

  // Support `initialSelectedId` on preview load
  useEffect(() => {
    if (initialData && initialSelectedId !== null && selectedMatch) {
      setOrientation(selectedMatch.playerColor);
      const rec = reconstructGameFromMatch(selectedMatch);
      setViewPly(rec.movesSan.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const backToArchive = useCallback(() => {
    stopReview();
    setAutoPlaying(false);
    setSelectedMatch(null);
  }, [stopReview]);

  // Auto-play interval (stops cleanly via separate effect when reaching final ply)
  useEffect(() => {
    if (!autoPlaying || !reconstructed || !reconstructed.hasFullReplay) return;
    const total = reconstructed.movesSan.length;
    const timer = window.setInterval(() => {
      setViewPly((prev) => Math.min(total, prev + 1));
    }, 750);
    return () => window.clearInterval(timer);
  }, [autoPlaying, reconstructed]);

  useEffect(() => {
    if (autoPlaying && reconstructed && viewPly >= reconstructed.movesSan.length) {
      setAutoPlaying(false);
    }
  }, [autoPlaying, viewPly, reconstructed]);

  // Keyboard navigation in replay room
  useEffect(() => {
    if (!selectedMatch || !reconstructed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") {
        backToArchive();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setAutoPlaying(false);
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setAutoPlaying(false);
        setViewPly((p) => Math.min(reconstructed.movesSan.length, p + 1));
      } else if (e.key === " " && reconstructed.hasFullReplay) {
        if (
          e.target instanceof HTMLButtonElement ||
          e.target instanceof HTMLAnchorElement ||
          e.target instanceof HTMLSelectElement
        ) {
          return;
        }
        e.preventDefault();
        if (autoPlaying) {
          setAutoPlaying(false);
        } else {
          if (viewPly >= reconstructed.movesSan.length) {
            setViewPly(0);
          }
          setAutoPlaying(true);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedMatch, reconstructed, backToArchive, viewPly, autoPlaying]);

  const handleStartAnalysis = useCallback(async () => {
    if (!reconstructed || !reconstructed.hasFullReplay || reconstructed.movesSan.length < 4) return;
    setAutoPlaying(false);
    setReviewActive(true);
    if (reviewReport && reviewReport.moves.length === reconstructed.movesSan.length) {
      return;
    }

    if (reviewAbortRef.current) {
      reviewAbortRef.current.abort();
    }
    const ctrl = new AbortController();
    reviewAbortRef.current = ctrl;
    setReviewLoading(true);
    setReviewReport(null);
    setReviewProgress({ completed: 0, total: reconstructed.movesSan.length, partialEvals: [] });
    setViewPly(reconstructed.movesSan.length);

    try {
      const myElo = selectedMatch?.playerElo ?? playerElo ?? 1200;
      const oppElo = selectedMatch?.opponentElo ?? 1200;
      const whiteElo = selectedMatch?.playerColor === "b" ? oppElo : myElo;
      const blackElo = selectedMatch?.playerColor === "b" ? myElo : oppElo;
      const winnerColor: "w" | "b" | "d" | null = selectedMatch
        ? selectedMatch.outcome === "draw"
          ? "d"
          : selectedMatch.outcome === "win"
            ? selectedMatch.playerColor
            : selectedMatch.playerColor === "w" ? "b" : "w"
        : null;
      const report = await analyzeGame({
        fenHistory: reconstructed.fenHistory,
        movesSan: reconstructed.movesSan,
        lastMovesHistory: reconstructed.lastMovesHistory,
        whiteElo,
        blackElo,
        winnerColor,
        onProgress: (prog) => {
          if (!ctrl.signal.aborted) {
            setReviewProgress(prog);
          }
        },
        signal: ctrl.signal,
      });
      if (!ctrl.signal.aborted && report) {
        setReviewReport(report);
        trackAnalysisEvent({
          origin: "ingame",
          source: "history",
          externalPlatform: "dabaru",
          playerId: playerId ?? null,
          playerName,
          zillaId: playerZillaId,
          isRegistered: true,
          matchId: selectedMatch?.id ?? null,
          roomId: selectedMatch?.roomId ?? null,
          timeControl: selectedMatch?.timeControl ?? null,
          movesCount: reconstructed.movesSan.length,
          whiteAccuracy: report.white.accuracy,
          blackAccuracy: report.black.accuracy,
          whiteGameRating: report.white.performanceRating,
          blackGameRating: report.black.performanceRating,
        });
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setReviewLoading(false);
      }
      if (reviewAbortRef.current === ctrl) {
        reviewAbortRef.current = null;
      }
    }
  }, [reconstructed, reviewReport, selectedMatch, playerElo, playerId, playerName, playerZillaId]);

  const handleCopyPgn = useCallback(() => {
    if (!reconstructed) return;
    navigator.clipboard?.writeText(reconstructed.pgn).catch(() => {});
    setCopiedPgn(true);
    window.setTimeout(() => setCopiedPgn(false), 2000);
  }, [reconstructed]);

  const winRate =
    summary.total > 0 ? Math.round((summary.wins / summary.total) * 1000) / 10 : 0;

  // ===================== REPLAY & ANALYSIS ROOM =====================
  if (selectedMatch && reconstructed) {
    const totalPlies = reconstructed.movesSan.length;
    const isFinalPly = !reconstructed.hasFullReplay || viewPly === totalPlies;
    const displayFen = reconstructed.fenHistory[viewPly] ?? reconstructed.fenHistory[0];
    const displayLastMove = reconstructed.lastMovesHistory[viewPly] ?? null;
    const captured = computeCapturedMaterial(displayFen);

    const pZilla = getDistrictById(selectedMatch.playerZillaId || playerZillaId);
    const isOppAI = selectedMatch.isAI || selectedMatch.opponentZillaId === AI_OPPONENT_ZILLA_ID;
    const oZilla = isOppAI ? null : getDistrictById(selectedMatch.opponentZillaId);

    const topColor: Color = orientation === "w" ? "b" : "w";
    const bottomColor: Color = orientation === "w" ? "w" : "b";

    const getBarProps = (color: Color) => {
      const isMe = color === selectedMatch.playerColor;
      const matAdv = color === "w" ? captured.whiteAdvantage : -captured.whiteAdvantage;
      const caps = color === "w" ? captured.byWhite : captured.byBlack;
      if (isMe) {
        return {
          nickname: selectedMatch.playerName || playerName,
          zillaCode: pZilla.code,
          zillaName: pZilla.name,
          elo: selectedMatch.playerElo ?? playerElo,
          isAI: false,
          pieceColor: color,
          capturedPieces: caps,
          materialAdvantage: matAdv,
        };
      }
      return {
        nickname: selectedMatch.opponentName,
        zillaCode: oZilla?.code ?? "AI",
        zillaName: oZilla?.name ?? "AI Opponent",
        elo: selectedMatch.opponentElo,
        isAI: isOppAI,
        pieceColor: color,
        capturedPieces: caps,
        materialAdvantage: matAdv,
      };
    };

    const lowerReason = selectedMatch.reason.toLowerCase();
    const badgeReason: KingOutcomeBadges["reason"] =
      selectedMatch.outcome === "draw"
        ? "draw"
        : lowerReason.includes("checkmate")
          ? "checkmate"
          : lowerReason.includes("timeout") || lowerReason.includes("flag")
            ? "timeout"
            : "resign";

    const pRes =
      selectedMatch.outcome === "win"
        ? "win"
        : selectedMatch.outcome === "loss"
          ? "loss"
          : "draw";
    const oRes =
      selectedMatch.outcome === "win"
        ? "loss"
        : selectedMatch.outcome === "loss"
          ? "win"
          : "draw";
    const kingBadges: KingOutcomeBadges | null = isFinalPly
      ? {
          white: selectedMatch.playerColor === "w" ? pRes : oRes,
          black: selectedMatch.playerColor === "b" ? pRes : oRes,
          reason: badgeReason,
        }
      : null;

    const currentReviewEval = reviewActive
      ? (reviewReport?.evalsByPly[viewPly] ??
          reviewProgress.partialEvals[viewPly] ??
          reviewProgress.partialEvals[reviewProgress.partialEvals.length - 1] ?? {
            whiteCp: 20,
            whiteMate: null,
            whiteWinPct: 51.8,
          })
      : null;

    const currentAnalyzedMove =
      reviewActive && reviewReport && viewPly > 0
        ? reviewReport.moves[viewPly - 1] ?? null
        : null;
    const activeReviewBadge = currentAnalyzedMove
      ? { square: currentAnalyzedMove.to, classification: currentAnalyzedMove.classification }
      : null;
    const activeBestMoveArrow =
      currentAnalyzedMove &&
      (currentAnalyzedMove.classification === "inaccuracy" ||
        currentAnalyzedMove.classification === "mistake" ||
        currentAnalyzedMove.classification === "miss" ||
        currentAnalyzedMove.classification === "blunder") &&
      currentAnalyzedMove.bestMoveFrom &&
      currentAnalyzedMove.bestMoveTo
        ? { from: currentAnalyzedMove.bestMoveFrom, to: currentAnalyzedMove.bestMoveTo }
        : null;

    const verdictMeta =
      selectedMatch.outcome === "win"
        ? { label: "WON", cls: "bg-[#22C55E]/16 border-[#22C55E]/40 text-[#4ADE80]" }
        : selectedMatch.outcome === "loss"
          ? { label: "LOST", cls: "bg-[#EF4444]/16 border-[#EF4444]/40 text-[#FCA5A5]" }
          : { label: "DRAW", cls: "bg-[#F5B731]/16 border-[#F5B731]/40 text-[#F5D07A]" };

    return (
      <div className="w-full max-w-[1140px] mx-auto px-3 sm:px-6 space-y-4 pb-6">
        {/* Top Replay Header */}
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#191B1F] border border-white/[0.08] px-3 py-2.5 sm:px-4">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={backToArchive}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22252B] hover:bg-[#2C3039] border border-white/[0.08] text-xs font-semibold text-white cursor-pointer transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="sm:hidden">Back</span>
              <span className="hidden sm:inline">My Games</span>
            </button>
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-black tracking-wider shrink-0 ${verdictMeta.cls}`}
              >
                {verdictMeta.label}
              </span>
              <span className="text-xs font-semibold text-[#D1D5DB] truncate">
                {formatShortReason(selectedMatch.reason)} · {selectedMatch.timeControl}
              </span>
              {selectedMatch.personalDelta !== null && (
                <span
                  className={`hidden sm:inline font-mono text-[11px] font-bold shrink-0 ${
                    selectedMatch.personalDelta > 0
                      ? "text-[#4ADE80]"
                      : selectedMatch.personalDelta < 0
                        ? "text-[#FCA5A5]"
                        : "text-[#9096A2]"
                  }`}
                >
                  {selectedMatch.personalDelta >= 0 ? "+" : ""}
                  {selectedMatch.personalDelta} ELO
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setOrientation((prev) => (prev === "w" ? "b" : "w"))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22252B] hover:bg-[#2C3039] border border-white/[0.08] text-xs font-semibold text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
              title="Flip board"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Flip</span>
            </button>
            <button
              type="button"
              onClick={handleCopyPgn}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22252B] hover:bg-[#2C3039] border border-white/[0.08] text-xs font-semibold text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
              title="Copy PGN"
            >
              {copiedPgn ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                  <span className="text-[#4ADE80]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">PGN</span>
                </>
              )}
            </button>
            {!isOppAI && (
              <button
                type="button"
                disabled={Boolean(reportedMatchIds[selectedMatch.id])}
                onClick={() => setReportModalOpen(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  reportedMatchIds[selectedMatch.id]
                    ? "bg-[#22C55E]/12 border-[#22C55E]/30 text-[#4ADE80] cursor-default"
                    : "bg-[#22252B] hover:bg-[#2E2022] border-white/[0.08] hover:border-[#EF4444]/40 text-[#9096A2] hover:text-[#FCA5A5] cursor-pointer"
                }`}
                title="Report opponent"
              >
                {reportedMatchIds[selectedMatch.id] ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Reported</span>
                  </>
                ) : (
                  <>
                    <Flag className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Report</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* 2-Column Replay & Analysis Stage */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] gap-4 lg:gap-6 items-start">
          {/* LEFT: Board Stage */}
          <div className="w-full max-w-[min(100%,580px)] mx-auto flex flex-col lg:sticky lg:top-20">
            <ReplayPlayerBar {...getBarProps(topColor)} />

            <div className={reviewActive ? "flex items-stretch gap-1.5 sm:gap-2 w-full" : "relative w-full"}>
              {reviewActive && currentReviewEval && (
                <EvalBar
                  whiteCp={currentReviewEval.whiteCp}
                  whiteMate={currentReviewEval.whiteMate}
                  whiteWinPct={currentReviewEval.whiteWinPct}
                  orientation={orientation}
                />
              )}
              <div className={reviewActive ? "relative flex-1 min-w-0" : "relative w-full"}>
                <ChessBoard
                  fen={displayFen}
                  orientation={orientation}
                  playerColor={selectedMatch.playerColor}
                  lastMove={displayLastMove}
                  lastMoveMeta={displayLastMove}
                  moveSeq={viewPly}
                  kingBadges={kingBadges}
                  reviewBadge={activeReviewBadge}
                  bestMoveArrow={activeBestMoveArrow}
                  interactive={false}
                  onMove={() => false}
                />
              </div>
            </div>

            <ReplayPlayerBar {...getBarProps(bottomColor)} />

            {/* Playback Controls Bar */}
            {reconstructed.hasFullReplay && (
              <div className="mt-1 rounded-xl bg-[#191B1F] border border-white/[0.08] px-2 py-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly(0);
                    }}
                    disabled={viewPly === 0}
                    aria-label="First move"
                    className="p-2 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronFirst className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly((p) => Math.max(0, p - 1));
                    }}
                    disabled={viewPly === 0}
                    aria-label="Previous move"
                    className="p-2 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (autoPlaying) {
                        setAutoPlaying(false);
                      } else {
                        if (viewPly >= totalPlies) setViewPly(0);
                        setAutoPlaying(true);
                      }
                    }}
                    aria-label={autoPlaying ? "Pause replay" : "Auto-play replay"}
                    className="px-3 py-1.5 rounded-lg bg-[#22C55E]/16 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[#4ADE80] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {autoPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly((p) => Math.min(totalPlies, p + 1));
                    }}
                    disabled={viewPly >= totalPlies}
                    aria-label="Next move"
                    className="p-2 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly(totalPlies);
                    }}
                    disabled={viewPly >= totalPlies}
                    aria-label="Last move"
                    className="p-2 rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.08] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    <ChevronLast className="w-4 h-4" />
                  </button>
                </div>
                <span className="font-mono text-[11px] font-semibold text-[#9096A2] pr-1.5 tabular-nums">
                  {viewPly} / {totalPlies}
                </span>
              </div>
            )}
          </div>

          {/* RIGHT: Stockfish 19 Analysis & Move History */}
          <div className="flex flex-col gap-3">
            {reconstructed.hasFullReplay ? (
              reviewActive ? (
                <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 flex flex-col gap-3">
                  <GameReviewPanel
                    loading={reviewLoading}
                    progress={reviewProgress}
                    report={reviewReport}
                    viewPly={viewPly}
                    playerColor={selectedMatch.playerColor}
                    playerName={selectedMatch.playerName || playerName}
                    opponentName={selectedMatch.opponentName}
                    onSelectPly={(ply) => {
                      setAutoPlaying(false);
                      setViewPly(ply);
                    }}
                    onCloseReview={stopReview}
                    onPlayNext={onPlayNow}
                  />
                  <MoveHistory
                    movesSan={reconstructed.movesSan}
                    viewPly={viewPly}
                    onSelectPly={(ply) => {
                      setAutoPlaying(false);
                      setViewPly(ply);
                    }}
                    classifications={reviewReport?.classificationsByPly}
                    compact
                  />
                </div>
              ) : (
                <>
                  {reconstructed.movesSan.length >= 4 && (
                    <div className="rounded-2xl bg-gradient-to-br from-[#13291E] via-[#17211E] to-[#191B1F] border border-[#22C55E]/35 p-4 space-y-3 shadow-[0_12px_36px_rgba(0,0,0,0.35)]">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 flex items-center justify-center shrink-0">
                          <Microscope className="w-5 h-5 text-[#4ADE80]" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-base font-bold text-white leading-tight">
                            Stockfish 19 Game Review
                          </h3>
                          <p className="text-xs text-[#A7B4AF] mt-0.5 leading-relaxed">
                            Get accuracy %, advantage graph, blunder alerts & best-move arrows right in your browser.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleStartAnalysis()}
                        className="w-full py-2.5 px-4 rounded-xl font-bold text-sm text-[#041D11] bg-gradient-to-r from-[#4ADE80] via-[#34D399] to-[#22C55E] hover:brightness-110 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Microscope className="w-4 h-4" />
                        <span>Analyse with Stockfish 19</span>
                      </button>
                    </div>
                  )}

                  <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 space-y-2.5">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#9096A2]">
                        Move List
                      </h3>
                      <span className="font-mono text-[11px] text-[#6B7280]">
                        {Math.ceil(totalPlies / 2)} moves
                      </span>
                    </div>
                    <MoveHistory
                      movesSan={reconstructed.movesSan}
                      viewPly={viewPly}
                      onSelectPly={(ply) => {
                        setAutoPlaying(false);
                        setViewPly(ply);
                      }}
                    />
                  </div>
                </>
              )
            ) : (
              <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#F5B731]/12 border border-[#F5B731]/30 flex items-center justify-center text-[#F5B731] shrink-0">
                    <History className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">Legacy Match Snapshot</h3>
                    <p className="text-[11px] text-[#9096A2]">Final position preserved</p>
                  </div>
                </div>
                <p className="text-xs text-[#A1A8B6] leading-relaxed">
                  This match was played before full move-by-move replay was added, so only the final board position is stored. Every new match you play is automatically saved with complete replay and Stockfish 19 analysis!
                </p>
                <button
                  type="button"
                  onClick={onPlayNow}
                  className="btn-chess-primary w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Swords className="w-3.5 h-3.5" />
                  <span>Play a New Match</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {!isOppAI && (
          <ReportPlayerModal
            open={reportModalOpen}
            onClose={() => setReportModalOpen(false)}
            playerId={playerId}
            reporterName={selectedMatch.playerName || playerName}
            roomId={selectedMatch.roomId ?? null}
            matchId={selectedMatch.id}
            opponentId={null}
            opponentName={selectedMatch.opponentName}
            opponentZillaId={selectedMatch.opponentZillaId}
            opponentZillaName={oZilla?.name ?? null}
            opponentColor={selectedMatch.playerColor === "w" ? "b" : "w"}
            timeControl={selectedMatch.timeControl}
            movesSan={reconstructed.movesSan}
            onSubmitted={() => {
              setReportedMatchIds((prev) => ({ ...prev, [selectedMatch.id]: true }));
            }}
          />
        )}
      </div>
    );
  }

  // ===================== ARCHIVE LIST VIEW =====================
  return (
    <div className="w-full max-w-[920px] mx-auto px-3 sm:px-6 space-y-4 pb-6">
      {/* Header Card */}
      <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 sm:p-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#22C55E]/14 border border-[#22C55E]/35 flex items-center justify-center text-[#4ADE80] shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-white leading-tight">
              My Games
            </h2>
            <p className="text-xs text-[#9096A2] mt-0.5 leading-snug">
              Watch & analyse your past matches with Stockfish 19
            </p>
          </div>
        </div>

        {!initialData && (
          <button
            type="button"
            onClick={() => void fetchHistory({ offset: 0, append: false })}
            disabled={loading}
            aria-label="Refresh match history"
            className="p-2 rounded-xl bg-[#22252B] hover:bg-[#2C3039] border border-white/[0.08] text-[#9096A2] hover:text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        )}
      </div>

      {/* Career Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl bg-[#191B1F] border border-white/[0.08] px-3.5 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
            Saved Matches
          </div>
          <div className="font-mono text-xl font-black text-white mt-0.5 tabular-nums">
            {summary.total}
          </div>
        </div>
        <div className="rounded-xl bg-[#191B1F] border border-white/[0.08] px-3.5 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
            Win Rate
          </div>
          <div className="font-mono text-xl font-black text-[#4ADE80] mt-0.5 tabular-nums">
            {winRate}%
          </div>
        </div>
        <div className="rounded-xl bg-[#191B1F] border border-white/[0.08] px-3.5 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
            W · L · D
          </div>
          <div className="font-mono text-base sm:text-lg font-black mt-1 tabular-nums flex items-center gap-1">
            <span className="text-[#4ADE80]">{summary.wins}</span>
            <span className="text-[#4B5563]">·</span>
            <span className="text-[#FCA5A5]">{summary.losses}</span>
            <span className="text-[#4B5563]">·</span>
            <span className="text-[#F5D07A]">{summary.draws}</span>
          </div>
        </div>
        <div className="rounded-xl bg-[#191B1F] border border-white/[0.08] px-3.5 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
            Human / AI
          </div>
          <div className="font-mono text-base sm:text-lg font-black text-white mt-1 tabular-nums">
            {summary.humanGames}{" "}
            <span className="text-[#4B5563] text-sm">/</span>{" "}
            <span className="text-[#9096A2]">{summary.aiGames}</span>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: "all", label: "All" },
              { id: "win", label: "Wins" },
              { id: "loss", label: "Losses" },
              { id: "draw", label: "Draws" },
            ] as const
          ).map((f) => {
            const active = outcomeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setOutcomeFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? "bg-[#22C55E]/15 border-[#22C55E]/40 text-[#4ADE80]"
                    : "bg-[#191B1F] border-white/[0.08] text-[#9096A2] hover:text-white hover:bg-[#22252B]"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded-lg bg-[#191B1F] border border-white/[0.08] p-0.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "human", label: "Human" },
              { id: "ai", label: "AI" },
            ] as const
          ).map((m) => {
            const active = modeFilter === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setModeFilter(m.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-[#22252B] text-white shadow-sm"
                    : "text-[#9096A2] hover:text-white"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Match List */}
      {error ? (
        <div className="rounded-2xl bg-[#191B1F] border border-[#EF4444]/35 p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[#FCA5A5]">{error}</p>
          <button
            type="button"
            onClick={() => void fetchHistory({ offset: 0, append: false })}
            className="btn-chess-secondary px-4 py-2 rounded-lg text-xs font-bold cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[74px] rounded-xl bg-[#191B1F] border border-white/[0.06] animate-pulse"
            />
          ))}
        </div>
      ) : visibleMatches.length === 0 ? (
        <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] px-5 py-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#22C55E]/12 border border-[#22C55E]/25 flex items-center justify-center text-[#4ADE80] mx-auto">
            <Swords className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">
              {summary.total === 0 ? "No saved games yet" : "No matches match this filter"}
            </h3>
            <p className="text-xs text-[#9096A2] mt-1 max-w-[300px] mx-auto">
              {summary.total === 0
                ? "Play your next game and it will appear here automatically with full replay and Stockfish 19 analysis."
                : "Try switching the result or opponent filter above."}
            </p>
          </div>
          {summary.total === 0 && (
            <button
              type="button"
              onClick={onPlayNow}
              className="btn-chess-primary px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Swords className="w-3.5 h-3.5" />
              <span>Play a Match</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {visibleMatches.map((m) => {
            const isOppAI = m.isAI || m.opponentZillaId === AI_OPPONENT_ZILLA_ID;
            const oZilla = isOppAI ? null : getDistrictById(m.opponentZillaId);
            const verdict =
              m.outcome === "win"
                ? {
                    bar: "bg-[#22C55E]",
                    badge: "bg-[#22C55E]/15 border-[#22C55E]/35 text-[#4ADE80]",
                    label: "WIN",
                  }
                : m.outcome === "loss"
                  ? {
                      bar: "bg-[#EF4444]",
                      badge: "bg-[#EF4444]/15 border-[#EF4444]/35 text-[#FCA5A5]",
                      label: "LOSS",
                    }
                  : {
                      bar: "bg-[#F5B731]",
                      badge: "bg-[#F5B731]/15 border-[#F5B731]/35 text-[#F5D07A]",
                      label: "DRAW",
                    };

            return (
              <div
                key={m.id}
                className="group relative rounded-xl bg-[#191B1F] hover:bg-[#1E2127] border border-white/[0.08] hover:border-white/[0.16] transition-all overflow-hidden flex items-stretch"
              >
                {/* Left outcome stripe */}
                <div className={`w-1 shrink-0 ${verdict.bar}`} />

                <div className="flex-1 min-w-0 px-3 py-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Result pill */}
                    <span
                      className={`w-[46px] text-center py-1 rounded-md border font-mono text-[10px] font-black tracking-wider shrink-0 ${verdict.badge}`}
                    >
                      {verdict.label}
                    </span>

                    {/* Opponent + metadata */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span
                          className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                            m.playerColor === "w"
                              ? "bg-[#EEEED2] border-[#111215]/40"
                              : "bg-[#1A1C20] border-white/45"
                          }`}
                          title={m.playerColor === "w" ? "Played as White" : "Played as Black"}
                        />
                        <span className="font-bold text-sm text-white truncate max-w-[140px] sm:max-w-[200px]">
                          {m.opponentName}
                        </span>
                        <span className="font-mono text-[11px] text-[#9096A2] shrink-0">
                          ({m.opponentElo})
                        </span>
                        {isOppAI ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#22C55E]/12 border border-[#22C55E]/25 text-[#4ADE80] text-[9.5px] font-bold shrink-0">
                            <Bot className="w-2.5 h-2.5" />
                            AI
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-[#D1D5DB] text-[9.5px] font-semibold shrink-0">
                            {oZilla?.name}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#8B93A3] flex-wrap">
                        <span className="font-mono font-semibold text-[#D1D5DB]">
                          {m.timeControl}
                        </span>
                        <span>·</span>
                        <span>{formatShortReason(m.reason)}</span>
                        <span>·</span>
                        <span className="font-mono">
                          {m.movesCount > 0 ? `${Math.ceil(m.movesCount / 2)} moves` : "0 moves"}
                        </span>
                        <span>·</span>
                        <span>{formatRelativeDate(m.createdAt)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right: ELO delta + action button */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-[56px] sm:pl-0">
                    {m.personalDelta !== null ? (
                      <span
                        className={`font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded ${
                          m.personalDelta > 0
                            ? "bg-[#22C55E]/12 text-[#4ADE80]"
                            : m.personalDelta < 0
                              ? "bg-[#EF4444]/12 text-[#FCA5A5]"
                              : "bg-white/[0.05] text-[#9096A2]"
                        }`}
                      >
                        {m.personalDelta >= 0 ? "+" : ""}
                        {m.personalDelta}
                      </span>
                    ) : (
                      <span />
                    )}

                    <button
                      type="button"
                      onClick={() => openMatch(m)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer shrink-0 ${
                        m.hasReplay
                          ? "bg-[#22C55E]/14 hover:bg-[#22C55E]/24 border-[#22C55E]/35 text-[#4ADE80]"
                          : "bg-[#22252B] hover:bg-[#2C3039] border-white/[0.1] text-[#D1D5DB]"
                      }`}
                    >
                      {m.hasReplay ? (
                        <>
                          <ScanSearch className="w-3.5 h-3.5" />
                          <span>Watch & Analyse</span>
                        </>
                      ) : (
                        <>
                          <History className="w-3.5 h-3.5" />
                          <span>Final Board</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {hasMore && !initialData && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => void fetchHistory({ offset: matches.length, append: true })}
                disabled={loadingMore}
                className="btn-chess-secondary px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {loadingMore ? "Loading more..." : "Load More Games"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
