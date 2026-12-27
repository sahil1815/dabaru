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
      const [friendRows] = await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT player_id, opponent_id, opponent_name
         FROM matches
         WHERE match_mode = 'friend'`
      );
      const friendIds = new Set<string>();
      const friendUsernames = new Set<string>();
      for (const r of friendRows) {
        if (r.player_id) friendIds.add(String(r.player_id));
        if (r.opponent_id) {
          friendIds.add(String(r.opponent_id));
        } else if (r.opponent_name) {
          const uname = String(r.opponent_name).trim().toLowerCase();
          if (uname) friendUsernames.add(uname);
        }
      }
      const idList = Array.from(friendIds);
      const unameList = Array.from(friendUsernames);
      if (idList.length === 0 && unameList.length === 0) {
        return NextResponse.json(
          { ok: true, total: 0, page, limit, totalPages: 1, users: [] },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
      const orParts: string[] = [];
      if (idList.length > 0) {
        orParts.push(`p.id IN (${idList.map(() => "?").join(",")})`);
        whereArgs.push(...idList);
      }
      if (unameList.length > 0) {
        orParts.push(`p.username_lower IN (${unameList.map(() => "?").join(",")})`);
        whereArgs.push(...unameList);
      }
      whereClauses.push(`(${orParts.join(" OR ")})`);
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
      const pageIdSet = new Set(pageIds);
      const pageIdPh = pageIds.map(() => "?").join(",");

      const pageUnameToId = new Map<string, string>();
      const pageUnames: string[] = [];
      for (const p of playerRows) {
        const pid = String(p.id);
        const uname =
          typeof p.username_lower === "string" && p.username_lower.trim()
            ? p.username_lower.trim().toLowerCase()
            : String(p.nickname || "").trim().toLowerCase();
        if (uname && !pageUnameToId.has(uname)) {
          pageUnameToId.set(uname, pid);
          pageUnames.push(uname);
        }
      }

      const [activeRows] = await pool.query<RowDataPacket[]>(
        `SELECT player_id, activity
         FROM active_sessions
         WHERE player_id IN (${pageIdPh})
           AND last_seen >= (NOW() - INTERVAL 90 SECOND)`,
        pageIds
      );
      for (const r of activeRows) {
        if (r.player_id) {
          onlinePlayerMap.set(String(r.player_id), String(r.activity || "lobby"));
        }
      }

      const matchWhereParts = [`player_id IN (${pageIdPh})`, `opponent_id IN (${pageIdPh})`];
      const matchArgs: string[] = [...pageIds, ...pageIds];
      if (pageUnames.length > 0) {
        const unamePh = pageUnames.map(() => "?").join(",");
        matchWhereParts.push(
          `(is_ai = 0 AND opponent_id IS NULL AND LOWER(opponent_name) IN (${unamePh}))`
        );
        matchArgs.push(...pageUnames);
      }

      const [matchRows] = await pool.query<RowDataPacket[]>(
        `SELECT player_id, opponent_id, opponent_name, is_ai, match_mode, room_id
         FROM matches
         WHERE ${matchWhereParts.join(" OR ")}`,
        matchArgs
      );

      const addMode = (pid: string, mode: "friend" | "queue" | "ai") => {
        const cur = playerModeCounts.get(pid) ?? {
          friendGames: 0,
          randomHumanGames: 0,
          aiGames: 0,
        };
        if (mode === "friend") cur.friendGames += 1;
        else if (mode === "queue") cur.randomHumanGames += 1;
        else cur.aiGames += 1;
        playerModeCounts.set(pid, cur);
      };

      for (const m of matchRows) {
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

        const pId = m.player_id ? String(m.player_id) : "";
        if (pId && pageIdSet.has(pId)) {
          addMode(pId, matchMode);
        }

        if (!isAI) {
          const resolvedOppId = m.opponent_id
            ? String(m.opponent_id)
            : pageUnameToId.get(String(m.opponent_name || "").trim().toLowerCase()) || "";
          if (resolvedOppId && resolvedOppId !== pId && pageIdSet.has(resolvedOppId)) {
            addMode(resolvedOppId, matchMode);
          }
        }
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
