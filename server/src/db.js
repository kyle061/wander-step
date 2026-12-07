import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_SQLITE_PATH = path.resolve(__dirname, '../data/wanderstep.db');

let dbKind = 'sqlite'; // 'postgres' | 'sqlite'
let pgPool = null;
let sqliteDb = null;
let initialized = false;
let initPromise = null;

/**
 * Convert PostgreSQL-style numbered placeholders ($1, $2, ...) into SQLite `?`
 * placeholders and reorder/duplicate params accordingly so one SQL statement
 * works cleanly across both PostgreSQL and SQLite.
 */
function convertPgSqlToSqlite(sql, params = []) {
  const mappedParams = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_match, indexStr) => {
    const idx = Number(indexStr) - 1;
    mappedParams.push(params[idx] === undefined ? null : params[idx]);
    return '?';
  });
  return { sql: convertedSql, params: mappedParams };
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS device_sessions (
    device_id TEXT PRIMARY KEY,
    stride_cm INTEGER NOT NULL DEFAULT 72,
    stride_profile_json TEXT,
    active_session_json TEXT,
    last_synced_at TEXT,
    last_daily_auto_sync_date TEXT,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS visited_spots (
    device_id TEXT NOT NULL,
    spot_key TEXT NOT NULL,
    poi_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    norm_name TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    norm_city TEXT NOT NULL DEFAULT '',
    district TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'attraction',
    address TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    lat DOUBLE PRECISION NOT NULL DEFAULT 0,
    lng DOUBLE PRECISION NOT NULL DEFAULT 0,
    first_visited_at TEXT NOT NULL,
    last_visited_at TEXT NOT NULL,
    visit_count INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'manual',
    route_title TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (device_id, spot_key)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_visited_spots_device_city
    ON visited_spots (device_id, norm_city)`,

  `CREATE INDEX IF NOT EXISTS idx_visited_spots_device_poi
    ON visited_spots (device_id, poi_id)`,

  `CREATE INDEX IF NOT EXISTS idx_visited_spots_device_name
    ON visited_spots (device_id, norm_name)`,

  `CREATE TABLE IF NOT EXISTS daily_steps (
    device_id TEXT NOT NULL,
    step_date TEXT NOT NULL,
    steps INTEGER NOT NULL DEFAULT 0,
    planned_steps INTEGER NOT NULL DEFAULT 0,
    stride_cm INTEGER NOT NULL DEFAULT 72,
    distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
    calories_burned INTEGER NOT NULL DEFAULT 0,
    completed_stop_ids TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (device_id, step_date)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_daily_steps_device_date
    ON daily_steps (device_id, step_date DESC)`,

  `CREATE TABLE IF NOT EXISTS saved_plans (
    device_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    plan_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (device_id, plan_id)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_saved_plans_device_created
    ON saved_plans (device_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS app_config (
    id INTEGER PRIMARY KEY,
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS system_logs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ok',
    summary TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_system_logs_created
    ON system_logs (created_at DESC)`,
];

async function runMigrations() {
  for (const stmt of SCHEMA_STATEMENTS) {
    await execute(stmt);
  }
  // Safe additive column migration for existing databases
  try {
    await execute('ALTER TABLE device_sessions ADD COLUMN stride_profile_json TEXT');
  } catch {
    // Column already exists
  }
}

export async function initDatabase() {
  if (initialized) return getDbInfo();
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const databaseUrl = (process.env.DATABASE_URL || '').trim();

    if (databaseUrl) {
      dbKind = 'postgres';
      pgPool = new pg.Pool({
        connectionString: databaseUrl,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 8000,
      });

      // Retry connection briefly on container boot while Postgres warms up
      let lastErr = null;
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        try {
          await pgPool.query('SELECT 1');
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (lastErr) {
        throw new Error(`无法连接 PostgreSQL 数据库: ${lastErr.message}`);
      }
    } else {
      dbKind = 'sqlite';
      const sqlitePath = process.env.SQLITE_PATH || DEFAULT_SQLITE_PATH;
      const dir = path.dirname(sqlitePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const { DatabaseSync } = await import('node:sqlite');
      sqliteDb = new DatabaseSync(sqlitePath);
      sqliteDb.exec('PRAGMA journal_mode = WAL;');
      sqliteDb.exec('PRAGMA synchronous = NORMAL;');
      sqliteDb.exec('PRAGMA foreign_keys = ON;');
    }

    initialized = true;
    await runMigrations();
    return getDbInfo();
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    initialized = false;
    throw err;
  }
}

export async function query(sql, params = []) {
  if (!initialized) await initDatabase();

  if (dbKind === 'postgres') {
    const res = await pgPool.query(sql, params);
    return res.rows;
  }

  const converted = convertPgSqlToSqlite(sql, params);
  const stmt = sqliteDb.prepare(converted.sql);
  return stmt.all(...converted.params);
}

export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

export async function execute(sql, params = []) {
  if (!initialized) await initDatabase();

  if (dbKind === 'postgres') {
    const res = await pgPool.query(sql, params);
    return { rowCount: res.rowCount || 0 };
  }

  const converted = convertPgSqlToSqlite(sql, params);
  const stmt = sqliteDb.prepare(converted.sql);
  const info = stmt.run(...converted.params);
  return { rowCount: Number(info?.changes || 0) };
}

export function getDbInfo() {
  return {
    type: dbKind,
    initialized,
    sqlitePath: dbKind === 'sqlite' ? process.env.SQLITE_PATH || DEFAULT_SQLITE_PATH : null,
  };
}

export async function getDbStats() {
  if (!initialized) await initDatabase();
  const [devicesRow, visitsRow, stepsRow, plansRow] = await Promise.all([
    queryOne('SELECT COUNT(*) AS count FROM device_sessions'),
    queryOne('SELECT COUNT(*) AS count FROM visited_spots'),
    queryOne('SELECT COUNT(*) AS count FROM daily_steps'),
    queryOne('SELECT COUNT(*) AS count FROM saved_plans'),
  ]);
  return {
    database: dbKind,
    connected: true,
    devices: Number(devicesRow?.count || 0),
    visitedSpots: Number(visitsRow?.count || 0),
    dailyStepRecords: Number(stepsRow?.count || 0),
    savedPlans: Number(plansRow?.count || 0),
  };
}
