import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { type Pool, type RowDataPacket } from "mysql2/promise";

function isPrivateOrLoopbackIp(raw: string): boolean {
  let ip = raw.trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith("[") && ip.includes("]")) {
    ip = ip.slice(1, ip.indexOf("]"));
  }
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  if (ip === "localhost" || ip === "::1") return true;
  if (ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;

  const ipv4Parts = ip.split(".");
  if (ipv4Parts.length === 4 && ipv4Parts.every((p) => /^\d{1,3}$/.test(p))) {
    const a = Number(ipv4Parts[0]);
    const b = Number(ipv4Parts[1]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function getClientIpHash(req: NextRequest): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  let clientIp = "";

  if (cfIp) {
    clientIp = cfIp;
  } else if (realIp) {
    clientIp = realIp;
  } else {
    const xff = req.headers.get("x-forwarded-for") || "";
    const hops = xff
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i--) {
      if (!isPrivateOrLoopbackIp(hops[i])) {
        clientIp = hops[i];
        break;
      }
    }
    if (!clientIp && hops.length > 0) {
      clientIp = hops[0];
    }
  }

  const normalizedIp = clientIp || "unknown";
  return crypto.createHash("sha256").update(normalizedIp).digest("hex").slice(0, 24);
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export async function checkRateLimit(
  pool: Pool,
  opts: { scope: string; key: string; limit: number; windowSec: number; failClosed?: boolean }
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
    if (opts.failClosed) {
      console.error("[rateLimit] DB error (failing closed):", err);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: 60,
      };
    }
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
  res.headers.set("Cache-Control", "no-store");
  return res;
}
