"use client";

import React, { useMemo } from "react";
import { type Color } from "chess.js";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Microscope,
  Share2,
  SkipForward,
  Swords,
  X,
} from "lucide-react";
import {
  CLASSIFICATION_META,
  CLASSIFICATION_ORDER,
  formatEvalLabel,
  type GameReviewReport,
  type MoveClassification,
  type PlyEvalPoint,
} from "@/engine/gameReviewer";

interface GameReviewPanelProps {
  loading: boolean;
  progress: { completed: number; total: number; partialEvals?: PlyEvalPoint[] };
  report: GameReviewReport | null;
  viewPly: number;
  playerColor: Color;
  playerName: string;
  opponentName: string;
  onSelectPly: (ply: number) => void;
  onCloseReview: () => void;
  onPlayNext: () => void;
  onOpenShareCard?: () => void;
  compact?: boolean;
}

const ALWAYS_SHOWN_TYPES = new Set<MoveClassification>([
  "brilliant",
  "best",
  "inaccuracy",
  "mistake",
  "blunder",
]);

const KEY_TYPES = new Set<MoveClassification>([
  "brilliant",
  "great",
  "mistake",
  "miss",
  "blunder",
]);

function AdvantageGraph({
  evals,
  totalPlies,
  viewPly,
  onSelectPly,
  compact,
}: {
  evals: PlyEvalPoint[];
  totalPlies: number;
  viewPly: number;
  onSelectPly: (ply: number) => void;
  compact?: boolean;
}) {
  const width = 320;
  const height = compact ? 56 : 64;
  const denom = Math.max(1, totalPlies);

  const { areaPath, linePath } = useMemo(() => {
    if (evals.length === 0) return { areaPath: "", linePath: "" };
    const pts = evals.map((ev, idx) => {
      const x = (idx / denom) * width;
      const y = height - (Math.max(2, Math.min(98, ev.whiteWinPct)) / 100) * height;
      return { x, y };
    });
    const line = pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
    const lastX = pts[pts.length - 1].x.toFixed(1);
    const area = `${line} L${lastX},${height} L0,${height} Z`;
    return { areaPath: area, linePath: line };
  }, [evals, denom, height]);

  const cursorX = Math.max(0, Math.min(width, (viewPly / denom) * width));

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetPly = Math.min(evals.length - 1, Math.max(0, Math.round(ratio * denom)));
    onSelectPly(targetPly);
  };

  return (
    <div className="rounded-xl bg-[#131518] border border-white/[0.08] p-2 overflow-hidden">
      <div className="flex items-center justify-between text-[10px] font-semibold text-[#6B7280] mb-1 px-0.5">
        <span>Advantage Graph</span>
        <span className="font-mono">Tap to jump</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onClick={handleClick}
        className={`w-full ${compact ? "h-12" : "h-14"} rounded-md bg-[#1D2026] cursor-pointer block`}
        role="img"
        aria-label="Game advantage graph"
        preserveAspectRatio="none"
      >
        {/* 50% equilibrium line */}
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="rgba(255,255,255,0.16)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        {/* White advantage fill */}
        {areaPath && <path d={areaPath} fill="rgba(245, 246, 248, 0.88)" />}
        {/* Crisp emerald edge */}
        {linePath && (
          <path d={linePath} fill="none" stroke="#22C55E" strokeWidth="1.8" />
        )}
        {/* Current move cursor */}
        <line
          x1={cursorX}
          y1="0"
          x2={cursorX}
          y2={height}
          stroke="#F5B731"
          strokeWidth="2.5"
        />
      </svg>
    </div>
  );
}

export function GameReviewPanel({
  loading,
  progress,
  report,
  viewPly,
  playerColor,
  playerName,
  opponentName,
  onSelectPly,
  onCloseReview,
  onPlayNext,
  onOpenShareCard,
  compact = false,
}: GameReviewPanelProps) {
  const totalPlies = report?.moves.length ?? progress.total;
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 0;

  // Loading state
  if (loading) {
    return (
      <div className={`rounded-2xl bg-[#191B1F] border border-white/[0.08] ${compact ? "p-3.5" : "p-4"} flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#22C55E]/15 border border-[#22C55E]/35 flex items-center justify-center">
              <Microscope className="w-4 h-4 text-[#4ADE80] animate-pulse" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white leading-tight">Game Review</h3>
              <div className="text-[10px] font-mono text-[#4ADE80]">Stockfish 19 · Local</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseReview}
            aria-label="Cancel game review"
            className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#D1D5DB] font-medium">
              Analyzing move {progress.completed} of {progress.total}...
            </span>
            <span className="font-mono font-bold text-[#4ADE80]">{pct}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#131518] overflow-hidden border border-white/[0.06]">
            <div
              className="h-full bg-[#22C55E] transition-[width] duration-150 ease-out rounded-full"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
        </div>

        {progress.partialEvals && progress.partialEvals.length > 1 && (
          <AdvantageGraph
            evals={progress.partialEvals}
            totalPlies={Math.max(1, progress.total)}
            viewPly={progress.partialEvals.length - 1}
            onSelectPly={() => {}}
            compact={compact}
          />
        )}

        <button
          type="button"
          onClick={onCloseReview}
          className="btn-chess-secondary w-full py-2 rounded-xl text-xs font-semibold text-[#9096A2] cursor-pointer"
        >
          Cancel Review
        </button>
      </div>
    );
  }

  if (!report) return null;

  const yourSummary = playerColor === "w" ? report.white : report.black;
  const oppSummary = playerColor === "w" ? report.black : report.white;
  const youLead = yourSummary.accuracy >= oppSummary.accuracy;
  const youLeadRating = yourSummary.performanceRating >= oppSummary.performanceRating;

  const currentMove = viewPly > 0 ? report.moves[viewPly - 1] ?? null : null;
  const currentMeta = currentMove ? CLASSIFICATION_META[currentMove.classification] : null;
  const currentEval = report.evalsByPly[viewPly] ?? { whiteCp: 20, whiteMate: null, whiteWinPct: 51.8 };

  const visibleRows = CLASSIFICATION_ORDER.filter(
    (type) => ALWAYS_SHOWN_TYPES.has(type) || yourSummary.counts[type] > 0 || oppSummary.counts[type] > 0
  );

  const jumpToNextKey = () => {
    const next = report.moves.find((m) => m.ply > viewPly && KEY_TYPES.has(m.classification));
    if (next) {
      onSelectPly(next.ply);
      return;
    }
    const first = report.moves.find((m) => KEY_TYPES.has(m.classification));
    if (first) onSelectPly(first.ply);
  };

  const hasKeyMoves = report.moves.some((m) => KEY_TYPES.has(m.classification));

  const jumpToType = (color: Color, type: MoveClassification) => {
    const matches = report.moves.filter((m) => m.color === color && m.classification === type);
    if (matches.length === 0) return;
    const next = matches.find((m) => m.ply > viewPly) ?? matches[0];
    onSelectPly(next.ply);
  };

  const moveNumberLabel = currentMove
    ? `${Math.ceil(currentMove.ply / 2)}.${currentMove.color === "b" ? ".." : ""} ${currentMove.san}`
    : "Start";

  return (
    <div className={`flex flex-col ${compact ? "gap-2.5 rounded-2xl bg-[#191B1F] border border-white/[0.08] p-3.5" : "gap-3"}`}>
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 min-w-0">
          <Microscope className="w-4 h-4 text-[#4ADE80] shrink-0" />
          <h3 className="text-sm font-bold text-white truncate">Game Review</h3>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/30 shrink-0">
            {report.engineUsed === "stockfish" ? "SF19" : "Lite"}
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseReview}
          aria-label="Close game review"
          className="p-1 rounded-lg text-[#9096A2] hover:text-white hover:bg-white/[0.06] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Head-to-Head Accuracy & Game Rating Cards */}
      <div className="grid grid-cols-2 gap-2">
        <div
          className={`rounded-xl bg-[#131518] border p-2.5 text-center ${
            youLead ? "border-[#22C55E]/45 ring-1 ring-[#22C55E]/20" : "border-white/[0.08]"
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2] truncate">
            {playerName}
          </div>
          <div className="font-mono text-xl sm:text-2xl font-black text-white tabular-nums mt-0.5">
            {yourSummary.accuracy.toFixed(1)}%
          </div>
          <div className="text-[10px] text-[#4ADE80] font-semibold">Accuracy</div>
          <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-1.5 px-1">
            <span className="text-[10px] font-semibold text-[#9096A2]">Game Rating</span>
            <span
              className={`font-mono text-xs font-extrabold tabular-nums px-1.5 py-0.5 rounded-md border ${
                youLeadRating
                  ? "bg-[#F5B731]/14 text-[#FCD34D] border-[#F5B731]/30"
                  : "bg-[#22252B] text-[#E5E7EB] border-white/[0.08]"
              }`}
            >
              {yourSummary.performanceRating}
            </span>
          </div>
        </div>

        <div
          className={`rounded-xl bg-[#131518] border p-2.5 text-center ${
            !youLead ? "border-[#22C55E]/45 ring-1 ring-[#22C55E]/20" : "border-white/[0.08]"
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2] truncate">
            {opponentName}
          </div>
          <div className="font-mono text-xl sm:text-2xl font-black text-[#D1D5DB] tabular-nums mt-0.5">
            {oppSummary.accuracy.toFixed(1)}%
          </div>
          <div className="text-[10px] text-[#9096A2] font-semibold">Accuracy</div>
          <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-1.5 px-1">
            <span className="text-[10px] font-semibold text-[#9096A2]">Game Rating</span>
            <span
              className={`font-mono text-xs font-extrabold tabular-nums px-1.5 py-0.5 rounded-md border ${
                !youLeadRating
                  ? "bg-[#F5B731]/14 text-[#FCD34D] border-[#F5B731]/30"
                  : "bg-[#22252B] text-[#E5E7EB] border-white/[0.08]"
              }`}
            >
              {oppSummary.performanceRating}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Advantage Graph */}
      <AdvantageGraph
        evals={report.evalsByPly}
        totalPlies={totalPlies}
        viewPly={viewPly}
        onSelectPly={onSelectPly}
        compact={compact}
      />

      {/* Live Coach Commentary Card */}
      <div
        className="rounded-xl bg-[#131518] border p-3 space-y-2"
        style={{ borderColor: currentMeta ? currentMeta.border : "rgba(255,255,255,0.08)" }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {currentMeta ? (
              <span
                className="inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black shrink-0"
                style={{
                  backgroundColor: currentMeta.color,
                  color: currentMeta.badgeTextColor,
                }}
              >
                {currentMove?.classification === "book" ? (
                  <BookOpen className="w-3 h-3" />
                ) : (
                  <span>{currentMeta.shortSymbol}</span>
                )}
                <span>{currentMeta.label}</span>
              </span>
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#9096A2]">
                Start Position
              </span>
            )}
            <span className="font-mono text-xs font-bold text-white truncate">
              {moveNumberLabel}
            </span>
          </div>
          <span className="font-mono text-xs font-bold text-[#F5F6F8] bg-[#22252B] px-1.5 py-0.5 rounded shrink-0">
            {formatEvalLabel(currentEval.whiteCp, currentEval.whiteMate)}
          </span>
        </div>

        <p className="text-xs text-[#D1D5DB] leading-snug min-h-[40px]">
          {currentMove
            ? currentMove.comment
            : "Step through the game or tap any point on the graph to review every move."}
        </p>

        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          <button
            type="button"
            disabled={viewPly <= 0}
            onClick={() => onSelectPly(Math.max(0, viewPly - 1))}
            className="btn-chess-secondary py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-35 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
          <button
            type="button"
            disabled={viewPly >= totalPlies}
            onClick={() => onSelectPly(Math.min(totalPlies, viewPly + 1))}
            className="btn-chess-secondary py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 disabled:opacity-35 cursor-pointer"
          >
            Next <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!hasKeyMoves}
            onClick={jumpToNextKey}
            className="py-1.5 rounded-lg bg-[#22C55E]/15 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[#4ADE80] text-[11px] font-bold flex items-center justify-center gap-1 disabled:opacity-35 cursor-pointer transition-colors"
            title="Jump to next Brilliant, Great, Mistake, or Blunder"
          >
            <SkipForward className="w-3 h-3" /> Key
          </button>
        </div>
      </div>

      {/* Classification Breakdown Table (Interactive) */}
      <div className="rounded-xl bg-[#131518] border border-white/[0.08] overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center px-3 py-1.5 bg-[#111215] border-b border-white/[0.06] text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
          <span className="text-left">You</span>
          <span className="text-center">Move Type</span>
          <span className="text-right">Opp</span>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {visibleRows.map((type) => {
            const meta = CLASSIFICATION_META[type];
            const youCount = yourSummary.counts[type];
            const oppCount = oppSummary.counts[type];
            const oppColor: Color = playerColor === "w" ? "b" : "w";

            return (
              <div
                key={type}
                className="grid grid-cols-[1fr_auto_1fr] items-center px-3 py-1.5 text-xs"
              >
                <div className="flex justify-start">
                  <button
                    type="button"
                    disabled={youCount === 0}
                    onClick={() => jumpToType(playerColor, type)}
                    className={`font-mono font-bold tabular-nums px-1.5 py-0.5 rounded transition-colors ${
                      youCount > 0
                        ? "hover:bg-white/[0.08] cursor-pointer"
                        : "opacity-30 cursor-default text-[#6B7280]"
                    }`}
                    style={youCount > 0 ? { color: meta.textColor } : undefined}
                  >
                    {youCount}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 px-2 min-w-[108px] justify-center">
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[9px] font-black leading-none shrink-0"
                    style={{
                      backgroundColor: meta.color,
                      color: meta.badgeTextColor,
                    }}
                  >
                    {type === "book" ? (
                      <BookOpen className="w-2.5 h-2.5" />
                    ) : (
                      meta.shortSymbol
                    )}
                  </span>
                  <span className="font-semibold text-[#D1D5DB] text-[11px]">{meta.label}</span>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={oppCount === 0}
                    onClick={() => jumpToType(oppColor, type)}
                    className={`font-mono font-bold tabular-nums px-1.5 py-0.5 rounded transition-colors ${
                      oppCount > 0
                        ? "hover:bg-white/[0.08] cursor-pointer"
                        : "opacity-30 cursor-default text-[#6B7280]"
                    }`}
                    style={oppCount > 0 ? { color: meta.textColor } : undefined}
                  >
                    {oppCount}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onPlayNext}
          className="btn-chess-primary flex-1 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Swords className="w-4 h-4" /> Play Next Rival
        </button>
        {onOpenShareCard && (
          <button
            type="button"
            onClick={onOpenShareCard}
            className="btn-chess-secondary px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Share
          </button>
        )}
      </div>
    </div>
  );
}
