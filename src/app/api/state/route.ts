import { NextRequest, NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { DISTRICTS, DISTRICT_MAP } from "@/data/districts";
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

export async function GET(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ dbConnected: false, dbConfigured: false });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const playerId = req.nextUrl.searchParams.get("playerId")?.trim().slice(0, 64) || null;
    const today = getDhakaDateString();

    const [districtRows] = await pool.query<DbDistrictRow[]>(
      "SELECT id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank FROM districts"
    );

    const [sessionRows] = await pool.query<RowDataPacket[]>(
      `SELECT zilla_id, COUNT(*) AS cnt
       FROM active_sessions
       WHERE last_seen >= (NOW() - INTERVAL 60 SECOND)
       GROUP BY zilla_id`
    );

    const activeByZilla: Record<string, number> = {};
    let totalOnline = 0;
    for (const r of sessionRows) {
      const cnt = Number(r.cnt ?? 0);
      activeByZilla[String(r.zilla_id)] = cnt;
      totalOnline += cnt;
    }

    const [matchCountRows] = await pool.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM matches"
    );
    const totalMatches = Number(matchCountRows[0]?.cnt ?? 0);

    const [tickerRows] = await pool.query<DbTickerRow[]>(
      "SELECT id, text, type, created_at FROM ticker_events ORDER BY id DESC LIMIT 18"
    );

    const ticker = tickerRows.map((t) => ({
      id: `db-${t.id}`,
      text: t.text,
      type: t.type as "overtake" | "streak" | "upset" | "match" | "milestone",
      timestamp: new Date(t.created_at).getTime(),
    }));

    const districtById = new Map(districtRows.map((r) => [r.id, r]));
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

    for (const d of DISTRICTS) {
      const row = districtById.get(d.id);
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

    let profile = null;
    if (playerId) {
      const [pRows] = await pool.query<DbPlayerRow[]>(
        `SELECT id, nickname, zilla_id, personal_elo, win_streak, best_streak,
                today_zilla_elo, today_date, wins, losses, draws, preferred_tc
         FROM players WHERE id = ? LIMIT 1`,
        [playerId]
      );
      if (pRows.length > 0) {
        const p = pRows[0];
        const validZilla = DISTRICT_MAP[p.zilla_id] ? p.zilla_id : "dhaka";
        profile = {
          nickname: p.nickname,
          zillaId: validZilla,
          personalElo: Number(p.personal_elo),
          winStreak: Number(p.win_streak),
          bestStreak: Number(p.best_streak),
          todayZillaElo: p.today_date === today ? Number(p.today_zilla_elo) : 0,
          wins: Number(p.wins),
          losses: Number(p.losses),
          draws: Number(p.draws),
          preferredTimeControl: p.preferred_tc === "3+0" ? "3+0" : "1+0",
          onboarded: true,
        };
      }
    }

    return NextResponse.json({
      dbConnected: true,
      dbConfigured: true,
      standings,
      ticker,
      onlineCount: Math.max(1, totalOnline),
      totalMatches,
      profile,
    });
  } catch (err) {
    console.error("[/api/state] DB error:", err);
    return NextResponse.json({ dbConnected: false, dbConfigured: true, error: "Query failed" }, { status: 500 });
  }
}
