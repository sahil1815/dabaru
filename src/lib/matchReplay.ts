import { Chess, type Color, type Square } from "chess.js";
import { type MoveMeta } from "@/components/board/ChessBoard";
import { type MatchOutcome } from "./elo";
import { type TimeControlId } from "./timeControls";

export const START_FEN = new Chess().fen();

export interface HistoryMatchItem {
  id: number;
  roomId: string | null;
  createdAt: string;
  timeControl: TimeControlId;
  matchMode: "ai" | "queue" | "friend";
  isAI: boolean;
  outcome: MatchOutcome;
  reason: string;
  playerColor: Color;
  playerName: string;
  playerZillaId: string;
  playerElo: number | null;
  personalDelta: number | null;
  opponentName: string;
  opponentZillaId: string;
  opponentElo: number;
  movesCount: number;
  finalFen: string;
  movesSan: string[];
  hasReplay: boolean;
}

export interface HistorySummary {
  total: number;
  wins: number;
  losses: number;
  draws: number;
  humanGames: number;
  aiGames: number;
  replayableGames: number;
}

export interface ReconstructedGame {
  fenHistory: string[];
  movesSan: string[];
  lastMovesHistory: Array<MoveMeta | null>;
  hasFullReplay: boolean;
  pgn: string;
}

function formatPgnDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "????.??.??";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

function buildPgnResult(outcome: MatchOutcome, playerColor: Color): string {
  if (outcome === "draw") return "1/2-1/2";
  if (outcome === "win") return playerColor === "w" ? "1-0" : "0-1";
  return playerColor === "w" ? "0-1" : "1-0";
}

function escapePgnTagValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function buildPgnText(match: HistoryMatchItem, playedSan: string[]): string {
  const whiteName = match.playerColor === "w" ? match.playerName : match.opponentName;
  const blackName = match.playerColor === "b" ? match.playerName : match.opponentName;
  const whiteElo = match.playerColor === "w" ? match.playerElo : match.opponentElo;
  const blackElo = match.playerColor === "b" ? match.playerElo : match.opponentElo;
  const result = buildPgnResult(match.outcome, match.playerColor);

  const headers = [
    `[Event "Dabaru 64-Zilla Chess"]`,
    `[Site "dabaru.xyz"]`,
    `[Date "${escapePgnTagValue(formatPgnDate(match.createdAt))}"]`,
    `[White "${escapePgnTagValue(whiteName)}"]`,
    `[Black "${escapePgnTagValue(blackName)}"]`,
    whiteElo !== null ? `[WhiteElo "${whiteElo}"]` : null,
    blackElo !== null ? `[BlackElo "${blackElo}"]` : null,
    `[TimeControl "${escapePgnTagValue(match.timeControl)}"]`,
    `[Result "${result}"]`,
  ].filter(Boolean);

  const bodyParts: string[] = [];
  for (let i = 0; i < playedSan.length; i += 2) {
    const moveNum = Math.floor(i / 2) + 1;
    const w = playedSan[i];
    const b = playedSan[i + 1];
    bodyParts.push(b ? `${moveNum}. ${w} ${b}` : `${moveNum}. ${w}`);
  }
  bodyParts.push(result);

  return `${headers.join("\n")}\n\n${bodyParts.join(" ")}`;
}

/**
 * Reconstructs every board FEN, last-move highlight, and downloadable PGN
 * from a saved `HistoryMatchItem`. Gracefully falls back to the final FEN
 * snapshot for legacy matches played before move history recording shipped.
 */
export function reconstructGameFromMatch(match: HistoryMatchItem): ReconstructedGame {
  if (!match.movesSan || match.movesSan.length === 0) {
    const safeFen = match.finalFen && match.finalFen.trim().length > 10 ? match.finalFen : START_FEN;
    try {
      new Chess(safeFen);
      return {
        fenHistory: [safeFen],
        movesSan: [],
        lastMovesHistory: [null],
        hasFullReplay: false,
        pgn: buildPgnText(match, []),
      };
    } catch {
      return {
        fenHistory: [START_FEN],
        movesSan: [],
        lastMovesHistory: [null],
        hasFullReplay: false,
        pgn: buildPgnText(match, []),
      };
    }
  }

  const cleanTokens = match.movesSan.map((raw) => raw.trim()).filter(Boolean);
  const chess = new Chess();
  const fenHistory: string[] = [START_FEN];
  const movesSan: string[] = [];
  const lastMovesHistory: Array<MoveMeta | null> = [null];

  for (const san of cleanTokens) {
    try {
      const moved = chess.move(san);
      if (!moved) break;
      fenHistory.push(chess.fen());
      movesSan.push(moved.san);
      lastMovesHistory.push({
        from: moved.from as Square,
        to: moved.to as Square,
        san: moved.san,
        captured: Boolean(moved.captured),
      });
    } catch {
      break;
    }
  }

  if (movesSan.length === 0) {
    const rawFen = match.finalFen && match.finalFen.trim().length > 10 ? match.finalFen : START_FEN;
    let safeFen = START_FEN;
    try {
      new Chess(rawFen);
      safeFen = rawFen;
    } catch {
      safeFen = START_FEN;
    }
    return {
      fenHistory: [safeFen],
      movesSan: [],
      lastMovesHistory: [null],
      hasFullReplay: false,
      pgn: buildPgnText(match, []),
    };
  }

  return {
    fenHistory,
    movesSan,
    lastMovesHistory,
    hasFullReplay: movesSan.length === cleanTokens.length,
    pgn: buildPgnText(match, movesSan),
  };
}
