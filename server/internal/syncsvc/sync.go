package syncsvc

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"wander-step-server/internal/amap"
	"wander-step-server/internal/db"
)

type VisitedSpot struct {
	Key            string  `json:"key"`
	PoiID          string  `json:"poiId"`
	Name           string  `json:"name"`
	City           string  `json:"city"`
	District       string  `json:"district"`
	Category       string  `json:"category"`
	Address        string  `json:"address"`
	ImageURL       string  `json:"imageUrl"`
	Lat            float64 `json:"lat"`
	Lng            float64 `json:"lng"`
	FirstVisitedAt string  `json:"firstVisitedAt"`
	LastVisitedAt  string  `json:"lastVisitedAt"`
	VisitCount     int     `json:"visitCount"`
	Source         string  `json:"source"`
	RouteTitle     string  `json:"routeTitle"`
}

type DailyStepRecord struct {
	Date             string   `json:"date"`
	Steps            int      `json:"steps"`
	PlannedSteps     int      `json:"plannedSteps"`
	StrideCm         int      `json:"strideCm"`
	DistanceKm       float64  `json:"distanceKm"`
	CaloriesBurned   int      `json:"caloriesBurned"`
	CompletedStopIDs []string `json:"completedStopIds"`
	UpdatedAt        string   `json:"updatedAt"`
}

type CloudSyncState struct {
	DeviceID              string                     `json:"deviceId"`
	StrideCm              int                        `json:"strideCm"`
	StrideProfile         json.RawMessage            `json:"strideProfile"`
	VisitedSpots          []VisitedSpot              `json:"visitedSpots"`
	DailySteps            map[string]DailyStepRecord `json:"dailySteps"`
	DailyStepsHistory     []DailyStepRecord          `json:"dailyStepsHistory"`
	SavedPlans            []json.RawMessage          `json:"savedPlans"`
	ActiveSession         json.RawMessage            `json:"activeSession"`
	LastSyncedAt          *string                    `json:"lastSyncedAt"`
	LastDailyAutoSyncDate *string                    `json:"lastDailyAutoSyncDate"`
}

type UploadPayload struct {
	DeviceID               string            `json:"deviceId"`
	StrideCm               int               `json:"strideCm"`
	StrideProfile          json.RawMessage   `json:"strideProfile"`
	VisitedSpots           []VisitedSpot     `json:"visitedSpots"`
	RemovedVisitedKeys     []string          `json:"removedVisitedKeys"`
	SavedPlans             []json.RawMessage `json:"savedPlans"`
	RemovedPlanIDs         []string          `json:"removedPlanIds"`
	ActiveSession          json.RawMessage   `json:"activeSession"`
	HasActiveSession       bool              `json:"-"`
	ActiveSessionUpdatedAt string            `json:"activeSessionUpdatedAt"`
	SyncTrigger            string            `json:"syncTrigger"`
}

type Service struct {
	store *db.Store
	pop   *amap.PopularityService
}

func NewService(store *db.Store, pop *amap.PopularityService) *Service {
	return &Service{store: store, pop: pop}
}

func (s *Service) GetCloudSyncState(ctx context.Context, deviceID string) (CloudSyncState, error) {
	safeID := strings.TrimSpace(deviceID)
	if safeID == "" {
		safeID = "default"
	}

	state := CloudSyncState{
		DeviceID:          safeID,
		StrideCm:          72,
		StrideProfile:     json.RawMessage("null"),
		VisitedSpots:      []VisitedSpot{},
		DailySteps:        map[string]DailyStepRecord{},
		DailyStepsHistory: []DailyStepRecord{},
		SavedPlans:        []json.RawMessage{},
		ActiveSession:     json.RawMessage("null"),
	}

	var strideCm int
	var strideProf, activeSess, lastSync, lastDawn sql.NullString
	err := s.store.QueryRow(ctx, `
		SELECT stride_cm, stride_profile_json, active_session_json, last_synced_at, last_daily_auto_sync_date
		FROM device_sessions WHERE device_id = $1`, safeID).
		Scan(&strideCm, &strideProf, &activeSess, &lastSync, &lastDawn)
	if err == nil {
		if strideCm > 0 {
			state.StrideCm = strideCm
		}
		if strideProf.Valid && strings.TrimSpace(strideProf.String) != "" {
			state.StrideProfile = json.RawMessage(strideProf.String)
		}
		if activeSess.Valid && strings.TrimSpace(activeSess.String) != "" {
			state.ActiveSession = json.RawMessage(activeSess.String)
		}
		if lastSync.Valid && lastSync.String != "" {
			v := lastSync.String
			state.LastSyncedAt = &v
		}
		if lastDawn.Valid && lastDawn.String != "" {
			v := lastDawn.String
			state.LastDailyAutoSyncDate = &v
		}
	}

	// Visited spots
	if rows, err := s.store.Query(ctx, `
		SELECT spot_key, poi_id, name, city, district, category, address, image_url,
		       lat, lng, first_visited_at, last_visited_at, visit_count, source, route_title
		FROM visited_spots WHERE device_id = $1 ORDER BY last_visited_at DESC`, safeID); err == nil {
		defer rows.Close()
		for rows.Next() {
			var v VisitedSpot
			if rows.Scan(&v.Key, &v.PoiID, &v.Name, &v.City, &v.District, &v.Category, &v.Address, &v.ImageURL,
				&v.Lat, &v.Lng, &v.FirstVisitedAt, &v.LastVisitedAt, &v.VisitCount, &v.Source, &v.RouteTitle) == nil {
				state.VisitedSpots = append(state.VisitedSpots, v)
			}
		}
	}

	// Saved plans (only started routes are uploaded here)
	if rows, err := s.store.Query(ctx, `
		SELECT plan_json FROM saved_plans WHERE device_id = $1 ORDER BY created_at DESC LIMIT 20`, safeID); err == nil {
		defer rows.Close()
		for rows.Next() {
			var pj string
			if rows.Scan(&pj) == nil && json.Valid([]byte(pj)) {
				state.SavedPlans = append(state.SavedPlans, json.RawMessage(pj))
			}
		}
	}

	return state, nil
}

func (s *Service) UploadCloudSync(ctx context.Context, rawBody []byte) (CloudSyncState, error) {
	var rawMap map[string]json.RawMessage
	_ = json.Unmarshal(rawBody, &rawMap)

	var p UploadPayload
	if err := json.Unmarshal(rawBody, &p); err != nil {
		return CloudSyncState{}, err
	}
	_, p.HasActiveSession = rawMap["activeSession"]

	deviceID := strings.TrimSpace(p.DeviceID)
	if deviceID == "" {
		deviceID = "default"
	}
	nowISO := time.Now().UTC().Format(time.RFC3339)
	todayKey := nowISO[:10]

	var prevStride int
	var prevStrideProf, prevActiveSess, prevDawn sql.NullString
	_ = s.store.QueryRow(ctx, `
		SELECT stride_cm, stride_profile_json, active_session_json, last_daily_auto_sync_date
		FROM device_sessions WHERE device_id = $1`, deviceID).
		Scan(&prevStride, &prevStrideProf, &prevActiveSess, &prevDawn)

	effStride := 72
	if p.StrideCm >= 45 && p.StrideCm <= 110 {
		effStride = p.StrideCm
	} else if prevStride >= 45 && prevStride <= 110 {
		effStride = prevStride
	}

	// 1. Delete removed saved plans
	for _, pid := range p.RemovedPlanIDs {
		pid = strings.TrimSpace(pid)
		if pid == "" {
			continue
		}
		_, _ = s.store.Exec(ctx, `DELETE FROM saved_plans WHERE device_id = $1 AND plan_id = $2`, deviceID, pid)
	}

	// 2. Delete removed visited spots
	for _, key := range p.RemovedVisitedKeys {
		key = strings.TrimSpace(key)
		if key == "" {
			continue
		}
		_, _ = s.store.Exec(ctx, `DELETE FROM visited_spots WHERE device_id = $1 AND spot_key = $2`, deviceID, key)
	}

	// 3. Upsert visited spots AND count any NEW completions into poi_popularity!
	for _, spot := range p.VisitedSpots {
		if strings.TrimSpace(spot.Name) == "" {
			continue
		}
		spotKey := strings.TrimSpace(spot.Key)
		if spotKey == "" {
			spotKey = amap.BuildPoiKey(spot.City, spot.Name, spot.PoiID)
		}

		var prevFirst, prevLast string
		var prevCount int
		existedErr := s.store.QueryRow(ctx, `
			SELECT first_visited_at, last_visited_at, visit_count
			FROM visited_spots WHERE device_id = $1 AND spot_key = $2`, deviceID, spotKey).
			Scan(&prevFirst, &prevLast, &prevCount)

		visitedAt := spot.LastVisitedAt
		if visitedAt == "" {
			visitedAt = nowISO
		}
		firstAt := spot.FirstVisitedAt
		if firstAt == "" {
			firstAt = visitedAt
		}
		if existedErr == nil && prevFirst != "" && prevFirst < firstAt {
			firstAt = prevFirst
		}
		lastAt := visitedAt
		if existedErr == nil && prevLast != "" && prevLast > lastAt {
			lastAt = prevLast
		}
		visitCnt := spot.VisitCount
		if visitCnt < 1 {
			visitCnt = 1
		}
		if existedErr == nil && prevCount > visitCnt {
			visitCnt = prevCount
		}

		cat := spot.Category
		if cat == "" {
			cat = "attraction"
		}
		src := spot.Source
		if src == "" {
			src = "manual"
		}

		_, _ = s.store.Exec(ctx, `
			INSERT INTO visited_spots (
				device_id, spot_key, poi_id, name, norm_name, city, norm_city,
				district, category, address, image_url, lat, lng,
				first_visited_at, last_visited_at, visit_count, source, route_title
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
			ON CONFLICT (device_id, spot_key) DO UPDATE SET
				poi_id = EXCLUDED.poi_id,
				name = EXCLUDED.name,
				norm_name = EXCLUDED.norm_name,
				city = EXCLUDED.city,
				norm_city = EXCLUDED.norm_city,
				district = EXCLUDED.district,
				category = EXCLUDED.category,
				address = EXCLUDED.address,
				image_url = EXCLUDED.image_url,
				lat = EXCLUDED.lat,
				lng = EXCLUDED.lng,
				first_visited_at = EXCLUDED.first_visited_at,
				last_visited_at = EXCLUDED.last_visited_at,
				visit_count = EXCLUDED.visit_count,
				source = EXCLUDED.source,
				route_title = EXCLUDED.route_title`,
			deviceID, spotKey, spot.PoiID, spot.Name, amap.NormalizeSpot(spot.Name),
			spot.City, amap.NormalizeCity(spot.City), spot.District, cat, spot.Address,
			spot.ImageURL, spot.Lat, spot.Lng, firstAt, lastAt, visitCnt, src, spot.RouteTitle)

		// Record delta into global poi_popularity ("本站完成度一次就统计在数据库一次")
		delta := 0
		if existedErr != nil {
			delta = visitCnt
		} else if visitCnt > prevCount {
			delta = visitCnt - prevCount
		}
		if delta > 0 && s.pop != nil {
			_, _ = s.pop.IncrementCompletion(ctx, spot.PoiID, spot.Name, spot.City, cat, delta)
		}
	}

	// 4. Upsert saved plans (started routes)
	for _, rawPlan := range p.SavedPlans {
		var meta struct {
			ID        string `json:"id"`
			City      string `json:"city"`
			Title     string `json:"title"`
			CreatedAt string `json:"createdAt"`
		}
		if json.Unmarshal(rawPlan, &meta) != nil || meta.ID == "" {
			continue
		}
		createdAt := meta.CreatedAt
		if createdAt == "" {
			createdAt = nowISO
		}
		_, _ = s.store.Exec(ctx, `
			INSERT INTO saved_plans (device_id, plan_id, city, title, plan_json, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (device_id, plan_id) DO UPDATE SET
				city = EXCLUDED.city,
				title = EXCLUDED.title,
				plan_json = EXCLUDED.plan_json,
				updated_at = EXCLUDED.updated_at`,
			deviceID, meta.ID, meta.City, meta.Title, string(rawPlan), createdAt, nowISO)
	}

	// 5. Upsert device session & active route
	var nextActive any = nil
	if prevActiveSess.Valid && prevActiveSess.String != "" {
		nextActive = prevActiveSess.String
	}
	if p.HasActiveSession {
		trimmed := strings.TrimSpace(string(p.ActiveSession))
		if trimmed == "" || trimmed == "null" {
			nextActive = nil
		} else {
			nextActive = trimmed
		}
	}

	var nextStrideProf any = nil
	if prevStrideProf.Valid && prevStrideProf.String != "" {
		nextStrideProf = prevStrideProf.String
	}
	if trimmed := strings.TrimSpace(string(p.StrideProfile)); trimmed != "" && trimmed != "null" {
		nextStrideProf = trimmed
	}

	var nextDawn any = nil
	if prevDawn.Valid && prevDawn.String != "" {
		nextDawn = prevDawn.String
	}
	if p.SyncTrigger == "daily_dawn" {
		nextDawn = todayKey
	}

	_, _ = s.store.Exec(ctx, `
		INSERT INTO device_sessions (
			device_id, stride_cm, stride_profile_json, active_session_json,
			last_synced_at, last_daily_auto_sync_date, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (device_id) DO UPDATE SET
			stride_cm = EXCLUDED.stride_cm,
			stride_profile_json = EXCLUDED.stride_profile_json,
			active_session_json = EXCLUDED.active_session_json,
			last_synced_at = EXCLUDED.last_synced_at,
			last_daily_auto_sync_date = EXCLUDED.last_daily_auto_sync_date,
			updated_at = EXCLUDED.updated_at`,
		deviceID, effStride, nextStrideProf, nextActive, nowISO, nextDawn, nowISO)

	return s.GetCloudSyncState(ctx, deviceID)
}

func (s *Service) ListVisitedSpots(ctx context.Context, deviceID, city string) []VisitedSpot {
	safeID := strings.TrimSpace(deviceID)
	if safeID == "" {
		safeID = "default"
	}
	normCity := amap.NormalizeCity(city)
	var rows *sql.Rows
	var err error
	if normCity != "" {
		rows, err = s.store.Query(ctx, `
			SELECT spot_key, poi_id, name, city, district, category, address, image_url,
			       lat, lng, first_visited_at, last_visited_at, visit_count, source, route_title
			FROM visited_spots WHERE device_id = $1 AND norm_city = $2 ORDER BY last_visited_at DESC`, safeID, normCity)
	} else {
		rows, err = s.store.Query(ctx, `
			SELECT spot_key, poi_id, name, city, district, category, address, image_url,
			       lat, lng, first_visited_at, last_visited_at, visit_count, source, route_title
			FROM visited_spots WHERE device_id = $1 ORDER BY last_visited_at DESC`, safeID)
	}
	if err != nil {
		return []VisitedSpot{}
	}
	defer rows.Close()
	out := make([]VisitedSpot, 0)
	for rows.Next() {
		var v VisitedSpot
		if rows.Scan(&v.Key, &v.PoiID, &v.Name, &v.City, &v.District, &v.Category, &v.Address, &v.ImageURL,
			&v.Lat, &v.Lng, &v.FirstVisitedAt, &v.LastVisitedAt, &v.VisitCount, &v.Source, &v.RouteTitle) == nil {
			out = append(out, v)
		}
	}
	return out
}

func (s *Service) CheckVisitedSpot(ctx context.Context, deviceID, poiID, name, city string, lat, lng float64) *VisitedSpot {
	all := s.ListVisitedSpots(ctx, deviceID, "")
	normName := amap.NormalizeSpot(name)
	normCity := amap.NormalizeCity(city)
	for i := range all {
		v := &all[i]
		if poiID != "" && v.PoiID == poiID {
			return v
		}
		vn := amap.NormalizeSpot(v.Name)
		vc := amap.NormalizeCity(v.City)
		if normName != "" && vn == normName && (normCity == "" || vc == "" || vc == normCity) {
			return v
		}
		if lat != 0 && lng != 0 && v.Lat != 0 && v.Lng != 0 && amap.HaversineMeters(lat, lng, v.Lat, v.Lng) <= 200 {
			if normName != "" && (strings.Contains(vn, normName) || strings.Contains(normName, vn)) {
				return v
			}
		}
	}
	return nil
}
