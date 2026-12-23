"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import {
  Clock,
  Flag,
  Flame,
  Link2,
  Map as MapIcon,
  RotateCw,
  Share2,
  Swords,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap,
  Check,
  MapPin,
} from "lucide-react";
import { ChessBoard } from "@/components/board/ChessBoard";
import { BangladeshMap } from "@/components/map/BangladeshMap";
import { LiveDramaTicker } from "@/components/map/LiveDramaTicker";
import { ZillaLeaderboard } from "@/components/map/ZillaLeaderboard";
import { ZillaSelectorModal } from "@/components/onboarding/ZillaSelectorModal";
import { MatchmakingOverlay } from "./MatchmakingOverlay";
import { MoveHistory } from "./MoveHistory";
import { PlayerClockBar } from "./PlayerClockBar";
import { PostGameModal } from "./PostGameModal";
import { ReactionBar } from "./ReactionBar";
import { ShareCardModal } from "./ShareCardModal";
import { getDistrictById } from "@/data/districts";
import { pickContextualAIReaction, type ReactionChip } from "@/data/rivals";
import { engineController } from "@/engine/engineController";
import { computeCapturedMaterial, type MatchOutcome } from "@/lib/elo";
import {
  TIME_CONTROLS,
  useDabaru,
  type MatchImpact,
  type TimeControlId,
} from "@/lib/leaderboardStore";
import {
  matchmakingProvider,
  type PlayerSummary,
} from "@/lib/matchmaking";
import { soundEngine } from "@/lib/soundEngine";

type GamePhase = "idle" | "searching" | "playing" | "ended";

const START_FEN = new Chess().fen();

interface LastMovePair {
  from: Square;
  to: Square;
}

export function GameArena() {
  const {
    hydrated,
    dbConnected,
    playerId,
    totalMatches,
    profile,
    onlineCount,
    updateProfile,
    recordMatchResult,
    getRankedZilla,
  } = useDabaru();

  const playerZilla = getRankedZilla(profile.zillaId);

  // UI state
  const [phase, setPhase] = useState<GamePhase>("idle");
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [sideTab, setSideTab] = useState<"map" | "leaderboard">("map");
  const [copiedChallenge, setCopiedChallenge] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Matchmaking state
  const [queueTc, setQueueTc] = useState<TimeControlId>("1+0");
  const [queueStatus, setQueueStatus] = useState("Scanning 64 Zillas...");
  const [queueElapsedSec, setQueueElapsedSec] = useState(0);
  const queueAbortRef = useRef<AbortController | null>(null);
  const queueTimerRef = useRef<number | null>(null);

  // Match identity state
  const [roomId, setRoomId] = useState<string | null>(null);
  const [playerColor, setPlayerColor] = useState<Color>("w");
  const [orientation, setOrientation] = useState<Color>("w");
  const [opponent, setOpponent] = useState<PlayerSummary | null>(null);
  const [isHumanMatch, setIsHumanMatch] = useState(false);
  const [activeTc, setActiveTc] = useState<TimeControlId>("1+0");

  // Chess state (single source of truth in chessRef)
  const chessRef = useRef<Chess>(new Chess());
  const [fenHistory, setFenHistory] = useState<string[]>([START_FEN]);
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [lastMovesHistory, setLastMovesHistory] = useState<Array<LastMovePair | null>>([null]);
  const [viewPly, setViewPly] = useState(0);
  const [aiThinking, setAiThinking] = useState(false);
  const [engineBadge, setEngineBadge] = useState<string | null>(null);

  // Clocks (ms)
  const [whiteMs, setWhiteMs] = useState(TIME_CONTROLS["1+0"].initialMs);
  const [blackMs, setBlackMs] = useState(TIME_CONTROLS["1+0"].initialMs);
  const whiteMsRef = useRef(whiteMs);
  const blackMsRef = useRef(blackMs);
  const lastTickRef = useRef<number>(0);
  const lowTimeSecRef = useRef<number>(99);
  const gameOverLockedRef = useRef(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  // Reactions
  const [playerReaction, setPlayerReaction] = useState<{ chip: ReactionChip; key: number } | null>(null);
  const [opponentReaction, setOpponentReaction] = useState<{ chip: ReactionChip; key: number } | null>(null);
  const reactKeyRef = useRef(0);

  // Post-game state
  const [matchImpact, setMatchImpact] = useState<MatchImpact | null>(null);
  const [endReason, setEndReason] = useState<string>("");
  const [postGameOpen, setPostGameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  // Hydrate muted preference & preferred time control
  useEffect(() => {
    if (!hydrated) return;
    setMuted(soundEngine.isMuted());
    setQueueTc(profile.preferredTimeControl);
    if (!profile.onboarded) {
      setSelectorOpen(true);
    }
    engineController.warmup();
  }, [hydrated, profile.onboarded, profile.preferredTimeControl]);

  // Keep clock refs synced
  useEffect(() => {
    whiteMsRef.current = whiteMs;
  }, [whiteMs]);
  useEffect(() => {
    blackMsRef.current = blackMs;
  }, [blackMs]);

  const showPlayerReaction = useCallback((chip: ReactionChip) => {
    reactKeyRef.current += 1;
    setPlayerReaction({ chip, key: reactKeyRef.current });
  }, []);

  const showOpponentReaction = useCallback((chip: ReactionChip) => {
    reactKeyRef.current += 1;
    setOpponentReaction({ chip, key: reactKeyRef.current });
  }, []);

  const finishGame = useCallback(
    async (outcome: MatchOutcome, reason: string) => {
      if (gameOverLockedRef.current) return;
      gameOverLockedRef.current = true;
      aiAbortRef.current?.abort();
      setAiThinking(false);
      setPhase("ended");
      setEndReason(reason);

      if (outcome === "win") soundEngine.play("victory");
      else if (outcome === "loss") soundEngine.play("defeat");
      else soundEngine.play("gameStart");

      const opp = opponent;
      setPostGameOpen(false);
      const impact = await recordMatchResult(
        outcome,
        opp?.elo ?? profile.personalElo,
        opp?.zillaId ?? "noakhali",
        opp?.nickname ?? "Rival",
        activeTc,
        {
          reason,
          movesCount: chessRef.current.history().length,
          finalFen: chessRef.current.fen(),
          isAI: opp?.isAI ?? true,
        }
      );
      setMatchImpact(impact);
      setPostGameOpen(true);

      if (opp?.isAI) {
        const chip = pickContextualAIReaction("endgame");
        if (chip) showOpponentReaction(chip);
      }
    },
    [opponent, profile.personalElo, recordMatchResult, activeTc, showOpponentReaction]
  );

  // Trigger AI move whenever it is the AI opponent's turn
  const requestAIMove = useCallback(async () => {
    if (gameOverLockedRef.current || !opponent || !opponent.isAI) return;
    const chess = chessRef.current;
    if (chess.isGameOver()) return;
    if (chess.turn() === playerColor) return;

    aiAbortRef.current?.abort();
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;
    setAiThinking(true);

    const aiRemainingMs = chess.turn() === "w" ? whiteMsRef.current : blackMsRef.current;
    const result = await engineController.chooseMove({
      fen: chess.fen(),
      historySan: chess.history(),
      targetElo: opponent.elo,
      aiRemainingMs,
      signal: ctrl.signal,
    });

    if (ctrl.signal.aborted || gameOverLockedRef.current) return;
    setAiThinking(false);
    if (!result) return;

    setEngineBadge(result.engineUsed === "stockfish" ? "Stockfish 19" : "Dabaru AI");

    try {
      const move = chess.move({
        from: result.from,
        to: result.to,
        promotion: (result.promotion as Exclude<PieceSymbol, "k" | "p">) ?? "q",
      });
      if (!move) return;

      const nextFen = chess.fen();
      const sanList = chess.history();
      setFenHistory((prev) => [...prev, nextFen]);
      setMovesSan(sanList);
      setLastMovesHistory((prev) => [...prev, { from: move.from, to: move.to }]);
      setViewPly(sanList.length);

      // Authentic sound cues
      if (chess.isCheck()) soundEngine.play("check");
      else if (move.promotion) soundEngine.play("promote");
      else if (move.flags.includes("k") || move.flags.includes("q")) soundEngine.play("castle");
      else if (move.captured) soundEngine.play("capture");
      else soundEngine.play("move");

      // Check game over after AI move
      if (chess.isCheckmate()) {
        finishGame("loss", "Checkmate");
        return;
      }
      if (chess.isStalemate()) {
        finishGame("draw", "Stalemate");
        return;
      }
      if (chess.isThreefoldRepetition()) {
        finishGame("draw", "Threefold Repetition");
        return;
      }
      if (chess.isInsufficientMaterial()) {
        finishGame("draw", "Insufficient Material");
        return;
      }
      if (chess.isDraw()) {
        finishGame("draw", "50-Move Rule Draw");
        return;
      }

      // Contextual AI reaction chips
      if (chess.inCheck()) {
        const chip = pickContextualAIReaction("check");
        if (chip) showOpponentReaction(chip);
      } else if (move.captured) {
        const chip = pickContextualAIReaction("capture");
        if (chip) showOpponentReaction(chip);
      } else if (aiRemainingMs < 15_000) {
        const chip = pickContextualAIReaction("lowTime");
        if (chip) showOpponentReaction(chip);
      } else if (sanList.length === 2) {
        const chip = pickContextualAIReaction("opening");
        if (chip) showOpponentReaction(chip);
      }
    } catch {
      // ignore invalid stale move
    }
  }, [opponent, playerColor, finishGame, showOpponentReaction]);

  // Apply remote human move
  const applyRemoteMove = useCallback(
    (from: string, to: string, promotion?: string, remoteClockMs?: number) => {
      if (gameOverLockedRef.current) return;
      const chess = chessRef.current;
      try {
        const move = chess.move({
          from,
          to,
          promotion: promotion as Exclude<PieceSymbol, "k" | "p"> | undefined,
        });
        if (!move) return;

        if (typeof remoteClockMs === "number") {
          if (move.color === "w") {
            whiteMsRef.current = remoteClockMs;
            setWhiteMs(remoteClockMs);
          } else {
            blackMsRef.current = remoteClockMs;
            setBlackMs(remoteClockMs);
          }
        }

        const nextFen = chess.fen();
        const sanList = chess.history();
        setFenHistory((prev) => [...prev, nextFen]);
        setMovesSan(sanList);
        setLastMovesHistory((prev) => [...prev, { from: move.from, to: move.to }]);
        setViewPly(sanList.length);

        if (chess.isCheck()) soundEngine.play("check");
        else if (move.promotion) soundEngine.play("promote");
        else if (move.flags.includes("k") || move.flags.includes("q")) soundEngine.play("castle");
        else if (move.captured) soundEngine.play("capture");
        else soundEngine.play("move");

        if (chess.isCheckmate()) finishGame("loss", "Checkmate");
        else if (chess.isStalemate()) finishGame("draw", "Stalemate");
        else if (chess.isThreefoldRepetition()) finishGame("draw", "Threefold Repetition");
        else if (chess.isInsufficientMaterial()) finishGame("draw", "Insufficient Material");
        else if (chess.isDraw()) finishGame("draw", "Draw");
      } catch {
        // ignore
      }
    },
    [finishGame]
  );

  // Start a match cleanly
  const beginMatch = useCallback(
    (params: {
      roomId: string;
      playerColor: Color;
      timeControl: TimeControlId;
      opponent: PlayerSummary;
      isHuman: boolean;
    }) => {
      const tcCfg = TIME_CONTROLS[params.timeControl];
      chessRef.current = new Chess();
      gameOverLockedRef.current = false;
      aiAbortRef.current?.abort();
      lowTimeSecRef.current = 99;

      setRoomId(params.roomId);
      setPlayerColor(params.playerColor);
      setOrientation(params.playerColor);
      setActiveTc(params.timeControl);
      setOpponent(params.opponent);
      setIsHumanMatch(params.isHuman);
      setFenHistory([START_FEN]);
      setMovesSan([]);
      setLastMovesHistory([null]);
      setViewPly(0);
      setWhiteMs(tcCfg.initialMs);
      setBlackMs(tcCfg.initialMs);
      whiteMsRef.current = tcCfg.initialMs;
      blackMsRef.current = tcCfg.initialMs;
      lastTickRef.current = performance.now();
      setMatchImpact(null);
      setPostGameOpen(false);
      setShareOpen(false);
      setAiThinking(false);
      setPlayerReaction(null);
      setOpponentReaction(null);
      setPhase("playing");

      soundEngine.unlock();
      soundEngine.play("gameStart");
    },
    []
  );

  // Trigger AI if AI plays White on move 1
  useEffect(() => {
    if (phase !== "playing" || !opponent?.isAI) return;
    if (chessRef.current.turn() !== playerColor && movesSan.length === 0) {
      requestAIMove();
    }
  }, [phase, opponent, playerColor, movesSan.length, requestAIMove]);

  // High-precision clock loop (starts after move 1 or immediately once playing)
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = performance.now();

    const interval = window.setInterval(() => {
      if (gameOverLockedRef.current) return;
      const now = performance.now();
      const dt = now - lastTickRef.current;
      lastTickRef.current = now;

      // Only start ticking after first move has been made (standard Chess.com rule)
      if (movesSan.length === 0) return;

      const turn = chessRef.current.turn();
      if (turn === "w") {
        const next = Math.max(0, whiteMsRef.current - dt);
        whiteMsRef.current = next;
        setWhiteMs(next);
        if (playerColor === "w" && next <= 10_000 && next > 0) {
          const sec = Math.ceil(next / 1000);
          if (sec < lowTimeSecRef.current) {
            lowTimeSecRef.current = sec;
            soundEngine.play("lowTime");
          }
        }
        if (next <= 0) {
          finishGame(playerColor === "w" ? "loss" : "win", "Timeout (Flagged)");
        }
      } else {
        const next = Math.max(0, blackMsRef.current - dt);
        blackMsRef.current = next;
        setBlackMs(next);
        if (playerColor === "b" && next <= 10_000 && next > 0) {
          const sec = Math.ceil(next / 1000);
          if (sec < lowTimeSecRef.current) {
            lowTimeSecRef.current = sec;
            soundEngine.play("lowTime");
          }
        }
        if (next <= 0) {
          finishGame(playerColor === "b" ? "loss" : "win", "Timeout (Flagged)");
        }
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [phase, movesSan.length, playerColor, finishGame]);

  // Enter matchmaking queue
  const startMatchmaking = useCallback(
    async (tcOverride?: TimeControlId, zillaIdOverride?: string, nicknameOverride?: string) => {
      soundEngine.unlock();
      const tc = tcOverride ?? queueTc;
      setQueueTc(tc);
      updateProfile({ preferredTimeControl: tc });

      queueAbortRef.current?.abort();
      if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);

      const ctrl = new AbortController();
      queueAbortRef.current = ctrl;
      setPostGameOpen(false);
      setShareOpen(false);
      setPhase("searching");
      setQueueElapsedSec(0);
      setQueueStatus(`Scanning 64 Zillas for a ${tc} rival...`);

      const startedAt = Date.now();
      queueTimerRef.current = window.setInterval(() => {
        setQueueElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);

      const z = getRankedZilla(zillaIdOverride ?? profile.zillaId);
      const summary: PlayerSummary = {
        id: playerId || `local-${profile.zillaId}`,
        nickname: nicknameOverride ?? profile.nickname,
        zillaId: z.id,
        zillaName: z.name,
        zillaBnName: z.bnName,
        zillaCode: z.code,
        elo: profile.personalElo,
        streak: profile.winStreak,
        isAI: false,
      };

      try {
        const match = await matchmakingProvider.findMatch(summary, tc, ctrl.signal, {
          onStatus: (msg) => setQueueStatus(msg),
          onRemoteMove: (m) => applyRemoteMove(m.from, m.to, m.promotion, m.clockRemainingMs),
          onRemoteReaction: (chip) => showOpponentReaction(chip),
          onRemoteResign: () => finishGame("win", "Opponent Resigned"),
        });

        if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);
        beginMatch(match);
      } catch {
        if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);
        if (!ctrl.signal.aborted) {
          setPhase("idle");
        }
      }
    },
    [
      queueTc,
      updateProfile,
      getRankedZilla,
      profile.zillaId,
      profile.nickname,
      profile.personalElo,
      profile.winStreak,
      playerId,
      applyRemoteMove,
      showOpponentReaction,
      finishGame,
      beginMatch,
    ]
  );

  const cancelMatchmaking = useCallback(() => {
    queueAbortRef.current?.abort();
    if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);
    setPhase("idle");
  }, []);

  // Auto-handle ?challenge=ROOMCODE invite links
  const challengeHandledRef = useRef(false);
  useEffect(() => {
    if (!hydrated || !profile.onboarded || challengeHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("challenge");
    if (!code) return;
    challengeHandledRef.current = true;
      const z = getRankedZilla(profile.zillaId);
      const summary: PlayerSummary = {
        id: playerId || `local-${z.id}`,
        nickname: profile.nickname,
      zillaId: z.id,
      zillaName: z.name,
      zillaBnName: z.bnName,
      zillaCode: z.code,
      elo: profile.personalElo,
      streak: profile.winStreak,
      isAI: false,
    };
    setPhase("searching");
    setQueueStatus("Joining Messenger Challenge...");
    matchmakingProvider
      .joinFriendRoom(code, summary, profile.preferredTimeControl, {
        onRemoteMove: (m) => applyRemoteMove(m.from, m.to, m.promotion, m.clockRemainingMs),
        onRemoteReaction: (chip) => showOpponentReaction(chip),
        onRemoteResign: () => finishGame("win", "Opponent Resigned"),
      })
      .then((match) => beginMatch(match));
    // Clean URL param without reload
    window.history.replaceState({}, "", window.location.pathname);
  }, [
    hydrated,
    profile.onboarded,
    profile.zillaId,
    profile.nickname,
    profile.personalElo,
    profile.winStreak,
    profile.preferredTimeControl,
    getRankedZilla,
    applyRemoteMove,
    showOpponentReaction,
    finishGame,
    beginMatch,
  ]);

  // Handle player's move on the board
  const handlePlayerMove = useCallback(
    (from: Square, to: Square, promotion?: Exclude<PieceSymbol, "k" | "p">): boolean => {
      if (phase !== "playing" || gameOverLockedRef.current) return false;
      const chess = chessRef.current;
      if (chess.turn() !== playerColor) return false;
      if (viewPly !== movesSan.length) return false;

      soundEngine.unlock();

      let move;
      try {
        move = chess.move({ from, to, promotion: promotion ?? "q" });
      } catch {
        return false;
      }
      if (!move) return false;

      const nextFen = chess.fen();
      const sanList = chess.history();
      setFenHistory((prev) => [...prev, nextFen]);
      setMovesSan(sanList);
      setLastMovesHistory((prev) => [...prev, { from: move.from, to: move.to }]);
      setViewPly(sanList.length);

      if (chess.isCheck()) soundEngine.play("check");
      else if (move.promotion) soundEngine.play("promote");
      else if (move.flags.includes("k") || move.flags.includes("q")) soundEngine.play("castle");
      else if (move.captured) soundEngine.play("capture");
      else soundEngine.play("move");

      if (isHumanMatch && roomId) {
        matchmakingProvider.sendMove({
          roomId,
          from: move.from,
          to: move.to,
          promotion: move.promotion,
          clockRemainingMs: playerColor === "w" ? whiteMsRef.current : blackMsRef.current,
        });
      }

      if (chess.isCheckmate()) {
        finishGame("win", "Checkmate");
        return true;
      }
      if (chess.isStalemate()) {
        finishGame("draw", "Stalemate");
        return true;
      }
      if (chess.isThreefoldRepetition()) {
        finishGame("draw", "Threefold Repetition");
        return true;
      }
      if (chess.isInsufficientMaterial()) {
        finishGame("draw", "Insufficient Material");
        return true;
      }
      if (chess.isDraw()) {
        finishGame("draw", "50-Move Rule Draw");
        return true;
      }

      // Schedule smart situational AI reply
      if (opponent?.isAI) {
        window.setTimeout(() => {
          requestAIMove();
        }, 60);
      }

      return true;
    },
    [phase, playerColor, viewPly, movesSan.length, isHumanMatch, roomId, opponent, finishGame, requestAIMove]
  );

  // Send quick-tap Banglish reaction
  const handleSendReaction = useCallback(
    (chip: ReactionChip) => {
      showPlayerReaction(chip);
      if (isHumanMatch && roomId) {
        matchmakingProvider.sendReaction(roomId, chip);
      } else if (opponent?.isAI && Math.random() < 0.42) {
        window.setTimeout(() => {
          const reply = pickContextualAIReaction(chip.category === "gg" ? "endgame" : "capture");
          if (reply) showOpponentReaction(reply);
        }, 900 + Math.random() * 900);
      }
    },
    [showPlayerReaction, showOpponentReaction, isHumanMatch, roomId, opponent]
  );

  const handleCopyChallenge = useCallback(() => {
    const z = getDistrictById(profile.zillaId);
    const code = matchmakingProvider.createFriendRoom(
      {
        id: playerId || `local-${z.id}`,
        nickname: profile.nickname,
        zillaId: z.id,
        zillaName: z.name,
        zillaBnName: z.bnName,
        zillaCode: z.code,
        elo: profile.personalElo,
        streak: profile.winStreak,
        isAI: false,
      },
      queueTc
    );
    const url = `${window.location.origin}${window.location.pathname}?challenge=${code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedChallenge(true);
    showToast("1v1 Challenge link copied! Paste in Messenger.");
    window.setTimeout(() => setCopiedChallenge(false), 2600);
  }, [profile, queueTc, playerId, showToast]);

  const handleResign = useCallback(() => {
    if (phase !== "playing") return;
    if (isHumanMatch && roomId) {
      matchmakingProvider.resign(roomId);
    }
    finishGame("loss", "Resigned");
  }, [phase, isHumanMatch, roomId, finishGame]);

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  };

  // Keyboard move navigation during play/review
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (selectorOpen || postGameOpen || shareOpen) return;
      if (e.key === "ArrowLeft") {
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        setViewPly((p) => Math.min(movesSan.length, p + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [movesSan.length, selectorOpen, postGameOpen, shareOpen]);

  // Derived view state
  const displayFen = fenHistory[viewPly] ?? START_FEN;
  const displayLastMove = lastMovesHistory[viewPly] ?? null;
  const isAtLivePly = viewPly === movesSan.length;
  const canMoveNow = phase === "playing" && isAtLivePly && chessRef.current.turn() === playerColor;
  const captured = useMemo(() => computeCapturedMaterial(displayFen), [displayFen]);

  const topColor: Color = orientation === "w" ? "b" : "w";
  const bottomColor: Color = orientation === "w" ? "w" : "b";

  const isBottomPlayer = bottomColor === playerColor;
  const topIsActive = phase === "playing" && chessRef.current.turn() === topColor && movesSan.length > 0;
  const bottomIsActive = phase === "playing" && chessRef.current.turn() === bottomColor && movesSan.length > 0;

  const getSideProps = (side: "top" | "bottom") => {
    const color = side === "top" ? topColor : bottomColor;
    const isMe = (side === "bottom") === isBottomPlayer;
    const matAdv = color === "w" ? captured.whiteAdvantage : -captured.whiteAdvantage;
    const caps = color === "w" ? captured.byWhite : captured.byBlack;
    const clockMs = color === "w" ? whiteMs : blackMs;

    if (isMe) {
      return {
        nickname: profile.nickname,
        zillaName: playerZilla.name,
        zillaBnName: playerZilla.bnName,
        zillaCode: playerZilla.code,
        elo: profile.personalElo,
        streak: profile.winStreak,
        pieceColor: color,
        capturedPieces: caps,
        materialAdvantage: matAdv,
        clockMs,
        isActiveTurn: side === "top" ? topIsActive : bottomIsActive,
        isThinking: false,
        isAI: false,
        reaction: playerReaction,
        position: side,
      };
    }

    const opp = opponent;
    return {
      nickname: opp?.nickname ?? "Waiting for Rival...",
      zillaName: opp?.zillaName ?? "64 Districts",
      zillaBnName: opp?.zillaBnName ?? "৬৪ জেলা",
      zillaCode: opp?.zillaCode ?? "BD",
      elo: opp?.elo ?? 1200,
      streak: opp?.streak ?? 0,
      pieceColor: color,
      capturedPieces: caps,
      materialAdvantage: matAdv,
      clockMs,
      isActiveTurn: side === "top" ? topIsActive : bottomIsActive,
      isThinking: aiThinking && phase === "playing",
      isAI: Boolean(opp?.isAI),
      reaction: opponentReaction,
      position: side,
    };
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#302E2B] text-white">
      {/* Compact Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#262421] border-b border-[#3F3D38] h-12 sm:h-14 px-3 sm:px-4 flex items-center justify-between gap-2">
        {/* Brand */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#81B64C] flex items-center justify-center shadow-[0_3px_0_#45753C] shrink-0">
            <Swords className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
          </div>
          <div className="leading-none min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-black text-base sm:text-lg tracking-tight text-white">
                Dabaru
              </span>
              <span className="font-bangla text-xs sm:text-sm font-bold text-[#F5B731]">
                দাবারু
              </span>
            </div>
            <div className="font-bangla text-[10px] text-[#BABABA] truncate hidden sm:block">
              ৬৪ ঘর, ৬৪ জেলা — তোমার জেলার মান বাঁচাও!
            </div>
          </div>
        </div>

        {/* Center/Right Player Pill & Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Today's Zilla contribution */}
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#201E1B] border border-[#3F3D38] text-[11px]">
            <Trophy className="w-3.5 h-3.5 text-[#F5B731]" />
            <span className="font-mono font-bold text-[#81B64C]">
              {profile.todayZillaElo >= 0 ? `+${profile.todayZillaElo}` : profile.todayZillaElo} ELO
            </span>
            <span className="text-[#BABABA]">for {playerZilla.name} today</span>
          </div>

          {/* Online counter + Live DB indicator */}
          <div
            className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#201E1B] border border-[#3F3D38] text-[11px] text-[#D4D2CC]"
            title={dbConnected ? `Connected to live MySQL (${totalMatches} matches played)` : "Local mode"}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${dbConnected ? "bg-[#81B64C]" : "bg-[#F5B731]"}`} />
            <span className="font-mono font-bold">{onlineCount}</span>
            {dbConnected && (
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#81B64C] pl-1 border-l border-[#3F3D38]">
                Live DB
              </span>
            )}
          </div>

          {/* Zilla Profile Trigger */}
          <button
            type="button"
            onClick={() => setSelectorOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#302E2B] hover:bg-[#3B3935] border border-[#3F3D38] hover:border-[#F5B731]/60 transition-colors cursor-pointer"
            title="Change Home Zilla or Nickname"
          >
            <MapPin className="w-3.5 h-3.5 text-[#F5B731] shrink-0" />
            <span className="text-xs font-bold text-white max-w-[78px] sm:max-w-[110px] truncate">
              {playerZilla.name}
            </span>
            <span className="font-mono text-[10px] font-bold text-[#F5B731]">
              #{playerZilla.rank}
            </span>
            {profile.winStreak >= 2 && (
              <span className="inline-flex items-center text-[#F5B731] text-[10px] font-bold">
                <Flame className="w-3 h-3 fill-[#F5B731]" />
                {profile.winStreak}
              </span>
            )}
          </button>

          {/* Mute toggle */}
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? "Unmute game sounds" : "Mute game sounds"}
            className="p-2 rounded-md bg-[#302E2B] hover:bg-[#3B3935] border border-[#3F3D38] text-[#BABABA] hover:text-white transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#E05A5A]" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Scrolling Live Drama Ticker */}
      <LiveDramaTicker />

      {/* Toast notification */}
      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#81B64C] text-white font-bold text-xs shadow-xl border border-[#45753C] flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" /> {toast}
        </div>
      )}

      {/* Main Responsive Arena Grid */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-2 sm:px-4 py-2.5 sm:py-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,560px)_280px_minmax(0,1fr)] gap-3 sm:gap-4 items-start">
        {/* COLUMN 1: Board + Clocks + Reactions (fits cleanly above the fold on mobile 375px+) */}
        <section className="flex flex-col w-full max-w-[560px] mx-auto lg:mx-0">
          {/* Top Player Clock Bar (Opponent) */}
          <PlayerClockBar {...getSideProps("top")} />

          {/* Chessboard Container */}
          <div className="relative w-full">
            <ChessBoard
              fen={displayFen}
              orientation={orientation}
              playerColor={playerColor}
              lastMove={displayLastMove}
              interactive={canMoveNow}
              onMove={handlePlayerMove}
            />

            {/* Matchmaking Queue Overlay */}
            {phase === "searching" && (
              <MatchmakingOverlay
                zillaName={playerZilla.name}
                zillaBnName={playerZilla.bnName}
                timeControl={queueTc}
                onlineCount={onlineCount}
                statusMessage={queueStatus}
                elapsedSec={queueElapsedSec}
                onCancel={cancelMatchmaking}
              />
            )}

            {/* Idle Quick-Start Overlay */}
            {phase === "idle" && (
              <div className="absolute inset-0 z-20 rounded-[4px] bg-[#1E1C19]/72 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center">
                <div className="bg-[#262421]/95 border border-[#46433D] rounded-xl p-4 sm:p-6 shadow-[0_18px_48px_rgba(0,0,0,0.65)] w-full max-w-[330px]">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F5B731]/15 text-[#F5B731] text-[10px] font-extrabold uppercase tracking-wider mb-2">
                    <Trophy className="w-3 h-3" /> {playerZilla.name} Rank #{playerZilla.rank}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
                    Defend Your Zilla
                  </h2>
                  <p className="font-bangla text-xs text-[#BABABA] mt-1">
                    ৬৪ ঘর, ৬৪ জেলা — তোমার জেলার মান বাঁচাও!
                  </p>

                  {/* Time control pills */}
                  <div className="grid grid-cols-2 gap-2 mt-4">
                    {(["1+0", "3+0"] as TimeControlId[]).map((id) => {
                      const active = queueTc === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setQueueTc(id)}
                          className={`py-2 px-2 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? "bg-[#81B64C]/22 border-[#81B64C] text-white"
                              : "bg-[#201E1B] border-[#3F3D38] text-[#BABABA] hover:text-white"
                          }`}
                        >
                          {id === "1+0" ? (
                            <Zap className={`w-3.5 h-3.5 ${active ? "text-[#F5B731]" : ""}`} />
                          ) : (
                            <Clock className={`w-3.5 h-3.5 ${active ? "text-[#81B64C]" : ""}`} />
                          )}
                          {TIME_CONTROLS[id].label} {TIME_CONTROLS[id].modeName}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => startMatchmaking(queueTc)}
                    className="btn-chess-primary w-full py-3 rounded-lg font-extrabold text-base flex items-center justify-center gap-2 mt-3 cursor-pointer"
                  >
                    <Swords className="w-5 h-5" />
                    Play for {playerZilla.name}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyChallenge}
                    className="mt-2.5 w-full py-2 rounded-lg bg-[#302E2B] hover:bg-[#3A3834] border border-[#3F3D38] text-xs font-bold text-[#D4D2CC] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    {copiedChallenge ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#81B64C]" /> Challenge Link Copied!
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5 text-[#81B64C]" /> Challenge a Friend (1v1)
                      </>
                    )}
                  </button>

                  <div className="mt-3 text-[11px] text-[#9B9892] flex items-center justify-center gap-1">
                    <Users className="w-3 h-3 text-[#81B64C]" />
                    <span className="font-mono text-[#D4D2CC] font-semibold">{onlineCount}</span> online now
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Player Clock Bar (You) */}
          <PlayerClockBar {...getSideProps("bottom")} />

          {/* Quick-Tap Safe Banglish Reaction Chips */}
          {phase === "playing" && (
            <div className="mt-0.5">
              <ReactionBar onSend={handleSendReaction} />
            </div>
          )}

          {/* Review-mode warning banner */}
          {phase === "playing" && !isAtLivePly && (
            <button
              type="button"
              onClick={() => setViewPly(movesSan.length)}
              className="mt-1 py-1.5 px-3 rounded-md bg-[#F5B731]/20 border border-[#F5B731]/50 text-[#F5B731] text-xs font-bold cursor-pointer"
            >
              Viewing move {viewPly} — tap to jump back to live game
            </button>
          )}

          {/* Compact mobile move ribbon & match actions */}
          <div className="mt-1.5 flex flex-col gap-2 xl:hidden">
            {(phase === "playing" || phase === "ended") && (
              <MoveHistory
                movesSan={movesSan}
                viewPly={viewPly}
                onSelectPly={setViewPly}
                compact
              />
            )}

            <div className="flex items-center gap-2">
              {phase === "playing" && (
                <>
                  <button
                    type="button"
                    onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                    className="btn-chess-secondary flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Flip
                  </button>
                  <button
                    type="button"
                    onClick={handleResign}
                    className="flex-1 py-2 rounded-lg bg-[#5A2424] hover:bg-[#732E2E] border border-[#803737] text-xs font-bold text-[#FFC7C7] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" /> Resign
                  </button>
                </>
              )}
              {phase === "ended" && (
                <>
                  <button
                    type="button"
                    onClick={() => startMatchmaking(activeTc)}
                    className="btn-chess-primary flex-1 py-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Swords className="w-4 h-4" /> Play Next Rival
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareOpen(true)}
                    className="btn-chess-secondary px-3 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Share
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* COLUMN 2 (Desktop XL): Match Controls, Notation & Player Stats */}
        <aside className="hidden xl:flex flex-col gap-3">
          {/* Player Contribution Card */}
          <div className="rounded-xl bg-[#262421] border border-[#3F3D38] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-[#BABABA] font-bold">
                  Your Campaign
                </div>
                <div className="font-extrabold text-sm text-white truncate">
                  {profile.nickname}
                </div>
              </div>
              <span className="font-mono font-black text-lg text-[#81B64C]">
                {profile.personalElo}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-md bg-[#201E1B] border border-[#3F3D38] py-1.5">
                <div className="text-[9px] uppercase text-[#9B9892]">Record</div>
                <div className="font-mono text-xs font-bold text-white">
                  {profile.wins}-{profile.losses}
                </div>
              </div>
              <div className="rounded-md bg-[#201E1B] border border-[#3F3D38] py-1.5">
                <div className="text-[9px] uppercase text-[#9B9892]">Streak</div>
                <div className="font-mono text-xs font-bold text-[#F5B731] inline-flex items-center gap-0.5">
                  <Flame className="w-3 h-3 fill-[#F5B731]" />
                  {profile.winStreak}
                </div>
              </div>
              <div className="rounded-md bg-[#201E1B] border border-[#3F3D38] py-1.5">
                <div className="text-[9px] uppercase text-[#9B9892]">Today</div>
                <div className="font-mono text-xs font-bold text-[#81B64C]">
                  {profile.todayZillaElo >= 0 ? `+${profile.todayZillaElo}` : profile.todayZillaElo}
                </div>
              </div>
            </div>

            {/* Quick Mode Buttons */}
            <div className="grid grid-cols-2 gap-1.5">
              {(["1+0", "3+0"] as TimeControlId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => startMatchmaking(id)}
                  className={`py-2 rounded-md text-xs font-extrabold border cursor-pointer transition-colors flex items-center justify-center gap-1 ${
                    activeTc === id && phase === "playing"
                      ? "bg-[#81B64C]/25 border-[#81B64C] text-white"
                      : "bg-[#201E1B] border-[#3F3D38] hover:border-[#81B64C] text-[#E5E3DE]"
                  }`}
                >
                  {id === "1+0" ? <Zap className="w-3 h-3 text-[#F5B731]" /> : <Clock className="w-3 h-3 text-[#81B64C]" />}
                  {id}
                </button>
              ))}
            </div>
          </div>

          {/* Algebraic Move History */}
          <div className="rounded-xl bg-[#262421] border border-[#3F3D38] p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA]">
              <span>Moves ({movesSan.length})</span>
              {engineBadge && opponent?.isAI && (
                <span className="text-[10px] font-mono text-[#81B64C] normal-case">
                  {engineBadge}
                </span>
              )}
            </div>
            <MoveHistory movesSan={movesSan} viewPly={viewPly} onSelectPly={setViewPly} />

            {/* Action controls */}
            {phase === "playing" && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                  className="btn-chess-secondary py-2 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" /> Flip Board
                </button>
                <button
                  type="button"
                  onClick={handleResign}
                  className="py-2 rounded-md bg-[#5A2424] hover:bg-[#732E2E] border border-[#803737] text-xs font-bold text-[#FFC7C7] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" /> Resign
                </button>
              </div>
            )}

            {phase === "ended" && (
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => startMatchmaking(activeTc)}
                  className="btn-chess-primary w-full py-2.5 rounded-md text-sm font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Swords className="w-4 h-4" /> Play Next Rival
                </button>
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="btn-chess-secondary w-full py-2 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Download Share Card
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* COLUMN 3: Live 64-Zilla War Map & Standings Table */}
        <section className="rounded-xl bg-[#262421] border border-[#3F3D38] p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-extrabold text-sm sm:text-base text-white leading-tight flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[#F5B731]" />
                64-Zilla War Standings
              </h2>
              <p className="font-bangla text-[11px] text-[#BABABA]">
                বাংলাদেশের ৬৪ জেলার লাইভ র‍্যাংকিং
              </p>
            </div>

            <div className="flex rounded-md bg-[#201E1B] border border-[#3F3D38] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setSideTab("map")}
                className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  sideTab === "map" ? "bg-[#81B64C] text-white" : "text-[#BABABA] hover:text-white"
                }`}
              >
                <MapIcon className="w-3 h-3" /> Map
              </button>
              <button
                type="button"
                onClick={() => setSideTab("leaderboard")}
                className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  sideTab === "leaderboard" ? "bg-[#81B64C] text-white" : "text-[#BABABA] hover:text-white"
                }`}
              >
                <Trophy className="w-3 h-3" /> List
              </button>
            </div>
          </div>

          {sideTab === "map" ? (
            <BangladeshMap compact />
          ) : (
            <ZillaLeaderboard maxHeightClass="max-h-[420px]" />
          )}

          {/* Always-visible compact mini standings peek when viewing map on desktop */}
          {sideTab === "map" && (
            <div className="pt-2 border-t border-[#3F3D38]/70">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#BABABA]">
                  Quick Standings
                </span>
                <button
                  type="button"
                  onClick={() => setSideTab("leaderboard")}
                  className="text-[10px] font-bold text-[#81B64C] hover:underline cursor-pointer"
                >
                  View all 64 →
                </button>
              </div>
              <ZillaLeaderboard maxHeightClass="max-h-[168px]" />
            </div>
          )}
        </section>
      </main>

      {/* Modals */}
      <ZillaSelectorModal
        open={selectorOpen}
        canClose={profile.onboarded}
        onClose={() => setSelectorOpen(false)}
        onConfirmAndPlay={(zillaId, nickname, tc) => {
          if (phase === "idle") {
            startMatchmaking(tc, zillaId, nickname);
          }
        }}
      />

      {matchImpact && opponent && (
        <>
          <PostGameModal
            open={postGameOpen}
            onClose={() => setPostGameOpen(false)}
            impact={matchImpact}
            reasonLabel={endReason}
            playerZilla={playerZilla}
            opponentName={opponent.nickname}
            opponentZillaName={opponent.zillaName}
            winStreak={profile.winStreak}
            onPlayNext={() => startMatchmaking(activeTc)}
            onOpenShareCard={() => {
              setPostGameOpen(false);
              setShareOpen(true);
            }}
            onCopyChallenge={handleCopyChallenge}
            onReviewBoard={() => setPostGameOpen(false)}
          />
          <ShareCardModal
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            finalFen={fenHistory[fenHistory.length - 1] ?? START_FEN}
            playerColor={playerColor}
            lastMove={lastMovesHistory[lastMovesHistory.length - 1] ?? null}
            playerName={profile.nickname}
            playerZilla={playerZilla}
            opponentName={opponent.nickname}
            opponentZillaName={opponent.zillaName}
            timeControl={activeTc}
            reasonLabel={endReason}
            impact={matchImpact}
          />
        </>
      )}
    </div>
  );
}
