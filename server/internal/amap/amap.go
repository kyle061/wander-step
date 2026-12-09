package amap

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const amapBase = "https://restapi.amap.com/v3"

type Client struct {
	httpClient *http.Client
	pop        *PopularityService

	geoMu    sync.RWMutex
	geoCache map[string]cachedGeo
}

type cachedGeo struct {
	ts  time.Time
	val GeoLocation
}

func NewClient(pop *PopularityService) *Client {
	return &Client{
		httpClient: &http.Client{Timeout: 10 * time.Second},
		pop:        pop,
		geoCache:   make(map[string]cachedGeo),
	}
}

type strictRule struct {
	trigger         *regexp.Regexp
	category        string
	amapTypes       string
	allowedTypePref []string // Optional strict AMap typecode prefixes (e.g. "1401" for museum)
	matchRe         *regexp.Regexp
	excludeRe       *regexp.Regexp
	strictNameOrTyp bool // If true, requires name match OR exact allowedTypePref match
}

var strictKeywordRules = []strictRule{
	{
		trigger:   regexp.MustCompile(`(杭帮菜|杭州菜|浙菜)`),
		category:  "food",
		amapTypes: "050100|050105|050107|050108|050000",
		matchRe:   regexp.MustCompile(`(?i)(杭帮|杭州菜|浙菜|江浙|西湖|龙井|东坡|宋嫂|片儿川|知味观|楼外楼|外婆家|新白鹿|绿茶|杭儿风|老头儿油爆虾|江南|钱塘)`),
		excludeRe: regexp.MustCompile(`(?i)(川菜|湘菜|粤菜|东北菜|日料|日本料理|韩国|韩餐|西餐|披萨|汉堡|肯德基|麦当劳|星巴克|咖啡|奶茶|火锅|烧烤|烤肉)`),
	},
	{
		trigger:   regexp.MustCompile(`(川菜|四川菜|重庆菜|渝菜|巴蜀)`),
		category:  "food",
		amapTypes: "050102|050117|050100|050000",
		matchRe:   regexp.MustCompile(`(?i)(川菜|四川|重庆|川味|川渝|巴蜀|江湖菜|蜀|蓉|渝|水煮鱼|毛血旺|辣子鸡|回锅肉|麻婆豆腐|酸菜鱼|烤鱼|冷锅串串|冒菜|川香|川府|川味观)`),
		excludeRe: regexp.MustCompile(`(?i)(杭帮|浙菜|粤菜|日料|日本料理|韩餐|西餐|披萨|汉堡|咖啡|奶茶|甜品|烘焙)`),
	},
	{
		trigger:   regexp.MustCompile(`(湘菜|湖南菜)`),
		category:  "food",
		amapTypes: "050108|050100|050000",
		matchRe:   regexp.MustCompile(`(?i)(湘菜|湖南|湘味|长沙|剁椒|小炒肉|辣椒炒肉|湘|费大厨|炊烟|兰湘子)`),
		excludeRe: regexp.MustCompile(`(?i)(日料|西餐|披萨|汉堡|咖啡|奶茶|粤菜|杭帮)`),
	},
	{
		trigger:   regexp.MustCompile(`(粤菜|广东菜|潮汕|顺德|茶餐厅|早茶)`),
		category:  "food",
		amapTypes: "050103|050100|050000",
		matchRe:   regexp.MustCompile(`(?i)(粤菜|广东|广式|潮汕|顺德|港式|茶餐厅|早茶|点心|烧腊|煲仔|肠粉|点都德|陶陶居|蔡澜|炳胜)`),
		excludeRe: regexp.MustCompile(`(?i)(川菜|湘菜|日料|韩餐|东北菜)`),
	},
	{
		trigger:   regexp.MustCompile(`(本帮菜|上海菜)`),
		category:  "food",
		amapTypes: "050105|050100|050000",
		matchRe:   regexp.MustCompile(`(?i)(本帮|上海菜|沪菜|弄堂|老吉士|兰心|红烧肉|生煎|小笼|江浙)`),
		excludeRe: regexp.MustCompile(`(?i)(川菜|湘菜|日料|韩餐|西餐)`),
	},
	{
		trigger:   regexp.MustCompile(`(火锅|串串|涮肉|寿喜锅)`),
		category:  "food",
		amapTypes: "050117|050100|050000",
		matchRe:   regexp.MustCompile(`(?i)(火锅|涮肉|串串|毛肚|牛油|清汤锅|牛肉火锅|羊蝎子|寿喜锅|海底捞|巴奴|楠火锅|朱光玉|珮姐|左庭右院)`),
		excludeRe: regexp.MustCompile(`(?i)(咖啡|奶茶|烘焙|博物馆|公园)`),
	},
	{
		trigger:   regexp.MustCompile(`(?i)(咖啡|coffee|café|cafe)`),
		category:  "food",
		amapTypes: "050500|050501|050502|050503|050504",
		matchRe:   regexp.MustCompile(`(?i)(咖啡|coffee|café|cafe|星巴克|瑞幸|manner|seesaw|m stand|arabica|手冲|烘豆|espresso)`),
		excludeRe: regexp.MustCompile(`(?i)(火锅|烧烤|川菜|湘菜|粤菜|博物馆)`),
	},
	{
		trigger:   regexp.MustCompile(`(烧烤|烤肉|烤串)`),
		category:  "food",
		amapTypes: "050118|050119|050100|050000",
		matchRe:   regexp.MustCompile(`(?i)(烧烤|烤肉|烤串|撸串|烤鱼|炭火|烤羊|炙子|韩式烤肉)`),
		excludeRe: regexp.MustCompile(`(?i)(咖啡|奶茶|博物馆|公园)`),
	},
	{
		trigger:   regexp.MustCompile(`(日料|日本料理|寿司|拉面|居酒屋)`),
		category:  "food",
		amapTypes: "050202|050200|050000",
		matchRe:   regexp.MustCompile(`(?i)(日料|日本|寿司|刺身|拉面|居酒屋|寿喜烧|烧鸟|omakase|鳗鱼|定食)`),
		excludeRe: regexp.MustCompile(`(?i)(川菜|湘菜|火锅|烧烤)`),
	},
	{
		// ULTRA STRICT MUSEUM RULE: ONLY actual museums (博物馆 / 博物院), NO 展览馆/博览城/会议中心/文创店/餐厅/停车场!
		trigger:         regexp.MustCompile(`(博物馆|博物院)`),
		category:        "attraction",
		amapTypes:       "140100|140101|140102",
		allowedTypePref: []string{"1401"},
		matchRe:         regexp.MustCompile(`(?i)(博物馆|博物院)`),
		excludeRe:       regexp.MustCompile(`(?i)(展览馆|博览城|博览中心|会展|会议中心|美术馆|艺术馆|餐厅|饭店|火锅|咖啡|奶茶|茶室|文创|纪念品|书店|酒店|宾馆|商场|超市|停车场|售票|入口|出口|东门|西门|南门|北门|游客中心|地铁站|公交站|广场|宿舍|办公)`),
		strictNameOrTyp: true,
	},
	{
		trigger:   regexp.MustCompile(`(美术馆|艺术馆|展览馆|画廊)`),
		category:  "attraction",
		amapTypes: "140400|140200",
		matchRe:   regexp.MustCompile(`(?i)(美术馆|艺术馆|艺术中心|展览馆|画廊|当代艺术)`),
		excludeRe: regexp.MustCompile(`(?i)(餐厅|饭店|火锅|酒店|停车场|文创店)`),
	},
	{
		trigger:   regexp.MustCompile(`(公园|湿地|植物园|森林公园)`),
		category:  "attraction",
		amapTypes: "110101|110102|110103|110104|110105|110100",
		matchRe:   regexp.MustCompile(`(?i)(公园|湿地|植物园|园林|绿地|森林)`),
		excludeRe: regexp.MustCompile(`(?i)(餐厅|饭店|火锅|咖啡|酒店|停车场|入口|出口)`),
	},
	{
		trigger:   regexp.MustCompile(`(古镇|老街|古街|历史街区)`),
		category:  "attraction",
		amapTypes: "110200|110202|110203|110204|110100",
		matchRe:   regexp.MustCompile(`(?i)(古镇|老街|古街|历史街区|古村|水乡|坊|胡同)`),
		excludeRe: regexp.MustCompile(`(?i)(酒店|宾馆|超市|停车场)`),
	},
}

var (
	foodIntentRe  = regexp.MustCompile(`(?i)(必吃|美食|菜|餐厅|饭店|酒楼|火锅|烧烤|烤肉|烤鸭|咖啡|奶茶|茶馆|甜品|烘焙|蛋糕|面馆|小吃|早茶|夜宵|海鲜|日料|韩餐|西餐|面|粉|饺|粥|串串|冒菜|私房菜|老字号|酒家)`)
	spotIntentRe  = regexp.MustCompile(`(?i)(景点|景区|风景区|博物馆|博物院|美术馆|艺术馆|科技馆|纪念馆|公园|湿地|植物园|动物园|海洋馆|游乐园|乐园|古镇|古街|老街|寺|庙|塔|山|湖|江|海滩|城墙|遗址|故居|园林)`)
	noiseNameRe   = regexp.MustCompile(`(火车站|高铁站|动车站|客运站|汽车站|长途站|航站楼|机场|收费站|服务区|站前广场|东站|西站|南站|北站|地铁站|公交站|停车场|街道|社区|居委会|村委会|派出所|政府|法院|检察院|管理局|委员会|小学|中学|初中|高中|大学|学院|校区|幼儿园|学校|驾校|医院|诊所|药房|银行|支行|营业厅|小区|公寓|住宅|大厦|写字楼|办公楼|有限公司|实业|钢构|建材|制造|示范区|售楼处|加速器|科技园|产业园|工业园|物流园|集团|工厂|公司|大食堂|员工食堂|食堂|影城|电影院|KTV|网吧|洗浴|出口|入口|大门|售票处|洗手间|厕所|公厕)`)
	genericWordRe = regexp.MustCompile(`^(餐厅|饭店|美食|景点|公园|博物馆|咖啡)$`)
)

type keywordIntent struct {
	keyword         string
	category        string // "food" | "attraction" | "both"
	amapTypes       string
	allowedTypePref []string
	matchRe         *regexp.Regexp
	excludeRe       *regexp.Regexp
	strictNameOrTyp bool
}

func analyzeKeywordIntent(keyword string) *keywordIntent {
	kw := strings.TrimSpace(keyword)
	if kw == "" {
		return nil
	}
	for _, r := range strictKeywordRules {
		if r.trigger.MatchString(kw) {
			return &keywordIntent{
				keyword:         kw,
				category:        r.category,
				amapTypes:       r.amapTypes,
				allowedTypePref: r.allowedTypePref,
				matchRe:         r.matchRe,
				excludeRe:       r.excludeRe,
				strictNameOrTyp: r.strictNameOrTyp,
			}
		}
	}

	isFood := foodIntentRe.MatchString(kw)
	isSpot := spotIntentRe.MatchString(kw)

	fields := regexp.MustCompile(`[\s,，、/]+`).Split(kw, -1)
	var escaped []string
	for _, f := range fields {
		f = strings.TrimSpace(f)
		if f != "" {
			escaped = append(escaped, regexp.QuoteMeta(f))
		}
	}
	pattern := regexp.QuoteMeta(kw)
	if len(escaped) > 0 {
		pattern = strings.Join(escaped, "|")
	}
	tokenRe := regexp.MustCompile("(?i)(" + pattern + ")")

	if isFood && !isSpot {
		mRe := tokenRe
		if kw == "必吃榜" {
			mRe = regexp.MustCompile(`.`)
		}
		return &keywordIntent{
			keyword:   kw,
			category:  "food",
			amapTypes: "050000",
			matchRe:   mRe,
		}
	}
	if isSpot && !isFood {
		return &keywordIntent{
			keyword:   kw,
			category:  "attraction",
			amapTypes: "110100|110200|140100|140200|140400|140600",
			matchRe:   tokenRe,
		}
	}
	return &keywordIntent{
		keyword:  kw,
		category: "both",
		matchRe:  tokenRe,
	}
}

func isValidPoiName(name, category string) bool {
	if len([]rune(name)) < 2 {
		return false
	}
	if genericWordRe.MatchString(name) {
		return false
	}
	if noiseNameRe.MatchString(name) {
		return false
	}
	if category == "attraction" && regexp.MustCompile(`(火车|高铁|地铁|轻轨|客运|公交|机场|车站)`).MatchString(name) {
		return false
	}
	return true
}

func filterStrictlyByIntent(pois []Poi, intent *keywordIntent) []Poi {
	if intent == nil {
		return pois
	}
	out := make([]Poi, 0, len(pois))
	for _, p := range pois {
		if intent.category != "both" && p.Category != intent.category {
			continue
		}
		if intent.keyword == "必吃榜" {
			if p.Category == "food" {
				out = append(out, p)
			}
			continue
		}

		// Ultra-strict mode (e.g. 博物馆): must match museum in name OR exact museum typecode, AND never match excluded terms!
		if intent.strictNameOrTyp {
			if intent.excludeRe != nil && intent.excludeRe.MatchString(p.Name) {
				continue
			}
			nameMatched := intent.matchRe.MatchString(p.Name)
			typeMatched := false
			for _, pref := range intent.allowedTypePref {
				if strings.HasPrefix(p.RawTypeCode, pref) {
					typeMatched = true
					break
				}
			}
			// Require name to clearly contain 博物馆/博物院, OR AMap typecode=1401xx AND rawType contains 博物馆 (not 展览馆)
			if !nameMatched && !(typeMatched && intent.matchRe.MatchString(p.RawType)) {
				continue
			}
			// Also reject sub-facilities like "XX博物馆停车场" or "XX博物馆餐厅"
			if intent.excludeRe != nil && intent.excludeRe.MatchString(p.RawType) && !nameMatched {
				continue
			}
			out = append(out, p)
			continue
		}

		haystack := strings.Join(append([]string{p.Name, p.RawType, p.RawTag, p.Signature, p.Badge}, p.Tags...), " ")
		if intent.excludeRe != nil && intent.excludeRe.MatchString(haystack) && !intent.matchRe.MatchString(p.Name) {
			continue
		}
		if intent.matchRe.MatchString(haystack) {
			out = append(out, p)
		}
	}
	return out
}

// FlexString handles AMap's quirk where empty fields are returned as `[]` instead of `""`.
type FlexString string

func (fs *FlexString) UnmarshalJSON(b []byte) error {
	s := strings.TrimSpace(string(b))
	if s == "" || s == "null" || s == "[]" || s == "{}" {
		*fs = ""
		return nil
	}
	var str string
	if err := json.Unmarshal(b, &str); err == nil {
		*fs = FlexString(str)
		return nil
	}
	var arr []string
	if err := json.Unmarshal(b, &arr); err == nil {
		*fs = FlexString(strings.Join(arr, ";"))
		return nil
	}
	*fs = ""
	return nil
}

type amapRawPoi struct {
	ID           FlexString `json:"id"`
	Name         FlexString `json:"name"`
	Type         FlexString `json:"type"`
	TypeCode     FlexString `json:"typecode"`
	Address      FlexString `json:"address"`
	Location     FlexString `json:"location"`
	Tel          FlexString `json:"tel"`
	CityName     FlexString `json:"cityname"`
	PName        FlexString `json:"pname"`
	AdName       FlexString `json:"adname"`
	BusinessArea FlexString `json:"business_area"`
	Distance     FlexString `json:"distance"`
	Tag          FlexString `json:"tag"`
	BizExt       struct {
		Rating FlexString `json:"rating"`
		Cost   FlexString `json:"cost"`
	} `json:"biz_ext"`
	Photos []struct {
		URL FlexString `json:"url"`
	} `json:"photos"`
}

type amapPlaceResp struct {
	Status   FlexString   `json:"status"`
	Info     FlexString   `json:"info"`
	InfoCode FlexString   `json:"infocode"`
	Count    FlexString   `json:"count"`
	Pois     []amapRawPoi `json:"pois"`
}

func (c *Client) mapRawPoi(p amapRawPoi, originLat, originLng float64, category string, strideCm int, city string) (Poi, bool) {
	locParts := strings.Split(string(p.Location), ",")
	if len(locParts) != 2 {
		return Poi{}, false
	}
	pLng, err1 := strconv.ParseFloat(locParts[0], 64)
	pLat, err2 := strconv.ParseFloat(locParts[1], 64)
	if err1 != nil || err2 != nil {
		return Poi{}, false
	}
	name := strings.TrimSpace(string(p.Name))
	if !isValidPoiName(name, category) {
		return Poi{}, false
	}

	rating, err := strconv.ParseFloat(string(p.BizExt.Rating), 64)
	if err != nil || rating <= 0 {
		if category == "food" {
			rating = 4.6
		} else {
			rating = 4.7
		}
	}
	rating = math.Round(rating*10) / 10

	costF, _ := strconv.ParseFloat(string(p.BizExt.Cost), 64)
	cost := int(math.Round(costF))
	if cost == 0 && category == "food" {
		cost = 68
	}

	rawType := string(p.Type)
	var tags []string
	for _, part := range strings.Split(rawType, ";") {
		part = strings.TrimSpace(part)
		if part != "" {
			tags = append(tags, part)
		}
	}
	if len(tags) > 2 {
		tags = tags[len(tags)-2:]
	}
	if len(tags) == 0 {
		if category == "food" {
			tags = []string{"口碑美食"}
		} else {
			tags = []string{"人气景点"}
		}
	}

	var photos []string
	for _, ph := range p.Photos {
		u := strings.TrimSpace(string(ph.URL))
		if u != "" {
			u = strings.Replace(u, "http://", "https://", 1)
			photos = append(photos, u)
		}
	}
	if len(photos) == 0 {
		photos = BuildRealSearchImages(name, city, category)
	}

	dist, _ := strconv.Atoi(string(p.Distance))
	if dist <= 0 {
		dist = HaversineMeters(originLat, originLng, pLat, pLng)
	}
	walkMeters := int(math.Round(float64(dist) * 1.25))

	addr := strings.TrimSpace(string(p.Address))
	if addr == "" {
		addr = strings.TrimSpace(string(p.AdName)) + "附近"
	}
	sig := strings.Join(tags, " · ")
	if rawTag := strings.TrimSpace(string(p.Tag)); rawTag != "" {
		parts := strings.Split(rawTag, ",")
		if len(parts) > 4 {
			parts = parts[:4]
		}
		sig = strings.Join(parts, "、")
	}

	badge := "附近好去处"
	if category == "food" {
		if rating >= 4.6 {
			badge = "高分必吃"
		} else {
			badge = "附近美食"
		}
	} else if rating >= 4.6 {
		badge = "热门景点"
	}

	return Poi{
		ID:                 "amap-" + string(p.ID),
		Name:               name,
		Category:           category,
		Badge:              badge,
		Rating:             rating,
		AvgPrice:           cost,
		Address:            addr,
		Tel:                string(p.Tel),
		BusinessArea:       string(p.BusinessArea),
		Tags:               tags,
		RawType:            rawType,
		RawTypeCode:        string(p.TypeCode),
		RawTag:             string(p.Tag),
		Signature:          sig,
		ImageURL:           photos[0],
		Photos:             photos,
		Lat:                pLat,
		Lng:                pLng,
		DistanceMeters:     dist,
		EstimatedWalkSteps: MetersToSteps(walkMeters, strideCm),
		Links:              BuildExternalLinks(name, city),
	}, true
}

func (c *Client) fetchAmapPlace(ctx context.Context, endpoint string, q url.Values, originLat, originLng float64, category string, strideCm int, city string) ([]Poi, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, amapBase+endpoint+"?"+q.Encode(), nil)
	if err != nil {
		return nil, 0, err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()

	var parsed amapPlaceResp
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, 0, err
	}
	if string(parsed.Status) != "1" {
		return nil, 0, fmt.Errorf("高德 API 错误: %s (%s)", string(parsed.Info), string(parsed.InfoCode))
	}

	totalCount, _ := strconv.Atoi(string(parsed.Count))
	out := make([]Poi, 0, len(parsed.Pois))
	for _, raw := range parsed.Pois {
		if poi, ok := c.mapRawPoi(raw, originLat, originLng, category, strideCm, city); ok {
			out = append(out, poi)
		}
	}
	return out, totalCount, nil
}

func (c *Client) fetchAmapAround(ctx context.Context, lat, lng float64, amapKey, types, keywords string, radius int, category string, strideCm int, city string, page, offset int) ([]Poi, int, error) {
	q := url.Values{
		"key":        {amapKey},
		"location":   {fmt.Sprintf("%.6f,%.6f", lng, lat)},
		"types":      {types},
		"radius":     {strconv.Itoa(radius)},
		"sortrule":   {"weight"},
		"offset":     {strconv.Itoa(offset)},
		"page":       {strconv.Itoa(page)},
		"extensions": {"all"},
	}
	if keywords != "" {
		q.Set("keywords", keywords)
	}
	return c.fetchAmapPlace(ctx, "/place/around", q, lat, lng, category, strideCm, city)
}

func (c *Client) fetchAmapText(ctx context.Context, city, amapKey, types, keywords string, originLat, originLng float64, category string, strideCm int, page, offset int) ([]Poi, int, error) {
	q := url.Values{
		"key":        {amapKey},
		"types":      {types},
		"city":       {city},
		"citylimit":  {"true"},
		"offset":     {strconv.Itoa(offset)},
		"page":       {strconv.Itoa(page)},
		"extensions": {"all"},
	}
	// IMPORTANT: In AMap /v3/place/text, spaces in keywords act as logical AND.
	// Only pass keywords when explicitly searching; otherwise rely on `types` so whole-city search returns all real attractions & restaurants!
	if strings.TrimSpace(keywords) != "" {
		q.Set("keywords", strings.TrimSpace(keywords))
	}
	if city == "" {
		q.Set("citylimit", "false")
	}
	return c.fetchAmapPlace(ctx, "/place/text", q, originLat, originLng, category, strideCm, city)
}

// wgs84ToGcj02 converts standard phone GPS (WGS-84) to China AMap coordinates (GCJ-02)
// so reverse geocoding and nearby search are accurate to the street instead of off by 300-700m.
func wgs84ToGcj02(lat, lng float64) (float64, float64) {
	if lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271 {
		return lat, lng
	}
	const (
		a  = 6378245.0
		ee = 0.00669342162296594323
	)
	x := lng - 105.0
	y := lat - 35.0
	dLat := -100.0 + 2.0*x + 3.0*y + 0.2*y*y + 0.1*x*y + 0.2*math.Sqrt(math.Abs(x))
	dLat += (20.0*math.Sin(6.0*x*math.Pi) + 20.0*math.Sin(2.0*x*math.Pi)) * 2.0 / 3.0
	dLat += (20.0*math.Sin(y*math.Pi) + 40.0*math.Sin(y/3.0*math.Pi)) * 2.0 / 3.0
	dLat += (160.0*math.Sin(y/12.0*math.Pi) + 320.0*math.Sin(y*math.Pi/30.0)) * 2.0 / 3.0

	dLng := 300.0 + x + 2.0*y + 0.1*x*x + 0.1*x*y + 0.1*math.Sqrt(math.Abs(x))
	dLng += (20.0*math.Sin(6.0*x*math.Pi) + 20.0*math.Sin(2.0*x*math.Pi)) * 2.0 / 3.0
	dLng += (20.0*math.Sin(x*math.Pi) + 40.0*math.Sin(x/3.0*math.Pi)) * 2.0 / 3.0
	dLng += (150.0*math.Sin(x/12.0*math.Pi) + 300.0*math.Sin(x/30.0*math.Pi)) * 2.0 / 3.0

	radLat := lat / 180.0 * math.Pi
	magic := math.Sin(radLat)
	magic = 1.0 - ee*magic*magic
	sqrtMagic := math.Sqrt(magic)
	dLat = (dLat * 180.0) / ((a * (1.0 - ee)) / (magic * sqrtMagic) * math.Pi)
	dLng = (dLng * 180.0) / (a / sqrtMagic * math.Cos(radLat) * math.Pi)
	return lat + dLat, lng + dLng
}

func (c *Client) ReverseGeocode(ctx context.Context, lat, lng float64, amapKey string) GeoLocation {
	gcjLat, gcjLng := wgs84ToGcj02(lat, lng)
	gridKey := fmt.Sprintf("%t:%.2f,%.2f", amapKey != "", gcjLat, gcjLng)
	c.geoMu.RLock()
	if hit, ok := c.geoCache[gridKey]; ok && time.Since(hit.ts) < 30*time.Minute {
		c.geoMu.RUnlock()
		return hit.val
	}
	c.geoMu.RUnlock()

	if amapKey != "" {
		q := url.Values{
			"key":        {amapKey},
			"location":   {fmt.Sprintf("%.6f,%.6f", gcjLng, gcjLat)},
			"extensions": {"base"},
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, amapBase+"/geocode/regeo?"+q.Encode(), nil)
		if err == nil {
			if resp, err := c.httpClient.Do(req); err == nil {
				defer resp.Body.Close()
				var data struct {
					Status    FlexString `json:"status"`
					Regeocode struct {
						FormattedAddress FlexString `json:"formatted_address"`
						AddressComponent struct {
							Province FlexString `json:"province"`
							City     FlexString `json:"city"`
							District FlexString `json:"district"`
						} `json:"addressComponent"`
					} `json:"regeocode"`
				}
				if json.NewDecoder(resp.Body).Decode(&data) == nil && string(data.Status) == "1" {
					city := string(data.Regeocode.AddressComponent.City)
					if city == "" {
						city = string(data.Regeocode.AddressComponent.Province)
					}
					if city == "" {
						city = "未知城市"
					}
					val := GeoLocation{
						Lat:      lat,
						Lng:      lng,
						City:     city,
						District: string(data.Regeocode.AddressComponent.District),
						Address:  string(data.Regeocode.FormattedAddress),
						Source:   "amap",
					}
					c.geoMu.Lock()
					c.geoCache[gridKey] = cachedGeo{ts: time.Now(), val: val}
					c.geoMu.Unlock()
					return val
				}
			}
		}
	}

	// OpenStreetMap Nominatim reverse-geocode fallback when AMap is unavailable
	osmURL := fmt.Sprintf("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=%.6f&lon=%.6f&accept-language=zh-CN", lat, lng)
	rCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	if req, err := http.NewRequestWithContext(rCtx, http.MethodGet, osmURL, nil); err == nil {
		req.Header.Set("User-Agent", "WanderStepApp/2.0")
		if resp, err := c.httpClient.Do(req); err == nil {
			defer resp.Body.Close()
			var osmData struct {
				DisplayName string `json:"display_name"`
				Address     struct {
					City         string `json:"city"`
					Town         string `json:"town"`
					County       string `json:"county"`
					State        string `json:"state"`
					Suburb       string `json:"suburb"`
					District     string `json:"district"`
					CityDistrict string `json:"city_district"`
				} `json:"address"`
			}
			if json.NewDecoder(resp.Body).Decode(&osmData) == nil {
				city := firstNonEmpty(osmData.Address.City, osmData.Address.Town, osmData.Address.County, osmData.Address.State)
				if city != "" {
					val := GeoLocation{
						Lat:      lat,
						Lng:      lng,
						City:     city,
						District: firstNonEmpty(osmData.Address.Suburb, osmData.Address.District, osmData.Address.CityDistrict),
						Address:  firstNonEmpty(osmData.DisplayName, city),
						Source:   "osm",
					}
					c.geoMu.Lock()
					c.geoCache[gridKey] = cachedGeo{ts: time.Now(), val: val}
					c.geoMu.Unlock()
					return val
				}
			}
		}
	}

	return GeoLocation{
		Lat:     lat,
		Lng:     lng,
		City:    "当前位置",
		Address: fmt.Sprintf("纬度 %.4f, 经度 %.4f", lat, lng),
		Source:  "gps",
	}
}

func (c *Client) GeocodeDestination(ctx context.Context, query, amapKey string) (GeoLocation, error) {
	qStr := strings.TrimSpace(query)
	if qStr == "" {
		return GeoLocation{}, fmt.Errorf("请输入目的地或城市名称")
	}

	if amapKey != "" {
		q := url.Values{
			"key":        {amapKey},
			"keywords":   {qStr},
			"offset":     {"3"},
			"page":       {"1"},
			"extensions": {"base"},
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, amapBase+"/place/text?"+q.Encode(), nil)
		if err == nil {
			if resp, err := c.httpClient.Do(req); err == nil {
				defer resp.Body.Close()
				var parsed amapPlaceResp
				if json.NewDecoder(resp.Body).Decode(&parsed) == nil && string(parsed.Status) == "1" {
					for _, p := range parsed.Pois {
						parts := strings.Split(string(p.Location), ",")
						if len(parts) == 2 {
							lng, e1 := strconv.ParseFloat(parts[0], 64)
							lat, e2 := strconv.ParseFloat(parts[1], 64)
							if e1 == nil && e2 == nil {
								city := string(p.CityName)
								if city == "" {
									city = string(p.PName)
								}
								if city == "" {
									city = qStr
								}
								return GeoLocation{
									Lat:      lat,
									Lng:      lng,
									City:     city,
									District: string(p.AdName),
									Address:  string(p.Name),
									Source:   "amap",
								}, nil
							}
						}
					}
				}
			}
		}
	}

	// OpenStreetMap Nominatim fallback
	osmURL := "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=cn&limit=1&accept-language=zh-CN&addressdetails=1&q=" + url.QueryEscape(qStr)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, osmURL, nil)
	if err != nil {
		return GeoLocation{}, err
	}
	req.Header.Set("User-Agent", "WanderStepApp/2.0")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return GeoLocation{}, fmt.Errorf("目的地解析失败: %w", err)
	}
	defer resp.Body.Close()
	var list []struct {
		Lat     string `json:"lat"`
		Lon     string `json:"lon"`
		Name    string `json:"name"`
		Address struct {
			City         string `json:"city"`
			Town         string `json:"town"`
			County       string `json:"county"`
			State        string `json:"state"`
			Suburb       string `json:"suburb"`
			District     string `json:"district"`
			CityDistrict string `json:"city_district"`
		} `json:"address"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&list); err != nil || len(list) == 0 {
		return GeoLocation{}, fmt.Errorf("未找到目的地「%s」，请换个更明确的地名试试", qStr)
	}
	item := list[0]
	lat, _ := strconv.ParseFloat(item.Lat, 64)
	lng, _ := strconv.ParseFloat(item.Lon, 64)
	city := firstNonEmpty(item.Address.City, item.Address.Town, item.Address.County, item.Address.State, item.Name, qStr)
	district := firstNonEmpty(item.Address.Suburb, item.Address.District, item.Address.CityDistrict)
	return GeoLocation{
		Lat:      lat,
		Lng:      lng,
		City:     city,
		District: district,
		Address:  firstNonEmpty(item.Name, qStr),
		Source:   "osm",
	}, nil
}

type SearchParams struct {
	Lat      float64
	Lng      float64
	Radius   int
	Keyword  string
	Scope    string // "nearby" | "city"
	City     string
	Sort     string // "default" | "rating" | "popular"
	Page     int
	PageSize int
	StrideCm int
	AmapKey  string
}

// SearchPois fetches comprehensive full-city or nearby POIs via AMap with strict intent filtering,
// multi-page concurrent fetching (up to 50 POIs per app page, 200+ across pages), and multi-platform popularity sorting!
func (c *Client) SearchPois(ctx context.Context, p SearchParams) SearchResult {
	if p.Radius <= 0 {
		p.Radius = 5000
	}
	if p.StrideCm <= 0 {
		p.StrideCm = 72
	}
	if p.Page < 1 {
		p.Page = 1
	}
	if p.Scope != "city" {
		p.Scope = "nearby"
	}
	if p.Sort != "rating" && p.Sort != "popular" {
		p.Sort = "default"
	}

	var geo GeoLocation
	// In nearby mode, ALWAYS run ReverseGeocode so the exact real-time district (e.g. 萧山区) and street are returned!
	if p.Scope == "city" && p.City != "" && p.City != "当前位置" {
		geo = GeoLocation{Lat: p.Lat, Lng: p.Lng, City: p.City, Address: p.City, Source: "cached"}
	} else {
		geo = c.ReverseGeocode(ctx, p.Lat, p.Lng, p.AmapKey)
	}
	effectiveCity := p.City
	if p.Scope == "nearby" || effectiveCity == "" || effectiveCity == "当前位置" {
		if geo.City != "" && geo.City != "当前位置" {
			effectiveCity = geo.City
		}
	}

	kw := strings.TrimSpace(p.Keyword)
	intent := analyzeKeywordIntent(kw)

	// If AMap Key is genuinely NOT configured, return clear message ONLY in that case!
	if strings.TrimSpace(p.AmapKey) == "" {
		return SearchResult{
			Source:      "empty",
			Scope:       p.Scope,
			Sort:        p.Sort,
			Page:        p.Page,
			HasMore:     false,
			Location:    geo,
			Pois:        []Poi{},
			EmptyReason: "后台尚未配置高德地图 Web 服务 Key，请在管理后台配置后再搜索。",
			Hint:        "后台尚未配置高德地图 Web 服务 Key。",
		}
	}

	// Fetch 2 consecutive AMap pages of 25 items each concurrently per app page -> 50 items per load!
	// This makes whole-city search (e.g., 杭州市 博物馆) return ALL museums across Hangzhou cleanly!
	amapPageA := (p.Page-1)*2 + 1
	amapPageB := amapPageA + 1

	type fetchJob struct {
		types    string
		keywords string
		category string
		page     int
		useText  bool
	}

	var jobs []fetchJob
	useText := p.Scope == "city"

	if kw != "" && intent != nil {
		switch intent.category {
		case "food":
			t := firstNonEmpty(intent.amapTypes, "050000")
			jobs = append(jobs,
				fetchJob{types: t, keywords: kw, category: "food", page: amapPageA, useText: useText},
				fetchJob{types: t, keywords: kw, category: "food", page: amapPageB, useText: useText},
			)
		case "attraction":
			t := firstNonEmpty(intent.amapTypes, "110100|110200|140100|140200|140400|140600")
			jobs = append(jobs,
				fetchJob{types: t, keywords: kw, category: "attraction", page: amapPageA, useText: useText},
				fetchJob{types: t, keywords: kw, category: "attraction", page: amapPageB, useText: useText},
			)
		default:
			jobs = append(jobs,
				fetchJob{types: "050000", keywords: kw, category: "food", page: amapPageA, useText: useText},
				fetchJob{types: "110100|110200|140100|140200|140400", keywords: kw, category: "attraction", page: amapPageA, useText: useText},
			)
		}
	} else if useText {
		// Whole-city mode: pass empty keywords with exact AMap types so AMap returns ALL real 5A/4A scenic spots,
		// parks, museums, and top-rated restaurants across the entire city (spaces in keywords act as AND and yield 0!)
		jobs = append(jobs,
			fetchJob{types: "110200|110100|140100", keywords: "", category: "attraction", page: amapPageA, useText: true},
			fetchJob{types: "050000", keywords: "", category: "food", page: amapPageA, useText: true},
			fetchJob{types: "110200|110100|140100", keywords: "", category: "attraction", page: amapPageB, useText: true},
			fetchJob{types: "050000", keywords: "", category: "food", page: amapPageB, useText: true},
		)
	} else {
		jobs = append(jobs,
			fetchJob{types: "110100|110200|140100", keywords: "", category: "attraction", page: amapPageA, useText: false},
			fetchJob{types: "050000", keywords: "", category: "food", page: amapPageA, useText: false},
		)
	}

	type jobRes struct {
		pois  []Poi
		total int
		err   error
	}
	results := make([]jobRes, len(jobs))
	var wg sync.WaitGroup
	for i, j := range jobs {
		wg.Add(1)
		go func(idx int, jb fetchJob) {
			defer wg.Done()
			var list []Poi
			var total int
			var err error
			if jb.useText {
				list, total, err = c.fetchAmapText(ctx, effectiveCity, p.AmapKey, jb.types, jb.keywords, p.Lat, p.Lng, jb.category, p.StrideCm, jb.page, 25)
			} else {
				list, total, err = c.fetchAmapAround(ctx, p.Lat, p.Lng, p.AmapKey, jb.types, jb.keywords, p.Radius, jb.category, p.StrideCm, effectiveCity, jb.page, 25)
			}
			results[idx] = jobRes{pois: list, total: total, err: err}
		}(i, j)
	}
	wg.Wait()

	var combined []Poi
	maxTotal := 0
	rawFetchedCount := 0
	var firstErr error
	for _, r := range results {
		if r.err != nil && firstErr == nil {
			firstErr = r.err
		}
		if r.total > maxTotal {
			maxTotal = r.total
		}
		rawFetchedCount += len(r.pois)
		combined = append(combined, r.pois...)
	}

	// Strictly filter by keyword intent — ZERO unrelated leakage!
	if intent != nil {
		combined = filterStrictlyByIntent(combined, intent)
	}

	// Deduplicate by normalized name + ID
	combined = dedupePois(combined)

	// Attach multi-platform aggregated popularity (PostgreSQL local completions + AMap + Dianping)
	if c.pop != nil {
		combined = c.pop.AttachPopularity(ctx, combined, effectiveCity)
	}

	// Apply requested sort & badges
	ranked := sortAndBadgePois(combined, p.Sort, (p.Page-1)*40)

	// Compute accurate hasMore from AMap total count
	hasMore := false
	if len(ranked) > 0 && p.Page < 8 {
		if maxTotal > amapPageB*25 {
			hasMore = true
		} else if !useText && rawFetchedCount >= 18 {
			hasMore = true
		}
	}

	emptyReason := ""
	if len(ranked) == 0 {
		if firstErr != nil {
			emptyReason = fmt.Sprintf("高德检索暂时异常（%s），请稍后重试。", firstErr.Error())
		} else if kw != "" {
			if p.Scope == "city" {
				emptyReason = fmt.Sprintf("在%s暂未找到符合「%s」条件的地点", effectiveCity, kw)
			} else {
				emptyReason = fmt.Sprintf("当前附近暂未找到符合「%s」条件的地点，可切换「看全城」搜索整个%s", kw, effectiveCity)
			}
		} else {
			emptyReason = fmt.Sprintf("当前区域暂未找到推荐地点")
		}
	}

	geo.City = effectiveCity
	return SearchResult{
		Source:      "amap",
		Scope:       p.Scope,
		Sort:        p.Sort,
		Page:        p.Page,
		TotalCount:  maxTotal,
		HasMore:     hasMore,
		Location:    geo,
		Pois:        ranked,
		EmptyReason: emptyReason,
	}
}

// FetchNearbyAroundPoi fetches real nearby attractions (<=3km) and nearby scenic areas (<=8km) around a specific POI.
func (c *Client) FetchNearbyAroundPoi(ctx context.Context, lat, lng float64, excludeName, city, amapKey string, strideCm int) (nearbyAttractions []Poi, nearbyScenicAreas []Poi) {
	if amapKey == "" || (lat == 0 && lng == 0) {
		return nil, nil
	}
	normExclude := NormalizeSpot(excludeName)

	var wg sync.WaitGroup
	var rawSpots, rawScenic []Poi
	wg.Add(2)
	go func() {
		defer wg.Done()
		list, _, _ := c.fetchAmapAround(ctx, lat, lng, amapKey, "110100|110200|140100|140400", "", 3000, "attraction", strideCm, city, 1, 12)
		rawSpots = list
	}()
	go func() {
		defer wg.Done()
		list, _, _ := c.fetchAmapAround(ctx, lat, lng, amapKey, "110200|110202|110203|110101|110105", "景区|风景区|公园|古镇", 8000, "attraction", strideCm, city, 1, 12)
		rawScenic = list
	}()
	wg.Wait()

	seenAttr := map[string]bool{normExclude: true}
	for _, p := range rawSpots {
		nn := NormalizeSpot(p.Name)
		if nn == "" || seenAttr[nn] || strings.Contains(nn, normExclude) || (len(nn) >= 3 && strings.Contains(normExclude, nn)) {
			continue
		}
		seenAttr[nn] = true
		nearbyAttractions = append(nearbyAttractions, p)
		if len(nearbyAttractions) >= 6 {
			break
		}
	}

	seenScenic := map[string]bool{normExclude: true}
	for _, p := range rawScenic {
		nn := NormalizeSpot(p.Name)
		if nn == "" || seenScenic[nn] || strings.Contains(nn, normExclude) || (len(nn) >= 3 && strings.Contains(normExclude, nn)) {
			continue
		}
		seenScenic[nn] = true
		nearbyScenicAreas = append(nearbyScenicAreas, p)
		if len(nearbyScenicAreas) >= 6 {
			break
		}
	}

	if c.pop != nil {
		if len(nearbyAttractions) > 0 {
			nearbyAttractions = c.pop.AttachPopularity(ctx, nearbyAttractions, city)
		}
		if len(nearbyScenicAreas) > 0 {
			nearbyScenicAreas = c.pop.AttachPopularity(ctx, nearbyScenicAreas, city)
		}
	}
	return nearbyAttractions, nearbyScenicAreas
}

func dedupePois(pois []Poi) []Poi {
	seenName := make(map[string]bool, len(pois))
	seenID := make(map[string]bool, len(pois))
	out := make([]Poi, 0, len(pois))
	for _, p := range pois {
		nn := NormalizeSpot(p.Name)
		if nn == "" || seenName[nn] || seenID[p.ID] {
			continue
		}
		seenName[nn] = true
		seenID[p.ID] = true
		out = append(out, p)
	}
	return out
}

func popularityScore(p Poi) int {
	if p.Popularity == nil {
		return 0
	}
	// Boost local completions slightly so user check-ins visibly lift spots while remaining summed with AMap & Dianping
	return p.Popularity.TotalHeat + p.Popularity.LocalCompletions*25
}

func sortAndBadgePois(pois []Poi, sortBy string, rankOffset int) []Poi {
	if len(pois) == 0 {
		return []Poi{}
	}

	if sortBy == "rating" {
		sort.SliceStable(pois, func(i, j int) bool {
			if pois[i].Rating != pois[j].Rating {
				return pois[i].Rating > pois[j].Rating
			}
			if popularityScore(pois[i]) != popularityScore(pois[j]) {
				return popularityScore(pois[i]) > popularityScore(pois[j])
			}
			return pois[i].DistanceMeters < pois[j].DistanceMeters
		})
		for i := range pois {
			r := rankOffset + i + 1
			pois[i].Rank = r
			if r <= 10 {
				pois[i].Badge = fmt.Sprintf("⭐ 高分 TOP %d", r)
			}
		}
		return pois
	}

	if sortBy == "popular" {
		sort.SliceStable(pois, func(i, j int) bool {
			pi, pj := popularityScore(pois[i]), popularityScore(pois[j])
			if pi != pj {
				return pi > pj
			}
			if pois[i].Rating != pois[j].Rating {
				return pois[i].Rating > pois[j].Rating
			}
			return pois[i].DistanceMeters < pois[j].DistanceMeters
		})
		for i := range pois {
			r := rankOffset + i + 1
			pois[i].Rank = r
			if r <= 10 {
				pois[i].Badge = fmt.Sprintf("🔥 人气 TOP %d", r)
			}
		}
		return pois
	}

	// Default balanced interleaving of top spots & top foods
	var spots, foods []Poi
	for _, p := range pois {
		if p.Category == "food" {
			foods = append(foods, p)
		} else {
			spots = append(spots, p)
		}
	}
	sort.SliceStable(spots, func(i, j int) bool {
		if spots[i].Rating != spots[j].Rating {
			return spots[i].Rating > spots[j].Rating
		}
		return popularityScore(spots[i]) > popularityScore(spots[j])
	})
	sort.SliceStable(foods, func(i, j int) bool {
		if foods[i].Rating != foods[j].Rating {
			return foods[i].Rating > foods[j].Rating
		}
		return popularityScore(foods[i]) > popularityScore(foods[j])
	})

	base := rankOffset / 2
	for i := range spots {
		r := base + i + 1
		spots[i].Rank = r
		if r <= 10 {
			spots[i].Badge = fmt.Sprintf("🏆 景点 TOP %d", r)
		} else {
			spots[i].Badge = "热门景点"
		}
	}
	for i := range foods {
		r := base + i + 1
		foods[i].Rank = r
		if r <= 10 {
			foods[i].Badge = fmt.Sprintf("🍜 必吃 TOP %d", r)
		} else {
			foods[i].Badge = "人气美食"
		}
	}

	merged := make([]Poi, 0, len(spots)+len(foods))
	maxLen := len(spots)
	if len(foods) > maxLen {
		maxLen = len(foods)
	}
	for i := 0; i < maxLen; i++ {
		if i < len(spots) {
			merged = append(merged, spots[i])
		}
		if i < len(foods) {
			merged = append(merged, foods[i])
		}
	}
	return merged
}

var metroLineNumRe = regexp.MustCompile(`(\d+)\s*号线`)

// ResolveTransitLineColor returns the authentic line color for Chinese metro lines
// (matching Hangzhou & major city metro standards) or distinct bus/BRT colors.
func ResolveTransitLineColor(lineName string, isMetro bool) string {
	if !isMetro {
		if strings.Contains(lineName, "快速公交") || strings.Contains(strings.ToUpper(lineName), "BRT") {
			return "#0EA5E9"
		}
		return "#2563EB"
	}
	if m := metroLineNumRe.FindStringSubmatch(lineName); len(m) >= 2 {
		switch m[1] {
		case "1":
			return "#E4002B" // 1号线 经典红
		case "2":
			return "#F58220" // 2号线 活力橙
		case "3":
			return "#EAB308" // 3号线 柠檬黄
		case "4":
			return "#009A44" // 4号线 翠绿
		case "5":
			return "#00A9E0" // 5号线 天蓝
		case "6":
			return "#0057B8" // 6号线 海洋蓝
		case "7":
			return "#7B3F9E" // 7号线 优雅紫
		case "8":
			return "#C8102E" // 8号线 绛红
		case "9":
			return "#B45309" // 9号线 棕橙
		case "10":
			return "#D97706" // 10号线 金黄
		case "11":
			return "#9333EA" // 11号线 紫罗兰
		case "12":
			return "#0D9488" // 12号线 碧青
		case "13":
			return "#EC4899" // 13号线 玫红
		case "14":
			return "#65A30D" // 14号线 橄榄绿
		case "15":
			return "#6366F1" // 15号线 靛蓝
		case "16":
			return "#EA580C" // 16号线 橘红
		case "17":
			return "#0284C7" // 17号线 湖蓝
		case "18":
			return "#15803D" // 18号线 深绿
		case "19":
			return "#00B2A9" // 19号线 机场快线青
		}
	}
	if strings.Contains(lineName, "机场") || strings.Contains(lineName, "快线") {
		return "#00B2A9"
	}
	// Deterministic vibrant color fallback for named lines (e.g. 八通线、昌平线、杭海城际)
	palette := []string{"#E4002B", "#009A44", "#0057B8", "#7B3F9E", "#F58220", "#0D9488", "#EC4899"}
	sum := 0
	for _, r := range lineName {
		sum += int(r)
	}
	return palette[sum%len(palette)]
}

// parseAmapPolyline converts AMap "lng,lat;lng,lat;..." string into downsampled [lat, lng] pairs.
func parseAmapPolyline(raw string, maxPoints int) [][2]float64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ";")
	pts := make([][2]float64, 0, len(parts))
	for _, p := range parts {
		xy := strings.Split(strings.TrimSpace(p), ",")
		if len(xy) != 2 {
			continue
		}
		lng, err1 := strconv.ParseFloat(strings.TrimSpace(xy[0]), 64)
		lat, err2 := strconv.ParseFloat(strings.TrimSpace(xy[1]), 64)
		if err1 != nil || err2 != nil || (lat == 0 && lng == 0) {
			continue
		}
		pts = append(pts, [2]float64{math.Round(lat*1e6) / 1e6, math.Round(lng*1e6) / 1e6})
	}
	return downsamplePolyline(pts, maxPoints)
}

func mergeAmapStepPolylines(raws []string, maxPoints int) [][2]float64 {
	var all [][2]float64
	for _, r := range raws {
		seg := parseAmapPolyline(r, 0)
		for _, pt := range seg {
			if len(all) > 0 && all[len(all)-1] == pt {
				continue
			}
			all = append(all, pt)
		}
	}
	return downsamplePolyline(all, maxPoints)
}

func downsamplePolyline(pts [][2]float64, maxPoints int) [][2]float64 {
	if maxPoints <= 0 || len(pts) <= maxPoints {
		return pts
	}
	out := make([][2]float64, 0, maxPoints)
	step := float64(len(pts)-1) / float64(maxPoints-1)
	for i := 0; i < maxPoints; i++ {
		idx := int(math.Round(float64(i) * step))
		if idx >= len(pts) {
			idx = len(pts) - 1
		}
		out = append(out, pts[idx])
	}
	return out
}

func (c *Client) GetWalkingSegment(ctx context.Context, fromLat, fromLng, toLat, toLng float64, amapKey string, strideCm int) WalkingSegment {
	if amapKey != "" {
		q := url.Values{
			"key":         {amapKey},
			"origin":      {fmt.Sprintf("%.6f,%.6f", fromLng, fromLat)},
			"destination": {fmt.Sprintf("%.6f,%.6f", toLng, toLat)},
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, amapBase+"/direction/walking?"+q.Encode(), nil)
		if err == nil {
			if resp, err := c.httpClient.Do(req); err == nil {
				defer resp.Body.Close()
				var data struct {
					Status FlexString `json:"status"`
					Route  struct {
						Paths []struct {
							Distance FlexString `json:"distance"`
							Duration FlexString `json:"duration"`
							Steps    []struct {
								Polyline FlexString `json:"polyline"`
							} `json:"steps"`
						} `json:"paths"`
					} `json:"route"`
				}
				if json.NewDecoder(resp.Body).Decode(&data) == nil && string(data.Status) == "1" && len(data.Route.Paths) > 0 {
					p0 := data.Route.Paths[0]
					dist, _ := strconv.Atoi(string(p0.Distance))
					dur, _ := strconv.Atoi(string(p0.Duration))
					durMin := int(math.Max(1, math.Round(float64(dur)/60.0)))
					rawPolys := make([]string, 0, len(p0.Steps))
					for _, st := range p0.Steps {
						if string(st.Polyline) != "" {
							rawPolys = append(rawPolys, string(st.Polyline))
						}
					}
					return WalkingSegment{
						DistanceMeters:  dist,
						DurationMinutes: durMin,
						WalkSteps:       MetersToSteps(dist, strideCm),
						Polyline:        mergeAmapStepPolylines(rawPolys, 65),
						Source:          "amap",
					}
				}
			}
		}
	}

	straight := HaversineMeters(fromLat, fromLng, toLat, toLng)
	dist := int(math.Max(150, math.Round(float64(straight)*1.28)))
	dur := int(math.Max(2, math.Round(float64(dist)/75.0)))
	return WalkingSegment{
		DistanceMeters:  dist,
		DurationMinutes: dur,
		WalkSteps:       MetersToSteps(dist, strideCm),
		Source:          "estimated",
	}
}

func cleanLineName(raw string) string {
	s := strings.TrimSpace(raw)
	if idx := strings.Index(s, "("); idx > 0 {
		s = strings.TrimSpace(s[:idx])
	}
	if idx := strings.Index(s, "（"); idx > 0 {
		s = strings.TrimSpace(s[:idx])
	}
	return s
}

var dirRe = regexp.MustCompile(`[（(]([^()（）]+)[）)]`)
var dirSplitRe = regexp.MustCompile(`--|->|—|至`)

func extractDirection(raw string) string {
	m := dirRe.FindStringSubmatch(raw)
	if len(m) < 2 {
		return ""
	}
	parts := dirSplitRe.Split(m[1], -1)
	if len(parts) >= 2 {
		return strings.TrimSpace(parts[len(parts)-1]) + "方向"
	}
	return strings.TrimSpace(m[1])
}

func unmarshalAmapObject(raw json.RawMessage, dst any) bool {
	s := strings.TrimSpace(string(raw))
	if !strings.HasPrefix(s, "{") {
		return false
	}
	return json.Unmarshal([]byte(s), dst) == nil
}

func (c *Client) GetTransitSegment(ctx context.Context, fromLat, fromLng, toLat, toLng float64, city, amapKey string, strideCm int) *TransitDetail {
	if amapKey == "" {
		return nil
	}
	if city == "" {
		city = "全国"
	}
	q := url.Values{
		"key":         {amapKey},
		"origin":      {fmt.Sprintf("%.6f,%.6f", fromLng, fromLat)},
		"destination": {fmt.Sprintf("%.6f,%.6f", toLng, toLat)},
		"city":        {city},
		"strategy":    {"0"},
		"nightflag":   {"0"},
	}
	tCtx, cancel := context.WithTimeout(ctx, 7*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(tCtx, http.MethodGet, amapBase+"/direction/transit/integrated?"+q.Encode(), nil)
	if err != nil {
		return nil
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()

	// Note: AMap v3 famously returns `[]` instead of `{}` or `null` for empty objects
	// (e.g. "walking": [], "entrance": [], "exit": [], "bus": []). Use json.RawMessage!
	type rawWalking struct {
		Distance FlexString `json:"distance"`
		Duration FlexString `json:"duration"`
		Steps    []struct {
			Polyline FlexString `json:"polyline"`
		} `json:"steps"`
	}
	type rawStop struct {
		Name FlexString `json:"name"`
	}
	type rawBus struct {
		Buslines []struct {
			Name          FlexString      `json:"name"`
			Type          FlexString      `json:"type"`
			Duration      FlexString      `json:"duration"`
			ViaNum        FlexString      `json:"via_num"`
			Polyline      FlexString      `json:"polyline"`
			DepartureStop json.RawMessage `json:"departure_stop"`
			ArrivalStop   json.RawMessage `json:"arrival_stop"`
		} `json:"buslines"`
	}
	type rawNamed struct {
		Name FlexString `json:"name"`
	}

	var data struct {
		Status FlexString `json:"status"`
		Route  struct {
			Transits []struct {
				Duration        FlexString `json:"duration"`
				WalkingDistance FlexString `json:"walking_distance"`
				Segments        []struct {
					Walking  json.RawMessage `json:"walking"`
					Bus      json.RawMessage `json:"bus"`
					Entrance json.RawMessage `json:"entrance"`
					Exit     json.RawMessage `json:"exit"`
				} `json:"segments"`
			} `json:"transits"`
		} `json:"route"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil || string(data.Status) != "1" || len(data.Route.Transits) == 0 {
		return nil
	}

	metroRe := regexp.MustCompile(`(地铁|轨道|轻轨|线)`)
	preferredIdx := 0
	for i, tr := range data.Route.Transits {
		found := false
		for _, seg := range tr.Segments {
			var busObj rawBus
			if unmarshalAmapObject(seg.Bus, &busObj) {
				for _, bl := range busObj.Buslines {
					if metroRe.MatchString(string(bl.Name)) || strings.Contains(string(bl.Type), "地铁") {
						found = true
						break
					}
				}
			}
			if found {
				break
			}
		}
		if found {
			preferredIdx = i
			break
		}
	}

	tr := data.Route.Transits[preferredIdx]
	var legs []TransitLegDetail
	var lines []string
	var walkPolylines [][][2]float64
	rideSeconds := 0
	walkMetersSum := 0
	walkSecondsSum := 0
	hasSubway := false

	for _, seg := range tr.Segments {
		var walkObj rawWalking
		if unmarshalAmapObject(seg.Walking, &walkObj) {
			wd, _ := strconv.Atoi(string(walkObj.Distance))
			wt, _ := strconv.Atoi(string(walkObj.Duration))
			walkMetersSum += wd
			walkSecondsSum += wt
			if len(walkObj.Steps) > 0 {
				wRaw := make([]string, 0, len(walkObj.Steps))
				for _, wst := range walkObj.Steps {
					if string(wst.Polyline) != "" {
						wRaw = append(wRaw, string(wst.Polyline))
					}
				}
				if wPoly := mergeAmapStepPolylines(wRaw, 35); len(wPoly) >= 2 {
					walkPolylines = append(walkPolylines, wPoly)
				}
			}
		}
		var busObj rawBus
		if unmarshalAmapObject(seg.Bus, &busObj) && len(busObj.Buslines) > 0 {
			bl := busObj.Buslines[0]
			rawName := string(bl.Name)
			if rawName == "" {
				continue
			}
			lineName := cleanLineName(rawName)
			dir := extractDirection(rawName)
			isMetro := regexp.MustCompile(`(地铁|轨道|轻轨)`).MatchString(rawName) || strings.Contains(string(bl.Type), "地铁")
			if isMetro {
				hasSubway = true
			}
			durSec, _ := strconv.Atoi(string(bl.Duration))
			rideSeconds += durSec
			rideMin := int(math.Max(1, math.Round(float64(durSec)/60.0)))
			viaNum, _ := strconv.Atoi(string(bl.ViaNum))
			stopCount := viaNum + 1
			if stopCount < 1 {
				stopCount = 1
			}
			var depStop, arrStop rawStop
			unmarshalAmapObject(bl.DepartureStop, &depStop)
			unmarshalAmapObject(bl.ArrivalStop, &arrStop)

			var entObj, exitObj rawNamed
			unmarshalAmapObject(seg.Entrance, &entObj)
			unmarshalAmapObject(seg.Exit, &exitObj)

			legs = append(legs, TransitLegDetail{
				LineName:      lineName,
				LineColor:     ResolveTransitLineColor(lineName, isMetro),
				Direction:     dir,
				DepartureStop: string(depStop.Name),
				ArrivalStop:   string(arrStop.Name),
				Entrance:      string(entObj.Name),
				Exit:          string(exitObj.Name),
				StopCount:     stopCount,
				RideMinutes:   rideMin,
				IsMetro:       isMetro,
				Polyline:      parseAmapPolyline(string(bl.Polyline), 70),
			})
			lines = append(lines, lineName)
		}
	}

	if len(legs) == 0 {
		return nil
	}

	totalWalkMeters, _ := strconv.Atoi(string(tr.WalkingDistance))
	if totalWalkMeters <= 0 {
		totalWalkMeters = walkMetersSum
	}
	walkMinutes := int(math.Max(1, math.Round(float64(totalWalkMeters)/75.0)))
	if walkSecondsSum > 0 {
		walkMinutes = int(math.Max(1, math.Round(float64(walkSecondsSum)/60.0)))
	}
	totalDurationSec, _ := strconv.Atoi(string(tr.Duration))
	if totalDurationSec <= 0 {
		totalDurationSec = rideSeconds + walkSecondsSum
	}
	totalMinutes := int(math.Max(float64(walkMinutes+1), math.Round(float64(totalDurationSec)/60.0)))
	rideMinutes := int(math.Max(1, float64(totalMinutes-walkMinutes)))
	if rideSeconds > 0 {
		rideMinutes = int(math.Max(1, math.Round(float64(rideSeconds)/60.0)))
	}

	var rideParts []string
	for idx, l := range legs {
		enterTxt := ""
		if l.Entrance != "" {
			enterTxt = "(" + l.Entrance + "进)"
		}
		exitTxt := ""
		if l.Exit != "" {
			exitTxt = "(" + l.Exit + "出)"
		}
		dirTxt := ""
		if l.Direction != "" {
			dirTxt = "[" + l.Direction + "]"
		}
		prefix := "乘"
		if idx > 0 {
			prefix = "换乘"
		}
		rideParts = append(rideParts, fmt.Sprintf("%s%s%s%s%s坐%d站(%d分)至%s%s",
			l.DepartureStop, enterTxt, prefix, l.LineName, dirTxt, l.StopCount, l.RideMinutes, l.ArrivalStop, exitTxt))
	}

	mode := "bus"
	if hasSubway {
		mode = "subway"
	}
	return &TransitDetail{
		Mode:          mode,
		Lines:         lines,
		Legs:          legs,
		WalkPolylines: walkPolylines,
		RideMinutes:   rideMinutes,
		WalkMinutes:   walkMinutes,
		WalkMeters:    totalWalkMeters,
		WalkSteps:     MetersToSteps(totalWalkMeters, strideCm),
		TotalMinutes:  totalMinutes,
		HowToRide:     strings.Join(rideParts, " → "),
		Source:        "amap",
	}
}

func (c *Client) GetDrivingSegment(ctx context.Context, fromLat, fromLng, toLat, toLng float64, amapKey string) DrivingSegment {
	straight := HaversineMeters(fromLat, fromLng, toLat, toLng)
	estDist := int(math.Round(float64(straight) * 1.28))
	if estDist < 200 {
		estDist = 200
	}
	estMin := int(math.Max(4, math.Round(float64(estDist)/520.0)+3))
	fallback := DrivingSegment{
		DistanceMeters:   estDist,
		DurationMinutes:  estMin,
		TollYuan:         0,
		TrafficLights:    int(math.Max(1, math.Round(float64(estDist)/650.0))),
		TrafficStatus:    "未知",
		CongestionMeters: 0,
		TrafficAdvice:    fmt.Sprintf("预计驾车约 %.1fkm（约 %d 分钟），出发前建议高德查看实时路况", float64(estDist)/1000.0, estMin),
		Source:           "haversine",
	}
	if strings.TrimSpace(amapKey) == "" {
		return fallback
	}
	q := url.Values{
		"key":         {strings.TrimSpace(amapKey)},
		"origin":      {fmt.Sprintf("%.6f,%.6f", fromLng, fromLat)},
		"destination": {fmt.Sprintf("%.6f,%.6f", toLng, toLat)},
		"strategy":    {"0"},
		"extensions":  {"all"},
	}
	dCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(dCtx, http.MethodGet, amapBase+"/direction/driving?"+q.Encode(), nil)
	if err != nil {
		return fallback
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fallback
	}
	defer resp.Body.Close()
	var parsed struct {
		Status FlexString `json:"status"`
		Route  struct {
			Paths []struct {
				Distance      FlexString `json:"distance"`
				Duration      FlexString `json:"duration"`
				Tolls         FlexString `json:"tolls"`
				TrafficLights FlexString `json:"traffic_lights"`
				Steps         []struct {
					Polyline FlexString `json:"polyline"`
					Tmcs     []struct {
						Distance FlexString `json:"distance"`
						Status   FlexString `json:"status"`
					} `json:"tmcs"`
				} `json:"steps"`
			} `json:"paths"`
		} `json:"route"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return fallback
	}
	if string(parsed.Status) != "1" || len(parsed.Route.Paths) == 0 {
		return fallback
	}
	p0 := parsed.Route.Paths[0]
	dist, _ := strconv.Atoi(string(p0.Distance))
	durSec, _ := strconv.Atoi(string(p0.Duration))
	tolls, _ := strconv.Atoi(string(p0.Tolls))
	lights, _ := strconv.Atoi(string(p0.TrafficLights))
	if dist <= 0 {
		return fallback
	}
	durMin := int(math.Max(3, math.Round(float64(durSec)/60.0)))

	// Aggregate real-time AMap TMC traffic status and real driving polyline across all steps
	severeM, jamM, slowM, clearM := 0, 0, 0, 0
	rawDrivePolys := make([]string, 0, len(p0.Steps))
	for _, st := range p0.Steps {
		if string(st.Polyline) != "" {
			rawDrivePolys = append(rawDrivePolys, string(st.Polyline))
		}
		for _, tmc := range st.Tmcs {
			d, _ := strconv.Atoi(string(tmc.Distance))
			s := strings.TrimSpace(string(tmc.Status))
			switch s {
			case "严重拥堵":
				severeM += d
			case "拥堵":
				jamM += d
			case "缓行":
				slowM += d
			case "畅通":
				clearM += d
			}
		}
	}
	congestionM := severeM + jamM
	trafficStatus := "畅通"
	trafficAdvice := fmt.Sprintf("实时路况畅通，驾车 %.1fkm 约 %d 分钟", float64(dist)/1000.0, durMin)
	switch {
	case severeM >= 400 || congestionM >= 2500:
		trafficStatus = "严重拥堵"
		trafficAdvice = fmt.Sprintf("沿途约 %.1fkm 严重拥堵，建议改乘地铁或错峰出发", float64(congestionM)/1000.0)
	case congestionM >= 500 || (dist > 0 && float64(congestionM)/float64(dist) >= 0.18):
		trafficStatus = "拥堵"
		trafficAdvice = fmt.Sprintf("沿途约 %.1fkm 拥堵，预留缓冲时间或考虑地铁", float64(congestionM)/1000.0)
	case slowM >= 600 || (dist > 0 && float64(slowM)/float64(dist) >= 0.25):
		trafficStatus = "缓行"
		trafficAdvice = fmt.Sprintf("局部路段缓行（约 %.1fkm），整体通行尚可", float64(slowM)/1000.0)
	case clearM == 0 && slowM == 0 && congestionM == 0:
		trafficStatus = "畅通"
	}
	if lights > 0 {
		trafficAdvice += fmt.Sprintf(" · 约 %d 个红绿灯", lights)
	}
	if tolls > 0 {
		trafficAdvice += fmt.Sprintf(" · 过路费约 ¥%d", tolls)
	}

	return DrivingSegment{
		DistanceMeters:   dist,
		DurationMinutes:  durMin,
		TollYuan:         tolls,
		TrafficLights:    lights,
		TrafficStatus:    trafficStatus,
		CongestionMeters: congestionM,
		TrafficAdvice:    trafficAdvice,
		Polyline:         mergeAmapStepPolylines(rawDrivePolys, 80),
		Source:           "amap",
	}
}

func (c *Client) TestConnection(ctx context.Context, amapKey string) (bool, string) {
	if strings.TrimSpace(amapKey) == "" {
		return false, "尚未配置高德 Web 服务 Key"
	}
	q := url.Values{
		"key":        {strings.TrimSpace(amapKey)},
		"location":   {"120.2100,30.2460"},
		"extensions": {"base"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, amapBase+"/geocode/regeo?"+q.Encode(), nil)
	if err != nil {
		return false, "请求构建失败：" + err.Error()
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return false, "网络请求失败：" + err.Error()
	}
	defer resp.Body.Close()
	var data struct {
		Status    FlexString `json:"status"`
		Info      FlexString `json:"info"`
		InfoCode  FlexString `json:"infocode"`
		Regeocode struct {
			FormattedAddress FlexString `json:"formatted_address"`
		} `json:"regeocode"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return false, "响应解析失败：" + err.Error()
	}
	if string(data.Status) == "1" {
		addr := string(data.Regeocode.FormattedAddress)
		if addr == "" {
			addr = "成功"
		}
		return true, fmt.Sprintf("高德 API 连通正常（测试解析：%s）", addr)
	}
	return false, fmt.Sprintf("高德返回错误：%s", firstNonEmpty(string(data.Info), string(data.InfoCode), "未知错误"))
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
