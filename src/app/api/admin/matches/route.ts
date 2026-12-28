import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICT_MAP, DISTRICTS, getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MatchModeFilter = "all" | "friend" | "queue" | "ai";

function escapeLike(val: string): string {
  return val.replace(/[!%_]/g, "!$&");
}

function normalizeMode(raw: string | null): MatchModeFilter {
  if (raw === "friend" || raw === "queue" || raw === "ai") {
    return raw;
  }
  return "all";
}

export async function GET(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const session = await getSessionFromCookies(pool, "admin");
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") ?? "").trim().slice(0, 64);
    const mode = normalizeMode(sp.get("mode"));

    const rawPage = Number(sp.get("page") ?? "1");
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const rawLimit = Number(sp.get("limit") ?? "50");
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
      : 50;

    const whereClauses: string[] = [];
    const whereArgs: Array<string | number> = [];

    if (mode === "ai") {
      whereClauses.push("(is_ai = 1 OR match_mode = 'ai')");
    } else if (mode === "friend") {
      whereClauses.push(
        "is_ai = 0 AND (match_mode = 'friend' OR (match_mode NOT IN ('queue','friend') AND (room_id LIKE 'FRIEND-%' OR CHAR_LENGTH(room_id) = 6)))"
      );
    } else if (mode === "queue") {
      whereClauses.push(
        "is_ai = 0 AND (match_mode = 'queue' OR (match_mode NOT IN ('queue','friend') AND NOT (room_id LIKE 'FRIEND-%' OR CHAR_LENGTH(room_id) = 6)))"
      );
    }

    if (q.length > 0) {
      const escaped = `%${escapeLike(q)}%`;
      const lowerQ = q.toLowerCase();
      const matchingZillaIds = DISTRICTS.filter(
        (d) =>
          d.name.toLowerCase().includes(lowerQ) ||
          d.id.toLowerCase().includes(lowerQ) ||
          d.division.toLowerCase().includes(lowerQ)
      ).map((d) => d.id);

      if (matchingZillaIds.length > 0) {
        const zillaPh = matchingZillaIds.map(() => "?").join(",");
        whereClauses.push(
          `(player_name LIKE ? ESCAPE '!' OR opponent_name LIKE ? ESCAPE '!' OR room_id LIKE ? ESCAPE '!' OR player_zilla_id IN (${zillaPh}) OR opponent_zilla_id IN (${zillaPh}))`
        );
        whereArgs.push(
          escaped,
          escaped,
          escaped,
          ...matchingZillaIds,
          ...matchingZillaIds
        );
      } else {
        whereClauses.push(
          `(player_name LIKE ? ESCAPE '!' OR opponent_name LIKE ? ESCAPE '!' OR room_id LIKE ? ESCAPE '!')`
        );
        whereArgs.push(escaped, escaped, escaped);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM matches ${whereSql}`,
      whereArgs
    );
    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id, room_id, player_name, player_zilla_id, opponent_name, opponent_zilla_id,
              is_ai, match_mode, time_control, outcome, reason, moves_count,
              personal_delta, zilla_delta, created_at
       FROM matches
       ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`,
      [...whereArgs, limit, offset]
    );

    const matches = rows.map((m) => {
      const isAI = Number(m.is_ai) === 1;
      const rawRoomId = m.room_id ? String(m.room_id).trim().toUpperCase() : "";
      const rawMode = typeof m.match_mode === "string" ? m.match_mode : "";
      const matchMode: "ai" | "queue" | "friend" = isAI
        ? "ai"
        : rawMode === "friend"
          ? "friend"
          : rawMode === "queue"
            ? "queue"
            : rawRoomId.startsWith("FRIEND-") || rawRoomId.length === 6
              ? "friend"
              : "queue";
      const oppZillaId = String(m.opponent_zilla_id || "");
      const opponentZilla =
        isAI || !DISTRICT_MAP[oppZillaId] ? null : DISTRICT_MAP[oppZillaId].name;

      return {
        id: Number(m.id),
        roomId: rawRoomId || null,
        matchMode,
        playerName: String(m.player_name),
        playerZilla: getDistrictById(String(m.player_zilla_id)).name,
        opponentName: String(m.opponent_name || ""),
        opponentZilla,
        isAI,
        timeControl: String(m.time_control),
        outcome: String(m.outcome),
        reason: String(m.reason || ""),
        movesCount: Math.max(0, Number(m.moves_count ?? 0)),
        personalDelta: Number(m.personal_delta ?? 0),
        zillaDelta: Number(m.zilla_delta ?? 0),
        createdAt: new Date(m.created_at).toISOString(),
      };
    });

    return NextResponse.json(
      { ok: true, total, page: safePage, limit, totalPages, matches },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[/api/admin/matches GET] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to load matches" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
