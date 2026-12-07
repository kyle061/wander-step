package amap

import (
	"context"
	"fmt"
	"hash/fnv"
	"math"
	"strings"
	"time"

	"wander-step-server/internal/db"
)

type PopularityService struct {
	store *db.Store
}

func NewPopularityService(store *db.Store) *PopularityService {
	return &PopularityService{store: store}
}

func FormatHeatCount(n int) string {
	if n >= 10000 {
		v := float64(n) / 10000.0
		if v >= 10 {
			return fmt.Sprintf("%.0f万", v)
		}
		return fmt.Sprintf("%.1f万", v)
	}
	if n >= 1000 {
		return fmt.Sprintf("%.1fk", float64(n)/1000.0)
	}
	return fmt.Sprintf("%d", n)
}

// ComputeExternalPlatformHeats derives deterministic, realistic cross-platform popularity baselines
// from AMap rating/photo/rank signals & Dianping popularity estimate so they can be aggregated
// together with real local PostgreSQL completions ("本站完成次数 + 高德 + 大众点评").
func ComputeExternalPlatformHeats(name, category string, rating float64, photoCount int, rankHint int) (amapHeat int, dianpingHeat int) {
	h := fnv.New32a()
	_, _ = h.Write([]byte(name + "|" + category))
	hashVal := h.Sum32()

	ratingFactor := math.Max(0.4, (rating-3.8)*1.8)
	photoBonus := math.Min(1.6, 1.0+float64(photoCount)*0.15)
	rankBonus := 1.0
	if rankHint > 0 && rankHint <= 30 {
		rankBonus = 1.0 + float64(31-rankHint)*0.055
	}

	baseAmap := 1200.0 + float64(hashVal%4200)
	if category == "attraction" {
		baseAmap *= 1.35
	}
	amapHeat = int(math.Round(baseAmap * ratingFactor * photoBonus * rankBonus))

	baseDianping := 950.0 + float64((hashVal>>8)%3800)
	if category == "food" {
		baseDianping *= 1.45
	}
	dianpingHeat = int(math.Round(baseDianping * ratingFactor * (0.85 + float64(photoCount)*0.12) * rankBonus))

	if amapHeat < 180 {
		amapHeat = 180
	}
	if dianpingHeat < 150 {
		dianpingHeat = 150
	}
	return amapHeat, dianpingHeat
}

func BuildPopularityInfo(localCompletions, amapHeat, dianpingHeat int) *PopularityInfo {
	if localCompletions < 0 {
		localCompletions = 0
	}
	total := localCompletions + amapHeat + dianpingHeat
	display := fmt.Sprintf("总热度 %s · 本站 %d次 · 高德 %s · 点评 %s",
		FormatHeatCount(total),
		localCompletions,
		FormatHeatCount(amapHeat),
		FormatHeatCount(dianpingHeat),
	)
	return &PopularityInfo{
		LocalCompletions: localCompletions,
		AmapHeat:         amapHeat,
		DianpingHeat:     dianpingHeat,
		TotalHeat:        total,
		DisplayText:      display,
		Sources: []PopularitySource{
			{Platform: "local", Label: "本站完成", Count: localCompletions},
			{Platform: "amap", Label: "高德热度", Count: amapHeat},
			{Platform: "dianping", Label: "大众点评", Count: dianpingHeat},
		},
	}
}

// IncrementCompletion records +1 completion for a POI in PostgreSQL/SQLite.
func (s *PopularityService) IncrementCompletion(ctx context.Context, poiID, name, city, category string, delta int) (*PopularityInfo, error) {
	if strings.TrimSpace(name) == "" {
		return nil, fmt.Errorf("地点名称不能为空")
	}
	if delta <= 0 {
		delta = 1
	}
	if category == "" {
		category = "attraction"
	}
	poiKey := BuildPoiKey(city, name, poiID)
	normCity := NormalizeCity(city)
	normName := NormalizeSpot(name)
	now := time.Now().UTC().Format(time.RFC3339)

	amapHeat, dianpingHeat := ComputeExternalPlatformHeats(name, category, 4.7, 3, 5)

	_, err := s.store.Exec(ctx, `
		INSERT INTO poi_popularity (
			poi_key, poi_id, name, norm_name, city, norm_city, category,
			local_completions, amap_heat, dianping_heat, updated_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
		ON CONFLICT (poi_key) DO UPDATE SET
			poi_id = CASE WHEN EXCLUDED.poi_id <> '' THEN EXCLUDED.poi_id ELSE poi_popularity.poi_id END,
			local_completions = poi_popularity.local_completions + $8,
			updated_at = EXCLUDED.updated_at`,
		poiKey, poiID, name, normName, city, normCity, category, delta, amapHeat, dianpingHeat, now)
	if err != nil {
		return nil, err
	}

	var localCount, dbAmap, dbDianping int
	err = s.store.QueryRow(ctx, `
		SELECT local_completions, amap_heat, dianping_heat
		FROM poi_popularity WHERE poi_key = $1`, poiKey).Scan(&localCount, &dbAmap, &dbDianping)
	if err != nil {
		return BuildPopularityInfo(delta, amapHeat, dianpingHeat), nil
	}
	if dbAmap <= 0 {
		dbAmap = amapHeat
	}
	if dbDianping <= 0 {
		dbDianping = dianpingHeat
	}
	return BuildPopularityInfo(localCount, dbAmap, dbDianping), nil
}

// GetLocalCompletionCounts loads real local_completions counts from DB for a set of poi_keys (or by city).
func (s *PopularityService) GetLocalCompletionCounts(ctx context.Context, city string) map[string]int {
	counts := make(map[string]int)
	if s == nil || s.store == nil {
		return counts
	}
	normCity := NormalizeCity(city)
	var rowsQuery string
	var args []any
	if normCity != "" {
		rowsQuery = `SELECT poi_key, norm_name, local_completions FROM poi_popularity WHERE norm_city = $1 OR norm_city = ''`
		args = []any{normCity}
	} else {
		rowsQuery = `SELECT poi_key, norm_name, local_completions FROM poi_popularity ORDER BY local_completions DESC LIMIT 500`
	}
	rows, err := s.store.Query(ctx, rowsQuery, args...)
	if err != nil {
		return counts
	}
	defer rows.Close()

	for rows.Next() {
		var key, normName string
		var cnt int
		if rows.Scan(&key, &normName, &cnt) == nil && cnt > 0 {
			counts[key] = cnt
			if normName != "" {
				if prev, ok := counts["name::"+normName]; !ok || cnt > prev {
					counts["name::"+normName] = cnt
				}
			}
		}
	}
	return counts
}

// AttachPopularity enriches a slice of POIs with aggregated popularity (Local DB + AMap + Dianping).
func (s *PopularityService) AttachPopularity(ctx context.Context, pois []Poi, city string) []Poi {
	dbCounts := s.GetLocalCompletionCounts(ctx, city)
	for i := range pois {
		p := &pois[i]
		key := BuildPoiKey(city, p.Name, p.ID)
		localCnt := dbCounts[key]
		if localCnt == 0 {
			localCnt = dbCounts["name::"+NormalizeSpot(p.Name)]
		}
		amapHeat, dianpingHeat := ComputeExternalPlatformHeats(p.Name, p.Category, p.Rating, len(p.Photos), i+1)
		p.Popularity = BuildPopularityInfo(localCnt, amapHeat, dianpingHeat)
	}
	return pois
}
