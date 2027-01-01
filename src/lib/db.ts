import mysql, { type Pool, type PoolConnection, type RowDataPacket } from "mysql2/promise";
import { DISTRICTS } from "@/data/districts";

declare global {
  // eslint-disable-next-line no-var
  var __dabaruMysqlPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __dabaruSchemaPromise: Promise<void> | undefined;
  // eslint-disable-next-line no-var
  var __dabaruHasTotalGamesCol: boolean | undefined;
  // eslint-disable-next-line no-var
  var __dabaruTotalGamesChecked: boolean | undefined;
}

export function hasPlayersTotalGamesColumn(): boolean {
  return Boolean(globalThis.__dabaruHasTotalGamesCol);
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

function resolveConnectionLimit(): number {
  const raw = process.env.DB_CONNECTION_LIMIT?.trim();
  const parsed = raw ? Number(raw) : NaN;
  if (!Number.isFinite(parsed)) return 15;
  return Math.max(5, Math.min(50, Math.floor(parsed)));
}

export function getPool(): Pool {
  if (!globalThis.__dabaruMysqlPool) {
    const connectionLimit = resolveConnectionLimit();
    const dbUrl = process.env.DATABASE_URL?.trim();
    if (dbUrl) {
      globalThis.__dabaruMysqlPool = mysql.createPool({
        uri: dbUrl,
        waitForConnections: true,
        connectionLimit,
        maxIdle: connectionLimit,
        idleTimeout: 120_000,
        queueLimit: 0,
        connectTimeout: 10_000,
        enableKeepAlive: true,
        charset: "utf8mb4",
      });
    } else {
      const host = process.env.DB_HOST?.trim() || "127.0.0.1";
      globalThis.__dabaruMysqlPool = mysql.createPool({
        host,
        port: Number(process.env.DB_PORT || 3306),
        user: process.env.DB_USER?.trim(),
        password: process.env.DB_PASSWORD ?? "",
        database: process.env.DB_NAME?.trim(),
        waitForConnections: true,
        connectionLimit,
        maxIdle: connectionLimit,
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
): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (Number(rows[0]?.cnt ?? 0) === 0) {
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definitionSql}`);
    return true;
  }
  return false;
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
         (SELECT host_seen_ms FROM live_rooms LIMIT 1) AS r_hseen_chk,
         (SELECT guest_seen_ms FROM live_rooms LIMIT 1) AS r_gseen_chk,
         (SELECT activity FROM active_sessions LIMIT 1) AS s_chk,
         (SELECT time_control FROM active_sessions LIMIT 1) AS s_tc_chk,
         (SELECT is_ai FROM active_sessions LIMIT 1) AS s_ai_chk,
         (SELECT hit_count FROM rate_limits LIMIT 1) AS rl_chk,
         (SELECT token_hash FROM auth_sessions LIMIT 1) AS a_chk,
         (SELECT room_id FROM matches LIMIT 1) AS m_chk,
         (SELECT match_mode FROM matches LIMIT 1) AS m_mode_chk,
         (SELECT opponent_id FROM matches LIMIT 1) AS m_opp_chk,
         (SELECT moves_san FROM matches LIMIT 1) AS m_san_chk,
         (SELECT opponent_personal_delta FROM matches LIMIT 1) AS m_opd_chk,
         (SELECT status FROM friend_room_logs LIMIT 1) AS frl_chk,
         (SELECT feedback_prompt_seen FROM players LIMIT 1) AS p_fb_chk,
         (SELECT status FROM user_feedback LIMIT 1) AS fb_chk,
         (SELECT admin_note FROM user_feedback LIMIT 1) AS fb_note_chk,
         (SELECT user_notified_at FROM user_feedback LIMIT 1) AS fb_notify_chk,
         (SELECT host_tab_switches FROM live_rooms LIMIT 1) AS r_htab_chk,
         (SELECT guest_tab_switches FROM live_rooms LIMIT 1) AS r_gtab_chk,
         (SELECT host_blur_ms FROM live_rooms LIMIT 1) AS r_hblur_chk,
         (SELECT guest_blur_ms FROM live_rooms LIMIT 1) AS r_gblur_chk,
         (SELECT is_banned FROM players LIMIT 1) AS p_ban_chk,
         (SELECT ban_reason FROM players LIMIT 1) AS p_banr_chk,
         (SELECT banned_at FROM players LIMIT 1) AS p_bana_chk,
         (SELECT host_tab_switches FROM matches LIMIT 1) AS m_htab_chk,
         (SELECT guest_tab_switches FROM matches LIMIT 1) AS m_gtab_chk,
         (SELECT host_blur_sec FROM matches LIMIT 1) AS m_hblur_chk,
         (SELECT guest_blur_sec FROM matches LIMIT 1) AS m_gblur_chk,
         (SELECT status FROM player_reports LIMIT 1) AS pr_chk,
         (SELECT source FROM analysis_events LIMIT 1) AS ae_chk,
         (SELECT status FROM friendships LIMIT 1) AS fr_chk,
         (SELECT event_type FROM friend_events LIMIT 1) AS fe_chk,
         (SELECT target_player_id FROM live_rooms LIMIT 1) AS r_tgt_chk,
         (SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'live_rooms' AND COLUMN_NAME = 'recorded'
          LIMIT 1) AS r_recorded_type,
         (SELECT fen FROM live_rooms LIMIT 1) AS r_fen_chk,
         (SELECT merged_into_room_id FROM live_rooms LIMIT 1) AS r_merged_chk,
         (SELECT rematch_offered_by FROM live_rooms LIMIT 1) AS r_rem_off_chk,
         (SELECT rematch_declined_by FROM live_rooms LIMIT 1) AS r_rem_dec_chk,
         (SELECT rematch_room_id FROM live_rooms LIMIT 1) AS r_rem_room_chk,
         (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'players' AND COLUMN_NAME = 'total_games') AS p_tg_chk,
         (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'players' AND INDEX_NAME = 'idx_players_banned') AS p_ban_idx_chk`
    );
    const recordedType = String(fast[0]?.r_recorded_type ?? "").toLowerCase();
    const hasTotalGames = Number(fast[0]?.p_tg_chk ?? 0) > 0;
    const hasBannedIdx = Number(fast[0]?.p_ban_idx_chk ?? 0) > 0;
    if (
      Number(fast[0]?.d_cnt ?? 0) >= DISTRICTS.length &&
      recordedType.includes("unsigned") &&
      hasBannedIdx &&
      (hasTotalGames || Boolean(globalThis.__dabaruTotalGamesChecked))
    ) {
      globalThis.__dabaruHasTotalGamesCol = hasTotalGames;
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
      feedback_prompt_seen TINYINT(1) NOT NULL DEFAULT 0,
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
      opponent_id VARCHAR(64) NULL,
      opponent_name VARCHAR(32) NOT NULL,
      opponent_zilla_id VARCHAR(40) NOT NULL,
      opponent_elo INT NOT NULL,
      is_ai TINYINT(1) NOT NULL DEFAULT 1,
      match_mode ENUM('ai','queue','friend') NOT NULL DEFAULT 'ai',
      time_control VARCHAR(8) NOT NULL,
      outcome ENUM('win','loss','draw') NOT NULL,
      reason VARCHAR(48) NOT NULL,
      personal_delta INT NOT NULL,
      zilla_delta INT NOT NULL,
      moves_count INT NOT NULL DEFAULT 0,
      final_fen VARCHAR(128) NOT NULL,
      player_color CHAR(1) NULL,
      player_elo INT NULL,
      opponent_personal_delta INT NULL,
      moves_san TEXT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_matches_created (created_at),
      INDEX idx_matches_player (player_id),
      INDEX idx_matches_opponent (opponent_id),
      INDEX idx_matches_zilla (player_zilla_id),
      INDEX idx_matches_room (room_id),
      INDEX idx_matches_mode (match_mode)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS friend_room_logs (
      room_id VARCHAR(32) NOT NULL PRIMARY KEY,
      host_id VARCHAR(64) NOT NULL,
      host_name VARCHAR(32) NOT NULL,
      host_zilla_id VARCHAR(40) NOT NULL,
      guest_id VARCHAR(64) NULL,
      guest_name VARCHAR(32) NULL,
      guest_zilla_id VARCHAR(40) NULL,
      time_control VARCHAR(8) NOT NULL,
      status ENUM('created','joined','completed','cancelled') NOT NULL DEFAULT 'created',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      joined_at TIMESTAMP NULL,
      completed_at TIMESTAMP NULL,
      INDEX idx_frl_created (created_at),
      INDEX idx_frl_status (status)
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
      host_seen_ms BIGINT NULL,
      guest_seen_ms BIGINT NULL,
      resigned_by VARCHAR(64) NULL,
      winner_color CHAR(1) NULL,
      end_reason VARCHAR(48) NULL,
      recorded TINYINT UNSIGNED NOT NULL DEFAULT 0,
      fen VARCHAR(128) NULL,
      merged_into_room_id VARCHAR(32) NULL,
      rematch_offered_by VARCHAR(64) NULL,
      rematch_declined_by VARCHAR(64) NULL,
      rematch_room_id VARCHAR(32) NULL,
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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_feedback (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      player_id VARCHAR(64) NULL,
      player_name VARCHAR(32) NOT NULL DEFAULT 'Guest',
      zilla_id VARCHAR(40) NULL,
      is_registered TINYINT(1) NOT NULL DEFAULT 0,
      category ENUM('suggestion','bug','praise','other') NOT NULL DEFAULT 'suggestion',
      rating TINYINT NULL,
      message TEXT NOT NULL,
      source ENUM('auto_prompt','corner_button') NOT NULL DEFAULT 'auto_prompt',
      matches_played INT NOT NULL DEFAULT 0,
      status ENUM('new','read','resolved') NOT NULL DEFAULT 'new',
      admin_note VARCHAR(500) NULL,
      resolved_at TIMESTAMP NULL,
      user_notified_at TIMESTAMP NULL,
      page_context VARCHAR(32) NULL,
      user_agent VARCHAR(255) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_feedback_created (created_at),
      INDEX idx_feedback_status (status),
      INDEX idx_feedback_player (player_id),
      INDEX idx_feedback_notify (player_id, status, user_notified_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS player_reports (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      reporter_id VARCHAR(64) NULL,
      reporter_name VARCHAR(32) NOT NULL DEFAULT 'Guest',
      reported_player_id VARCHAR(64) NULL,
      reported_name VARCHAR(32) NOT NULL DEFAULT 'Rival',
      reported_zilla_id VARCHAR(40) NULL,
      room_id VARCHAR(32) NULL,
      match_id BIGINT NULL,
      time_control VARCHAR(12) NULL,
      reason ENUM('engine','stalling','username','other') NOT NULL DEFAULT 'engine',
      note VARCHAR(500) NULL,
      moves_san TEXT NULL,
      reported_color CHAR(1) NULL,
      reported_tab_switches INT NULL,
      reported_blur_sec INT NULL,
      status ENUM('open','reviewed','actioned','dismissed') NOT NULL DEFAULT 'open',
      admin_note VARCHAR(500) NULL,
      reviewed_at TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_reports_status (status, created_at),
      INDEX idx_reports_reported (reported_player_id),
      INDEX idx_reports_room (room_id),
      UNIQUE KEY uq_report_reporter_room (reporter_id, room_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS analysis_events (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      visitor_id VARCHAR(64) NOT NULL,
      player_id VARCHAR(64) NULL,
      player_name VARCHAR(64) NULL,
      zilla_id VARCHAR(40) NULL,
      is_registered TINYINT(1) NOT NULL DEFAULT 0,
      origin ENUM('ingame','imported') NOT NULL,
      source ENUM('post_game','history','chesscom','pgn_paste','sample') NOT NULL,
      external_platform VARCHAR(32) NULL,
      match_id BIGINT NULL,
      room_id VARCHAR(32) NULL,
      time_control VARCHAR(16) NULL,
      moves_count INT NOT NULL DEFAULT 0,
      white_accuracy DECIMAL(5,1) NULL,
      black_accuracy DECIMAL(5,1) NULL,
      white_game_rating INT NULL,
      black_game_rating INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_analysis_created (created_at),
      INDEX idx_analysis_origin_source (origin, source),
      INDEX idx_analysis_visitor (visitor_id),
      INDEX idx_analysis_player (player_id),
      INDEX idx_analysis_match (match_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS friendships (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      requester_id VARCHAR(64) NOT NULL,
      addressee_id VARCHAR(64) NOT NULL,
      status ENUM('pending','accepted','blocked') NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_friend_pair (requester_id, addressee_id),
      INDEX idx_friend_addressee_status (addressee_id, status),
      INDEX idx_friend_requester_status (requester_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS friend_events (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      event_type ENUM(
        'request_sent',
        'request_accepted',
        'request_declined',
        'request_cancelled',
        'friend_removed',
        'player_blocked',
        'direct_challenge_sent',
        'direct_challenge_joined',
        'direct_challenge_dismissed'
      ) NOT NULL,
      actor_id VARCHAR(64) NOT NULL,
      target_id VARCHAR(64) NOT NULL,
      source VARCHAR(24) NULL,
      room_id VARCHAR(32) NULL,
      time_control VARCHAR(12) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_fe_created (created_at),
      INDEX idx_fe_type_created (event_type, created_at),
      INDEX idx_fe_actor (actor_id, created_at),
      INDEX idx_fe_target (target_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
  `);

  // One-time safe historical backfill of friend_events from existing friendships
  const [feCntRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM friend_events"
  );
  if (Number(feCntRows[0]?.cnt ?? 0) === 0) {
    await pool.query(
      `INSERT INTO friend_events (event_type, actor_id, target_id, source, created_at)
       SELECT 'request_sent', requester_id, addressee_id, 'legacy', created_at
       FROM friendships
       WHERE status IN ('pending', 'accepted')`
    );
    await pool.query(
      `INSERT INTO friend_events (event_type, actor_id, target_id, source, created_at)
       SELECT 'request_accepted', addressee_id, requester_id, 'legacy', updated_at
       FROM friendships
       WHERE status = 'accepted'`
    );
    await pool.query(
      `INSERT INTO friend_events (event_type, actor_id, target_id, source, created_at)
       SELECT 'player_blocked', requester_id, addressee_id, 'legacy', updated_at
       FROM friendships
       WHERE status = 'blocked'`
    );
  }

  await ensureColumn(pool, "live_rooms", "target_player_id", "VARCHAR(64) NULL");
  await ensureIndex(
    pool,
    "live_rooms",
    "idx_live_rooms_target",
    "CREATE INDEX idx_live_rooms_target ON live_rooms (target_player_id, status, updated_at)"
  );

  // Idempotent column migrations for pre-existing tables
  await ensureColumn(pool, "matches", "room_id", "VARCHAR(32) NULL");
  await ensureColumn(pool, "matches", "opponent_id", "VARCHAR(64) NULL");
  await ensureColumn(pool, "matches", "player_color", "CHAR(1) NULL");
  await ensureColumn(pool, "matches", "player_elo", "INT NULL");
  await ensureColumn(pool, "matches", "opponent_personal_delta", "INT NULL");
  await ensureColumn(pool, "matches", "moves_san", "TEXT NULL");
  await ensureIndex(
    pool,
    "matches",
    "idx_matches_opponent",
    "CREATE INDEX idx_matches_opponent ON matches (opponent_id)"
  );
  const addedMatchMode = await ensureColumn(
    pool,
    "matches",
    "match_mode",
    "ENUM('ai','queue','friend') NULL DEFAULT NULL"
  );
  await ensureColumn(pool, "live_rooms", "winner_color", "CHAR(1) NULL");
  await ensureColumn(pool, "live_rooms", "end_reason", "VARCHAR(48) NULL");
  await ensureColumn(pool, "live_rooms", "fen", "VARCHAR(128) NULL");
  await ensureColumn(pool, "live_rooms", "merged_into_room_id", "VARCHAR(32) NULL");
  await ensureColumn(pool, "live_rooms", "rematch_offered_by", "VARCHAR(64) NULL");
  await ensureColumn(pool, "live_rooms", "rematch_declined_by", "VARCHAR(64) NULL");
  await ensureColumn(pool, "live_rooms", "rematch_room_id", "VARCHAR(32) NULL");
  await ensureColumn(pool, "live_rooms", "recorded", "TINYINT UNSIGNED NOT NULL DEFAULT 0");
  const [recordedColRows] = await pool.query<RowDataPacket[]>(
    `SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'live_rooms' AND COLUMN_NAME = 'recorded'
     LIMIT 1`
  );
  const recordedColType = String(recordedColRows[0]?.COLUMN_TYPE ?? "").toLowerCase();
  if (recordedColType === "tinyint(1)" || (recordedColType.startsWith("tinyint") && !recordedColType.includes("unsigned"))) {
    await pool.query(
      "ALTER TABLE `live_rooms` MODIFY COLUMN `recorded` TINYINT UNSIGNED NOT NULL DEFAULT 0"
    );
  }
  await ensureColumn(pool, "live_rooms", "host_seen_ms", "BIGINT NULL");
  await ensureColumn(pool, "live_rooms", "guest_seen_ms", "BIGINT NULL");
  await ensureColumn(pool, "live_rooms", "host_tab_switches", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "live_rooms", "guest_tab_switches", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "live_rooms", "host_blur_ms", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "live_rooms", "guest_blur_ms", "INT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "matches", "host_tab_switches", "INT NULL");
  await ensureColumn(pool, "matches", "guest_tab_switches", "INT NULL");
  await ensureColumn(pool, "matches", "host_blur_sec", "INT NULL");
  await ensureColumn(pool, "matches", "guest_blur_sec", "INT NULL");

  // Backfill matches.match_mode safely from live_rooms and historical room_id conventions
  const [needsModeBackfill] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM matches WHERE match_mode IS NULL OR (is_ai = 0 AND match_mode = 'ai')`
  );
  if (addedMatchMode || Number(needsModeBackfill[0]?.cnt ?? 0) > 0) {
    await pool.query(
      `UPDATE matches m
       INNER JOIN live_rooms r ON r.room_id = m.room_id
       SET m.match_mode = CASE WHEN m.is_ai = 1 THEN 'ai' ELSE r.mode END
       WHERE m.match_mode IS NULL OR (m.is_ai = 0 AND m.match_mode = 'ai')`
    );
    await pool.query(
      `UPDATE matches
       SET match_mode = CASE
         WHEN is_ai = 1 THEN 'ai'
         WHEN room_id LIKE 'FRIEND-%' OR CHAR_LENGTH(room_id) = 6 THEN 'friend'
         ELSE 'queue'
       END
       WHERE match_mode IS NULL OR (is_ai = 0 AND match_mode = 'ai')`
    );
    await pool.query(
      `ALTER TABLE matches MODIFY COLUMN match_mode ENUM('ai','queue','friend') NOT NULL DEFAULT 'ai'`
    );
  }
  await ensureIndex(
    pool,
    "matches",
    "idx_matches_mode",
    "CREATE INDEX idx_matches_mode ON matches (match_mode)"
  );

  // One-time historical backfill into friend_room_logs so funnel counts satisfy created >= friend matches
  const [frlCntRows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM friend_room_logs"
  );
  if (Number(frlCntRows[0]?.cnt ?? 0) === 0) {
    await pool.query(
      `INSERT IGNORE INTO friend_room_logs
         (room_id, host_id, host_name, host_zilla_id, guest_id, guest_name, guest_zilla_id, time_control, status, created_at, joined_at, completed_at)
       SELECT
         room_id, player_id, player_name, player_zilla_id,
         opponent_id, opponent_name, opponent_zilla_id,
         time_control, 'completed', created_at, created_at, created_at
       FROM matches
       WHERE match_mode = 'friend' AND room_id IS NOT NULL AND room_id <> ''`
    );
  }

  // Optional accounts + unique username + activity tracking columns
  await ensureColumn(pool, "players", "username_lower", "VARCHAR(32) NULL");
  await ensureColumn(pool, "players", "email", "VARCHAR(190) NULL");
  await ensureColumn(pool, "players", "password_hash", "VARCHAR(255) NULL");
  await ensureColumn(pool, "players", "is_registered", "TINYINT(1) NOT NULL DEFAULT 0");
  await ensureColumn(pool, "players", "ai_rating", "INT NOT NULL DEFAULT 350");
  await ensureColumn(pool, "players", "zilla_changes_used", "TINYINT NOT NULL DEFAULT 0");
  await ensureColumn(pool, "players", "feedback_prompt_seen", "TINYINT(1) NOT NULL DEFAULT 0");
  await ensureColumn(pool, "players", "is_banned", "TINYINT(1) NOT NULL DEFAULT 0");
  await ensureColumn(pool, "players", "ban_reason", "VARCHAR(255) NULL");
  await ensureColumn(pool, "players", "banned_at", "TIMESTAMP NULL");
  await ensureColumn(pool, "user_feedback", "admin_note", "VARCHAR(500) NULL");
  await ensureColumn(pool, "user_feedback", "resolved_at", "TIMESTAMP NULL");
  await ensureColumn(pool, "user_feedback", "user_notified_at", "TIMESTAMP NULL");
  await ensureIndex(
    pool,
    "user_feedback",
    "idx_feedback_notify",
    "CREATE INDEX idx_feedback_notify ON user_feedback (player_id, status, user_notified_at)"
  );
  await ensureColumn(pool, "players", "last_seen", "TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP");
  await ensureColumn(pool, "active_sessions", "player_id", "VARCHAR(64) NULL");
  await ensureColumn(pool, "active_sessions", "activity", "VARCHAR(16) NOT NULL DEFAULT 'lobby'");
  await ensureColumn(pool, "active_sessions", "time_control", "VARCHAR(8) NULL");
  await ensureColumn(pool, "active_sessions", "is_ai", "TINYINT(1) NOT NULL DEFAULT 0");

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
  await ensureIndex(
    pool,
    "players",
    "idx_players_leaderboard",
    "CREATE INDEX idx_players_leaderboard ON players (personal_elo, wins)"
  );
  await ensureIndex(
    pool,
    "players",
    "idx_players_banned",
    "CREATE INDEX idx_players_banned ON players (is_banned, banned_at)"
  );

  // Stored generated column + composite index for qualified leaderboard queries
  try {
    const [tgCheckBefore] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'players' AND COLUMN_NAME = 'total_games'`
    );
    if (Number(tgCheckBefore[0]?.cnt ?? 0) === 0) {
      await pool.query(
        "ALTER TABLE `players` ADD COLUMN `total_games` INT AS (`wins` + `losses` + `draws`) STORED"
      );
    }
  } catch (err) {
    console.warn("[db] Could not add players.total_games generated column (falling back):", err);
  }

  let hasTotalGamesCol = false;
  try {
    const [tgCheckAfter] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'players' AND COLUMN_NAME = 'total_games'`
    );
    hasTotalGamesCol = Number(tgCheckAfter[0]?.cnt ?? 0) > 0;
  } catch {
    hasTotalGamesCol = false;
  }
  globalThis.__dabaruHasTotalGamesCol = hasTotalGamesCol;

  if (hasTotalGamesCol) {
    try {
      await ensureIndex(
        pool,
        "players",
        "idx_players_qualified_rank",
        "CREATE INDEX idx_players_qualified_rank ON players (total_games, personal_elo, wins)"
      );
    } catch (err) {
      console.warn("[db] Could not add idx_players_qualified_rank index:", err);
    }
  }
  globalThis.__dabaruTotalGamesChecked = true;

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

let cachedMatchCount: { at: number; value: number } | null = null;

/** Site-wide match total. Counting the whole table is slow on small hosting, so refresh once a minute. */
export async function getTotalMatches(db: Pool | PoolConnection): Promise<number> {
  if (!cachedMatchCount || Date.now() - cachedMatchCount.at > 60_000) {
    const [rows] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM matches");
    cachedMatchCount = { at: Date.now(), value: Number(rows[0]?.cnt ?? 0) };
  }
  return cachedMatchCount.value;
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
  feedback_prompt_seen?: number;
  is_banned?: number;
  ban_reason?: string | null;
  banned_at?: string | Date | null;
}

export interface DbTickerRow extends RowDataPacket {
  id: number;
  text: string;
  type: string;
  created_at: Date | string;
}
