import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICTS, getDistrictById } from "@/data/districts";
import { getSessionFromCookies } from "@/lib/auth";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type UserFilter = "all" | "registered" | "guest" | "played" | "friend" | "online";
type UserSort = "last_seen" | "games" | "elo" | "newest";

function escapeLike(val: string): string {
  return val.replace(/[!%_]/g, "!$&");
}

function normalizeFilter(raw: string | null): UserFilter {
  if (
    raw === "registered" ||
    raw === "guest" ||
    raw === "played" ||
    raw === "friend" ||
    raw === "online"
  ) {
    return raw;
  }
  return "all";
}

function normalizeSort(raw: string | null): UserSort {
  if (raw === "games" || raw === "elo" || raw === "newest") {
    return raw;
  }
  return "last_seen";
}

const MODE_SQL = `CASE
  WHEN is_ai = 1 THEN 'ai'
  WHEN match_mode IN ('friend','queue') THEN match_mode
  WHEN room_id LIKE 'FRIEND-%' OR CHAR_LENGTH(room_id) = 6 THEN 'friend'
  ELSE 'queue'
END`;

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
    const filter = normalizeFilter(sp.get("filter"));
    const sort = normalizeSort(sp.get("sort"));

    const rawPage = Number(sp.get("page") ?? "1");
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

    const rawLimit = Number(sp.get("limit") ?? "50");
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.floor(rawLimit)))
      : 50;

    const whereClauses: string[] = [];
    const whereArgs: Array<string | number> = [];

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
          `(p.nickname LIKE ? ESCAPE '!' OR p.email LIKE ? ESCAPE '!' OR p.zilla_id IN (${zillaPh}))`
        );
        whereArgs.push(escaped, escaped, ...matchingZillaIds);
      } else {
        whereClauses.push(`(p.nickname LIKE ? ESCAPE '!' OR p.email LIKE ? ESCAPE '!')`);
        whereArgs.push(escaped, escaped);
      }
    }

    if (filter === "registered") {
      whereClauses.push("p.is_registered = 1");
    } else if (filter === "guest") {
      whereClauses.push("p.is_registered = 0");
    } else if (filter === "played") {
      whereClauses.push("(p.wins + p.losses + p.draws) > 0");
    } else if (filter === "online") {
      whereClauses.push(
        `EXISTS (
           SELECT 1 FROM active_sessions s
           WHERE s.player_id = p.id
             AND s.last_seen >= (NOW() - INTERVAL 90 SECOND)
         )`
      );
    } else if (filter === "friend") {
      whereClauses.push(
        `EXISTS (
           SELECT 1 FROM matches m
           WHERE m.match_mode = 'friend'
             AND (m.player_id = p.id OR m.opponent_id = p.id)
         )`
      );
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const orderBySql =
      sort === "games"
        ? "(p.wins + p.losses + p.draws) DESC, p.personal_elo DESC, p.id DESC"
        : sort === "elo"
          ? "p.personal_elo DESC, (p.wins + p.losses + p.draws) DESC, p.id DESC"
          : sort === "newest"
            ? "p.created_at DESC, p.id DESC"
            : "COALESCE(p.last_seen, p.created_at) DESC, p.id DESC";

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM players p ${whereSql}`,
      whereArgs
    );
    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    const [playerRows] = await pool.query<RowDataPacket[]>(
      `SELECT p.id, p.nickname, p.username_lower, p.email, p.is_registered, p.zilla_id,
              p.personal_elo, p.wins, p.losses, p.draws, p.win_streak, p.best_streak,
              p.created_at, p.last_seen
       FROM players p
       ${whereSql}
       ORDER BY ${orderBySql}
       LIMIT ? OFFSET ?`,
      [...whereArgs, limit, offset]
    );

    const onlinePlayerMap = new Map<string, string>();
    const playerModeCounts = new Map<
      string,
      { friendGames: number; randomHumanGames: number; aiGames: number }
    >();

    if (playerRows.length > 0) {
      const pageIds = playerRows.map((p) => String(p.id));
      const pageIdPh = pageIds.map(() => "?").join(",");

      const [[activeRows], [pModeRows], [oModeRows]] = await Promise.all([
        pool.query<RowDataPacket[]>(
          `SELECT player_id, activity
           FROM active_sessions
           WHERE player_id IN (${pageIdPh})
             AND last_seen >= (NOW() - INTERVAL 90 SECOND)`,
          pageIds
        ),
        pool.query<RowDataPacket[]>(
          `SELECT player_id AS pid, (${MODE_SQL}) AS mode_eff, COUNT(*) AS cnt
           FROM matches
           WHERE player_id IN (${pageIdPh})
           GROUP BY player_id, mode_eff`,
          pageIds
        ),
        pool.query<RowDataPacket[]>(
          `SELECT opponent_id AS pid, (${MODE_SQL}) AS mode_eff, COUNT(*) AS cnt
           FROM matches
           WHERE is_ai = 0
             AND opponent_id IN (${pageIdPh})
             AND opponent_id <> player_id
           GROUP BY opponent_id, mode_eff`,
          pageIds
        ),
      ]);

      for (const r of activeRows) {
        if (r.player_id) {
          onlinePlayerMap.set(String(r.player_id), String(r.activity || "lobby"));
        }
      }

      const addMode = (pid: string, modeRaw: string, cnt: number) => {
        if (!pid || cnt <= 0) return;
        const cur = playerModeCounts.get(pid) ?? {
          friendGames: 0,
          randomHumanGames: 0,
          aiGames: 0,
        };
        if (modeRaw === "friend") cur.friendGames += cnt;
        else if (modeRaw === "queue") cur.randomHumanGames += cnt;
        else cur.aiGames += cnt;
        playerModeCounts.set(pid, cur);
      };

      for (const r of pModeRows) {
        addMode(String(r.pid || ""), String(r.mode_eff || "queue"), Number(r.cnt ?? 0));
      }
      for (const r of oModeRows) {
        addMode(String(r.pid || ""), String(r.mode_eff || "queue"), Number(r.cnt ?? 0));
      }
    }

    const users = playerRows.map((p) => {
      const pid = String(p.id);
      const d = getDistrictById(String(p.zilla_id));
      const act = onlinePlayerMap.get(pid) ?? null;
      const mc = playerModeCounts.get(pid) ?? {
        friendGames: 0,
        randomHumanGames: 0,
        aiGames: 0,
      };
      return {
        id: pid,
        nickname: String(p.nickname),
        email: p.email ? String(p.email) : null,
        isRegistered: Number(p.is_registered ?? 0) === 1,
        zillaId: d.id,
        zillaName: d.name,
        personalElo: Number(p.personal_elo),
        wins: Number(p.wins),
        losses: Number(p.losses),
        draws: Number(p.draws),
        friendGames: mc.friendGames,
        randomHumanGames: mc.randomHumanGames,
        aiGames: mc.aiGames,
        winStreak: Number(p.win_streak),
        bestStreak: Number(p.best_streak),
        online: Boolean(act),
        activity: act,
        createdAt: new Date(p.created_at).toISOString(),
        lastSeen: new Date(p.last_seen || p.created_at).toISOString(),
      };
    });

    return NextResponse.json(
      { ok: true, total, page: safePage, limit, totalPages, users },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[/api/admin/users GET] error:", err);
    return NextResponse.json(
      { ok: false, error: "Failed to load users" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
