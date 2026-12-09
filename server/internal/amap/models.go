package amap

import (
	"math"
	"net/url"
	"regexp"
	"strings"
)

type ExternalLinks struct {
	XiaohongshuApp string `json:"xiaohongshuApp"`
	XiaohongshuWeb string `json:"xiaohongshuWeb"`
	DianpingApp    string `json:"dianpingApp"`
	DianpingWeb    string `json:"dianpingWeb"`
}

type PopularitySource struct {
	Platform string `json:"platform"` // "local" | "amap" | "dianping"
	Label    string `json:"label"`
	Count    int    `json:"count"`
}

type PopularityInfo struct {
	LocalCompletions int                `json:"localCompletions"`
	AmapHeat         int                `json:"amapHeat"`
	DianpingHeat     int                `json:"dianpingHeat"`
	TotalHeat        int                `json:"totalHeat"`
	DisplayText      string             `json:"displayText"`
	Sources          []PopularitySource `json:"sources"`
}

type Poi struct {
	ID                 string          `json:"id"`
	Name               string          `json:"name"`
	Category           string          `json:"category"` // "food" | "attraction"
	Badge              string          `json:"badge"`
	Rank               int             `json:"rank,omitempty"`
	Rating             float64         `json:"rating"`
	AvgPrice           int             `json:"avgPrice"`
	Address            string          `json:"address"`
	Tel                string          `json:"tel"`
	BusinessArea       string          `json:"businessArea"`
	Tags               []string        `json:"tags"`
	RawType            string          `json:"rawType,omitempty"`
	RawTypeCode        string          `json:"rawTypeCode,omitempty"`
	RawTag             string          `json:"rawTag,omitempty"`
	Signature          string          `json:"signature"`
	ImageURL           string          `json:"imageUrl"`
	Photos             []string        `json:"photos"`
	Lat                float64         `json:"lat"`
	Lng                float64         `json:"lng"`
	DistanceMeters     int             `json:"distanceMeters"`
	EstimatedWalkSteps int             `json:"estimatedWalkSteps"`
	Links              ExternalLinks   `json:"links"`
	Popularity         *PopularityInfo `json:"popularity,omitempty"`
}

type GeoLocation struct {
	Lat      float64 `json:"lat,omitempty"`
	Lng      float64 `json:"lng,omitempty"`
	City     string  `json:"city"`
	District string  `json:"district"`
	Address  string  `json:"address"`
	Source   string  `json:"source"`
}

type SearchResult struct {
	Source      string      `json:"source"` // "amap" | "osm" | "empty"
	Scope       string      `json:"scope"`
	Sort        string      `json:"sort"`
	Page        int         `json:"page"`
	TotalCount  int         `json:"totalCount"`
	HasMore     bool        `json:"hasMore"`
	Location    GeoLocation `json:"location"`
	Pois        []Poi       `json:"pois"`
	EmptyReason string      `json:"emptyReason,omitempty"`
	Hint        string      `json:"hint,omitempty"`
}

type WalkingSegment struct {
	DistanceMeters  int          `json:"distanceMeters"`
	DurationMinutes int          `json:"durationMinutes"`
	WalkSteps       int          `json:"walkSteps"`
	Polyline        [][2]float64 `json:"polyline,omitempty"`
	Source          string       `json:"source"`
}

type DrivingSegment struct {
	DistanceMeters   int          `json:"distanceMeters"`
	DurationMinutes  int          `json:"durationMinutes"`
	TollYuan         int          `json:"tollYuan"`
	TrafficLights    int          `json:"trafficLights"`
	TrafficStatus    string       `json:"trafficStatus"` // "畅通" | "缓行" | "拥堵" | "严重拥堵" | "未知"
	CongestionMeters int          `json:"congestionMeters"`
	TrafficAdvice    string       `json:"trafficAdvice"`
	Polyline         [][2]float64 `json:"polyline,omitempty"`
	Source           string       `json:"source"`
}

type TransitLegDetail struct {
	LineName      string       `json:"lineName"`
	LineColor     string       `json:"lineColor,omitempty"`
	Direction     string       `json:"direction,omitempty"`
	DepartureStop string       `json:"departureStop"`
	ArrivalStop   string       `json:"arrivalStop"`
	Entrance      string       `json:"entrance,omitempty"`
	Exit          string       `json:"exit,omitempty"`
	StopCount     int          `json:"stopCount"`
	RideMinutes   int          `json:"rideMinutes"`
	IsMetro       bool         `json:"isMetro"`
	Polyline      [][2]float64 `json:"polyline,omitempty"`
}

type TransitDetail struct {
	Mode          string             `json:"mode"` // "walk" | "subway" | "bus" | "taxi"
	Lines         []string           `json:"lines"`
	Legs          []TransitLegDetail `json:"legs"`
	WalkPolylines [][][2]float64     `json:"walkPolylines,omitempty"`
	RideMinutes   int                `json:"rideMinutes"`
	WalkMinutes   int                `json:"walkMinutes"`
	WalkMeters    int                `json:"walkMeters"`
	WalkSteps     int                `json:"walkSteps,omitempty"`
	TotalMinutes  int                `json:"totalMinutes"`
	HowToRide     string             `json:"howToRide"`
	Source        string             `json:"source,omitempty"`
}

func HaversineMeters(lat1, lng1, lat2, lng2 float64) int {
	const R = 6371000.0
	toRad := func(d float64) float64 { return d * math.Pi / 180.0 }
	dLat := toRad(lat2 - lat1)
	dLng := toRad(lng2 - lng1)
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(toRad(lat1))*math.Cos(toRad(lat2))*math.Sin(dLng/2)*math.Sin(dLng/2)
	return int(math.Round(R * 2 * math.Atan2(math.Sqrt(a), math.Sqrt(1-a))))
}

func MetersToSteps(meters int, strideCm int) int {
	if strideCm <= 0 {
		strideCm = 72
	}
	strideM := float64(strideCm) / 100.0
	if strideM < 0.45 {
		strideM = 0.45
	}
	if strideM > 1.10 {
		strideM = 1.10
	}
	return int(math.Round(float64(meters) / strideM))
}

func StepsToCalories(steps int) int {
	return int(math.Round(float64(steps) * 0.042))
}

func StepsToDistanceKm(steps int, strideCm int) float64 {
	if strideCm <= 0 {
		strideCm = 72
	}
	km := (float64(steps) * (float64(strideCm) / 100.0)) / 1000.0
	return math.Round(km*100) / 100
}

func EstimateVenueSteps(poiType, intensity string) int {
	base := 600.0
	switch poiType {
	case "attraction":
		base = 1600
	case "food":
		base = 280
	}
	factor := 1.0
	switch intensity {
	case "high":
		factor = 1.35
	case "balanced":
		factor = 1.1
	case "relaxed":
		factor = 0.85
	case "foodie":
		factor = 0.95
	}
	return int(math.Round(base * factor))
}

func BuildRealSearchImages(name, city, category string) []string {
	suffix1 := "景点 实景"
	suffix2 := "旅游 打卡"
	if category == "food" {
		suffix1 = "美食 招牌菜"
		suffix2 = "探店 环境"
	}
	q1 := url.QueryEscape(strings.TrimSpace(city + " " + name + " " + suffix1))
	q2 := url.QueryEscape(strings.TrimSpace(city + " " + name + " " + suffix2))
	return []string{
		"https://ts1.cn.mm.bing.net/th?q=" + q1 + "&w=800&h=500&c=7&rs=1&p=0",
		"https://cn.bing.com/th?q=" + q2 + "&w=800&h=500&c=7&rs=1&p=0",
	}
}

func BuildExternalLinks(name, city string) ExternalLinks {
	full := name
	if city != "" {
		full = city + " " + name
	}
	q := url.QueryEscape(full)
	sq := url.QueryEscape(name)
	return ExternalLinks{
		XiaohongshuApp: "xhsdiscover://search/result?keyword=" + q,
		XiaohongshuWeb: "https://www.xiaohongshu.com/search_result?keyword=" + q,
		DianpingApp:    "dianping://searchshoplist?keyword=" + sq,
		DianpingWeb:    "https://m.dianping.com/shoplist/search?keyword=" + sq,
	}
}

var citySuffixRe = regexp.MustCompile(`(特别行政区|自治州|地区|盟|市)$`)
var spotPunctRe = regexp.MustCompile(`[\s·\-_()（）【】\[\]「」]+`)

func NormalizeCity(city string) string {
	return strings.ToLower(citySuffixRe.ReplaceAllString(strings.TrimSpace(city), ""))
}

func NormalizeSpot(name string) string {
	return strings.ToLower(spotPunctRe.ReplaceAllString(strings.TrimSpace(name), ""))
}

func BuildPoiKey(city, name, fallbackID string) string {
	nc := NormalizeCity(city)
	nn := NormalizeSpot(name)
	if nc != "" && nn != "" {
		return nc + "::" + nn
	}
	if nn != "" {
		return "global::" + nn
	}
	return strings.TrimSpace(fallbackID)
}
