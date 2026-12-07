package config

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"wander-step-server/internal/db"
)

type AIPreset struct {
	Label        string `json:"label"`
	BaseURL      string `json:"baseUrl"`
	DefaultModel string `json:"defaultModel"`
}

type AIConfig struct {
	Provider          string  `json:"provider"`
	BaseURL           string  `json:"baseUrl"`
	APIKey            string  `json:"apiKey"`
	Model             string  `json:"model"`
	Temperature       float64 `json:"temperature"`
	SystemPromptExtra string  `json:"systemPromptExtra"`
}

type AMapConfig struct {
	WebServiceKey       string `json:"webServiceKey"`
	JsAPIKey            string `json:"jsApiKey"`
	JsSecurityCode      string `json:"jsSecurityCode"`
	DefaultRadiusMeters int    `json:"defaultRadiusMeters"`
}

type IntensityProfile struct {
	Label                 string  `json:"label"`
	StopsMin              int     `json:"stopsMin"`
	StopsMax              int     `json:"stopsMax"`
	TargetSteps           string  `json:"targetSteps"`
	ExploreStepMultiplier float64 `json:"exploreStepMultiplier"`
}

type PlannerConfig struct {
	DefaultStrideCm   int                         `json:"defaultStrideCm"`
	WalkingSpeedMpm   int                         `json:"walkingSpeedMpm"`
	IntensityProfiles map[string]IntensityProfile `json:"intensityProfiles"`
}

type AppConfig struct {
	AI        AIConfig      `json:"ai"`
	AMap      AMapConfig    `json:"amap"`
	Planner   PlannerConfig `json:"planner"`
	UpdatedAt *string       `json:"updatedAt"`
}

type LogEntry struct {
	ID        string `json:"id"`
	Type      string `json:"type"`
	Status    string `json:"status"`
	Summary   string `json:"summary"`
	Timestamp string `json:"timestamp"`
}

var AIPresets = map[string]AIPreset{
	"deepseek": {Label: "DeepSeek", BaseURL: "https://api.deepseek.com/v1", DefaultModel: "deepseek-chat"},
	"qwen":     {Label: "通义千问 (DashScope)", BaseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", DefaultModel: "qwen-plus"},
	"openai":   {Label: "OpenAI", BaseURL: "https://api.openai.com/v1", DefaultModel: "gpt-4o-mini"},
	"gemini":   {Label: "Google Gemini (OpenAI 兼容)", BaseURL: "https://generativelanguage.googleapis.com/v1beta/openai", DefaultModel: "gemini-2.5-flash"},
	"custom":   {Label: "自定义 OpenAI 兼容接口", BaseURL: "", DefaultModel: ""},
}

func DefaultConfig() AppConfig {
	return AppConfig{
		AI: AIConfig{
			Provider:    "deepseek",
			BaseURL:     AIPresets["deepseek"].BaseURL,
			Model:       AIPresets["deepseek"].DefaultModel,
			Temperature: 0.7,
		},
		AMap: AMapConfig{
			DefaultRadiusMeters: 5000,
		},
		Planner: PlannerConfig{
			DefaultStrideCm: 72,
			WalkingSpeedMpm: 75,
			IntensityProfiles: map[string]IntensityProfile{
				"high":     {Label: "特种兵高强度", StopsMin: 6, StopsMax: 8, TargetSteps: "18,000 - 25,000 步", ExploreStepMultiplier: 1.35},
				"balanced": {Label: "经典平衡游", StopsMin: 4, StopsMax: 5, TargetSteps: "10,000 - 14,000 步", ExploreStepMultiplier: 1.15},
				"relaxed":  {Label: "轻松慢漫游", StopsMin: 3, StopsMax: 4, TargetSteps: "5,000 - 8,500 步", ExploreStepMultiplier: 1.0},
				"foodie":   {Label: "必吃美食专享", StopsMin: 4, StopsMax: 6, TargetSteps: "7,000 - 11,500 步", ExploreStepMultiplier: 1.05},
			},
		},
	}
}

type Manager struct {
	store   *db.Store
	dataDir string
	mu      sync.RWMutex
	cfg     AppConfig
}

func NewManager(store *db.Store, dataDir string) (*Manager, error) {
	m := &Manager{
		store:   store,
		dataDir: dataDir,
		cfg:     DefaultConfig(),
	}
	if err := m.init(); err != nil {
		return nil, err
	}
	return m, nil
}

func (m *Manager) init() error {
	ctx := context.Background()
	var raw string
	err := m.store.QueryRow(ctx, `SELECT config_json FROM app_config WHERE id = 1`).Scan(&raw)
	if err == nil && strings.TrimSpace(raw) != "" {
		cfg := DefaultConfig()
		if json.Unmarshal([]byte(raw), &cfg) == nil {
			normalizeConfigDefaults(&cfg)
			m.mu.Lock()
			m.cfg = cfg
			m.mu.Unlock()
			return nil
		}
	}

	// Fallback: migrate legacy config.json if present
	legacyPath := filepath.Join(m.dataDir, "config.json")
	if data, readErr := os.ReadFile(legacyPath); readErr == nil {
		cfg := DefaultConfig()
		if json.Unmarshal(data, &cfg) == nil {
			normalizeConfigDefaults(&cfg)
			m.mu.Lock()
			m.cfg = cfg
			m.mu.Unlock()
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	b, _ := json.Marshal(m.Load())
	_, err = m.store.Exec(ctx, `
		INSERT INTO app_config (id, config_json, updated_at)
		VALUES (1, $1, $2)
		ON CONFLICT (id) DO UPDATE SET
			config_json = EXCLUDED.config_json,
			updated_at = EXCLUDED.updated_at`, string(b), now)
	return err
}

func normalizeConfigDefaults(cfg *AppConfig) {
	def := DefaultConfig()
	if cfg.AMap.DefaultRadiusMeters <= 0 {
		cfg.AMap.DefaultRadiusMeters = def.AMap.DefaultRadiusMeters
	}
	if cfg.Planner.DefaultStrideCm <= 0 {
		cfg.Planner.DefaultStrideCm = def.Planner.DefaultStrideCm
	}
	if cfg.Planner.WalkingSpeedMpm <= 0 {
		cfg.Planner.WalkingSpeedMpm = def.Planner.WalkingSpeedMpm
	}
	if len(cfg.Planner.IntensityProfiles) == 0 {
		cfg.Planner.IntensityProfiles = def.Planner.IntensityProfiles
	}
	cfg.AI.APIKey = strings.TrimSpace(cfg.AI.APIKey)
	cfg.AI.BaseURL = strings.TrimSpace(cfg.AI.BaseURL)
	cfg.AI.Model = strings.TrimSpace(cfg.AI.Model)
	cfg.AMap.WebServiceKey = strings.TrimSpace(cfg.AMap.WebServiceKey)
	cfg.AMap.JsAPIKey = strings.TrimSpace(cfg.AMap.JsAPIKey)
	cfg.AMap.JsSecurityCode = strings.TrimSpace(cfg.AMap.JsSecurityCode)
}

func (m *Manager) Load() AppConfig {
	m.mu.RLock()
	defer m.mu.RUnlock()
	cp := m.cfg
	if m.cfg.Planner.IntensityProfiles != nil {
		cp.Planner.IntensityProfiles = make(map[string]IntensityProfile, len(m.cfg.Planner.IntensityProfiles))
		for k, v := range m.cfg.Planner.IntensityProfiles {
			cp.Planner.IntensityProfiles[k] = v
		}
	}
	return cp
}

type PartialConfig struct {
	AI      map[string]any `json:"ai"`
	AMap    map[string]any `json:"amap"`
	Planner map[string]any `json:"planner"`
}

func (m *Manager) Save(ctx context.Context, partial PartialConfig) (AppConfig, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	next := m.cfg
	if partial.AI != nil {
		if v, ok := stringVal(partial.AI, "provider"); ok {
			next.AI.Provider = v
		}
		if v, ok := stringVal(partial.AI, "baseUrl"); ok {
			next.AI.BaseURL = strings.TrimSpace(v)
		}
		if v, ok := stringVal(partial.AI, "apiKey"); ok && !strings.Contains(v, "****") {
			next.AI.APIKey = strings.TrimSpace(v)
		}
		if v, ok := stringVal(partial.AI, "model"); ok {
			next.AI.Model = strings.TrimSpace(v)
		}
		if v, ok := floatVal(partial.AI, "temperature"); ok {
			next.AI.Temperature = v
		}
		if v, ok := stringVal(partial.AI, "systemPromptExtra"); ok {
			next.AI.SystemPromptExtra = v
		}
	}
	if partial.AMap != nil {
		if v, ok := stringVal(partial.AMap, "webServiceKey"); ok && !strings.Contains(v, "****") {
			next.AMap.WebServiceKey = strings.TrimSpace(v)
		}
		if v, ok := stringVal(partial.AMap, "jsApiKey"); ok && !strings.Contains(v, "****") {
			next.AMap.JsAPIKey = strings.TrimSpace(v)
		}
		if v, ok := stringVal(partial.AMap, "jsSecurityCode"); ok && !strings.Contains(v, "****") {
			next.AMap.JsSecurityCode = strings.TrimSpace(v)
		}
		if v, ok := floatVal(partial.AMap, "defaultRadiusMeters"); ok && v > 0 {
			next.AMap.DefaultRadiusMeters = int(v)
		}
	}
	if partial.Planner != nil {
		if v, ok := floatVal(partial.Planner, "defaultStrideCm"); ok && v > 0 {
			next.Planner.DefaultStrideCm = int(v)
		}
		if v, ok := floatVal(partial.Planner, "walkingSpeedMpm"); ok && v > 0 {
			next.Planner.WalkingSpeedMpm = int(v)
		}
	}

	normalizeConfigDefaults(&next)
	now := time.Now().UTC().Format(time.RFC3339)
	next.UpdatedAt = &now

	b, err := json.Marshal(next)
	if err != nil {
		return next, err
	}
	_, err = m.store.Exec(ctx, `
		INSERT INTO app_config (id, config_json, updated_at)
		VALUES (1, $1, $2)
		ON CONFLICT (id) DO UPDATE SET
			config_json = EXCLUDED.config_json,
			updated_at = EXCLUDED.updated_at`, string(b), now)
	if err != nil {
		return next, err
	}

	m.cfg = next
	return next, nil
}

func MaskSecret(secret string) string {
	s := strings.TrimSpace(secret)
	if s == "" {
		return ""
	}
	if len(s) <= 8 {
		return strings.Repeat("*", len(s))
	}
	stars := len(s) - 8
	if stars > 16 {
		stars = 16
	}
	return s[:4] + strings.Repeat("*", stars) + s[len(s)-4:]
}

func (m *Manager) PublicAdminConfig() map[string]any {
	cfg := m.Load()
	return map[string]any{
		"ai": map[string]any{
			"provider":          cfg.AI.Provider,
			"baseUrl":           cfg.AI.BaseURL,
			"apiKeyMasked":      MaskSecret(cfg.AI.APIKey),
			"hasApiKey":         cfg.AI.APIKey != "",
			"model":             cfg.AI.Model,
			"temperature":       cfg.AI.Temperature,
			"systemPromptExtra": cfg.AI.SystemPromptExtra,
		},
		"amap": map[string]any{
			"webServiceKeyMasked":  MaskSecret(cfg.AMap.WebServiceKey),
			"hasWebServiceKey":     cfg.AMap.WebServiceKey != "",
			"jsApiKeyMasked":       MaskSecret(cfg.AMap.JsAPIKey),
			"hasJsApiKey":          cfg.AMap.JsAPIKey != "",
			"jsSecurityCodeMasked": MaskSecret(cfg.AMap.JsSecurityCode),
			"hasJsSecurityCode":    cfg.AMap.JsSecurityCode != "",
			"defaultRadiusMeters":  cfg.AMap.DefaultRadiusMeters,
		},
		"planner":   cfg.Planner,
		"presets":   AIPresets,
		"updatedAt": cfg.UpdatedAt,
	}
}

func (m *Manager) AppendLog(logType, status, summary string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		var buf [4]byte
		_, _ = rand.Read(buf[:])
		id := time.Now().Format("20060102150405.000") + "-" + hex.EncodeToString(buf[:])
		now := time.Now().UTC().Format(time.RFC3339)
		if status == "" {
			status = "ok"
		}
		_, _ = m.store.Exec(ctx, `
			INSERT INTO system_logs (id, type, status, summary, created_at)
			VALUES ($1, $2, $3, $4, $5)`, id, logType, status, summary, now)
	}()
}

func (m *Manager) ReadLogs(ctx context.Context) []LogEntry {
	rows, err := m.store.Query(ctx, `
		SELECT id, type, status, summary, created_at
		FROM system_logs
		ORDER BY created_at DESC
		LIMIT 60`)
	if err != nil {
		return []LogEntry{}
	}
	defer rows.Close()

	logs := make([]LogEntry, 0, 32)
	for rows.Next() {
		var e LogEntry
		if scanErr := rows.Scan(&e.ID, &e.Type, &e.Status, &e.Summary, &e.Timestamp); scanErr == nil {
			logs = append(logs, e)
		}
	}
	return logs
}

func stringVal(m map[string]any, key string) (string, bool) {
	v, ok := m[key]
	if !ok || v == nil {
		return "", false
	}
	s, ok := v.(string)
	return s, ok
}

func floatVal(m map[string]any, key string) (float64, bool) {
	v, ok := m[key]
	if !ok || v == nil {
		return 0, false
	}
	switch n := v.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	default:
		return 0, false
	}
}
