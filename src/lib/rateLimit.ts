import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { type Pool, type RowDataPacket } from "mysql2/promise";

export function getClientIpHash(req: NextRequest): string {
  const raw =
    req.headers.get("x-vercel-forwarded-for") ||
    req.headers.get("x-forwarded-for") ||
    req.headers.get("x-real-ip") ||
    "unknown";
  const firstIp = raw.split(",")[0]?.trim() || "unknown";
  return crypto.createHash("sha256").update(firstIp).digest("hex").slice(0, 24);
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export async function checkRateLimit(
  pool: Pool,
  opts: { scope: string; key: string; limit: number; windowSec: number }
): Promise<RateLimitResult> {
  const bucketKey = `${opts.scope}:${opts.key}`.slice(0, 128);
  const windowSec = Math.max(1, Math.floor(opts.windowSec));
  const limit = Math.max(1, Math.floor(opts.limit));

  try {
    await pool.query(
      `INSERT INTO rate_limits (bucket_key, hit_count, window_start, expires_at)
       VALUES (?, 1, NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND))
       ON DUPLICATE KEY UPDATE
         hit_count = IF(expires_at <= NOW(), 1, hit_count + 1),
         window_start = IF(expires_at <= NOW(), NOW(), window_start),
         expires_at = IF(expires_at <= NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND), expires_at)`,
      [bucketKey, windowSec, windowSec]
    );

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT hit_count, GREATEST(1, TIMESTAMPDIFF(SECOND, NOW(), expires_at)) AS retry_after
       FROM rate_limits WHERE bucket_key = ? LIMIT 1`,
      [bucketKey]
    );

    if (Math.random() < 0.05) {
      pool.query("DELETE FROM rate_limits WHERE expires_at < NOW()").catch(() => {});
    }

    const hitCount = Number(rows[0]?.hit_count ?? 1);
    const retryAfterSec = Math.max(1, Number(rows[0]?.retry_after ?? windowSec));

    return {
      allowed: hitCount <= limit,
      remaining: Math.max(0, limit - hitCount),
      retryAfterSec,
    };
  } catch (err) {
    console.error("[rateLimit] DB error (failing open):", err);
    return {
      allowed: true,
      remaining: limit,
      retryAfterSec: windowSec,
    };
  }
}

export function rateLimitResponse(retryAfterSec: number, message?: string): NextResponse {
  const res = NextResponse.json(
    {
      ok: false,
      error: message || "Too many requests. Please wait a moment and try again.",
      retryAfterSec,
    },
    { status: 429 }
  );
  res.headers.set("Retry-After", String(retryAfterSec));
  return res;
}
