"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Chess, type Color, type PieceSymbol, type Square } from "chess.js";
import {
  AlertTriangle,
  Clock,
  Flag,
  Flame,
  Gauge,
  History,
  Link2,
  Loader2,
  Mail,
  Map as MapIcon,
  MessageSquareHeart,
  Microscope,
  RotateCcw,
  RotateCw,
  Share2,
  Shuffle,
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
} from "lucide-react";
import { ChessBoard, type KingOutcomeBadges, type MoveMeta } from "@/components/board/ChessBoard";
import {
  MAX_PREMOVES,
  readPremovesEnabled,
  writePremovesEnabled,
  type PremoveItem,
} from "@/components/board/premove";
import { EvalBar } from "@/components/board/EvalBar";
import { BangladeshMap } from "@/components/map/BangladeshMap";
import { ZillaLeaderboard } from "@/components/map/ZillaLeaderboard";
import { LeaderboardSection } from "@/components/map/LeaderboardSection";
import { AuthModal } from "@/components/auth/AuthModal";
import { FeedbackWidget } from "@/components/feedback/FeedbackWidget";
import {
  FeedbackResolvedModal,
  type ResolvedFeedbackItem,
} from "@/components/feedback/FeedbackResolvedModal";
import { GameHistoryView } from "@/components/history/GameHistoryView";
import {
  hasSeenMyGamesAnnouncement,
  markMyGamesAnnouncementSeen,
  MyGamesAnnouncementModal,
} from "@/components/history/MyGamesAnnouncementModal";
import { ZillaSelectorModal } from "@/components/onboarding/ZillaSelectorModal";
import { BannedAppealModal } from "./BannedAppealModal";
import { ChallengeFriendModal } from "./ChallengeFriendModal";
import { GameReviewPanel } from "./GameReviewPanel";
import { MatchmakingOverlay } from "./MatchmakingOverlay";
import { MoveHistory } from "./MoveHistory";
import { PlayerClockBar, type ClockStore } from "./PlayerClockBar";
import { PostGameModal } from "./PostGameModal";
import { ReactionBar } from "./ReactionBar";
import { ReportPlayerModal } from "./ReportPlayerModal";
import { ShareCardModal } from "./ShareCardModal";
import { TimeControlPickerModal } from "./TimeControlPickerModal";
import { getDistrictById } from "@/data/districts";
import { AI_OPPONENT_ZILLA_ID, pickContextualAIReaction, type ReactionChip } from "@/data/rivals";
import { engineController } from "@/engine/engineController";
import {
  AI_PACE_OPTIONS,
  DEFAULT_AI_PACE,
  type AiPaceMode,
} from "@/engine/humanPacing";
import {
  analyzeGame,
  type GameReviewReport,
  type ReviewProgress,
} from "@/engine/gameReviewer";
import { stockfishBridge } from "@/engine/stockfishBridge";
import { trackAnalysisEvent } from "@/lib/analysisTelemetry";
import { computeCapturedMaterial, type MatchOutcome } from "@/lib/elo";
import {
  getLocallySeenResolvedIds,
  incrementMatchesSinceFeature,
  markFeedbackPromptShown,
  markLocallySeenResolvedIds,
  readFeedbackClientState,
  recordFeedbackSubmitted,
  type FeedbackClientState,
} from "@/lib/feedbackStore";
import {
  TIME_CONTROLS,
  TIME_CONTROL_IDS,
  useDabaru,
  type MatchImpact,
  type QueueTimeControl,
  type TimeControlId,
} from "@/lib/leaderboardStore";
import {
  extractRoomCode,
  matchmakingProvider,
  MatchmakingUnavailableError,
  readHumansOnlyPreference,
  writeHumansOnlyPreference,
  type ActiveRoomSnapshot,
  type FriendRoomPreview,
  type MatchmakingCallbacks,
  type MatchMode,
  type PlayerSummary,
  type RematchState,
} from "@/lib/matchmaking";
import { soundEngine } from "@/lib/soundEngine";

type GamePhase = "idle" | "searching" | "playing" | "ended";

const START_FEN = new Chess().fen();
const AI_PACE_KEY = "dabaru_ai_pace_v1";

function readAiPace(): AiPaceMode {
  if (typeof window === "undefined") return DEFAULT_AI_PACE;
  try {
    const raw = window.localStorage.getItem(AI_PACE_KEY);
    if (raw === "slow" || raw === "normal" || raw === "fast") return raw;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_AI_PACE;
}

function writeAiPace(pace: AiPaceMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AI_PACE_KEY, pace);
  } catch {
    // ignore storage errors
  }
}

function getClockDisplayBucket(ms: number): number {
  if (ms <= 0) return -1;
  if (ms < 20_000) return Math.floor(ms / 100);
  return 10_000 + Math.floor(ms / 1000);
}

function getMonoNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

interface LastMovePair extends MoveMeta {
  from: Square;
  to: Square;
}

function stripLeadingEmoji(text: string): string {
  return text.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, "").trim();
}

function formatRelativeTime(ts: number): string {
  if (!ts) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export function GameArena() {
  const {
    hydrated,
    dbConnected,
    playerId,
    totalMatches,
    profile,
    rankedZillas,
    ticker,
    onlineCount,
    queueActivity,
    anyWaitingCount,
    totalWaitingRivals,
    lastSyncError,
    updateAvailable,
    applyPendingUpdate,
    updateProfile,
    setActivity,
    recordMatchResult,
    refreshState,
    getRankedZilla,
  } = useDabaru();

  const playerZilla = getRankedZilla(profile.zillaId);
  const topThreeZillas = useMemo(() => rankedZillas.slice(0, 3), [rankedZillas]);
  const recentEvents = useMemo(() => ticker.slice(0, 3), [ticker]);

  // UI state
  const [phase, setPhase] = useState<GamePhase>("idle");
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<"signup" | "login">("signup");
  const [muted, setMuted] = useState(false);
  const [desktopView, setDesktopView] = useState<"play" | "history" | "map" | "leaderboard">("play");
  const [mobileTab, setMobileTab] = useState<"arena" | "history" | "map" | "leaderboard">("arena");
  const [myGamesAnnouncementOpen, setMyGamesAnnouncementOpen] = useState(false);
  const myGamesAnnouncementScheduledRef = useRef(false);
  const [bannedModalOpen, setBannedModalOpen] = useState(false);
  const bannedAutoShownRef = useRef(false);
  const wasBannedRef = useRef(false);
  const reconnectCheckedForPlayerRef = useRef<string | null>(null);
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
  const [selectedTc, setSelectedTc] = useState<QueueTimeControl | null>(null);
  const [queueTc, setQueueTc] = useState<QueueTimeControl>("1+0");
  const [tcPickerOpen, setTcPickerOpen] = useState(false);
  const pendingLaunchRef = useRef<{ zillaId?: string; nickname?: string } | null>(null);
  const [queueStatus, setQueueStatus] = useState("Scanning 64 Zillas...");
  const [queueElapsedSec, setQueueElapsedSec] = useState(0);
  const [isQueueSearch, setIsQueueSearch] = useState(false);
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
  const [rematchState, setRematchState] = useState<RematchState>("idle");
  const [rematchCountdownSec, setRematchCountdownSec] = useState<number | null>(null);
  const rematchStateRef = useRef<RematchState>("idle");
  useEffect(() => {
    rematchStateRef.current = rematchState;
  }, [rematchState]);

  // Chess state (single source of truth in chessRef)
  const chessRef = useRef<Chess>(new Chess());
  const [fenHistory, setFenHistory] = useState<string[]>([START_FEN]);
  const [movesSan, setMovesSan] = useState<string[]>([]);
  const [lastMovesHistory, setLastMovesHistory] = useState<Array<LastMovePair | null>>([null]);
  const [viewPly, setViewPly] = useState(0);
  const viewPlyRef = useRef(0);
  useEffect(() => {
    viewPlyRef.current = viewPly;
  }, [viewPly]);
  const [moveSeq, setMoveSeq] = useState(0);
  const [kingBadges, setKingBadges] = useState<KingOutcomeBadges | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [engineBadge, setEngineBadge] = useState<string | null>(null);

  // Clocks (ms) — isolated via external store so 10Hz ticks never re-render GameArena
  const initialClockMs = TIME_CONTROLS["1+0"].initialMs;
  const whiteMsRef = useRef(initialClockMs);
  const blackMsRef = useRef(initialClockMs);
  const lastWhiteBucketRef = useRef(getClockDisplayBucket(initialClockMs));
  const lastBlackBucketRef = useRef(getClockDisplayBucket(initialClockMs));
  const clockListenersRef = useRef<Set<() => void>>(new Set());
  const clockStoreRef = useRef<ClockStore>({
    subscribe: (listener) => {
      clockListenersRef.current.add(listener);
      return () => {
        clockListenersRef.current.delete(listener);
      };
    },
    getMs: (color) => (color === "w" ? whiteMsRef.current : blackMsRef.current),
  });
  const emitClocks = useCallback(() => {
    clockListenersRef.current.forEach((fn) => fn());
  }, []);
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
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportedRoomId, setReportedRoomId] = useState<string | null>(null);

  // Silent fair-play telemetry (human 1v1 matches only)
  const matchTabSwitchesRef = useRef(0);
  const matchBlurMsRef = useRef(0);
  const blurStartedAtRef = useRef<number | null>(null);
  const lastBlurCountAtRef = useRef(0);

  // One-time post-first-match feedback state
  const [feedbackClientState, setFeedbackClientState] = useState<FeedbackClientState>({
    matchesSinceFeature: 0,
    promptShown: false,
    submittedCount: 0,
    lastSubmittedAt: null,
  });
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackSource, setFeedbackSource] = useState<"auto_prompt" | "corner_button">("auto_prompt");
  const [feedbackDockCue, setFeedbackDockCue] = useState({ pulse: false, showHint: false });
  const mobileFeedbackBtnRef = useRef<HTMLButtonElement | null>(null);
  const autoFeedbackScheduledRef = useRef(false);

  // Returning-player resolved feedback notification state
  const [pendingResolvedItems, setPendingResolvedItems] = useState<ResolvedFeedbackItem[]>([]);
  const [resolvedModalOpen, setResolvedModalOpen] = useState(false);
  const checkedResolvedForPlayerRef = useRef<string | null>(null);

  // Client-side Game Review state (Stockfish 19 WASM)
  const [reviewActive, setReviewActive] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewProgress, setReviewProgress] = useState<ReviewProgress>({
    completed: 0,
    total: 0,
    partialEvals: [],
  });
  const [reviewReport, setReviewReport] = useState<GameReviewReport | null>(null);
  const reviewAbortRef = useRef<AbortController | null>(null);

  const cancelAndResetReview = useCallback(() => {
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
      if (reviewAbortRef.current) {
        reviewAbortRef.current.abort();
      }
      if (premoveTimerRef.current !== null) {
        window.clearTimeout(premoveTimerRef.current);
        premoveTimerRef.current = null;
      }
      stockfishBridge.stopAnalysis();
    };
  }, []);

  const [isDesktopLg, setIsDesktopLg] = useState(true);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktopLg(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Safety & Abort controls
  const [confirmResign, setConfirmResign] = useState(false);
  const confirmResignTimerRef = useRef<number | null>(null);
  const [abortCountdownSec, setAbortCountdownSec] = useState<number | null>(null);
  const [opponentDisconnectSec, setOpponentDisconnectSec] = useState<number | null>(null);
  const [inactivityWarning, setInactivityWarning] = useState<{ sec: number; isMe: boolean } | null>(null);
  const [awaitingTerminalAck, setAwaitingTerminalAck] = useState(false);
  const awaitingTerminalAckRef = useRef(false);

  // Chess.com-style Multi-Premove Queue state & ON/OFF preference
  const [premovesEnabled, setPremovesEnabled] = useState(true);
  const [premoves, setPremoves] = useState<PremoveItem[]>([]);
  const premoveTimerRef = useRef<number | null>(null);
  // Humans Only (skip AI fallback) preference & inline queue availability notice
  const [humansOnly, setHumansOnly] = useState(false);
  const humansOnlyRef = useRef(false);
  // AI move speed preference (visible only during AI matches)
  const [aiPace, setAiPace] = useState<AiPaceMode>(DEFAULT_AI_PACE);
  const aiPaceRef = useRef<AiPaceMode>(DEFAULT_AI_PACE);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const premovesRef = useRef<PremoveItem[]>([]);
  const handlePlayerMoveRef = useRef<
    (from: Square, to: Square, promotion?: Exclude<PieceSymbol, "k" | "p">, isPremove?: boolean) => boolean
  >(() => false);
  const executeQueuedPremoveRef = useRef<() => void>(() => {});

  const updatePremoves = useCallback((next: PremoveItem[]) => {
    premovesRef.current = next;
    setPremoves(next);
  }, []);

  const enqueuePremove = useCallback(
    (move: PremoveItem) => {
      if (premovesRef.current.length >= MAX_PREMOVES) return;
      updatePremoves([...premovesRef.current, move]);
    },
    [updatePremoves]
  );

  const clearPremoves = useCallback(() => {
    if (premoveTimerRef.current !== null) {
      window.clearTimeout(premoveTimerRef.current);
      premoveTimerRef.current = null;
    }
    if (premovesRef.current.length === 0) return;
    updatePremoves([]);
  }, [updatePremoves]);

  const handleTogglePremoves = useCallback(
    (next: boolean) => {
      setPremovesEnabled(next);
      writePremovesEnabled(next);
      if (!next) {
        clearPremoves();
      }
    },
    [clearPremoves]
  );

  const handleToggleHumansOnly = useCallback((next: boolean) => {
    setHumansOnly(next);
    humansOnlyRef.current = next;
    writeHumansOnlyPreference(next);
    setQueueNotice(null);
  }, []);

  const handleChangeAiPace = useCallback((next: AiPaceMode) => {
    setAiPace(next);
    aiPaceRef.current = next;
    writeAiPace(next);
  }, []);

  const renderAiPaceControl = (compact = false) => (
    <div
      role="radiogroup"
      aria-label="AI move speed"
      className="inline-flex items-center gap-0.5 rounded-lg bg-[#0E1013] border border-white/[0.08] p-0.5 shrink-0"
    >
      {AI_PACE_OPTIONS.map((opt) => {
        const active = aiPace === opt.id;
        const activeCls =
          opt.id === "slow"
            ? "bg-[#F5B731]/20 text-[#FCD34D] border-[#F5B731]/45"
            : opt.id === "fast"
              ? "bg-[#38BDF8]/20 text-[#7DD3FC] border-[#38BDF8]/45"
              : "bg-[#22C55E]/20 text-[#4ADE80] border-[#22C55E]/45";
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            title={opt.title}
            onClick={() => handleChangeAiPace(opt.id)}
            className={`${
              compact ? "px-2 py-1 text-[10.5px]" : "px-2.5 py-1 text-[11px]"
            } rounded-md border font-bold leading-none transition-colors cursor-pointer ${
              active ? activeCls : "border-transparent text-[#9096A2] hover:text-white"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );

  // Live refs so polling callbacks & clock loops NEVER read stale React closures
  const roomIdRef = useRef<string | null>(null);
  const playerColorRef = useRef<Color>("w");
  const opponentRef = useRef<PlayerSummary | null>(null);
  const isHumanMatchRef = useRef(false);
  const activeMatchModeRef = useRef<MatchMode>("ai");
  const activeTcRef = useRef<TimeControlId>("1+0");
  const movesCountRef = useRef(0);
  const phaseRef = useRef<GamePhase>("idle");
  const playerIdRef = useRef("");
  const aiFirstMoveRoomRef = useRef<string | null>(null);
  const oppZeroSinceRef = useRef<number | null>(null);
  const verifyingFlagRef = useRef(false);
  const nextFlagRetryAtRef = useRef(0);
  const turnStartedMonoRef = useRef<number>(getMonoNow());
  const finishGameRef = useRef<
    (outcome: MatchOutcome, reason: string, opts?: { skipEndRoom?: boolean; expectedPly?: number }) => Promise<void>
  >(async () => {});
  const applyRemoteMoveRef = useRef<
    (from: string, to: string, promotion?: string, remoteClockMs?: number, plyIndex?: number) => void
  >(() => {});
  const showOpponentReactionRef = useRef<(chip: ReactionChip) => void>(() => {});
  const abortGameRef = useRef<(reason: string, notifyRemote?: boolean) => void>(() => {});
  const syncClocksFromServerRef = useRef<
    (info: {
      roomId: string;
      whiteMs: number;
      blackMs: number;
      totalMoves: number;
      lastMoveTs: number | null;
      serverNow: number;
    }) => void
  >(() => {});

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
    setPremovesEnabled(readPremovesEnabled());
    const savedHumansOnly = readHumansOnlyPreference();
    setHumansOnly(savedHumansOnly);
    humansOnlyRef.current = savedHumansOnly;
    const savedAiPace = readAiPace();
    setAiPace(savedAiPace);
    aiPaceRef.current = savedAiPace;
    setQueueTc(profile.preferredTimeControl);
    setFeedbackClientState(readFeedbackClientState());
    if (!profile.onboarded) {
      setSelectorOpen(true);
    }
  }, [hydrated, profile.onboarded, profile.preferredTimeControl]);

  // Silent fair-play tab-switch / blur tracking during live human 1v1 matches
  useEffect(() => {
    if (phase !== "playing" || !isHumanMatch) {
      blurStartedAtRef.current = null;
      return;
    }

    const markLeft = () => {
      if (gameOverLockedRef.current || phaseRef.current !== "playing") return;
      const now = Date.now();
      if (blurStartedAtRef.current === null) {
        blurStartedAtRef.current = now;
      }
      // Dedupe simultaneous visibilitychange + blur firing for the same switch
      if (now - lastBlurCountAtRef.current > 400) {
        lastBlurCountAtRef.current = now;
        matchTabSwitchesRef.current += 1;
      }
    };

    const markReturned = () => {
      if (blurStartedAtRef.current !== null) {
        matchBlurMsRef.current += Math.max(0, Date.now() - blurStartedAtRef.current);
        blurStartedAtRef.current = null;
      }
    };

    const onVisChange = () => {
      if (document.visibilityState === "hidden") markLeft();
      else markReturned();
    };

    document.addEventListener("visibilitychange", onVisChange);
    window.addEventListener("blur", markLeft);
    window.addEventListener("focus", markReturned);
    return () => {
      document.removeEventListener("visibilitychange", onVisChange);
      window.removeEventListener("blur", markLeft);
      window.removeEventListener("focus", markReturned);
      markReturned();
    };
  }, [phase, isHumanMatch]);

  // Preview selected time control on clocks while idle
  useEffect(() => {
    if (phase !== "idle") return;
    const previewTc = selectedTc ?? queueTc;
    const initMs = TIME_CONTROLS[previewTc === "any" ? "3+0" : previewTc].initialMs;
    whiteMsRef.current = initMs;
    blackMsRef.current = initMs;
    lastWhiteBucketRef.current = getClockDisplayBucket(initMs);
    lastBlackBucketRef.current = getClockDisplayBucket(initMs);
    emitClocks();
  }, [phase, selectedTc, queueTc, emitClocks]);

  // Show database sync error if a match fails to persist
  useEffect(() => {
    if (lastSyncError) {
      showToast(lastSyncError);
    }
  }, [lastSyncError, showToast]);

  // Keep real-time player activity synced for /admin analytics & live time-control counts
  useEffect(() => {
    if (!hydrated) return;
    if (phase === "playing") {
      setActivity("playing", { timeControl: activeTc, isAi: !isHumanMatch });
    } else {
      setActivity(phase === "searching" ? "searching" : "lobby");
    }
  }, [hydrated, phase, activeTc, isHumanMatch, setActivity]);
  // Keep live game refs synced (clock refs are updated synchronously to avoid render lag overwrite)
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
      if (premoveTimerRef.current !== null) {
        window.clearTimeout(premoveTimerRef.current);
        premoveTimerRef.current = null;
      }
      awaitingTerminalAckRef.current = false;
      setAwaitingTerminalAck(false);
      setConfirmResign(false);
      updatePremoves([]);
      setAiThinking(false);
      setAbortCountdownSec(null);
      setOpponentDisconnectSec(null);
      setInactivityWarning(null);
      setRematchState("idle");
      setRematchCountdownSec(null);
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      nextFlagRetryAtRef.current = 0;
      setPhase("ended");
      phaseRef.current = "ended";
      setEndReason(reason);
      setMatchImpact(null);
      setPostGameOpen(false);
      setKingBadges(null);

      soundEngine.play("draw");

      const rid = roomIdRef.current;
      if (notifyRemote && isHumanMatchRef.current && rid) {
        void matchmakingProvider.endRoom(rid, "a", reason, chessRef.current.history().length);
      } else {
        matchmakingProvider.cleanup();
      }
      showToast(reason);
    },
    [showToast, updatePremoves]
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
      if (premoveTimerRef.current !== null) {
        window.clearTimeout(premoveTimerRef.current);
        premoveTimerRef.current = null;
      }
      awaitingTerminalAckRef.current = false;
      setAwaitingTerminalAck(false);
      setConfirmResign(false);
      updatePremoves([]);
      setAiThinking(false);
      setAbortCountdownSec(null);
      setOpponentDisconnectSec(null);
      setInactivityWarning(null);
      setRematchState("idle");
      setRematchCountdownSec(null);
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      nextFlagRetryAtRef.current = 0;
      setPhase("ended");
      phaseRef.current = "ended";
      setEndReason(reason);

      const myColor = playerColorRef.current;
      const opp = opponentRef.current;
      const isHuman = isHumanMatchRef.current;
      const rid = roomIdRef.current;
      const matchRoomId = rid;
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
            matchMode: activeMatchModeRef.current,
            playerColor: myColor,
            movesSan: chessRef.current.history().join(" "),
          }
        ),
        new Promise<void>((resolve) => window.setTimeout(resolve, 850)),
      ]);
      if (roomIdRef.current !== matchRoomId || phaseRef.current !== "ended") return;
      setMatchImpact(impact);
      setFeedbackClientState(incrementMatchesSinceFeature());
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
    const opp = opponentRef.current;
    const myColor = playerColorRef.current;
    if (gameOverLockedRef.current || !opp || !opp.isAI) return;
    const chess = chessRef.current;
    if (chess.isGameOver()) return;
    if (chess.turn() === myColor) return;

    aiAbortRef.current?.abort();
    const ctrl = new AbortController();
    aiAbortRef.current = ctrl;
    setAiThinking(true);

    const aiRemainingMs = chess.turn() === "w" ? whiteMsRef.current : blackMsRef.current;
    let result: Awaited<ReturnType<typeof engineController.chooseMove>> = null;
    try {
      result = await engineController.chooseMove({
        fen: chess.fen(),
        historySan: chess.history(),
        targetElo: opp.elo,
        aiRemainingMs,
        timeControl: activeTcRef.current,
        pace: aiPaceRef.current,
        signal: ctrl.signal,
      });
    } catch {
      result = null;
    } finally {
      if (!ctrl.signal.aborted) {
        setAiThinking(false);
      }
    }

    if (ctrl.signal.aborted || gameOverLockedRef.current || chess.isGameOver()) return;
    if (result) {
      setEngineBadge(result.engineUsed === "stockfish" ? "Stockfish 19" : "Dabaru AI");
    }

    try {
      let move = result
        ? chess.move({
            from: result.from,
            to: result.to,
            promotion: (result.promotion as Exclude<PieceSymbol, "k" | "p">) ?? "q",
          })
        : null;
      if (!move) {
        const legal = chess.moves({ verbose: true });
        if (legal.length === 0) return;
        move = chess.move(legal[0]);
        if (!move) return;
        setEngineBadge("Dabaru AI");
      }

      const nextFen = chess.fen();
      const sanList = chess.history();
      movesCountRef.current = sanList.length;
      turnStartedMonoRef.current = getMonoNow();
      const incMs = TIME_CONTROLS[activeTcRef.current].incrementMs;
      if (!chess.isGameOver() && sanList.length >= 2 && incMs > 0) {
        if (move.color === "w") {
          const updated = whiteMsRef.current + incMs;
          whiteMsRef.current = updated;
          lastWhiteBucketRef.current = getClockDisplayBucket(updated);
          emitClocks();
        } else {
          const updated = blackMsRef.current + incMs;
          blackMsRef.current = updated;
          lastBlackBucketRef.current = getClockDisplayBucket(updated);
          emitClocks();
        }
      }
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
        void finishGameRef.current("loss", "Checkmate");
        return;
      }
      if (chess.isStalemate()) {
        void finishGameRef.current("draw", "Stalemate");
        return;
      }
      if (chess.isThreefoldRepetition()) {
        void finishGameRef.current("draw", "Threefold Repetition");
        return;
      }
      if (chess.isInsufficientMaterial()) {
        void finishGameRef.current("draw", "Insufficient Material");
        return;
      }
      if (chess.isDraw()) {
        void finishGameRef.current("draw", "50-Move Rule Draw");
        return;
      }

      // Contextual AI reaction chips
      if (chess.inCheck()) {
        const chip = pickContextualAIReaction("check");
        if (chip) showOpponentReactionRef.current(chip);
      } else if (move.captured) {
        const chip = pickContextualAIReaction("capture");
        if (chip) showOpponentReactionRef.current(chip);
      } else if (aiRemainingMs < 15_000) {
        const chip = pickContextualAIReaction("lowTime");
        if (chip) showOpponentReactionRef.current(chip);
      } else if (sanList.length === 2) {
        const chip = pickContextualAIReaction("opening");
        if (chip) showOpponentReactionRef.current(chip);
      }

      // Fire any queued premove immediately after AI replies
      executeQueuedPremoveRef.current();
    } catch {
      // Final safety net: never strand an AI match silently on the bot's turn
      try {
        if (!ctrl.signal.aborted && !gameOverLockedRef.current && !chess.isGameOver() && chess.turn() !== myColor) {
          const legal = chess.moves({ verbose: true });
          if (legal.length > 0) {
            const fallbackMove = chess.move(legal[0]);
            if (fallbackMove) {
              const nextFen = chess.fen();
              const sanList = chess.history();
              movesCountRef.current = sanList.length;
              turnStartedMonoRef.current = getMonoNow();
              setFenHistory((prev) => [...prev, nextFen]);
              setMovesSan(sanList);
              setLastMovesHistory((prev) => [
                ...prev,
                { from: fallbackMove.from, to: fallbackMove.to, san: fallbackMove.san, captured: Boolean(fallbackMove.captured) },
              ]);
              setMoveSeq((s) => s + 1);
              setViewPly(sanList.length);
              if (chess.isCheckmate()) void finishGameRef.current("loss", "Checkmate");
              else if (chess.isDraw()) void finishGameRef.current("draw", "Draw");
              else executeQueuedPremoveRef.current();
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }, []);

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
        nextFlagRetryAtRef.current = 0;

        if (typeof remoteClockMs === "number") {
          if (move.color === "w") {
            whiteMsRef.current = remoteClockMs;
            lastWhiteBucketRef.current = getClockDisplayBucket(remoteClockMs);
            emitClocks();
          } else {
            blackMsRef.current = remoteClockMs;
            lastBlackBucketRef.current = getClockDisplayBucket(remoteClockMs);
            emitClocks();
          }
        }

        const isHuman = isHumanMatchRef.current;
        if (isHuman) {
          matchmakingProvider.setPollingState(
            activeTcRef.current === "1+0" ||
              activeTcRef.current === "2+1" ||
              whiteMsRef.current < 15_000 ||
              blackMsRef.current < 15_000,
            chess.turn() === playerColorRef.current
          );
        }
        if (chess.turn() === playerColorRef.current) {
          turnStartedMonoRef.current = getMonoNow();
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

  const syncClocksFromServer = useCallback(
    (info: {
      roomId: string;
      whiteMs: number;
      blackMs: number;
      totalMoves: number;
      lastMoveTs: number | null;
      serverNow: number;
    }) => {
      if (
        gameOverLockedRef.current ||
        phaseRef.current !== "playing" ||
        roomIdRef.current !== info.roomId
      ) {
        return;
      }
      if (info.totalMoves < 1 || info.totalMoves !== chessRef.current.history().length) {
        return;
      }
      const turn = chessRef.current.turn();
      const elapsed =
        typeof info.lastMoveTs === "number" ? Math.max(0, info.serverNow - info.lastMoveTs) : 0;
      const authWhite = turn === "w" ? Math.max(0, info.whiteMs - elapsed) : info.whiteMs;
      const authBlack = turn === "b" ? Math.max(0, info.blackMs - elapsed) : info.blackMs;
      const whiteThreshold = turn === "w" ? 250 : 50;
      const blackThreshold = turn === "b" ? 250 : 50;
      lastTickRef.current = getMonoNow();
      if (Math.abs(whiteMsRef.current - authWhite) > whiteThreshold) {
        whiteMsRef.current = authWhite;
        lastWhiteBucketRef.current = getClockDisplayBucket(authWhite);
        emitClocks();
      }
      if (Math.abs(blackMsRef.current - authBlack) > blackThreshold) {
        blackMsRef.current = authBlack;
        lastBlackBucketRef.current = getClockDisplayBucket(authBlack);
        emitClocks();
      }
    },
    []
  );

  useEffect(() => {
    syncClocksFromServerRef.current = syncClocksFromServer;
  }, [syncClocksFromServer]);

  // Start a match cleanly (sync all live refs BEFORE state flushes so polling callbacks never bleed across rooms)
  const beginMatch = useCallback(
    (params: {
      roomId: string;
      playerColor: Color;
      timeControl: TimeControlId;
      opponent: PlayerSummary;
      isHuman: boolean;
      matchMode?: MatchMode;
    }) => {
      const tcCfg = TIME_CONTROLS[params.timeControl];
      chessRef.current = new Chess();
      gameOverLockedRef.current = false;
      aiAbortRef.current?.abort();
      aiFirstMoveRoomRef.current = null;
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      nextFlagRetryAtRef.current = 0;
      awaitingTerminalAckRef.current = false;
      setAwaitingTerminalAck(false);
      lowTimeSecRef.current = 99;
      if (confirmResignTimerRef.current) {
        window.clearTimeout(confirmResignTimerRef.current);
        confirmResignTimerRef.current = null;
      }
      if (premoveTimerRef.current !== null) {
        window.clearTimeout(premoveTimerRef.current);
        premoveTimerRef.current = null;
      }
      setConfirmResign(false);
      setOpponentDisconnectSec(null);
      setInactivityWarning(null);
      setRematchState("idle");
      setRematchCountdownSec(null);
      rematchStateRef.current = "idle";
      setReportModalOpen(false);
      setReportedRoomId(null);
      matchTabSwitchesRef.current = 0;
      matchBlurMsRef.current = 0;
      blurStartedAtRef.current = null;
      lastBlurCountAtRef.current = 0;
      updatePremoves([]);

      if (!params.isHuman) {
        matchmakingProvider.cleanup();
        engineController.warmup();
        engineController.newGame();
      } else {
        engineController.releaseIdle();
      }

      // Synchronously update live refs before any callbacks fire
      roomIdRef.current = params.roomId;
      playerColorRef.current = params.playerColor;
      opponentRef.current = params.opponent;
      isHumanMatchRef.current = params.isHuman;
      activeMatchModeRef.current = params.matchMode ?? (params.isHuman ? "queue" : "ai");
      activeTcRef.current = params.timeControl;
      movesCountRef.current = 0;
      phaseRef.current = "playing";
      whiteMsRef.current = tcCfg.initialMs;
      blackMsRef.current = tcCfg.initialMs;
      lastWhiteBucketRef.current = getClockDisplayBucket(tcCfg.initialMs);
      lastBlackBucketRef.current = getClockDisplayBucket(tcCfg.initialMs);
      lastTickRef.current = getMonoNow();
      turnStartedMonoRef.current = getMonoNow();

      if (params.isHuman) {
        matchmakingProvider.setPollingState(
          params.timeControl === "1+0" || params.timeControl === "2+1",
          params.playerColor === "w"
        );
      }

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
      viewPlyRef.current = 0;
      emitClocks();
      setMatchImpact(null);
      setEndReason("");
      setPostGameOpen(false);
      setShareOpen(false);
      setAiThinking(false);
      setAbortCountdownSec(15);
      setPlayerReaction(null);
      setOpponentReaction(null);
      setDesktopView("play");
      setMobileTab("arena");
      setPhase("playing");

      soundEngine.unlock();
      soundEngine.play("gameStart");
    },
    [updatePremoves]
  );

  // Trigger AI if AI plays White on move 1 (guarded so background polls never re-trigger)
  useEffect(() => {
    if (phase !== "playing" || !opponent?.isAI || !roomId) return;
    if (chessRef.current.turn() === playerColor || movesSan.length !== 0) return;
    if (aiFirstMoveRoomRef.current === roomId) return;
    aiFirstMoveRoomRef.current = roomId;
    requestAIMove();
  }, [phase, opponent, playerColor, movesSan.length, roomId, requestAIMove]);

  // AI turn recovery watchdog: if the engine ever stalls for 10s on the bot's turn, abort & retry cleanly
  useEffect(() => {
    if (phase !== "playing" || !opponent?.isAI || !roomId) return;
    if (chessRef.current.turn() === playerColor) return;
    const expectedPly = movesSan.length;
    const timer = window.setTimeout(() => {
      if (
        gameOverLockedRef.current ||
        phaseRef.current !== "playing" ||
        roomIdRef.current !== roomId ||
        movesCountRef.current !== expectedPly ||
        chessRef.current.isGameOver() ||
        chessRef.current.turn() === playerColorRef.current
      ) {
        return;
      }
      aiAbortRef.current?.abort();
      void requestAIMove();
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [phase, opponent, roomId, playerColor, movesSan.length, requestAIMove]);

  // 15s Move-1 / Move-2 auto-abort countdown (prevents abandoned rooms from hanging forever)
  useEffect(() => {
    if (phase !== "playing" || movesSan.length >= 2) {
      setAbortCountdownSec(null);
      return;
    }
    const deadline = getMonoNow() + 15_000;
    setAbortCountdownSec(15);
    const id = window.setInterval(() => {
      if (gameOverLockedRef.current || phaseRef.current !== "playing" || movesCountRef.current >= 2) {
        window.clearInterval(id);
        setAbortCountdownSec(null);
        return;
      }
      const rem = Math.max(0, Math.ceil((deadline - getMonoNow()) / 1000));
      setAbortCountdownSec(rem);
      if (rem <= 0) {
        window.clearInterval(id);
        abortGameRef.current("Game Aborted (No Move)", isHumanMatchRef.current);
      }
    }, 300);
    return () => window.clearInterval(id);
  }, [phase, movesSan.length]);

  // Clear inactivity warning immediately when a new move is played
  useEffect(() => {
    setInactivityWarning(null);
  }, [movesSan.length]);

  // Fast-track disconnect detection if a player closes/navigates away during an active 1v1 game
  useEffect(() => {
    if (phase !== "playing" || !isHumanMatch || !roomId || movesSan.length < 2) return;
    const onPageHide = () => {
      if (gameOverLockedRef.current || phaseRef.current !== "playing") return;
      matchmakingProvider.notifyPageLeave(roomId);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [phase, isHumanMatch, roomId, movesSan.length]);

  // High-precision clock loop with 1200ms opponent-flag grace & server verification
  useEffect(() => {
    if (phase !== "playing") return;
    lastTickRef.current = getMonoNow();

    const interval = window.setInterval(() => {
      if (gameOverLockedRef.current) return;
      const now = getMonoNow();
      const dt = Math.max(0, now - lastTickRef.current);
      lastTickRef.current = now;

      // Only start ticking after first move has been made (standard Chess.com rule)
      if (movesCountRef.current === 0) return;

      const myColor = playerColorRef.current;
      const isHuman = isHumanMatchRef.current;
      const rid = roomIdRef.current;
      const turn = chessRef.current.turn();
      const isMyTurn = turn === myColor;
      if (isHuman) {
        matchmakingProvider.setPollingState(
          activeTcRef.current === "1+0" ||
            activeTcRef.current === "2+1" ||
            whiteMsRef.current < 15_000 ||
            blackMsRef.current < 15_000,
          isMyTurn
        );
      }

      if (turn === "w") {
        const next = Math.max(0, whiteMsRef.current - dt);
        whiteMsRef.current = next;
        const nextBucket = getClockDisplayBucket(next);
        if (nextBucket !== lastWhiteBucketRef.current) {
          lastWhiteBucketRef.current = nextBucket;
          emitClocks();
        }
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
        const nextBucket = getClockDisplayBucket(next);
        if (nextBucket !== lastBlackBucketRef.current) {
          lastBlackBucketRef.current = nextBucket;
          emitClocks();
        }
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
        if (!isHuman || !rid) {
          void finishGameRef.current("loss", "Timeout (Flagged)");
          return;
        }
        if (verifyingFlagRef.current || now < nextFlagRetryAtRef.current) return;
        verifyingFlagRef.current = true;
        const expectedPly = movesCountRef.current;
        const oppColor: "w" | "b" = myColor === "w" ? "b" : "w";
        void (async () => {
          try {
            const endRes = await matchmakingProvider.endRoom(
              rid,
              oppColor,
              "Timeout (Flagged)",
              expectedPly
            );
            if (gameOverLockedRef.current || roomIdRef.current !== rid) return;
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
                void finishGameRef.current(out, endRes.endReason || "Game Over", {
                  skipEndRoom: true,
                });
              }
              return;
            }
            if (endRes.rejected) {
              nextFlagRetryAtRef.current = getMonoNow() + 1200;
              if (
                endRes.reason === "CLOCK_REMAINING" &&
                typeof endRes.serverRemainingMs === "number" &&
                endRes.serverRemainingMs > 0
              ) {
                if (myColor === "w") {
                  whiteMsRef.current = endRes.serverRemainingMs;
                  lastWhiteBucketRef.current = getClockDisplayBucket(endRes.serverRemainingMs);
                  emitClocks();
                } else {
                  blackMsRef.current = endRes.serverRemainingMs;
                  lastBlackBucketRef.current = getClockDisplayBucket(endRes.serverRemainingMs);
                  emitClocks();
                }
              }
              return;
            }
            void finishGameRef.current("loss", "Timeout (Flagged)", { skipEndRoom: true });
          } catch {
            nextFlagRetryAtRef.current = getMonoNow() + 1200;
          } finally {
            verifyingFlagRef.current = false;
          }
        })();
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
      if (
        now - oppZeroSinceRef.current < 1200 ||
        verifyingFlagRef.current ||
        now < nextFlagRetryAtRef.current
      ) {
        return;
      }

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
          if (check.networkError) {
            nextFlagRetryAtRef.current = getMonoNow() + 1200;
            return;
          }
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
            nextFlagRetryAtRef.current = getMonoNow() + 1200;
            if (
              endRes.reason === "CLOCK_REMAINING" &&
              typeof endRes.serverRemainingMs === "number" &&
              endRes.serverRemainingMs > 0
            ) {
              if (myColor === "b") {
                whiteMsRef.current = endRes.serverRemainingMs;
                lastWhiteBucketRef.current = getClockDisplayBucket(endRes.serverRemainingMs);
                emitClocks();
              } else {
                blackMsRef.current = endRes.serverRemainingMs;
                lastBlackBucketRef.current = getClockDisplayBucket(endRes.serverRemainingMs);
                emitClocks();
              }
            }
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
        } catch {
          nextFlagRetryAtRef.current = getMonoNow() + 1200;
        } finally {
          verifyingFlagRef.current = false;
        }
      })();
    }, 80);

    return () => {
      window.clearInterval(interval);
      matchmakingProvider.setPollingState(false, false);
    };
  }, [phase]);

  // Enter matchmaking queue
  const startMatchmaking = useCallback(
    async (tcOverride?: QueueTimeControl, zillaIdOverride?: string, nicknameOverride?: string) => {
      if (profile.isBanned) {
        setBannedModalOpen(true);
        return;
      }
      soundEngine.unlock();
      const tc = tcOverride ?? queueTc;
      setQueueTc(tc);
      if (tc !== "any") {
        updateProfile({ preferredTimeControl: tc });
      }

      const prevRid = roomIdRef.current;
      if (
        prevRid &&
        isHumanMatchRef.current &&
        phaseRef.current === "ended" &&
        (rematchStateRef.current === "offered_by_me" || rematchStateRef.current === "offering")
      ) {
        matchmakingProvider.cancelRematch(prevRid, playerId);
      } else if (
        prevRid &&
        isHumanMatchRef.current &&
        phaseRef.current === "ended" &&
        rematchStateRef.current === "offered_by_opponent"
      ) {
        matchmakingProvider.declineRematch(prevRid, playerId);
      }
      setRematchState("idle");
      setRematchCountdownSec(null);
      queueAbortRef.current?.abort();
      if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);

      const ctrl = new AbortController();
      queueAbortRef.current = ctrl;
      cancelAndResetReview();
      setQueueNotice(null);
      setPostGameOpen(false);
      setShareOpen(false);
      setIsQueueSearch(true);
      setPhase("searching");
      setQueueElapsedSec(0);
      setQueueStatus(
        tc === "any"
          ? "Scanning all formats for a rival human..."
          : `Scanning 64 Zillas for a ${tc} rival...`
      );

      const startedAt = getMonoNow();
      queueTimerRef.current = window.setInterval(() => {
        setQueueElapsedSec(Math.floor((getMonoNow() - startedAt) / 1000));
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
              const displayReason =
                out === "loss" && info.reason === "Opponent Abandoned"
                  ? "Abandoned"
                  : info.reason;
              void finishGameRef.current(out, displayReason, { skipEndRoom: true });
            },
            getLocalPly: (rid) =>
              roomIdRef.current === rid ? chessRef.current.history().length : 0,
            onClockSync: (info) => syncClocksFromServerRef.current(info),
            onRoomStatus: (status) => {
              if (roomIdRef.current !== status.roomId || gameOverLockedRef.current) return;
              setOpponentDisconnectSec(status.opponentDisconnectRemSec);
              if (status.inactivityRemSec !== null && status.inactivityColor !== null) {
                setInactivityWarning({
                  sec: status.inactivityRemSec,
                  isMe: status.inactivityColor === playerColorRef.current,
                });
              } else {
                setInactivityWarning(null);
              }
            },
          },
          {
            onlineCount,
            aiRating: profile.aiRating,
            humansOnly: humansOnlyRef.current,
            totalMatches: profile.wins + profile.losses + profile.draws,
          }
        );

        if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);
        setIsQueueSearch(false);
        beginMatch(match);
      } catch (err) {
        if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);
        setIsQueueSearch(false);
        if (!ctrl.signal.aborted) {
          setPhase("idle");
          if (err instanceof MatchmakingUnavailableError) {
            setQueueNotice(err.message);
          }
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
      profile.wins,
      profile.losses,
      profile.draws,
      profile.isBanned,
      onlineCount,
      playerId,
      applyRemoteMove,
      showOpponentReaction,
      finishGame,
      beginMatch,
    ]
  );

  const buildLiveRoomCallbacks = useCallback(
    (extra?: Pick<MatchmakingCallbacks, "onStatus">): MatchmakingCallbacks => ({
      ...(extra ?? {}),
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
        const displayReason =
          out === "loss" && info.reason === "Opponent Abandoned"
            ? "Abandoned"
            : info.reason;
        void finishGameRef.current(out, displayReason, { skipEndRoom: true });
      },
      getLocalPly: (rid) =>
        roomIdRef.current === rid ? chessRef.current.history().length : 0,
      onClockSync: (info) => syncClocksFromServerRef.current(info),
      onRoomStatus: (status) => {
        if (roomIdRef.current !== status.roomId || gameOverLockedRef.current) return;
        setOpponentDisconnectSec(status.opponentDisconnectRemSec);
        if (status.inactivityRemSec !== null && status.inactivityColor !== null) {
          setInactivityWarning({
            sec: status.inactivityRemSec,
            isMe: status.inactivityColor === playerColorRef.current,
          });
        } else {
          setInactivityWarning(null);
        }
      },
    }),
    []
  );

  // Restore an active human 1v1 match seamlessly after a page refresh or brief net drop
  const rejoinMatch = useCallback(
    (snapshot: ActiveRoomSnapshot) => {
      cancelAndResetReview();
      const chess = new Chess();
      const rebuiltFens: string[] = [START_FEN];
      const rebuiltSans: string[] = [];
      const rebuiltMoves: Array<MoveMeta | null> = [null];

      for (const mv of snapshot.moves) {
        try {
          const applied = chess.move({
            from: mv.from as Square,
            to: mv.to as Square,
            promotion: mv.promotion
              ? (mv.promotion as Exclude<PieceSymbol, "k" | "p">)
              : undefined,
          });
          if (!applied) break;
          rebuiltFens.push(chess.fen());
          rebuiltSans.push(applied.san);
          rebuiltMoves.push({
            from: applied.from,
            to: applied.to,
            san: applied.san,
            captured: Boolean(applied.captured),
          });
        } catch {
          break;
        }
      }

      chessRef.current = chess;
      gameOverLockedRef.current = false;
      awaitingTerminalAckRef.current = false;
      setAwaitingTerminalAck(false);
      aiAbortRef.current?.abort();
      aiFirstMoveRoomRef.current = null;
      oppZeroSinceRef.current = null;
      verifyingFlagRef.current = false;
      nextFlagRetryAtRef.current = 0;
      lowTimeSecRef.current = 99;
      if (confirmResignTimerRef.current) {
        window.clearTimeout(confirmResignTimerRef.current);
        confirmResignTimerRef.current = null;
      }
      if (premoveTimerRef.current !== null) {
        window.clearTimeout(premoveTimerRef.current);
        premoveTimerRef.current = null;
      }
      setConfirmResign(false);
      setOpponentDisconnectSec(null);
      setInactivityWarning(null);
      setRematchState("idle");
      setRematchCountdownSec(null);
      rematchStateRef.current = "idle";
      setReportModalOpen(false);
      setReportedRoomId(null);
      matchTabSwitchesRef.current = 0;
      matchBlurMsRef.current = 0;
      blurStartedAtRef.current = null;
      lastBlurCountAtRef.current = 0;
      updatePremoves([]);
      engineController.releaseIdle();

      const nextWhiteMs = Math.max(0, snapshot.whiteMs);
      const nextBlackMs = Math.max(0, snapshot.blackMs);
      roomIdRef.current = snapshot.roomId;
      playerColorRef.current = snapshot.playerColor;
      opponentRef.current = snapshot.opponent;
      isHumanMatchRef.current = true;
      activeMatchModeRef.current = snapshot.matchMode;
      activeTcRef.current = snapshot.timeControl;
      movesCountRef.current = rebuiltSans.length;
      phaseRef.current = "playing";
      whiteMsRef.current = nextWhiteMs;
      blackMsRef.current = nextBlackMs;
      lastWhiteBucketRef.current = getClockDisplayBucket(nextWhiteMs);
      lastBlackBucketRef.current = getClockDisplayBucket(nextBlackMs);
      lastTickRef.current = getMonoNow();
      turnStartedMonoRef.current = getMonoNow();

      matchmakingProvider.setPollingState(
        snapshot.timeControl === "1+0" || snapshot.timeControl === "2+1",
        chess.turn() === snapshot.playerColor
      );

      setSelectorOpen(false);
      setTcPickerOpen(false);
      setFeedbackModalOpen(false);
      setMyGamesAnnouncementOpen(false);
      setPostGameOpen(false);
      setShareOpen(false);

      setRoomId(snapshot.roomId);
      setPlayerColor(snapshot.playerColor);
      setOrientation(snapshot.playerColor);
      setActiveTc(snapshot.timeControl);
      setOpponent(snapshot.opponent);
      setIsHumanMatch(true);
      setFenHistory(rebuiltFens);
      setMovesSan(rebuiltSans);
      setLastMovesHistory(rebuiltMoves);
      setMoveSeq(rebuiltSans.length);
      setKingBadges(null);
      setViewPly(rebuiltSans.length);
      viewPlyRef.current = rebuiltSans.length;
      emitClocks();
      setMatchImpact(null);
      setEndReason("");
      setAiThinking(false);
      setAbortCountdownSec(rebuiltSans.length < 2 ? 15 : null);
      setPlayerReaction(null);
      setOpponentReaction(null);
      setDesktopView("play");
      setMobileTab("arena");
      setPhase("playing");

      showToast("Reconnected to your live match!");
    },
    [cancelAndResetReview, updatePremoves, showToast]
  );

  useEffect(() => {
    if (
      !hydrated ||
      !dbConnected ||
      !playerId ||
      phase !== "idle" ||
      pendingChallenge ||
      profile.isBanned
    ) {
      return;
    }
    if (reconnectCheckedForPlayerRef.current === playerId) return;
    reconnectCheckedForPlayerRef.current = playerId;

    let cancelled = false;
    void matchmakingProvider
      .resumeActiveRoom(playerId, buildLiveRoomCallbacks())
      .then((activeRoom) => {
        if (!activeRoom) return;
        if (cancelled || phaseRef.current !== "idle") {
          return;
        }
        rejoinMatch(activeRoom);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    dbConnected,
    playerId,
    phase,
    pendingChallenge,
    profile.isBanned,
    buildLiveRoomCallbacks,
    rejoinMatch,
  ]);

  const canRematchNow =
    phase === "ended" &&
    isHumanMatch &&
    Boolean(roomId && !roomId.startsWith("ai-") && !roomId.startsWith("friend-")) &&
    Boolean(opponent && !opponent.isAI);

  const handleOfferRematch = useCallback(async () => {
    if (profile.isBanned) {
      setBannedModalOpen(true);
      return;
    }
    const rid = roomIdRef.current;
    const pid = playerIdRef.current;
    if (!rid || !pid || !isHumanMatchRef.current) return;
    if (rematchStateRef.current === "offering" || rematchStateRef.current === "accepted") return;
    setRematchState("offering");
    const res = await matchmakingProvider.offerRematch(rid, pid, buildLiveRoomCallbacks());
    if (roomIdRef.current !== rid || phaseRef.current !== "ended") return;
    if (res.status === "accepted" && res.match) {
      setRematchState("accepted");
      setRematchCountdownSec(null);
      cancelAndResetReview();
      beginMatch(res.match);
    } else if (res.status === "offered") {
      setRematchState("offered_by_me");
      setRematchCountdownSec(30);
    } else if (res.status === "declined") {
      setRematchState("declined");
      setRematchCountdownSec(null);
    } else {
      setRematchState("expired");
      setRematchCountdownSec(null);
    }
  }, [profile.isBanned, buildLiveRoomCallbacks, cancelAndResetReview, beginMatch]);

  const handleCancelRematch = useCallback(() => {
    const rid = roomIdRef.current;
    const pid = playerIdRef.current;
    if (rid && pid) matchmakingProvider.cancelRematch(rid, pid);
    setRematchState("idle");
    setRematchCountdownSec(null);
  }, []);

  const handleDeclineRematch = useCallback(() => {
    const rid = roomIdRef.current;
    const pid = playerIdRef.current;
    if (rid && pid) matchmakingProvider.declineRematch(rid, pid);
    setRematchState("declined");
    setRematchCountdownSec(null);
  }, []);

  const cleanupRematchOnExit = useCallback(() => {
    const rid = roomIdRef.current;
    const pid = playerIdRef.current;
    if (!rid || !pid || !isHumanMatchRef.current) return;
    if (rematchStateRef.current === "offered_by_me" || rematchStateRef.current === "offering") {
      matchmakingProvider.cancelRematch(rid, pid);
    } else if (rematchStateRef.current === "offered_by_opponent") {
      matchmakingProvider.declineRematch(rid, pid);
    }
    setRematchState("idle");
    setRematchCountdownSec(null);
  }, []);

  // Poll rematch status after a human 1v1 game finishes so incoming offers appear instantly
  useEffect(() => {
    if (!canRematchNow || !roomId || !playerId) return;
    if (rematchState === "accepted" || rematchState === "declined" || rematchState === "expired") {
      return;
    }
    let cancelled = false;
    const pollStartedAt = Date.now();
    const timer = window.setInterval(() => {
      if (cancelled) return;
      if (Date.now() - pollStartedAt > 60_000) {
        window.clearInterval(timer);
        return;
      }
      void (async () => {
        const res = await matchmakingProvider.pollRematchStatus(
          roomId,
          playerId,
          buildLiveRoomCallbacks()
        );
        if (cancelled || roomIdRef.current !== roomId || phaseRef.current !== "ended") return;
        if (res.status === "accepted" && res.match) {
          setRematchState("accepted");
          setRematchCountdownSec(null);
          cancelAndResetReview();
          beginMatch(res.match);
        } else if (res.status === "offered_by_opponent") {
          setRematchState((prev) => (prev === "offered_by_opponent" ? prev : "offered_by_opponent"));
        } else if (res.status === "declined") {
          setRematchState("declined");
          setRematchCountdownSec(null);
        } else if (res.status === "idle" && rematchStateRef.current === "offered_by_opponent") {
          setRematchState("idle");
        }
      })();
    }, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [canRematchNow, roomId, playerId, rematchState, buildLiveRoomCallbacks, cancelAndResetReview, beginMatch]);

  // 30-second countdown while waiting for opponent to accept our rematch offer
  useEffect(() => {
    if (rematchState !== "offered_by_me" || !canRematchNow) return;
    const deadline = Date.now() + 30_000;
    setRematchCountdownSec(30);
    const id = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRematchCountdownSec(rem);
      if (rem <= 0) {
        window.clearInterval(id);
        const rid = roomIdRef.current;
        const pid = playerIdRef.current;
        if (rid && pid) matchmakingProvider.cancelRematch(rid, pid);
        setRematchState("expired");
        setRematchCountdownSec(null);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [rematchState, canRematchNow]);

  const cancelMatchmaking = useCallback(() => {
    queueAbortRef.current?.abort();
    if (queueTimerRef.current) window.clearInterval(queueTimerRef.current);
    setIsQueueSearch(false);
    setPhase("idle");
  }, []);

  const handlePlayAiNow = useCallback(() => {
    matchmakingProvider.playAiNow();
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
      if (profile.isBanned) {
        setBannedModalOpen(true);
        return;
      }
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
      cancelAndResetReview();
      setIsQueueSearch(false);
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
          const displayReason =
            out === "loss" && info.reason === "Opponent Abandoned"
              ? "Abandoned"
              : info.reason;
          void finishGameRef.current(out, displayReason, { skipEndRoom: true });
        },
        getLocalPly: (rid) =>
          roomIdRef.current === rid ? chessRef.current.history().length : 0,
        onClockSync: (info) => syncClocksFromServerRef.current(info),
        onRoomStatus: (status) => {
          if (roomIdRef.current !== status.roomId || gameOverLockedRef.current) return;
          setOpponentDisconnectSec(status.opponentDisconnectRemSec);
          if (status.inactivityRemSec !== null && status.inactivityColor !== null) {
            setInactivityWarning({
              sec: status.inactivityRemSec,
              isMe: status.inactivityColor === playerColorRef.current,
            });
          } else {
            setInactivityWarning(null);
          }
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
      profile.isBanned,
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
      if (phaseRef.current !== "playing" || gameOverLockedRef.current || awaitingTerminalAckRef.current) return false;
      const myColor = playerColorRef.current;
      const chess = chessRef.current;
      if (chess.turn() !== myColor) return false;
      if (!isPremove && viewPlyRef.current !== movesCountRef.current) return false;

      if (!isPremove) {
        updatePremoves([]);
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
      viewPlyRef.current = sanList.length;
      setViewPly(sanList.length);

      if (chess.isCheck()) soundEngine.play("check");
      else if (move.promotion) soundEngine.play("promote");
      else if (move.flags.includes("k") || move.flags.includes("q")) soundEngine.play("castle");
      else if (move.captured) soundEngine.play("capture");
      else soundEngine.play("move");

      let terminalResult: {
        outcome: MatchOutcome;
        reason: string;
        winnerColor: "w" | "b" | "d";
      } | null = null;
      if (chess.isGameOver()) {
        if (chess.isCheckmate()) {
          terminalResult = { outcome: "win", reason: "Checkmate", winnerColor: myColor };
        } else if (chess.isStalemate()) {
          terminalResult = { outcome: "draw", reason: "Stalemate", winnerColor: "d" };
        } else if (chess.isThreefoldRepetition()) {
          terminalResult = { outcome: "draw", reason: "Threefold Repetition", winnerColor: "d" };
        } else if (chess.isInsufficientMaterial()) {
          terminalResult = { outcome: "draw", reason: "Insufficient Material", winnerColor: "d" };
        } else if (chess.isDraw()) {
          terminalResult = { outcome: "draw", reason: "50-Move Rule Draw", winnerColor: "d" };
        }
      }

      const isHuman = isHumanMatchRef.current;
      const rid = roomIdRef.current;
      const clientThinkMs = Math.max(0, Math.round(getMonoNow() - turnStartedMonoRef.current));
      if (!terminalResult && sanList.length >= 2) {
        const incMs = TIME_CONTROLS[activeTcRef.current].incrementMs;
        if (incMs > 0) {
          if (myColor === "w") {
            const updated = whiteMsRef.current + incMs;
            whiteMsRef.current = updated;
            lastWhiteBucketRef.current = getClockDisplayBucket(updated);
            emitClocks();
          } else {
            const updated = blackMsRef.current + incMs;
            blackMsRef.current = updated;
            lastBlackBucketRef.current = getClockDisplayBucket(updated);
            emitClocks();
          }
        }
      }
      if (isHuman && rid) {
        const ongoingBlurMs =
          blurStartedAtRef.current !== null
            ? Math.max(0, Date.now() - blurStartedAtRef.current)
            : 0;
        const movePayload = {
          roomId: rid,
          index: sanList.length - 1,
          from: move.from,
          to: move.to,
          promotion: move.promotion,
          clockRemainingMs: myColor === "w" ? whiteMsRef.current : blackMsRef.current,
          clientThinkMs,
          tabSwitches: matchTabSwitchesRef.current,
          blurMs: matchBlurMsRef.current + ongoingBlurMs,
          endGame: terminalResult
            ? {
                winnerColor: terminalResult.winnerColor,
                reason: terminalResult.reason,
              }
            : undefined,
        };
        if (terminalResult) {
          awaitingTerminalAckRef.current = true;
          setAwaitingTerminalAck(true);
          const pendingTerminal = terminalResult;
          const undoOptimisticMove = () => {
            try {
              chessRef.current.undo();
            } catch {
              // ignore
            }
            const revertedSan = chessRef.current.history();
            movesCountRef.current = revertedSan.length;
            setFenHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
            setLastMovesHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
            setMovesSan(revertedSan);
            setViewPly(revertedSan.length);
            setMoveSeq((s) => s + 1);
          };
          void matchmakingProvider.sendMoveAndAwaitAck(movePayload, 4500).then((ack) => {
            awaitingTerminalAckRef.current = false;
            setAwaitingTerminalAck(false);
            if (roomIdRef.current !== rid || gameOverLockedRef.current) return;
            if (ack.flagged) {
              undoOptimisticMove();
              if (!gameOverLockedRef.current) {
                void finishGameRef.current("loss", ack.endReason || "Timeout (Flagged)", {
                  skipEndRoom: true,
                });
              }
              return;
            }
            if (ack.illegal) {
              undoOptimisticMove();
              return;
            }
            if (ack.ok && ack.winnerColor) {
              const serverOut: MatchOutcome =
                ack.winnerColor === "d"
                  ? "draw"
                  : ack.winnerColor === playerColorRef.current
                    ? "win"
                    : "loss";
              void finishGameRef.current(serverOut, ack.endReason || pendingTerminal.reason, {
                skipEndRoom: true,
              });
              return;
            }
            void finishGameRef.current(pendingTerminal.outcome, pendingTerminal.reason, {
              skipEndRoom: true,
            });
          });
          return true;
        }
        matchmakingProvider.sendMove(movePayload);
        matchmakingProvider.setPollingState(
          activeTcRef.current === "1+0" ||
            activeTcRef.current === "2+1" ||
            whiteMsRef.current < 15_000 ||
            blackMsRef.current < 15_000,
          false
        );
      }

      if (terminalResult) {
        void finishGameRef.current(terminalResult.outcome, terminalResult.reason, {
          skipEndRoom: isHuman && Boolean(rid),
        });
        return true;
      }

      // Schedule smart situational AI reply
      if (opponentRef.current?.isAI) {
        window.setTimeout(() => {
          void requestAIMove();
        }, 16);
      }

      return true;
    },
    [updatePremoves, requestAIMove, emitClocks]
  );

  const handleOpenManualFeedback = useCallback(() => {
    setFeedbackSource("corner_button");
    setFeedbackModalOpen(true);
  }, []);
  const handleCloseFeedback = useCallback(() => {
    setFeedbackModalOpen(false);
  }, []);
  const handleFeedbackSubmitted = useCallback(() => {
    setFeedbackClientState(recordFeedbackSubmitted());
  }, []);

  useEffect(() => {
    handlePlayerMoveRef.current = handlePlayerMove;
  }, [handlePlayerMove]);

  const executeQueuedPremove = useCallback(() => {
    const queue = premovesRef.current;
    if (queue.length === 0) return;
    if (
      gameOverLockedRef.current ||
      phaseRef.current !== "playing" ||
      chessRef.current.isGameOver() ||
      chessRef.current.turn() !== playerColorRef.current
    ) {
      updatePremoves([]);
      return;
    }
    const [first, ...rest] = queue;
    updatePremoves(rest);
    if (premoveTimerRef.current !== null) {
      window.clearTimeout(premoveTimerRef.current);
      premoveTimerRef.current = null;
    }
    premoveTimerRef.current = window.setTimeout(() => {
      premoveTimerRef.current = null;
      if (
        gameOverLockedRef.current ||
        phaseRef.current !== "playing" ||
        chessRef.current.turn() !== playerColorRef.current
      ) {
        return;
      }
      const ok = handlePlayerMoveRef.current(first.from, first.to, first.promotion ?? "q", true);
      if (!ok) {
        // Cancel remaining chain if a queued premove became illegal
        updatePremoves([]);
      }
    }, 16);
  }, [updatePremoves]);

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
        const currentRid = roomIdRef.current;
        window.setTimeout(() => {
          if (gameOverLockedRef.current || roomIdRef.current !== currentRid) return;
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
      if (profile.isBanned) {
        setBannedModalOpen(true);
        return;
      }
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
      cancelAndResetReview();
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
              const displayReason =
                out === "loss" && info.reason === "Opponent Abandoned"
                  ? "Abandoned"
                  : info.reason;
              void finishGameRef.current(out, displayReason, { skipEndRoom: true });
            },
            getLocalPly: (rid) =>
              roomIdRef.current === rid ? chessRef.current.history().length : 0,
            onClockSync: (info) => syncClocksFromServerRef.current(info),
            onRoomStatus: (status) => {
              if (roomIdRef.current !== status.roomId || gameOverLockedRef.current) return;
              setOpponentDisconnectSec(status.opponentDisconnectRemSec);
              if (status.inactivityRemSec !== null && status.inactivityColor !== null) {
                setInactivityWarning({
                  sec: status.inactivityRemSec,
                  isMe: status.inactivityColor === playerColorRef.current,
                });
              } else {
                setInactivityWarning(null);
              }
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

  const handlePlayClick = useCallback(() => {
    if (profile.isBanned) {
      setBannedModalOpen(true);
      return;
    }
    if (phase === "searching") return;
    if (selectedTc) {
      void startMatchmaking(selectedTc);
    } else {
      pendingLaunchRef.current = null;
      setTcPickerOpen(true);
    }
  }, [profile.isBanned, phase, selectedTc, startMatchmaking]);

  const handleSelectTimeControlFromModal = useCallback(
    (tc: QueueTimeControl) => {
      setTcPickerOpen(false);
      setSelectedTc(tc);
      const pending = pendingLaunchRef.current;
      pendingLaunchRef.current = null;
      void startMatchmaking(tc, pending?.zillaId, pending?.nickname);
    },
    [startMatchmaking]
  );

  const handleCopyChallenge = useCallback(() => {
    createAndWaitForFriend(
      selectedTc && selectedTc !== "any" ? selectedTc : profile.preferredTimeControl
    );
  }, [createAndWaitForFriend, selectedTc, profile.preferredTimeControl]);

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
      if (
        selectorOpen ||
        postGameOpen ||
        shareOpen ||
        tcPickerOpen ||
        feedbackModalOpen ||
        resolvedModalOpen ||
        authModalOpen ||
        challengeModalOpen ||
        myGamesAnnouncementOpen ||
        bannedModalOpen
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        if (movesSan.length > 0) e.preventDefault();
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === "ArrowRight") {
        if (movesSan.length > 0) e.preventDefault();
        setViewPly((p) => Math.min(movesSan.length, p + 1));
      } else if (e.key === "Escape" && premovesRef.current.length > 0) {
        clearPremoves();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    movesSan.length,
    selectorOpen,
    postGameOpen,
    shareOpen,
    tcPickerOpen,
    feedbackModalOpen,
    resolvedModalOpen,
    authModalOpen,
    challengeModalOpen,
    myGamesAnnouncementOpen,
    bannedModalOpen,
    clearPremoves,
  ]);

  // Auto-open BannedAppealModal once per visit for banned players, and notify on unban
  useEffect(() => {
    if (!hydrated) return;
    if (profile.isBanned) {
      wasBannedRef.current = true;
      if (!bannedAutoShownRef.current) {
        bannedAutoShownRef.current = true;
        setBannedModalOpen(true);
      }
    } else if (wasBannedRef.current) {
      wasBannedRef.current = false;
      bannedAutoShownRef.current = false;
      setBannedModalOpen(false);
      showToast("Your account has been unbanned! You can play again.");
    }
  }, [hydrated, profile.isBanned, showToast]);

  // Fetch unseen resolved feedback items once per player session
  useEffect(() => {
    if (!hydrated || !profile.onboarded || !playerId) return;
    if (checkedResolvedForPlayerRef.current === playerId) return;
    checkedResolvedForPlayerRef.current = playerId;

    let cancelled = false;
    fetch(`/api/feedback?playerId=${encodeURIComponent(playerId)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; resolvedItems?: ResolvedFeedbackItem[] } | null) => {
        if (cancelled || !data?.ok || !Array.isArray(data.resolvedItems)) return;
        const seenLocally = getLocallySeenResolvedIds();
        const unseen = data.resolvedItems.filter((item) => !seenLocally.has(item.id));
        if (unseen.length > 0) {
          setPendingResolvedItems(unseen);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [hydrated, profile.onboarded, playerId]);

  // Show celebratory "Your feedback was resolved!" modal calmly on lobby return
  useEffect(() => {
    if (
      !hydrated ||
      !profile.onboarded ||
      updateAvailable ||
      phase !== "idle" ||
      desktopView !== "play" ||
      mobileTab !== "arena" ||
      selectorOpen ||
      authModalOpen ||
      tcPickerOpen ||
      challengeModalOpen ||
      postGameOpen ||
      shareOpen ||
      pendingChallenge ||
      feedbackModalOpen ||
      resolvedModalOpen ||
      pendingResolvedItems.length === 0
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      setResolvedModalOpen(true);
    }, 700);

    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    profile.onboarded,
    updateAvailable,
    phase,
    desktopView,
    mobileTab,
    selectorOpen,
    authModalOpen,
    tcPickerOpen,
    challengeModalOpen,
    postGameOpen,
    shareOpen,
    pendingChallenge,
    feedbackModalOpen,
    resolvedModalOpen,
    pendingResolvedItems.length,
  ]);

  const handleAcknowledgeResolved = useCallback(
    (openFeedbackAfter = false) => {
      const ids = pendingResolvedItems.map((i) => i.id);
      if (ids.length > 0) {
        markLocallySeenResolvedIds(ids);
        void fetch("/api/feedback", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playerId, ackResolvedIds: ids }),
        }).catch(() => {});
      }
      setResolvedModalOpen(false);
      setPendingResolvedItems([]);
      if (openFeedbackAfter) {
        setFeedbackSource("corner_button");
        setFeedbackModalOpen(true);
      }
    },
    [pendingResolvedItems, playerId]
  );

  // One-time post-first-match feedback prompt when player returns calmly to the lobby
  useEffect(() => {
    if (
      !hydrated ||
      !profile.onboarded ||
      updateAvailable ||
      phase !== "idle" ||
      desktopView !== "play" ||
      mobileTab !== "arena" ||
      selectorOpen ||
      authModalOpen ||
      tcPickerOpen ||
      challengeModalOpen ||
      postGameOpen ||
      shareOpen ||
      pendingChallenge ||
      feedbackModalOpen ||
      resolvedModalOpen ||
      feedbackClientState.matchesSinceFeature < 1 ||
      feedbackClientState.promptShown ||
      profile.feedbackPromptSeen ||
      autoFeedbackScheduledRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      autoFeedbackScheduledRef.current = true;
      setFeedbackClientState(markFeedbackPromptShown());
      void fetch("/api/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId }),
      }).catch(() => {});
      setFeedbackSource("auto_prompt");
      setFeedbackModalOpen(true);
    }, 650);

    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    profile.onboarded,
    profile.feedbackPromptSeen,
    updateAvailable,
    phase,
    desktopView,
    mobileTab,
    selectorOpen,
    authModalOpen,
    tcPickerOpen,
    challengeModalOpen,
    postGameOpen,
    shareOpen,
    pendingChallenge,
    feedbackModalOpen,
    resolvedModalOpen,
    feedbackClientState.matchesSinceFeature,
    feedbackClientState.promptShown,
    playerId,
  ]);

  // Redirect guests cleanly if they sign out while viewing the account-only My Games room
  useEffect(() => {
    if (!profile.isRegistered && desktopView === "history") {
      setDesktopView("play");
    }
    if (!profile.isRegistered && mobileTab === "history") {
      setMobileTab("arena");
    }
  }, [profile.isRegistered, desktopView, mobileTab]);

  // One-time announcement popup for the new My Games & Stockfish 19 Analysis Room
  useEffect(() => {
    if (
      !hydrated ||
      !profile.onboarded ||
      updateAvailable ||
      phase !== "idle" ||
      desktopView !== "play" ||
      mobileTab !== "arena" ||
      selectorOpen ||
      authModalOpen ||
      tcPickerOpen ||
      challengeModalOpen ||
      postGameOpen ||
      shareOpen ||
      pendingChallenge ||
      feedbackModalOpen ||
      resolvedModalOpen ||
      pendingResolvedItems.length > 0 ||
      myGamesAnnouncementOpen ||
      myGamesAnnouncementScheduledRef.current
    ) {
      return;
    }
    if (hasSeenMyGamesAnnouncement()) {
      myGamesAnnouncementScheduledRef.current = true;
      return;
    }

    const timer = window.setTimeout(() => {
      myGamesAnnouncementScheduledRef.current = true;
      setMyGamesAnnouncementOpen(true);
    }, 850);

    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    profile.onboarded,
    updateAvailable,
    phase,
    desktopView,
    mobileTab,
    selectorOpen,
    authModalOpen,
    tcPickerOpen,
    challengeModalOpen,
    postGameOpen,
    shareOpen,
    pendingChallenge,
    feedbackModalOpen,
    resolvedModalOpen,
    pendingResolvedItems.length,
    myGamesAnnouncementOpen,
  ]);

  const handleCloseMyGamesAnnouncement = useCallback(() => {
    markMyGamesAnnouncementSeen();
    setMyGamesAnnouncementOpen(false);
  }, []);

  const handleOpenMyGamesFromAnnouncement = useCallback(() => {
    markMyGamesAnnouncementSeen();
    setMyGamesAnnouncementOpen(false);
    setDesktopView("history");
    setMobileTab("history");
  }, []);

  const handleAuthFromAnnouncement = useCallback((tab: "signup" | "login") => {
    markMyGamesAnnouncementSeen();
    setMyGamesAnnouncementOpen(false);
    setAuthInitialTab(tab);
    setAuthModalOpen(true);
  }, []);

  // Silently reload to pick up newly deployed frontend builds ONLY when calm in the lobby
  useEffect(() => {
    if (
      !hydrated ||
      !updateAvailable ||
      phase !== "idle" ||
      selectorOpen ||
      authModalOpen ||
      tcPickerOpen ||
      challengeModalOpen ||
      postGameOpen ||
      shareOpen ||
      pendingChallenge ||
      feedbackModalOpen ||
      resolvedModalOpen ||
      myGamesAnnouncementOpen
    ) {
      return;
    }
    applyPendingUpdate();
  }, [
    hydrated,
    updateAvailable,
    phase,
    selectorOpen,
    authModalOpen,
    tcPickerOpen,
    challengeModalOpen,
    postGameOpen,
    shareOpen,
    pendingChallenge,
    feedbackModalOpen,
    resolvedModalOpen,
    myGamesAnnouncementOpen,
    applyPendingUpdate,
  ]);

  const handleStartGameReview = useCallback(async () => {
    if (movesSan.length < 4) return;
    setPostGameOpen(false);
    setDesktopView("play");
    setMobileTab("arena");
    setReviewActive(true);

    if (reviewReport && reviewReport.moves.length === movesSan.length) {
      return;
    }

    if (reviewAbortRef.current) {
      reviewAbortRef.current.abort();
    }
    const ctrl = new AbortController();
    reviewAbortRef.current = ctrl;
    setReviewLoading(true);
    setReviewReport(null);
    setReviewProgress({ completed: 0, total: movesSan.length, partialEvals: [] });
    setViewPly(movesSan.length);

    try {
      const oppElo = opponent?.elo ?? 1200;
      const whiteElo = playerColor === "w" ? profile.personalElo : oppElo;
      const blackElo = playerColor === "b" ? profile.personalElo : oppElo;
      const winnerColor: "w" | "b" | "d" | null =
        matchImpact?.outcome === "draw"
          ? "d"
          : matchImpact?.outcome === "win"
            ? playerColor
            : matchImpact?.outcome === "loss"
              ? playerColor === "w" ? "b" : "w"
              : null;
      const report = await analyzeGame({
        fenHistory,
        movesSan,
        lastMovesHistory,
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
          source: "post_game",
          externalPlatform: "dabaru",
          playerId,
          playerName: profile.nickname,
          zillaId: profile.zillaId,
          isRegistered: Boolean(profile.isRegistered),
          roomId: roomIdRef.current ?? null,
          timeControl: activeTcRef.current,
          movesCount: movesSan.length,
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
  }, [
    fenHistory,
    movesSan,
    lastMovesHistory,
    reviewReport,
    playerColor,
    playerId,
    profile.nickname,
    profile.zillaId,
    profile.isRegistered,
    profile.personalElo,
    opponent?.elo,
    matchImpact?.outcome,
  ]);

  // Derived view state
  const displayFen = fenHistory[viewPly] ?? START_FEN;
  const displayLastMove = lastMovesHistory[viewPly] ?? null;
  const isAtLivePly = viewPly === movesSan.length;
  const currentTurn: Color =
    (fenHistory[fenHistory.length - 1] ?? START_FEN).split(" ")[1] === "b" ? "b" : "w";
  const canMoveNow =
    phase === "playing" && isAtLivePly && !awaitingTerminalAck && currentTurn === playerColor;
  const captured = useMemo(() => computeCapturedMaterial(displayFen), [displayFen]);

  // Active Game Review overlays
  const showReviewMode = phase === "ended" && reviewActive;
  const currentReviewEval = showReviewMode
    ? (reviewReport?.evalsByPly[viewPly] ??
        reviewProgress.partialEvals[viewPly] ??
        reviewProgress.partialEvals[reviewProgress.partialEvals.length - 1] ?? {
          whiteCp: 20,
          whiteMate: null,
          whiteWinPct: 51.8,
        })
    : null;
  const currentAnalyzedMove =
    showReviewMode && reviewReport && viewPly > 0 ? reviewReport.moves[viewPly - 1] ?? null : null;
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

  const topColor: Color = orientation === "w" ? "b" : "w";
  const bottomColor: Color = orientation === "w" ? "w" : "b";

  const isBottomPlayer = bottomColor === playerColor;
  const topIsActive = phase === "playing" && currentTurn === topColor && movesSan.length > 0;
  const bottomIsActive = phase === "playing" && currentTurn === bottomColor && movesSan.length > 0;

  const getSideProps = (side: "top" | "bottom") => {
    const color = side === "top" ? topColor : bottomColor;
    const isMe = (side === "bottom") === isBottomPlayer;
    const matAdv = color === "w" ? captured.whiteAdvantage : -captured.whiteAdvantage;
    const caps = color === "w" ? captured.byWhite : captured.byBlack;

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
        clockStore: clockStoreRef.current,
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
      clockStore: clockStoreRef.current,
      isActiveTurn: side === "top" ? topIsActive : bottomIsActive,
      isThinking: aiThinking && phase === "playing",
      isAI: Boolean(opp?.isAI),
      reaction: opponentReaction,
      position: side,
    };
  };

  const isPlaying = phase === "playing";
  const showClocks = phase === "playing" || phase === "ended";
  const boardMaxWidthClass = isPlaying
    ? "max-w-[min(100vw,640px)] lg:max-w-[min(600px,calc(100dvh-210px))]"
    : "max-w-[min(100vw,560px)] lg:max-w-[min(600px,calc(100dvh-132px))]";

  const bestWaitingTc = useMemo<{ tc: QueueTimeControl; count: number } | null>(() => {
    if (selectedTc && selectedTc !== "any" && (queueActivity[selectedTc]?.waiting ?? 0) > 0) {
      return { tc: selectedTc, count: queueActivity[selectedTc].waiting };
    }
    let best: { tc: QueueTimeControl; count: number } | null = null;
    for (const tc of TIME_CONTROL_IDS) {
      const count = queueActivity[tc]?.waiting ?? 0;
      if (count > 0 && (!best || count > best.count)) {
        best = { tc, count };
      }
    }
    if (!best && anyWaitingCount > 0) {
      return { tc: "any", count: anyWaitingCount };
    }
    return best;
  }, [queueActivity, selectedTc, anyWaitingCount]);

  const otherWaitingTc = useMemo(() => {
    if (phase !== "searching" || queueTc === "any") return null;
    let best: { tc: TimeControlId; count: number } | null = null;
    for (const tc of TIME_CONTROL_IDS) {
      if (tc === queueTc) continue;
      const count = queueActivity[tc]?.waiting ?? 0;
      if (count > 0 && (!best || count > best.count)) {
        best = { tc, count };
      }
    }
    return best;
  }, [phase, queueActivity, queueTc]);

  const renderWaitingRivalBanner = () => {
    if (!bestWaitingTc || phase !== "idle") return null;
    const waitLabel =
      bestWaitingTc.tc === "any" ? "Any Format" : TIME_CONTROLS[bestWaitingTc.tc].shortLabel;
    return (
      <button
        type="button"
        onClick={() => {
          setSelectedTc(bestWaitingTc.tc);
          void startMatchmaking(bestWaitingTc.tc);
        }}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#22C55E]/12 hover:bg-[#22C55E]/18 border border-[#22C55E]/35 transition-colors cursor-pointer"
      >
        <span className="inline-flex items-center gap-2 min-w-0 text-xs font-semibold text-[#DCFCE7]">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-70" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E]" />
          </span>
          <span className="truncate">
            {bestWaitingTc.count} {bestWaitingTc.count === 1 ? "rival" : "rivals"} waiting in{" "}
            {waitLabel}
          </span>
        </span>
        <span className="text-xs font-bold text-[#4ADE80] shrink-0 whitespace-nowrap">
          Join →
        </span>
      </button>
    );
  };

  const renderTimeControlHeader = () => (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9096A2]">
        Time Control
      </span>
      {selectedTc ? (
        <span className="text-[11px] font-semibold text-[#4ADE80]">
          Selected: {selectedTc === "any" ? "Any Format" : TIME_CONTROLS[selectedTc].shortLabel}
        </span>
      ) : (
        <span className="text-[10px] font-medium text-[#6B7280]">
          Optional · Pick or press Play
        </span>
      )}
    </div>
  );

  const renderTimeControlGrid = () => {
    const modeAccent: Record<
      TimeControlId,
      { iconWrap: string; iconColor: string; activeBox: string; activeText: string; checkBg: string }
    > = {
      "1+0": {
        iconWrap: "bg-[#F5B731]/14 border-[#F5B731]/30",
        iconColor: "text-[#F5B731]",
        activeBox: "bg-[#F5B731]/14 border-[#F5B731]",
        activeText: "text-[#F5D07A]",
        checkBg: "bg-[#F5B731] text-[#111215]",
      },
      "2+1": {
        iconWrap: "bg-[#FB923C]/14 border-[#FB923C]/30",
        iconColor: "text-[#FB923C]",
        activeBox: "bg-[#FB923C]/14 border-[#FB923C]",
        activeText: "text-[#FDBA74]",
        checkBg: "bg-[#FB923C] text-[#111215]",
      },
      "3+0": {
        iconWrap: "bg-[#22C55E]/14 border-[#22C55E]/30",
        iconColor: "text-[#22C55E]",
        activeBox: "bg-[#22C55E]/14 border-[#22C55E]",
        activeText: "text-[#4ADE80]",
        checkBg: "bg-[#22C55E] text-[#062010]",
      },
      "3+2": {
        iconWrap: "bg-[#A3E635]/14 border-[#A3E635]/30",
        iconColor: "text-[#A3E635]",
        activeBox: "bg-[#A3E635]/14 border-[#A3E635]",
        activeText: "text-[#BEF264]",
        checkBg: "bg-[#A3E635] text-[#0F1F05]",
      },
      "5+0": {
        iconWrap: "bg-[#2DD4BF]/14 border-[#2DD4BF]/30",
        iconColor: "text-[#2DD4BF]",
        activeBox: "bg-[#2DD4BF]/14 border-[#2DD4BF]",
        activeText: "text-[#5EEAD4]",
        checkBg: "bg-[#2DD4BF] text-[#042F2E]",
      },
      "10+0": {
        iconWrap: "bg-[#38BDF8]/14 border-[#38BDF8]/30",
        iconColor: "text-[#38BDF8]",
        activeBox: "bg-[#38BDF8]/14 border-[#38BDF8]",
        activeText: "text-[#7DD3FC]",
        checkBg: "bg-[#38BDF8] text-[#082F49]",
      },
    };

    const anySelected = selectedTc === "any";
    return (
      <div className="space-y-2.5 pt-2">
        <div className="grid grid-cols-2 gap-x-2 gap-y-3.5">
        {TIME_CONTROL_IDS.map((id) => {
          const cfg = TIME_CONTROLS[id];
          const active = selectedTc === id;
          const accent = modeAccent[id];
          const tcAct = queueActivity[id];
          const hasWaiting = tcAct.waiting > 0;
          const hasPlaying = tcAct.playing > 0;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setSelectedTc((prev) => (prev === id ? null : id))}
              className={`relative px-2.5 sm:px-3 pt-3 pb-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 sm:gap-2.5 min-w-0 ${
                active
                  ? `${accent.activeBox} text-white`
                  : hasWaiting
                    ? "bg-[#22252B] border-[#22C55E]/45 text-[#E5E7EB] hover:border-[#22C55E]/75 hover:bg-[#272B33]"
                    : "bg-[#22252B] border-white/[0.08] text-[#E5E7EB] hover:border-white/[0.18] hover:bg-[#272B33]"
              }`}
            >
              {(hasWaiting || hasPlaying) && (
                <span className="pointer-events-none absolute -top-2.5 right-2 flex items-center gap-1 max-w-[calc(100%-16px)]">
                  {hasWaiting && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full bg-[#13291E] border border-[#22C55E]/50 text-[#4ADE80] text-[9px] font-bold leading-none shadow-sm tabular-nums whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                      {tcAct.waiting} waiting
                    </span>
                  )}
                  {hasPlaying && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full bg-[#1E2127] border border-white/[0.14] text-[#D1D5DB] text-[9px] font-semibold leading-none shadow-sm tabular-nums whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#9096A2] shrink-0" />
                      {tcAct.playing} live
                    </span>
                  )}
                </span>
              )}
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${accent.iconWrap}`}
              >
                {id === "1+0" || id === "2+1" ? (
                  <Zap className={`w-4 h-4 ${accent.iconColor}`} />
                ) : id === "3+0" || id === "3+2" ? (
                  <Flame className={`w-4 h-4 ${accent.iconColor}`} />
                ) : id === "5+0" ? (
                  <Clock className={`w-4 h-4 ${accent.iconColor}`} />
                ) : (
                  <Timer className={`w-4 h-4 ${accent.iconColor}`} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-sm font-bold leading-tight text-white whitespace-nowrap">
                  {cfg.shortLabel}
                </div>
                <div
                  className={`text-[10.5px] font-medium mt-0.5 leading-tight truncate ${
                    active ? accent.activeText : "text-[#9096A2]"
                  }`}
                >
                  {cfg.modeName} · {cfg.label}
                </div>
              </div>
              {active && (
                <span
                  className={`w-4.5 h-4.5 rounded-full flex items-center justify-center shrink-0 ${accent.checkBg}`}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </button>
          );
        })}
        </div>
        <button
          type="button"
          aria-pressed={anySelected}
          onClick={() => setSelectedTc((prev) => (prev === "any" ? null : "any"))}
          className={`w-full px-3 py-2 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
            anySelected
              ? "bg-[#22C55E]/14 border-[#22C55E] text-white"
              : totalWaitingRivals > 0
                ? "bg-[#22252B] border-[#22C55E]/45 text-[#E5E7EB] hover:border-[#22C55E]/75 hover:bg-[#272B33]"
                : "bg-[#22252B] border-white/[0.08] text-[#E5E7EB] hover:border-white/[0.18] hover:bg-[#272B33]"
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Shuffle className="w-3.5 h-3.5 text-[#4ADE80] shrink-0" />
            <span className="text-xs font-bold text-white whitespace-nowrap">Any Format</span>
            <span
              className={`text-[10.5px] truncate ${
                anySelected ? "text-[#86EFAC]" : "text-[#9096A2]"
              }`}
            >
              · Fastest human match
            </span>
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            {totalWaitingRivals > 0 && !anySelected && (
              <span className="inline-flex items-center gap-1 px-1.5 py-[3px] rounded-full bg-[#13291E] border border-[#22C55E]/50 text-[#4ADE80] text-[9px] font-bold leading-none tabular-nums whitespace-nowrap">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                {totalWaitingRivals} waiting
              </span>
            )}
            {anySelected && (
              <span className="w-4.5 h-4.5 rounded-full bg-[#22C55E] text-[#062010] flex items-center justify-center shrink-0">
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
            )}
          </span>
        </button>
      </div>
    );
  };

  const renderHumansOnlyToggle = () => (
    <div
      className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border transition-colors ${
        humansOnly
          ? "bg-[#22C55E]/[0.08] border-[#22C55E]/35"
          : "bg-[#131518] border-white/[0.06]"
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Users
          className={`w-3.5 h-3.5 shrink-0 ${
            humansOnly ? "text-[#4ADE80]" : "text-[#9096A2]"
          }`}
        />
        <span className="text-xs font-semibold text-[#F5F6F8] whitespace-nowrap">
          Wait for Human
        </span>
        <span
          className={`text-[11px] truncate ${
            humansOnly ? "text-[#4ADE80] font-medium" : "text-[#9096A2]"
          }`}
        >
          {humansOnly ? "· No auto-AI" : "· Auto-AI if empty"}
        </span>
      </div>
      <button
        type="button"
        role="switch"
        disabled={phase === "searching"}
        aria-checked={humansOnly}
        aria-label="Toggle wait for human matchmaking"
        onClick={() => handleToggleHumansOnly(!humansOnly)}
        className={`relative w-10 h-5.5 rounded-full border transition-colors shrink-0 ${
          phase === "searching" ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
        } ${
          humansOnly
            ? "bg-[#22C55E] border-[#4ADE80]/60"
            : "bg-[#22252B] border-white/[0.14]"
        }`}
      >
        <span
          className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-150 ${
            humansOnly ? "left-[20px]" : "left-0.5"
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh flex flex-col bg-[#111215] text-[#F5F6F8]">
      {/* Slim Calm Sticky Header (Brand | 3 Desktop Tabs | Single Profile Chip + Account + Sound) */}
      <header className="sticky top-0 z-30 bg-[#191B1F]/95 backdrop-blur border-b border-white/[0.08] h-12 sm:h-14 px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
        {/* Brand (click returns to Play view) */}
        <button
          type="button"
          onClick={() => {
            if (phase === "ended") {
              cancelAndResetReview();
              setSelectedTc(null);
              setPhase("idle");
            }
            setDesktopView("play");
            setMobileTab("arena");
          }}
          className="flex items-center gap-2 min-w-0 cursor-pointer shrink-0"
        >
          <div className="w-7 h-7 rounded-lg bg-[#22C55E] text-[#062010] flex items-center justify-center shrink-0">
            <Swords className="w-4 h-4" />
          </div>
          <div className="flex items-baseline gap-1.5 leading-none min-w-0">
            <span className="font-display font-bold text-base sm:text-lg tracking-wide text-white">
              Dabaru
            </span>
            <span className="hidden min-[400px]:inline font-bangla text-xs font-medium text-[#9096A2]">
              দাবারু
            </span>
          </div>
        </button>

        {/* Center: Desktop Navigation (My Games shown only for signed-in accounts) */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-1">
          {(
            [
              { id: "play" as const, label: "Play", isNew: false },
              ...(profile.isRegistered
                ? [{ id: "history" as const, label: "My Games", isNew: true }]
                : []),
              { id: "map" as const, label: "64-Zilla Map", isNew: false },
              { id: "leaderboard" as const, label: "Rankings", isNew: false },
            ] as const
          ).map((item) => {
            const active = desktopView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setDesktopView(item.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? "bg-[#22C55E]/14 text-[#4ADE80]"
                    : "text-[#9096A2] hover:text-white hover:bg-white/[0.04]"
                }`}
              >
                <span>{item.label}</span>
                {item.isNew && !active && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] animate-pulse shrink-0" />
                )}
              </button>
            );
          })}
          <Link
            href="/analyze"
            className="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 text-[#9096A2] hover:text-[#4ADE80] hover:bg-[#22C55E]/[0.08]"
          >
            <Microscope className="w-3.5 h-3.5" />
            <span>Analyze PGN</span>
          </Link>
        </nav>

        {/* Right: Compact 3-Control Cluster (+ mobile Feedback trigger) */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Unified Profile / Zilla Pill */}
          <button
            type="button"
            onClick={() => setSelectorOpen(true)}
            className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-full bg-[#22252B] hover:bg-[#2A2E36] border border-white/[0.08] transition-colors cursor-pointer"
            title={
              !profile.onboarded
                ? "Choose Your Home Zilla"
                : (profile.zillaChangesUsed ?? 0) >= 1
                  ? "Your Locked Home Zilla & Settings"
                  : "Profile & Settings (1 free Zilla change left)"
            }
          >
            <span className="w-2 h-2 rounded-full bg-[#F5B731] shrink-0" />
            <span className="text-xs font-semibold text-white max-w-[64px] min-[400px]:max-w-[84px] sm:max-w-[110px] truncate">
              {playerZilla.name}
            </span>
            <span className="font-mono text-[11px] font-bold text-[#F5B731]">
              #{playerZilla.rank}
            </span>
            <span className="hidden sm:inline font-mono text-xs text-[#9096A2] pl-1.5 border-l border-white/[0.1]">
              {profile.personalElo}
            </span>
            {profile.winStreak >= 2 && (
              <span className="inline-flex items-center text-[#F5B731] text-[10px] font-bold">
                <Flame className="w-3 h-3 fill-[#F5B731]" />
                {profile.winStreak}
              </span>
            )}
          </button>

          {/* Subtle Account Trigger */}
          <button
            type="button"
            onClick={() => {
              setAuthInitialTab(profile.isRegistered ? "login" : "signup");
              setAuthModalOpen(true);
            }}
            className={`flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
              profile.isRegistered
                ? "bg-[#22C55E]/12 border-[#22C55E]/30 text-[#4ADE80] hover:bg-[#22C55E]/20"
                : "border-transparent text-[#9096A2] hover:text-white hover:bg-white/[0.06]"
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
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Sign in</span>
              </>
            )}
          </button>

          {/* Mobile Feedback Icon Trigger (hidden while in-game) */}
          {!isPlaying && (
            <div className="relative lg:hidden">
              <button
                ref={mobileFeedbackBtnRef}
                type="button"
                onClick={() => {
                  setFeedbackDockCue((prev) => ({ ...prev, showHint: false }));
                  setFeedbackSource("corner_button");
                  setFeedbackModalOpen(true);
                }}
                aria-label="Send feedback"
                title="Send feedback"
                className={`relative p-1.5 rounded-lg text-[#4ADE80] hover:bg-[#22C55E]/12 transition-colors cursor-pointer ${
                  feedbackDockCue.pulse ? "feedback-dock-catch bg-[#22C55E]/15" : ""
                }`}
              >
                {feedbackDockCue.pulse && (
                  <span
                    aria-hidden="true"
                    className="feedback-dock-ripple pointer-events-none absolute inset-0 rounded-lg border-2 border-[#22C55E]"
                  />
                )}
                <MessageSquareHeart className="w-4 h-4" />
              </button>
              {feedbackDockCue.showHint && (
                <button
                  type="button"
                  onClick={() => setFeedbackDockCue((prev) => ({ ...prev, showHint: false }))}
                  className="absolute right-0 top-10 z-40 whitespace-nowrap px-3 py-1.5 rounded-xl bg-[#191B1F] border border-[#22C55E]/45 shadow-[0_10px_28px_rgba(0,0,0,0.65)] text-[11px] font-semibold text-white flex items-center gap-1.5 cursor-pointer move-chip-enter"
                >
                  <span
                    aria-hidden="true"
                    className="absolute -top-[5px] right-2.5 w-2.5 h-2.5 bg-[#191B1F] border-l border-t border-[#22C55E]/45 rotate-45"
                  />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] shrink-0" />
                  <span>Feedback is always here</span>
                </button>
              )}
            </div>
          )}

          {/* Ghost Mute Toggle */}
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? "Unmute game sounds" : "Mute game sounds"}
            className="p-1.5 rounded-lg text-[#9096A2] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#EF4444]" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Toast notification */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#191B1F] text-white font-semibold text-xs shadow-2xl border border-[#22C55E]/50 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-[#22C55E]" /> {toast}
        </div>
      )}

      {/* Persistent Fair Play Restriction Banner */}
      {hydrated && profile.isBanned && !bannedModalOpen && (
        <div className="w-full bg-[#3A1919]/95 border-b border-[#F87171]/35 px-4 py-2.5 flex items-center justify-center gap-3 flex-wrap text-xs">
          <span className="inline-flex items-center gap-1.5 text-[#FECACA] font-semibold">
            <AlertTriangle className="w-3.5 h-3.5 text-[#F87171] shrink-0" />
            Account temporarily restricted under Fair Play review.
          </span>
          <button
            type="button"
            onClick={() => setBannedModalOpen(true)}
            className="px-3 py-1 rounded-full bg-[#DC2626] hover:bg-[#EF4444] text-white text-[11px] font-bold cursor-pointer transition-colors"
          >
            Contact Admin / Appeal
          </button>
        </div>
      )}

      {/* Main Content Stage */}
      <main
        className={`flex-1 w-full flex flex-col ${
          isPlaying
            ? "pt-2 sm:pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
            : mobileTab === "arena"
              ? "pt-2 sm:pt-3 min-h-[calc(100dvh-3rem)] lg:min-h-0 pb-6 bg-[radial-gradient(ellipse_75%_45%_at_50%_-5%,rgba(34,197,94,0.08)_0%,transparent_70%)]"
              : "justify-center py-3 pb-4 bg-[radial-gradient(ellipse_75%_45%_at_50%_-5%,rgba(34,197,94,0.08)_0%,transparent_70%)]"
        } lg:py-6 ${desktopView === "play" ? "lg:justify-center" : "lg:justify-start"}`}
      >
        {/* DEDICATED DESKTOP MY GAMES VIEW (account-only) */}
        {isDesktopLg && desktopView === "history" && profile.isRegistered && (
          <div className="hidden lg:block w-full">
            <GameHistoryView
              playerId={playerId}
              playerName={profile.nickname}
              playerZillaId={profile.zillaId}
              playerElo={profile.personalElo}
              onPlayNow={() => {
                setDesktopView("play");
                setMobileTab("arena");
                if (phase === "idle") handlePlayClick();
              }}
            />
          </div>
        )}

        {/* DEDICATED DESKTOP MAP VIEW */}
        {desktopView === "map" && (
          <div className="hidden lg:grid grid-cols-[minmax(0,1fr)_380px] gap-6 items-start w-full max-w-[1140px] mx-auto px-6">
            <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-5 flex flex-col gap-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white">64-Zilla Live Map</h2>
                <p className="text-xs text-[#9096A2] mt-0.5">
                  Click any district to inspect live ELO standings
                </p>
              </div>
              <BangladeshMap />
            </div>
            <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-sm font-bold text-white">District Standings</h3>
                <span className="text-[11px] font-mono text-[#9096A2]">64 Zillas</span>
              </div>
              <ZillaLeaderboard maxHeightClass="max-h-[520px]" />
            </div>
          </div>
        )}

        {/* DEDICATED DESKTOP RANKINGS VIEW (64 Zillas default + Top 50 Players secondary) */}
        {desktopView === "leaderboard" && (
          <div className="hidden lg:block w-full max-w-[780px] mx-auto px-6">
            <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-5 flex flex-col gap-4">
              <LeaderboardSection
                variant="desktop"
                maxHeightClass="max-h-[540px]"
                playerZillaName={playerZilla.name}
                onPlayClick={() => {
                  setDesktopView("play");
                  if (phase === "idle") handlePlayClick();
                }}
              />
            </div>
          </div>
        )}

        {/* ARENA / PLAY VIEW (Desktop: desktopView === "play"; Mobile: mobileTab === "arena") */}
        <div
          className={`grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_420px] gap-4 lg:gap-8 ${
            showReviewMode ? "lg:items-start" : "items-center"
          } w-full max-w-[1160px] mx-auto px-0 sm:px-4 lg:px-6 ${
            desktopView === "play" ? "lg:grid" : "lg:hidden"
          } ${mobileTab === "arena" ? "grid" : "hidden"}`}
        >
          {/* LEFT COLUMN: Unobstructed Chessboard Stage */}
          <section
            className={`flex flex-col w-full mx-auto ${boardMaxWidthClass} ${
              isPlaying ? "min-h-[calc(100dvh-72px)] justify-center lg:min-h-0 lg:justify-start" : ""
            } ${showReviewMode ? "lg:sticky lg:top-20" : ""}`}
          >
            {/* Top Player Clock Bar (Opponent) — ONLY during active match or review */}
            {showClocks && <PlayerClockBar {...getSideProps("top")} />}

            {/* Chessboard Container (breathing padding in mobile idle, edge-to-edge in-game, EvalBar in review) */}
            <div
              className={`relative w-full ${
                showReviewMode
                  ? "px-1.5 sm:px-0"
                  : isPlaying || phase === "ended"
                    ? "px-0"
                    : "px-3 sm:px-0"
              }`}
            >
              <div className={showReviewMode ? "flex items-stretch gap-1.5 sm:gap-2 w-full" : "relative w-full"}>
                {showReviewMode && currentReviewEval && (
                  <EvalBar
                    whiteCp={currentReviewEval.whiteCp}
                    whiteMate={currentReviewEval.whiteMate}
                    whiteWinPct={currentReviewEval.whiteWinPct}
                    orientation={orientation}
                  />
                )}
                <div className={showReviewMode ? "relative flex-1 min-w-0" : "relative w-full"}>
                  <ChessBoard
                    key={roomId || "idle"}
                    fen={displayFen}
                    orientation={orientation}
                    playerColor={playerColor}
                    lastMove={displayLastMove}
                    lastMoveMeta={displayLastMove}
                    moveSeq={isAtLivePly ? moveSeq : viewPly}
                    kingBadges={isAtLivePly ? kingBadges : null}
                    reviewBadge={activeReviewBadge}
                    bestMoveArrow={activeBestMoveArrow}
                    interactive={canMoveNow}
                    canPremove={premovesEnabled && phase === "playing" && isAtLivePly && !awaitingTerminalAck && currentTurn !== playerColor}
                    premoves={premoves}
                    onEnqueuePremove={enqueuePremove}
                    onClearPremoves={clearPremoves}
                    onMove={handlePlayerMove}
                  />

                  {/* Matchmaking Queue Overlay */}
                  {phase === "searching" && (
                    <MatchmakingOverlay
                      zillaName={playerZilla.name}
                      zillaBnName={playerZilla.bnName}
                      timeControl={queueTc}
                      playerElo={profile.personalElo}
                      onlineCount={onlineCount}
                      statusMessage={queueStatus}
                      elapsedSec={queueElapsedSec}
                      humansOnly={humansOnly}
                      otherWaitingTc={otherWaitingTc}
                      onSwitchTimeControl={(tc) => {
                        setSelectedTc(tc);
                        void startMatchmaking(tc);
                      }}
                      onPlayAiNow={isQueueSearch ? handlePlayAiNow : undefined}
                      onCancel={cancelMatchmaking}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Player Clock Bar (You) — ONLY during active match or review */}
            {showClocks && <PlayerClockBar {...getSideProps("bottom")} />}

            {/* Reserved fixed-height status strip (prevents board jump/shake when premove or abort pills appear) */}
            {isPlaying && (
              <div className="mx-3 sm:mx-0 mt-1 h-[34px] flex items-center">
                {premoves.length > 0 ? (
                  <div className="w-full h-full flex items-center justify-between gap-2 px-3 rounded-lg bg-[#DC2626]/14 border border-[#DC2626]/35 text-[11px] font-semibold text-[#FCA5A5]">
                    <span className="truncate">
                      {premoves.length} {premoves.length === 1 ? "premove" : "premoves"} queued
                      {premoves.length >= MAX_PREMOVES ? ` · max ${MAX_PREMOVES}` : ""}
                    </span>
                    <button
                      type="button"
                      onClick={clearPremoves}
                      className="shrink-0 px-2 py-0.5 rounded bg-[#DC2626]/25 hover:bg-[#DC2626]/40 text-white font-bold text-[10px] uppercase tracking-wider cursor-pointer transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                ) : !isAtLivePly ? (
                  <button
                    type="button"
                    onClick={() => setViewPly(movesSan.length)}
                    className="w-full h-full px-3 rounded-lg bg-[#F5B731]/15 border border-[#F5B731]/40 text-[#F5B731] text-xs font-semibold cursor-pointer text-center"
                  >
                    Viewing move {viewPly} — tap to jump live
                  </button>
                ) : movesSan.length < 2 && abortCountdownSec !== null ? (
                  <div className="w-full h-full flex items-center justify-between gap-2 px-3 rounded-lg bg-[#F5B731]/12 border border-[#F5B731]/30 text-[11px] font-semibold text-[#F5D07A]">
                    <span className="truncate">
                      {currentTurn === playerColor
                        ? "Make your first move"
                        : "Waiting for opponent's first move"}
                    </span>
                    <span className="font-mono font-bold text-[#F5B731] tabular-nums shrink-0">
                      Auto-abort {abortCountdownSec}s
                    </span>
                  </div>
                ) : inactivityWarning?.isMe ? (
                  <div className="w-full h-full flex items-center justify-between gap-2 px-3 rounded-lg bg-[#EF4444]/16 border border-[#EF4444]/40 text-[11px] font-semibold text-[#FCA5A5]">
                    <span className="truncate">Make a move!</span>
                    <span className="font-mono font-bold text-[#F87171] tabular-nums shrink-0">
                      Auto-resign {inactivityWarning.sec}s
                    </span>
                  </div>
                ) : opponentDisconnectSec !== null ? (
                  <div className="w-full h-full flex items-center justify-between gap-2 px-3 rounded-lg bg-[#F5B731]/14 border border-[#F5B731]/35 text-[11px] font-semibold text-[#FDE68A]">
                    <span className="truncate">Opponent disconnected</span>
                    <span className="font-mono font-bold text-[#4ADE80] tabular-nums shrink-0">
                      Auto-win in {opponentDisconnectSec}s
                    </span>
                  </div>
                ) : inactivityWarning && !inactivityWarning.isMe ? (
                  <div className="w-full h-full flex items-center justify-between gap-2 px-3 rounded-lg bg-[#F5B731]/14 border border-[#F5B731]/35 text-[11px] font-semibold text-[#FDE68A]">
                    <span className="truncate">Opponent inactive</span>
                    <span className="font-mono font-bold text-[#4ADE80] tabular-nums shrink-0">
                      Auto-win in {inactivityWarning.sec}s
                    </span>
                  </div>
                ) : null}
              </div>
            )}

            {/* MOBILE LOBBY CARDS (below unobstructed board; pushes footer below the fold) */}
            {phase === "idle" && (
              <>
                <div className="mx-3 sm:mx-0 mt-3 rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 space-y-3.5 lg:hidden">
                  {pendingChallenge ? (
                    <div className="space-y-3 text-center">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#22C55E]/15 text-[#4ADE80] text-[10px] font-bold uppercase tracking-wider">
                        <Link2 className="w-3 h-3" /> 1v1 Challenge Invite
                      </div>
                      <div>
                        <h2 className="text-base font-bold text-white leading-tight">
                          {pendingChallenge.hostName} challenged you!
                        </h2>
                        <p className="text-xs text-[#9096A2] mt-1">
                          {pendingChallenge.hostZillaName} ({pendingChallenge.hostElo}) · {pendingChallenge.timeControl}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => acceptFriendChallenge(pendingChallenge.roomId)}
                        className="btn-chess-primary w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Swords className="w-4 h-4" />
                        Accept Challenge
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingChallenge(null);
                          clearChallengeFromUrl();
                        }}
                        className="btn-chess-secondary w-full py-2.5 rounded-xl text-xs font-semibold text-[#9096A2] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : (
                    <>
                      {challengeNotice && (
                        <div className="px-3 py-2 rounded-lg bg-[#EF4444]/14 border border-[#EF4444]/30 text-[11px] font-medium text-[#FCA5A5]">
                          {challengeNotice}
                        </div>
                      )}
                      {queueNotice && (
                        <div className="px-3 py-2 rounded-lg bg-[#F5B731]/14 border border-[#F5B731]/35 text-[11px] font-medium text-[#FDE68A]">
                          {queueNotice}
                        </div>
                      )}
                      {renderWaitingRivalBanner()}
                      <div className="space-y-2">
                        {renderTimeControlHeader()}
                        {renderTimeControlGrid()}
                      </div>
                      {renderHumansOnlyToggle()}
                      <button
                        type="button"
                        onClick={handlePlayClick}
                        className="btn-chess-primary w-full py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Swords className="w-4 h-4" />
                        {selectedTc
                          ? selectedTc === "any"
                            ? `Play Any Format for ${playerZilla.name}`
                            : `Play ${TIME_CONTROLS[selectedTc].shortLabel} for ${playerZilla.name}`
                          : `Play for ${playerZilla.name}`}
                      </button>
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <button
                          type="button"
                          onClick={handleCopyChallenge}
                          className="font-semibold text-[#F5F6F8] hover:text-[#4ADE80] transition-colors cursor-pointer"
                        >
                          {copiedChallenge ? "Link Copied!" : "Challenge a Friend →"}
                        </button>
                        <span
                          className="inline-flex items-center gap-1.5 text-[11px] text-[#9096A2]"
                          title={dbConnected ? `Connected to live MySQL (${totalMatches} matches played)` : "Local mode"}
                        >
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-60" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E]" />
                          </span>
                          <span className="font-mono">{onlineCount}</span> online
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* Card A: Your District & Top 3 */}
                <div className="mx-3 sm:mx-0 mt-3 rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 space-y-3.5 lg:hidden">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="font-bold text-sm text-white truncate">{playerZilla.name}</span>
                      <span className="font-bangla text-xs text-[#9096A2] truncate">{playerZilla.bnName}</span>
                      <span className="font-mono text-xs font-bold text-[#F5B731] shrink-0">
                        #{playerZilla.rank}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMobileTab("map")}
                      className="text-xs font-semibold text-[#4ADE80] hover:underline shrink-0 cursor-pointer"
                    >
                      View Map →
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#131518] border border-white/[0.06] px-3 py-2.5 text-center">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">Zilla ELO</div>
                      <div className="font-mono text-sm font-bold text-[#4ADE80] mt-0.5 tabular-nums">
                        {playerZilla.elo}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">Record</div>
                      <div className="font-mono text-sm font-bold text-white mt-0.5 tabular-nums">
                        {profile.wins}-{profile.losses}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">Today</div>
                      <div
                        className={`font-mono text-sm font-bold mt-0.5 tabular-nums ${
                          profile.todayZillaElo > 0
                            ? "text-[#4ADE80]"
                            : profile.todayZillaElo < 0
                              ? "text-[#F87171]"
                              : "text-[#9096A2]"
                        }`}
                      >
                        {profile.todayZillaElo >= 0 ? `+${profile.todayZillaElo}` : profile.todayZillaElo}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-white/[0.08] pt-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#9096A2]">Top 3 Zillas</span>
                      <button
                        type="button"
                        onClick={() => setMobileTab("leaderboard")}
                        className="font-semibold text-[#4ADE80] hover:underline cursor-pointer"
                      >
                        All 64 →
                      </button>
                    </div>
                    <div className="space-y-1">
                      {topThreeZillas.map((z, idx) => {
                        const isHome = z.id === playerZilla.id;
                        return (
                          <div
                            key={z.id}
                            className={`flex items-center justify-between py-1.5 px-2.5 rounded-lg text-xs ${
                              isHome ? "bg-[#F5B731]/10" : ""
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`font-mono font-bold w-5 shrink-0 ${
                                  idx === 0 ? "text-[#F5B731]" : "text-[#9096A2]"
                                }`}
                              >
                                #{z.rank}
                              </span>
                              <span className="font-semibold text-white truncate">{z.name}</span>
                              <span className="font-bangla text-[11px] text-[#9096A2] truncate">
                                {z.bnName}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-[#4ADE80] shrink-0 tabular-nums">
                              {z.elo}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Card B: Live Activity */}
                <div className="mx-3 sm:mx-0 mt-3 rounded-2xl bg-[#191B1F] border border-white/[0.08] p-4 space-y-2.5 lg:hidden">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#9096A2]">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-60" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E]" />
                      </span>
                      Live Activity
                    </span>
                    <span className="font-mono text-[11px] text-[#6B7280]">
                      {totalMatches > 0 ? `${totalMatches.toLocaleString()} matches` : "64 Zillas"}
                    </span>
                  </div>
                  {recentEvents.length > 0 ? (
                    <div className="divide-y divide-white/[0.05]">
                      {recentEvents.map((ev) => {
                        const dotColor =
                          ev.type === "overtake" || ev.type === "streak"
                            ? "bg-[#F5B731]"
                            : ev.type === "match"
                              ? "bg-[#4ADE80]"
                              : "bg-[#9096A2]";
                        const rel = formatRelativeTime(ev.timestamp);
                        return (
                          <div key={ev.id} className="flex items-center gap-2 py-2 first:pt-0.5 last:pb-0.5">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                            <span className="font-bangla text-[11px] text-[#D1D5DB] leading-snug line-clamp-1 flex-1 min-w-0">
                              {stripLeadingEmoji(ev.text)}
                            </span>
                            {rel && (
                              <span className="font-mono text-[10px] text-[#6B7280] shrink-0">
                                {rel}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#9096A2]">
                      64 districts open — play the first match for your Zilla.
                    </p>
                  )}
                </div>
              </>
            )}

            {/* MOBILE IN-GAME & POST-GAME CONTROLS */}
            <div className="px-3 sm:px-0 mt-1.5 flex flex-col gap-2 lg:hidden">
              {!isDesktopLg && (isPlaying || phase === "ended") && (
                <MoveHistory
                  movesSan={movesSan}
                  viewPly={viewPly}
                  onSelectPly={setViewPly}
                  classifications={showReviewMode && reviewReport ? reviewReport.classificationsByPly : undefined}
                  compact
                />
              )}

              {isPlaying && (
                <>
                  <div className="flex items-center gap-2">
                    <ReactionBar onSend={handleSendReaction} variant="popover" />
                    <button
                      type="button"
                      aria-pressed={premovesEnabled}
                      onClick={() => handleTogglePremoves(!premovesEnabled)}
                      title={premovesEnabled ? "Turn premoves off" : "Turn premoves on"}
                      className={`py-2.5 px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors shrink-0 ${
                        premovesEnabled
                          ? "bg-[#22C55E]/14 border-[#22C55E]/35 text-[#4ADE80]"
                          : "bg-[#22252B] border-white/[0.08] text-[#9096A2]"
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5 shrink-0" />
                      <span>{premovesEnabled ? "On" : "Off"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                      className="flex-1 py-2.5 px-3 rounded-lg bg-[#22252B] hover:bg-[#2A2E36] border border-white/[0.08] text-xs font-semibold text-[#F5F6F8] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Flip
                    </button>
                    <button
                      type="button"
                      onClick={handleResign}
                      className={`flex-1 py-2.5 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        movesSan.length < 2
                          ? "bg-[#F5B731]/14 hover:bg-[#F5B731]/22 border-[#F5B731]/35 text-[#F5D07A]"
                          : confirmResign
                            ? "bg-[#EF4444]/30 hover:bg-[#EF4444]/40 border-[#EF4444] text-white animate-pulse"
                            : "bg-[#EF4444]/12 hover:bg-[#EF4444]/20 border-[#EF4444]/28 text-[#FCA5A5]"
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      {movesSan.length < 2 ? "Abort" : confirmResign ? "Confirm?" : "Resign"}
                    </button>
                  </div>

                  {/* AI Speed Control (shown ONLY in AI matches) */}
                  {opponent?.isAI && (
                    <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#191B1F] border border-white/[0.08]">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#D1D5DB]">
                        <Gauge className="w-3.5 h-3.5 text-[#F5B731] shrink-0" />
                        <span>AI Speed</span>
                      </span>
                      {renderAiPaceControl(true)}
                    </div>
                  )}

                  {/* Calm 1-line rivalry status strip */}
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#191B1F] border border-white/[0.06] text-[11px] text-[#9096A2]">
                    <span className="truncate font-medium">
                      <span className="text-[#F5B731] font-semibold">{playerZilla.name} #{playerZilla.rank}</span>
                      {opponentZillaRanked ? (
                        <>
                          <span className="mx-1 text-[#6B7280]">vs</span>
                          <span className="text-[#F5F6F8] font-semibold">
                            {opponentZillaRanked.name} #{opponentZillaRanked.rank}
                          </span>
                        </>
                      ) : opponent?.isAI ? (
                        <>
                          <span className="mx-1 text-[#6B7280]">vs</span>
                          <span className="text-[#F5F6F8] font-semibold">AI Bot</span>
                        </>
                      ) : null}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#4ADE80]">
                      {TIME_CONTROLS[activeTc].label}
                      {engineBadge && opponent?.isAI ? ` · ${engineBadge}` : ""}
                    </span>
                  </div>
                </>
              )}

              {phase === "ended" && (
                showReviewMode ? (
                  <>
                    {canRematchNow && opponent && rematchState === "offered_by_opponent" && (
                      <div className="rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/40 p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#DCFCE7]">
                          <span className="truncate">{opponent.nickname} wants a Rematch!</span>
                          <span className="shrink-0 text-[10px] font-mono text-[#86EFAC]">
                            You: {playerColor === "w" ? "Black" : "White"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOfferRematch()}
                            className="btn-chess-primary flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Accept
                          </button>
                          <button
                            type="button"
                            onClick={handleDeclineRematch}
                            className="btn-chess-secondary px-3 py-2 rounded-lg text-xs font-semibold text-[#9096A2] cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    )}
                    <GameReviewPanel
                    loading={reviewLoading}
                    progress={reviewProgress}
                    report={reviewReport}
                    viewPly={viewPly}
                    playerColor={playerColor}
                    playerName={profile.nickname}
                    opponentName={opponent?.nickname ?? "Opponent"}
                    onSelectPly={setViewPly}
                    onCloseReview={() => {
                      if (reviewAbortRef.current) {
                        reviewAbortRef.current.abort();
                        reviewAbortRef.current = null;
                      }
                      stockfishBridge.stopAnalysis();
                      setReviewLoading(false);
                      setReviewActive(false);
                    }}
                    onPlayNext={() => startMatchmaking(activeTc)}
                    onOpenShareCard={matchImpact ? () => setShareOpen(true) : undefined}
                    compact
                  />
                  </>
                ) : (
                  <div className="flex flex-col gap-2">
                    {!matchImpact && (
                      <div className="rounded-lg bg-[#191B1F] border border-[#F5B731]/30 px-3 py-2 text-center">
                        <div className="text-xs font-bold text-[#F5B731]">
                          {endReason || "Game Aborted"}
                        </div>
                        <div className="text-[11px] text-[#9096A2]">No ELO change</div>
                      </div>
                    )}
                    {movesSan.length >= 4 && (
                      <button
                        type="button"
                        onClick={handleStartGameReview}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#191B1F] hover:bg-[#1E2522] border border-[#22C55E]/40 text-[#4ADE80] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Microscope className="w-3.5 h-3.5" />
                          <span>Game Review</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#86EFAC]">
                          {reviewReport
                            ? `${(playerColor === "w" ? reviewReport.white.accuracy : reviewReport.black.accuracy).toFixed(1)}%`
                            : "SF19"}
                        </span>
                      </button>
                    )}
                    <div className="flex flex-col gap-2">
                      {canRematchNow && opponent && rematchState === "offered_by_opponent" && (
                        <div className="rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/40 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#DCFCE7]">
                            <span className="truncate">{opponent.nickname} wants a Rematch!</span>
                            <span className="shrink-0 text-[10px] font-mono text-[#86EFAC]">
                              You: {playerColor === "w" ? "Black" : "White"}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleOfferRematch()}
                              className="btn-chess-primary flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Accept
                            </button>
                            <button
                              type="button"
                              onClick={handleDeclineRematch}
                              className="btn-chess-secondary px-3 py-2 rounded-lg text-xs font-semibold text-[#9096A2] cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        {canRematchNow && rematchState === "idle" ? (
                          <button
                            type="button"
                            onClick={() => void handleOfferRematch()}
                            className="btn-chess-primary flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Rematch
                          </button>
                        ) : canRematchNow &&
                          (rematchState === "offering" || rematchState === "offered_by_me") ? (
                          <button
                            type="button"
                            onClick={handleCancelRematch}
                            className="flex-1 py-2.5 px-3 rounded-xl bg-[#F5B731]/12 border border-[#F5B731]/35 text-[#FDE68A] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>
                              Waiting{typeof rematchCountdownSec === "number" ? ` ${rematchCountdownSec}s` : "..."} · Cancel
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startMatchmaking(activeTc)}
                            className="btn-chess-primary flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Swords className="w-4 h-4" /> Play Next Rival
                          </button>
                        )}
                        {matchImpact && (
                          <button
                            type="button"
                            onClick={() => setShareOpen(true)}
                            className="btn-chess-secondary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Share
                          </button>
                        )}
                      </div>
                      {canRematchNow && rematchState === "idle" && (
                        <button
                          type="button"
                          onClick={() => startMatchmaking(activeTc)}
                          className="btn-chess-secondary w-full py-2 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Swords className="w-3.5 h-3.5 text-[#4ADE80]" /> Play Next Rival
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        cleanupRematchOnExit();
                        cancelAndResetReview();
                        setSelectedTc(null);
                        setPhase("idle");
                      }}
                      className="py-1.5 text-xs font-medium text-[#9096A2] hover:text-white transition-colors cursor-pointer"
                    >
                      Back to Lobby
                    </button>
                    {isHumanMatch && opponent && !opponent.isAI && (
                      <button
                        type="button"
                        disabled={Boolean(roomId && reportedRoomId === roomId)}
                        onClick={() => setReportModalOpen(true)}
                        className={`py-0.5 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                          roomId && reportedRoomId === roomId
                            ? "text-[#4ADE80] cursor-default"
                            : "text-[#6B7280] hover:text-[#FCA5A5] cursor-pointer"
                        }`}
                      >
                        {roomId && reportedRoomId === roomId ? (
                          <>
                            <Check className="w-3 h-3" /> Reported for review
                          </>
                        ) : (
                          <>
                            <Flag className="w-3 h-3" /> Report opponent
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          </section>

          {/* RIGHT COLUMN: Single Sleek Desktop Panel */}
          <aside className="hidden lg:flex flex-col w-full">
            <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-5 flex flex-col gap-5">
              {phase === "idle" || phase === "searching" ? (
                pendingChallenge ? (
                  <div className="flex flex-col gap-4">
                    <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-0.5 rounded-full bg-[#22C55E]/15 text-[#4ADE80] text-[10px] font-bold uppercase tracking-wider">
                      <Link2 className="w-3 h-3" /> 1v1 Challenge Invite
                    </div>
                    <div>
                      <h2 className="text-xl font-bold tracking-tight text-white leading-tight">
                        {pendingChallenge.hostName} challenged you!
                      </h2>
                      <p className="text-xs text-[#9096A2] mt-1">
                        {pendingChallenge.hostZillaName} ({pendingChallenge.hostElo}) · {pendingChallenge.timeControl}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => acceptFriendChallenge(pendingChallenge.roomId)}
                        className="btn-chess-primary w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Swords className="w-4 h-4" />
                        Accept Challenge
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingChallenge(null);
                          clearChallengeFromUrl();
                        }}
                        className="btn-chess-secondary w-full py-2.5 rounded-xl text-xs font-semibold text-[#9096A2] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F5B731]">
                          Defending {playerZilla.name} · #{playerZilla.rank}
                        </span>
                        <span
                          className="inline-flex items-center gap-1.5 text-xs text-[#9096A2]"
                          title={dbConnected ? `Connected to live MySQL (${totalMatches} matches played)` : "Local mode"}
                        >
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-60" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E]" />
                          </span>
                          <span className="font-mono">{onlineCount}</span> online
                        </span>
                      </div>
                      <h1 className="text-xl font-bold tracking-tight text-white mt-1.5">
                        Play 64-Zilla Chess
                      </h1>
                      <p className="font-bangla text-xs text-[#9096A2] mt-1">
                        ৬৪ ঘর, ৬৪ জেলা — every match moves your district.
                      </p>
                    </div>

                    {/* Compact 3-Column District Pulse Inset Strip */}
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#131518] border border-white/[0.06] px-3 py-2.5 text-center">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">Zilla ELO</div>
                        <div className="font-mono text-sm font-bold text-[#4ADE80] mt-0.5 tabular-nums">
                          {playerZilla.elo}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">Your ELO</div>
                        <div className="font-mono text-sm font-bold text-white mt-0.5 tabular-nums">
                          {profile.personalElo}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-[#9096A2]">Today</div>
                        <div
                          className={`font-mono text-sm font-bold mt-0.5 tabular-nums ${
                            profile.todayZillaElo > 0
                              ? "text-[#4ADE80]"
                              : profile.todayZillaElo < 0
                                ? "text-[#F87171]"
                                : "text-[#9096A2]"
                          }`}
                        >
                          {profile.todayZillaElo >= 0 ? `+${profile.todayZillaElo}` : profile.todayZillaElo}
                        </div>
                      </div>
                    </div>

                    {challengeNotice && (
                      <div className="px-3 py-2 rounded-lg bg-[#EF4444]/14 border border-[#EF4444]/30 text-[11px] font-medium text-[#FCA5A5]">
                        {challengeNotice}
                      </div>
                    )}
                    {queueNotice && (
                      <div className="px-3 py-2 rounded-lg bg-[#F5B731]/14 border border-[#F5B731]/35 text-[11px] font-medium text-[#FDE68A]">
                        {queueNotice}
                      </div>
                    )}

                    {renderWaitingRivalBanner()}

                    <div className="space-y-2">
                      {renderTimeControlHeader()}
                      {renderTimeControlGrid()}
                    </div>

                    {renderHumansOnlyToggle()}

                    <div className="flex flex-col gap-2.5">
                      <button
                        type="button"
                        disabled={phase === "searching"}
                        onClick={handlePlayClick}
                        className="btn-chess-primary w-full py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Swords className="w-4 h-4" />
                        {phase === "searching"
                          ? "Finding Rival..."
                          : selectedTc
                            ? selectedTc === "any"
                              ? `Play Any Format for ${playerZilla.name}`
                              : `Play ${TIME_CONTROLS[selectedTc].shortLabel} for ${playerZilla.name}`
                            : `Play for ${playerZilla.name}`}
                      </button>
                      <button
                        type="button"
                        disabled={phase === "searching"}
                        onClick={handleCopyChallenge}
                        className="btn-chess-secondary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {copiedChallenge ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#22C55E]" /> Invite Link Copied!
                          </>
                        ) : (
                          <>
                            <Link2 className="w-3.5 h-3.5 text-[#9096A2]" /> Challenge a Friend (1v1 Link)
                          </>
                        )}
                      </button>
                    </div>

                    {/* Quiet Top 3 Zillas Preview */}
                    <div className="pt-4 border-t border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#9096A2]">Top Zillas</span>
                        <button
                          type="button"
                          onClick={() => setDesktopView("map")}
                          className="font-semibold text-[#4ADE80] hover:underline cursor-pointer"
                        >
                          View Map →
                        </button>
                      </div>
                      <div className="space-y-1">
                        {topThreeZillas.map((z, idx) => {
                          const isHome = z.id === playerZilla.id;
                          return (
                            <div
                              key={z.id}
                              className={`flex items-center justify-between py-1.5 px-2.5 rounded-lg text-xs ${
                                isHome ? "bg-[#F5B731]/10" : ""
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`font-mono font-bold w-5 shrink-0 ${
                                    idx === 0 ? "text-[#F5B731]" : "text-[#9096A2]"
                                  }`}
                                >
                                  #{z.rank}
                                </span>
                                <span className="font-semibold text-white truncate">{z.name}</span>
                                <span className="font-bangla text-[11px] text-[#9096A2] truncate">
                                  {z.bnName}
                                </span>
                              </div>
                              <span className="font-mono font-bold text-[#4ADE80] shrink-0 tabular-nums">
                                {z.elo}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Quiet Live Activity Feed */}
                    <div className="pt-3.5 border-t border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#9096A2]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                          Live Activity
                        </span>
                        <span className="font-mono text-[11px] text-[#6B7280]">
                          {totalMatches > 0 ? `${totalMatches.toLocaleString()} matches` : "64 Zillas"}
                        </span>
                      </div>
                      {recentEvents.length > 0 ? (
                        <div className="space-y-1.5">
                          {recentEvents.slice(0, 2).map((ev) => {
                            const dotColor =
                              ev.type === "overtake" || ev.type === "streak"
                                ? "bg-[#F5B731]"
                                : ev.type === "match"
                                  ? "bg-[#4ADE80]"
                                  : "bg-[#9096A2]";
                            const rel = formatRelativeTime(ev.timestamp);
                            return (
                              <div key={ev.id} className="flex items-center gap-2">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                                <span className="font-bangla text-[11px] text-[#D1D5DB] leading-snug line-clamp-1 flex-1 min-w-0">
                                  {stripLeadingEmoji(ev.text)}
                                </span>
                                {rel && (
                                  <span className="font-mono text-[10px] text-[#6B7280] shrink-0">
                                    {rel}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#9096A2]">
                          64 districts open — play the first match for your Zilla.
                        </p>
                      )}
                    </div>
                  </>
                )
              ) : (
                /* ACTIVE MATCH / POST-GAME PANEL */
                showReviewMode ? (
                  <div className="flex flex-col gap-3">
                    {canRematchNow && opponent && rematchState === "offered_by_opponent" && (
                      <div className="rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/40 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#DCFCE7]">
                          <span className="truncate">{opponent.nickname} wants a Rematch!</span>
                          <span className="shrink-0 text-[10px] font-mono text-[#86EFAC]">
                            You: {playerColor === "w" ? "Black" : "White"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOfferRematch()}
                            className="btn-chess-primary flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Accept Rematch
                          </button>
                          <button
                            type="button"
                            onClick={handleDeclineRematch}
                            className="btn-chess-secondary px-3 py-2 rounded-lg text-xs font-semibold text-[#9096A2] cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    )}
                    <GameReviewPanel
                      loading={reviewLoading}
                      progress={reviewProgress}
                      report={reviewReport}
                      viewPly={viewPly}
                      playerColor={playerColor}
                      playerName={profile.nickname}
                      opponentName={opponent?.nickname ?? "Opponent"}
                      onSelectPly={setViewPly}
                      onCloseReview={() => {
                        if (reviewAbortRef.current) {
                          reviewAbortRef.current.abort();
                          reviewAbortRef.current = null;
                        }
                        stockfishBridge.stopAnalysis();
                        setReviewLoading(false);
                        setReviewActive(false);
                      }}
                      onPlayNext={() => startMatchmaking(activeTc)}
                      onOpenShareCard={matchImpact ? () => setShareOpen(true) : undefined}
                    />
                    {isDesktopLg && (
                      <MoveHistory
                        movesSan={movesSan}
                        viewPly={viewPly}
                        onSelectPly={setViewPly}
                        classifications={reviewReport ? reviewReport.classificationsByPly : undefined}
                      />
                    )}
                  </div>
                ) : (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {playerZilla.name} #{playerZilla.rank}
                        <span className="mx-1.5 text-[#6B7280] font-normal">vs</span>
                        {opponentZillaRanked
                          ? `${opponentZillaRanked.name} #${opponentZillaRanked.rank}`
                          : opponent?.isAI
                            ? "AI Bot"
                            : "Rival"}
                      </div>
                      <div className="text-[11px] text-[#9096A2] mt-0.5 flex items-center gap-1.5">
                        <span>{TIME_CONTROLS[activeTc].label} {TIME_CONTROLS[activeTc].modeName}</span>
                        {engineBadge && opponent?.isAI && (
                          <span className="font-mono text-[#4ADE80]">· {engineBadge}</span>
                        )}
                      </div>
                    </div>
                    {profile.winStreak >= 2 && (
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#F5B731]/14 text-[#F5B731] text-[10px] font-bold shrink-0">
                        <Flame className="w-3 h-3 fill-[#F5B731]" />
                        {profile.winStreak}
                      </span>
                    )}
                  </div>

                  {/* Move History */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#9096A2] px-0.5">
                      <span>Moves ({movesSan.length})</span>
                      <span className="font-mono text-[#F5F6F8] normal-case">
                        {profile.personalElo} ELO
                      </span>
                    </div>
                    {isDesktopLg && (
                      <MoveHistory movesSan={movesSan} viewPly={viewPly} onSelectPly={setViewPly} />
                    )}
                  </div>

                  {/* Inline Quick Reactions */}
                  {isPlaying && (
                    <div className="flex flex-col gap-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9096A2] px-0.5">
                        Quick React
                      </div>
                      <ReactionBar onSend={handleSendReaction} variant="inline" />
                    </div>
                  )}

                  {/* In-Game Actions */}
                  {isPlaying && (
                    <div className="flex flex-col gap-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}
                          className="btn-chess-secondary py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" /> Flip Board
                        </button>
                        <button
                          type="button"
                          onClick={handleResign}
                          className={`py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            movesSan.length < 2
                              ? "bg-[#F5B731]/14 hover:bg-[#F5B731]/22 border-[#F5B731]/35 text-[#F5D07A]"
                              : confirmResign
                                ? "bg-[#EF4444]/30 hover:bg-[#EF4444]/40 border-[#EF4444] text-white animate-pulse"
                                : "bg-[#EF4444]/12 hover:bg-[#EF4444]/20 border-[#EF4444]/28 text-[#FCA5A5]"
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5" />
                          {movesSan.length < 2 ? "Abort" : confirmResign ? "Confirm?" : "Resign"}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#131518] border border-white/[0.06]">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D1D5DB]">
                          <Zap className={`w-3.5 h-3.5 ${premovesEnabled ? "text-[#4ADE80]" : "text-[#6B7280]"}`} />
                          Premoves
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={premovesEnabled}
                          aria-label="Toggle premoves"
                          onClick={() => handleTogglePremoves(!premovesEnabled)}
                          className={`relative w-10 h-5.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
                            premovesEnabled
                              ? "bg-[#22C55E] border-[#4ADE80]/60"
                              : "bg-[#22252B] border-white/[0.14]"
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-150 ${
                              premovesEnabled ? "left-[20px]" : "left-0.5"
                            }`}
                          />
                        </button>
                      </div>
                      {opponent?.isAI && (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#131518] border border-white/[0.06]">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D1D5DB]">
                            <Gauge className="w-3.5 h-3.5 text-[#F5B731] shrink-0" />
                            <span>AI Speed</span>
                          </span>
                          {renderAiPaceControl()}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Post-Game Actions */}
                  {phase === "ended" && (
                    <div className="flex flex-col gap-2 pt-1">
                      {!matchImpact && (
                        <div className="rounded-lg bg-[#131518] border border-[#F5B731]/30 px-3 py-2 text-center">
                          <div className="text-xs font-bold text-[#F5B731]">
                            {endReason || "Game Aborted"}
                          </div>
                          <div className="text-[11px] text-[#9096A2]">No ELO change</div>
                        </div>
                      )}
                      {canRematchNow && opponent && rematchState === "offered_by_opponent" && (
                        <div className="rounded-xl bg-[#22C55E]/12 border border-[#22C55E]/40 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#DCFCE7]">
                            <span className="truncate">{opponent.nickname} wants a Rematch!</span>
                            <span className="shrink-0 text-[10px] font-mono text-[#86EFAC]">
                              You: {playerColor === "w" ? "Black" : "White"}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleOfferRematch()}
                              className="btn-chess-primary flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Accept Rematch
                            </button>
                            <button
                              type="button"
                              onClick={handleDeclineRematch}
                              className="btn-chess-secondary px-3 py-2 rounded-lg text-xs font-semibold text-[#9096A2] cursor-pointer"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      )}
                      {canRematchNow && rematchState === "idle" && (
                        <button
                          type="button"
                          onClick={() => void handleOfferRematch()}
                          className="btn-chess-primary w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" /> Rematch
                        </button>
                      )}
                      {canRematchNow &&
                        (rematchState === "offering" || rematchState === "offered_by_me") && (
                          <div className="rounded-xl bg-[#F5B731]/10 border border-[#F5B731]/35 px-3 py-2.5 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#FDE68A] min-w-0">
                              <Loader2 className="w-3.5 h-3.5 text-[#F5B731] animate-spin shrink-0" />
                              <span className="truncate">Waiting for rival...</span>
                              {typeof rematchCountdownSec === "number" && (
                                <span className="font-mono text-[11px] font-bold text-[#F5B731] tabular-nums shrink-0">
                                  {rematchCountdownSec}s
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={handleCancelRematch}
                              className="shrink-0 px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-[#E5E7EB] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      {canRematchNow && (rematchState === "declined" || rematchState === "expired") && (
                        <div className="rounded-lg bg-[#131518] border border-white/[0.08] px-3 py-1.5 text-center text-[11px] font-medium text-[#9096A2]">
                          {rematchState === "declined"
                            ? `${opponent?.nickname ?? "Opponent"} declined the rematch`
                            : "Rematch request expired"}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => startMatchmaking(activeTc)}
                        className={`${
                          canRematchNow && rematchState === "idle"
                            ? "btn-chess-secondary text-white"
                            : "btn-chess-primary"
                        } w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer`}
                      >
                        <Swords className="w-4 h-4" /> Play Next Rival
                      </button>
                      {movesSan.length >= 4 && (
                        <button
                          type="button"
                          onClick={handleStartGameReview}
                          className="w-full py-2.5 px-3.5 rounded-xl bg-[#131518] hover:bg-[#1E2522] border border-[#22C55E]/40 text-[#4ADE80] text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Microscope className="w-3.5 h-3.5" />
                            <span>Game Review</span>
                          </span>
                          <span className="font-mono text-[10px] text-[#86EFAC]">
                            {reviewReport
                              ? `${(playerColor === "w" ? reviewReport.white.accuracy : reviewReport.black.accuracy).toFixed(1)}%`
                              : "SF19"}
                          </span>
                        </button>
                      )}
                      {matchImpact && (
                        <button
                          type="button"
                          onClick={() => setShareOpen(true)}
                          className="btn-chess-secondary w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5 text-[#F5B731]" /> Share Card
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          cleanupRematchOnExit();
                          cancelAndResetReview();
                          setSelectedTc(null);
                          setPhase("idle");
                        }}
                        className="py-1.5 text-xs font-medium text-[#9096A2] hover:text-white transition-colors cursor-pointer"
                      >
                        Back to Lobby
                      </button>
                      {isHumanMatch && opponent && !opponent.isAI && (
                        <button
                          type="button"
                          disabled={Boolean(roomId && reportedRoomId === roomId)}
                          onClick={() => setReportModalOpen(true)}
                          className={`py-0.5 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                            roomId && reportedRoomId === roomId
                              ? "text-[#4ADE80] cursor-default"
                              : "text-[#6B7280] hover:text-[#FCA5A5] cursor-pointer"
                          }`}
                        >
                          {roomId && reportedRoomId === roomId ? (
                            <>
                              <Check className="w-3 h-3" /> Reported for review
                            </>
                          ) : (
                            <>
                              <Flag className="w-3 h-3" /> Report opponent
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                )
              )}
            </div>
          </aside>
        </div>

        {/* MOBILE HISTORY, MAP & LEADERBOARD TABS */}
        {!isDesktopLg && mobileTab === "history" && profile.isRegistered && (
          <div className="lg:hidden w-full">
            <GameHistoryView
              playerId={playerId}
              playerName={profile.nickname}
              playerZillaId={profile.zillaId}
              playerElo={profile.personalElo}
              onPlayNow={() => {
                setDesktopView("play");
                setMobileTab("arena");
                if (phase === "idle") handlePlayClick();
              }}
            />
          </div>
        )}

        {mobileTab !== "arena" && mobileTab !== "history" && (
          <div className="lg:hidden px-3 w-full max-w-[540px] mx-auto">
            <div className="rounded-2xl bg-[#191B1F] border border-white/[0.08] p-3.5">
              {mobileTab === "map" ? (
                <BangladeshMap />
              ) : (
                <LeaderboardSection
                  variant="mobile"
                  maxHeightClass="max-h-[calc(100dvh-340px)]"
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Subtle Footer (hidden during active play) */}
      {!isPlaying && (
        <footer className="bg-[#111215] border-t border-white/[0.06] px-4 pt-2.5 pb-[calc(4.25rem+env(safe-area-inset-bottom))] lg:py-4 text-[11px] text-[#6B7280]">
          <div className="max-w-[1140px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-center sm:text-left">
              Built by <span className="font-semibold text-[#9096A2]">Sanzid Sahil</span> · Dabaru{" "}
              <span className="font-bangla text-[#9096A2]">দাবারু</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
              <a
                href="mailto:sanzid.sahil.999@gmail.com"
                className="inline-flex items-center gap-1.5 text-[#9096A2] hover:text-white transition-colors"
              >
                <Mail className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
                <span>sanzid.sahil.999@gmail.com</span>
              </a>
              <a
                href="https://www.facebook.com/sanzidalam.sahil"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#9096A2] hover:text-white transition-colors"
              >
                <svg
                  className="w-3.5 h-3.5 fill-current text-[#6B7280] shrink-0"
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
                className="inline-flex items-center gap-1.5 text-[#9096A2] hover:text-white transition-colors"
              >
                <svg
                  className="w-3.5 h-3.5 fill-current text-[#6B7280] shrink-0"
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

      {/* Clean Sticky Mobile Bottom Tab Bar — HIDDEN while in-game */}
      {!isPlaying && (
        <nav
          aria-label="Mobile navigation"
          className={`lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#191B1F]/95 backdrop-blur border-t border-white/[0.08] grid h-14 pb-[env(safe-area-inset-bottom)] ${
            profile.isRegistered ? "grid-cols-5" : "grid-cols-4"
          }`}
        >
          {[
            { id: "arena" as const, label: "Play", icon: Swords },
            ...(profile.isRegistered
              ? [{ id: "history" as const, label: "Games", icon: History }]
              : []),
            { id: "map" as const, label: "Map", icon: MapIcon },
            { id: "leaderboard" as const, label: "Rankings", icon: Trophy },
          ].map((tab) => {
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobileTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                  active ? "text-[#22C55E]" : "text-[#9096A2] hover:text-white"
                }`}
              >
                <tab.icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <Link
            href="/analyze"
            aria-label="Analyze PGN or Chess.com games"
            className="relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-[#D1D5DB] hover:text-[#4ADE80] transition-colors"
          >
            <span className="relative inline-flex items-center justify-center">
              <Microscope className="w-4 h-4 text-[#4ADE80]" />
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-1.5 w-1.5 h-1.5 rounded-full bg-[#22C55E]"
              />
            </span>
            <span>Analyze</span>
          </Link>
        </nav>
      )}

      {/* Modals (conditionally mounted when open to avoid reconciling 7 hidden trees per move) */}
      {selectorOpen && (
        <ZillaSelectorModal
          open={selectorOpen}
          canClose={profile.onboarded}
          onClose={() => setSelectorOpen(false)}
          premovesEnabled={premovesEnabled}
          onTogglePremoves={handleTogglePremoves}
          humansOnly={humansOnly}
          onToggleHumansOnly={handleToggleHumansOnly}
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
          onConfirmAndPlay={(zillaId, nickname) => {
            if (pendingChallenge) {
              acceptFriendChallenge(pendingChallenge.roomId, zillaId, nickname);
            } else if (phase === "idle") {
              pendingLaunchRef.current = { zillaId, nickname };
              setTcPickerOpen(true);
            }
          }}
        />
      )}

      {tcPickerOpen && (
        <TimeControlPickerModal
          open={tcPickerOpen}
          zillaName={playerZilla.name}
          zillaBnName={playerZilla.bnName}
          queueActivity={queueActivity}
          totalWaitingRivals={totalWaitingRivals}
          humansOnly={humansOnly}
          onToggleHumansOnly={handleToggleHumansOnly}
          onSelect={handleSelectTimeControlFromModal}
          onClose={() => {
            pendingLaunchRef.current = null;
            setTcPickerOpen(false);
          }}
        />
      )}

      {authModalOpen && (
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
      )}

      {challengeModalOpen && (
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
      )}

      {matchImpact && opponent && (
        <>
          {postGameOpen && (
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
              canReviewGame={movesSan.length >= 4}
              playerAccuracy={
                reviewReport
                  ? playerColor === "w"
                    ? reviewReport.white.accuracy
                    : reviewReport.black.accuracy
                  : null
              }
              onStartGameReview={handleStartGameReview}
              showSaveAccountPrompt={!profile.isRegistered}
              onOpenSignup={() => {
                setPostGameOpen(false);
                setAuthInitialTab("signup");
                setAuthModalOpen(true);
              }}
              canReportOpponent={isHumanMatch && Boolean(opponent && !opponent.isAI)}
              alreadyReported={Boolean(roomId && reportedRoomId === roomId)}
              onOpenReport={() => {
                setPostGameOpen(false);
                setReportModalOpen(true);
              }}
              canRematch={canRematchNow}
              rematchState={rematchState}
              rematchCountdownSec={rematchCountdownSec}
              nextPlayerColor={playerColor === "w" ? "b" : "w"}
              onOfferRematch={() => void handleOfferRematch()}
              onCancelRematch={handleCancelRematch}
              onDeclineRematch={handleDeclineRematch}
            />
          )}
          {shareOpen && (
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
          )}
          {reportModalOpen && isHumanMatch && !opponent.isAI && (
            <ReportPlayerModal
              open={reportModalOpen}
              onClose={() => setReportModalOpen(false)}
              playerId={playerId}
              reporterName={profile.nickname}
              roomId={roomId}
              opponentId={opponent.id}
              opponentName={opponent.nickname}
              opponentZillaId={opponent.zillaId}
              opponentZillaName={opponent.zillaName}
              opponentColor={playerColor === "w" ? "b" : "w"}
              timeControl={activeTc}
              movesSan={movesSan}
              onSubmitted={() => {
                if (roomId) setReportedRoomId(roomId);
              }}
            />
          )}
        </>
      )}

      {bannedModalOpen && (
        <BannedAppealModal
          open={bannedModalOpen}
          onClose={() => setBannedModalOpen(false)}
          nickname={profile.nickname}
          zillaId={profile.zillaId}
          personalElo={profile.personalElo}
          isRegistered={Boolean(profile.isRegistered)}
          banReason={profile.banReason}
          bannedAt={profile.bannedAt}
          banRef={profile.banRef}
          onRecheckStatus={refreshState}
        />
      )}

      {resolvedModalOpen && (
        <FeedbackResolvedModal
          open={resolvedModalOpen}
          items={pendingResolvedItems}
          onAcknowledge={() => handleAcknowledgeResolved(false)}
          onSendMore={() => handleAcknowledgeResolved(true)}
        />
      )}

      {myGamesAnnouncementOpen && (
        <MyGamesAnnouncementModal
          open={myGamesAnnouncementOpen}
          isRegistered={Boolean(profile.isRegistered)}
          playerName={profile.nickname}
          onOpenMyGames={handleOpenMyGamesFromAnnouncement}
          onCreateAccount={() => handleAuthFromAnnouncement("signup")}
          onSignIn={() => handleAuthFromAnnouncement("login")}
          onClose={handleCloseMyGamesAnnouncement}
        />
      )}

      <FeedbackWidget
        open={feedbackModalOpen}
        source={feedbackSource}
        hideCornerButton={isPlaying}
        mobileTargetRef={mobileFeedbackBtnRef}
        onDockCueChange={setFeedbackDockCue}
        playerId={playerId}
        playerName={profile.nickname}
        zillaId={profile.zillaId}
        matchesPlayed={profile.wins + profile.losses + profile.draws}
        pageContext={
          phase === "ended"
            ? "post_game"
            : desktopView !== "play"
              ? desktopView
              : mobileTab !== "arena"
                ? mobileTab
                : "lobby"
        }
        onOpenManual={handleOpenManualFeedback}
        onClose={handleCloseFeedback}
        onSubmitted={handleFeedbackSubmitted}
      />
    </div>
  );
}
