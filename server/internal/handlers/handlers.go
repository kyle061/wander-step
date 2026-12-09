package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"wander-step-server/internal/amap"
	"wander-step-server/internal/config"
	"wander-step-server/internal/db"
	"wander-step-server/internal/detail"
	"wander-step-server/internal/planner"
	"wander-step-server/internal/releases"
	"wander-step-server/internal/syncsvc"
	"wander-step-server/internal/weather"
)

type Server struct {
	Store         *db.Store
	Cfg           *config.Manager
	Amap          *amap.Client
	Popularity    *amap.PopularityService
	Detail        *detail.Service
	Planner       *planner.Service
	Sync          *syncsvc.Service
	Releases      *releases.Service
	Weather       *weather.Service
	PublicDir     string
	AdminPassword string
}

func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()

	// Static Admin Dashboard & App Store Legal Pages
	adminDir := filepath.Join(s.PublicDir, "admin")
	legalDir := filepath.Join(s.PublicDir, "legal")
	mux.Handle("/admin/", http.StripPrefix("/admin/", http.FileServer(http.Dir(adminDir))))
	mux.HandleFunc("/admin", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, filepath.Join(adminDir, "index.html"))
	})
	mux.HandleFunc("/privacy", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, filepath.Join(legalDir, "privacy.html"))
	})
	mux.HandleFunc("/support", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFile(w, r, filepath.Join(legalDir, "support.html"))
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" {
			http.Redirect(w, r, "/admin", http.StatusFound)
			return
		}
		http.NotFound(w, r)
	})

	// Health
	mux.HandleFunc("/api/health", s.handleHealth)

	// Admin APIs
	mux.HandleFunc("/api/admin/config", s.withAdminAuth(s.handleAdminConfig))
	mux.HandleFunc("/api/admin/test-ai", s.withAdminAuth(s.handleAdminTestAI))
	mux.HandleFunc("/api/admin/test-amap", s.withAdminAuth(s.handleAdminTestAmap))
	mux.HandleFunc("/api/admin/logs", s.withAdminAuth(s.handleAdminLogs))

	// Mobile Public APIs
	mux.HandleFunc("/api/client-config", s.handleClientConfig)
	mux.HandleFunc("/api/geocode", s.handleGeocode)
	mux.HandleFunc("/api/nearby", s.handleNearby)
	mux.HandleFunc("/api/poi-detail", s.handlePoiDetail)
	mux.HandleFunc("/api/poi/completion", s.handlePoiCompletion)
	mux.HandleFunc("/api/plan", s.handlePlan)
	mux.HandleFunc("/api/plan/recalculate", s.handlePlanRecalculate)
	mux.HandleFunc("/api/weather-butler", s.handleWeatherButler)
	mux.HandleFunc("/api/sync/state", s.handleSyncState)
	mux.HandleFunc("/api/sync/upload", s.handleSyncUpload)
	mux.HandleFunc("/api/visits", s.handleVisits)
	mux.HandleFunc("/api/visits/check", s.handleVisitsCheck)
	mux.HandleFunc("/api/steps/summary", s.handleStepsCompat)
	mux.HandleFunc("/api/steps/sync", s.handleStepsCompat)
	mux.HandleFunc("/api/app/latest-release", s.handleLatestRelease)

	return withCORS(mux)
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-password")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) withAdminAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.AdminPassword != "" {
			if r.Header.Get("x-admin-password") != s.AdminPassword {
				writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "需要管理员密码验证"})
				return
			}
		}
		next(w, r)
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	cfg := s.Cfg.Load()
	stats := s.Store.GetStats(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":             true,
		"service":        "wander-step-server",
		"runtime":        "go",
		"database":       stats.Database,
		"dbConnected":    stats.Connected,
		"stats":          stats,
		"aiConfigured":   cfg.AI.APIKey != "",
		"amapConfigured": cfg.AMap.WebServiceKey != "",
		"adminProtected": s.AdminPassword != "",
		"timestamp":      time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleAdminConfig(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":     true,
			"config": s.Cfg.PublicAdminConfig(),
		})
	case http.MethodPut:
		var partial config.PartialConfig
		if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&partial); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "配置 JSON 格式错误"})
			return
		}
		if _, err := s.Cfg.Save(r.Context(), partial); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
			return
		}
		s.Cfg.AppendLog("config_update", "ok", "管理员更新了 AI Token / 高德地图配置")
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":     true,
			"config": s.Cfg.PublicAdminConfig(),
		})
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

func (s *Server) handleAdminTestAI(w http.ResponseWriter, r *http.Request) {
	saved := s.Cfg.Load()
	var body struct {
		AI *config.AIConfig `json:"ai"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	eff := saved.AI
	if body.AI != nil {
		if body.AI.BaseURL != "" {
			eff.BaseURL = body.AI.BaseURL
		}
		if body.AI.Model != "" {
			eff.Model = body.AI.Model
		}
		if body.AI.APIKey != "" && !strings.Contains(body.AI.APIKey, "****") {
			eff.APIKey = body.AI.APIKey
		}
	}
	ok, msg := s.Planner.TestAIConnection(r.Context(), eff)
	status := "ok"
	if !ok {
		status = "error"
	}
	s.Cfg.AppendLog("test_ai", status, msg)
	writeJSON(w, http.StatusOK, map[string]any{"ok": ok, "message": msg})
}

func (s *Server) handleAdminTestAmap(w http.ResponseWriter, r *http.Request) {
	saved := s.Cfg.Load()
	var body struct {
		WebServiceKey string `json:"webServiceKey"`
	}
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body)
	key := saved.AMap.WebServiceKey
	if body.WebServiceKey != "" && !strings.Contains(body.WebServiceKey, "****") {
		key = body.WebServiceKey
	}
	ok, msg := s.Amap.TestConnection(r.Context(), key)
	status := "ok"
	if !ok {
		status = "error"
	}
	s.Cfg.AppendLog("test_amap", status, msg)
	writeJSON(w, http.StatusOK, map[string]any{"ok": ok, "message": msg})
}

func (s *Server) handleAdminLogs(w http.ResponseWriter, r *http.Request) {
	logs := s.Cfg.ReadLogs(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "logs": logs})
}

func (s *Server) handleClientConfig(w http.ResponseWriter, r *http.Request) {
	cfg := s.Cfg.Load()
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":                 true,
		"aiConfigured":       cfg.AI.APIKey != "",
		"amapConfigured":     cfg.AMap.WebServiceKey != "",
		"amapJsApiKey":       cfg.AMap.JsAPIKey,
		"amapJsSecurityCode": cfg.AMap.JsSecurityCode,
		"defaultStrideCm":    cfg.Planner.DefaultStrideCm,
		"intensityProfiles":  cfg.Planner.IntensityProfiles,
	})
}

func (s *Server) handleGeocode(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("query"))
	if q == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "请输入要搜索的目的地名称"})
		return
	}
	cfg := s.Cfg.Load()
	loc, err := s.Amap.GeocodeDestination(r.Context(), q, cfg.AMap.WebServiceKey)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	s.Cfg.AppendLog("geocode", "ok", fmt.Sprintf("目的地解析「%s」-> %s (%.4f, %.4f) [%s]", q, loc.City, loc.Lat, loc.Lng, loc.Source))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "location": loc})
}

func (s *Server) handleNearby(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lat, err1 := strconv.ParseFloat(q.Get("lat"), 64)
	lng, err2 := strconv.ParseFloat(q.Get("lng"), 64)
	if err1 != nil || err2 != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "需要有效的 lat 和 lng 经纬度参数"})
		return
	}
	cfg := s.Cfg.Load()
	radius, _ := strconv.Atoi(q.Get("radius"))
	if radius <= 0 {
		radius = cfg.AMap.DefaultRadiusMeters
	}
	strideCm, _ := strconv.Atoi(q.Get("strideCm"))
	if strideCm <= 0 {
		strideCm = cfg.Planner.DefaultStrideCm
	}
	page, _ := strconv.Atoi(q.Get("page"))
	if page < 1 {
		page = 1
	}
	pageSize, _ := strconv.Atoi(q.Get("pageSize"))
	if pageSize <= 0 {
		pageSize = 25
	}
	scope := q.Get("scope")
	if scope != "city" {
		scope = "nearby"
	}
	sortBy := q.Get("sort")
	if sortBy != "rating" && sortBy != "popular" {
		sortBy = "default"
	}
	keyword := strings.TrimSpace(q.Get("keyword"))
	city := strings.TrimSpace(q.Get("city"))

	res := s.Amap.SearchPois(r.Context(), amap.SearchParams{
		Lat:      lat,
		Lng:      lng,
		Radius:   radius,
		Keyword:  keyword,
		Scope:    scope,
		City:     city,
		Sort:     sortBy,
		Page:     page,
		PageSize: pageSize,
		StrideCm: strideCm,
		AmapKey:  cfg.AMap.WebServiceKey,
	})

	scopeLabel := "附近"
	if scope == "city" {
		scopeLabel = "全城"
	}
	kwDesc := ""
	if keyword != "" {
		kwDesc = fmt.Sprintf("搜索「%s」", keyword)
	}
	s.Cfg.AppendLog("nearby_query", "ok", fmt.Sprintf("[%s 第%d页 排序:%s] (%.4f, %.4f) %s-> %s · 返回 %d 条 [%s]",
		scopeLabel, page, sortBy, lat, lng, kwDesc, res.Location.City, len(res.Pois), res.Source))

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":          true,
		"source":      res.Source,
		"scope":       res.Scope,
		"sort":        res.Sort,
		"page":        res.Page,
		"totalCount":  res.TotalCount,
		"hasMore":     res.HasMore,
		"location":    res.Location,
		"pois":        res.Pois,
		"emptyReason": res.EmptyReason,
		"hint":        res.Hint,
	})
}

func (s *Server) handlePoiDetail(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Poi  amap.Poi `json:"poi"`
		City string   `json:"city"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&body); err != nil || strings.TrimSpace(body.Poi.Name) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "缺少地点信息"})
		return
	}
	cfg := s.Cfg.Load()
	det := s.Detail.GetRichDetail(r.Context(), body.Poi, body.City, cfg)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "detail": det})
}

func (s *Server) handlePoiCompletion(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		PoiID    string `json:"poiId"`
		Name     string `json:"name"`
		City     string `json:"city"`
		Category string `json:"category"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "缺少地点名称"})
		return
	}
	pop, err := s.Popularity.IncrementCompletion(r.Context(), body.PoiID, body.Name, body.City, body.Category, 1)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	s.Cfg.AppendLog("poi_completion", "ok", fmt.Sprintf("本站打卡完成 +1：%s（%s）· 累计本站 %d 次", body.Name, body.City, pop.LocalCompletions))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "popularity": pop})
}

func (s *Server) handleWeatherButler(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lat, err1 := strconv.ParseFloat(q.Get("lat"), 64)
	lng, err2 := strconv.ParseFloat(q.Get("lng"), 64)
	if err1 != nil || err2 != nil || (lat == 0 && lng == 0) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "需要有效的经纬度 (lat, lng)"})
		return
	}
	city := strings.TrimSpace(q.Get("city"))
	dateStr := strings.TrimSpace(q.Get("date"))
	travelMode := strings.TrimSpace(q.Get("travelMode"))
	if s.Weather == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "error": "天气管家服务未初始化"})
		return
	}
	report, err := s.Weather.GetTravelButler(r.Context(), lat, lng, city, dateStr, travelMode)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "butler": report})
}

func (s *Server) handlePlanRecalculate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"ok": false, "error": "仅支持 POST"})
		return
	}
	var body struct {
		OriginLat float64                   `json:"originLat"`
		OriginLng float64                   `json:"originLng"`
		City      string                    `json:"city"`
		StrideCm  int                       `json:"strideCm"`
		Stops     []planner.RecalcStopInput `json:"stops"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil || len(body.Stops) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "请提供有效站点列表"})
		return
	}
	cfg := s.Cfg.Load()
	stride := body.StrideCm
	if stride <= 0 {
		stride = cfg.Planner.DefaultStrideCm
	}
	segments := s.Planner.RecalculateSegments(
		r.Context(),
		body.OriginLat,
		body.OriginLng,
		body.City,
		stride,
		cfg.AMap.WebServiceKey,
		body.Stops,
	)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"segments": segments,
	})
}

func (s *Server) handlePlan(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Lat            float64    `json:"lat"`
		Lng            float64    `json:"lng"`
		Intensity      string     `json:"intensity"`
		TravelMode     string     `json:"travelMode"`
		MealMode       string     `json:"mealMode"`
		DepartureDate  string     `json:"departureDate"`
		SelectedPoiIDs []string   `json:"selectedPoiIds"`
		UserPreference string     `json:"userPreference"`
		StrideCm       int        `json:"strideCm"`
		Pois           []amap.Poi `json:"pois"`
		City           string     `json:"city"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<20)).Decode(&body); err != nil || (body.Lat == 0 && body.Lng == 0) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "请提供当前 GPS 经纬度 (lat, lng)"})
		return
	}
	cfg := s.Cfg.Load()
	stride := body.StrideCm
	if stride <= 0 {
		stride = cfg.Planner.DefaultStrideCm
	}
	pois := body.Pois
	city := body.City
	if len(pois) == 0 {
		nearby := s.Amap.SearchPois(r.Context(), amap.SearchParams{
			Lat:      body.Lat,
			Lng:      body.Lng,
			Radius:   cfg.AMap.DefaultRadiusMeters,
			Scope:    "nearby",
			City:     city,
			Page:     1,
			StrideCm: stride,
			AmapKey:  cfg.AMap.WebServiceKey,
		})
		pois = nearby.Pois
		if city == "" {
			city = nearby.Location.City
		}
	}
	if city == "" {
		city = "当前城市"
	}
	intensity := body.Intensity
	if intensity == "" {
		intensity = "balanced"
	}

	var butlerReport *weather.TravelButlerReport
	if s.Weather != nil {
		if rep, err := s.Weather.GetTravelButler(r.Context(), body.Lat, body.Lng, city, body.DepartureDate, body.TravelMode); err == nil {
			butlerReport = rep
		}
	}

	plan := s.Planner.GenerateRoutePlan(r.Context(), planner.PlanRequest{
		OriginLat:      body.Lat,
		OriginLng:      body.Lng,
		City:           city,
		Pois:           pois,
		Intensity:      intensity,
		TravelMode:     body.TravelMode,
		MealMode:       body.MealMode,
		DepartureDate:  body.DepartureDate,
		WeatherButler:  butlerReport,
		SelectedPoiIDs: body.SelectedPoiIDs,
		UserPreference: body.UserPreference,
		StrideCm:       stride,
		AIConfig:       cfg.AI,
		AmapKey:        cfg.AMap.WebServiceKey,
	})

	mode := "本地智能算法"
	if plan.AIPowered {
		mode = "AI驱动"
	}
	s.Cfg.AppendLog("route_plan", "ok", fmt.Sprintf("生成「%s」路线：%s（约 %d 步 · %s）", plan.IntensityLabel, plan.Title, plan.Metrics.TotalEstimatedSteps, mode))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "plan": plan})
}

func (s *Server) handleSyncState(w http.ResponseWriter, r *http.Request) {
	deviceID := r.URL.Query().Get("deviceId")
	state, err := s.Sync.GetCloudSyncState(r.Context(), deviceID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "state": state})
}

func (s *Server) handleSyncUpload(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "读取同步数据失败"})
		return
	}
	state, err := s.Sync.UploadCloudSync(r.Context(), raw)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	s.Cfg.AppendLog("cloud_sync", "ok", fmt.Sprintf("[云端同步] 设备 %s · 足迹 %d 处 · 已开启路线 %d 条",
		state.DeviceID, len(state.VisitedSpots), len(state.SavedPlans)))
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"state":    state,
		"syncedAt": state.LastSyncedAt,
	})
}

func (s *Server) handleVisits(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	visits := s.Sync.ListVisitedSpots(r.Context(), q.Get("deviceId"), q.Get("city"))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "visits": visits})
}

func (s *Server) handleVisitsCheck(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lat, _ := strconv.ParseFloat(q.Get("lat"), 64)
	lng, _ := strconv.ParseFloat(q.Get("lng"), 64)
	match := s.Sync.CheckVisitedSpot(r.Context(), q.Get("deviceId"), q.Get("poiId"), q.Get("name"), q.Get("city"), lat, lng)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "visited": match != nil, "record": match})
}

// Steps stay local-only per user requirement; keep endpoint compatible without storing steps in DB.
func (s *Server) handleStepsCompat(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true,
		"summary": map[string]any{
			"currentSteps": 0,
			"plannedSteps": 0,
			"note":         "步数仅在本地设备统计，不上传云端存储",
		},
	})
}

func (s *Server) handleLatestRelease(w http.ResponseWriter, r *http.Request) {
	force := r.URL.Query().Get("force") == "1"
	rel, cached, err := s.Releases.GetLatestRelease(r.Context(), force)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"source":  "github",
		"release": rel,
		"cached":  cached,
	})
}

func ResolveEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
