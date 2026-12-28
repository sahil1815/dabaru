import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_GAMES_FOR_LEADERBOARD = 3;
const TOP_PLAYERS_LIMIT = 50;
const TOP_PLAYERS_CACHE_TTL_MS = 15_000;

export interface PublicTopPlayer {
  rank: number;
  nickname: string;
  zillaId: string;
  personalElo: number;
  wins: number;
  losses: number;
  draws: number;
  totalGames: number;
  winRate: number;
  winStreak: number;
  bestStreak: number;
  isRegistered: boolean;
  isCurrentPlayer: boolean;
}

export interface MyPlayerStanding {
  qualified: boolean;
  rank: number | null;
  nickname: string;
  zillaId: string;
  personalElo: number;
  wins: number;
  losses: number;
  draws: number;
  totalGames: number;
  winRate: number;
  winStreak: number;
  bestStreak: number;
  isRegistered: boolean;
  gamesRemaining: number;
  eloToTop50: number | null;
}

export interface PlayersLeaderboardResponse {
  dbConnected: boolean;
  dbConfigured: boolean;
  minGames: number;
  players: PublicTopPlayer[];
  totalQualified: number;
  cutoffElo: number | null;
  myStanding: MyPlayerStanding | null;
  error?: string;
}

interface CachedTopPlayer {
  id: string;
  rank: number;
  nickname: string;
  zillaId: string;
  personalElo: number;
  wins: number;
  losses: number;
  draws: number;
  totalGames: number;
  winRate: number;
  winStreak: number;
  bestStreak: number;
  isRegistered: boolean;
}

interface TopPlayersCache {
  ts: number;
  players: CachedTopPlayer[];
  totalQualified: number;
  cutoffElo: number | null;
}

interface DbLeaderboardRow extends RowDataPacket {
  id: string;
  nickname: string;
  zilla_id: string;
  personal_elo: number;
  wins: number;
  losses: number;
  draws: number;
  win_streak: number;
  best_streak: number;
  is_registered: number;
}

declare global {
  // eslint-disable-next-line no-var
  var __dabaruTopPlayersCache: TopPlayersCache | undefined;
}

async function handleGet(req: NextRequest) {
  if (!isDbConfigured()) {
    const payload: PlayersLeaderboardResponse = {
      dbConnected: false,
      dbConfigured: false,
      minGames: MIN_GAMES_FOR_LEADERBOARD,
      players: [],
      totalQualified: 0,
      cutoffElo: null,
      myStanding: null,
    };
    return NextResponse.json(payload);
  }

  try {
    await ensureSchema();
    const pool = getPool();

    let cached = globalThis.__dabaruTopPlayersCache;
    if (!cached || Date.now() - cached.ts >= TOP_PLAYERS_CACHE_TTL_MS) {
      const [rows] = await pool.query<DbLeaderboardRow[]>(
        `SELECT id, nickname, zilla_id, personal_elo, wins, losses, draws,
                win_streak, best_streak, is_registered
         FROM players
         WHERE (wins + losses + draws) >= ?
           AND COALESCE(is_banned, 0) = 0
         ORDER BY personal_elo DESC, wins DESC, (wins + losses + draws) DESC, best_streak DESC, id ASC
         LIMIT ?`,
        [MIN_GAMES_FOR_LEADERBOARD, TOP_PLAYERS_LIMIT]
      );

      const [countRows] = await pool.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM players WHERE (wins + losses + draws) >= ? AND COALESCE(is_banned, 0) = 0",
        [MIN_GAMES_FOR_LEADERBOARD]
      );

      const players: CachedTopPlayer[] = rows.map((row, idx) => {
        const wins = Math.max(0, Number(row.wins ?? 0));
        const losses = Math.max(0, Number(row.losses ?? 0));
        const draws = Math.max(0, Number(row.draws ?? 0));
        const totalGames = wins + losses + draws;
        const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 1000) / 10 : 0;
        const zillaId = DISTRICT_MAP[row.zilla_id] ? row.zilla_id : "dhaka";

        return {
          id: String(row.id),
          rank: idx + 1,
          nickname: String(row.nickname || "Player"),
          zillaId,
          personalElo: Number(row.personal_elo ?? 1200),
          wins,
          losses,
          draws,
          totalGames,
          winRate,
          winStreak: Math.max(0, Number(row.win_streak ?? 0)),
          bestStreak: Math.max(0, Number(row.best_streak ?? 0)),
          isRegistered: Number(row.is_registered ?? 0) === 1,
        };
      });

      const totalQualified = Number(countRows[0]?.cnt ?? players.length);
      const cutoffElo =
        players.length >= TOP_PLAYERS_LIMIT
          ? players[TOP_PLAYERS_LIMIT - 1].personalElo
          : players.length > 0
            ? players[players.length - 1].personalElo
            : null;

      cached = {
        ts: Date.now(),
        players,
        totalQualified,
        cutoffElo,
      };
      globalThis.__dabaruTopPlayersCache = cached;
    }

    // Prefer authenticated user session cookie; only allow guest ?playerId= when unauthenticated
    const userSession = await getSessionFromCookies(pool, "user");
    const queryPlayerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || null;

    const isSelf = (id: string, isRegistered: boolean): boolean => {
      if (userSession?.playerId) {
        return userSession.playerId === id;
      }
      return Boolean(queryPlayerId) && queryPlayerId === id && !isRegistered;
    };

    // Strip internal player `id` before returning to client
    const publicPlayers: PublicTopPlayer[] = cached.players.map((p) => ({
      rank: p.rank,
      nickname: p.nickname,
      zillaId: p.zillaId,
      personalElo: p.personalElo,
      wins: p.wins,
      losses: p.losses,
      draws: p.draws,
      totalGames: p.totalGames,
      winRate: p.winRate,
      winStreak: p.winStreak,
      bestStreak: p.bestStreak,
      isRegistered: p.isRegistered,
      isCurrentPlayer: isSelf(p.id, p.isRegistered),
    }));

    let myStanding: MyPlayerStanding | null = null;
    const cachedSelf = cached.players.find((p) => isSelf(p.id, p.isRegistered));

    if (cachedSelf) {
      myStanding = {
        qualified: true,
        rank: cachedSelf.rank,
        nickname: cachedSelf.nickname,
        zillaId: cachedSelf.zillaId,
        personalElo: cachedSelf.personalElo,
        wins: cachedSelf.wins,
        losses: cachedSelf.losses,
        draws: cachedSelf.draws,
        totalGames: cachedSelf.totalGames,
        winRate: cachedSelf.winRate,
        winStreak: cachedSelf.winStreak,
        bestStreak: cachedSelf.bestStreak,
        isRegistered: cachedSelf.isRegistered,
        gamesRemaining: 0,
        eloToTop50: 0,
      };
    } else if (userSession?.playerId || queryPlayerId) {
      const targetId = userSession?.playerId || queryPlayerId!;
      const [meRows] = await pool.query<DbLeaderboardRow[]>(
        `SELECT id, nickname, zilla_id, personal_elo, wins, losses, draws,
                win_streak, best_streak, is_registered
         FROM players
         WHERE id = ?
         LIMIT 1`,
        [targetId]
      );

      if (meRows.length > 0) {
        const me = meRows[0];
        const isRegistered = Number(me.is_registered ?? 0) === 1;
        // Never leak a registered player's standing without an authenticated session cookie
        if (userSession?.playerId || !isRegistered) {
          const wins = Math.max(0, Number(me.wins ?? 0));
          const losses = Math.max(0, Number(me.losses ?? 0));
          const draws = Math.max(0, Number(me.draws ?? 0));
          const totalGames = wins + losses + draws;
          const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 1000) / 10 : 0;
          const personalElo = Number(me.personal_elo ?? 1200);
          const bestStreak = Math.max(0, Number(me.best_streak ?? 0));
          const zillaId = DISTRICT_MAP[me.zilla_id] ? me.zilla_id : "dhaka";

          if (totalGames >= MIN_GAMES_FOR_LEADERBOARD) {
            const [aheadRows] = await pool.query<RowDataPacket[]>(
              `SELECT COUNT(*) AS ahead
               FROM players
               WHERE (wins + losses + draws) >= ?
                 AND (
                   personal_elo > ?
                   OR (personal_elo = ? AND wins > ?)
                   OR (personal_elo = ? AND wins = ? AND (wins + losses + draws) > ?)
                   OR (personal_elo = ? AND wins = ? AND (wins + losses + draws) = ? AND best_streak > ?)
                   OR (personal_elo = ? AND wins = ? AND (wins + losses + draws) = ? AND best_streak = ? AND id < ?)
                 )`,
              [
                MIN_GAMES_FOR_LEADERBOARD,
                personalElo,
                personalElo,
                wins,
                personalElo,
                wins,
                totalGames,
                personalElo,
                wins,
                totalGames,
                bestStreak,
                personalElo,
                wins,
                totalGames,
                bestStreak,
                String(me.id),
              ]
            );
            const rank = Number(aheadRows[0]?.ahead ?? 0) + 1;
            const eloToTop50 =
              cached.players.length >= TOP_PLAYERS_LIMIT && cached.cutoffElo !== null
                ? Math.max(0, cached.cutoffElo - personalElo)
                : 0;

            myStanding = {
              qualified: true,
              rank,
              nickname: String(me.nickname || "Player"),
              zillaId,
              personalElo,
              wins,
              losses,
              draws,
              totalGames,
              winRate,
              winStreak: Math.max(0, Number(me.win_streak ?? 0)),
              bestStreak,
              isRegistered,
              gamesRemaining: 0,
              eloToTop50,
            };
          } else {
            myStanding = {
              qualified: false,
              rank: null,
              nickname: String(me.nickname || "Player"),
              zillaId,
              personalElo,
              wins,
              losses,
              draws,
              totalGames,
              winRate,
              winStreak: Math.max(0, Number(me.win_streak ?? 0)),
              bestStreak,
              isRegistered,
              gamesRemaining: Math.max(0, MIN_GAMES_FOR_LEADERBOARD - totalGames),
              eloToTop50: null,
            };
          }
        }
      }
    }

    const payload: PlayersLeaderboardResponse = {
      dbConnected: true,
      dbConfigured: true,
      minGames: MIN_GAMES_FOR_LEADERBOARD,
      players: publicPlayers,
      totalQualified: cached.totalQualified,
      cutoffElo: cached.cutoffElo,
      myStanding,
    };
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[/api/leaderboard/players] DB error:", err);
    const payload: PlayersLeaderboardResponse = {
      dbConnected: false,
      dbConfigured: true,
      minGames: MIN_GAMES_FOR_LEADERBOARD,
      players: [],
      totalQualified: 0,
      cutoffElo: null,
      myStanding: null,
      error: "Query failed",
    };
    return NextResponse.json(payload, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const res = await handleGet(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
