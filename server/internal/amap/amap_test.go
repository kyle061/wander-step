package amap

import "testing"

func TestStrictMuseumFilter(t *testing.T) {
	intent := analyzeKeywordIntent("博物馆")
	if intent == nil {
		t.Fatal("expected museum intent")
	}

	input := []Poi{
		{ID: "1", Name: "浙江省博物馆(之江馆区)", Category: "attraction", RawType: "科教文化服务;博物馆;博物馆", RawTypeCode: "140100"},
		{ID: "2", Name: "杭州奥体博览城", Category: "attraction", RawType: "科教文化服务;展览馆;展览馆", RawTypeCode: "140200"},
		{ID: "3", Name: "中国丝绸博物馆", Category: "attraction", RawType: "科教文化服务;博物馆;博物馆", RawTypeCode: "140100"},
		{ID: "4", Name: "浙江省博物馆停车场", Category: "attraction", RawType: "交通设施服务;停车场;停车场", RawTypeCode: "150900"},
		{ID: "5", Name: "杭州博物馆文创咖啡店", Category: "food", RawType: "餐饮服务;咖啡厅;咖啡厅", RawTypeCode: "050500"},
		{ID: "6", Name: "浙江美术馆", Category: "attraction", RawType: "科教文化服务;美术馆;美术馆", RawTypeCode: "140400"},
	}

	filtered := filterStrictlyByIntent(input, intent)
	if len(filtered) != 2 {
		t.Fatalf("expected exactly 2 museums, got %d: %+v", len(filtered), filtered)
	}
	if filtered[0].Name != "浙江省博物馆(之江馆区)" || filtered[1].Name != "中国丝绸博物馆" {
		t.Fatalf("unexpected museums: %+v", filtered)
	}
}

func TestSortAndPopularity(t *testing.T) {
	pois := []Poi{
		{ID: "a", Name: "景点A", Category: "attraction", Rating: 4.9, Popularity: BuildPopularityInfo(1, 3000, 2000)},
		{ID: "b", Name: "景点B", Category: "attraction", Rating: 4.6, Popularity: BuildPopularityInfo(10, 9000, 8000)},
	}
	byRating := sortAndBadgePois(append([]Poi{}, pois...), "rating", 0)
	if byRating[0].ID != "a" {
		t.Fatalf("expected highest rating first, got %s", byRating[0].ID)
	}
	byPop := sortAndBadgePois(append([]Poi{}, pois...), "popular", 0)
	if byPop[0].ID != "b" {
		t.Fatalf("expected most popular first, got %s", byPop[0].ID)
	}
}
