package detail

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"wander-step-server/internal/amap"
	"wander-step-server/internal/config"
	"wander-step-server/internal/db"
)

type RichDetail struct {
	Name              string               `json:"name"`
	Category          string               `json:"category"`
	Photos            []string             `json:"photos"`
	Intro             string               `json:"intro"`
	Highlights        []string             `json:"highlights"`
	BestTime          string               `json:"bestTime"`
	Tips              string               `json:"tips"`
	BaikeMatched      bool                 `json:"baikeMatched"`
	AIEnhanced        bool                 `json:"aiEnhanced"`
	Myths             MythSection          `json:"myths"`
	NearbyAttractions []amap.Poi           `json:"nearbyAttractions"`
	NearbyScenicAreas []amap.Poi           `json:"nearbyScenicAreas"`
	Popularity        *amap.PopularityInfo `json:"popularity,omitempty"`
}

type memDetailEntry struct {
	ts  time.Time
	val RichDetail
}

type Service struct {
	store      *db.Store
	amapClient *amap.Client
	pop        *amap.PopularityService
	httpClient *http.Client
	memMu      sync.RWMutex
	memCache   map[string]memDetailEntry
}

func NewService(store *db.Store, amapClient *amap.Client, pop *amap.PopularityService) *Service {
	return &Service{
		store:      store,
		amapClient: amapClient,
		pop:        pop,
		httpClient: &http.Client{Timeout: 8 * time.Second},
		memCache:   make(map[string]memDetailEntry),
	}
}

func NormalizeChatEndpoint(baseURL string) string {
	clean := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if clean == "" {
		return ""
	}
	if strings.HasSuffix(clean, "/chat/completions") {
		return clean
	}
	if regexp.MustCompile(`(?i)/v\d+(beta)?(/openai)?$`).MatchString(clean) || strings.Contains(clean, "/compatible-mode/v1") {
		return clean + "/chat/completions"
	}
	return clean + "/v1/chat/completions"
}

type baikeInfo struct {
	Title    string
	Abstract string
	Image    string
	Desc     string
}

var parenRe = regexp.MustCompile(`（.*?）|\(.*?\)`)

func (s *Service) fetchBaiduBaike(ctx context.Context, name string) *baikeInfo {
	cleanName := strings.TrimSpace(parenRe.ReplaceAllString(name, ""))
	candidates := []string{cleanName}
	if name != cleanName && name != "" {
		candidates = append(candidates, name)
	}
	for _, key := range candidates {
		if key == "" {
			continue
		}
		bCtx, cancel := context.WithTimeout(ctx, 2000*time.Millisecond)
		u := "https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=" + url.QueryEscape(key)
		req, err := http.NewRequestWithContext(bCtx, http.MethodGet, u, nil)
		if err != nil {
			cancel()
			continue
		}
		req.Header.Set("User-Agent", "Mozilla/5.0")
		resp, err := s.httpClient.Do(req)
		if err != nil {
			cancel()
			continue
		}
		var data struct {
			Title    string `json:"title"`
			Abstract string `json:"abstract"`
			Image    string `json:"image"`
			Desc     string `json:"desc"`
		}
		err = json.NewDecoder(resp.Body).Decode(&data)
		resp.Body.Close()
		cancel()
		if err == nil && strings.TrimSpace(data.Abstract) != "" {
			img := strings.Replace(strings.TrimSpace(data.Image), "http://", "https://", 1)
			return &baikeInfo{
				Title:    data.Title,
				Abstract: strings.TrimSpace(data.Abstract),
				Image:    img,
				Desc:     strings.TrimSpace(data.Desc),
			}
		}
	}
	return nil
}

type aiDetailResp struct {
	Intro      string      `json:"intro"`
	Highlights []string    `json:"highlights"`
	BestTime   string      `json:"bestTime"`
	Tips       string      `json:"tips"`
	Myths      []MythStory `json:"myths"`
}

func (s *Service) fetchAiPoiGuide(ctx context.Context, aiCfg config.AIConfig, poi amap.Poi, city string, needMyths bool) *aiDetailResp {
	if aiCfg.APIKey == "" || aiCfg.BaseURL == "" || aiCfg.Model == "" {
		return nil
	}
	endpoint := NormalizeChatEndpoint(aiCfg.BaseURL)
	mythInstruction := ""
	if needMyths {
		mythInstruction = `,
  "myths": [
    {
      "title": "如果该中国景区/地标有真实流传的神话、民间传说或历史故事则填写标题（如西湖白蛇传），若没有真实传说则返回空数组 []",
      "era": "朝代或传说出处",
      "characters": ["主要人物1", "主要人物2"],
      "summary": "100字左右生动准确的神话或历史传说故事"
    }
  ]`
	} else {
		mythInstruction = `,
  "myths": []`
	}

	kindLabel := "旅游景点/景区"
	if poi.Category == "food" {
		kindLabel = "美食餐厅"
	}

	prompt := fmt.Sprintf(`请为「%s %s」（类型：%s，地址：%s）生成一份详实且精炼的 App 内景点/门店详情介绍。
严格输出合法 JSON（不要 markdown 说明）：
{
  "intro": "100-150字生动详实的特色与背景介绍，突出历史文化、风貌或菜品特色",
  "highlights": ["必玩看点或必点招牌1", "必玩看点或必点招牌2", "必玩看点或必点招牌3"],
  "bestTime": "推荐前往时段（18字以内）",
  "tips": "实用避坑或拍照/游览建议（50字以内）"%s
}`, city, poi.Name, kindLabel, poi.Address, mythInstruction)

	reqBody := map[string]any{
		"model":       strings.TrimSpace(aiCfg.Model),
		"temperature": 0.4,
		"max_tokens":  420,
		"messages": []map[string]string{
			{"role": "system", "content": "你是博学的中国旅行文化与民俗故事编辑，回答真实准确不编造，只输出合法 JSON。"},
			{"role": "user", "content": prompt},
		},
	}
	payload, _ := json.Marshal(reqBody)

	aCtx, cancel := context.WithTimeout(ctx, 4500*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(aCtx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+aiCfg.APIKey)

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil
	}

	var envelope struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&envelope); err != nil || len(envelope.Choices) == 0 {
		return nil
	}
	content := envelope.Choices[0].Message.Content
	start := strings.Index(content, "{")
	end := strings.LastIndex(content, "}")
	if start < 0 || end <= start {
		return nil
	}
	var parsed aiDetailResp
	if err := json.Unmarshal([]byte(content[start:end+1]), &parsed); err != nil {
		return nil
	}
	return &parsed
}

type cachedTextDetail struct {
	Intro        string      `json:"intro"`
	Highlights   []string    `json:"highlights"`
	BestTime     string      `json:"bestTime"`
	Tips         string      `json:"tips"`
	BaikeMatched bool        `json:"baikeMatched"`
	AIEnhanced   bool        `json:"aiEnhanced"`
	BaikeImage   string      `json:"baikeImage"`
	Myths        []MythStory `json:"myths"`
}

func (s *Service) GetRichDetail(ctx context.Context, poi amap.Poi, city string, cfg config.AppConfig) RichDetail {
	name := strings.TrimSpace(poi.Name)
	category := poi.Category
	if category == "" {
		category = "attraction"
	}
	cacheKey := amap.BuildPoiKey(city, name, poi.ID)

	// Fast in-memory cache hit (<1ms)
	s.memMu.RLock()
	if entry, ok := s.memCache[cacheKey]; ok && time.Since(entry.ts) < 30*time.Minute {
		s.memMu.RUnlock()
		return entry.val
	}
	s.memMu.RUnlock()

	// Run nearby attractions/scenic areas lookup & cached/fresh text enrichment concurrently!
	var wg sync.WaitGroup
	var nearbyAttractions, nearbyScenicAreas []amap.Poi
	var cached *cachedTextDetail
	var popularity *amap.PopularityInfo

	wg.Add(3)
	go func() {
		defer wg.Done()
		nearbyAttractions, nearbyScenicAreas = s.amapClient.FetchNearbyAroundPoi(
			ctx, poi.Lat, poi.Lng, name, city, cfg.AMap.WebServiceKey, cfg.Planner.DefaultStrideCm,
		)
	}()

	go func() {
		defer wg.Done()
		if s.pop != nil {
			counts := s.pop.GetLocalCompletionCounts(ctx, city)
			localCnt := counts[cacheKey]
			if localCnt == 0 {
				localCnt = counts["name::"+amap.NormalizeSpot(name)]
			}
			amapHeat, dianpingHeat := amap.ComputeExternalPlatformHeats(name, category, poi.Rating, len(poi.Photos), 3)
			popularity = amap.BuildPopularityInfo(localCnt, amapHeat, dianpingHeat)
		}
	}()

	go func() {
		defer wg.Done()
		// Check PostgreSQL/SQLite cache first
		var raw string
		var updatedAt string
		if s.store != nil {
			err := s.store.QueryRow(ctx, `SELECT detail_json, updated_at FROM poi_detail_cache WHERE cache_key = $1`, cacheKey).Scan(&raw, &updatedAt)
			if err == nil && raw != "" {
				var c cachedTextDetail
				if json.Unmarshal([]byte(raw), &c) == nil && c.Intro != "" {
					if ts, parseErr := time.Parse(time.RFC3339, updatedAt); parseErr == nil && time.Since(ts) < 7*24*time.Hour {
						cached = &c
						return
					}
				}
			}
		}

		curatedMyths := MatchCuratedMyths(name, city)
		needAiMyths := len(curatedMyths) == 0 && category != "food"

		var innerWg sync.WaitGroup
		var baike *baikeInfo
		var aiGuide *aiDetailResp
		// Only query Baidu Baike for scenic/landmark POIs — restaurant names frequently match
		// unrelated encyclopedia entries (movies/books/people), causing wrong photos & text!
		if category != "food" {
			innerWg.Add(1)
			go func() {
				defer innerWg.Done()
				baike = s.fetchBaiduBaike(ctx, name)
			}()
		}
		innerWg.Add(1)
		go func() {
			defer innerWg.Done()
			aiGuide = s.fetchAiPoiGuide(ctx, cfg.AI, poi, city, needAiMyths)
		}()
		innerWg.Wait()

		myths := curatedMyths
		if len(myths) == 0 && aiGuide != nil {
			for _, st := range aiGuide.Myths {
				if strings.TrimSpace(st.Title) != "" && strings.TrimSpace(st.Summary) != "" {
					myths = append(myths, st)
				}
			}
		}

		intro := ""
		if aiGuide != nil && strings.TrimSpace(aiGuide.Intro) != "" {
			intro = strings.TrimSpace(aiGuide.Intro)
		} else if baike != nil && baike.Abstract != "" {
			intro = baike.Abstract
		} else if category == "food" {
			intro = fmt.Sprintf("%s位于%s，是当地广受欢迎的特色风味美食去处，适合结合周边游玩路线顺路打卡品尝。", name, nonEmptyAddr(poi.Address, city))
		} else {
			intro = fmt.Sprintf("%s位于%s，是当地极具代表性的风景与人文地标，适合安排充裕时间漫步探索并联动周边景区一起游览。", name, nonEmptyAddr(poi.Address, city))
		}

		var highlights []string
		if aiGuide != nil && len(aiGuide.Highlights) > 0 {
			highlights = aiGuide.Highlights
		} else if category == "food" {
			highlights = []string{
				"推荐品尝店内口碑招牌特色风味",
				fmt.Sprintf("参考人均消费 %s", priceText(poi.AvgPrice)),
				"可与附近景点一起加入路线规划顺路前往",
			}
		} else {
			firstHL := "感受当地独特的历史人文与自然风光"
			if baike != nil && baike.Desc != "" {
				firstHL = "地标特色：" + baike.Desc
			}
			highlights = []string{
				firstHL,
				"适合安排 1～2 小时深度漫步拍照打卡",
				"下方可查看附近景点与附近景区，一键串联游览",
			}
		}

		bestTime := "建议上午 9:00-11:00 或傍晚 16:00-18:00"
		if category == "food" {
			bestTime = "建议错峰 11:30 前或 17:30 前到店"
		}
		if aiGuide != nil && strings.TrimSpace(aiGuide.BestTime) != "" {
			bestTime = strings.TrimSpace(aiGuide.BestTime)
		}

		tips := "建议穿舒适步行鞋，可将附近景点与美食加入行程一键规划。"
		if category == "food" {
			tips = "热门饭点可能需要排队，建议提前规划前后景点衔接。"
		}
		if aiGuide != nil && strings.TrimSpace(aiGuide.Tips) != "" {
			tips = strings.TrimSpace(aiGuide.Tips)
		}

		baikeImg := ""
		if baike != nil {
			baikeImg = baike.Image
		}

		fresh := cachedTextDetail{
			Intro:        intro,
			Highlights:   highlights,
			BestTime:     bestTime,
			Tips:         tips,
			BaikeMatched: baike != nil,
			AIEnhanced:   aiGuide != nil,
			BaikeImage:   baikeImg,
			Myths:        myths,
		}
		cached = &fresh

		// Save to PostgreSQL/SQLite cache if we got real enriched content
		if s.store != nil && (fresh.BaikeMatched || fresh.AIEnhanced || len(fresh.Myths) > 0) {
			if b, err := json.Marshal(fresh); err == nil {
				_, _ = s.store.Exec(ctx, `
					INSERT INTO poi_detail_cache (cache_key, detail_json, updated_at)
					VALUES ($1, $2, $3)
					ON CONFLICT (cache_key) DO UPDATE SET
						detail_json = EXCLUDED.detail_json,
						updated_at = EXCLUDED.updated_at`,
					cacheKey, string(b), time.Now().UTC().Format(time.RFC3339))
			}
		}
	}()

	wg.Wait()

	// Merge curated myths even for cached entries in case we added new myths later
	stories := cached.Myths
	if len(stories) == 0 {
		stories = MatchCuratedMyths(name, city)
	}

	// Deduplicate photos — ALWAYS put the exact clicked POI's real AMap photos FIRST
	// so the detail hero photo strictly matches the card the user tapped!
	seenPhoto := make(map[string]bool)
	var photos []string
	addPhoto := func(u string) {
		u = strings.TrimSpace(u)
		if u == "" || seenPhoto[u] {
			return
		}
		seenPhoto[u] = true
		photos = append(photos, u)
	}
	if poi.ImageURL != "" {
		addPhoto(poi.ImageURL)
	}
	for _, u := range poi.Photos {
		addPhoto(u)
	}
	// Only use Baike image as fallback for non-food landmarks when AMap has no photo
	if len(photos) == 0 && category != "food" && cached.BaikeImage != "" {
		addPhoto(cached.BaikeImage)
	}
	// Only use fallback search images if we still have zero real photos
	if len(photos) == 0 {
		for _, u := range amap.BuildRealSearchImages(name, city, category) {
			addPhoto(u)
		}
	}
	if len(photos) > 4 {
		photos = photos[:4]
	}

	if nearbyAttractions == nil {
		nearbyAttractions = []amap.Poi{}
	}
	if nearbyScenicAreas == nil {
		nearbyScenicAreas = []amap.Poi{}
	}
	if stories == nil {
		stories = []MythStory{}
	}

	result := RichDetail{
		Name:         name,
		Category:     category,
		Photos:       photos,
		Intro:        cached.Intro,
		Highlights:   cached.Highlights,
		BestTime:     cached.BestTime,
		Tips:         cached.Tips,
		BaikeMatched: cached.BaikeMatched,
		AIEnhanced:   cached.AIEnhanced,
		Myths: MythSection{
			HasMyths:     len(stories) > 0,
			SectionTitle: "神话与传说故事",
			Stories:      stories,
		},
		NearbyAttractions: nearbyAttractions,
		NearbyScenicAreas: nearbyScenicAreas,
		Popularity:        popularity,
	}

	s.memMu.Lock()
	if len(s.memCache) > 300 {
		s.memCache = make(map[string]memDetailEntry)
	}
	s.memCache[cacheKey] = memDetailEntry{ts: time.Now(), val: result}
	s.memMu.Unlock()

	return result
}

func nonEmptyAddr(addr, city string) string {
	if strings.TrimSpace(addr) != "" {
		return addr
	}
	if strings.TrimSpace(city) != "" {
		return city
	}
	return "当地核心区"
}

func priceText(avgPrice int) string {
	if avgPrice > 0 {
		return fmt.Sprintf("约 ¥%d", avgPrice)
	}
	return "丰俭由人"
}
