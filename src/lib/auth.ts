import crypto from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { type Pool, type PoolConnection, type RowDataPacket } from "mysql2/promise";
import { getDistrictById } from "@/data/districts";
import { INITIAL_AI_RATING, MAX_AI_RATING, MIN_AI_RATING } from "@/lib/elo";
import { normalizeTimeControl } from "@/lib/timeControls";

const scryptAsync = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike,
  salt: crypto.BinaryLike,
  keylen: number
) => Promise<Buffer>;

export const MAX_PASSWORD_LENGTH = 128;
export const DUMMY_SCRYPT_HASH = `scrypt$${"0".repeat(32)}$${"0".repeat(128)}`;

export const USER_SESSION_COOKIE = "dabaru_user_session";
export const GUEST_SESSION_COOKIE = "dabaru_guest_session";
export const ADMIN_SESSION_COOKIE = "dabaru_admin_session";
export const VALID_GUEST_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

const GUEST_COOKIE_TTL_SEC = 365 * 86400;

let cachedGuestSecret: string | Buffer | null = null;
let cachedDerivedGuestSecret: Buffer | null | undefined = undefined;

// Derived slowly (scrypt) from the server's own secrets, so a guest cookie can no longer be used
// to guess ADMIN_PASSWORD offline when GUEST_SESSION_SECRET is missing.
function getDerivedGuestSecret(): Buffer | null {
  if (cachedDerivedGuestSecret !== undefined) return cachedDerivedGuestSecret;
  const serverSecrets = [
    process.env.DATABASE_URL,
    process.env.DB_PASSWORD,
    process.env.ADMIN_PASSWORD,
  ].filter(Boolean);
  cachedDerivedGuestSecret =
    serverSecrets.length > 0
      ? crypto.scryptSync(serverSecrets.join("\n"), "dabaru-guest-cookie-v2", 32)
      : null;
  return cachedDerivedGuestSecret;
}

function getGuestSigningSecret(): string | Buffer {
  if (cachedGuestSecret) return cachedGuestSecret;
  if (process.env.GUEST_SESSION_SECRET) {
    cachedGuestSecret = process.env.GUEST_SESSION_SECRET;
  } else {
    cachedGuestSecret = getDerivedGuestSecret() ?? crypto.randomBytes(32);
  }
  return cachedGuestSecret;
}

// Cookies issued before the change above. Still accepted so nobody loses their guest account;
// /api/state re-signs them. Safe to delete about a year after deploying.
function getLegacyGuestSecret(): string | null {
  return process.env.ADMIN_PASSWORD || process.env.DATABASE_URL || null;
}

function guestSignature(playerId: string, secret: string | Buffer): Buffer {
  return crypto.createHmac("sha256", secret).update(playerId).digest();
}

function signGuestId(playerId: string): string {
  return `${playerId}.${guestSignature(playerId, getGuestSigningSecret()).toString("hex")}`;
}

function verifyGuestToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const dotIdx = token.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const playerId = token.slice(0, dotIdx);
  const sigHex = token.slice(dotIdx + 1);
  if (!VALID_GUEST_ID_RE.test(playerId) || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return null;
  }
  const sigBuf = Buffer.from(sigHex, "hex");
  if (crypto.timingSafeEqual(sigBuf, guestSignature(playerId, getGuestSigningSecret()))) {
    return playerId;
  }
  // If the app ever ran briefly before GUEST_SESSION_SECRET was set, keep those guest cookies valid too.
  if (process.env.GUEST_SESSION_SECRET) {
    const derivedSecret = getDerivedGuestSecret();
    if (derivedSecret && crypto.timingSafeEqual(sigBuf, guestSignature(playerId, derivedSecret))) {
      return playerId;
    }
  }
  const legacySecret = getLegacyGuestSecret();
  if (legacySecret && crypto.timingSafeEqual(sigBuf, guestSignature(playerId, legacySecret))) {
    return playerId;
  }
  return null;
}

export function toPublicPlayerId(playerId: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${playerId}:public`)
    .digest("hex")
    .slice(0, 14);
  return `p_${digest}`;
}

export function toBanAppealRef(playerId: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${playerId}:appeal`)
    .digest("hex")
    .slice(0, 6)
    .toUpperCase();
  return `DBR-${digest}`;
}

const USERNAME_RE = /^[A-Za-z0-9_-]{3,22}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const UNIQUE_SUFFIXES = [
  "Knight", "Gambit", "Blitz", "Rook", "Dabaru", "Mate", "King", "Queen",
  "Fork", "Pin", "Tactics", "Pawn", "Bishop", "Master", "Tiger", "Shark",
  "Bullet", "Storm", "Pro", "Endgame", "Check", "Wizard", "Star", "Ace",
];

export function normalizeUsername(raw: string): { display: string; lower: string } {
  const display = raw.trim().slice(0, 22);
  return { display, lower: display.toLowerCase() };
}

export function validateUsername(raw: string): { valid: boolean; display: string; lower: string; error?: string } {
  const trimmed = raw.trim();
  if (trimmed.length < 3) {
    return { valid: false, display: trimmed, lower: trimmed.toLowerCase(), error: "Username must be at least 3 characters." };
  }
  if (trimmed.length > 22) {
    return { valid: false, display: trimmed, lower: trimmed.toLowerCase(), error: "Username must be 22 characters or fewer." };
  }
  const { display, lower } = normalizeUsername(trimmed);
  if (!USERNAME_RE.test(display)) {
    return {
      valid: false,
      display,
      lower,
      error: "Use only letters, numbers, underscores (_), or hyphens (-).",
    };
  }
  return { valid: true, display, lower };
}

export function validateEmail(raw: string): { valid: boolean; normalized: string | null; error?: string } {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return { valid: true, normalized: null };
  if (trimmed.length > 180 || !EMAIL_RE.test(trimmed)) {
    return { valid: false, normalized: null, error: "Please enter a valid email address." };
  }
  return { valid: true, normalized: trimmed };
}

export async function generateUniqueUsername(
  db: Pool | PoolConnection,
  zillaId?: string,
  excludePlayerId?: string
): Promise<string> {
  const district = getDistrictById(zillaId || "dhaka");
  const baseCity = district.name.replace(/[^A-Za-z]/g, "").slice(0, 11) || "Dabaru";

  for (let attempt = 0; attempt < 25; attempt++) {
    const suffix = UNIQUE_SUFFIXES[Math.floor(Math.random() * UNIQUE_SUFFIXES.length)];
    const digits = attempt < 10
      ? Math.floor(10 + Math.random() * 89)
      : Math.floor(100 + Math.random() * 8999);
    const candidate = `${baseCity}${suffix}${digits}`.slice(0, 22);
    const lower = candidate.toLowerCase();

    const [rows] = await db.query<RowDataPacket[]>(
      excludePlayerId
        ? "SELECT id FROM players WHERE username_lower = ? AND id <> ? LIMIT 1"
        : "SELECT id FROM players WHERE username_lower = ? LIMIT 1",
      excludePlayerId ? [lower, excludePlayerId] : [lower]
    );
    if (rows.length === 0) return candidate;
  }

  return `${baseCity.slice(0, 10)}${Date.now().toString(36).slice(-6)}`.slice(0, 22);
}

export async function checkUsernameAvailability(
  db: Pool | PoolConnection,
  rawUsername: string,
  excludePlayerId?: string,
  zillaId?: string
): Promise<{
  valid: boolean;
  available: boolean;
  username: string;
  error?: string;
  suggestion?: string;
}> {
  const v = validateUsername(rawUsername);
  if (!v.valid) {
    return { valid: false, available: false, username: v.display, error: v.error };
  }

  const [rows] = await db.query<RowDataPacket[]>(
    excludePlayerId
      ? "SELECT id FROM players WHERE username_lower = ? AND id <> ? LIMIT 1"
      : "SELECT id FROM players WHERE username_lower = ? LIMIT 1",
    excludePlayerId ? [v.lower, excludePlayerId] : [v.lower]
  );

  if (rows.length === 0) {
    return { valid: true, available: true, username: v.display };
  }

  // Suggest a guaranteed-unique variant based on their chosen name
  const base = v.display.replace(/[0-9]+$/, "").slice(0, 17) || v.display.slice(0, 17);
  let suggestion = "";
  for (let i = 0; i < 12; i++) {
    const num = Math.floor(10 + Math.random() * 899);
    const cand = `${base}${num}`.slice(0, 22);
    const [check] = await db.query<RowDataPacket[]>(
      "SELECT id FROM players WHERE username_lower = ? LIMIT 1",
      [cand.toLowerCase()]
    );
    if (check.length === 0) {
      suggestion = cand;
      break;
    }
  }
  if (!suggestion) {
    suggestion = await generateUniqueUsername(db, zillaId, excludePlayerId);
  }

  return {
    valid: true,
    available: false,
    username: v.display,
    error: "That username is already taken.",
    suggestion,
  };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const derived = await scryptAsync(password, salt, 64);
    const expected = Buffer.from(hashHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function verifyAdminPassword(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || expected.trim().length === 0) return false;
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createAuthSession(
  pool: Pool,
  opts: { playerId: string | null; role: "user" | "admin"; ttlDays: number }
): Promise<{ token: string; maxAgeSec: number }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const maxAgeSec = Math.round(opts.ttlDays * 86400);

  await pool.query(
    `INSERT INTO auth_sessions (token_hash, player_id, role, expires_at)
     VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))`,
    [tokenHash, opts.playerId, opts.role, maxAgeSec]
  );

  // Opportunistically clean expired sessions
  pool.query("DELETE FROM auth_sessions WHERE expires_at < NOW()").catch(() => {});

  return { token, maxAgeSec };
}

interface CachedAuthSession {
  playerId: string | null;
  role: "user" | "admin";
  expiresAtMs: number;
  cachedAtMs: number;
}

const AUTH_SESSION_CACHE_TTL_MS = 60_000;
const MAX_AUTH_SESSION_CACHE = 2_000;

declare global {
  // eslint-disable-next-line no-var
  var __dabaruAuthSessionCache: Map<string, CachedAuthSession> | undefined;
}

function getAuthSessionCache(): Map<string, CachedAuthSession> {
  if (!globalThis.__dabaruAuthSessionCache) {
    globalThis.__dabaruAuthSessionCache = new Map();
  }
  return globalThis.__dabaruAuthSessionCache;
}

export async function getSessionFromCookies(
  pool: Pool,
  role: "user" | "admin"
): Promise<{ playerId: string | null; role: "user" | "admin"; tokenHash: string } | null> {
  const cookieStore = await cookies();
  const name = role === "admin" ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const token = cookieStore.get(name)?.value;
  if (!token || token.length < 32) return null;

  const tokenHash = hashToken(token);
  const cacheKey = `${role}:${tokenHash}`;
  const now = Date.now();
  const cache = getAuthSessionCache();
  const cached = cache.get(cacheKey);
  if (
    cached &&
    cached.expiresAtMs > now &&
    now - cached.cachedAtMs < AUTH_SESSION_CACHE_TTL_MS
  ) {
    return {
      playerId: cached.playerId,
      role: cached.role,
      tokenHash,
    };
  }
  if (cached) {
    cache.delete(cacheKey);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT player_id, role, expires_at FROM auth_sessions
     WHERE token_hash = ? AND role = ? AND expires_at > NOW() LIMIT 1`,
    [tokenHash, role]
  );
  if (rows.length === 0) return null;

  const playerId = rows[0].player_id ? String(rows[0].player_id) : null;
  const rawExp = rows[0].expires_at ? new Date(rows[0].expires_at).getTime() : now + AUTH_SESSION_CACHE_TTL_MS;
  const expiresAtMs = Number.isFinite(rawExp) ? rawExp : now + AUTH_SESSION_CACHE_TTL_MS;
  cache.set(cacheKey, {
    playerId,
    role,
    expiresAtMs,
    cachedAtMs: now,
  });
  if (cache.size > MAX_AUTH_SESSION_CACHE) {
    const overflow = cache.size - MAX_AUTH_SESSION_CACHE;
    let removed = 0;
    for (const k of cache.keys()) {
      cache.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }

  return {
    playerId,
    role,
    tokenHash,
  };
}

export async function revokeSessionFromCookies(
  pool: Pool,
  role: "user" | "admin"
): Promise<string | null> {
  const cookieStore = await cookies();
  const name = role === "admin" ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  const token = cookieStore.get(name)?.value;
  if (!token) return null;
  const tokenHash = hashToken(token);
  getAuthSessionCache().delete(`${role}:${tokenHash}`);
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT player_id FROM auth_sessions WHERE token_hash = ? AND role = ? LIMIT 1",
    [tokenHash, role]
  );
  const playerId = rows.length > 0 && rows[0].player_id ? String(rows[0].player_id) : null;
  await pool.query("DELETE FROM auth_sessions WHERE token_hash = ?", [tokenHash]);
  return playerId;
}

export async function getGuestIdFromCookies(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(GUEST_SESSION_COOKIE)?.value;
  return verifyGuestToken(token);
}

export function setGuestSessionCookie(res: NextResponse, playerId: string): void {
  const cleanId = playerId.trim();
  if (!VALID_GUEST_ID_RE.test(cleanId)) return;
  res.cookies.set(GUEST_SESSION_COOKIE, signGuestId(cleanId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GUEST_COOKIE_TTL_SEC,
  });
}

export function clearGuestSessionCookie(res: NextResponse): void {
  res.cookies.set(GUEST_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function resolveAuthenticatedPlayer(
  pool: Pool,
  _reqFallbackGuestId?: string | null
): Promise<{
  playerId: string | null;
  isAuthenticatedUser: boolean;
  hasVerifiedGuestCookie: boolean;
}> {
  const userSession = await getSessionFromCookies(pool, "user");
  if (userSession?.playerId) {
    return {
      playerId: userSession.playerId,
      isAuthenticatedUser: true,
      hasVerifiedGuestCookie: false,
    };
  }
  const guestId = await getGuestIdFromCookies();
  if (guestId) {
    return {
      playerId: guestId,
      isAuthenticatedUser: false,
      hasVerifiedGuestCookie: true,
    };
  }
  return {
    playerId: null,
    isAuthenticatedUser: false,
    hasVerifiedGuestCookie: false,
  };
}

export function setSessionCookie(
  res: NextResponse,
  role: "user" | "admin",
  token: string,
  maxAgeSec: number
): void {
  const name = role === "admin" ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  res.cookies.set(name, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSec,
  });
}

export function clearSessionCookie(res: NextResponse, role: "user" | "admin"): void {
  const name = role === "admin" ? ADMIN_SESSION_COOKIE : USER_SESSION_COOKIE;
  res.cookies.set(name, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function mapPlayerRowToProfile(
  p: RowDataPacket,
  today: string,
  validDistrictId: string
) {
  const isBanned = Number(p.is_banned ?? 0) === 1;
  return {
    nickname: String(p.nickname),
    zillaId: validDistrictId,
    zillaChangesUsed: Math.max(0, Number(p.zilla_changes_used ?? 0)),
    personalElo: Number(p.personal_elo),
    aiRating: Math.max(
      MIN_AI_RATING,
      Math.min(MAX_AI_RATING, Number(p.ai_rating ?? INITIAL_AI_RATING))
    ),
    winStreak: Number(p.win_streak),
    bestStreak: Number(p.best_streak),
    todayZillaElo: p.today_date === today ? Number(p.today_zilla_elo) : 0,
    wins: Number(p.wins),
    losses: Number(p.losses),
    draws: Number(p.draws),
    preferredTimeControl: normalizeTimeControl(p.preferred_tc),
    feedbackPromptSeen: Number(p.feedback_prompt_seen ?? 0) === 1,
    onboarded: true,
    isRegistered: Number(p.is_registered ?? 0) === 1,
    email: p.email ? String(p.email) : null,
    isBanned,
    banReason: p.ban_reason ? String(p.ban_reason) : null,
    bannedAt: p.banned_at ? new Date(p.banned_at).toISOString() : null,
    banRef: isBanned && p.id ? toBanAppealRef(String(p.id)) : null,
  };
}
