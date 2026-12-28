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

async function handlePost(req: NextRequest) {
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
    matchMode?: string;
    timeControl?: string;
    outcome?: MatchOutcome;
    reason?: string;
    movesCount?: number;
    finalFen?: string;
    playerColor?: "w" | "b";
    movesSan?: string;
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
  const playerColor: "w" | "b" | null =
    body.playerColor === "w" || body.playerColor === "b" ? body.playerColor : null;
  const movesSan =
    typeof body.movesSan === "string" ? body.movesSan.trim().slice(0, 8000) || null : null;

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
              today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen
       FROM players WHERE id = ? FOR UPDATE`,
      [effectivePlayerId]
    );
    const player = pRows[0];
    const effectivePlayerName = String(player.nickname || insertNick);
    // Authoritative locked Zilla from DB — NEVER let match payload override an existing player's district
    const lockedPlayerZillaId = DISTRICT_MAP[player.zilla_id] ? player.zilla_id : playerZillaId;

    // Deduplicate district/match/ticker & per-player stats writes for human 1v1 rooms
    // using recorded as a backwards-compatible bitmask:
    //   bit 1 = shared match/district/ticker written
    //   bit 2 = host player's personal stats written
    //   bit 4 = guest player's personal stats written
    let shouldWriteSharedMatch = true;
    let alreadyRecordedForPlayer = false;
    let authoritativeOpponentZillaId = opponentZillaId;
    let authoritativeOpponentElo = opponentElo;
    let authoritativeOpponentId: string | null = null;
    let authoritativeMatchMode: "ai" | "queue" | "friend" = isAI
      ? "ai"
      : body.matchMode === "friend"
        ? "friend"
        : body.matchMode === "queue"
          ? "queue"
          : rawRoomId.length === 6 || rawRoomId.startsWith("FRIEND-")
            ? "friend"
            : "queue";
    if (!isAI && rawRoomId && !rawRoomId.startsWith("AI-") && !rawRoomId.startsWith("FRIEND-")) {
      const [roomRows] = await conn.query<RowDataPacket[]>(
        "SELECT room_id, mode, recorded, host_id, host_zilla_id, host_elo, guest_id, guest_zilla_id, guest_elo FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE",
        [rawRoomId]
      );
      if (roomRows.length > 0) {
        const room = roomRows[0];
        const isHost = effectivePlayerId === String(room.host_id);
        const isGuest = effectivePlayerId === String(room.guest_id || "");
        const playerBit = isHost ? 2 : isGuest ? 4 : 0;
        const recordedFlags = Number(room.recorded ?? 0);

        authoritativeMatchMode = String(room.mode) === "friend" ? "friend" : "queue";
        authoritativeOpponentId = isHost
          ? (room.guest_id ? String(room.guest_id) : null)
          : String(room.host_id);

        const roomOppZilla = isHost
          ? String(room.guest_zilla_id || "")
          : String(room.host_zilla_id || "");
        if (DISTRICT_MAP[roomOppZilla]) {
          authoritativeOpponentZillaId = roomOppZilla;
        }
        const rawRoomOppElo = isHost ? room.guest_elo : room.host_elo;
        if (rawRoomOppElo !== null && rawRoomOppElo !== undefined && Number.isFinite(Number(rawRoomOppElo))) {
          authoritativeOpponentElo = Math.max(
            MIN_AI_RATING,
            Math.min(2800, Math.round(Number(rawRoomOppElo)))
          );
        }

        if (playerBit !== 0 && (recordedFlags & playerBit) !== 0) {
          alreadyRecordedForPlayer = true;
          shouldWriteSharedMatch = false;
        } else {
          shouldWriteSharedMatch = (recordedFlags & 1) === 0;
          const nextFlags = recordedFlags | 1 | playerBit;
          await conn.query(
            "UPDATE live_rooms SET status = 'ended', recorded = ?, end_reason = COALESCE(end_reason, ?) WHERE room_id = ?",
            [nextFlags, reason, rawRoomId]
          );
        }
      }
    }

    const [dRows] = await conn.query<DbDistrictRow[]>(
      "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts"
    );

    const { sorted: beforeSorted, rankMap: beforeRanks } = computeRanks(dRows);
    const pZilla = dRows.find((d) => d.id === lockedPlayerZillaId) ?? dRows[0];
    // AI opponents NEVER represent any district
    const oZilla = isAI ? null : (dRows.find((d) => d.id === authoritativeOpponentZillaId) ?? dRows[1]);
    const isSameZillaMatch = !isAI && Boolean(oZilla) && oZilla!.id === pZilla.id;

    const oldRank = beforeRanks.get(pZilla.id) ?? 1;
    const prevStreak = Number(player.win_streak);
    const prevBestStreak = Number(player.best_streak);
    const prevPersonalElo = Number(player.personal_elo);

    // Authoritative per-player AI ladder rating from DB (starts at 350; win->500/+100; loss->-50)
    const currentAiRating = Math.max(
      MIN_AI_RATING,
      Math.min(MAX_AI_RATING, Number(player.ai_rating ?? INITIAL_AI_RATING))
    );
    const effectiveOpponentElo = isAI ? currentAiRating : authoritativeOpponentElo;
    const nextAiRating =
      alreadyRecordedForPlayer || !isAI
        ? currentAiRating
        : computeNextAiRating(currentAiRating, outcome);

    const nextStreak = alreadyRecordedForPlayer
      ? prevStreak
      : outcome === "win"
        ? prevStreak + 1
        : 0;
    const nextBestStreak = alreadyRecordedForPlayer
      ? prevBestStreak
      : Math.max(prevBestStreak, nextStreak);

    const personalDelta = alreadyRecordedForPlayer
      ? 0
      : calculatePersonalEloDeltaForMatch(
          prevPersonalElo,
          effectiveOpponentElo,
          outcome,
          Boolean(isAI)
        );
    const newPersonalElo = alreadyRecordedForPlayer
      ? prevPersonalElo
      : Math.max(400, prevPersonalElo + personalDelta);

    const zillaDelta =
      alreadyRecordedForPlayer || isSameZillaMatch
        ? 0
        : calculateZillaEloDelta(
            Number(pZilla.elo),
            oZilla ? Number(oZilla.elo) : effectiveOpponentElo,
            outcome,
            nextStreak
          );
    const oppZillaDelta =
      alreadyRecordedForPlayer || isSameZillaMatch
        ? 0
        : oZilla
          ? outcome === "win"
            ? -Math.max(4, Math.round(zillaDelta * 0.65))
            : outcome === "loss"
              ? Math.max(5, Math.round(Math.abs(zillaDelta) * 0.8))
              : -zillaDelta
          : 0;

    const baseToday = player.today_date === today ? Number(player.today_zilla_elo) : 0;
    const nextToday = alreadyRecordedForPlayer ? baseToday : baseToday + zillaDelta;
    const finalWins = Number(player.wins) + (!alreadyRecordedForPlayer && outcome === "win" ? 1 : 0);
    const finalLosses = Number(player.losses) + (!alreadyRecordedForPlayer && outcome === "loss" ? 1 : 0);
    const finalDraws = Number(player.draws) + (!alreadyRecordedForPlayer && outcome === "draw" ? 1 : 0);

    // Always update this player's own stats row unless this exact (room_id, player_id) was already recorded
    if (!alreadyRecordedForPlayer) {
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
    }

    let newPlayerZillaElo = Number(pZilla.elo);
    let newRank = oldRank;
    let overtakenName: string | null = null;
    let afterRows: DbDistrictRow[] = dRows;

    if (shouldWriteSharedMatch) {
      if (!isSameZillaMatch) {
        // Lock ONLY the 1–2 affected district rows (sorted alphabetically to avoid deadlocks)
        const targetIds =
          !isAI && oZilla && oZilla.id !== pZilla.id
            ? [pZilla.id, oZilla.id].sort()
            : [pZilla.id];
        const inPlaceholders = targetIds.map(() => "?").join(",");
        const [lockedRows] = await conn.query<DbDistrictRow[]>(
          `SELECT id, elo, wins, losses, draws FROM districts WHERE id IN (${inPlaceholders}) FOR UPDATE`,
          targetIds
        );
        const lockedById = new Map(lockedRows.map((r) => [String(r.id), r]));
        const lockedP = lockedById.get(pZilla.id) ?? pZilla;
        const lockedO = oZilla && oZilla.id !== pZilla.id ? (lockedById.get(oZilla.id) ?? oZilla) : null;

        // Apply ELO, W/L/D & prev_rank snapshot to player's Zilla
        const pPrevRank = beforeRanks.get(pZilla.id) ?? 32;
        const pWinInc = outcome === "win" ? 1 : 0;
        const pLossInc = outcome === "loss" ? 1 : 0;
        const pDrawInc = outcome === "draw" ? 1 : 0;
        newPlayerZillaElo = Math.max(800, Number(lockedP.elo) + zillaDelta);
        await conn.query(
          `UPDATE districts
           SET elo = ?, wins = wins + ?, losses = losses + ?, draws = draws + ?, prev_rank = ?
           WHERE id = ?`,
          [newPlayerZillaElo, pWinInc, pLossInc, pDrawInc, pPrevRank, pZilla.id]
        );

        // Apply ELO, W/L/D & prev_rank snapshot to opponent's Zilla ONLY for real human-vs-human matches
        let newOppZillaElo: number | null = null;
        let oWinInc = 0;
        let oLossInc = 0;
        let oDrawInc = 0;
        let oPrevRank = 32;
        if (!isAI && oZilla && lockedO && oZilla.id !== pZilla.id) {
          oPrevRank = beforeRanks.get(oZilla.id) ?? 32;
          oWinInc = outcome === "loss" ? 1 : 0;
          oLossInc = outcome === "win" ? 1 : 0;
          oDrawInc = outcome === "draw" ? 1 : 0;
          newOppZillaElo = Math.max(800, Number(lockedO.elo) + oppZillaDelta);
          await conn.query(
            `UPDATE districts
             SET elo = ?, wins = wins + ?, losses = losses + ?, draws = draws + ?, prev_rank = ?
             WHERE id = ?`,
            [newOppZillaElo, oWinInc, oLossInc, oDrawInc, oPrevRank, oZilla.id]
          );
        }

        // Compute updated ranks in memory from the 1–2 modified rows (saves a second full-table read)
        afterRows = dRows.map((row) => {
          if (row.id === pZilla.id) {
            return {
              ...row,
              elo: newPlayerZillaElo,
              wins: Number(lockedP.wins) + pWinInc,
              losses: Number(lockedP.losses) + pLossInc,
              draws: Number(lockedP.draws) + pDrawInc,
              prev_rank: pPrevRank,
            };
          }
          if (oZilla && newOppZillaElo !== null && lockedO && row.id === oZilla.id) {
            return {
              ...row,
              elo: newOppZillaElo,
              wins: Number(lockedO.wins) + oWinInc,
              losses: Number(lockedO.losses) + oLossInc,
              draws: Number(lockedO.draws) + oDrawInc,
              prev_rank: oPrevRank,
            };
          }
          return row;
        });
        const { rankMap: afterRanks } = computeRanks(afterRows);
        newRank = afterRanks.get(pZilla.id) ?? oldRank;

        if (newRank < oldRank) {
          const passed = beforeSorted.find((z) => (beforeRanks.get(z.id) ?? 0) === newRank);
          if (passed && passed.id !== pZilla.id) {
            overtakenName = passed.name;
          }
        }
      }

      // Insert real match record (single row per match, including 1v1 roomId, authoritative match mode & replay SAN)
      await conn.query(
        `INSERT INTO matches
         (room_id, player_id, player_name, player_zilla_id, opponent_id, opponent_name, opponent_zilla_id, opponent_elo,
          is_ai, match_mode, time_control, outcome, reason, personal_delta, zilla_delta, moves_count, final_fen,
          player_color, player_elo, moves_san)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rawRoomId || null,
          effectivePlayerId,
          effectivePlayerName,
          pZilla.id,
          authoritativeOpponentId,
          opponentName,
          oZilla ? oZilla.id : AI_OPPONENT_ZILLA_ID,
          effectiveOpponentElo,
          isAI,
          authoritativeMatchMode,
          tc,
          outcome,
          reason,
          personalDelta,
          zillaDelta,
          movesCount,
          finalFen,
          playerColor,
          prevPersonalElo,
          movesSan,
        ]
      );

      if (authoritativeMatchMode === "friend" && rawRoomId) {
        await conn.query(
          `UPDATE friend_room_logs
           SET status = 'completed',
               completed_at = COALESCE(completed_at, NOW())
           WHERE room_id = ?`,
          [rawRoomId]
        );
      }

      // Insert real ticker event
      let tickerText: string;
      let tickerType = "match";
      if (isSameZillaMatch) {
        tickerText = `🤝 Friendly ${pZilla.name} duel: ${effectivePlayerName} vs ${opponentName} in ${tc}!`;
      } else if (overtakenName) {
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
      // Second player in an already-recorded 1v1 human room: persist their personal delta & backfill replay SAN
      if (!alreadyRecordedForPlayer && rawRoomId && !isAI) {
        await conn.query(
          `UPDATE matches
           SET opponent_personal_delta = COALESCE(opponent_personal_delta, ?),
               moves_san = CASE WHEN moves_san IS NULL OR moves_san = '' THEN ? ELSE moves_san END
           WHERE room_id = ? AND opponent_id = ?`,
          [personalDelta, movesSan, rawRoomId, effectivePlayerId]
        );
      }
      // Return current live district state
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
    (globalThis as { __dabaruTopPlayersCache?: unknown }).__dabaruTopPlayersCache = undefined;

    // Fetch fresh summary using the already-held connection (avoids pool exhaustion under concurrent match finishes)
    const [sessionRows] = await conn.query<RowDataPacket[]>(
      `SELECT zilla_id, COUNT(*) AS cnt FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 90 SECOND) GROUP BY zilla_id`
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

    const [tickerRows] = await conn.query<DbTickerRow[]>(
      "SELECT id, text, type, created_at FROM ticker_events ORDER BY id DESC LIMIT 18"
    );
    const [mcRows] = await conn.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM matches");

    return NextResponse.json({
      ok: true,
      dbConnected: true,
      deduplicated: alreadyRecordedForPlayer || !shouldWriteSharedMatch,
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
        wins: finalWins,
        losses: finalLosses,
        draws: finalDraws,
        preferredTimeControl: tc,
        feedbackPromptSeen: Number(player.feedback_prompt_seen ?? 0) === 1,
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

export async function POST(req: NextRequest) {
  const res = await handlePost(req);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
