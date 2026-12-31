import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICTS, DISTRICT_MAP } from "@/data/districts";
import { AI_OPPONENT_ZILLA_ID, isAiBotName } from "@/data/rivals";
import {
  checkUsernameAvailability,
  generateUniqueUsername,
  resolveAuthenticatedPlayer,
  setGuestSessionCookie,
  VALID_GUEST_ID_RE,
} from "@/lib/auth";
import {
  calculatePersonalEloDeltaForMatch,
  calculateZillaEloDelta,
  computeNextAiRating,
  INITIAL_AI_RATING,
  MAX_AI_RATING,
  MIN_AI_RATING,
  type MatchOutcome,
} from "@/lib/elo";
import { RATED_PAIR_LIMIT_PER_DAY, replayCoordinateMoves, verifyAiResult } from "@/lib/fairPlay";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";
import { getTimeControlInitialMs, normalizeTimeControl } from "@/lib/timeControls";
import {
  ensureSchema,
  getDhakaDateString,
  getPool,
  getTotalMatches,
  isDbConfigured,
  type DbDistrictRow,
  type DbPlayerRow,
  type DbTickerRow,
} from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function computeOppZillaDelta(p1Outcome: MatchOutcome, p1ZillaDelta: number): number {
  if (p1Outcome === "win") return -Math.max(4, Math.round(p1ZillaDelta * 0.65));
  if (p1Outcome === "loss") return Math.max(5, Math.round(Math.abs(p1ZillaDelta) * 0.8));
  return -p1ZillaDelta;
}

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

  const bodyPlayerId = typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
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
  // Names reach the public ticker: only accept known bot names here; human names come from the room
  const claimedOpponentName = typeof body.opponentName === "string" ? body.opponentName.trim() : "";
  let opponentName = isAI
    ? isAiBotName(claimedOpponentName) ? claimedOpponentName : "AI Bot"
    : "Rival";
  const reason = (typeof body.reason === "string" ? body.reason.trim().slice(0, 48) : "") || "Finished";
  let movesCount = Math.max(0, Math.min(500, Math.round(Number(body.movesCount) || 0)));
  let finalFen = (typeof body.finalFen === "string" ? body.finalFen.trim().slice(0, 128) : "") || "";
  const playerColor: "w" | "b" | null =
    body.playerColor === "w" || body.playerColor === "b" ? body.playerColor : null;
  let movesSan =
    typeof body.movesSan === "string" ? body.movesSan.trim().slice(0, 8000) || null : null;

  let isAiTimeoutWin = false;
  if (isAI) {
    const aiCheck = verifyAiResult(outcome, reason, playerColor, movesSan);
    if (!aiCheck.valid) {
      return NextResponse.json({ ok: false, error: aiCheck.error }, { status: 400 });
    }
    movesCount = aiCheck.movesCount;
    finalFen = aiCheck.finalFen;
    isAiTimeoutWin = aiCheck.isTimeoutWin;
  } else if (!rawRoomId || rawRoomId.startsWith("AI-") || rawRoomId.startsWith("FRIEND-")) {
    return NextResponse.json(
      { ok: false, error: "Missing roomId for human match." },
      { status: 400 }
    );
  }

  await ensureSchema();
  const pool = getPool();

  // Prefer authenticated user session, then verified guest cookie, then valid-format legacy/new guest ID
  const auth = await resolveAuthenticatedPlayer(pool);
  const effectivePlayerId =
    auth.playerId || (VALID_GUEST_ID_RE.test(bodyPlayerId) ? bodyPlayerId : "");

  if (!effectivePlayerId) {
    return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });
  }

  const ipRl = await checkRateLimit(pool, {
    scope: "match_ip",
    key: getClientIpHash(req),
    limit: 40,
    windowSec: 300,
  });
  if (!ipRl.allowed) {
    return rateLimitResponse(ipRl.retryAfterSec, "Too many match submissions. Please slow down.");
  }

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

  // Strictly block recording matches against a registered player without their authenticated session
  const [existsCheck] = await pool.query<RowDataPacket[]>(
    "SELECT id, is_registered FROM players WHERE id = ? LIMIT 1",
    [effectivePlayerId]
  );
  if (
    existsCheck.length > 0 &&
    Number(existsCheck[0].is_registered ?? 0) === 1 &&
    (!auth.isAuthenticatedUser || auth.playerId !== effectivePlayerId)
  ) {
    return NextResponse.json(
      { ok: false, error: "Sign in required to record matches for this registered account." },
      { status: 401 }
    );
  }
  const isNewGuestRow = existsCheck.length === 0 && !auth.isAuthenticatedUser;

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
              today_zilla_elo, today_date, wins, losses, draws, preferred_tc, feedback_prompt_seen,
              is_banned, ban_reason, banned_at
       FROM players WHERE id = ? FOR UPDATE`,
      [effectivePlayerId]
    );
    const player = pRows[0];
    if (
      Number(player.is_registered ?? 0) === 1 &&
      (!auth.isAuthenticatedUser || auth.playerId !== effectivePlayerId)
    ) {
      await conn.rollback();
      return NextResponse.json(
        { ok: false, error: "Sign in required to record matches for this registered account." },
        { status: 401 }
      );
    }
    if (Number(player.is_banned ?? 0) === 1) {
      await conn.rollback();
      return NextResponse.json(
        {
          ok: false,
          code: "PLAYER_BANNED",
          banned: true,
          error: player.ban_reason
            ? String(player.ban_reason)
            : "Your account is restricted under Fair Play review.",
        },
        { status: 403 }
      );
    }
    if (isAI) {
      // The same finished game must not count twice (network retry or a replayed request)
      const [dupRows] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM matches
         WHERE player_id = ? AND is_ai = 1 AND moves_san = ?
           AND created_at >= (NOW() - INTERVAL ? SECOND)
         LIMIT 1`,
        [effectivePlayerId, movesSan ?? "", movesCount >= 20 ? 86_400 : 120]
      );
      if (dupRows.length > 0) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: "This match was already recorded." },
          { status: 409 }
        );
      }
      // Beating the bot on time means its whole clock really ran down since the previous game
      if (isAiTimeoutWin) {
        const [lastRows] = await conn.query<RowDataPacket[]>(
          `SELECT TIMESTAMPDIFF(SECOND, MAX(created_at), NOW()) AS since_sec
           FROM matches WHERE player_id = ?`,
          [effectivePlayerId]
        );
        const sinceSec = lastRows[0]?.since_sec;
        const minSec = (getTimeControlInitialMs(tc) / 1000) * 0.7;
        if (sinceSec !== null && sinceSec !== undefined && Number(sinceSec) < minSec) {
          await conn.rollback();
          return NextResponse.json(
            { ok: false, error: "Match finished faster than its clock allows." },
            { status: 400 }
          );
        }
      }
    }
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
    let authoritativeOutcome: MatchOutcome = outcome;
    let authoritativeReason: string = reason;
    let effectivePlayerColor: "w" | "b" | null = playerColor;
    let effectiveMovesCount: number = movesCount;
    let authoritativeOpponentZillaId = opponentZillaId;
    let authoritativeOpponentElo = opponentElo;
    let authoritativeOpponentId: string | null = null;
    let recordedTc = tc;
    let isUnrated = false;
    let playerTabSwitches: number | null = null;
    let oppTabSwitches: number | null = null;
    let playerBlurSec: number | null = null;
    let oppBlurSec: number | null = null;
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
        `SELECT status, winner_color, end_reason, moves_json, mode, recorded, time_control,
                host_id, host_name, host_zilla_id, host_elo, host_color,
                guest_id, guest_name, guest_zilla_id, guest_elo,
                host_tab_switches, guest_tab_switches, host_blur_ms, guest_blur_ms
         FROM live_rooms WHERE room_id = ? LIMIT 1 FOR UPDATE`,
        [rawRoomId]
      );
      if (roomRows.length === 0) {
        await conn.rollback();
        return NextResponse.json({ ok: false, error: "Match room not found." }, { status: 404 });
      }
      const room = roomRows[0];
      const isHost = effectivePlayerId === String(room.host_id);
      const isGuest = effectivePlayerId === String(room.guest_id || "");
      const playerBit = isHost ? 2 : isGuest ? 4 : 0;
      if (playerBit === 0) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: "Not a participant in this match room." },
          { status: 403 }
        );
      }

      const roomHostSw = Math.max(0, Number(room.host_tab_switches ?? 0));
      const roomGuestSw = Math.max(0, Number(room.guest_tab_switches ?? 0));
      const roomHostBlurSec = Math.max(0, Math.round(Number(room.host_blur_ms ?? 0) / 1000));
      const roomGuestBlurSec = Math.max(0, Math.round(Number(room.guest_blur_ms ?? 0) / 1000));
      playerTabSwitches = isHost ? roomHostSw : roomGuestSw;
      oppTabSwitches = isHost ? roomGuestSw : roomHostSw;
      playerBlurSec = isHost ? roomHostBlurSec : roomGuestBlurSec;
      oppBlurSec = isHost ? roomGuestBlurSec : roomHostBlurSec;

      const roomStatus = String(room.status || "");
      const winnerColor = room.winner_color ? String(room.winner_color) : "";
      if (
        roomStatus !== "ended" ||
        winnerColor === "a" ||
        (winnerColor !== "w" && winnerColor !== "b" && winnerColor !== "d")
      ) {
        await conn.rollback();
        return NextResponse.json(
          { ok: false, error: "Match room has not ended with a valid result." },
          { status: 409 }
        );
      }

      const myRoomColor: "w" | "b" = isHost
        ? (room.host_color === "w" ? "w" : "b")
        : (room.host_color === "w" ? "b" : "w");
      authoritativeOutcome =
        winnerColor === "d" ? "draw" : winnerColor === myRoomColor ? "win" : "loss";
      effectivePlayerColor = myRoomColor;
      if (typeof room.end_reason === "string" && room.end_reason.trim().length > 0) {
        authoritativeReason = room.end_reason.trim().slice(0, 48);
      }
      if (typeof room.moves_json === "string" && room.moves_json.length > 0) {
        try {
          const parsedMoves: unknown = JSON.parse(room.moves_json);
          if (Array.isArray(parsedMoves)) {
            effectiveMovesCount = Math.max(0, Math.min(500, parsedMoves.length));
            // Store the moves the server accepted, so fair-play reviews never rely on client data
            const replay = replayCoordinateMoves(parsedMoves);
            if (replay) {
              movesSan = replay.movesSan || null;
              finalFen = replay.fen;
            }
          }
        } catch {
          // keep client movesCount fallback if malformed
        }
      }

      const recordedFlags = Number(room.recorded ?? 0);

      authoritativeMatchMode = String(room.mode) === "friend" ? "friend" : "queue";
      authoritativeOpponentId = isHost
        ? (room.guest_id ? String(room.guest_id) : null)
        : String(room.host_id);
      opponentName = String((isHost ? room.guest_name : room.host_name) || "Rival").slice(0, 22);
      recordedTc = normalizeTimeControl(room.time_control);

      // Two people trading wins all day should not move ratings: extra games are saved as unrated
      const pairMode = authoritativeMatchMode === "friend" ? "friend" : "queue";
      const [pairRows] = await conn.query<RowDataPacket[]>(
        `SELECT COUNT(*) AS cnt FROM matches
         WHERE match_mode = ? AND room_id <> ?
           AND created_at >= (NOW() - INTERVAL 1 DAY)
           AND ((player_id = ? AND opponent_id = ?) OR (player_id = ? AND opponent_id = ?))`,
        [
          pairMode,
          rawRoomId,
          effectivePlayerId,
          authoritativeOpponentId,
          authoritativeOpponentId,
          effectivePlayerId,
        ]
      );
      isUnrated = Number(pairRows[0]?.cnt ?? 0) >= RATED_PAIR_LIMIT_PER_DAY[pairMode];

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

      if ((recordedFlags & playerBit) !== 0) {
        alreadyRecordedForPlayer = true;
        shouldWriteSharedMatch = false;
      } else {
        shouldWriteSharedMatch = (recordedFlags & 1) === 0;
        const nextFlags = recordedFlags | 1 | playerBit;
        await conn.query(
          "UPDATE live_rooms SET status = 'ended', recorded = ?, end_reason = COALESCE(end_reason, ?) WHERE room_id = ?",
          [nextFlags, authoritativeReason, rawRoomId]
        );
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
    // Same-Zilla and unrated games leave the district table untouched
    const skipDistrictUpdate = isSameZillaMatch || isUnrated;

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
        : computeNextAiRating(currentAiRating, authoritativeOutcome);

    const nextStreak = alreadyRecordedForPlayer || isUnrated
      ? prevStreak
      : authoritativeOutcome === "win"
        ? prevStreak + 1
        : 0;
    const nextBestStreak = alreadyRecordedForPlayer
      ? prevBestStreak
      : Math.max(prevBestStreak, nextStreak);

    const personalDelta = alreadyRecordedForPlayer || isUnrated
      ? 0
      : calculatePersonalEloDeltaForMatch(
          prevPersonalElo,
          effectiveOpponentElo,
          authoritativeOutcome,
          Boolean(isAI)
        );
    const newPersonalElo = alreadyRecordedForPlayer
      ? prevPersonalElo
      : Math.max(400, prevPersonalElo + personalDelta);

    let zillaDelta =
      alreadyRecordedForPlayer || skipDistrictUpdate
        ? 0
        : calculateZillaEloDelta(
            Number(pZilla.elo),
            oZilla ? Number(oZilla.elo) : effectiveOpponentElo,
            authoritativeOutcome,
            nextStreak,
            {
              isAI: Boolean(isAI),
              aiRating: isAI ? effectiveOpponentElo : undefined,
            }
          );
    let oppZillaDelta =
      alreadyRecordedForPlayer || skipDistrictUpdate
        ? 0
        : oZilla
          ? computeOppZillaDelta(authoritativeOutcome, zillaDelta)
          : 0;

    // When Player 2 records after Player 1 already settled the districts, align Player 2's today_zilla_elo
    // with the actual delta applied to Player 2's district during Player 1's write.
    if (!shouldWriteSharedMatch && !alreadyRecordedForPlayer && !skipDistrictUpdate && !isAI && rawRoomId) {
      const [firstMatchRows] = await conn.query<RowDataPacket[]>(
        "SELECT outcome, zilla_delta FROM matches WHERE room_id = ? LIMIT 1",
        [rawRoomId]
      );
      if (firstMatchRows.length > 0) {
        const p1OutcomeRaw = String(firstMatchRows[0].outcome);
        const p1Outcome: MatchOutcome =
          p1OutcomeRaw === "win" || p1OutcomeRaw === "loss" || p1OutcomeRaw === "draw"
            ? p1OutcomeRaw
            : "draw";
        const p1ZillaDelta = Number(firstMatchRows[0].zilla_delta ?? 0);
        zillaDelta = computeOppZillaDelta(p1Outcome, p1ZillaDelta);
        oppZillaDelta = p1ZillaDelta;
      }
    }

    const baseToday = player.today_date === today ? Number(player.today_zilla_elo) : 0;
    const nextToday = alreadyRecordedForPlayer ? baseToday : baseToday + zillaDelta;
    const finalWins = Number(player.wins) + (!alreadyRecordedForPlayer && authoritativeOutcome === "win" ? 1 : 0);
    const finalLosses = Number(player.losses) + (!alreadyRecordedForPlayer && authoritativeOutcome === "loss" ? 1 : 0);
    const finalDraws = Number(player.draws) + (!alreadyRecordedForPlayer && authoritativeOutcome === "draw" ? 1 : 0);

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
          authoritativeOutcome === "win" ? 1 : 0,
          authoritativeOutcome === "loss" ? 1 : 0,
          authoritativeOutcome === "draw" ? 1 : 0,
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
      if (!skipDistrictUpdate) {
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
        const pWinInc = authoritativeOutcome === "win" ? 1 : 0;
        const pLossInc = authoritativeOutcome === "loss" ? 1 : 0;
        const pDrawInc = authoritativeOutcome === "draw" ? 1 : 0;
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
          oWinInc = authoritativeOutcome === "loss" ? 1 : 0;
          oLossInc = authoritativeOutcome === "win" ? 1 : 0;
          oDrawInc = authoritativeOutcome === "draw" ? 1 : 0;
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
          player_color, player_elo, moves_san, host_tab_switches, guest_tab_switches, host_blur_sec, guest_blur_sec)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          recordedTc,
          authoritativeOutcome,
          authoritativeReason,
          personalDelta,
          zillaDelta,
          effectiveMovesCount,
          finalFen,
          effectivePlayerColor,
          prevPersonalElo,
          movesSan,
          playerTabSwitches,
          oppTabSwitches,
          playerBlurSec,
          oppBlurSec,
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
        tickerText = `🤝 Friendly ${pZilla.name} duel: ${effectivePlayerName} vs ${opponentName} in ${recordedTc}!`;
      } else if (isUnrated) {
        tickerText = oZilla
          ? `🤝 Friendly duel: ${effectivePlayerName} (${pZilla.name}) vs ${opponentName} (${oZilla.name}) in ${recordedTc}!`
          : `🤝 Friendly duel: ${effectivePlayerName} (${pZilla.name}) vs ${opponentName} in ${recordedTc}!`;
      } else if (overtakenName) {
        tickerText = `🚨 ${pZilla.name} just passed ${overtakenName} for #${newRank} after ${effectivePlayerName}'s win!`;
        tickerType = "overtake";
      } else if (authoritativeOutcome === "win" && nextStreak >= 3) {
        tickerText = `🔥 ${effectivePlayerName} is on a ${nextStreak}-game streak for ${pZilla.name} (+${zillaDelta} ELO)!`;
        tickerType = "streak";
      } else if (authoritativeOutcome === "win") {
        tickerText = oZilla
          ? `⚔️ ${effectivePlayerName} (${pZilla.name}) defeated ${opponentName} (${oZilla.name}) in ${recordedTc} (+${zillaDelta} ELO)!`
          : `⚔️ ${effectivePlayerName} (${pZilla.name}) defeated ${opponentName} (AI) in ${recordedTc} (+${zillaDelta} ELO)!`;
      } else if (authoritativeOutcome === "loss") {
        tickerText = oZilla
          ? `💥 ${opponentName} (${oZilla.name}) beat ${effectivePlayerName} (${pZilla.name}) in ${recordedTc}!`
          : `💥 ${opponentName} (AI) beat ${effectivePlayerName} (${pZilla.name}) in ${recordedTc} (${zillaDelta} ELO)!`;
        tickerType = "upset";
      } else {
        tickerText = oZilla
          ? `🤝 ${pZilla.name} and ${oZilla.name} fought to a draw in ${recordedTc}!`
          : `🤝 ${effectivePlayerName} (${pZilla.name}) drew against ${opponentName} (AI) in ${recordedTc}!`;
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
    const totalMatches = await getTotalMatches(conn);

    const res = NextResponse.json({
      ok: true,
      dbConnected: true,
      deduplicated: alreadyRecordedForPlayer || !shouldWriteSharedMatch,
      impact: {
        outcome: authoritativeOutcome,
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
        unrated: isUnrated,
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
        isBanned: false,
        banReason: null,
        bannedAt: null,
        banRef: null,
      },
      standings,
      ticker: tickerRows.map((t) => ({
        id: `db-${t.id}`,
        text: t.text,
        type: t.type,
        timestamp: new Date(t.created_at).getTime(),
      })),
      totalMatches,
    });
    if (
      Number(player.is_registered ?? 0) === 0 &&
      (isNewGuestRow || !auth.hasVerifiedGuestCookie)
    ) {
      setGuestSessionCookie(res, effectivePlayerId);
    }
    return res;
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
