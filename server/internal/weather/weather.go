package weather

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

type DailyForecast struct {
	Date         string  `json:"date"`
	WeekdayLabel string  `json:"weekdayLabel"`
	DaysAhead    int     `json:"daysAhead"`
	WeatherCode  int     `json:"weatherCode"`
	Condition    string  `json:"condition"`
	Icon         string  `json:"icon"`
	TempMin      float64 `json:"tempMin"`
	TempMax      float64 `json:"tempMax"`
	ApparentMin  float64 `json:"apparentMin"`
	ApparentMax  float64 `json:"apparentMax"`
	RainProb     int     `json:"rainProb"`
	RainMm       float64 `json:"rainMm"`
	UVIndexMax   float64 `json:"uvIndexMax"`
	WindSpeedKmh float64 `json:"windSpeedKmh"`
}

type TravelButlerReport struct {
	City             string          `json:"city"`
	Date             string          `json:"date"`
	WeekdayLabel     string          `json:"weekdayLabel"`
	DaysAhead        int             `json:"daysAhead"`
	Source           string          `json:"source"`
	Weather          DailyForecast   `json:"weather"`
	WeeklyPreview    []DailyForecast `json:"weeklyPreview,omitempty"`
	NeedsUmbrella    bool            `json:"needsUmbrella"`
	NeedsSunscreen   bool            `json:"needsSunscreen"`
	UVLevel          string          `json:"uvLevel"`
	OutfitAdvice     string          `json:"outfitAdvice"`
	UmbrellaAdvice   string          `json:"umbrellaAdvice"`
	SunscreenAdvice  string          `json:"sunscreenAdvice"`
	TravelModeAdvice string          `json:"travelModeAdvice"`
	ButlerSummary    string          `json:"butlerSummary"`
	PackingChecklist []string        `json:"packingChecklist"`
}

type cacheEntry struct {
	fetchedAt time.Time
	days      []DailyForecast
}

type Service struct {
	httpClient *http.Client
	mu         sync.RWMutex
	cache      map[string]cacheEntry
}

func NewService() *Service {
	return &Service{
		httpClient: &http.Client{Timeout: 12 * time.Second},
		cache:      make(map[string]cacheEntry),
	}
}

func chinaLocation() *time.Location {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		return time.FixedZone("CST", 8*3600)
	}
	return loc
}

func (s *Service) GetTravelButler(ctx context.Context, lat, lng float64, city, targetDate, travelMode string) (*TravelButlerReport, error) {
	loc := chinaLocation()
	now := time.Now().In(loc)
	todayStr := now.Format("2006-01-02")

	dateStr := strings.TrimSpace(targetDate)
	if dateStr == "" {
		dateStr = todayStr
	}

	days, source, err := s.fetchForecastDays(ctx, lat, lng)
	if err != nil || len(days) == 0 {
		return s.buildFallbackReport(city, dateStr, travelMode, now), nil
	}

	var matched *DailyForecast
	for i := range days {
		if days[i].Date == dateStr {
			matched = &days[i]
			break
		}
	}
	if matched == nil {
		// Clamp to closest available forecast day (Open-Meteo covers 16 days)
		if dateStr < days[0].Date {
			matched = &days[0]
		} else {
			matched = &days[len(days)-1]
		}
	}

	previewLimit := len(days)
	if previewLimit > 14 {
		previewLimit = 14
	}
	return buildButlerFromForecast(city, source, *matched, days[:previewLimit], travelMode), nil
}

func (s *Service) fetchForecastDays(ctx context.Context, lat, lng float64) ([]DailyForecast, string, error) {
	cacheKey := fmt.Sprintf("%.2f,%.2f", lat, lng)
	s.mu.RLock()
	if entry, ok := s.cache[cacheKey]; ok && time.Since(entry.fetchedAt) < 10*time.Minute {
		s.mu.RUnlock()
		return entry.days, "open-meteo", nil
	}
	s.mu.RUnlock()

	q := url.Values{
		"latitude":      {fmt.Sprintf("%.4f", lat)},
		"longitude":     {fmt.Sprintf("%.4f", lng)},
		"current":       {"weather_code,precipitation"},
		"daily":         {"weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,precipitation_probability_max,uv_index_max,wind_speed_10m_max"},
		"timezone":      {"Asia/Shanghai"},
		"forecast_days": {"16"},
	}
	endpoint := "https://api.open-meteo.com/v1/forecast?" + q.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, "", err
	}
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, "", fmt.Errorf("weather api http %d", resp.StatusCode)
	}

	var raw struct {
		Current *struct {
			WeatherCode   *int     `json:"weather_code"`
			Precipitation *float64 `json:"precipitation"`
		} `json:"current"`
		Daily struct {
			Time             []string  `json:"time"`
			WeatherCode      []int     `json:"weather_code"`
			TempMax          []float64 `json:"temperature_2m_max"`
			TempMin          []float64 `json:"temperature_2m_min"`
			ApparentMax      []float64 `json:"apparent_temperature_max"`
			ApparentMin      []float64 `json:"apparent_temperature_min"`
			PrecipitationSum []float64 `json:"precipitation_sum"`
			RainProbMax      []int     `json:"precipitation_probability_max"`
			UVIndexMax       []float64 `json:"uv_index_max"`
			WindSpeedMax     []float64 `json:"wind_speed_10m_max"`
		} `json:"daily"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&raw); err != nil {
		return nil, "", err
	}

	loc := chinaLocation()
	now := time.Now().In(loc)
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)

	days := make([]DailyForecast, 0, len(raw.Daily.Time))
	for i, dStr := range raw.Daily.Time {
		parsed, err := time.ParseInLocation("2006-01-02", dStr, loc)
		daysAhead := i
		if err == nil {
			daysAhead = int(math.Round(parsed.Sub(todayStart).Hours() / 24.0))
		}
		code := intAt(raw.Daily.WeatherCode, i)
		rainMm := floatAt(raw.Daily.PrecipitationSum, i)
		if daysAhead == 0 && raw.Current != nil {
			if raw.Current.WeatherCode != nil {
				code = *raw.Current.WeatherCode
			}
			if raw.Current.Precipitation != nil {
				rainMm = *raw.Current.Precipitation
			}
		}
		cond, icon := mapWmoCode(code)
		days = append(days, DailyForecast{
			Date:         dStr,
			WeekdayLabel: formatWeekdayLabel(parsed, daysAhead),
			DaysAhead:    daysAhead,
			WeatherCode:  code,
			Condition:    cond,
			Icon:         icon,
			TempMin:      round1(floatAt(raw.Daily.TempMin, i)),
			TempMax:      round1(floatAt(raw.Daily.TempMax, i)),
			ApparentMin:  round1(floatAt(raw.Daily.ApparentMin, i)),
			ApparentMax:  round1(floatAt(raw.Daily.ApparentMax, i)),
			RainProb:     intAt(raw.Daily.RainProbMax, i),
			RainMm:       round1(rainMm),
			UVIndexMax:   round1(floatAt(raw.Daily.UVIndexMax, i)),
			WindSpeedKmh: round1(floatAt(raw.Daily.WindSpeedMax, i)),
		})
	}

	if len(days) > 0 {
		s.mu.Lock()
		s.cache[cacheKey] = cacheEntry{fetchedAt: time.Now(), days: days}
		s.mu.Unlock()
	}
	return days, "open-meteo", nil
}

func buildButlerFromForecast(city, source string, day DailyForecast, preview []DailyForecast, travelMode string) *TravelButlerReport {
	if strings.TrimSpace(city) == "" {
		city = "目的地"
	}

	swing := day.TempMax - day.TempMin
	avgTemp := (day.TempMax + day.TempMin) / 2.0
	packing := []string{}

	// 1. Outfit advice
	var outfit string
	switch {
	case day.TempMax <= 6:
		outfit = fmt.Sprintf("全天偏冷（%.0f°C~%.0f°C），建议保暖内衣 + 厚毛衣 + 羽绒服/防风大衣，可备围巾手套。", day.TempMin, day.TempMax)
		packing = append(packing, "羽绒服/厚大衣", "保暖围巾")
	case day.TempMax <= 14:
		outfit = fmt.Sprintf("气温凉爽偏冷（%.0f°C~%.0f°C），建议洋葱式叠穿：打底衫 + 针织/卫衣 + 轻羽绒或风衣。", day.TempMin, day.TempMax)
		packing = append(packing, "防风外套/轻羽绒")
	case day.TempMax <= 22:
		if swing >= 8 {
			outfit = fmt.Sprintf("白天舒适（%.0f°C）但早晚偏凉（%.0f°C），建议长袖T恤/衬衫外搭薄外套或开衫，方便穿脱。", day.TempMax, day.TempMin)
			packing = append(packing, "薄外套/开衫")
		} else {
			outfit = fmt.Sprintf("体感非常舒适（%.0f°C~%.0f°C），穿长袖卫衣、薄针织或休闲衬衫即可轻松逛吃。", day.TempMin, day.TempMax)
		}
	case day.TempMax <= 28:
		outfit = fmt.Sprintf("白天较温暖（%.0f°C~%.0f°C），建议透气短袖或薄长袖，早晚若起风可随身带一件轻薄防晒衫。", day.TempMin, day.TempMax)
		packing = append(packing, "透气轻便衣物")
	default:
		outfit = fmt.Sprintf("天气偏热（最高 %.0f°C，体感可达 %.0f°C），建议穿速干/棉麻短袖短裤，注意随时补水防中暑。", day.TempMax, math.Max(day.TempMax, day.ApparentMax))
		packing = append(packing, "透气短袖", "便携水杯")
	}
	if day.WindSpeedKmh >= 28 {
		outfit += fmt.Sprintf(" 当日阵风较大（约 %.0f km/h），优先选防风外套。", day.WindSpeedKmh)
	}

	// 2. Umbrella / Rain advice
	needsUmbrella := day.RainProb >= 40 || day.RainMm >= 1.0 || isRainCode(day.WeatherCode)
	var umbrellaAdvice string
	switch {
	case day.RainMm >= 10 || day.RainProb >= 75:
		umbrellaAdvice = fmt.Sprintf("降水概率 %d%%（预计 %.1fmm），明显降雨风险高，务必携带结实折叠伞并穿防滑防水鞋。", day.RainProb, day.RainMm)
		packing = append(packing, "结实雨伞", "防滑防水鞋")
	case needsUmbrella:
		umbrellaAdvice = fmt.Sprintf("降水概率 %d%%（%s），可能遇阵雨或小雨，建议包里常备一把轻便晴雨两用伞。", day.RainProb, day.Condition)
		packing = append(packing, "折叠晴雨伞")
	case day.RainProb >= 20:
		umbrellaAdvice = fmt.Sprintf("降水概率 %d%%，以%s为主，基本不用打伞，怕淋雨可备一把超轻折叠伞安心。", day.RainProb, day.Condition)
	default:
		umbrellaAdvice = fmt.Sprintf("降水概率仅 %d%%（%s），基本无降雨风险，可以轻装出门不用带伞。", day.RainProb, day.Condition)
	}

	// 3. UV / Sunscreen advice
	needsSunscreen := day.UVIndexMax >= 3.0
	var uvLevel, sunscreenAdvice string
	switch {
	case day.UVIndexMax >= 8:
		uvLevel = "极强"
		sunscreenAdvice = fmt.Sprintf("紫外线指数 %.1f（极强），强烈建议涂抹 SPF50+ PA+++ 防晒霜，并佩戴墨镜、遮阳帽或打防晒伞。", day.UVIndexMax)
		packing = append(packing, "SPF50+防晒霜", "墨镜/遮阳帽")
	case day.UVIndexMax >= 6:
		uvLevel = "强"
		sunscreenAdvice = fmt.Sprintf("紫外线指数 %.1f（强），户外游览建议涂抹 SPF30+ 防晒霜并佩戴墨镜或遮阳帽。", day.UVIndexMax)
		packing = append(packing, "SPF30+防晒霜", "遮阳帽/墨镜")
	case day.UVIndexMax >= 3:
		uvLevel = "中等"
		sunscreenAdvice = fmt.Sprintf("紫外线指数 %.1f（中等），中午时段户外行走建议涂抹轻薄防晒乳，保护皮肤。", day.UVIndexMax)
		packing = append(packing, "日常防晒乳")
	default:
		uvLevel = "偏弱"
		sunscreenAdvice = fmt.Sprintf("紫外线指数 %.1f（偏弱），无需刻意重度防晒，做好日常基础保湿即可。", day.UVIndexMax)
	}

	// 4. Travel mode & comfort tip
	var modeAdvice string
	if needsUmbrella {
		switch travelMode {
		case "walk":
			modeAdvice = "当天有降雨可能，纯步行容易打湿鞋袜，建议长距离路段灵活切换「地铁公交」或「打车/开车」。"
		case "drive":
			modeAdvice = "雨天路面湿滑，自驾请提前预留停车与拥堵时间，景区周边优先查好地下车库。"
		default:
			modeAdvice = "有降雨概率，优先选择地铁直达或商场/博物馆等室内外结合点位，体验更从容。"
		}
	} else if avgTemp >= 12 && avgTemp <= 25 {
		modeAdvice = "当天天气非常宜人，非常适合 CityWalk 步行探索，搭配地铁跨区省时又惬意！"
	} else {
		modeAdvice = "跨区路段建议搭配地铁或开车减少户外奔波，把体力留给核心景点与美食。"
	}

	packing = append(packing, "舒适步行鞋", "充电宝")

	summary := fmt.Sprintf(
		"%s %s %s，%.0f°C~%.0f°C。%s%s",
		city,
		day.WeekdayLabel,
		day.Condition,
		day.TempMin,
		day.TempMax,
		boolText(needsUmbrella, "记得带伞，", "不用带伞，"),
		boolText(needsSunscreen, "注意做好防晒。", "紫外线柔和很适合出门。"),
	)

	return &TravelButlerReport{
		City:             city,
		Date:             day.Date,
		WeekdayLabel:     day.WeekdayLabel,
		DaysAhead:        day.DaysAhead,
		Source:           source,
		Weather:          day,
		WeeklyPreview:    preview,
		NeedsUmbrella:    needsUmbrella,
		NeedsSunscreen:   needsSunscreen,
		UVLevel:          uvLevel,
		OutfitAdvice:     outfit,
		UmbrellaAdvice:   umbrellaAdvice,
		SunscreenAdvice:  sunscreenAdvice,
		TravelModeAdvice: modeAdvice,
		ButlerSummary:    summary,
		PackingChecklist: dedupeStrings(packing),
	}
}

func (s *Service) buildFallbackReport(city, dateStr, travelMode string, now time.Time) *TravelButlerReport {
	loc := chinaLocation()
	parsed, err := time.ParseInLocation("2006-01-02", dateStr, loc)
	if err != nil {
		parsed = now
		dateStr = now.Format("2006-01-02")
	}
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	daysAhead := int(math.Round(parsed.Sub(todayStart).Hours() / 24.0))
	day := DailyForecast{
		Date:         dateStr,
		WeekdayLabel: formatWeekdayLabel(parsed, daysAhead),
		DaysAhead:    daysAhead,
		WeatherCode:  2,
		Condition:    "多云（实时预报暂不可用）",
		Icon:         "partly-sunny",
		TempMin:      12,
		TempMax:      20,
		ApparentMin:  11,
		ApparentMax:  20,
		RainProb:     25,
		RainMm:       0,
		UVIndexMax:   4,
		WindSpeedKmh: 12,
	}
	return buildButlerFromForecast(city, "fallback", day, []DailyForecast{day}, travelMode)
}

func mapWmoCode(code int) (string, string) {
	switch code {
	case 0:
		return "晴朗", "sunny"
	case 1:
		return "大部晴朗", "sunny"
	case 2:
		return "多云", "partly-sunny"
	case 3:
		return "阴天", "cloudy"
	case 45, 48:
		return "有雾", "cloudy"
	case 51, 53, 55, 56, 57:
		return "毛毛细雨", "rainy"
	case 61, 63:
		return "小到中雨", "rainy"
	case 65, 66, 67:
		return "大雨", "rainy"
	case 71, 73, 75, 77, 85, 86:
		return "降雪", "snow"
	case 80, 81, 82:
		return "阵雨", "rainy"
	case 95, 96, 99:
		return "雷阵雨", "thunderstorm"
	default:
		return "多云", "partly-sunny"
	}
}

func isRainCode(code int) bool {
	return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95
}

func formatWeekdayLabel(t time.Time, daysAhead int) string {
	if t.IsZero() {
		return "出发日"
	}
	cnWeek := [...]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
	w := cnWeek[t.Weekday()]
	md := fmt.Sprintf("%d月%d日", int(t.Month()), t.Day())
	switch daysAhead {
	case 0:
		return fmt.Sprintf("今天 (%s · %s)", w, md)
	case 1:
		return fmt.Sprintf("明天 (%s · %s)", w, md)
	case 2:
		return fmt.Sprintf("后天 (%s · %s)", w, md)
	default:
		if daysAhead >= 6 && daysAhead <= 13 {
			return fmt.Sprintf("下%s (%s)", w, md)
		}
		return fmt.Sprintf("%s (%s)", w, md)
	}
}

func floatAt(arr []float64, idx int) float64 {
	if idx >= 0 && idx < len(arr) {
		return arr[idx]
	}
	return 0
}

func intAt(arr []int, idx int) int {
	if idx >= 0 && idx < len(arr) {
		return arr[idx]
	}
	return 0
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func boolText(cond bool, yes, no string) string {
	if cond {
		return yes
	}
	return no
}

func dedupeStrings(in []string) []string {
	seen := make(map[string]bool, len(in))
	out := make([]string, 0, len(in))
	for _, s := range in {
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
	}
	return out
}
