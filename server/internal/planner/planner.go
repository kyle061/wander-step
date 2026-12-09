package planner

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"wander-step-server/internal/amap"
	"wander-step-server/internal/config"
	"wander-step-server/internal/detail"
	"wander-step-server/internal/weather"
)

type intensityMeta struct {
	ID          string
	Label       string
	Subtitle    string
	MaxStops    int
	StartHour   float64
	StaySpotMin int
	StayFoodMin int
	PaceTips    string
}

var intensityMetas = map[string]intensityMeta{
	"high": {
		ID: "high", Label: "特种兵高强度", Subtitle: "高效打卡 · 暴走暴食全都要",
		MaxStops: 7, StartHour: 8.5, StaySpotMin: 75, StayFoodMin: 45,
		PaceTips: "建议穿舒适缓震跑鞋，错峰排队，善用高德步行导航抄近道。",
	},
	"balanced": {
		ID: "balanced", Label: "经典平衡游", Subtitle: "张弛有度 · 景食搭配刚刚好",
		MaxStops: 5, StartHour: 9.5, StaySpotMin: 90, StayFoodMin: 60,
		PaceTips: "上午游览核心景点，午间享必吃榜美食，下午悠闲漫步并预留咖啡休息时间。",
	},
	"relaxed": {
		ID: "relaxed", Label: "轻松慢漫游", Subtitle: "少走弯路 · 佛系逛吃不累脚",
		MaxStops: 3, StartHour: 10.5, StaySpotMin: 110, StayFoodMin: 75,
		PaceTips: "精选 3 处精华点位，全程步数友好，适合想彻底放松的你。",
	},
	"foodie": {
		ID: "foodie", Label: "必吃美食专享", Subtitle: "舌尖巡礼 · 边吃边逛顺便消食",
		MaxStops: 5, StartHour: 10.0, StaySpotMin: 50, StayFoodMin: 65,
		PaceTips: "以高分必吃榜餐厅与地道小吃为主轴，穿插轻量街区漫步帮助消食，留好胃口！",
	},
}

type TravelOption struct {
	Mode             string `json:"mode"` // "walk" | "subway" | "taxi"
	Label            string `json:"label"`
	DurationMinutes  int    `json:"durationMinutes"`
	DistanceMeters   int    `json:"distanceMeters"`
	WalkSteps        int    `json:"walkSteps"`
	Summary          string `json:"summary"`
	DetailText       string `json:"detailText,omitempty"`
	TrafficStatus    string `json:"trafficStatus,omitempty"`
	CongestionMeters int    `json:"congestionMeters,omitempty"`
	TrafficLights    int          `json:"trafficLights,omitempty"`
	TollYuan         int          `json:"tollYuan,omitempty"`
	Polyline         [][2]float64 `json:"polyline,omitempty"`
	Recommended      bool         `json:"recommended,omitempty"`
}

type PlanStop struct {
	amap.Poi
	Order                 int                 `json:"order"`
	ArrivalTime           string              `json:"arrivalTime"`
	DepartureTime         string              `json:"departureTime"`
	StayMinutes           int                 `json:"stayMinutes"`
	TransitMode           string              `json:"transitMode"`
	NeedsSubway           bool                `json:"needsSubway"`
	TransitDistanceMeters int                 `json:"transitDistanceMeters"`
	TransitDetail         *amap.TransitDetail `json:"transitDetail"`
	TravelOptions         []TravelOption      `json:"travelOptions,omitempty"`
	TransitLabel          string              `json:"transitLabel"`
	TransitAdvice         string              `json:"transitAdvice"`
	WalkFromPrevMeters    int                 `json:"walkFromPrevMeters"`
	WalkFromPrevMinutes   int                 `json:"walkFromPrevMinutes"`
	WalkFromPrevSteps     int                 `json:"walkFromPrevSteps"`
	VenueExploreSteps     int                 `json:"venueExploreSteps"`
	SegmentTotalSteps     int                 `json:"segmentTotalSteps"`
	Highlight             string              `json:"highlight"`
	Tip                   string              `json:"tip"`
}

type PlanMetrics struct {
	TotalStops                 int     `json:"totalStops"`
	FoodCount                  int     `json:"foodCount"`
	SpotCount                  int     `json:"spotCount"`
	TotalWalkMeters            int     `json:"totalWalkMeters"`
	TotalWalkKm                float64 `json:"totalWalkKm"`
	TotalWalkMinutes           int     `json:"totalWalkMinutes"`
	TotalEstimatedSteps        int     `json:"totalEstimatedSteps"`
	TotalDistanceWithExploreKm float64 `json:"totalDistanceWithExploreKm"`
	EstimatedCalories          int     `json:"estimatedCalories"`
	StrideCm                   int     `json:"strideCm"`
}

type RoutePlan struct {
	ID             string                      `json:"id"`
	Title          string                      `json:"title"`
	Summary        string                      `json:"summary"`
	PaceAdvice     string                      `json:"paceAdvice"`
	City           string                      `json:"city"`
	Intensity      string                      `json:"intensity"`
	IntensityLabel string                      `json:"intensityLabel"`
	TravelMode     string                      `json:"travelMode"`
	MealMode       string                      `json:"mealMode,omitempty"`
	IsRoadTrip     bool                        `json:"isRoadTrip,omitempty"`
	DepartureDate  string                      `json:"departureDate,omitempty"`
	WeatherButler  *weather.TravelButlerReport `json:"weatherButler,omitempty"`
	AIPowered      bool                        `json:"aiPowered"`
	AIError        *string                     `json:"aiError"`
	CreatedAt      string                      `json:"createdAt"`
	Metrics        PlanMetrics                 `json:"metrics"`
	Stops          []PlanStop                  `json:"stops"`
}

type PlanRequest struct {
	OriginLat      float64
	OriginLng      float64
	City           string
	Pois           []amap.Poi
	Intensity      string
	TravelMode     string // "auto" | "walk" | "transit" | "drive" | "roadtrip"
	MealMode       string // "auto" | "none" | "one_meal" | "foodie"
	DepartureDate  string // "YYYY-MM-DD"
	WeatherButler  *weather.TravelButlerReport
	SelectedPoiIDs []string
	UserPreference string
	StrideCm       int
	AIConfig       config.AIConfig
	AmapKey        string
}

type Service struct {
	amapClient *amap.Client
	httpClient *http.Client
}

func NewService(amapClient *amap.Client) *Service {
	return &Service{
		amapClient: amapClient,
		httpClient: &http.Client{Timeout: 45 * time.Second},
	}
}

type rawAIStop struct {
	Name          string   `json:"name"`
	Category      string   `json:"category"`
	ArrivalTime   string   `json:"arrivalTime"`
	DepartureTime string   `json:"departureTime"`
	StayMinutes   int      `json:"stayMinutes"`
	Rating        float64  `json:"rating"`
	AvgPrice      int      `json:"avgPrice"`
	Address       string   `json:"address"`
	Lat           float64  `json:"lat"`
	Lng           float64  `json:"lng"`
	Tags          []string `json:"tags"`
	Highlight     string   `json:"highlight"`
	SubwayLine    string   `json:"subwayLine"`
	HowToRide     string   `json:"howToRide"`
	RideMinutes   int      `json:"rideMinutes"`
	WalkMinutes   int      `json:"walkMinutes"`
	TransitAdvice string   `json:"transitAdvice"`
	Tip           string   `json:"tip"`
}

type rawAIPlan struct {
	Title      string      `json:"title"`
	Summary    string      `json:"summary"`
	PaceAdvice string      `json:"paceAdvice"`
	Stops      []rawAIStop `json:"stops"`
}

func detectRoadTripIntent(travelMode, userPref string) bool {
	if travelMode == "roadtrip" {
		return true
	}
	p := strings.TrimSpace(userPref)
	if p == "" {
		return false
	}
	roadKeywords := []string{"高速", "沿途", "跨城", "跨省", "自驾游", "开车去", "自驾去", "长途自驾", "服务区"}
	for _, kw := range roadKeywords {
		if strings.Contains(p, kw) {
			return true
		}
	}
	if strings.Contains(p, "从") && (strings.Contains(p, "去") || strings.Contains(p, "到")) &&
		(strings.Contains(p, "开车") || strings.Contains(p, "自驾") || strings.Contains(p, "路过")) {
		return true
	}
	return false
}

func resolveEffectiveMealMode(mealMode, intensity, userPref string) string {
	p := strings.TrimSpace(userPref)
	// Explicit natural-language intent overrides default
	noFoodHints := []string{"不要吃", "不带吃", "不安排吃", "不吃饭", "纯玩", "只看景", "不要美食", "不含餐"}
	for _, h := range noFoodHints {
		if strings.Contains(p, h) {
			return "none"
		}
	}
	oneMealHints := []string{"一顿饭", "吃一顿", "一餐", "安排顿饭", "安排午饭", "安排晚饭"}
	for _, h := range oneMealHints {
		if strings.Contains(p, h) {
			return "one_meal"
		}
	}
	switch mealMode {
	case "none", "one_meal", "foodie":
		return mealMode
	}
	if intensity == "foodie" {
		return "foodie"
	}
	return "auto"
}

func (s *Service) callAiFullPlanner(ctx context.Context, req PlanRequest, meta intensityMeta) (*rawAIPlan, error) {
	if req.AIConfig.APIKey == "" || req.AIConfig.BaseURL == "" || req.AIConfig.Model == "" {
		return nil, nil
	}
	endpoint := detail.NormalizeChatEndpoint(req.AIConfig.BaseURL)

	selSet := make(map[string]bool, len(req.SelectedPoiIDs))
	for _, id := range req.SelectedPoiIDs {
		selSet[id] = true
	}
	var pinnedParts []string
	for _, p := range req.Pois {
		if selSet[p.ID] {
			kind := "景点"
			if p.Category == "food" {
				kind = "美食"
			}
			pinnedParts = append(pinnedParts, fmt.Sprintf("%s(%s, %.4f,%.4f)", p.Name, kind, p.Lat, p.Lng))
		}
	}
	pinnedText := "无强制指定"
	if len(pinnedParts) > 0 {
		pinnedText = strings.Join(pinnedParts, "；")
	}

	// Sort candidate POIs by combined popularity + rating + iconic landmark score so AI sees top hot spots first
	sortedCandidates := append([]amap.Poi{}, req.Pois...)
	sort.SliceStable(sortedCandidates, func(i, j int) bool {
		return poiHotnessScore(sortedCandidates[i]) > poiHotnessScore(sortedCandidates[j])
	})

	var candParts []string
	for _, p := range sortedCandidates {
		if len(candParts) >= 16 {
			break
		}
		if isObscureOrMinorPoi(p) {
			continue
		}
		kind := "景点"
		if p.Category == "food" {
			kind = "美食"
		}
		candParts = append(candParts, fmt.Sprintf("%s(%s, %.1f分, %s)", p.Name, kind, p.Rating, p.Address))
	}
	candidatesText := "无"
	if len(candParts) > 0 {
		candidatesText = strings.Join(candParts, "；")
	}

	pref := strings.TrimSpace(req.UserPreference)
	if pref == "" {
		pref = "合理安排今日好玩又好吃的顺路行程"
	}
	isRoadTrip := detectRoadTripIntent(req.TravelMode, req.UserPreference)
	effectiveMealMode := resolveEffectiveMealMode(req.MealMode, req.Intensity, req.UserPreference)

	mealConstraint := "景食均衡搭配（热门景点与必吃美食顺路穿插）"
	switch effectiveMealMode {
	case "none":
		mealConstraint = "【严格要求：纯玩不含餐】全部站点必须为热门景点/风景（category 全部填 attraction），严禁安排任何餐厅或吃饭点位！"
	case "one_meal":
		mealConstraint = "【严格要求：中途仅安排一顿饭】主体为热门景点/风景（attraction），只在行程最合适的正餐时间点穿插恰好 1 家当地高分口碑餐厅（food），不要安排多家餐厅！"
	case "foodie":
		mealConstraint = "以当地高分必吃榜/老字号美食为主轴（food 占 60%~70%），穿插少量顺路热门景点消食。"
	}

	var sysPrompt, userPrompt string
	if isRoadTrip {
		sysPrompt = "你是顶级中国跨省/跨城高速自驾沿途攻略大师。\n核心原则：\n1. 根据用户指定的起点、终点与高速走向（如从杭州经沪昆/长深/济广/大广高速前往广东），按真实地理顺序与高速沿线编排 5~7 个最值得下高速停留或顺路打卡的沿途热门城市/风景/地道美食站。\n2. 每个站点必须写清所在城市、下高速/停车是否方便、真实经纬度（中国境内），以及沿途特色风景或地道必吃美食。\n3. 严格遵守用户的用餐安排要求（不含餐/仅一顿饭/沿途美食攻略）。\n只输出合法的 JSON 对象，不要包含任何多余文字。"
		userPrompt = fmt.Sprintf(`出发参考位置：%s（%.4f, %.4f）
出行方式：跨城/跨省高速自驾沿途攻略
用餐安排：%s
【用户明确要求（最高优先级，必须严格满足）】：%s

请按真实高速行进方向依次规划沿途站点，严格返回以下 JSON 格式：
{
  "title": "跨城自驾攻略标题(14字内)",
  "summary": "概括高速路线走廊、沿途经过省份城市与核心亮点(60字内)",
  "paceAdvice": "高速自驾休息、停车与时间分配建议(45字内)",
  "stops": [
    {
      "name": "沿途城市+具体热门景点或地道美食名店",
      "category": "attraction 或 food",
      "arrivalTime": "Day1 11:30",
      "departureTime": "Day1 13:00",
      "stayMinutes": 90,
      "rating": 4.8,
      "avgPrice": 0,
      "address": "省+市+区县详细地址（便于自驾导航）",
      "lat": 28.95,
      "lng": 118.87,
      "tags": ["高速顺路", "沿途必打卡"],
      "highlight": "为什么值得下高速停留/必吃招牌或绝美风景(30字内)",
      "subwayLine": "",
      "howToRide": "从上一站走哪条高速、约多少公里、驾车约几小时几分",
      "rideMinutes": 120,
      "walkMinutes": 5,
      "transitAdvice": "下高速停车与避堵贴士(25字内)",
      "tip": "实用自驾避坑或时间建议(25字内)"
    }
  ]
}`, req.City, req.OriginLat, req.OriginLng, mealConstraint, pref)
	} else {
		sysPrompt = "你是顶级中国城市旅行与美食路线规划师。\n核心原则：\n1. 必须严格、完整地执行用户的自定义要求（包括出发时间、想去的地点、想吃的菜系、排除项、同行人群等）。\n2. 优先挑选该城市公认的顶级热门景点与人气地标（5A/4A景区、著名博物馆、人气古镇/历史街区、网红打卡地）以及高分必吃榜/百年老字号口碑餐厅。\n3. 严禁挑选冷门小巷、普通小区公园、无名小店、景区售票处/入口/停车场/游客中心或普通快餐连锁。\n4. 严格执行用户的用餐安排（纯玩不带吃的 / 中途仅吃一顿饭 / 景食均衡）。\n只输出合法的 JSON 对象，不要包含任何多余文字。"
		if strings.TrimSpace(req.AIConfig.SystemPromptExtra) != "" {
			sysPrompt += "\n" + strings.TrimSpace(req.AIConfig.SystemPromptExtra)
		}
		userPrompt = fmt.Sprintf(`城市：%s（用户当前坐标：%.4f, %.4f）
强度模式：%s（建议 %d 站左右，%s）
用餐安排：%s
用户收藏必去点位：%s
【用户明确要求（最高优先级，必须严格满足）】：%s
周边参考点位（可选用，也可自行推荐更贴合用户要求的真实热门地点）：%s

请直接规划完整行程，严格返回以下 JSON 格式：
{
  "title": "吸引人的路线标题(12字内)",
  "summary": "说明如何满足用户要求与整体亮点(50字内)",
  "paceAdvice": "体力与步数节奏建议(40字内)",
  "stops": [
    {
      "name": "真实景点或餐厅全称",
      "category": "attraction 或 food",
      "arrivalTime": "HH:MM",
      "departureTime": "HH:MM",
      "stayMinutes": 90,
      "rating": 4.8,
      "avgPrice": 0,
      "address": "详细地址",
      "lat": 30.25,
      "lng": 120.15,
      "tags": ["标签1", "标签2"],
      "highlight": "具体推荐玩法或必点招牌菜(25字内)",
      "subwayLine": "若需乘地铁请写具体几号线(如地铁1号线)，纯步行留空",
      "howToRide": "具体乘车步骤：哪站上车、坐几站、是否换乘、哪站下车(40字内)",
      "rideMinutes": 0,
      "walkMinutes": 8,
      "transitAdvice": "从上一站过来的交通简述(25字内)",
      "tip": "实用避坑或时间建议(25字内)"
    }
  ]
}`, req.City, req.OriginLat, req.OriginLng, meta.Label, meta.MaxStops, meta.Subtitle, mealConstraint, pinnedText, pref, candidatesText)
	}

	temp := req.AIConfig.Temperature
	if temp <= 0 {
		temp = 0.6
	}
	payload, _ := json.Marshal(map[string]any{
		"model":       strings.TrimSpace(req.AIConfig.Model),
		"temperature": temp,
		"max_tokens":  2200,
		"messages": []map[string]string{
			{"role": "system", "content": sysPrompt},
			{"role": "user", "content": userPrompt},
		},
	})

	pCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	httpReq, err := http.NewRequestWithContext(pCtx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+req.AIConfig.APIKey)

	resp, err := s.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippet := string(bodyBytes)
		if len(snippet) > 180 {
			snippet = snippet[:180]
		}
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, snippet)
	}

	var envelope struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(bodyBytes, &envelope); err != nil || len(envelope.Choices) == 0 {
		return nil, fmt.Errorf("AI 响应为空")
	}
	content := envelope.Choices[0].Message.Content
	start := strings.Index(content, "{")
	end := strings.LastIndex(content, "}")
	if start < 0 || end <= start {
		return nil, fmt.Errorf("AI 未返回合法 JSON")
	}
	var parsed rawAIPlan
	if err := json.Unmarshal([]byte(content[start:end+1]), &parsed); err != nil {
		return nil, err
	}
	if len(parsed.Stops) == 0 {
		return nil, fmt.Errorf("AI 返回空行程")
	}
	return &parsed, nil
}

func formatClock(totalMinutes int) string {
	hrs := (totalMinutes / 60) % 24
	mins := totalMinutes % 60
	return fmt.Sprintf("%02d:%02d", hrs, mins)
}

type workingStop struct {
	poi           amap.Poi
	arrivalTime   string
	departureTime string
	stayMinutes   int
	highlight     string
	aiSubwayLine  string
	aiHowToRide   string
	aiRideMin     int
	aiWalkMin     int
	transitAdvice string
	tip           string
}

func isObscureOrMinorPoi(p amap.Poi) bool {
	n := strings.TrimSpace(p.Name)
	if n == "" {
		return true
	}
	badTokens := []string{
		"售票处", "停车场", "卫生间", "公厕", "游客中心", "服务中心",
		"入口", "出口", "大门", "北门", "南门", "东门", "西门", "门岗",
		"社区", "小区", "物业", "工业园", "写字楼", "便利店", "药房", "银行",
	}
	for _, tok := range badTokens {
		if strings.Contains(n, tok) {
			return true
		}
	}
	return false
}

func poiHotnessScore(p amap.Poi) float64 {
	score := p.Rating * 20.0
	if p.Popularity != nil && p.Popularity.TotalHeat > 0 {
		score += math.Log10(float64(p.Popularity.TotalHeat)+10.0) * 28.0
	}
	if p.ImageURL != "" {
		score += 8.0
	}
	hotTokens := []string{
		"景区", "风景区", "5A", "4A", "博物馆", "美术馆", "古镇", "老街", "步行街",
		"遗址", "故居", "书院", "湿地", "植物园", "必吃榜", "老字号", "黑珍珠", "米其林",
	}
	text := p.Name + " " + p.Badge + " " + strings.Join(p.Tags, " ")
	for _, tok := range hotTokens {
		if strings.Contains(text, tok) {
			score += 18.0
			break
		}
	}
	if isObscureOrMinorPoi(p) {
		score -= 80.0
	}
	return score
}

func selectAndOrderLocal(originLat, originLng float64, pois []amap.Poi, intensity string, mealMode string, selectedIDs []string, meta intensityMeta) []workingStop {
	selSet := make(map[string]bool, len(selectedIDs))
	for _, id := range selectedIDs {
		selSet[id] = true
	}
	var pinned, foods, spots []amap.Poi
	for _, p := range pois {
		if selSet[p.ID] {
			pinned = append(pinned, p)
		} else if isObscureOrMinorPoi(p) {
			continue
		} else if p.Category == "food" {
			foods = append(foods, p)
		} else {
			spots = append(spots, p)
		}
	}
	sort.SliceStable(foods, func(i, j int) bool { return poiHotnessScore(foods[i]) > poiHotnessScore(foods[j]) })
	sort.SliceStable(spots, func(i, j int) bool { return poiHotnessScore(spots[i]) > poiHotnessScore(spots[j]) })

	chosen := append([]amap.Poi{}, pinned...)
	target := meta.MaxStops
	if len(pois) < target {
		target = len(pois)
	}
	if len(pinned) > target {
		target = len(pinned)
	}

	if mealMode == "none" {
		// Pure sightseeing: fill exclusively with top scenic spots
		for len(chosen) < target && len(spots) > 0 {
			chosen = append(chosen, spots[0])
			spots = spots[1:]
		}
	} else if mealMode == "one_meal" {
		// Sightseeing + exactly 1 top restaurant placed naturally in the middle
		foodAlready := 0
		for _, c := range chosen {
			if c.Category == "food" {
				foodAlready++
			}
		}
		needSpots := target - len(chosen)
		if foodAlready == 0 && len(foods) > 0 && needSpots > 1 {
			needSpots--
		}
		for i := 0; i < needSpots && len(spots) > 0; i++ {
			chosen = append(chosen, spots[0])
			spots = spots[1:]
		}
		if foodAlready == 0 && len(foods) > 0 && len(chosen) < target {
			chosen = append(chosen, foods[0])
		}
	} else {
		wantFood := mealMode == "foodie" || intensity == "foodie"
		for len(chosen) < target && (len(foods) > 0 || len(spots) > 0) {
			if mealMode == "foodie" || intensity == "foodie" {
				foodCnt := 0
				for _, c := range chosen {
					if c.Category == "food" {
						foodCnt++
					}
				}
				if len(foods) > 0 && foodCnt < int(math.Ceil(float64(target)*0.7)) {
					chosen = append(chosen, foods[0])
					foods = foods[1:]
				} else if len(spots) > 0 {
					chosen = append(chosen, spots[0])
					spots = spots[1:]
				} else if len(foods) > 0 {
					chosen = append(chosen, foods[0])
					foods = foods[1:]
				}
			} else {
				if wantFood && len(foods) > 0 {
					chosen = append(chosen, foods[0])
					foods = foods[1:]
				} else if len(spots) > 0 {
					chosen = append(chosen, spots[0])
					spots = spots[1:]
				} else if len(foods) > 0 {
					chosen = append(chosen, foods[0])
					foods = foods[1:]
				}
				wantFood = !wantFood
			}
		}
	}

	// Greedy nearest-neighbor ordering
	rem := append([]amap.Poi{}, chosen...)
	var ordered []amap.Poi
	curLat, curLng := originLat, originLng

	if intensity != "foodie" {
		bestIdx := -1
		bestDist := math.MaxInt
		for i, p := range rem {
			if p.Category == "attraction" {
				d := amap.HaversineMeters(curLat, curLng, p.Lat, p.Lng)
				if d < bestDist {
					bestDist = d
					bestIdx = i
				}
			}
		}
		if bestIdx >= 0 {
			first := rem[bestIdx]
			rem = append(rem[:bestIdx], rem[bestIdx+1:]...)
			ordered = append(ordered, first)
			curLat, curLng = first.Lat, first.Lng
		}
	}

	for len(rem) > 0 {
		bestIdx := 0
		bestDist := math.MaxInt
		for i, p := range rem {
			d := amap.HaversineMeters(curLat, curLng, p.Lat, p.Lng)
			if d < bestDist {
				bestDist = d
				bestIdx = i
			}
		}
		picked := rem[bestIdx]
		rem = append(rem[:bestIdx], rem[bestIdx+1:]...)
		ordered = append(ordered, picked)
		curLat, curLng = picked.Lat, picked.Lng
	}

	out := make([]workingStop, 0, len(ordered))
	for _, p := range ordered {
		stay := meta.StaySpotMin
		if p.Category == "food" {
			stay = meta.StayFoodMin
		}
		out = append(out, workingStop{
			poi:         p,
			stayMinutes: stay,
			highlight:   p.Signature,
		})
	}
	return out
}

func (s *Service) GenerateRoutePlan(ctx context.Context, req PlanRequest) RoutePlan {
	meta, ok := intensityMetas[req.Intensity]
	if !ok {
		meta = intensityMetas["balanced"]
	}
	if req.City == "" {
		req.City = "当前城市"
	}
	if req.StrideCm <= 0 {
		req.StrideCm = 72
	}

	isRoadTrip := detectRoadTripIntent(req.TravelMode, req.UserPreference)
	effectiveMealMode := resolveEffectiveMealMode(req.MealMode, req.Intensity, req.UserPreference)

	aiPowered := false
	var aiErrPtr *string
	title := fmt.Sprintf("%s · %s一日精华线", req.City, meta.Label)
	summary := fmt.Sprintf("为您串联周边必吃美食与口碑景点，兼顾顺路程度与「%s」节奏。", meta.Label)
	if isRoadTrip {
		title = "跨城高速自驾沿途攻略"
		summary = "为您按高速行进路线串联沿途热门城市风景与地道美食，适合自驾轻松打卡。"
	} else if effectiveMealMode == "none" {
		summary = fmt.Sprintf("纯玩不安排用餐，为您精选热门高分景点，兼顾顺路程度与「%s」节奏。", meta.Label)
	} else if effectiveMealMode == "one_meal" {
		summary = fmt.Sprintf("精选热门景点并在中途为您安排一顿地道口碑美食，张弛有度。")
	}
	paceAdvice := meta.PaceTips

	var rawStops []workingStop

	aiPlan, err := s.callAiFullPlanner(ctx, req, meta)
	if err != nil {
		msg := err.Error()
		aiErrPtr = &msg
	} else if aiPlan != nil {
		aiPowered = true
		if strings.TrimSpace(aiPlan.Title) != "" {
			title = strings.TrimSpace(aiPlan.Title)
		}
		if strings.TrimSpace(aiPlan.Summary) != "" {
			summary = strings.TrimSpace(aiPlan.Summary)
		}
		if strings.TrimSpace(aiPlan.PaceAdvice) != "" {
			paceAdvice = strings.TrimSpace(aiPlan.PaceAdvice)
		}

		byName := make(map[string]amap.Poi, len(req.Pois))
		for _, p := range req.Pois {
			byName[p.Name] = p
		}
		for idx, st := range aiPlan.Stops {
			matched, hasMatch := byName[st.Name]
			cat := "attraction"
			if st.Category == "food" {
				cat = "food"
			}
			validCoord := st.Lat != 0 && st.Lng != 0 && math.Abs(st.Lat-req.OriginLat) < 2 && math.Abs(st.Lng-req.OriginLng) < 2
			if isRoadTrip {
				validCoord = st.Lat >= 18 && st.Lat <= 54 && st.Lng >= 73 && st.Lng <= 136
			}
			lat, lng := st.Lat, st.Lng
			if hasMatch {
				lat, lng = matched.Lat, matched.Lng
			} else if !validCoord {
				// For cross-city road trips, try geocoding the address/name so the map pin is accurate!
				if isRoadTrip && (st.Address != "" || st.Name != "") {
					geoQuery := st.Address
					if geoQuery == "" {
						geoQuery = st.Name
					}
					if loc, gErr := s.amapClient.GeocodeDestination(ctx, geoQuery, req.AmapKey); gErr == nil && loc.Lat != 0 && loc.Lng != 0 {
						lat, lng = loc.Lat, loc.Lng
						validCoord = true
					}
				}
				if !validCoord {
					lat = req.OriginLat + float64(idx+1)*0.008
					offsetLng := 0.008
					if idx%2 == 1 {
						offsetLng = -0.006
					}
					lng = req.OriginLng + offsetLng
				}
			}
			photos := amap.BuildRealSearchImages(st.Name, req.City, cat)
			if hasMatch && len(matched.Photos) > 0 {
				photos = matched.Photos
			}
			rating := st.Rating
			if rating <= 0 {
				if hasMatch && matched.Rating > 0 {
					rating = matched.Rating
				} else {
					rating = 4.8
				}
			}
			avgPrice := st.AvgPrice
			if avgPrice == 0 && hasMatch {
				avgPrice = matched.AvgPrice
			}
			if avgPrice == 0 && cat == "food" {
				avgPrice = 80
			}
			addr := st.Address
			if addr == "" && hasMatch {
				addr = matched.Address
			}
			if addr == "" {
				addr = req.City + "核心区"
			}
			tags := st.Tags
			if len(tags) == 0 && hasMatch && len(matched.Tags) > 0 {
				tags = matched.Tags
			}
			if len(tags) == 0 {
				if cat == "food" {
					tags = []string{"美食"}
				} else {
					tags = []string{"景点"}
				}
			}
			id := fmt.Sprintf("ai-stop-%d-%d", idx+1, time.Now().UnixMilli()%100000)
			badge := "AI 推荐景点"
			if cat == "food" {
				badge = "AI 必吃推荐"
			}
			if hasMatch {
				id = matched.ID
				if matched.Badge != "" {
					badge = matched.Badge
				}
			}
			stay := st.StayMinutes
			if stay <= 0 {
				if cat == "food" {
					stay = meta.StayFoodMin
				} else {
					stay = meta.StaySpotMin
				}
			}
			rawStops = append(rawStops, workingStop{
				poi: amap.Poi{
					ID:        id,
					Name:      st.Name,
					Category:  cat,
					Badge:     badge,
					Rating:    math.Round(rating*10) / 10,
					AvgPrice:  avgPrice,
					Address:   addr,
					Tags:      tags,
					Signature: st.Highlight,
					ImageURL:  photos[0],
					Photos:    photos,
					Lat:       lat,
					Lng:       lng,
					Links:     amap.BuildExternalLinks(st.Name, req.City),
				},
				arrivalTime:   st.ArrivalTime,
				departureTime: st.DepartureTime,
				stayMinutes:   stay,
				highlight:     st.Highlight,
				aiSubwayLine:  st.SubwayLine,
				aiHowToRide:   st.HowToRide,
				aiRideMin:     st.RideMinutes,
				aiWalkMin:     st.WalkMinutes,
				transitAdvice: st.TransitAdvice,
				tip:           st.Tip,
			})
		}
	}

	if len(rawStops) == 0 {
		rawStops = selectAndOrderLocal(req.OriginLat, req.OriginLng, req.Pois, req.Intensity, effectiveMealMode, req.SelectedPoiIDs, meta)
	}

	// Fetch walking + transit + driving segments CONCURRENTLY across all stops!
	type segResult struct {
		walk    amap.WalkingSegment
		transit *amap.TransitDetail
		drive   amap.DrivingSegment
	}
	prefTravelMode := strings.TrimSpace(req.TravelMode)
	if isRoadTrip {
		prefTravelMode = "drive"
	} else if prefTravelMode != "walk" && prefTravelMode != "transit" && prefTravelMode != "drive" {
		prefTravelMode = "auto"
	}

	segResults := make([]segResult, len(rawStops))
	var wg sync.WaitGroup
	for i := range rawStops {
		fromLat, fromLng := req.OriginLat, req.OriginLng
		if i > 0 {
			fromLat, fromLng = rawStops[i-1].poi.Lat, rawStops[i-1].poi.Lng
		}
		toLat, toLng := rawStops[i].poi.Lat, rawStops[i].poi.Lng
		wg.Add(1)
		go func(idx int, fLat, fLng, tLat, tLng float64) {
			defer wg.Done()
			walk := s.amapClient.GetWalkingSegment(ctx, fLat, fLng, tLat, tLng, req.AmapKey, req.StrideCm)
			drive := s.amapClient.GetDrivingSegment(ctx, fLat, fLng, tLat, tLng, req.AmapKey)
			var transit *amap.TransitDetail
			if walk.DistanceMeters > 450 || prefTravelMode == "transit" {
				transit = s.amapClient.GetTransitSegment(ctx, fLat, fLng, tLat, tLng, req.City, req.AmapKey, req.StrideCm)
			}
			segResults[idx] = segResult{walk: walk, transit: transit, drive: drive}
		}(i, fromLat, fromLng, toLat, toLng)
	}
	wg.Wait()

	clockMin := int(meta.StartHour * 60)
	totalWalkMeters := 0
	totalWalkMinutes := 0
	totalSteps := 0
	foodCount := 0
	spotCount := 0

	stops := make([]PlanStop, 0, len(rawStops))
	for i, ws := range rawStops {
		seg := segResults[i].walk
		tp := segResults[i].transit
		drv := segResults[i].drive
		venueSteps := amap.EstimateVenueSteps(ws.poi.Category, req.Intensity)

		useRealTransit := tp != nil && len(tp.Legs) > 0 && (seg.DistanceMeters > 450 || prefTravelMode == "transit")

		// Estimate transit metrics for comparison chip even if AMap transit didn't return legs
		estTransitWalkM := int(math.Min(700, math.Max(280, math.Round(float64(seg.DistanceMeters)*0.14))))
		estTransitWalkMin := int(math.Max(4, math.Round(float64(estTransitWalkM)/75.0)))
		estTransitRideMin := int(math.Max(6, math.Round(float64(seg.DistanceMeters)/450.0)))
		estTransitTotalMin := estTransitRideMin + estTransitWalkMin
		estTransitWalkSteps := amap.MetersToSteps(estTransitWalkM, req.StrideCm)
		transitOptionSummary := fmt.Sprintf("地铁/公交约%d分", estTransitTotalMin)
		if useRealTransit {
			estTransitWalkM = tp.WalkMeters
			estTransitWalkMin = tp.WalkMinutes
			estTransitRideMin = tp.RideMinutes
			estTransitTotalMin = tp.TotalMinutes
			estTransitWalkSteps = tp.WalkSteps
			if len(tp.Lines) > 0 {
				transitOptionSummary = fmt.Sprintf("%s 约%d分", tp.Lines[0], tp.TotalMinutes)
			} else {
				transitOptionSummary = fmt.Sprintf("地铁/公交约%d分", tp.TotalMinutes)
			}
		}

		// Determine active mode according to user's selected travelMode
		var transitMode string
		var isTransit bool
		switch prefTravelMode {
		case "walk":
			transitMode = "walk"
			isTransit = false
		case "drive":
			transitMode = "taxi"
			isTransit = true
		case "transit":
			if seg.DistanceMeters <= 500 {
				transitMode = "walk"
				isTransit = false
			} else {
				transitMode = "subway"
				isTransit = true
			}
		default: // "auto"
			isTransit = useRealTransit || seg.DistanceMeters > 1500
			transitMode = "walk"
			if useRealTransit && seg.DistanceMeters > 1000 {
				transitMode = tp.Mode
				if transitMode == "bus" {
					transitMode = "subway"
				}
			} else if seg.DistanceMeters > 10000 {
				transitMode = "taxi"
			} else if isTransit {
				transitMode = "subway"
			}
		}

		transitDetailText := fmt.Sprintf("建议乘地铁/公交前往（约 %.1fkm），乘车约 %d 分钟，进出站步行约 %d 分钟",
			float64(seg.DistanceMeters)/1000.0, estTransitRideMin, estTransitWalkMin)
		if useRealTransit && tp.HowToRide != "" {
			transitDetailText = tp.HowToRide
		} else if ws.aiHowToRide != "" {
			transitDetailText = ws.aiHowToRide
		}
		walkDetailText := fmt.Sprintf("步行 %.1fkm（约 %d 步），预计 %d 分钟到达",
			float64(seg.DistanceMeters)/1000.0, seg.WalkSteps, seg.DurationMinutes)
		if seg.DistanceMeters < 1000 {
			walkDetailText = fmt.Sprintf("步行 %dm（约 %d 步），预计 %d 分钟直达", seg.DistanceMeters, seg.WalkSteps, seg.DurationMinutes)
		}

		travelOptions := []TravelOption{
			{
				Mode:            "walk",
				Label:           "步行",
				DurationMinutes: seg.DurationMinutes,
				DistanceMeters:  seg.DistanceMeters,
				WalkSteps:       seg.WalkSteps,
				Summary:         fmt.Sprintf("步行约%d分 · %d步", seg.DurationMinutes, seg.WalkSteps),
				DetailText:      walkDetailText,
				Polyline:        seg.Polyline,
				Recommended:     transitMode == "walk",
			},
			{
				Mode:            "subway",
				Label:           "地铁/公交",
				DurationMinutes: estTransitTotalMin,
				DistanceMeters:  seg.DistanceMeters,
				WalkSteps:       estTransitWalkSteps,
				Summary:         transitOptionSummary,
				DetailText:      transitDetailText,
				Recommended:     transitMode == "subway",
			},
			{
				Mode:             "taxi",
				Label:            "开车/打车",
				DurationMinutes:  drv.DurationMinutes,
				DistanceMeters:   drv.DistanceMeters,
				WalkSteps:        amap.MetersToSteps(120, req.StrideCm),
				Summary:          fmt.Sprintf("驾车约%d分 · %.1fkm", drv.DurationMinutes, float64(drv.DistanceMeters)/1000.0),
				DetailText:       drv.TrafficAdvice,
				TrafficStatus:    drv.TrafficStatus,
				CongestionMeters: drv.CongestionMeters,
				TrafficLights:    drv.TrafficLights,
				TollYuan:         drv.TollYuan,
				Polyline:         drv.Polyline,
				Recommended:      transitMode == "taxi",
			},
		}

		var effWalkMeters, effWalkSteps, walkOnlyMin, rideMin, effMoveMin int
		if transitMode == "taxi" {
			effWalkMeters = 120
			effWalkSteps = amap.MetersToSteps(effWalkMeters, req.StrideCm)
			walkOnlyMin = 2
			rideMin = drv.DurationMinutes
			effMoveMin = drv.DurationMinutes + walkOnlyMin
		} else if transitMode == "subway" && useRealTransit {
			effWalkMeters = tp.WalkMeters
			effWalkSteps = tp.WalkSteps
			walkOnlyMin = tp.WalkMinutes
			rideMin = tp.RideMinutes
			effMoveMin = tp.TotalMinutes
		} else if transitMode == "subway" {
			effWalkMeters = estTransitWalkM
			effWalkSteps = estTransitWalkSteps
			if ws.aiWalkMin > 0 {
				walkOnlyMin = ws.aiWalkMin
			} else {
				walkOnlyMin = estTransitWalkMin
			}
			if ws.aiRideMin > 0 {
				rideMin = ws.aiRideMin
			} else {
				rideMin = estTransitRideMin
			}
			effMoveMin = rideMin + walkOnlyMin
		} else {
			effWalkMeters = seg.DistanceMeters
			effWalkSteps = seg.WalkSteps
			walkOnlyMin = seg.DurationMinutes
			rideMin = 0
			effMoveMin = seg.DurationMinutes
		}

		clockMin += effMoveMin
		arrTime := ws.arrivalTime
		if arrTime == "" {
			arrTime = formatClock(clockMin)
		}
		clockMin += ws.stayMinutes
		depTime := ws.departureTime
		if depTime == "" {
			depTime = formatClock(clockMin)
		}

		totalWalkMeters += effWalkMeters
		totalWalkMinutes += walkOnlyMin
		totalSteps += effWalkSteps + venueSteps
		if ws.poi.Category == "food" {
			foodCount++
		} else {
			spotCount++
		}

		var td *amap.TransitDetail
		if useRealTransit {
			// Always preserve real AMap subway/bus legs, line colors & polylines so switching
			// any segment to public transit immediately shows real lines & map trajectories!
			td = tp
		} else if transitMode == "taxi" {
			td = &amap.TransitDetail{
				Mode:         "taxi",
				Lines:        []string{"开车/打车"},
				Legs:         []amap.TransitLegDetail{},
				RideMinutes:  drv.DurationMinutes,
				WalkMinutes:  walkOnlyMin,
				WalkMeters:   effWalkMeters,
				WalkSteps:    effWalkSteps,
				TotalMinutes: effMoveMin,
				HowToRide:    fmt.Sprintf("开车/打车约 %.1fkm，预计 %d 分钟到达（建议提前查看周边停车场）", float64(drv.DistanceMeters)/1000.0, drv.DurationMinutes),
				Source:       drv.Source,
			}
		} else if isTransit {
			lines := []string{}
			if ws.aiSubwayLine != "" {
				lines = []string{ws.aiSubwayLine}
			}
			how := ws.aiHowToRide
			if how == "" {
				how = ws.transitAdvice
			}
			if how == "" {
				how = fmt.Sprintf("建议乘地铁/公交前往（约 %.1fkm），乘车约 %d 分钟，进出站步行约 %d 分钟",
					float64(seg.DistanceMeters)/1000.0, rideMin, walkOnlyMin)
			}
			td = &amap.TransitDetail{
				Mode:         transitMode,
				Lines:        lines,
				Legs:         []amap.TransitLegDetail{},
				RideMinutes:  rideMin,
				WalkMinutes:  walkOnlyMin,
				WalkMeters:   effWalkMeters,
				WalkSteps:    effWalkSteps,
				TotalMinutes: effMoveMin,
				HowToRide:    how,
			}
		} else {
			td = &amap.TransitDetail{
				Mode:         "walk",
				Lines:        []string{},
				Legs:         []amap.TransitLegDetail{},
				RideMinutes:  0,
				WalkMinutes:  walkOnlyMin,
				WalkMeters:   effWalkMeters,
				WalkSteps:    effWalkSteps,
				TotalMinutes: walkOnlyMin,
				HowToRide:    "直接步行前往即可",
			}
		}

		linesSummary := "地铁/公交"
		if len(td.Lines) > 0 {
			linesSummary = strings.Join(td.Lines, " → ")
		}
		transitLabel := fmt.Sprintf("步行 %dm · 走路约 %d 分钟", effWalkMeters, walkOnlyMin)
		if transitMode == "taxi" {
			transitLabel = fmt.Sprintf("开车/打车 %.1fkm · 约 %d 分钟", float64(drv.DistanceMeters)/1000.0, drv.DurationMinutes)
		} else if transitMode != "walk" {
			transitLabel = fmt.Sprintf("%s · 乘车 %d 分钟 · 走路 %d 分钟", linesSummary, rideMin, walkOnlyMin)
		}

		highlight := ws.highlight
		if highlight == "" {
			if ws.poi.Category == "food" {
				highlight = "推荐品尝店内招牌必吃菜品"
			} else {
				highlight = "感受当地核心地标与人文氛围"
			}
		}
		tip := ws.tip
		if tip == "" {
			tip = "注意合理安排游览节奏"
		}

		poiCopy := ws.poi
		poiCopy.DistanceMeters = amap.HaversineMeters(req.OriginLat, req.OriginLng, ws.poi.Lat, ws.poi.Lng)
		poiCopy.EstimatedWalkSteps = effWalkSteps

		stops = append(stops, PlanStop{
			Poi:                   poiCopy,
			Order:                 i + 1,
			ArrivalTime:           arrTime,
			DepartureTime:         depTime,
			StayMinutes:           ws.stayMinutes,
			TransitMode:           transitMode,
			NeedsSubway:           isTransit,
			TransitDistanceMeters: seg.DistanceMeters,
			TransitDetail:         td,
			TravelOptions:         travelOptions,
			TransitLabel:          transitLabel,
			TransitAdvice:         td.HowToRide,
			WalkFromPrevMeters:    effWalkMeters,
			WalkFromPrevMinutes:   walkOnlyMin,
			WalkFromPrevSteps:     effWalkSteps,
			VenueExploreSteps:     venueSteps,
			SegmentTotalSteps:     effWalkSteps + venueSteps,
			Highlight:             highlight,
			Tip:                   tip,
		})
	}

	return RoutePlan{
		ID:             fmt.Sprintf("plan-%d", time.Now().UnixMilli()),
		Title:          title,
		Summary:        summary,
		PaceAdvice:     paceAdvice,
		City:           req.City,
		Intensity:      meta.ID,
		IntensityLabel: meta.Label,
		TravelMode:     prefTravelMode,
		MealMode:       effectiveMealMode,
		IsRoadTrip:     isRoadTrip,
		DepartureDate:  req.DepartureDate,
		WeatherButler:  req.WeatherButler,
		AIPowered:      aiPowered,
		AIError:        aiErrPtr,
		CreatedAt:      time.Now().UTC().Format(time.RFC3339),
		Metrics: PlanMetrics{
			TotalStops:                 len(stops),
			FoodCount:                  foodCount,
			SpotCount:                  spotCount,
			TotalWalkMeters:            totalWalkMeters,
			TotalWalkKm:                math.Round((float64(totalWalkMeters)/1000.0)*100) / 100,
			TotalWalkMinutes:           totalWalkMinutes,
			TotalEstimatedSteps:        totalSteps,
			TotalDistanceWithExploreKm: amap.StepsToDistanceKm(totalSteps, req.StrideCm),
			EstimatedCalories:          amap.StepsToCalories(totalSteps),
			StrideCm:                   req.StrideCm,
		},
		Stops: stops,
	}
}

func (s *Service) TestAIConnection(ctx context.Context, aiCfg config.AIConfig) (bool, string) {
	if strings.TrimSpace(aiCfg.APIKey) == "" {
		return false, "尚未配置 AI Token (API Key)"
	}
	if strings.TrimSpace(aiCfg.BaseURL) == "" || strings.TrimSpace(aiCfg.Model) == "" {
		return false, "请填写完整的 AI Base URL 和 Model 名称"
	}
	endpoint := detail.NormalizeChatEndpoint(aiCfg.BaseURL)
	payload, _ := json.Marshal(map[string]any{
		"model":      strings.TrimSpace(aiCfg.Model),
		"max_tokens": 30,
		"messages":   []map[string]string{{"role": "user", "content": "请只回复：连接成功"}},
	})
	tCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(tCtx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return false, fmt.Sprintf("AI 请求构建异常 (%s)：%s", endpoint, err.Error())
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(aiCfg.APIKey))

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return false, fmt.Sprintf("AI 请求异常 (%s)：%s", endpoint, err.Error())
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	text := strings.TrimSpace(string(raw))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if len(text) > 180 {
			text = text[:180]
		}
		return false, fmt.Sprintf("AI 接口 (%s) 返回 HTTP %d：%s", endpoint, resp.StatusCode, text)
	}
	if strings.HasPrefix(text, "<") {
		return false, fmt.Sprintf("AI 接口 (%s) 返回了网页 HTML 而非 JSON，请检查 Base URL 是否正确（通常应以 /v1 结尾）", endpoint)
	}
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return false, fmt.Sprintf("AI 响应解析失败：%s", err.Error())
	}
	reply := "OK"
	if len(parsed.Choices) > 0 && strings.TrimSpace(parsed.Choices[0].Message.Content) != "" {
		reply = strings.TrimSpace(parsed.Choices[0].Message.Content)
	}
	r := []rune(reply)
	if len(r) > 40 {
		reply = string(r[:40])
	}
	return true, fmt.Sprintf("AI 模型 (%s) 连接成功！响应：「%s」", aiCfg.Model, reply)
}

type RecalcStopInput struct {
	ID          string  `json:"id"`
	Lat         float64 `json:"lat"`
	Lng         float64 `json:"lng"`
	TransitMode string  `json:"transitMode"`
}

type RecalcSegmentResult struct {
	ID                  string              `json:"id"`
	TransitDetail       *amap.TransitDetail `json:"transitDetail,omitempty"`
	TravelOptions       []TravelOption      `json:"travelOptions"`
	WalkFromPrevMeters  int                 `json:"walkFromPrevMeters"`
	WalkFromPrevMinutes int                 `json:"walkFromPrevMinutes"`
	WalkFromPrevSteps   int                 `json:"walkFromPrevSteps"`
}

// RecalculateSegments concurrently fetches real AMap walking, public transit (lines + colors + polylines),
// and driving (live traffic + polylines) for an edited/reordered list of stops.
func (s *Service) RecalculateSegments(
	ctx context.Context,
	originLat, originLng float64,
	city string,
	strideCm int,
	amapKey string,
	stops []RecalcStopInput,
) []RecalcSegmentResult {
	if strideCm <= 0 {
		strideCm = 72
	}
	out := make([]RecalcSegmentResult, len(stops))
	var wg sync.WaitGroup
	for i := range stops {
		fLat, fLng := originLat, originLng
		if i > 0 {
			fLat, fLng = stops[i-1].Lat, stops[i-1].Lng
		}
		tLat, tLng := stops[i].Lat, stops[i].Lng
		st := stops[i]
		wg.Add(1)
		go func(idx int, fromLat, fromLng, toLat, toLng float64, item RecalcStopInput) {
			defer wg.Done()
			walk := s.amapClient.GetWalkingSegment(ctx, fromLat, fromLng, toLat, toLng, amapKey, strideCm)
			drv := s.amapClient.GetDrivingSegment(ctx, fromLat, fromLng, toLat, toLng, amapKey)
			var tp *amap.TransitDetail
			if walk.DistanceMeters > 350 || item.TransitMode == "subway" {
				tp = s.amapClient.GetTransitSegment(ctx, fromLat, fromLng, toLat, toLng, city, amapKey, strideCm)
			}

			estTransitWalkM := int(math.Min(700, math.Max(280, math.Round(float64(walk.DistanceMeters)*0.14))))
			estTransitWalkMin := int(math.Max(4, math.Round(float64(estTransitWalkM)/75.0)))
			estTransitRideMin := int(math.Max(6, math.Round(float64(walk.DistanceMeters)/450.0)))
			estTransitTotalMin := estTransitRideMin + estTransitWalkMin
			estTransitWalkSteps := amap.MetersToSteps(estTransitWalkM, strideCm)
			transitSummary := fmt.Sprintf("地铁/公交约%d分", estTransitTotalMin)
			transitDetailText := fmt.Sprintf("建议乘地铁/公交前往（约 %.1fkm），乘车约 %d 分钟，进出站步行约 %d 分钟",
				float64(walk.DistanceMeters)/1000.0, estTransitRideMin, estTransitWalkMin)

			if tp != nil && len(tp.Legs) > 0 {
				estTransitWalkM = tp.WalkMeters
				estTransitWalkMin = tp.WalkMinutes
				estTransitRideMin = tp.RideMinutes
				estTransitTotalMin = tp.TotalMinutes
				estTransitWalkSteps = tp.WalkSteps
				if len(tp.Lines) > 0 {
					transitSummary = fmt.Sprintf("%s 约%d分", tp.Lines[0], tp.TotalMinutes)
				} else {
					transitSummary = fmt.Sprintf("地铁/公交约%d分", tp.TotalMinutes)
				}
				if tp.HowToRide != "" {
					transitDetailText = tp.HowToRide
				}
			}

			walkDetailText := fmt.Sprintf("步行 %.1fkm（约 %d 步），预计 %d 分钟到达",
				float64(walk.DistanceMeters)/1000.0, walk.WalkSteps, walk.DurationMinutes)
			if walk.DistanceMeters < 1000 {
				walkDetailText = fmt.Sprintf("步行 %dm（约 %d 步），预计 %d 分钟直达", walk.DistanceMeters, walk.WalkSteps, walk.DurationMinutes)
			}

			mode := item.TransitMode
			if mode != "walk" && mode != "subway" && mode != "taxi" {
				if walk.DistanceMeters > 1500 {
					mode = "subway"
				} else {
					mode = "walk"
				}
			}

			opts := []TravelOption{
				{
					Mode:            "walk",
					Label:           "步行",
					DurationMinutes: walk.DurationMinutes,
					DistanceMeters:  walk.DistanceMeters,
					WalkSteps:       walk.WalkSteps,
					Summary:         fmt.Sprintf("步行约%d分 · %d步", walk.DurationMinutes, walk.WalkSteps),
					DetailText:      walkDetailText,
					Polyline:        walk.Polyline,
					Recommended:     mode == "walk",
				},
				{
					Mode:            "subway",
					Label:           "地铁/公交",
					DurationMinutes: estTransitTotalMin,
					DistanceMeters:  walk.DistanceMeters,
					WalkSteps:       estTransitWalkSteps,
					Summary:         transitSummary,
					DetailText:      transitDetailText,
					Recommended:     mode == "subway",
				},
				{
					Mode:             "taxi",
					Label:            "开车/打车",
					DurationMinutes:  drv.DurationMinutes,
					DistanceMeters:   drv.DistanceMeters,
					WalkSteps:        amap.MetersToSteps(120, strideCm),
					Summary:          fmt.Sprintf("驾车约%d分 · %.1fkm", drv.DurationMinutes, float64(drv.DistanceMeters)/1000.0),
					DetailText:       drv.TrafficAdvice,
					TrafficStatus:    drv.TrafficStatus,
					CongestionMeters: drv.CongestionMeters,
					TrafficLights:    drv.TrafficLights,
					TollYuan:         drv.TollYuan,
					Polyline:         drv.Polyline,
					Recommended:      mode == "taxi",
				},
			}

			effMin := walk.DurationMinutes
			effSteps := walk.WalkSteps
			if mode == "subway" {
				effMin = estTransitTotalMin
				effSteps = estTransitWalkSteps
			} else if mode == "taxi" {
				effMin = drv.DurationMinutes
				effSteps = amap.MetersToSteps(120, strideCm)
			}

			out[idx] = RecalcSegmentResult{
				ID:                  item.ID,
				TransitDetail:       tp,
				TravelOptions:       opts,
				WalkFromPrevMeters:  walk.DistanceMeters,
				WalkFromPrevMinutes: effMin,
				WalkFromPrevSteps:   effSteps,
			}
		}(i, fLat, fLng, tLat, tLng, st)
	}
	wg.Wait()
	return out
}
