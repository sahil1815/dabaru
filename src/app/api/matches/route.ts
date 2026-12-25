import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICTS, DISTRICT_MAP } from "@/data/districts";
import { AI_OPPONENT_ZILLA_ID } from "@/data/rivals";
import { checkUsernameAvailability, generateUniqueUsername, getSessionFromCookies } from "@/lib/auth";
import {
  calculatePersonalEloDeltaForMatch,
  calculateZillaEloDelta,
  computeNextAiRating,
  INITIAL_AI_RATING,
  MAX_AI_RATING,
  MIN_AI_RATING,
  type MatchOutcome,
} from "@/lib/elo";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";
import { normalizeTimeControl } from "@/lib/timeControls";
import {
  ensureSchema,
  getDhakaDateString,
  getPool,
  isDbConfigured,
  type DbDistrictRow,
  type DbPlayerRow,
  type DbTickerRow,
} from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function computeRanks(rows: DbDistrictRow[]) {
  const sorted = [...rows].sort((a, b) => {
    if (Number(b.elo) !== Number(a.elo)) return Number(b.elo) - Number(a.elo);
    if (Number(b.wins) !== Number(a.wins)) return Number(b.wins) - Number(a.wins);
    return a.name.localeCompare(b.name);
  });
  const rankMap = new Map<string, number>();
  sorted.forEach((r, idx) => rankMap.set(r.id, idx + 1));
  return { sorted, rankMap };
}

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: false, dbConnected: false }, { status: 503 });
  }

  let body: {
    roomId?: string;
    playerId?: string;
    playerName?: string;
    playerZillaId?: string;
    opponentName?: string;
    opponentZillaId?: string;
    opponentElo?: number;
    isAI?: boolean;
    timeControl?: string;
    outcome?: MatchOutcome;
    reason?: string;
    movesCount?: number;
    finalFen?: string;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const playerId = typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
  const rawRoomId = typeof body.roomId === "string" ? body.roomId.trim().slice(0, 32).toUpperCase() : "";
  const playerZillaId =
    typeof body.playerZillaId === "string" && DISTRICT_MAP[body.playerZillaId]
      ? body.playerZillaId
      : "dhaka";
  const isAI = body.isAI === false ? 0 : 1;
  const opponentZillaId = isAI
    ? AI_OPPONENT_ZILLA_ID
    : typeof body.opponentZillaId === "string" && DISTRICT_MAP[body.opponentZillaId]
      ? body.opponentZillaId
      : playerZillaId === "dhaka"
        ? "noakhali"
        : "dhaka";
  const outcome: MatchOutcome =
    body.outcome === "win" || body.outcome === "loss" || body.outcome === "draw"
      ? body.outcome
      : "draw";
  const tc = normalizeTimeControl(body.timeControl);
  const opponentElo = Math.max(
    MIN_AI_RATING,
    Math.min(2800, Math.round(Number(body.opponentElo) || 1200))
  );
  const playerName =
    (typeof body.playerName === "string" ? body.playerName.trim().slice(0, 22) : "") ||
    `${DISTRICT_MAP[playerZillaId].name}Player`;
  const opponentName =
    (typeof body.opponentName === "string" ? body.opponentName.trim().slice(0, 22) : "") ||
    (isAI ? "AI Bot" : "Rival");
  const reason = (typeof body.reason === "string" ? body.reason.trim().slice(0, 48) : "") || "Finished";
  const movesCount = Math.max(0, Math.min(500, Math.round(Number(body.movesCount) || 0)));
  const finalFen = (typeof body.finalFen === "string" ? body.finalFen.trim().slice(0, 128) : "") || "";

  if (!playerId) {
    return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });
  }

  await ensureSchema();
  const pool = getPool();

  const ipRl = await checkRateLimit(pool, {
    scope: "match_ip",
    key: getClientIpHash(req),
    limit: 40,
    windowSec: 300,
  });
  if (!ipRl.allowed) {
    return rateLimitResponse(ipRl.retryAfterSec, "Too many match submissions. Please slow down.");
  }

  // Prefer authenticated session playerId when available
  const userSession = await getSessionFromCookies(pool, "user");
  const effectivePlayerId = userSession?.playerId || playerId;

  const playerRl = await checkRateLimit(pool, {
    scope: "match_player",
    key: effectivePlayerId,
    limit: 6,
    windowSec: 120,
  });
  if (!playerRl.allowed) {
    return rateLimitResponse(
      playerRl.retryAfterSec,
      "Matches are being recorded too quickly. Please wait a moment."
    );
  }

  // Ensure a unique username if inserting a brand-new player row
  const [existsCheck] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM players WHERE id = ? LIMIT 1",
    [effectivePlayerId]
  );
  let insertNick = playerName;
  if (existsCheck.length === 0) {
    const avail = await checkUsernameAvailability(pool, playerName, undefined, playerZillaId);
    if (!avail.available) {
      insertNick = avail.suggestion || (await generateUniqueUsername(pool, playerZillaId));
    }
  }

  const conn = await pool.getConnection();
  const today = getDhakaDateString();

  try {
    await conn.beginTransaction();

    // Ensure player row exists and lock it
    await conn.query(
      `INSERT IGNORE INTO players (id, nickname, username_lower, zilla_id, personal_elo, win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc, last_seen)
       VALUES (?, ?, ?, ?, 1200, 0, 0, 0, ?, 0, 0, 0, ?, NOW())`,
      [effectivePlayerId, insertNick, insertNick.toLowerCase(), playerZillaId, today, tc]
    );

    const [pRows] = await conn.query<DbPlayerRow[]>(
      `SELECT id, nickname, email, is_registered, zilla_id, zilla_changes_used, personal_elo, ai_rating, win_streak, best_streak,
              today_zilla_elo, today_date, wins, losses, draws, preferred_tc
       FROM players WHERE id = ? FOR UPDATE`,
      [effectivePlayerId]
    );
    const player = pRows[0];
    const effectivePlayerName = String(player.nickname || insertNick);
    // Authoritative locked Zilla from DB — NEVER let match payload override an existing player's district
    const lockedPlayerZillaId = DISTRICT_MAP[player.zilla_id] ? player.zilla_id : playerZillaId;

    // Deduplicate district/match/ticker writes for human 1v1 rooms & verify opponent Zilla from room
    let shouldWriteSharedMatch = true;
    let authoritativeOpponentZillaId = opponentZillaId;
    if (!isAI && rawRoomId && !rawRoomId.startsWith("AI-") && !rawRoomId.startsWith("FRIEND-")) {
      const [roomRows] = await conn.query<RowDataPacket[]>(
        "SELECT room_id, recorded, host_id, host_zilla_id, guest_id, guest_zilla_id FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
        [rawRoomId]
      );
      if (roomRows.length > 0) {
        const room = roomRows[0];
        const roomOppZilla =
          effectivePlayerId === String(room.host_id)
            ? String(room.guest_zilla_id || "")
            : String(room.host_zilla_id || "");
        if (DISTRICT_MAP[roomOppZilla]) {
          authoritativeOpponentZillaId = roomOppZilla;
        }
        if (Number(room.recorded) === 1) {
          shouldWriteSharedMatch = false;
        } else {
          await conn.query(
            "UPDATE live_rooms SET status = 'ended', recorded = 1, end_reason = COALESCE(end_reason, ?) WHERE room_id = ?",
            [reason, rawRoomId]
          );
        }
      }
    }

    const [dRows] = await conn.query<DbDistrictRow[]>(
      "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts FOR UPDATE"
    );

    const { sorted: beforeSorted, rankMap: beforeRanks } = computeRanks(dRows);
    const pZilla = dRows.find((d) => d.id === lockedPlayerZillaId) ?? dRows[0];
    // AI opponents NEVER represent any district
    const oZilla = isAI ? null : (dRows.find((d) => d.id === authoritativeOpponentZillaId) ?? dRows[1]);

    const oldRank = beforeRanks.get(pZilla.id) ?? 1;
    const prevStreak = Number(player.win_streak);
    const nextStreak = outcome === "win" ? prevStreak + 1 : 0;
    const prevBestStreak = Number(player.best_streak);
    const nextBestStreak = Math.max(prevBestStreak, nextStreak);
    const prevPersonalElo = Number(player.personal_elo);

    // Authoritative per-player AI ladder rating from DB (starts at 350; win->500/+100; loss->-50)
    const currentAiRating = Math.max(
      MIN_AI_RATING,
      Math.min(MAX_AI_RATING, Number(player.ai_rating ?? INITIAL_AI_RATING))
    );
    const effectiveOpponentElo = isAI ? currentAiRating : opponentElo;
    const nextAiRating = isAI ? computeNextAiRating(currentAiRating, outcome) : currentAiRating;

    const personalDelta = calculatePersonalEloDeltaForMatch(
      prevPersonalElo,
      effectiveOpponentElo,
      outcome,
      Boolean(isAI)
    );
    const newPersonalElo = Math.max(400, prevPersonalElo + personalDelta);

    const zillaDelta = calculateZillaEloDelta(
      Number(pZilla.elo),
      oZilla ? Number(oZilla.elo) : effectiveOpponentElo,
      outcome,
      nextStreak
    );
    const oppZillaDelta = oZilla
      ? outcome === "win"
        ? -Math.max(4, Math.round(zillaDelta * 0.65))
        : outcome === "loss"
          ? Math.max(5, Math.round(Math.abs(zillaDelta) * 0.8))
          : -zillaDelta
      : 0;

    const baseToday = player.today_date === today ? Number(player.today_zilla_elo) : 0;
    const nextToday = baseToday + zillaDelta;

    // Always update this player's own stats row (NEVER modify zilla_id or unique nickname)
    await conn.query(
      `UPDATE players
       SET personal_elo = ?, ai_rating = ?, win_streak = ?, best_streak = ?,
           today_zilla_elo = ?, today_date = ?,
           wins = wins + ?, losses = losses + ?, draws = draws + ?,
           preferred_tc = ?, last_seen = NOW()
       WHERE id = ?`,
      [
        newPersonalElo,
        nextAiRating,
        nextStreak,
        nextBestStreak,
        nextToday,
        today,
        outcome === "win" ? 1 : 0,
        outcome === "loss" ? 1 : 0,
        outcome === "draw" ? 1 : 0,
        tc,
        effectivePlayerId,
      ]
    );

    let newPlayerZillaElo = Number(pZilla.elo);
    let newRank = oldRank;
    let overtakenName: string | null = null;
    let afterRows: DbDistrictRow[] = dRows;

    if (shouldWriteSharedMatch) {
      // Single batched UPDATE for prev_rank snapshot (1 round-trip instead of 64!)
      const toUpdate = beforeSorted.filter((d) => Number(d.prev_rank) !== (beforeRanks.get(d.id) ?? 32));
      if (toUpdate.length > 0) {
        const caseParts: string[] = [];
        const params: Array<string | number> = [];
        const ids: string[] = [];
        for (const d of toUpdate) {
          const r = beforeRanks.get(d.id) ?? 32;
          caseParts.push("WHEN ? THEN ?");
          params.push(d.id, r);
          ids.push(d.id);
        }
        const inPlaceholders = ids.map(() => "?").join(",");
        params.push(...ids);
        await conn.query(
          `UPDATE districts SET prev_rank = CASE id ${caseParts.join(" ")} END WHERE id IN (${inPlaceholders})`,
          params
        );
      }

      // Apply ELO & W/L/D to player's Zilla
      newPlayerZillaElo = Math.max(800, Number(pZilla.elo) + zillaDelta);
      await conn.query(
        `UPDATE districts
         SET elo = ?, wins = wins + ?, losses = losses + ?, draws = draws + ?
         WHERE id = ?`,
        [
          newPlayerZillaElo,
          outcome === "win" ? 1 : 0,
          outcome === "loss" ? 1 : 0,
          outcome === "draw" ? 1 : 0,
          pZilla.id,
        ]
      );

      // Apply ELO & W/L/D to opponent's Zilla ONLY for real human-vs-human matches
      if (!isAI && oZilla && oZilla.id !== pZilla.id) {
        const newOppZillaElo = Math.max(800, Number(oZilla.elo) + oppZillaDelta);
        await conn.query(
          `UPDATE districts
           SET elo = ?, wins = wins + ?, losses = losses + ?, draws = draws + ?
           WHERE id = ?`,
          [
            newOppZillaElo,
            outcome === "loss" ? 1 : 0,
            outcome === "win" ? 1 : 0,
            outcome === "draw" ? 1 : 0,
            oZilla.id,
          ]
        );
      }

      // Recompute ranks after update
      const [freshRows] = await conn.query<DbDistrictRow[]>(
        "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts"
      );
      afterRows = freshRows;
      const { rankMap: afterRanks } = computeRanks(afterRows);
      newRank = afterRanks.get(pZilla.id) ?? oldRank;

      if (newRank < oldRank) {
        const passed = beforeSorted.find((z) => (beforeRanks.get(z.id) ?? 0) === newRank);
        if (passed && passed.id !== pZilla.id) {
          overtakenName = passed.name;
        }
      }

      // Insert real match record (single row per match, including 1v1 roomId)
      await conn.query(
        `INSERT INTO matches
         (room_id, player_id, player_name, player_zilla_id, opponent_name, opponent_zilla_id, opponent_elo,
          is_ai, time_control, outcome, reason, personal_delta, zilla_delta, moves_count, final_fen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rawRoomId || null,
          effectivePlayerId,
          effectivePlayerName,
          pZilla.id,
          opponentName,
          oZilla ? oZilla.id : AI_OPPONENT_ZILLA_ID,
          effectiveOpponentElo,
          isAI,
          tc,
          outcome,
          reason,
          personalDelta,
          zillaDelta,
          movesCount,
          finalFen,
        ]
      );

      // Insert real ticker event
      let tickerText: string;
      let tickerType = "match";
      if (overtakenName) {
        tickerText = `🚨 ${pZilla.name} just passed ${overtakenName} for #${newRank} after ${effectivePlayerName}'s win!`;
        tickerType = "overtake";
      } else if (outcome === "win" && nextStreak >= 3) {
        tickerText = `🔥 ${effectivePlayerName} is on a ${nextStreak}-game streak for ${pZilla.name} (+${zillaDelta} ELO)!`;
        tickerType = "streak";
      } else if (outcome === "win") {
        tickerText = oZilla
          ? `⚔️ ${effectivePlayerName} (${pZilla.name}) defeated ${opponentName} (${oZilla.name}) in ${tc} (+${zillaDelta} ELO)!`
          : `⚔️ ${effectivePlayerName} (${pZilla.name}) defeated ${opponentName} (AI) in ${tc} (+${zillaDelta} ELO)!`;
      } else if (outcome === "loss") {
        tickerText = oZilla
          ? `💥 ${opponentName} (${oZilla.name}) beat ${effectivePlayerName} (${pZilla.name}) in ${tc}!`
          : `💥 ${opponentName} (AI) beat ${effectivePlayerName} (${pZilla.name}) in ${tc} (${zillaDelta} ELO)!`;
        tickerType = "upset";
      } else {
        tickerText = oZilla
          ? `🤝 ${pZilla.name} and ${oZilla.name} fought to a draw in ${tc}!`
          : `🤝 ${effectivePlayerName} (${pZilla.name}) drew against ${opponentName} (AI) in ${tc}!`;
      }

      await conn.query("INSERT INTO ticker_events (text, type) VALUES (?, ?)", [
        tickerText.slice(0, 255),
        tickerType,
      ]);
    } else {
      // Second player in an already-recorded 1v1 human room: return current live district state
      const [freshRows] = await conn.query<DbDistrictRow[]>(
        "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts"
      );
      afterRows = freshRows;
      const afterPZilla = afterRows.find((d) => d.id === pZilla.id) ?? pZilla;
      newPlayerZillaElo = Number(afterPZilla.elo);
      const { rankMap: afterRanks } = computeRanks(afterRows);
      newRank = afterRanks.get(pZilla.id) ?? oldRank;
    }

    await conn.commit();
    (globalThis as { __dabaruSharedStateCache?: unknown }).__dabaruSharedStateCache = undefined;

    // Fetch fresh summary to return atomically
    const [sessionRows] = await pool.query<RowDataPacket[]>(
      `SELECT zilla_id, COUNT(*) AS cnt FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 60 SECOND) GROUP BY zilla_id`
    );
    const activeByZilla: Record<string, number> = {};
    for (const r of sessionRows) activeByZilla[String(r.zilla_id)] = Number(r.cnt ?? 0);

    const standings: Record<
      string,
      {
        id: string;
        elo: number;
        wins: number;
        losses: number;
        draws: number;
        prevRank: number;
        activePlayers: number;
      }
    > = {};
    const afterById = new Map(afterRows.map((r) => [r.id, r]));
    for (const d of DISTRICTS) {
      const row = afterById.get(d.id);
      standings[d.id] = {
        id: d.id,
        elo: row ? Number(row.elo) : 1200,
        wins: row ? Number(row.wins) : 0,
        losses: row ? Number(row.losses) : 0,
        draws: row ? Number(row.draws) : 0,
        prevRank: row ? Number(row.prev_rank) : 32,
        activePlayers: activeByZilla[d.id] ?? 0,
      };
    }

    const [tickerRows] = await pool.query<DbTickerRow[]>(
      "SELECT id, text, type, created_at FROM ticker_events ORDER BY id DESC LIMIT 18"
    );
    const [mcRows] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM matches");

    return NextResponse.json({
      ok: true,
      dbConnected: true,
      deduplicated: !shouldWriteSharedMatch,
      impact: {
        outcome,
        personalDelta,
        newPersonalElo,
        zillaDelta,
        newZillaElo: newPlayerZillaElo,
        oldRank: shouldWriteSharedMatch ? oldRank : Number(pZilla.prev_rank) || oldRank,
        newRank,
        rankDelta: (shouldWriteSharedMatch ? oldRank : Number(pZilla.prev_rank) || oldRank) - newRank,
        opponentZillaId: oZilla ? oZilla.id : null,
        opponentZillaDelta: oZilla ? oppZillaDelta : 0,
        overtakenName,
      },
      profile: {
        nickname: effectivePlayerName,
        zillaId: lockedPlayerZillaId,
        zillaChangesUsed: Math.max(0, Number(player.zilla_changes_used ?? 0)),
        personalElo: newPersonalElo,
        aiRating: nextAiRating,
        winStreak: nextStreak,
        bestStreak: nextBestStreak,
        todayZillaElo: nextToday,
        wins: Number(player.wins) + (outcome === "win" ? 1 : 0),
        losses: Number(player.losses) + (outcome === "loss" ? 1 : 0),
        draws: Number(player.draws) + (outcome === "draw" ? 1 : 0),
        preferredTimeControl: tc,
        onboarded: true,
        isRegistered: Number(player.is_registered ?? 0) === 1,
        email: player.email ? String(player.email) : null,
      },
      standings,
      ticker: tickerRows.map((t) => ({
        id: `db-${t.id}`,
        text: t.text,
        type: t.type,
        timestamp: new Date(t.created_at).getTime(),
      })),
      totalMatches: Number(mcRows[0]?.cnt ?? 0),
    });
  } catch (err) {
    await conn.rollback();
    console.error("[/api/matches] DB error:", err);
    return NextResponse.json({ ok: false, error: "Failed to save match" }, { status: 500 });
  } finally {
    conn.release();
  }
}
