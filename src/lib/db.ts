import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";
import { DISTRICTS } from "@/data/districts";

declare global {
  // eslint-disable-next-line no-var
  var __dabaruMysqlPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __dabaruSchemaPromise: Promise<void> | undefined;
}

export function getDhakaDateString(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function isDbConfigured(): boolean {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return true;
  }
  return Boolean(
    process.env.DB_HOST &&
      process.env.DB_USER &&
      process.env.DB_NAME
  );
}

export function getPool(): Pool {
  if (!globalThis.__dabaruMysqlPool) {
    const dbUrl = process.env.DATABASE_URL?.trim();
    if (dbUrl) {
      globalThis.__dabaruMysqlPool = mysql.createPool({
        uri: dbUrl,
        waitForConnections: true,
        connectionLimit: 3,
        maxIdle: 3,
        idleTimeout: 120_000,
        queueLimit: 0,
        connectTimeout: 10_000,
        enableKeepAlive: true,
        charset: "utf8mb4",
      });
    } else {
      globalThis.__dabaruMysqlPool = mysql.createPool({
        host: process.env.DB_HOST?.trim() || "127.0.0.1",
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER?.trim(),
        password: process.env.DB_PASSWORD ?? "",
        database: process.env.DB_NAME?.trim(),
        waitForConnections: true,
        connectionLimit: 3,
        maxIdle: 3,
        idleTimeout: 120_000,
        queueLimit: 0,
        connectTimeout: 10_000,
        enableKeepAlive: true,
        charset: "utf8mb4",
      });
    }
  }
  return globalThis.__dabaruMysqlPool;
}

async function ensureColumn(
  pool: Pool,
  table: string,
  column: string,
  definitionSql: string
): Promise<void> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (Number(rows[0]?.cnt ?? 0) === 0) {
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definitionSql}`);
  }
}

async function ensureIndex(
  pool: Pool,
  table: string,
  indexName: string,
  createSql: string
): Promise<void> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName]
  );
  if (Number(rows[0]?.cnt ?? 0) === 0) {
    await pool.query(createSql);
  }
}

export async function ensureSchema(): Promise<void> {
  if (!isDbConfigured()) return;
  if (!globalThis.__dabaruSchemaPromise) {
    globalThis.__dabaruSchemaPromise = runSchemaBootstrap().catch((err) => {
      // Allow retrying on the next request if transient boot error happens
      globalThis.__dabaruSchemaPromise = undefined;
      throw err;
    });
  }
  return globalThis.__dabaruSchemaPromise;
}

async function runSchemaBootstrap(): Promise<void> {
  const pool = getPool();

  // Fast-path: 1 single query verifies all tables & migrated columns exist (avoids ~25 DDL/INFO_SCHEMA queries on cold start)
  try {
    const [fast] = await pool.query<RowDataPacket[]>(
      `SELECT
         (SELECT COUNT(*) FROM districts) AS d_cnt,
         (SELECT zilla_changes_used FROM players LIMIT 1) AS p_chk,
         (SELECT recorded FROM live_rooms LIMIT 1) AS r_chk,
         (SELECT activity FROM active_sessions LIMIT 1) AS s_chk,
         (SELECT hit_count FROM rate_limits LIMIT 1) AS rl_chk,
         (SELECT token_hash FROM auth_sessions LIMIT 1) AS a_chk,
         (SELECT room_id FROM matches LIMIT 1) AS m_chk`
    );
    if (Number(fast[0]?.d_cnt ?? 0) >= DISTRICTS.length) {
      return;
    }
  } catch {
    // Missing table or column on a fresh DB -> fall through to full idempotent bootstrap
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS districts (
      id VARCHAR(40) NOT NULL PRIMARY KEY,
      name VARCHAR(64) NOT NULL,
      bn_name VARCHAR(64) NOT NULL,
      division VARCHAR(32) NOT NULL,
      code VARCHAR(8) NOT NULL,
      elo INT NOT NULL DEFAULT 1200,
      wins INT NOT NULL DEFAULT 0,
      losses INT NOT NULL DEFAULT 0,
      draws INT NOT NULL DEFAULT 0,
      prev_rank INT NOT NULL DEFAULT 32,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS players (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      nickname VARCHAR(32) NOT NULL,
      zilla_id VARCHAR(40) NOT NULL,
      zilla_changes_used TINYINT NOT NULL DEFAULT 0,
      personal_elo INT NOT NULL DEFAULT 1200,
      ai_rating INT NOT NULL DEFAULT 350,
      win_streak INT NOT NULL DEFAULT 0,
      best_streak INT NOT NULL DEFAULT 0,
      today_zilla_elo INT NOT NULL DEFAULT 0,
      today_date VARCHAR(10) NOT NULL,
      wins INT NOT NULL DEFAULT 0,
      losses INT NOT NULL DEFAULT 0,
      draws INT NOT NULL DEFAULT 0,
      preferred_tc VARCHAR(8) NOT NULL DEFAULT '1+0',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS matches (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      room_id VARCHAR(32) NULL,
      player_id VARCHAR(64) NOT NULL,
      player_name VARCHAR(32) NOT NULL,
      player_zilla_id VARCHAR(40) NOT NULL,
      opponent_name VARCHAR(32) NOT NULL,
      opponent_zilla_id VARCHAR(40) NOT NULL,
      opponent_elo INT NOT NULL,
      is_ai TINYINT(1) NOT NULL DEFAULT 1,
      time_control VARCHAR(8) NOT NULL,
      outcome ENUM('win','loss','draw') NOT NULL,
      reason VARCHAR(48) NOT NULL,
      personal_delta INT NOT NULL,
      zilla_delta INT NOT NULL,
      moves_count INT NOT NULL DEFAULT 0,
      final_fen VARCHAR(128) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_matches_created (created_at),
      INDEX idx_matches_player (player_id),
      INDEX idx_matches_zilla (player_zilla_id),
      INDEX idx_matches_room (room_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ticker_events (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      text VARCHAR(255) NOT NULL,
      type VARCHAR(24) NOT NULL DEFAULT 'match',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ticker_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS active_sessions (
      session_id VARCHAR(64) NOT NULL PRIMARY KEY,
      zilla_id VARCHAR(40) NOT NULL,
      last_seen TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sessions_seen (last_seen)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS live_rooms (
      room_id VARCHAR(32) NOT NULL PRIMARY KEY,
      status ENUM('waiting','playing','ended') NOT NULL DEFAULT 'waiting',
      mode ENUM('queue','friend') NOT NULL DEFAULT 'queue',
      time_control VARCHAR(8) NOT NULL,
      host_id VARCHAR(64) NOT NULL,
      host_name VARCHAR(32) NOT NULL,
      host_zilla_id VARCHAR(40) NOT NULL,
      host_elo INT NOT NULL,
      host_color CHAR(1) NOT NULL DEFAULT 'w',
      guest_id VARCHAR(64) NULL,
      guest_name VARCHAR(32) NULL,
      guest_zilla_id VARCHAR(40) NULL,
      guest_elo INT NULL,
      moves_json MEDIUMTEXT NULL,
      reactions_json TEXT NULL,
      white_ms INT NOT NULL,
      black_ms INT NOT NULL,
      resigned_by VARCHAR(64) NULL,
      winner_color CHAR(1) NULL,
      end_reason VARCHAR(48) NULL,
      recorded TINYINT(1) NOT NULL DEFAULT 0,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_rooms_queue (status, mode, time_control, updated_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash CHAR(64) NOT NULL PRIMARY KEY,
      player_id VARCHAR(64) NULL,
      role ENUM('user','admin') NOT NULL DEFAULT 'user',
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_auth_player (player_id),
      INDEX idx_auth_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket_key VARCHAR(128) NOT NULL PRIMARY KEY,
      hit_count INT NOT NULL DEFAULT 1,
      window_start TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP NOT NULL,
      INDEX idx_rate_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // Idempotent column migrations for pre-existing tables
  await ensureColumn(pool, "matches", "room_id", "VARCHAR(32) NULL");
  await ensureColumn(pool, "live_rooms", "winner_color", "CHAR(1) NULL");
  await ensureColumn(pool, "live_rooms", "end_reason", "VARCHAR(48) NULL");
  await ensureColumn(pool, "live_rooms", "recorded", "TINYINT(1) NOT NULL DEFAULT 0");

  // Optional accounts + unique username + activity tracking columns
  await ensureColumn(pool, "players", "username_lower", "VARCHAR(32) NULL");
  await ensureColumn(pool, "players", "email", "VARCHAR(190) NULL");
  await ensureColumn(pool, "players", "password_hash", "VARCHAR(255) NULL");
  await ensureColumn(pool, "players", "is_registered", "TINYINT(1) NOT NULL DEFAULT 0");
  await ensureColumn(pool, "players", "ai_rating", "INT NOT NULL DEFAULT 350");
  await ensureColumn(pool, "players", "zilla_changes_used", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "players", "last_seen", "TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP");
  await ensureColumn(pool, "active_sessions", "player_id", "VARCHAR(64) NULL");
  await ensureColumn(pool, "active_sessions", "activity", "VARCHAR(16) NOT NULL DEFAULT 'lobby'");

  // Backfill & deduplicate players.username_lower BEFORE adding unique index
  const [missingLower] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM players WHERE username_lower IS NULL OR username_lower = ''"
  );
  if (Number(missingLower[0]?.cnt ?? 0) > 0) {
    const [allPlayers] = await pool.query<RowDataPacket[]>(
      "SELECT id, nickname, username_lower FROM players ORDER BY created_at ASC, id ASC"
    );
    const used = new Set<string>();
    for (const row of allPlayers) {
      const existing = typeof row.username_lower === "string" ? row.username_lower.trim().toLowerCase() : "";
      if (existing && !used.has(existing)) {
        used.add(existing);
        continue;
      }
      const rawBase = String(row.nickname || "player")
        .trim()
        .replace(/[^A-Za-z0-9_-]/g, "")
        .slice(0, 18) || "player";
      let candidate = rawBase;
      let suffix = 2;
      while (used.has(candidate.toLowerCase())) {
        candidate = `${rawBase.slice(0, 18)}${suffix}`;
        suffix += 1;
      }
      used.add(candidate.toLowerCase());
      await pool.query(
        "UPDATE players SET nickname = ?, username_lower = ? WHERE id = ?",
        [candidate, candidate.toLowerCase(), String(row.id)]
      );
    }
  }

  // Safely add unique indexes once data is deduplicated
  await ensureIndex(
    pool,
    "players",
    "uq_players_username_lower",
    "CREATE UNIQUE INDEX uq_players_username_lower ON players (username_lower)"
  );
  await ensureIndex(
    pool,
    "players",
    "uq_players_email",
    "CREATE UNIQUE INDEX uq_players_email ON players (email)"
  );

  // Seed all 64 Bangladesh districts at clean REAL baseline (1200 ELO, 0W-0L-0D)
  const [rows] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM districts");
  const existingCount = Number(rows[0]?.cnt ?? 0);
  if (existingCount < DISTRICTS.length) {
    const ordered = [...DISTRICTS].sort((a, b) => a.name.localeCompare(b.name));
    const values = ordered.map((d, idx) => [
      d.id,
      d.name,
      d.bnName,
      d.division,
      d.code,
      1200,
      0,
      0,
      0,
      idx + 1,
    ]);
    await pool.query(
      `INSERT IGNORE INTO districts (id, name, bn_name, division, code, elo, wins, losses, draws, prev_rank)
       VALUES ?`,
      [values]
    );
  }
}

export interface DbDistrictRow extends RowDataPacket {
  id: string;
  name: string;
  bn_name: string;
  division: string;
  code: string;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  prev_rank: number;
}

export interface DbPlayerRow extends RowDataPacket {
  id: string;
  nickname: string;
  username_lower?: string | null;
  email?: string | null;
  password_hash?: string | null;
  is_registered?: number;
  zilla_id: string;
  zilla_changes_used?: number;
  personal_elo: number;
  ai_rating?: number;
  win_streak: number;
  best_streak: number;
  today_zilla_elo: number;
  today_date: string;
  wins: number;
  losses: number;
  draws: number;
  preferred_tc: string;
}

export interface DbTickerRow extends RowDataPacket {
  id: number;
  text: string;
  type: string;
  created_at: Date | string;
}
