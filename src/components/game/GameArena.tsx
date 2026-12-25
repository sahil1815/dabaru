"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import {
  ChevronRight,
  Clock,
  Flag,
  Flame,
  Link2,
  Mail,
  Map as MapIcon,
  RotateCw,
  Share2,
  Swords,
  Timer,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Zap,
  Check,
  MapPin,
} from "lucide-react";
import { ChessBoard, type KingOutcomeBadges, type MoveMeta } from "@/components/board/ChessBoard";
import { BangladeshMap, MiniBangladeshMap } from "@/components/map/BangladeshMap";
import { LiveDramaTicker } from "@/components/map/LiveDramaTicker";
import { ZillaLeaderboard } from "@/components/map/ZillaLeaderboard";
import { AuthModal } from "@/components/auth/AuthModal";
import { ZillaSelectorModal } from "@/components/onboarding/ZillaSelectorModal";
import { ChallengeFriendModal } from "./ChallengeFriendModal";
import { MatchmakingOverlay } from "./MatchmakingOverlay";
import { MoveHistory } from "./MoveHistory";
import { PlayerClockBar } from "./PlayerClockBar";
import { PostGameModal } from "./PostGameModal";
import { ReactionBar } from "./ReactionBar";
import { ShareCardModal } from "./ShareCardModal";
import { getDistrictById } from "@/data/districts";
import { AI_OPPONENT_ZILLA_ID, pickContextualAIReaction, type ReactionChip } from "@/data/rivals";
import { engineController } from "@/engine/engineController";
import { computeCapturedMaterial, type MatchOutcome } from "@/lib/elo";
import {
  TIME_CONTROLS,
  TIME_CONTROL_IDS,
  useDabaru,
  type MatchImpact,
  type TimeControlId,
} from "@/lib/leaderboardStore";
import {
  extractRoomCode,
  matchmakingProvider,
  type FriendRoomPreview,
  type PlayerSummary,
} from "@/lib/matchmaking";
import { soundEngine } from "@/lib/soundEngine";

type GamePhase = "idle" | "searching" | "playing" | "ended";

const START_FEN = new Chess().fen();

interface LastMovePair extends MoveMeta {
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
    rankedZillas,
    onlineCount,
    lastSyncError,
    updateProfile,
    setActivity,
    recordMatchResult,
    getRankedZilla,
  } = useDabaru();

  const playerZilla = getRankedZilla(profile.zillaId);
  const topThreeZillas = useMemo(() => rankedZillas.slice(0, 3), [rankedZillas]);

  // UI state
  const [phase, setPhase] = useState<GamePhase>("idle");
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<"signup" | "login">("signup");
  const [muted, setMuted] = useState(false);
  const [sideTab, setSideTab] = useState<"game" | "map" | "leaderboard">("map");
  const [mobileTab, setMobileTab] = useState<"arena" | "map" | "leaderboard">("arena");
  const [copiedChallenge, setCopiedChallenge] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Real 1v1 Friend Challenge modal & incoming invite state
  const [challengeModalOpen, setChallengeModalOpen] = useState(false);
  const [challengeCreating, setChallengeCreating] = useState(false);
  const [challengeRoomId, setChallengeRoomId] = useState<string | null>(null);
  const [challengeTc, setChallengeTc] = useState<TimeControlId>("1+0");
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const challengeAbortRef = useRef<AbortController | null>(null);
  const [pendingChallenge, setPendingChallenge] = useState<FriendRoomPreview | null>(null);
  const [challengeNotice, setChallengeNotice] = useState<string | null>(null);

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
  const opponentZillaRanked =
    opponent && !opponent.isAI && opponent.zillaId !== AI_OPPONENT_ZILLA_ID
      ? getRankedZilla(opponent.zillaId)
      : null;
  const [isHumanMatch, setIsHumanMatch] = useState(false);
  const [activeTc, setActiveTc] = useState<TimeControlId>("1+0");

  // Chess state (single source of truth in chessRef)
  const chessRef = useRef<Chess>(new Chess());
  const [fenHistory, setFenHistory] = useState<string[]>([START_FEN]);
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [lastMovesHistory, setLastMovesHistory] = useState<Array<LastMovePair | null>>([null]);
  const [viewPly, setViewPly] = useState(0);
  const [moveSeq, setMoveSeq] = useState(0);
  const [kingBadges, setKingBadges] = useState<KingOutcomeBadges | null>(null);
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

  // Safety & Abort controls
  const [confirmResign, setConfirmResign] = useState(false);
  const confirmResignTimerRef = useRef<number | null>(null);
  const [abortCountdownSec, setAbortCountdownSec] = useState<number | null>(null);

  // Chess.com-style Premove state
  const [premove, setPremove] = useState<{ from: Square; to: Square } | null>(null);
  const premoveRef = useRef<{ from: Square; to: Square } | null>(null);
  const handlePlayerMoveRef = useRef<
    (from: Square, to: Square, promotion?: Exclude<PieceSymbol, "k" | "p">, isPremove?: boolean) => boolean
  >(() => false);
  const executeQueuedPremoveRef = useRef<() => void>(() => {});

  const updatePremove = useCallback((next: { from: Square; to: Square } | null) => {
    premoveRef.current = next;
    setPremove(next);
  }, []);

  // Live refs so polling callbacks & clock loops NEVER read stale React closures
  const roomIdRef = useRef<string | null>(null);
  const playerColorRef = useRef<Color>("w");
  const opponentRef = useRef<PlayerSummary | null>(null);
  const isHumanMatchRef = useRef(false);
  const activeTcRef = useRef<TimeControlId>("1+0");
  const movesCountRef = useRef(0);
  const phaseRef = useRef<GamePhase>("idle");
  const playerIdRef = useRef("");
  const aiFirstMoveRoomRef = useRef<string | null>(null);
  const oppZeroSinceRef = useRef<number | null>(null);
  const verifyingFlagRef = useRef(false);
  const finishGameRef = useRef<
    (outcome: MatchOutcome, reason: string, opts?: { skipEndRoom?: boolean; expectedPly?: number }) => Promise<void>
  >(async () => {});
  const applyRemoteMoveRef = useRef<
    (from: string, to: string, promotion?: string, remoteClockMs?: number, plyIndex?: number) => void
  >(() => {});
  const showOpponentReactionRef = useRef<(chip: ReactionChip) => void>(() => {});
  const abortGameRef = useRef<(reason: string, notifyRemote?: boolean) => void>(() => {});

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  // Hydrate muted preference & preferred time control + reliable global audio unlock
  useEffect(() => {
    soundEngine.installGlobalUnlock();
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    setMuted(soundEngine.isMuted());
    setQueueTc(profile.preferredTimeControl);
    if (!profile.onboarded) {
      setSelectorOpen(true);
    }
    engineController.warmup();
  }, [hydrated, profile.onboarded, profile.preferredTimeControl]);

  // Preview selected time control on clocks while idle
  useEffect(() => {
    if (phase !== "idle") return;
    const initMs = TIME_CONTROLS[queueTc].initialMs;
    whiteMsRef.current = initMs;
    blackMsRef.current = initMs;
    setWhiteMs(initMs);
    setBlackMs(initMs);
  }, [phase, queueTc]);

  // Show database sync error if a match fails to persist
  useEffect(() => {
    if (lastSyncError) {
      showToast(lastSyncError);
    }
  }, [lastSyncError, showToast]);

  // Keep real-time player activity synced for /admin analytics
  useEffect(() => {
    if (!hydrated) return;
    setActivity(phase === "playing" ? "playing" : phase === "searching" ? "searching" : "lobby");
  }, [hydrated, phase, setActivity]);
  // Keep clock & live game refs synced
  useEffect(() => {
    whiteMsRef.current = whiteMs;
  }, [whiteMs]);
  useEffect(() => {
    blackMsRef.current = blackMs;
  }, [blackMs]);
  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);
  useEffect(() => {
    playerColorRef.current = playerColor;
  }, [playerColor]);
  useEffect(() => {
    opponentRef.current = opponent;
  }, [opponent]);
  useEffect(() => {
    isHumanMatchRef.current = isHumanMatch;
  }, [isHumanMatch]);
  useEffect(() => {
    activeTcRef.current = activeTc;
  }, [activeTc]);
  useEffect(() => {
    movesCountRef.current = movesSan.length;
  }, [movesSan.length]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    playerIdRef.current = playerId;
  }, [playerId]);

  const showPlayerReaction = useCallback((chip: ReactionChip) => {
    reactKeyRef.current += 1;
    setPlayerReaction({ chip, key: reactKeyRef.current });
  }, []);

  const showOpponentReaction = useCallback((chip: ReactionChip) => {
    reactKeyRef.current += 1;
    setOpponentReaction({ chip, key: reactKeyRef.current });
  }, []);

  useEffect(() => {
    showOpponentReactionRef.current = showOpponentReaction;
  }, [showOpponentReaction]);

  const abortGame = useCallback(
    (reason: string, notifyRemote = false) => {
      if (gameOverLockedRef.current) return;
      gameOverLockedRef.current = true;
      aiAbortRef.current?.abort();
      if (confirmResignTimerRef.current) {
        window.clearTimeout(confirmResignTimerRef.current);
        confirmResignTimerRef.current = null;
      }
      setConfirmResign(false);
      updatePremove(null);
      setAiThinking(false);
      setAbortCountdownSec(null);
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      setPhase("ended");
      phaseRef.current = "ended";
      setEndReason(reason);
      setMatchImpact(null);
      setPostGameOpen(false);
      setKingBadges(null);

      soundEngine.play("draw");

      const rid = roomIdRef.current;
      if (notifyRemote && isHumanMatchRef.current && rid) {
        void matchmakingProvider.endRoom(rid, "a", reason);
      } else {
        matchmakingProvider.cleanup();
      }
      showToast(reason);
    },
    [showToast, updatePremove]
  );

  useEffect(() => {
    abortGameRef.current = abortGame;
  }, [abortGame]);

  const finishGame = useCallback(
    async (
      outcome: MatchOutcome,
      reason: string,
      opts?: { skipEndRoom?: boolean; expectedPly?: number }
    ) => {
      if (gameOverLockedRef.current) return;
      gameOverLockedRef.current = true;
      aiAbortRef.current?.abort();
      if (confirmResignTimerRef.current) {
        window.clearTimeout(confirmResignTimerRef.current);
        confirmResignTimerRef.current = null;
      }
      setConfirmResign(false);
      updatePremove(null);
      setAiThinking(false);
      setAbortCountdownSec(null);
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      setPhase("ended");
      phaseRef.current = "ended";
      setEndReason(reason);

      const myColor = playerColorRef.current;
      const opp = opponentRef.current;
      const isHuman = isHumanMatchRef.current;
      const rid = roomIdRef.current;
      const tc = activeTcRef.current;

      // Compute Chess.com-style on-board King badges immediately
      const lower = reason.toLowerCase();
      const badgeReason: KingOutcomeBadges["reason"] =
        outcome === "draw"
          ? "draw"
          : lower.includes("checkmate")
            ? "checkmate"
            : lower.includes("timeout") || lower.includes("flag")
              ? "timeout"
              : "resign";

      const pRes = outcome === "win" ? "win" : outcome === "loss" ? "loss" : "draw";
      const oRes = outcome === "win" ? "loss" : outcome === "loss" ? "win" : "draw";
      setKingBadges({
        white: myColor === "w" ? pRes : oRes,
        black: myColor === "b" ? pRes : oRes,
        reason: badgeReason,
      });

      // Play Victory / Defeat / Draw fanfare just after the final move sound finishes
      window.setTimeout(() => {
        if (outcome === "win") soundEngine.play("victory");
        else if (outcome === "loss") soundEngine.play("defeat");
        else soundEngine.play("draw");
      }, 170);

      // Notify remote peer when checkmate/draw/own-timeout ends a human 1v1 match
      if (!opts?.skipEndRoom && isHuman && rid && !lower.includes("opponent resigned")) {
        const winColor: "w" | "b" | "d" =
          outcome === "draw"
            ? "d"
            : outcome === "win"
              ? myColor
              : myColor === "w" ? "b" : "w";
        void matchmakingProvider.endRoom(
          rid,
          winColor,
          reason,
          opts?.expectedPly ?? chessRef.current.history().length
        );
      } else if (!isHuman) {
        matchmakingProvider.cleanup();
      }

      setPostGameOpen(false);

      // Give players a crisp 850ms beat to see the final move + King Crown/Checkmate badge
      // before the Victory/Defeat modal animates in (runs DB save in parallel!)
      const [impact] = await Promise.all([
        recordMatchResult(
          outcome,
          opp?.elo ?? profile.personalElo,
          opp?.zillaId ?? AI_OPPONENT_ZILLA_ID,
          opp?.nickname ?? "Rival",
          tc,
          {
            roomId: isHuman ? rid : null,
            reason,
            movesCount: chessRef.current.history().length,
            finalFen: chessRef.current.fen(),
            isAI: opp?.isAI ?? true,
          }
        ),
        new Promise<void>((resolve) => window.setTimeout(resolve, 850)),
      ]);
      setMatchImpact(impact);
      setPostGameOpen(true);

      if (opp?.isAI) {
        const chip = pickContextualAIReaction("endgame");
        if (chip) showOpponentReactionRef.current(chip);
      }
    },
    [profile.personalElo, recordMatchResult]
  );

  useEffect(() => {
    finishGameRef.current = finishGame;
  }, [finishGame]);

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
      setLastMovesHistory((prev) => [
        ...prev,
        { from: move.from, to: move.to, san: move.san, captured: Boolean(move.captured) },
      ]);
      setMoveSeq((s) => s + 1);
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

      // Fire any queued premove immediately after AI replies
      executeQueuedPremoveRef.current();
    } catch {
      // ignore invalid stale move
    }
  }, [opponent, playerColor, finishGame, showOpponentReaction]);

  // Apply remote human move (deduplicated by explicit ply index)
  const applyRemoteMove = useCallback(
    (from: string, to: string, promotion?: string, remoteClockMs?: number, plyIndex?: number) => {
      if (gameOverLockedRef.current) return;
      const chess = chessRef.current;
      if (typeof plyIndex === "number" && plyIndex < chess.history().length) {
        return; // already applied
      }
      try {
        const move = chess.move({
          from,
          to,
          promotion: promotion as Exclude<PieceSymbol, "k" | "p"> | undefined,
        });
        if (!move) return;

        // Opponent moved in time — clear any pending timeout grace check
        oppZeroSinceRef.current = null;
        verifyingFlagRef.current = false;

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
        movesCountRef.current = sanList.length;
        setFenHistory((prev) => [...prev, nextFen]);
        setMovesSan(sanList);
        setLastMovesHistory((prev) => [
          ...prev,
          { from: move.from, to: move.to, san: move.san, captured: Boolean(move.captured) },
        ]);
        setMoveSeq((s) => s + 1);
        setViewPly(sanList.length);

        if (chess.isCheck()) soundEngine.play("check");
        else if (move.promotion) soundEngine.play("promote");
        else if (move.flags.includes("k") || move.flags.includes("q")) soundEngine.play("castle");
        else if (move.captured) soundEngine.play("capture");
        else soundEngine.play("move");

        if (chess.isCheckmate()) finishGameRef.current("loss", "Checkmate");
        else if (chess.isStalemate()) finishGameRef.current("draw", "Stalemate");
        else if (chess.isThreefoldRepetition()) finishGameRef.current("draw", "Threefold Repetition");
        else if (chess.isInsufficientMaterial()) finishGameRef.current("draw", "Insufficient Material");
        else if (chess.isDraw()) finishGameRef.current("draw", "Draw");
        else executeQueuedPremoveRef.current();
      } catch {
        // ignore
      }
    },
    []
  );

  useEffect(() => {
    applyRemoteMoveRef.current = applyRemoteMove;
  }, [applyRemoteMove]);

  // Start a match cleanly (sync all live refs BEFORE state flushes so polling callbacks never bleed across rooms)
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
      aiFirstMoveRoomRef.current = null;
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      lowTimeSecRef.current = 99;
      if (confirmResignTimerRef.current) {
        window.clearTimeout(confirmResignTimerRef.current);
        confirmResignTimerRef.current = null;
      }
      setConfirmResign(false);
      updatePremove(null);

      if (!params.isHuman) {
        matchmakingProvider.cleanup();
      }

      // Synchronously update live refs before any callbacks fire
      roomIdRef.current = params.roomId;
      playerColorRef.current = params.playerColor;
      opponentRef.current = params.opponent;
      isHumanMatchRef.current = params.isHuman;
      activeTcRef.current = params.timeControl;
      movesCountRef.current = 0;
      phaseRef.current = "playing";
      whiteMsRef.current = tcCfg.initialMs;
      blackMsRef.current = tcCfg.initialMs;
      lastTickRef.current = performance.now();

      setRoomId(params.roomId);
      setPlayerColor(params.playerColor);
      setOrientation(params.playerColor);
      setActiveTc(params.timeControl);
      setOpponent(params.opponent);
      setIsHumanMatch(params.isHuman);
      setFenHistory([START_FEN]);
      setMovesSan([]);
      setLastMovesHistory([null]);
      setMoveSeq(0);
      setKingBadges(null);
      setViewPly(0);
      setWhiteMs(tcCfg.initialMs);
      setBlackMs(tcCfg.initialMs);
      setMatchImpact(null);
      setEndReason("");
      setPostGameOpen(false);
      setShareOpen(false);
      setAiThinking(false);
      setAbortCountdownSec(15);
      setPlayerReaction(null);
      setOpponentReaction(null);
      setSideTab("game");
      setMobileTab("arena");
      setPhase("playing");

      soundEngine.unlock();
      soundEngine.play("gameStart");
    },
    [updatePremove]
  );

  // Trigger AI if AI plays White on move 1 (guarded so background polls never re-trigger)
  useEffect(() => {
    if (phase !== "playing" || !opponent?.isAI || !roomId) return;
    if (chessRef.current.turn() === playerColor || movesSan.length !== 0) return;
    if (aiFirstMoveRoomRef.current === roomId) return;
    aiFirstMoveRoomRef.current = roomId;
    requestAIMove();
  }, [phase, opponent, playerColor, movesSan.length, roomId, requestAIMove]);

  // 15s Move-1 / Move-2 auto-abort countdown (prevents abandoned rooms from hanging forever)
  useEffect(() => {
    if (phase !== "playing" || movesSan.length >= 2) {
      setAbortCountdownSec(null);
      return;
    }
    const deadline = Date.now() + 15_000;
    setAbortCountdownSec(15);
    const id = window.setInterval(() => {
      if (gameOverLockedRef.current || phaseRef.current !== "playing" || movesCountRef.current >= 2) {
        window.clearInterval(id);
        setAbortCountdownSec(null);
        return;
      }
      const rem = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setAbortCountdownSec(rem);
      if (rem <= 0) {
        window.clearInterval(id);
        abortGameRef.current("Game Aborted (No Move)", isHumanMatchRef.current);
      }
    }, 300);
    return () => window.clearInterval(id);
  }, [phase, movesSan.length]);

  // High-precision clock loop with 1200ms opponent-flag grace & server verification
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = performance.now();

    const interval = window.setInterval(() => {
      if (gameOverLockedRef.current) return;
      const now = performance.now();
      const dt = now - lastTickRef.current;
      lastTickRef.current = now;

      // Only start ticking after first move has been made (standard Chess.com rule)
      if (movesCountRef.current === 0) return;

      const myColor = playerColorRef.current;
      const isHuman = isHumanMatchRef.current;
      const rid = roomIdRef.current;
      matchmakingProvider.setFastPolling(
        isHuman &&
          (activeTcRef.current === "1+0" ||
            whiteMsRef.current < 15_000 ||
            blackMsRef.current < 15_000)
      );

      const turn = chessRef.current.turn();
      const isMyTurn = turn === myColor;

      if (turn === "w") {
        const next = Math.max(0, whiteMsRef.current - dt);
        whiteMsRef.current = next;
        setWhiteMs(next);
        if (isMyTurn && next <= 10_000 && next > 0) {
          const sec = Math.ceil(next / 1000);
          if (sec < lowTimeSecRef.current) {
            lowTimeSecRef.current = sec;
            soundEngine.play("lowTime");
          }
        }
        if (next > 0) {
          if (!isMyTurn) oppZeroSinceRef.current = null;
          return;
        }
      } else {
        const next = Math.max(0, blackMsRef.current - dt);
        blackMsRef.current = next;
        setBlackMs(next);
        if (isMyTurn && next <= 10_000 && next > 0) {
          const sec = Math.ceil(next / 1000);
          if (sec < lowTimeSecRef.current) {
            lowTimeSecRef.current = sec;
            soundEngine.play("lowTime");
          }
        }
        if (next > 0) {
          if (!isMyTurn) oppZeroSinceRef.current = null;
          return;
        }
      }

      // Clock hit 0ms
      if (isMyTurn) {
        void finishGameRef.current("loss", "Timeout (Flagged)", {
          expectedPly: movesCountRef.current,
        });
        return;
      }

      // Opponent clock hit 0ms
      if (!isHuman || !rid) {
        void finishGameRef.current("win", "Timeout (Flagged)");
        return;
      }

      // Wait 1200ms grace period so an in-flight opponent move arriving via polling cancels the flag
      if (oppZeroSinceRef.current === null) {
        oppZeroSinceRef.current = now;
        return;
      }
      if (now - oppZeroSinceRef.current < 1200 || verifyingFlagRef.current) return;

      verifyingFlagRef.current = true;
      const expectedPly = movesCountRef.current;
      void (async () => {
        try {
          const check = await matchmakingProvider.verifyRoomBeforeFlag(
            rid,
            playerIdRef.current,
            expectedPly
          );
          if (gameOverLockedRef.current || roomIdRef.current !== rid) return;
          if (check.status === "ended") {
            const lower = (check.endReason || "").toLowerCase();
            if (check.winnerColor === "a" || !check.winnerColor || lower.includes("abort")) {
              abortGameRef.current(check.endReason || "Game Aborted", false);
            } else {
              const out: MatchOutcome =
                check.winnerColor === "d"
                  ? "draw"
                  : check.winnerColor === playerColorRef.current
                    ? "win"
                    : "loss";
              void finishGameRef.current(out, check.endReason || "Game Over", { skipEndRoom: true });
            }
            return;
          }
          if (!check.canFlag) {
            // Opponent's move beat the clock — let polling apply it cleanly
            oppZeroSinceRef.current = null;
            return;
          }
          const endRes = await matchmakingProvider.endRoom(
            rid,
            playerColorRef.current,
            "Timeout (Flagged)",
            expectedPly
          );
          if (gameOverLockedRef.current || roomIdRef.current !== rid) return;
          if (endRes.rejected) {
            oppZeroSinceRef.current = null;
            return;
          }
          if (endRes.alreadyEnded) {
            const lower = (endRes.endReason || "").toLowerCase();
            if (endRes.winnerColor === "a" || !endRes.winnerColor || lower.includes("abort")) {
              abortGameRef.current(endRes.endReason || "Game Aborted", false);
            } else {
              const out: MatchOutcome =
                endRes.winnerColor === "d"
                  ? "draw"
                  : endRes.winnerColor === playerColorRef.current
                    ? "win"
                    : "loss";
              void finishGameRef.current(out, endRes.endReason || "Game Over", { skipEndRoom: true });
            }
            return;
          }
          void finishGameRef.current("win", "Timeout (Flagged)", { skipEndRoom: true });
        } finally {
          verifyingFlagRef.current = false;
        }
      })();
    }, 80);

    return () => {
      window.clearInterval(interval);
      matchmakingProvider.setFastPolling(false);
    };
  }, [phase]);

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
        const match = await matchmakingProvider.findMatch(
          summary,
          tc,
          ctrl.signal,
          {
            onStatus: (msg) => setQueueStatus(msg),
            onRemoteMove: (m) => {
              if (roomIdRef.current !== m.roomId) return;
              applyRemoteMoveRef.current(m.from, m.to, m.promotion, m.clockRemainingMs, m.index);
            },
            onRemoteReaction: (chip, incomingRoomId) => {
              if (roomIdRef.current !== incomingRoomId) return;
              showOpponentReactionRef.current(chip);
            },
            onRemoteResign: (incomingRoomId) => {
              if (roomIdRef.current !== incomingRoomId || gameOverLockedRef.current) return;
              void finishGameRef.current("win", "Opponent Resigned", { skipEndRoom: true });
            },
            onRemoteEnd: (info) => {
              if (roomIdRef.current !== info.roomId || gameOverLockedRef.current) return;
              const lower = (info.reason || "").toLowerCase();
              if (info.winnerColor === "a" || !info.winnerColor || lower.includes("abort")) {
                abortGameRef.current(info.reason || "Game Aborted", false);
                return;
              }
              const out: MatchOutcome =
                info.winnerColor === "d"
                  ? "draw"
                  : info.winnerColor === playerColorRef.current
                    ? "win"
                    : "loss";
              void finishGameRef.current(out, info.reason, { skipEndRoom: true });
            },
          },
          { onlineCount, aiRating: profile.aiRating }
        );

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
      profile.aiRating,
      profile.winStreak,
      onlineCount,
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

  // Clear ?challenge= param from URL cleanly
  const clearChallengeFromUrl = useCallback(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("challenge")) {
      url.searchParams.delete("challenge");
      window.history.replaceState({}, "", url.pathname + (url.search || ""));
    }
  }, []);

  // Helper to accept/join a real MySQL 1v1 Friend Challenge room
  const acceptFriendChallenge = useCallback(
    async (roomCode: string, zillaIdOverride?: string, nicknameOverride?: string) => {
      soundEngine.unlock();
      const z = getRankedZilla(zillaIdOverride ?? profile.zillaId);
      const summary: PlayerSummary = {
        id: playerId || `local-${z.id}`,
        nickname: nicknameOverride ?? profile.nickname,
        zillaId: z.id,
        zillaName: z.name,
        zillaBnName: z.bnName,
        zillaCode: z.code,
        elo: profile.personalElo,
        streak: profile.winStreak,
        isAI: false,
      };
      setPendingChallenge(null);
      setChallengeNotice(null);
      setPhase("searching");
      setQueueStatus("Connecting to friend's 1v1 room...");

      const result = await matchmakingProvider.joinFriendRoom(roomCode, summary, {
        onRemoteMove: (m) => {
          if (roomIdRef.current !== m.roomId) return;
          applyRemoteMoveRef.current(m.from, m.to, m.promotion, m.clockRemainingMs, m.index);
        },
        onRemoteReaction: (chip, incomingRoomId) => {
          if (roomIdRef.current !== incomingRoomId) return;
          showOpponentReactionRef.current(chip);
        },
        onRemoteResign: (incomingRoomId) => {
          if (roomIdRef.current !== incomingRoomId || gameOverLockedRef.current) return;
          void finishGameRef.current("win", "Opponent Resigned", { skipEndRoom: true });
        },
        onRemoteEnd: (info) => {
          if (roomIdRef.current !== info.roomId || gameOverLockedRef.current) return;
          const lower = (info.reason || "").toLowerCase();
          if (info.winnerColor === "a" || !info.winnerColor || lower.includes("abort")) {
            abortGameRef.current(info.reason || "Game Aborted", false);
            return;
          }
          const out: MatchOutcome =
            info.winnerColor === "d"
              ? "draw"
              : info.winnerColor === playerColorRef.current
                ? "win"
                : "loss";
          void finishGameRef.current(out, info.reason, { skipEndRoom: true });
        },
      });

      clearChallengeFromUrl();
      if (result.status === "matched") {
        beginMatch(result.match);
      } else {
        setPhase("idle");
        setChallengeNotice(result.message);
        showToast(result.message);
      }
    },
    [
      getRankedZilla,
      profile.zillaId,
      profile.nickname,
      profile.personalElo,
      profile.aiRating,
      profile.winStreak,
      playerId,
      playerColor,
      applyRemoteMove,
      showOpponentReaction,
      finishGame,
      beginMatch,
      clearChallengeFromUrl,
      showToast,
    ]
  );

  // Detect ?challenge=CODE on page load and preview from MySQL (do NOT strip URL until handled!)
  const challengeHandledRef = useRef(false);
  useEffect(() => {
    if (!hydrated || challengeHandledRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("challenge");
    if (!raw) return;
    challengeHandledRef.current = true;
    const code = extractRoomCode(raw);
    if (!code) {
      clearChallengeFromUrl();
      return;
    }

    matchmakingProvider.previewFriendRoom(code).then((preview) => {
      if (!preview || !preview.exists) {
        setChallengeNotice("This challenge link has expired or does not exist.");
        clearChallengeFromUrl();
        return;
      }
      if (preview.status === "ended") {
        setChallengeNotice("This challenge match has already ended.");
        clearChallengeFromUrl();
        return;
      }
      setPendingChallenge(preview);
      if (profile.onboarded && preview.status === "waiting") {
        // Show clean Accept card (or user can tap Join!)
        setQueueTc(preview.timeControl);
      }
    });
  }, [hydrated, profile.onboarded, clearChallengeFromUrl]);

  // Handle player's move on the board (supports instant Chess.com-style premove execution)
  const handlePlayerMove = useCallback(
    (
      from: Square,
      to: Square,
      promotion?: Exclude<PieceSymbol, "k" | "p">,
      isPremove = false
    ): boolean => {
      if (phaseRef.current !== "playing" || gameOverLockedRef.current) return false;
      const myColor = playerColorRef.current;
      const chess = chessRef.current;
      if (chess.turn() !== myColor) return false;
      if (!isPremove && viewPly !== movesSan.length) return false;

      if (!isPremove) {
        updatePremove(null);
      }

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
      movesCountRef.current = sanList.length;
      setFenHistory((prev) => [...prev, nextFen]);
      setMovesSan(sanList);
      setLastMovesHistory((prev) => [
        ...prev,
        { from: move.from, to: move.to, san: move.san, captured: Boolean(move.captured) },
      ]);
      setMoveSeq((s) => s + 1);
      setViewPly(sanList.length);

      if (chess.isCheck()) soundEngine.play("check");
      else if (move.promotion) soundEngine.play("promote");
      else if (move.flags.includes("k") || move.flags.includes("q")) soundEngine.play("castle");
      else if (move.captured) soundEngine.play("capture");
      else soundEngine.play("move");

      const isHuman = isHumanMatchRef.current;
      const rid = roomIdRef.current;
      if (isHuman && rid) {
        matchmakingProvider.sendMove({
          roomId: rid,
          index: sanList.length - 1,
          from: move.from,
          to: move.to,
          promotion: move.promotion,
          clockRemainingMs: myColor === "w" ? whiteMsRef.current : blackMsRef.current,
        });
      }

      if (chess.isCheckmate()) {
        void finishGameRef.current("win", "Checkmate");
        return true;
      }
      if (chess.isStalemate()) {
        void finishGameRef.current("draw", "Stalemate");
        return true;
      }
      if (chess.isThreefoldRepetition()) {
        void finishGameRef.current("draw", "Threefold Repetition");
        return true;
      }
      if (chess.isInsufficientMaterial()) {
        void finishGameRef.current("draw", "Insufficient Material");
        return true;
      }
      if (chess.isDraw()) {
        void finishGameRef.current("draw", "50-Move Rule Draw");
        return true;
      }

      // Schedule smart situational AI reply
      if (opponentRef.current?.isAI) {
        window.setTimeout(() => {
          void requestAIMove();
        }, 40);
      }

      return true;
    },
    [viewPly, movesSan.length, updatePremove, requestAIMove]
  );

  useEffect(() => {
    handlePlayerMoveRef.current = handlePlayerMove;
  }, [handlePlayerMove]);

  const executeQueuedPremove = useCallback(() => {
    const pm = premoveRef.current;
    if (!pm) return;
    if (
      gameOverLockedRef.current ||
      phaseRef.current !== "playing" ||
      chessRef.current.isGameOver() ||
      chessRef.current.turn() !== playerColorRef.current
    ) {
      updatePremove(null);
      return;
    }
    updatePremove(null);
    window.setTimeout(() => {
      handlePlayerMoveRef.current(pm.from, pm.to, "q", true);
    }, 25);
  }, [updatePremove]);

  useEffect(() => {
    executeQueuedPremoveRef.current = executeQueuedPremove;
  }, [executeQueuedPremove]);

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

  const closeChallengeModal = useCallback(() => {
    challengeAbortRef.current?.abort();
    challengeAbortRef.current = null;
    if (challengeRoomId && playerId) {
      matchmakingProvider.cancelRoom(challengeRoomId, playerId);
    }
    setChallengeModalOpen(false);
    setChallengeCreating(false);
    setChallengeRoomId(null);
    setChallengeError(null);
  }, [challengeRoomId, playerId]);

  const createAndWaitForFriend = useCallback(
    async (tc: TimeControlId) => {
      // Cancel previous room if switching time control
      challengeAbortRef.current?.abort();
      if (challengeRoomId && playerId) {
        matchmakingProvider.cancelRoom(challengeRoomId, playerId);
      }

      setChallengeTc(tc);
      setChallengeModalOpen(true);
      setChallengeCreating(true);
      setChallengeError(null);
      setChallengeRoomId(null);
      setPostGameOpen(false);
      soundEngine.unlock();

      const z = getDistrictById(profile.zillaId);
      const pid = playerId || `local-${z.id}`;
      const created = await matchmakingProvider.createFriendRoom(
        {
          id: pid,
          nickname: profile.nickname,
          zillaId: z.id,
          zillaName: z.name,
          zillaBnName: z.bnName,
          zillaCode: z.code,
          elo: profile.personalElo,
          streak: profile.winStreak,
          isAI: false,
        },
        tc
      );

      setChallengeCreating(false);
      if (!created) {
        setChallengeError("Could not create a live room right now. Please try again.");
        return;
      }

      setChallengeRoomId(created.roomId);
      setCopiedChallenge(true);
      window.setTimeout(() => setCopiedChallenge(false), 2000);

      const ctrl = new AbortController();
      challengeAbortRef.current = ctrl;

      try {
        const match = await matchmakingProvider.waitForFriend(
          created.roomId,
          pid,
          created.timeControl,
          ctrl.signal,
          {
            onRemoteMove: (m) => {
              if (roomIdRef.current !== m.roomId) return;
              applyRemoteMoveRef.current(m.from, m.to, m.promotion, m.clockRemainingMs, m.index);
            },
            onRemoteReaction: (chip, incomingRoomId) => {
              if (roomIdRef.current !== incomingRoomId) return;
              showOpponentReactionRef.current(chip);
            },
            onRemoteResign: (incomingRoomId) => {
              if (roomIdRef.current !== incomingRoomId || gameOverLockedRef.current) return;
              void finishGameRef.current("win", "Opponent Resigned", { skipEndRoom: true });
            },
            onRemoteEnd: (info) => {
              if (roomIdRef.current !== info.roomId || gameOverLockedRef.current) return;
              const lower = (info.reason || "").toLowerCase();
              if (info.winnerColor === "a" || !info.winnerColor || lower.includes("abort")) {
                abortGameRef.current(info.reason || "Game Aborted", false);
                return;
              }
              const out: MatchOutcome =
                info.winnerColor === "d"
                  ? "draw"
                  : info.winnerColor === playerColorRef.current
                    ? "win"
                    : "loss";
              void finishGameRef.current(out, info.reason, { skipEndRoom: true });
            },
          }
        );
        setChallengeModalOpen(false);
        setChallengeRoomId(null);
        beginMatch(match);
      } catch {
        // user cancelled or room closed
      }
    },
    [
      challengeRoomId,
      playerId,
      profile,
      applyRemoteMove,
      showOpponentReaction,
      finishGame,
      beginMatch,
    ]
  );

  const handleCopyChallenge = useCallback(() => {
    createAndWaitForFriend(queueTc);
  }, [createAndWaitForFriend, queueTc]);

  const handleResign = useCallback(() => {
    if (phase !== "playing" || gameOverLockedRef.current) return;
    if (movesCountRef.current < 2) {
      abortGame("Game Aborted", isHumanMatchRef.current);
      return;
    }
    if (!confirmResign) {
      setConfirmResign(true);
      if (confirmResignTimerRef.current) window.clearTimeout(confirmResignTimerRef.current);
      confirmResignTimerRef.current = window.setTimeout(() => {
        setConfirmResign(false);
        confirmResignTimerRef.current = null;
      }, 3000);
      return;
    }
    if (confirmResignTimerRef.current) {
      window.clearTimeout(confirmResignTimerRef.current);
      confirmResignTimerRef.current = null;
    }
    setConfirmResign(false);
    if (isHumanMatchRef.current && roomIdRef.current) {
      matchmakingProvider.resign(roomIdRef.current);
    }
    void finishGame("loss", "Resigned", { skipEndRoom: true });
  }, [phase, confirmResign, abortGame, finishGame]);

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

  const isPlaying = phase === "playing";
  const boardMaxWidthClass = isPlaying
    ? "max-w-[min(100vw,640px)] lg:max-w-[min(640px,calc(100dvh-190px))]"
    : "max-w-[min(100vw,610px)] lg:max-w-[min(610px,calc(100dvh-230px))]";

  return (
    <div className="min-h-dvh flex flex-col bg-[#302E2B] text-white">
      {/* Clean Slim Sticky Top Header */}
      <header className="sticky top-0 z-30 bg-[#262421] border-b border-[#3A3833] h-11 sm:h-12 px-3 sm:px-4 flex items-center justify-between gap-2">
        {/* Brand */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-md bg-[#81B64C] flex items-center justify-center shadow-[0_2px_0_#45753C] shrink-0">
            <Swords className="w-4 h-4 text-white" />
          </div>
          <div className="flex items-baseline gap-1.5 leading-none min-w-0">
            <span className="font-black text-base tracking-tight text-white">
              Dabaru
            </span>
            <span className="font-bangla text-xs font-bold text-[#F5B731]">
              দাবারু
            </span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Today's Zilla contribution — hidden during active play for calm focus */}
          {!isPlaying && (
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#201E1B] border border-[#3A3833] text-[11px]">
              <Trophy className="w-3 h-3 text-[#F5B731]" />
              <span className="font-mono font-bold text-[#81B64C]">
                {profile.todayZillaElo >= 0 ? `+${profile.todayZillaElo}` : profile.todayZillaElo}
              </span>
              <span className="text-[#BABABA]">{playerZilla.name} today</span>
            </div>
          )}

          {/* Online counter + Live DB indicator */}
          <div
            className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#201E1B] border border-[#3A3833] text-[11px] text-[#D4D2CC]"
            title={dbConnected ? `Connected to live MySQL (${totalMatches} matches played)` : "Local mode"}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${dbConnected ? "bg-[#81B64C]" : "bg-[#F5B731]"}`} />
            <span className="font-mono font-bold">{onlineCount}</span>
            {dbConnected && !isPlaying && (
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#81B64C] pl-1 border-l border-[#3A3833]">
                Live
              </span>
            )}
          </div>

          {/* Zilla Profile Trigger */}
          <button
            type="button"
            onClick={() => setSelectorOpen(true)}
            className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#302E2B] hover:bg-[#3B3935] border border-[#3A3833] hover:border-[#F5B731]/60 transition-colors cursor-pointer"
            title={
              !profile.onboarded
                ? "Choose Your Home Zilla"
                : (profile.zillaChangesUsed ?? 0) >= 1
                  ? "Your Locked Home Zilla & Settings"
                  : "Profile & Settings (1 free Zilla change left)"
            }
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

          {/* Optional Account Button (Sign In / Saved Account badge) */}
          <button
            type="button"
            onClick={() => {
              setAuthInitialTab(profile.isRegistered ? "login" : "signup");
              setAuthModalOpen(true);
            }}
            className={`flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-bold transition-colors cursor-pointer ${
              profile.isRegistered
                ? "bg-[#81B64C]/18 border-[#81B64C]/55 text-[#9AE05E] hover:bg-[#81B64C]/28"
                : "bg-[#302E2B] hover:bg-[#3B3935] border-[#3A3833] text-[#D4D2CC] hover:text-white"
            }`}
            title={profile.isRegistered ? "Manage your saved account" : "Optional: Save your progress with a free account"}
          >
            {profile.isRegistered ? (
              <>
                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline max-w-[84px] truncate">{profile.nickname}</span>
              </>
            ) : (
              <>
                <UserPlus className="w-3.5 h-3.5 text-[#81B64C] shrink-0" />
                <span className="hidden sm:inline">Save</span>
              </>
            )}
          </button>

          {/* Mute toggle */}
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? "Unmute game sounds" : "Mute game sounds"}
            className="p-1.5 rounded-md bg-[#302E2B] hover:bg-[#3B3935] border border-[#3A3833] text-[#BABABA] hover:text-white transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#E05A5A]" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Live Drama Ticker — shown outside active gameplay so the board stays calm & large */}
      {!isPlaying && <LiveDramaTicker />}

      {/* Toast notification */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#81B64C] text-white font-bold text-xs shadow-xl border border-[#45753C] flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5" /> {toast}
        </div>
      )}

      {/* Main Responsive Focus-First Arena (Desktop: 2-Column Hero Board + Right Tabbed Panel; Mobile: Clean Tabbed Full-Width Board) */}
      <main
        className={`flex-1 w-full max-w-[1180px] mx-auto px-0 sm:px-4 pt-1 ${
          isPlaying ? "pb-16" : "pb-3"
        } lg:py-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px] gap-3 lg:gap-6 items-start`}
      >
        {/* MAIN STAGE: Chessboard + Clocks + Compact Action Bar */}
        <section
          className={`flex-col w-full mx-auto ${boardMaxWidthClass} ${
            mobileTab === "arena" ? "flex" : "hidden lg:flex"
          } ${isPlaying ? "min-h-[calc(100dvh-116px)] justify-center lg:min-h-0 lg:justify-start" : ""}`}
        >
          {/* Top Player Clock Bar (Opponent) */}
          <PlayerClockBar {...getSideProps("top")} />

          {/* Chessboard Container (Edge-to-edge on mobile for maximum board size!) */}
          <div className="relative w-full">
            <ChessBoard
              fen={displayFen}
              orientation={orientation}
              playerColor={playerColor}
              lastMove={displayLastMove}
              lastMoveMeta={displayLastMove}
              moveSeq={isAtLivePly ? moveSeq : viewPly}
              kingBadges={isAtLivePly ? kingBadges : null}
              interactive={canMoveNow}
              canPremove={phase === "playing" && isAtLivePly && chessRef.current.turn() !== playerColor}
              premove={premove}
              onSetPremove={updatePremove}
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
              <div className="absolute inset-0 z-20 rounded-none sm:rounded-[6px] bg-[#1E1C19]/70 backdrop-blur-[2px] flex flex-col items-center justify-center p-4 text-center">
                {pendingChallenge ? (
                  <div className="bg-[#262421]/95 border border-[#81B64C]/70 rounded-xl p-5 shadow-[0_18px_48px_rgba(0,0,0,0.65)] w-full max-w-[320px]">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#81B64C]/20 text-[#9AE05E] text-[10px] font-extrabold uppercase tracking-wider mb-2">
                      <Link2 className="w-3 h-3" /> 1v1 Challenge Invite
                    </div>
                    <h2 className="text-lg font-black text-white leading-tight">
                      {pendingChallenge.hostName} challenged you!
                    </h2>
                    <p className="text-xs text-[#BABABA] mt-1">
                      {pendingChallenge.hostZillaName} ({pendingChallenge.hostElo}) · {pendingChallenge.timeControl}
                    </p>
                    <button
                      type="button"
                      onClick={() => acceptFriendChallenge(pendingChallenge.roomId)}
                      className="btn-chess-primary w-full py-3 rounded-lg font-extrabold text-base flex items-center justify-center gap-2 mt-4 cursor-pointer"
                    >
                      <Swords className="w-5 h-5" />
                      Accept Challenge
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingChallenge(null);
                        clearChallengeFromUrl();
                      }}
                      className="mt-2.5 w-full py-2 rounded-lg bg-[#302E2B] hover:bg-[#3A3834] border border-[#3F3D38] text-xs font-bold text-[#BABABA] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                ) : (
                <div className="bg-[#262421]/95 border border-[#46433D] rounded-xl p-5 shadow-[0_18px_48px_rgba(0,0,0,0.65)] w-full max-w-[324px]">
                  {challengeNotice && (
                    <div className="mb-3 px-2.5 py-1.5 rounded-md bg-[#4A2020]/70 border border-[#803737] text-[11px] font-semibold text-[#FFD0D0]">
                      {challengeNotice}
                    </div>
                  )}
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F5B731]/15 text-[#F5B731] text-[10px] font-extrabold uppercase tracking-wider mb-2">
                    <Trophy className="w-3 h-3" /> {playerZilla.name} #{playerZilla.rank}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
                    Defend Your Zilla
                  </h2>
                  <p className="font-bangla text-xs text-[#BABABA] mt-1">
                    ৬৪ ঘর, ৬৪ জেলা
                  </p>

                  {/* 2×2 Time control grid */}
                  <div className="grid grid-cols-2 gap-2 mt-3.5">
                    {TIME_CONTROL_IDS.map((id) => {
                      const cfg = TIME_CONTROLS[id];
                      const active = queueTc === id;
                      const iconClass =
                        cfg.category === "bullet"
                          ? active
                            ? "text-[#F5B731]"
                            : ""
                          : cfg.category === "rapid"
                            ? active
                              ? "text-[#60A5FA]"
                              : ""
                            : active
                              ? "text-[#81B64C]"
                              : "";
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setQueueTc(id)}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                            active
                              ? cfg.category === "rapid"
                                ? "bg-[#60A5FA]/18 border-[#60A5FA] text-white"
                                : "bg-[#81B64C]/22 border-[#81B64C] text-white"
                              : "bg-[#201E1B] border-[#3F3D38] text-[#BABABA] hover:text-white"
                          }`}
                        >
                          {cfg.category === "bullet" ? (
                            <Zap className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />
                          ) : cfg.category === "rapid" ? (
                            <Timer className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />
                          ) : (
                            <Clock className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />
                          )}
                          <span>{cfg.label}</span>
                          <span className="font-semibold text-[11px] opacity-80">{cfg.modeName}</span>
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
                        <Check className="w-3.5 h-3.5 text-[#81B64C]" /> Link Copied!
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5 text-[#81B64C]" /> Challenge a Friend
                      </>
                    )}
                  </button>

                  <div className="mt-3 text-[11px] text-[#9B9892] flex items-center justify-center gap-1">
                    <Users className="w-3 h-3 text-[#81B64C]" />
                    <span className="font-mono text-[#D4D2CC] font-semibold">{onlineCount}</span> online
                  </div>
                </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Player Clock Bar (You) */}
          <PlayerClockBar {...getSideProps("bottom")} />

          {/* Move-1/2 auto-abort countdown pill */}
          {isPlaying && movesSan.length < 2 && abortCountdownSec !== null && (
            <div className="mx-2.5 sm:mx-0 mt-1 flex items-center justify-between gap-2 px-3 py-1 rounded-md bg-[#F5B731]/14 border border-[#F5B731]/40 text-[11px] font-semibold text-[#F5D07A]">
              <span>
                {chessRef.current.turn() === playerColor
                  ? "Make your first move"
                  : "Waiting for opponent's first move"}
              </span>
              <span className="font-mono font-bold text-[#F5B731] tabular-nums">
                Auto-abort {abortCountdownSec}s
              </span>
            </div>
          )}

          {/* Review-mode banner (only when stepping backward through moves) */}
          {isPlaying && !isAtLivePly && (
            <button
              type="button"
              onClick={() => setViewPly(movesSan.length)}
              className="mx-2.5 sm:mx-0 mt-1 py-1.5 px-3 rounded-md bg-[#F5B731]/20 border border-[#F5B731]/50 text-[#F5B731] text-xs font-bold cursor-pointer"
            >
              Viewing move {viewPly} — tap to jump live
            </button>
          )}

          {/* Mobile compact controls (single-row move strip + single-row action bar with React popover) */}
          <div className="px-2.5 sm:px-0 mt-1 flex flex-col gap-2 lg:hidden">
            {(isPlaying || phase === "ended") && (
              <MoveHistory
                movesSan={movesSan}
                viewPly={viewPly}
                onSelectPly={setViewPly}
                compact
              />
            )}

            {isPlaying && (
              <>
                <div className="flex items-center gap-2">
                  <ReactionBar onSend={handleSendReaction} variant="popover" />
                  <button
                    type="button"
                    onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                    className="flex-1 py-2.5 px-3 rounded-lg bg-[#262421] hover:bg-[#34322E] border border-[#3B3935] text-xs font-bold text-[#E5E3DE] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Flip
                  </button>
                  <button
                    type="button"
                    onClick={handleResign}
                    className={`flex-1 py-2.5 px-3 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      movesSan.length < 2
                        ? "bg-[#3B3321] hover:bg-[#4A3F28] border-[#6E5C32] text-[#F5D07A]"
                        : confirmResign
                          ? "bg-[#9E2B2B] hover:bg-[#B23333] border-[#E05A5A] text-white animate-pulse"
                          : "bg-[#4A2020] hover:bg-[#612929] border-[#723333] text-[#FFD0D0]"
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    {movesSan.length < 2 ? "Abort" : confirmResign ? "Confirm?" : "Resign"}
                  </button>
                </div>

                {/* Calm match rivalry strip */}
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#262421]/75 border border-[#3A3833]/70 text-[11px] text-[#BABABA]">
                  <span className="truncate font-medium">
                    <span className="text-[#F5B731] font-bold">{playerZilla.name} #{playerZilla.rank}</span>
                    {opponentZillaRanked ? (
                      <>
                        <span className="mx-1 text-[#66635E]">vs</span>
                        <span className="text-[#E5E3DE] font-semibold">
                          {opponentZillaRanked.name} #{opponentZillaRanked.rank}
                        </span>
                      </>
                    ) : opponent?.isAI ? (
                      <>
                        <span className="mx-1 text-[#66635E]">vs</span>
                        <span className="text-[#E5E3DE] font-semibold">AI Bot</span>
                      </>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-[#81B64C]">
                    {TIME_CONTROLS[activeTc].label}
                    {engineBadge && opponent?.isAI ? ` · ${engineBadge}` : ""}
                  </span>
                </div>
              </>
            )}

            {phase === "ended" && (
              <div className="flex flex-col gap-2">
                {!matchImpact && (
                  <div className="rounded-lg bg-[#262421] border border-[#F5B731]/45 px-3 py-2 text-center">
                    <div className="text-xs font-extrabold text-[#F5B731]">
                      {endReason || "Game Aborted"}
                    </div>
                    <div className="text-[11px] text-[#BABABA]">No ELO change</div>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startMatchmaking(activeTc)}
                    className="btn-chess-primary flex-1 py-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Swords className="w-4 h-4" /> Play Next Rival
                  </button>
                  {matchImpact && (
                    <button
                      type="button"
                      onClick={() => setShareOpen(true)}
                      className="btn-chess-secondary px-4 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Share
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Mobile Lobby / Post-Game "Zilla Pulse" showcase (fills tall phone screens cleanly without clutter) */}
            {!isPlaying && (
              <div className="flex flex-col gap-2.5 pt-1.5 pb-1">
                {/* Card 1: Your Zilla Mini-Map & Live Stats */}
                <button
                  type="button"
                  onClick={() => setMobileTab("map")}
                  className="w-full text-left rounded-xl bg-[#262421] border border-[#3A3833] hover:border-[#F5B731]/50 px-3 py-2.5 flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <div className="w-11 h-14 shrink-0 rounded-lg bg-[#1E1C19] border border-[#3A3833] p-1 flex items-center justify-center">
                    <MiniBangladeshMap highlightZillaId={playerZilla.id} className="w-full h-full" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-extrabold text-sm text-white truncate">
                        {playerZilla.name}
                      </span>
                      <span className="font-bangla text-[11px] text-[#9B9892] truncate">
                        {playerZilla.bnName}
                      </span>
                      <span className="ml-auto font-mono text-[11px] font-bold text-[#F5B731] shrink-0">
                        #{playerZilla.rank}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-1.5 pt-1.5 border-t border-[#3A3833]/70">
                      <div>
                        <div className="text-[9px] uppercase tracking-wider text-[#8E8B86]">Zilla ELO</div>
                        <div className="font-mono text-xs font-bold text-[#81B64C]">{playerZilla.elo}</div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase tracking-wider text-[#8E8B86]">Record</div>
                        <div className="font-mono text-xs font-bold text-white">
                          {profile.wins}-{profile.losses}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase tracking-wider text-[#8E8B86]">Today</div>
                        <div
                          className={`font-mono text-xs font-bold ${
                            profile.todayZillaElo > 0
                              ? "text-[#81B64C]"
                              : profile.todayZillaElo < 0
                                ? "text-[#E05A5A]"
                                : "text-[#BABABA]"
                          }`}
                        >
                          {profile.todayZillaElo >= 0 ? `+${profile.todayZillaElo}` : profile.todayZillaElo}
                        </div>
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#787570] shrink-0" />
                </button>

                {/* Card 2: Compact Live Top 3 Zillas Podium */}
                <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#D4D2CC]">
                      <Trophy className="w-3.5 h-3.5 text-[#F5B731]" />
                      Top 3 Zillas
                    </span>
                    <button
                      type="button"
                      onClick={() => setMobileTab("leaderboard")}
                      className="text-[11px] font-bold text-[#81B64C] hover:underline cursor-pointer"
                    >
                      All 64 →
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {topThreeZillas.map((z, idx) => {
                      const accent =
                        idx === 0
                          ? "border-[#F5B731]/55 bg-[#F5B731]/10 text-[#F5B731]"
                          : idx === 1
                            ? "border-[#C4C4C8]/40 bg-[#C4C4C8]/8 text-[#E4E4E7]"
                            : "border-[#CD7F32]/45 bg-[#CD7F32]/10 text-[#E6A366]";
                      return (
                        <button
                          key={z.id}
                          type="button"
                          onClick={() => setMobileTab("leaderboard")}
                          className={`rounded-lg border px-2 py-2 text-center transition-transform active:scale-95 cursor-pointer ${accent}`}
                        >
                          <div className="font-mono text-[10px] font-extrabold leading-none">
                            #{idx + 1}
                          </div>
                          <div className="text-[11px] font-bold text-white truncate mt-1">
                            {z.name}
                          </div>
                          <div className="font-mono text-[11px] font-bold text-[#81B64C] mt-0.5">
                            {z.elo}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* SINGLE SLEEK RIGHT SIDEBAR (Desktop 3-Tab Panel; Mobile renders only active Map / Top 64 tab) */}
        <aside
          className={`w-full px-2.5 sm:px-0 lg:px-0 flex-col ${
            mobileTab === "arena" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="rounded-xl bg-[#262421] border border-[#3A3833] p-3.5 flex flex-col gap-3">
            {/* Desktop 3-Tab Switcher (Game | Map | Top 64) */}
            <div className="hidden lg:grid grid-cols-3 rounded-lg bg-[#1D1B18] border border-[#3A3833] p-0.5">
              {[
                { id: "game" as const, label: "Game", icon: Swords },
                { id: "map" as const, label: "Map", icon: MapIcon },
                { id: "leaderboard" as const, label: "Top 64", icon: Trophy },
              ].map((t) => {
                const active = sideTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSideTab(t.id)}
                    className={`py-1.5 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      active ? "bg-[#81B64C] text-white" : "text-[#BABABA] hover:text-white"
                    }`}
                  >
                    <t.icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* DESKTOP GAME TAB */}
            {sideTab === "game" && (
              <div className="hidden lg:flex flex-col gap-3">
                {/* Compact single-row campaign stats */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#201E1B] border border-[#3A3833]">
                  <div className="min-w-0">
                    <div className="font-bold text-xs text-white truncate">{profile.nickname}</div>
                    <div className="font-mono text-[10px] text-[#9B9892]">
                      {profile.wins}W-{profile.losses}L · {playerZilla.name} #{playerZilla.rank}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {profile.winStreak >= 2 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#F5B731]/15 text-[#F5B731] text-[10px] font-bold">
                        <Flame className="w-3 h-3 fill-[#F5B731]" />
                        {profile.winStreak}
                      </span>
                    )}
                    <span className="font-mono font-black text-base text-[#81B64C]">
                      {profile.personalElo}
                    </span>
                  </div>
                </div>

                {/* Move History */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#BABABA] px-0.5">
                    <span>Moves ({movesSan.length})</span>
                    {engineBadge && opponent?.isAI && (
                      <span className="text-[10px] font-mono text-[#81B64C] normal-case">
                        {engineBadge}
                      </span>
                    )}
                  </div>
                  <MoveHistory movesSan={movesSan} viewPly={viewPly} onSelectPly={setViewPly} />
                </div>

                {/* Inline Banglish Quick Reactions inside Game sidebar */}
                {isPlaying && (
                  <div className="flex flex-col gap-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#9B9892] px-0.5">
                      Quick React
                    </div>
                    <ReactionBar onSend={handleSendReaction} variant="inline" />
                  </div>
                )}

                {/* Game Action Buttons */}
                {isPlaying && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                      className="btn-chess-secondary py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Flip
                    </button>
                    <button
                      type="button"
                      onClick={handleResign}
                      className={`py-2.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        movesSan.length < 2
                          ? "bg-[#3B3321] hover:bg-[#4A3F28] border-[#6E5C32] text-[#F5D07A]"
                          : confirmResign
                            ? "bg-[#9E2B2B] hover:bg-[#B23333] border-[#E05A5A] text-white animate-pulse"
                            : "bg-[#4A2020] hover:bg-[#612929] border-[#723333] text-[#FFD0D0]"
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      {movesSan.length < 2 ? "Abort" : confirmResign ? "Confirm?" : "Resign"}
                    </button>
                  </div>
                )}

                {phase === "idle" && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {TIME_CONTROL_IDS.map((id) => {
                      const cfg = TIME_CONTROLS[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => startMatchmaking(id)}
                          className="btn-chess-primary py-2.5 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          {cfg.category === "bullet" ? (
                            <Zap className="w-3.5 h-3.5 shrink-0" />
                          ) : cfg.category === "rapid" ? (
                            <Timer className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          Play {id}
                        </button>
                      );
                    })}
                  </div>
                )}

                {phase === "ended" && (
                  <div className="flex flex-col gap-2 pt-1">
                    {!matchImpact && (
                      <div className="rounded-lg bg-[#201E1B] border border-[#F5B731]/45 px-3 py-2 text-center">
                        <div className="text-xs font-extrabold text-[#F5B731]">
                          {endReason || "Game Aborted"}
                        </div>
                        <div className="text-[11px] text-[#BABABA]">No ELO change</div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => startMatchmaking(activeTc)}
                      className="btn-chess-primary w-full py-2.5 rounded-lg text-sm font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Swords className="w-4 h-4" /> Play Next Rival
                    </button>
                    {matchImpact && (
                      <button
                        type="button"
                        onClick={() => setShareOpen(true)}
                        className="btn-chess-secondary w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Share Card
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* MAP TAB (Desktop sideTab === "map" OR Mobile mobileTab === "map") */}
            <div className={`${sideTab === "map" ? "lg:block" : "lg:hidden"} ${mobileTab === "map" ? "block" : "hidden"}`}>
              <BangladeshMap />
            </div>

            {/* LEADERBOARD TAB (Desktop sideTab === "leaderboard" OR Mobile mobileTab === "leaderboard") */}
            <div className={`${sideTab === "leaderboard" ? "lg:block" : "lg:hidden"} ${mobileTab === "leaderboard" ? "block" : "hidden"}`}>
              <ZillaLeaderboard maxHeightClass="max-h-[460px]" />
            </div>
          </div>
        </aside>
      </main>

      {/* Subtle Creator Credit & Contact Footer (hidden during active play to keep the board distraction-free) */}
      {!isPlaying && (
        <footer className="bg-[#262421]/90 border-t border-[#3A3833] px-4 pt-3 pb-[calc(4.25rem+env(safe-area-inset-bottom))] lg:py-3 text-[11px] text-[#9B9892]">
          <div className="max-w-[1180px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-center sm:text-left">
              Built by <span className="font-bold text-[#E5E3DE]">Sanzid Sahil</span> · Dabaru{" "}
              <span className="font-bangla text-[#F5B731]/90">দাবারু</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
              <a
                href="mailto:sanzid.sahil.999@gmail.com"
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-[#81B64C] shrink-0" />
                <span>sanzid.sahil.999@gmail.com</span>
              </a>
              <a
                href="https://www.facebook.com/sanzidalam.sahil"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <svg
                  className="w-3.5 h-3.5 fill-current text-[#60A5FA] shrink-0"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                </svg>
                <span>Facebook</span>
              </a>
              <a
                href="https://www.linkedin.com/in/md-sanzid-alam-sahil-a95508355/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <svg
                  className="w-3.5 h-3.5 fill-current text-[#60A5FA] shrink-0"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
                <span>LinkedIn</span>
              </a>
            </div>
          </div>
        </footer>
      )}

      {/* Clean Sticky Mobile Bottom Tab Bar (Arena | Map | Top 64) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#262421]/96 backdrop-blur border-t border-[#3A3833] grid grid-cols-3 h-14 pb-[env(safe-area-inset-bottom)]"
      >
        {[
          { id: "arena" as const, label: "Arena", icon: Swords },
          { id: "map" as const, label: "Map", icon: MapIcon },
          { id: "leaderboard" as const, label: "Top 64", icon: Trophy },
        ].map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                active ? "text-[#81B64C]" : "text-[#9B9892] hover:text-white"
              }`}
            >
              <tab.icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Modals */}
      <ZillaSelectorModal
        open={selectorOpen}
        canClose={profile.onboarded}
        onClose={() => setSelectorOpen(false)}
        challengeBanner={
          pendingChallenge
            ? {
                hostName: pendingChallenge.hostName,
                hostZillaName: pendingChallenge.hostZillaName,
                timeControl: pendingChallenge.timeControl,
              }
            : null
        }
        onOpenAuth={() => {
          setAuthInitialTab("login");
          setAuthModalOpen(true);
        }}
        onConfirmAndPlay={(zillaId, nickname, tc) => {
          if (pendingChallenge) {
            acceptFriendChallenge(pendingChallenge.roomId, zillaId, nickname);
          } else if (phase === "idle") {
            startMatchmaking(tc, zillaId, nickname);
          }
        }}
      />

      <AuthModal
        open={authModalOpen}
        initialTab={authInitialTab}
        onClose={(authed) => {
          setAuthModalOpen(false);
          if (!authed && !profile.onboarded) {
            setSelectorOpen(true);
          }
        }}
      />

      <ChallengeFriendModal
        open={challengeModalOpen}
        creating={challengeCreating}
        roomId={challengeRoomId}
        timeControl={challengeTc}
        error={challengeError}
        onChangeTimeControl={(tc) => setChallengeTc(tc)}
        onCreateRoom={(tc) => createAndWaitForFriend(tc)}
        onCancel={closeChallengeModal}
      />

      {matchImpact && opponent && (
        <>
          <PostGameModal
            open={postGameOpen}
            onClose={() => setPostGameOpen(false)}
            impact={matchImpact}
            reasonLabel={endReason}
            playerName={profile.nickname}
            playerZilla={playerZilla}
            opponentName={opponent.nickname}
            opponentZillaName={opponent.isAI ? "AI Opponent" : opponent.zillaName}
            opponentZillaCode={opponent.isAI ? "AI" : opponent.zillaCode}
            opponentIsAI={opponent.isAI}
            winStreak={profile.winStreak}
            onPlayNext={() => startMatchmaking(activeTc)}
            onOpenShareCard={() => {
              setPostGameOpen(false);
              setShareOpen(true);
            }}
            onCopyChallenge={handleCopyChallenge}
            onReviewBoard={() => setPostGameOpen(false)}
            showSaveAccountPrompt={!profile.isRegistered}
            onOpenSignup={() => {
              setPostGameOpen(false);
              setAuthInitialTab("signup");
              setAuthModalOpen(true);
            }}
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
            opponentZillaName={opponent.isAI ? "AI Bot" : opponent.zillaName}
            timeControl={activeTc}
            reasonLabel={endReason}
            impact={matchImpact}
          />
        </>
      )}
    </div>
  );
}
