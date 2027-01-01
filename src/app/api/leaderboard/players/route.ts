import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getGuestIdFromCookies, getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, hasPlayersTotalGamesColumn, isDbConfigured } from "@/lib/db";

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
  onlineStatus: "online" | "playing" | "offline";
  friendStatus: "none" | "friend" | "outgoing" | "incoming";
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
  is_banned?: number;
}

function compareLeaderboardEntries(a: CachedTopPlayer, b: CachedTopPlayer): number {
  if (b.personalElo !== a.personalElo) return b.personalElo - a.personalElo;
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (b.totalGames !== a.totalGames) return b.totalGames - a.totalGames;
  if (b.bestStreak !== a.bestStreak) return b.bestStreak - a.bestStreak;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function rowToCachedTopPlayer(row: DbLeaderboardRow, rank: number): CachedTopPlayer {
  const wins = Math.max(0, Number(row.wins ?? 0));
  const losses = Math.max(0, Number(row.losses ?? 0));
  const draws = Math.max(0, Number(row.draws ?? 0));
  const totalGames = wins + losses + draws;
  const winRate = totalGames > 0 ? Math.round((wins / totalGames) * 1000) / 10 : 0;
  const zillaId = DISTRICT_MAP[row.zilla_id] ? row.zilla_id : "dhaka";

  return {
    id: String(row.id),
    rank,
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
    const totalGamesExpr = hasPlayersTotalGamesColumn()
      ? "total_games"
      : "(wins + losses + draws)";

    let cached = globalThis.__dabaruTopPlayersCache;
    if (!cached || Date.now() - cached.ts >= TOP_PLAYERS_CACHE_TTL_MS) {
      const [rows] = await pool.query<DbLeaderboardRow[]>(
        `SELECT id, nickname, zilla_id, personal_elo, wins, losses, draws,
                win_streak, best_streak, is_registered
         FROM players
         WHERE ${totalGamesExpr} >= ?
           AND COALESCE(is_banned, 0) = 0
         ORDER BY personal_elo DESC, wins DESC, ${totalGamesExpr} DESC, best_streak DESC, id ASC
         LIMIT ?`,
        [MIN_GAMES_FOR_LEADERBOARD, TOP_PLAYERS_LIMIT]
      );

      const [countRows] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM players WHERE ${totalGamesExpr} >= ? AND COALESCE(is_banned, 0) = 0`,
        [MIN_GAMES_FOR_LEADERBOARD]
      );

      const players: CachedTopPlayer[] = rows.map((row, idx) =>
        rowToCachedTopPlayer(row, idx + 1)
      );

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

    // Prefer authenticated user session cookie, then signed guest cookie, then query fallback
    const userSession = await getSessionFromCookies(pool, "user");
    const guestCookieId = userSession?.playerId ? null : await getGuestIdFromCookies();
    const queryPlayerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || null;
    const targetId = userSession?.playerId || guestCookieId || queryPlayerId;

    let reconciledPlayers: CachedTopPlayer[] = cached.players;
    let totalQualified = cached.totalQualified;
    let cutoffElo = cached.cutoffElo;
    let myStanding: MyPlayerStanding | null = null;

    if (targetId) {
      const [meRows] = await pool.query<DbLeaderboardRow[]>(
        `SELECT id, nickname, zilla_id, personal_elo, wins, losses, draws,
                win_streak, best_streak, is_registered, COALESCE(is_banned, 0) AS is_banned
         FROM players
         WHERE id = ?
         LIMIT 1`,
        [targetId]
      );

      if (meRows.length > 0) {
        const me = meRows[0];
        const isRegistered = Number(me.is_registered ?? 0) === 1;
        const isBanned = Number(me.is_banned ?? 0) === 1;

        // Never leak a registered player's standing without an authenticated session cookie
        if (userSession?.playerId || !isRegistered) {
          const livePlayer = rowToCachedTopPlayer(me, 0);
          const wasInCache = cached.players.some((p) => p.id === livePlayer.id);
          const withoutSelf = cached.players.filter((p) => p.id !== livePlayer.id);

          if (!isBanned && livePlayer.totalGames >= MIN_GAMES_FOR_LEADERBOARD) {
            const lastWithoutSelf =
              withoutSelf.length >= TOP_PLAYERS_LIMIT
                ? withoutSelf[TOP_PLAYERS_LIMIT - 1]
                : null;
            const qualifiesForTop50 =
              withoutSelf.length < TOP_PLAYERS_LIMIT ||
              !lastWithoutSelf ||
              compareLeaderboardEntries(livePlayer, lastWithoutSelf) < 0;

            if (qualifiesForTop50) {
              const merged = [...withoutSelf, livePlayer]
                .sort(compareLeaderboardEntries)
                .slice(0, TOP_PLAYERS_LIMIT)
                .map((p, idx) => ({ ...p, rank: idx + 1 }));
              reconciledPlayers = merged;
              if (!wasInCache && withoutSelf.length < TOP_PLAYERS_LIMIT) {
                totalQualified += 1;
              }
              cutoffElo =
                reconciledPlayers.length >= TOP_PLAYERS_LIMIT
                  ? reconciledPlayers[TOP_PLAYERS_LIMIT - 1].personalElo
                  : reconciledPlayers.length > 0
                    ? reconciledPlayers[reconciledPlayers.length - 1].personalElo
                    : null;
            } else if (wasInCache) {
              reconciledPlayers = withoutSelf.map((p, idx) => ({ ...p, rank: idx + 1 }));
              cutoffElo =
                reconciledPlayers.length >= TOP_PLAYERS_LIMIT
                  ? reconciledPlayers[TOP_PLAYERS_LIMIT - 1].personalElo
                  : reconciledPlayers.length > 0
                    ? reconciledPlayers[reconciledPlayers.length - 1].personalElo
                    : null;
            }

            const myEntry = reconciledPlayers.find((p) => p.id === livePlayer.id);
            if (myEntry) {
              myStanding = {
                qualified: true,
                rank: myEntry.rank,
                nickname: myEntry.nickname,
                zillaId: myEntry.zillaId,
                personalElo: myEntry.personalElo,
                wins: myEntry.wins,
                losses: myEntry.losses,
                draws: myEntry.draws,
                totalGames: myEntry.totalGames,
                winRate: myEntry.winRate,
                winStreak: myEntry.winStreak,
                bestStreak: myEntry.bestStreak,
                isRegistered: myEntry.isRegistered,
                gamesRemaining: 0,
                eloToTop50: 0,
              };
            } else {
              const [aheadRows] = await pool.query<RowDataPacket[]>(
                `SELECT COUNT(*) AS ahead
                 FROM players
                 WHERE ${totalGamesExpr} >= ?
                   AND COALESCE(is_banned, 0) = 0
                   AND (
                     personal_elo > ?
                     OR (personal_elo = ? AND wins > ?)
                     OR (personal_elo = ? AND wins = ? AND ${totalGamesExpr} > ?)
                     OR (personal_elo = ? AND wins = ? AND ${totalGamesExpr} = ? AND best_streak > ?)
                     OR (personal_elo = ? AND wins = ? AND ${totalGamesExpr} = ? AND best_streak = ? AND id < ?)
                   )`,
                [
                  MIN_GAMES_FOR_LEADERBOARD,
                  livePlayer.personalElo,
                  livePlayer.personalElo,
                  livePlayer.wins,
                  livePlayer.personalElo,
                  livePlayer.wins,
                  livePlayer.totalGames,
                  livePlayer.personalElo,
                  livePlayer.wins,
                  livePlayer.totalGames,
                  livePlayer.bestStreak,
                  livePlayer.personalElo,
                  livePlayer.wins,
                  livePlayer.totalGames,
                  livePlayer.bestStreak,
                  livePlayer.id,
                ]
              );
              const rank = Number(aheadRows[0]?.ahead ?? 0) + 1;
              const eloToTop50 =
                reconciledPlayers.length >= TOP_PLAYERS_LIMIT && cutoffElo !== null
                  ? Math.max(0, cutoffElo - livePlayer.personalElo)
                  : 0;

              myStanding = {
                qualified: true,
                rank,
                nickname: livePlayer.nickname,
                zillaId: livePlayer.zillaId,
                personalElo: livePlayer.personalElo,
                wins: livePlayer.wins,
                losses: livePlayer.losses,
                draws: livePlayer.draws,
                totalGames: livePlayer.totalGames,
                winRate: livePlayer.winRate,
                winStreak: livePlayer.winStreak,
                bestStreak: livePlayer.bestStreak,
                isRegistered: livePlayer.isRegistered,
                gamesRemaining: 0,
                eloToTop50,
              };
            }
          } else {
            if (wasInCache) {
              reconciledPlayers = withoutSelf.map((p, idx) => ({ ...p, rank: idx + 1 }));
              totalQualified = Math.max(0, totalQualified - 1);
              cutoffElo =
                reconciledPlayers.length >= TOP_PLAYERS_LIMIT
                  ? reconciledPlayers[TOP_PLAYERS_LIMIT - 1].personalElo
                  : reconciledPlayers.length > 0
                    ? reconciledPlayers[reconciledPlayers.length - 1].personalElo
                    : null;
            }
            if (!isBanned) {
              myStanding = {
                qualified: false,
                rank: null,
                nickname: livePlayer.nickname,
                zillaId: livePlayer.zillaId,
                personalElo: livePlayer.personalElo,
                wins: livePlayer.wins,
                losses: livePlayer.losses,
                draws: livePlayer.draws,
                totalGames: livePlayer.totalGames,
                winRate: livePlayer.winRate,
                winStreak: livePlayer.winStreak,
                bestStreak: livePlayer.bestStreak,
                isRegistered: livePlayer.isRegistered,
                gamesRemaining: Math.max(0, MIN_GAMES_FOR_LEADERBOARD - livePlayer.totalGames),
                eloToTop50: null,
              };
            }
          }
        }
      }
    }

    const isSelf = (id: string, isRegistered: boolean): boolean => {
      if (userSession?.playerId) {
        return userSession.playerId === id;
      }
      return Boolean(targetId) && targetId === id && !isRegistered;
    };

    // Live online status + friendship state for visible leaderboard rows (small single batched query each)
    const onlineById = new Map<string, "online" | "playing">();
    const friendStatusById = new Map<string, "friend" | "outgoing" | "incoming">();
    const visibleIds = reconciledPlayers.map((p) => p.id);
    if (visibleIds.length > 0) {
      try {
        const placeholders = visibleIds.map(() => "?").join(",");
        const [sessRows] = await pool.query<RowDataPacket[]>(
          `SELECT player_id, activity
           FROM active_sessions
           WHERE player_id IN (${placeholders})
             AND last_seen >= (NOW() - INTERVAL 90 SECOND)`,
          visibleIds
        );
        for (const sr of sessRows) {
          const pid = String(sr.player_id || "");
          if (!pid) continue;
          const isPlaying = String(sr.activity || "") === "playing";
          if (isPlaying || !onlineById.has(pid)) {
            onlineById.set(pid, isPlaying ? "playing" : "online");
          }
        }
      } catch {
        // Non-fatal: leaderboard still renders without presence dots
      }

      if (userSession?.playerId) {
        try {
          const placeholders = visibleIds.map(() => "?").join(",");
          const [fRows] = await pool.query<RowDataPacket[]>(
            `SELECT requester_id, addressee_id, status
             FROM friendships
             WHERE status IN ('pending', 'accepted')
               AND (
                 (requester_id = ? AND addressee_id IN (${placeholders}))
                 OR (addressee_id = ? AND requester_id IN (${placeholders}))
               )`,
            [userSession.playerId, ...visibleIds, userSession.playerId, ...visibleIds]
          );
          for (const fr of fRows) {
            const reqId = String(fr.requester_id);
            const addrId = String(fr.addressee_id);
            const otherId = reqId === userSession.playerId ? addrId : reqId;
            if (String(fr.status) === "accepted") {
              friendStatusById.set(otherId, "friend");
            } else {
              friendStatusById.set(otherId, reqId === userSession.playerId ? "outgoing" : "incoming");
            }
          }
        } catch {
          // Non-fatal: leaderboard still renders if friendships table is still bootstrapping
        }
      }
    }

    // Strip internal player `id` before returning to client
    const publicPlayers: PublicTopPlayer[] = reconciledPlayers.map((p) => ({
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
      onlineStatus: onlineById.get(p.id) ?? "offline",
      friendStatus: friendStatusById.get(p.id) ?? "none",
    }));

    const payload: PlayersLeaderboardResponse = {
      dbConnected: true,
      dbConfigured: true,
      minGames: MIN_GAMES_FOR_LEADERBOARD,
      players: publicPlayers,
      totalQualified,
      cutoffElo,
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
