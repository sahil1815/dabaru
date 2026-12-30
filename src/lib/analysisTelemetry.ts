export type AnalysisOrigin = "ingame" | "imported";
export type AnalysisSource = "post_game" | "history" | "chesscom" | "pgn_paste" | "sample";
export type ExternalPlatform = "dabaru" | "chess.com" | "lichess" | "other";

export interface TrackAnalysisPayload {
  origin: AnalysisOrigin;
  source: AnalysisSource;
  externalPlatform?: ExternalPlatform;
  playerId?: string | null;
  playerName?: string | null;
  zillaId?: string | null;
  isRegistered?: boolean;
  matchId?: number | null;
  roomId?: string | null;
  timeControl?: string | null;
  movesCount: number;
  whiteAccuracy?: number | null;
  blackAccuracy?: number | null;
  whiteGameRating?: number | null;
  blackGameRating?: number | null;
}

const PLAYER_ID_KEY = "dabaru_player_id_v1";
const PROFILE_KEY = "dabaru_profile_v1";
const VISITOR_ID_KEY = "dabaru_analyzer_visitor_v1";

function randomVisitorId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
  return `anl-${rand}`;
}

export function getOrCreateAnalyzerVisitorId(): string {
  if (typeof window === "undefined") return "";
  try {
    const existingPlayerId = window.localStorage.getItem(PLAYER_ID_KEY)?.trim();
    if (existingPlayerId) return existingPlayerId;

    const existingVisitorId = window.localStorage.getItem(VISITOR_ID_KEY)?.trim();
    if (existingVisitorId) return existingVisitorId;

    const created = randomVisitorId();
    window.localStorage.setItem(VISITOR_ID_KEY, created);
    return created;
  } catch {
    return randomVisitorId();
  }
}

function readStoredPlayerHint(): {
  playerId: string | null;
  playerName: string | null;
  zillaId: string | null;
  isRegistered: boolean;
} {
  if (typeof window === "undefined") {
    return { playerId: null, playerName: null, zillaId: null, isRegistered: false };
  }
  try {
    const playerId = window.localStorage.getItem(PLAYER_ID_KEY)?.trim() || null;
    const rawProfile = window.localStorage.getItem(PROFILE_KEY);
    if (!rawProfile) {
      return { playerId, playerName: null, zillaId: null, isRegistered: false };
    }
    const parsed = JSON.parse(rawProfile) as {
      nickname?: unknown;
      zillaId?: unknown;
      isRegistered?: unknown;
    };
    return {
      playerId,
      playerName: typeof parsed.nickname === "string" ? parsed.nickname.trim() || null : null,
      zillaId: typeof parsed.zillaId === "string" ? parsed.zillaId.trim() || null : null,
      isRegistered: Boolean(parsed.isRegistered),
    };
  } catch {
    return { playerId: null, playerName: null, zillaId: null, isRegistered: false };
  }
}

export function detectPgnPlatform(siteOrLink: string): ExternalPlatform {
  const lower = (siteOrLink || "").toLowerCase();
  if (lower.includes("chess.com")) return "chess.com";
  if (lower.includes("lichess")) return "lichess";
  if (lower.includes("dabaru")) return "dabaru";
  return "other";
}

export function trackAnalysisEvent(payload: TrackAnalysisPayload): void {
  if (typeof window === "undefined") return;
  try {
    const visitorId = getOrCreateAnalyzerVisitorId();
    const hint = readStoredPlayerHint();
    const body = JSON.stringify({
      origin: payload.origin,
      source: payload.source,
      externalPlatform: payload.externalPlatform,
      visitorId,
      playerId: payload.playerId ?? hint.playerId ?? null,
      playerName: payload.playerName ?? hint.playerName ?? null,
      zillaId: payload.zillaId ?? hint.zillaId ?? null,
      isRegistered: payload.isRegistered ?? hint.isRegistered ?? false,
      matchId: payload.matchId ?? null,
      roomId: payload.roomId ?? null,
      timeControl: payload.timeControl ?? null,
      movesCount: payload.movesCount,
      whiteAccuracy: payload.whiteAccuracy ?? null,
      blackAccuracy: payload.blackAccuracy ?? null,
      whiteGameRating: payload.whiteGameRating ?? null,
      blackGameRating: payload.blackGameRating ?? null,
    });

    void fetch("/api/analyze-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {
      // Telemetry must never interrupt gameplay or analysis
    });
  } catch {
    // Ignore storage/network errors safely
  }
}
