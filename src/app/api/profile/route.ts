import { NextRequest, NextResponse } from "next/server";
import { DISTRICT_MAP } from "@/data/districts";
import { ensureSchema, getDhakaDateString, getPool, isDbConfigured, type DbPlayerRow } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isDbConfigured()) {
    return NextResponse.json({ ok: true, dbConnected: false });
  }

  try {
    const body = (await req.json()) as {
      playerId?: string;
      nickname?: string;
      zillaId?: string;
      preferredTimeControl?: string;
    };

    const playerId = typeof body.playerId === "string" ? body.playerId.trim().slice(0, 64) : "";
    const zillaId = typeof body.zillaId === "string" && DISTRICT_MAP[body.zillaId] ? body.zillaId : "dhaka";
    const rawNick = typeof body.nickname === "string" ? body.nickname.trim().slice(0, 22) : "";
    const nickname = rawNick || `${DISTRICT_MAP[zillaId].name.replace(/\s+/g, "")}Knight`;
    const tc = body.preferredTimeControl === "3+0" ? "3+0" : "1+0";
    const today = getDhakaDateString();

    if (!playerId) {
      return NextResponse.json({ ok: false, error: "Missing playerId" }, { status: 400 });
    }

    await ensureSchema();
    const pool = getPool();

    await pool.query(
      `INSERT INTO players (id, nickname, zilla_id, personal_elo, win_streak, best_streak, today_zilla_elo, today_date, wins, losses, draws, preferred_tc)
       VALUES (?, ?, ?, 1200, 0, 0, 0, ?, 0, 0, 0, ?)
       ON DUPLICATE KEY UPDATE
         nickname = VALUES(nickname),
         zilla_id = VALUES(zilla_id),
         preferred_tc = VALUES(preferred_tc)`,
      [playerId, nickname, zillaId, today, tc]
    );

    const [rows] = await pool.query<DbPlayerRow[]>(
      `SELECT id, nickname, zilla_id, personal_elo, win_streak, best_streak,
              today_zilla_elo, today_date, wins, losses, draws, preferred_tc
       FROM players WHERE id = ? LIMIT 1`,
      [playerId]
    );

    const p = rows[0];
    return NextResponse.json({
      ok: true,
      dbConnected: true,
      profile: {
        nickname: p.nickname,
        zillaId: p.zilla_id,
        personalElo: Number(p.personal_elo),
        winStreak: Number(p.win_streak),
        bestStreak: Number(p.best_streak),
        todayZillaElo: p.today_date === today ? Number(p.today_zilla_elo) : 0,
        wins: Number(p.wins),
        losses: Number(p.losses),
        draws: Number(p.draws),
        preferredTimeControl: p.preferred_tc === "3+0" ? "3+0" : "1+0",
        onboarded: true,
      },
    });
  } catch (err) {
    console.error("[/api/profile] DB error:", err);
    return NextResponse.json({ ok: false, error: "Profile save failed" }, { status: 500 });
  }
}
