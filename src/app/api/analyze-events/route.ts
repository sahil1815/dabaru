import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";
import { checkRateLimit, getClientIpHash, rateLimitResponse } from "@/lib/rateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AnalysisOrigin = "ingame" | "imported";
type AnalysisSource = "post_game" | "history" | "chesscom" | "pgn_paste" | "sample";
type ExternalPlatform = "dabaru" | "chess.com" | "lichess" | "other";

const VALID_INGAME_SOURCES = new Set<AnalysisSource>(["post_game", "history"]);
const VALID_IMPORTED_SOURCES = new Set<AnalysisSource>(["chesscom", "pgn_paste", "sample"]);
const VALID_PLATFORMS = new Set<ExternalPlatform>(["dabaru", "chess.com", "lichess", "other"]);

function sanitizeId(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

function clampAccuracy(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const clamped = Math.max(0, Math.min(100, raw));
  return Math.round(clamped * 10) / 10;
}

function clampRating(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  return Math.round(Math.max(100, Math.min(3500, raw)));
}

function clampMoves(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  return Math.round(Math.max(0, Math.min(500, raw)));
}

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    const res = NextResponse.json({ ok: true, persisted: false });
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const ipHash = getClientIpHash(req);

    const rl = await checkRateLimit(pool, {
      scope: "analyze_event",
      key: ipHash,
      limit: 60,
      windowSec: 3600,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.retryAfterSec, "Too many analysis tracking events.");
    }

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
    }

    const origin = body.origin === "ingame" || body.origin === "imported"
      ? (body.origin as AnalysisOrigin)
      : null;
    if (!origin) {
      return NextResponse.json({ ok: false, error: "Invalid origin." }, { status: 400 });
    }

    const rawSource = typeof body.source === "string" ? (body.source as AnalysisSource) : null;
    if (
      !rawSource ||
      (origin === "ingame" && !VALID_INGAME_SOURCES.has(rawSource)) ||
      (origin === "imported" && !VALID_IMPORTED_SOURCES.has(rawSource))
    ) {
      return NextResponse.json({ ok: false, error: "Invalid source for origin." }, { status: 400 });
    }

    let externalPlatform: ExternalPlatform;
    if (origin === "ingame") {
      externalPlatform = "dabaru";
    } else if (rawSource === "chesscom") {
      externalPlatform = "chess.com";
    } else if (
      typeof body.externalPlatform === "string" &&
      VALID_PLATFORMS.has(body.externalPlatform as ExternalPlatform)
    ) {
      externalPlatform = body.externalPlatform as ExternalPlatform;
    } else {
      externalPlatform = "other";
    }

    let visitorId = sanitizeId(body.visitorId, 64) ?? `ip-${ipHash}`;
    let playerId = sanitizeId(body.playerId, 64);
    let playerName = sanitizeText(body.playerName, 64);
    const rawZilla = typeof body.zillaId === "string" ? body.zillaId.trim().toLowerCase() : "";
    let zillaId: string | null = Boolean(DISTRICT_MAP[rawZilla]) ? rawZilla : null;
    let isRegistered = body.isRegistered ? 1 : 0;

    // Authoritatively resolve signed-in players from session cookie when present
    try {
      const userSession = await getSessionFromCookies(pool, "user");
      if (userSession?.playerId) {
        const [pRows] = await pool.query<RowDataPacket[]>(
          "SELECT id, nickname, zilla_id, is_registered FROM players WHERE id = ? LIMIT 1",
          [userSession.playerId]
        );
        if (pRows.length > 0) {
          const row = pRows[0];
          playerId = String(row.id);
          visitorId = String(row.id);
          playerName = row.nickname ? String(row.nickname).slice(0, 64) : playerName;
          const dbZilla = typeof row.zilla_id === "string" ? row.zilla_id.trim().toLowerCase() : "";
          zillaId = Boolean(DISTRICT_MAP[dbZilla]) ? dbZilla : zillaId;
          isRegistered = Number(row.is_registered ?? 0) === 1 ? 1 : 1;
        }
      }
    } catch {
      // Keep sanitized client metadata if cookie lookup fails
    }

    const matchIdRaw = Number(body.matchId);
    const matchId =
      Number.isSafeInteger(matchIdRaw) && matchIdRaw > 0 ? matchIdRaw : null;
    const roomId = sanitizeText(body.roomId, 32);
    const timeControl = sanitizeText(body.timeControl, 16);
    const movesCount = clampMoves(body.movesCount);
    const whiteAccuracy = clampAccuracy(body.whiteAccuracy);
    const blackAccuracy = clampAccuracy(body.blackAccuracy);
    const whiteGameRating = clampRating(body.whiteGameRating);
    const blackGameRating = clampRating(body.blackGameRating);

    await pool.query(
      `INSERT INTO analysis_events (
        visitor_id, player_id, player_name, zilla_id, is_registered,
        origin, source, external_platform, match_id, room_id, time_control,
        moves_count, white_accuracy, black_accuracy, white_game_rating, black_game_rating
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        visitorId,
        playerId,
        playerName,
        zillaId,
        isRegistered,
        origin,
        rawSource,
        externalPlatform,
        matchId,
        roomId,
        timeControl,
        movesCount,
        whiteAccuracy,
        blackAccuracy,
        whiteGameRating,
        blackGameRating,
      ]
    );

    const res = NextResponse.json({ ok: true, persisted: true });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err) {
    console.error("[/api/analyze-events] error:", err);
    return NextResponse.json({ ok: false, error: "Failed to record analysis event." }, { status: 500 });
  }
}
