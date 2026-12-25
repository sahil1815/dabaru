import { NextResponse } from "next/server";
import { type RowDataPacket } from "mysql2/promise";
import { ensureSchema, getPool, isDbConfigured } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDbConfigured()) {
    return NextResponse.json({
      ok: true,
      dbConfigured: false,
      dbConnected: false,
      districtsCount: 0,
      matchesCount: 0,
      playersCount: 0,
    });
  }

  try {
    await ensureSchema();
    const pool = getPool();
    const [dRows] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM districts");
    const [mRows] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM matches");
    const [pRows] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM players");

    return NextResponse.json({
      ok: true,
      dbConfigured: true,
      dbConnected: true,
      districtsCount: Number(dRows[0]?.cnt ?? 0),
      matchesCount: Number(mRows[0]?.cnt ?? 0),
      playersCount: Number(pRows[0]?.cnt ?? 0),
    });
  } catch (err) {
    const code = (err as { code?: string })?.code ?? "UNKNOWN";
    console.error("[/api/health] DB error:", code, err);
    return NextResponse.json(
      {
        ok: false,
        dbConfigured: true,
        dbConnected: false,
        code,
        error: "Database connection failed",
      },
      { status: 503 }
    );
  }
}
