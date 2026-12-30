"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import {
  ArrowLeft,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Loader2,
  Microscope,
  Pause,
  Play,
  RotateCw,
  Search,
  Swords,
  ClipboardPaste,
} from "lucide-react";
import { ChessBoard, type KingOutcomeBadges, type MoveMeta } from "@/components/board/ChessBoard";
import { EvalBar } from "@/components/board/EvalBar";
import { StauntonPiece } from "@/components/board/StauntonPieces";
import { GameReviewPanel } from "@/components/game/GameReviewPanel";
import { MoveHistory } from "@/components/game/MoveHistory";
import {
  analyzeGame,
  type GameReviewReport,
  type ReviewProgress,
} from "@/engine/gameReviewer";
import { stockfishBridge } from "@/engine/stockfishBridge";
import {
  detectPgnPlatform,
  trackAnalysisEvent,
  type ExternalPlatform,
} from "@/lib/analysisTelemetry";
import { BOARD_THEMES, BOARD_THEME_IDS, useBoardTheme } from "@/lib/boardThemes";
import {
  FacebookFollowModal,
  markFacebookFollowPrompt,
  shouldShowFacebookFollowPrompt,
} from "@/components/analyze/FacebookFollowModal";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const SAMPLE_PGN = `[Event "Dabaru Featured Classic"]
[Site "dabaru.xyz"]
[Date "2026.12.29"]
[White "NayemBD"]
[Black "DhakaChallenger"]
[Result "1-0"]
[WhiteElo "1850"]
[BlackElo "1620"]
[TimeControl "3+2"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 Nxe4 8. O-O Nxc3 9. bxc3 Bxc3 10. Qb3 Bxa1 11. Bxf7+ Kf8 12. Bg5 Ne7 13. Re1 d5 14. Bxe7+ Qxe7 15. Rxe7 Kxe7 16. Qxd5 Rd8 17. Qg5+ Kxf7 18. Qxd8 1-0`;

interface ParsedGame {
  pgn: string;
  whiteName: string;
  blackName: string;
  whiteElo: number;
  blackElo: number;
  timeControl: string;
  winnerColor: "w" | "b" | "d" | null;
  reason: string;
  fenHistory: string[];
  movesSan: string[];
  lastMovesHistory: Array<MoveMeta | null>;
  detectedPlatform: ExternalPlatform;
}

interface ChessComGameItem {
  url: string;
  pgn: string;
  endTime: number;
  timeControl: string;
  timeClass: string;
  whiteName: string;
  whiteElo: number;
  blackName: string;
  blackElo: number;
  outcome: "win" | "loss" | "draw";
  opponentName: string;
  opponentElo: number;
}

const PIECE_VALUES: Record<Exclude<PieceSymbol, "k">, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
};

const START_COUNTS: Record<Exclude<PieceSymbol, "k">, number> = {
  p: 8,
  n: 2,
  b: 2,
  r: 2,
  q: 1,
};

function computeCaptured(fen: string) {
  const counts = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 },
  };
  try {
    const chess = new Chess(fen);
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type !== "k") {
          counts[cell.color][cell.type] += 1;
        }
      }
    }
  } catch {
    // ignore
  }
  const byWhite: Array<Exclude<PieceSymbol, "k">> = [];
  const byBlack: Array<Exclude<PieceSymbol, "k">> = [];
  let whiteMat = 0;
  let blackMat = 0;
  const order: Array<Exclude<PieceSymbol, "k">> = ["q", "r", "b", "n", "p"];
  for (const pt of order) {
    whiteMat += counts.w[pt] * PIECE_VALUES[pt];
    blackMat += counts.b[pt] * PIECE_VALUES[pt];
    const lostBlack = Math.max(0, START_COUNTS[pt] - counts.b[pt]);
    const lostWhite = Math.max(0, START_COUNTS[pt] - counts.w[pt]);
    for (let i = 0; i < lostBlack; i++) byWhite.push(pt);
    for (let i = 0; i < lostWhite; i++) byBlack.push(pt);
  }
  return { byWhite, byBlack, whiteAdvantage: whiteMat - blackMat };
}

function parsePgnGame(rawPgn: string): { game?: ParsedGame; error?: string } {
  const cleaned = rawPgn.trim();
  if (!cleaned) return { error: "Please paste a valid PGN first." };

  const parser = new Chess();
  try {
    parser.loadPgn(cleaned);
  } catch {
    return { error: "Could not parse this PGN. Make sure you copied the complete move list." };
  }

  const verboseMoves = parser.history({ verbose: true });
  if (verboseMoves.length < 2) {
    return { error: "This PGN needs at least 2 half-moves to analyze." };
  }
  if (verboseMoves.length > 260) {
    return { error: "This game is too long (max 130 moves)." };
  }

  const headers = parser.getHeaders();
  const startHeaderFen =
    headers.SetUp === "1" && headers.FEN && headers.FEN.trim().length > 0
      ? headers.FEN.trim()
      : START_FEN;

  const replay = new Chess();
  try {
    if (startHeaderFen !== START_FEN) replay.load(startHeaderFen);
  } catch {
    // fall back to standard start
  }

  const fenHistory: string[] = [replay.fen()];
  const movesSan: string[] = [];
  const lastMovesHistory: Array<MoveMeta | null> = [null];

  for (const mv of verboseMoves) {
    try {
      const applied = replay.move({
        from: mv.from,
        to: mv.to,
        promotion: mv.promotion,
      });
      if (!applied) break;
      fenHistory.push(replay.fen());
      movesSan.push(applied.san);
      lastMovesHistory.push({
        from: applied.from,
        to: applied.to,
        san: applied.san,
        captured: Boolean(applied.captured),
      });
    } catch {
      break;
    }
  }

  if (movesSan.length < 2) {
    return { error: "Could not replay moves from this PGN." };
  }

  const rawResult = (headers.Result || "").trim();
  let winnerColor: "w" | "b" | "d" | null = null;
  let reason = "Game Finished";
  if (replay.isCheckmate()) {
    winnerColor = replay.turn() === "w" ? "b" : "w";
    reason = "Checkmate";
  } else if (replay.isStalemate()) {
    winnerColor = "d";
    reason = "Stalemate";
  } else if (rawResult === "1-0") {
    winnerColor = "w";
    reason = headers.Termination || "White Won";
  } else if (rawResult === "0-1") {
    winnerColor = "b";
    reason = headers.Termination || "Black Won";
  } else if (rawResult === "1/2-1/2") {
    winnerColor = "d";
    reason = headers.Termination || "Draw";
  }

  const parseElo = (v?: string) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 200 && n <= 3500 ? Math.round(n) : 1200;
  };

  return {
    game: {
      pgn: cleaned,
      whiteName: (headers.White || "White").trim().slice(0, 28),
      blackName: (headers.Black || "Black").trim().slice(0, 28),
      whiteElo: parseElo(headers.WhiteElo),
      blackElo: parseElo(headers.BlackElo),
      timeControl: (headers.TimeControl || "Standard").trim().slice(0, 18),
      winnerColor,
      reason,
      fenHistory,
      movesSan,
      lastMovesHistory,
      detectedPlatform: detectPgnPlatform(`${headers.Site || ""} ${headers.Link || ""}`),
    },
  };
}

function formatChessComTc(raw: string): string {
  if (!raw) return "Chess";
  const parts = raw.split("+");
  const base = Number(parts[0]);
  if (!Number.isFinite(base)) return raw;
  const mins = base >= 60 ? Math.round((base / 60) * 10) / 10 : `${base}s`;
  return parts[1] && Number(parts[1]) > 0 ? `${mins}+${parts[1]}` : `${mins}+0`;
}

function AnalyzerPlayerBar({
  name,
  elo,
  color,
  capturedPieces,
  materialAdvantage,
}: {
  name: string;
  elo: number;
  color: Color;
  capturedPieces: Array<Exclude<PieceSymbol, "k">>;
  materialAdvantage: number;
}) {
  const capturedColor: Color = color === "w" ? "b" : "w";
  return (
    <div className="flex items-center justify-between gap-2.5 py-2 px-1">
      <div className="flex items-center gap-2 min-w-0">
        <div
          className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center font-extrabold text-[10px] border ${
            color === "w"
              ? "bg-[#EEEED2]/15 border-[#EEEED2]/35 text-[#EEEED2]"
              : "bg-[#22252B] border-white/[0.14] text-[#D1D5DB]"
          }`}
        >
          {color === "w" ? "W" : "B"}
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-sm text-white truncate">{name}</span>
            <span className="font-mono text-xs text-[#9096A2] shrink-0">({elo})</span>
          </div>
          <div className="flex items-center gap-1.5 h-[18px] overflow-hidden mt-0.5">
            <span className="text-[10.5px] font-medium text-[#9096A2]">
              {color === "w" ? "White" : "Black"}
            </span>
            {capturedPieces.length > 0 && (
              <div className="flex items-center -space-x-1.5 ml-1 overflow-hidden">
                {capturedPieces.slice(0, 10).map((pt, idx) => (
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
    </div>
  );
}

export function PgnAnalyzerClient() {
  const router = useRouter();
  const [boardTheme, setBoardTheme] = useBoardTheme();
  const [importTab, setImportTab] = useState<"pgn" | "chesscom">("pgn");
  const [pgnInput, setPgnInput] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);

  const [chessComUser, setChessComUser] = useState("");
  const [fetchingGames, setFetchingGames] = useState(false);
  const [chessComError, setChessComError] = useState<string | null>(null);
  const [chessComGames, setChessComGames] = useState<ChessComGameItem[]>([]);

  const [game, setGame] = useState<ParsedGame | null>(null);
  const [viewPly, setViewPly] = useState(0);
  const [orientation, setOrientation] = useState<Color>("w");
  const [autoPlaying, setAutoPlaying] = useState(false);
  const [copiedPgn, setCopiedPgn] = useState(false);

  const [reviewLoading, setReviewLoading] = useState(false);
  const [analysisDepth, setAnalysisDepth] = useState<"standard" | "deep">("standard");
  const [reviewProgress, setReviewProgress] = useState<ReviewProgress>({
    completed: 0,
    total: 0,
    partialEvals: [],
  });
  const [reviewReport, setReviewReport] = useState<GameReviewReport | null>(null);
  const reviewAbortRef = useRef<AbortController | null>(null);
  const [showFbFollowModal, setShowFbFollowModal] = useState(false);

  useEffect(() => {
    if (!shouldShowFacebookFollowPrompt()) return;
    const timer = window.setTimeout(() => {
      setShowFbFollowModal(true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, []);

  const handleFbFollow = useCallback(() => {
    markFacebookFollowPrompt("followed");
    setShowFbFollowModal(false);
  }, []);

  const handleFbDismiss = useCallback(() => {
    markFacebookFollowPrompt("dismissed");
    setShowFbFollowModal(false);
  }, []);

  const stopReview = useCallback(() => {
    if (reviewAbortRef.current) {
      reviewAbortRef.current.abort();
      reviewAbortRef.current = null;
    }
    stockfishBridge.stopAnalysis();
    setReviewLoading(false);
  }, []);

  useEffect(() => {
    return () => {
      stopReview();
    };
  }, [stopReview]);

  const startReviewForGame = useCallback(
    async (
      parsed: ParsedGame,
      playerPerspective: Color = "w",
      meta: { source: "chesscom" | "pgn_paste" | "sample"; externalPlatform: ExternalPlatform } = {
        source: "pgn_paste",
        externalPlatform: parsed.detectedPlatform,
      }
    ) => {
      stopReview();
      setGame(parsed);
      setOrientation(playerPerspective);
      setViewPly(parsed.movesSan.length);
      setAutoPlaying(false);
      setReviewReport(null);
      setReviewProgress({ completed: 0, total: parsed.movesSan.length, partialEvals: [] });
      setReviewLoading(true);

      const ctrl = new AbortController();
      reviewAbortRef.current = ctrl;

      try {
        const report = await analyzeGame({
          fenHistory: parsed.fenHistory,
          movesSan: parsed.movesSan,
          lastMovesHistory: parsed.lastMovesHistory,
          whiteElo: parsed.whiteElo,
          blackElo: parsed.blackElo,
          winnerColor: parsed.winnerColor,
          mode: analysisDepth,
          onProgress: (prog) => {
            if (!ctrl.signal.aborted) setReviewProgress(prog);
          },
          signal: ctrl.signal,
        });
        if (!ctrl.signal.aborted && report) {
          setReviewReport(report);
          trackAnalysisEvent({
            origin: "imported",
            source: meta.source,
            externalPlatform: meta.externalPlatform,
            timeControl: parsed.timeControl || null,
            movesCount: parsed.movesSan.length,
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
    },
    [stopReview, analysisDepth]
  );

  const handleAnalyzePgn = useCallback(() => {
    setParseError(null);
    const result = parsePgnGame(pgnInput);
    if (result.error || !result.game) {
      setParseError(result.error || "Invalid PGN.");
      return;
    }
    const isSample = pgnInput.trim() === SAMPLE_PGN.trim();
    void startReviewForGame(
      result.game,
      "w",
      isSample
        ? { source: "sample", externalPlatform: "other" }
        : { source: "pgn_paste", externalPlatform: result.game.detectedPlatform }
    );
  }, [pgnInput, startReviewForGame]);

  const handleLoadSample = useCallback(() => {
    setPgnInput(SAMPLE_PGN);
    setParseError(null);
  }, []);

  const handleResetToImport = useCallback(() => {
    stopReview();
    setAutoPlaying(false);
    setGame(null);
    setReviewReport(null);
    setViewPly(0);
  }, [stopReview]);

  const handleFetchChessCom = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = chessComUser.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!cleanUser) {
      setChessComError("Enter a Chess.com username.");
      return;
    }

    setFetchingGames(true);
    setChessComError(null);
    setChessComGames([]);

    try {
      const archRes = await fetch(
        `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`
      );
      if (archRes.status === 404) {
        setChessComError(`Player "${cleanUser}" not found on Chess.com.`);
        return;
      }
      if (!archRes.ok) {
        setChessComError("Could not reach Chess.com right now. Please try pasting PGN instead.");
        return;
      }
      const archData = (await archRes.json()) as { archives?: string[] };
      const archives = archData.archives ?? [];
      if (archives.length === 0) {
        setChessComError("No public games found for this player.");
        return;
      }

      const collected: ChessComGameItem[] = [];
      for (let i = archives.length - 1; i >= Math.max(0, archives.length - 2) && collected.length < 12; i--) {
        const gRes = await fetch(archives[i]);
        if (!gRes.ok) continue;
        const gData = (await gRes.json()) as {
          games?: Array<{
            url?: string;
            pgn?: string;
            end_time?: number;
            time_control?: string;
            time_class?: string;
            white?: { username?: string; rating?: number; result?: string };
            black?: { username?: string; rating?: number; result?: string };
          }>;
        };
        const list = (gData.games ?? []).filter((g) => typeof g.pgn === "string" && g.pgn.trim().length > 0);
        for (let j = list.length - 1; j >= 0 && collected.length < 12; j--) {
          const item = list[j];
          const wName = item.white?.username || "White";
          const bName = item.black?.username || "Black";
          const isWhite = wName.toLowerCase() === cleanUser;
          const myResult = (isWhite ? item.white?.result : item.black?.result) || "";
          const outcome: "win" | "loss" | "draw" =
            myResult === "win"
              ? "win"
              : myResult === "draw" ||
                  myResult === "stalemate" ||
                  myResult === "agreed" ||
                  myResult === "repetition" ||
                  myResult === "insufficient" ||
                  myResult === "timevsinsufficient" ||
                  myResult === "50move"
                ? "draw"
                : "loss";
          collected.push({
            url: item.url || String(j),
            pgn: item.pgn!,
            endTime: (item.end_time || 0) * 1000,
            timeControl: formatChessComTc(item.time_control || ""),
            timeClass: item.time_class || "chess",
            whiteName: wName,
            whiteElo: item.white?.rating || 1200,
            blackName: bName,
            blackElo: item.black?.rating || 1200,
            outcome,
            opponentName: isWhite ? bName : wName,
            opponentElo: isWhite ? item.black?.rating || 1200 : item.white?.rating || 1200,
          });
        }
      }

      if (collected.length === 0) {
        setChessComError("No recent PGN games found for this account.");
        return;
      }
      setChessComGames(collected);
    } catch {
      setChessComError("Network error contacting Chess.com. You can paste PGN directly.");
    } finally {
      setFetchingGames(false);
    }
  }, [chessComUser]);

  const handleSelectChessComGame = useCallback(
    (item: ChessComGameItem) => {
      const result = parsePgnGame(item.pgn);
      if (result.error || !result.game) {
        setChessComError(result.error || "Could not parse selected game.");
        return;
      }
      const cleanUser = chessComUser.trim().toLowerCase();
      const persp: Color = item.blackName.toLowerCase() === cleanUser ? "b" : "w";
      void startReviewForGame(result.game, persp, {
        source: "chesscom",
        externalPlatform: "chess.com",
      });
    },
    [chessComUser, startReviewForGame]
  );

  // Playback interval & keyboard shortcuts
  useEffect(() => {
    if (!autoPlaying || !game) return;
    if (viewPly >= game.movesSan.length) {
      setAutoPlaying(false);
      return;
    }
    const id = window.setTimeout(() => {
      setViewPly((p) => Math.min(game.movesSan.length, p + 1));
    }, 650);
    return () => window.clearTimeout(id);
  }, [autoPlaying, viewPly, game]);

  useEffect(() => {
    if (!game) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setAutoPlaying(false);
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setAutoPlaying(false);
        setViewPly((p) => Math.min(game.movesSan.length, p + 1));
      } else if (e.key === " ") {
        e.preventDefault();
        setAutoPlaying((prev) => {
          if (!prev && viewPly >= game.movesSan.length) {
            setViewPly(0);
          }
          return !prev;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, viewPly]);

  const displayFen = game ? (game.fenHistory[viewPly] ?? START_FEN) : START_FEN;
  const displayLastMove = game ? (game.lastMovesHistory[viewPly] ?? null) : null;
  const isFinalPly = Boolean(game && viewPly === game.movesSan.length);
  const captured = useMemo(() => computeCaptured(displayFen), [displayFen]);

  const currentEval = game
    ? (reviewReport?.evalsByPly[viewPly] ??
        reviewProgress.partialEvals[viewPly] ??
        reviewProgress.partialEvals[reviewProgress.partialEvals.length - 1] ?? {
          whiteCp: 20,
          whiteMate: null,
          whiteWinPct: 51.8,
        })
    : null;

  const currentAnalyzedMove =
    reviewReport && viewPly > 0 ? reviewReport.moves[viewPly - 1] ?? null : null;

  const activeReviewBadge = useMemo(
    () =>
      currentAnalyzedMove
        ? { square: currentAnalyzedMove.to, classification: currentAnalyzedMove.classification }
        : null,
    [currentAnalyzedMove]
  );

  const activeBestMoveArrow = useMemo(
    () =>
      currentAnalyzedMove &&
      (currentAnalyzedMove.classification === "inaccuracy" ||
        currentAnalyzedMove.classification === "mistake" ||
        currentAnalyzedMove.classification === "miss" ||
        currentAnalyzedMove.classification === "blunder") &&
      currentAnalyzedMove.bestMoveFrom &&
      currentAnalyzedMove.bestMoveTo
        ? { from: currentAnalyzedMove.bestMoveFrom, to: currentAnalyzedMove.bestMoveTo }
        : null,
    [currentAnalyzedMove]
  );

  const kingBadges: KingOutcomeBadges | null = useMemo(() => {
    if (!game || !isFinalPly || !game.winnerColor) return null;
    const reason: KingOutcomeBadges["reason"] = game.reason.toLowerCase().includes("checkmate")
      ? "checkmate"
      : game.reason.toLowerCase().includes("time") || game.reason.toLowerCase().includes("flag")
        ? "timeout"
        : game.winnerColor === "d"
          ? "draw"
          : "resign";
    return {
      white: game.winnerColor === "d" ? "draw" : game.winnerColor === "w" ? "win" : "loss",
      black: game.winnerColor === "d" ? "draw" : game.winnerColor === "b" ? "win" : "loss",
      reason,
    };
  }, [game, isFinalPly]);

  const topColor: Color = orientation === "w" ? "b" : "w";
  const bottomColor: Color = orientation === "w" ? "w" : "b";

  const getPlayerBarProps = (color: Color) => ({
    name: game ? (color === "w" ? game.whiteName : game.blackName) : color === "w" ? "White" : "Black",
    elo: game ? (color === "w" ? game.whiteElo : game.blackElo) : 1200,
    color,
    capturedPieces: color === "w" ? captured.byWhite : captured.byBlack,
    materialAdvantage: color === "w" ? captured.whiteAdvantage : -captured.whiteAdvantage,
  });

  const handleCopyPgn = () => {
    if (!game) return;
    navigator.clipboard?.writeText(game.pgn).catch(() => {});
    setCopiedPgn(true);
    window.setTimeout(() => setCopiedPgn(false), 1800);
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#111215] text-[#F5F6F8]">
      {/* Top Header */}
      <header className="sticky top-0 z-40 h-14 px-3 sm:px-6 flex items-center justify-between gap-2 bg-[#111215]/92 backdrop-blur-md border-b border-white/[0.08]">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/" className="flex items-center gap-2 min-w-0 shrink-0">
            <div className="w-7 h-7 rounded-lg bg-[#22C55E] text-[#062010] flex items-center justify-center shrink-0">
              <Swords className="w-4 h-4" />
            </div>
            <span className="font-display font-bold text-base sm:text-lg tracking-wide text-white">
              Dabaru
            </span>
            <span className="hidden sm:inline font-bangla text-xs font-medium text-[#9096A2]">
              দাবারু
            </span>
          </Link>
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80] text-[11px] font-bold">
            <Microscope className="w-3 h-3" />
            Free SF19 Analyzer
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Quick Board Theme Swatches */}
          <div
            className="hidden sm:flex items-center gap-1 px-1.5 py-1 rounded-full bg-[#191B1F] border border-white/[0.08]"
            aria-label="Board theme"
          >
            {BOARD_THEME_IDS.map((id) => {
              const t = BOARD_THEMES[id];
              const active = boardTheme === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={t.name}
                  aria-label={`Switch board theme to ${t.name}`}
                  aria-pressed={active}
                  onClick={() => setBoardTheme(id)}
                  className={`w-5 h-5 rounded-full overflow-hidden grid grid-cols-2 grid-rows-2 border transition-transform cursor-pointer ${
                    active
                      ? "border-[#22C55E] scale-110 ring-1 ring-[#22C55E]/50"
                      : "border-white/15 opacity-75 hover:opacity-100"
                  }`}
                >
                  <span style={{ backgroundColor: t.light }} />
                  <span style={{ backgroundColor: t.dark }} />
                  <span style={{ backgroundColor: t.dark }} />
                  <span style={{ backgroundColor: t.light }} />
                </button>
              );
            })}
          </div>

          <Link
            href="/"
            className="btn-chess-primary px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Swords className="w-3.5 h-3.5" />
            <span>Play 64-Zilla</span>
          </Link>
        </div>
      </header>

      {/* Main 2-Column Stage */}
      <main className="flex-1 w-full max-w-[1140px] mx-auto px-3 sm:px-6 py-4 sm:py-6">
        <div className="mb-4 flex items-center justify-between gap-2 flex-wrap">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-2xl font-bold text-white leading-tight">
              Free Chess Game Analyzer
            </h1>
            <p className="text-xs sm:text-sm text-[#9096A2] mt-0.5">
              Unlimited local Stockfish 19 review — Accuracy, Game Rating &amp; Best Moves.
            </p>
          </div>
          {game && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetToImport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#191B1F] hover:bg-[#22252B] border border-white/[0.08] text-xs font-semibold text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Import Another Game
              </button>
              <button
                type="button"
                onClick={handleCopyPgn}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#191B1F] hover:bg-[#22252B] border border-white/[0.08] text-xs font-semibold text-[#D1D5DB] hover:text-white cursor-pointer transition-colors"
                title="Copy PGN"
              >
                {copiedPgn ? (
                  <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{copiedPgn ? "Copied" : "PGN"}</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] gap-4 lg:gap-6 items-start">
          {/* LEFT: Board Stage */}
          <div className="w-full max-w-[min(100%,580px)] mx-auto flex flex-col lg:sticky lg:top-20">
            <AnalyzerPlayerBar {...getPlayerBarProps(topColor)} />

            <div className={game && currentEval ? "flex items-stretch gap-1.5 sm:gap-2 w-full" : "relative w-full"}>
              {game && currentEval && (
                <EvalBar
                  whiteCp={currentEval.whiteCp}
                  whiteMate={currentEval.whiteMate}
                  whiteWinPct={currentEval.whiteWinPct}
                  orientation={orientation}
                />
              )}
              <div className={game && currentEval ? "relative flex-1 min-w-0" : "relative w-full"}>
                <ChessBoard
                  fen={displayFen}
                  orientation={orientation}
                  playerColor={orientation}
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

            <AnalyzerPlayerBar {...getPlayerBarProps(bottomColor)} />

            {/* Playback Bar */}
            {game && (
              <div className="mt-1 rounded-xl bg-[#191B1F] border border-white/[0.08] px-2 py-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Start position"
                    disabled={viewPly === 0}
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly(0);
                    }}
                    className="p-2 rounded-lg text-[#D1D5DB] hover:bg-[#22252B] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronFirst className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Previous move"
                    disabled={viewPly === 0}
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly((p) => Math.max(0, p - 1));
                    }}
                    className="p-2 rounded-lg text-[#D1D5DB] hover:bg-[#22252B] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={autoPlaying ? "Pause replay" : "Auto-play replay"}
                    onClick={() => {
                      if (!autoPlaying && viewPly >= game.movesSan.length) setViewPly(0);
                      setAutoPlaying((v) => !v);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#22C55E]/16 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[#4ADE80] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {autoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{autoPlaying ? "Pause" : "Play"}</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Next move"
                    disabled={viewPly >= game.movesSan.length}
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly((p) => Math.min(game.movesSan.length, p + 1));
                    }}
                    className="p-2 rounded-lg text-[#D1D5DB] hover:bg-[#22252B] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Last move"
                    disabled={viewPly >= game.movesSan.length}
                    onClick={() => {
                      setAutoPlaying(false);
                      setViewPly(game.movesSan.length);
                    }}
                    className="p-2 rounded-lg text-[#D1D5DB] hover:bg-[#22252B] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLast className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] font-semibold text-[#9096A2] tabular-nums">
                    {viewPly} / {game.movesSan.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Flip board"
                    onClick={() => setOrientation((prev) => (prev === "w" ? "b" : "w"))}
                    className="p-1.5 rounded-lg bg-[#22252B] hover:bg-[#2C3039] border border-white/[0.08] text-[#D1D5DB] hover:text-white cursor-pointer"
                    title="Flip board"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Import Card OR Game Review + Moves */}
          <div className="w-full flex flex-col gap-3">
            {!game ? (
              <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 sm:p-5 space-y-4">
                {/* 2-Tab Selector + Depth Mode */}
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#131518] border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => setImportTab("pgn")}
                      className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        importTab === "pgn"
                          ? "bg-[#22252B] text-white border border-white/[0.1]"
                          : "text-[#9096A2] hover:text-white"
                      }`}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      Paste PGN
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportTab("chesscom")}
                      className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        importTab === "chesscom"
                          ? "bg-[#22252B] text-white border border-white/[0.1]"
                          : "text-[#9096A2] hover:text-white"
                      }`}
                    >
                      <Search className="w-3.5 h-3.5" />
                      Chess.com Import
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold text-[#9096A2]">
                      Engine Depth
                    </span>
                    <div className="inline-flex rounded-lg bg-[#131518] border border-white/[0.08] p-0.5">
                      <button
                        type="button"
                        onClick={() => setAnalysisDepth("standard")}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                          analysisDepth === "standard"
                            ? "bg-[#22C55E]/18 text-[#4ADE80]"
                            : "text-[#9096A2] hover:text-white"
                        }`}
                      >
                        Standard
                      </button>
                      <button
                        type="button"
                        onClick={() => setAnalysisDepth("deep")}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                          analysisDepth === "deep"
                            ? "bg-[#F5B731]/18 text-[#FDE39C]"
                            : "text-[#9096A2] hover:text-white"
                        }`}
                      >
                        Deep D14
                      </button>
                    </div>
                  </div>
                </div>

                {importTab === "pgn" ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="pgn-input" className="text-xs font-semibold text-[#D1D5DB]">
                        Paste Chess.com / Lichess PGN
                      </label>
                      <button
                        type="button"
                        onClick={handleLoadSample}
                        className="text-[11px] font-semibold text-[#4ADE80] hover:underline cursor-pointer"
                      >
                        Load Sample Game
                      </button>
                    </div>
                    <textarea
                      id="pgn-input"
                      rows={9}
                      value={pgnInput}
                      onChange={(e) => {
                        setPgnInput(e.target.value);
                        if (parseError) setParseError(null);
                      }}
                      placeholder={`[White "You"]\n[Black "Opponent"]\n\n1. e4 e5 2. Nf3 Nc6 ...`}
                      className="w-full rounded-xl bg-[#111215] border border-white/[0.1] focus:border-[#22C55E] focus:outline-none p-3 font-mono text-[11.5px] leading-relaxed text-[#E5E7EB] placeholder:text-[#6B7280] resize-y dabaru-scroll"
                    />
                    {parseError && (
                      <p className="text-xs font-medium text-[#FCA5A5] bg-[#EF4444]/12 border border-[#EF4444]/30 rounded-lg px-3 py-2">
                        {parseError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleAnalyzePgn}
                      className="btn-chess-primary w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Microscope className="w-4 h-4" />
                      Analyze with Stockfish 19
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <form onSubmit={handleFetchChessCom} className="space-y-2.5">
                      <label htmlFor="chesscom-user" className="block text-xs font-semibold text-[#D1D5DB]">
                        Chess.com Username
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="chesscom-user"
                          type="text"
                          value={chessComUser}
                          onChange={(e) => setChessComUser(e.target.value)}
                          placeholder="e.g. Hikaru"
                          className="flex-1 min-w-0 rounded-xl bg-[#111215] border border-white/[0.1] focus:border-[#22C55E] focus:outline-none px-3 py-2.5 text-sm text-white placeholder:text-[#6B7280]"
                        />
                        <button
                          type="submit"
                          disabled={fetchingGames}
                          className="btn-chess-primary px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
                        >
                          {fetchingGames ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Search className="w-3.5 h-3.5" />
                          )}
                          Fetch
                        </button>
                      </div>
                    </form>

                    {chessComError && (
                      <p className="text-xs font-medium text-[#FCA5A5] bg-[#EF4444]/12 border border-[#EF4444]/30 rounded-lg px-3 py-2">
                        {chessComError}
                      </p>
                    )}

                    {chessComGames.length > 0 && (
                      <div className="max-h-[300px] overflow-y-auto dabaru-scroll space-y-2 pr-0.5">
                        {chessComGames.map((item) => {
                          const badgeCls =
                            item.outcome === "win"
                              ? "bg-[#22C55E]/15 text-[#4ADE80] border-[#22C55E]/35"
                              : item.outcome === "loss"
                                ? "bg-[#EF4444]/15 text-[#FCA5A5] border-[#EF4444]/35"
                                : "bg-[#F5B731]/15 text-[#FCD34D] border-[#F5B731]/35";
                          return (
                            <div
                              key={item.url}
                              className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#131518] border border-white/[0.08] hover:border-white/[0.16] transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[9px] font-black uppercase ${badgeCls}`}
                                  >
                                    {item.outcome}
                                  </span>
                                  <span className="text-xs font-bold text-white truncate">
                                    vs {item.opponentName}
                                  </span>
                                  <span className="font-mono text-[10.5px] text-[#9096A2] shrink-0">
                                    ({item.opponentElo})
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-[#9096A2] mt-0.5 capitalize font-mono">
                                  {item.timeClass} · {item.timeControl}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSelectChessComGame(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#22C55E]/14 hover:bg-[#22C55E]/25 border border-[#22C55E]/35 text-[#4ADE80] text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Analyze
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {chessComGames.length === 0 && !chessComError && !fetchingGames && (
                      <p className="text-[11px] text-[#9096A2] leading-relaxed">
                        Pulls your latest public games directly from Chess.com — no login or copy-paste required.
                      </p>
                    )}
                  </div>
                )}

                <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px] text-[#9096A2]">
                  <span>Runs 100% in your browser · Unlimited free reviews</span>
                </div>

                {/* Mobile Board Theme Picker */}
                <div className="sm:hidden pt-2 border-t border-white/[0.08] space-y-2">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9096A2]">
                    Board Theme
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {BOARD_THEME_IDS.map((id) => {
                      const t = BOARD_THEMES[id];
                      const active = boardTheme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setBoardTheme(id)}
                          aria-label={t.name}
                          className={`p-1.5 rounded-lg border flex flex-col items-center gap-1 cursor-pointer ${
                            active
                              ? "bg-[#22C55E]/12 border-[#22C55E]"
                              : "bg-[#131518] border-white/[0.08]"
                          }`}
                        >
                          <span className="w-6 h-6 rounded overflow-hidden grid grid-cols-2 grid-rows-2 border border-black/40">
                            <span style={{ backgroundColor: t.light }} />
                            <span style={{ backgroundColor: t.dark }} />
                            <span style={{ backgroundColor: t.dark }} />
                            <span style={{ backgroundColor: t.light }} />
                          </span>
                          <span className="text-[9.5px] font-semibold text-[#D1D5DB] truncate max-w-full">
                            {t.name.split(" ")[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4">
                  <GameReviewPanel
                    loading={reviewLoading}
                    progress={reviewProgress}
                    report={reviewReport}
                    viewPly={viewPly}
                    playerColor={orientation}
                    playerName={orientation === "w" ? game.whiteName : game.blackName}
                    opponentName={orientation === "w" ? game.blackName : game.whiteName}
                    onSelectPly={(ply) => {
                      setAutoPlaying(false);
                      setViewPly(ply);
                    }}
                    onCloseReview={handleResetToImport}
                    onPlayNext={() => router.push("/")}
                  />
                </div>

                <MoveHistory
                  movesSan={game.movesSan}
                  viewPly={viewPly}
                  onSelectPly={(ply) => {
                    setAutoPlaying(false);
                    setViewPly(ply);
                  }}
                  classifications={reviewReport?.classificationsByPly}
                />
              </>
            )}

            {/* Arena Promo Banner */}
            <Link
              href="/"
              className="rounded-xl bg-[#191B1F] hover:bg-[#1E2421] border border-white/[0.08] hover:border-[#22C55E]/40 px-4 py-3 flex items-center justify-between gap-2 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Ready to play live?</div>
                <div className="text-[11px] text-[#9096A2] truncate">
                  Represent your Bangladesh Zilla on the 64-district ladder
                </div>
              </div>
              <span className="text-xs font-bold text-[#4ADE80] shrink-0 whitespace-nowrap">
                Play →
              </span>
            </Link>
          </div>
        </div>
      </main>

      <FacebookFollowModal
        open={showFbFollowModal}
        onFollow={handleFbFollow}
        onDismiss={handleFbDismiss}
      />
    </div>
  );
}
