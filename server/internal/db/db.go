package db

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	_ "modernc.org/sqlite"
)

type Store struct {
	SQL        *sql.DB
	Kind       string // "postgres" | "sqlite"
	SQLitePath string
}

type Stats struct {
	Database         string `json:"database"`
	Connected        bool   `json:"connected"`
	Devices          int    `json:"devices"`
	VisitedSpots     int    `json:"visitedSpots"`
	DailyStepRecords int    `json:"dailyStepRecords"`
	SavedPlans       int    `json:"savedPlans"`
	TrackedPois      int    `json:"trackedPois"`
}

var pgPlaceholderRe = regexp.MustCompile(`\$(\d+)`)

var schemaStatements = []string{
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
	`CREATE INDEX IF NOT EXISTS idx_visited_spots_device_city ON visited_spots (device_id, norm_city)`,
	`CREATE INDEX IF NOT EXISTS idx_visited_spots_device_poi ON visited_spots (device_id, poi_id)`,
	`CREATE INDEX IF NOT EXISTS idx_visited_spots_device_name ON visited_spots (device_id, norm_name)`,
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
	`CREATE INDEX IF NOT EXISTS idx_daily_steps_device_date ON daily_steps (device_id, step_date DESC)`,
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
	`CREATE INDEX IF NOT EXISTS idx_saved_plans_device_created ON saved_plans (device_id, created_at DESC)`,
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
	`CREATE INDEX IF NOT EXISTS idx_system_logs_created ON system_logs (created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS poi_popularity (
		poi_key TEXT PRIMARY KEY,
		poi_id TEXT NOT NULL DEFAULT '',
		name TEXT NOT NULL DEFAULT '',
		norm_name TEXT NOT NULL DEFAULT '',
		city TEXT NOT NULL DEFAULT '',
		norm_city TEXT NOT NULL DEFAULT '',
		category TEXT NOT NULL DEFAULT 'attraction',
		local_completions INTEGER NOT NULL DEFAULT 0,
		amap_heat INTEGER NOT NULL DEFAULT 0,
		dianping_heat INTEGER NOT NULL DEFAULT 0,
		updated_at TEXT NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS idx_poi_popularity_city ON poi_popularity (norm_city, local_completions DESC)`,
	`CREATE TABLE IF NOT EXISTS poi_detail_cache (
		cache_key TEXT PRIMARY KEY,
		detail_json TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`,
}

func Open(dataDir string) (*Store, error) {
	databaseURL := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	store := &Store{}

	if databaseURL != "" {
		store.Kind = "postgres"
		sqlDB, err := sql.Open("pgx", databaseURL)
		if err != nil {
			return nil, fmt.Errorf("打开 PostgreSQL 失败: %w", err)
		}
		sqlDB.SetMaxOpenConns(16)
		sqlDB.SetMaxIdleConns(6)
		sqlDB.SetConnMaxLifetime(30 * time.Minute)

		var lastErr error
		for attempt := 1; attempt <= 12; attempt++ {
			ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
			err = sqlDB.PingContext(ctx)
			cancel()
			if err == nil {
				lastErr = nil
				break
			}
			lastErr = err
			time.Sleep(1500 * time.Millisecond)
		}
		if lastErr != nil {
			_ = sqlDB.Close()
			return nil, fmt.Errorf("无法连接 PostgreSQL 数据库: %w", lastErr)
		}
		store.SQL = sqlDB
	} else {
		store.Kind = "sqlite"
		sqlitePath := strings.TrimSpace(os.Getenv("SQLITE_PATH"))
		if sqlitePath == "" {
			sqlitePath = filepath.Join(dataDir, "wanderstep.db")
		}
		if err := os.MkdirAll(filepath.Dir(sqlitePath), 0o755); err != nil {
			return nil, err
		}
		sqlDB, err := sql.Open("sqlite", sqlitePath)
		if err != nil {
			return nil, fmt.Errorf("打开 SQLite 失败: %w", err)
		}
		sqlDB.SetMaxOpenConns(1)
		_, _ = sqlDB.Exec(`PRAGMA journal_mode = WAL;`)
		_, _ = sqlDB.Exec(`PRAGMA synchronous = NORMAL;`)
		_, _ = sqlDB.Exec(`PRAGMA foreign_keys = ON;`)
		store.SQL = sqlDB
		store.SQLitePath = sqlitePath
	}

	if err := store.migrate(); err != nil {
		_ = store.SQL.Close()
		return nil, err
	}
	return store, nil
}

func (s *Store) Close() error {
	if s.SQL != nil {
		return s.SQL.Close()
	}
	return nil
}

func (s *Store) rewrite(query string, args []any) (string, []any) {
	if s.Kind == "postgres" {
		return query, args
	}
	var mapped []any
	converted := pgPlaceholderRe.ReplaceAllStringFunc(query, func(m string) string {
		idx, _ := strconv.Atoi(strings.TrimPrefix(m, "$"))
		if idx >= 1 && idx <= len(args) {
			mapped = append(mapped, args[idx-1])
		} else {
			mapped = append(mapped, nil)
		}
		return "?"
	})
	return converted, mapped
}

func (s *Store) Exec(ctx context.Context, query string, args ...any) (sql.Result, error) {
	q, a := s.rewrite(query, args)
	return s.SQL.ExecContext(ctx, q, a...)
}

func (s *Store) Query(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	q, a := s.rewrite(query, args)
	return s.SQL.QueryContext(ctx, q, a...)
}

func (s *Store) QueryRow(ctx context.Context, query string, args ...any) *sql.Row {
	q, a := s.rewrite(query, args)
	return s.SQL.QueryRowContext(ctx, q, a...)
}

func (s *Store) migrate() error {
	ctx := context.Background()
	for _, stmt := range schemaStatements {
		if _, err := s.Exec(ctx, stmt); err != nil {
			return fmt.Errorf("数据库迁移失败: %w", err)
		}
	}
	// Safe additive migration for older databases
	_, _ = s.Exec(ctx, `ALTER TABLE device_sessions ADD COLUMN stride_profile_json TEXT`)
	return nil
}

func (s *Store) GetStats(ctx context.Context) Stats {
	stats := Stats{
		Database:  s.Kind,
		Connected: true,
	}
	_ = s.QueryRow(ctx, `SELECT COUNT(*) FROM device_sessions`).Scan(&stats.Devices)
	_ = s.QueryRow(ctx, `SELECT COUNT(*) FROM visited_spots`).Scan(&stats.VisitedSpots)
	_ = s.QueryRow(ctx, `SELECT COUNT(*) FROM daily_steps`).Scan(&stats.DailyStepRecords)
	_ = s.QueryRow(ctx, `SELECT COUNT(*) FROM saved_plans`).Scan(&stats.SavedPlans)
	_ = s.QueryRow(ctx, `SELECT COUNT(*) FROM poi_popularity`).Scan(&stats.TrackedPois)
	return stats
}
