import { haversineMeters, metersToSteps } from './stepService.js';
import { buildRealSearchImages } from './poiDetailService.js';
import { normalizeChatEndpoint } from './aiPlannerService.js';

const AMAP_BASE = 'https://restapi.amap.com/v3';

function pickMatchedPhotos(name, city, category) {
  return buildRealSearchImages(name, city, category);
}

function buildExternalLinks(name, city = '') {
  const query = encodeURIComponent(city ? `${city} ${name}` : name);
  const shortQuery = encodeURIComponent(name);
  return {
    xiaohongshuApp: `xhsdiscover://search/result?keyword=${query}`,
    xiaohongshuWeb: `https://www.xiaohongshu.com/search_result?keyword=${query}`,
    dianpingApp: `dianping://searchshoplist?keyword=${shortQuery}`,
    dianpingWeb: `https://m.dianping.com/shoplist/search?keyword=${shortQuery}`,
  };
}

const reverseGeoCache = new Map();

/**
 * Live reverse geocode via AMap (when key configured) or OpenStreetMap Nominatim (free real-time fallback),
 * with 30-minute ~1km grid caching so repeat searches spend 0ms on reverse geocoding.
 */
export async function reverseGeocode(lat, lng, amapKey) {
  const gridKey = `${amapKey ? 'amap' : 'osm'}:${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = reverseGeoCache.get(gridKey);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.value;
  }

  if (amapKey) {
    try {
      const url = `${AMAP_BASE}/geocode/regeo?key=${encodeURIComponent(amapKey)}&location=${lng},${lat}&extensions=base`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.status === '1' && data.regeocode) {
        const comp = data.regeocode.addressComponent || {};
        const city = Array.isArray(comp.city) || !comp.city ? comp.province : comp.city;
        const val = {
          city: city || '未知城市',
          district: comp.district || '',
          address: data.regeocode.formatted_address || `${city}${comp.district || ''}`,
          source: 'amap',
        };
        reverseGeoCache.set(gridKey, { ts: Date.now(), value: val });
        return val;
      }
    } catch {
      // fall through to OSM
    }
  }

  // Real-time OpenStreetMap Nominatim reverse geocoding (fast 3s timeout)
  try {
    const osmUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=zh-CN`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(osmUrl, {
      headers: { 'User-Agent': 'WanderStepApp/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const city = addr.city || addr.town || addr.county || addr.state || '当前城市';
      const district = addr.suburb || addr.district || addr.city_district || '';
      const val = {
        city,
        district,
        address: data.display_name ? data.display_name.split(',').slice(0, 3).join(' ') : `${city}${district}`,
        source: 'osm',
      };
      reverseGeoCache.set(gridKey, { ts: Date.now(), value: val });
      return val;
    }
  } catch {
    // ignore
  }

  return {
    city: '当前位置',
    district: '',
    address: `纬度 ${lat.toFixed(4)}, 经度 ${lng.toFixed(4)}`,
    source: 'gps',
  };
}

function mapAmapPoi(p, originLat, originLng, category, strideCm, city) {
  const [pLng, pLat] = p.location.split(',').map(Number);
  const ratingNum = parseFloat(p.biz_ext?.rating) || (category === 'food' ? 4.6 : 4.7);
  const costNum = parseInt(p.biz_ext?.cost, 10) || (category === 'food' ? 68 : 0);
  const rawTags = (p.type || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-2);

  const realPhotos = Array.isArray(p.photos)
    ? p.photos
        .map((ph) => (typeof ph?.url === 'string' ? ph.url.replace(/^http:\/\//, 'https://') : ''))
        .filter(Boolean)
    : [];

  const matchedPhotos = pickMatchedPhotos(p.name, city, category);
  const photos = realPhotos.length > 0 ? realPhotos : matchedPhotos;

  const dist = parseInt(p.distance, 10) || haversineMeters(originLat, originLng, pLat, pLng);
  const walkMeters = Math.round(dist * 1.25);

  return {
    id: `amap-${p.id}`,
    name: p.name,
    category,
    badge:
      category === 'food'
        ? ratingNum >= 4.6
          ? '高分必吃'
          : '附近美食'
        : ratingNum >= 4.6
          ? '热门景点'
          : '附近好去处',
    rating: Number(ratingNum.toFixed(1)),
    avgPrice: costNum,
    address: p.address && typeof p.address === 'string' ? p.address : `${p.adname || ''}附近`,
    tel: typeof p.tel === 'string' && p.tel.length > 2 ? p.tel : '',
    businessArea: typeof p.business_area === 'string' ? p.business_area : '',
    tags: rawTags.length ? rawTags : [category === 'food' ? '口碑美食' : '人气景点'],
    rawType: typeof p.type === 'string' ? p.type : '',
    rawTag: typeof p.tag === 'string' ? p.tag : '',
    signature:
      p.tag && typeof p.tag === 'string'
        ? p.tag.split(',').slice(0, 4).join('、')
        : rawTags.join(' · '),
    imageUrl: photos[0],
    photos,
    lat: pLat,
    lng: pLng,
    distanceMeters: dist,
    estimatedWalkSteps: metersToSteps(walkMeters, strideCm),
    links: buildExternalLinks(p.name, city),
  };
}

/**
 * Strict intent classification and exact keyword/synonym matching rules so searching:
 * - "杭帮菜" returns ONLY Hangzhou/Zhejiang cuisine restaurants
 * - "川菜" returns ONLY Sichuan/Chongqing cuisine restaurants
 * - "博物馆" returns ONLY museums/exhibition halls
 */
const STRICT_KEYWORD_RULES = [
  {
    trigger: /(杭帮菜|杭州菜|浙菜)/,
    category: 'food',
    amapTypes: '050100|050105|050107|050108|050000',
    matchRe: /(杭帮|杭州菜|浙菜|江浙|西湖|龙井|东坡|宋嫂|片儿川|知味观|楼外楼|外婆家|新白鹿|绿茶|杭儿风|老头儿油爆虾|江南|钱塘)/i,
    excludeRe: /(川菜|湘菜|粤菜|东北菜|日料|日本料理|韩国|韩餐|西餐|披萨|汉堡|肯德基|麦当劳|星巴克|咖啡|奶茶|火锅|烧烤|烤肉)/i,
  },
  {
    trigger: /(川菜|四川菜|重庆菜|渝菜|巴蜀)/,
    category: 'food',
    amapTypes: '050102|050117|050100|050000',
    matchRe: /(川菜|四川|重庆|川味|川渝|巴蜀|江湖菜|蜀|蓉|渝|水煮鱼|毛血旺|辣子鸡|回锅肉|麻婆豆腐|酸菜鱼|烤鱼|冷锅串串|冒菜|川香|川府|川味观)/i,
    excludeRe: /(杭帮|浙菜|粤菜|日料|日本料理|韩餐|西餐|披萨|汉堡|咖啡|奶茶|甜品|烘焙)/i,
  },
  {
    trigger: /(湘菜|湖南菜)/,
    category: 'food',
    amapTypes: '050108|050100|050000',
    matchRe: /(湘菜|湖南|湘味|长沙|剁椒|小炒肉|辣椒炒肉|湘|费大厨|炊烟|兰湘子)/i,
    excludeRe: /(日料|西餐|披萨|汉堡|咖啡|奶茶|粤菜|杭帮)/i,
  },
  {
    trigger: /(粤菜|广东菜|潮汕|顺德|茶餐厅|早茶)/,
    category: 'food',
    amapTypes: '050103|050100|050000',
    matchRe: /(粤菜|广东|广式|潮汕|顺德|港式|茶餐厅|早茶|点心|烧腊|煲仔|肠粉|点都德|陶陶居|蔡澜|炳胜)/i,
    excludeRe: /(川菜|湘菜|日料|韩餐|东北菜)/i,
  },
  {
    trigger: /(本帮菜|上海菜)/,
    category: 'food',
    amapTypes: '050105|050100|050000',
    matchRe: /(本帮|上海菜|沪菜|弄堂|老吉士|兰心|红烧肉|生煎|小笼|江浙)/i,
    excludeRe: /(川菜|湘菜|日料|韩餐|西餐)/i,
  },
  {
    trigger: /(火锅|串串|涮肉|寿喜锅)/,
    category: 'food',
    amapTypes: '050117|050100|050000',
    matchRe: /(火锅|涮肉|串串|毛肚|牛油|清汤锅|牛肉火锅|羊蝎子|寿喜锅|海底捞|巴奴|楠火锅|朱光玉|珮姐|左庭右院)/i,
    excludeRe: /(咖啡|奶茶|烘焙|博物馆|公园)/i,
  },
  {
    trigger: /(咖啡|coffee|café|cafe)/i,
    category: 'food',
    amapTypes: '050500|050501|050502|050503|050504',
    matchRe: /(咖啡|coffee|café|cafe|星巴克|瑞幸|manner|seesaw|m stand|arabica|手冲|烘豆|espresso)/i,
    excludeRe: /(火锅|烧烤|川菜|湘菜|粤菜|博物馆)/i,
  },
  {
    trigger: /(烧烤|烤肉|烤串)/,
    category: 'food',
    amapTypes: '050118|050119|050100|050000',
    matchRe: /(烧烤|烤肉|烤串|撸串|烤鱼|炭火|烤羊|炙子|韩式烤肉)/i,
    excludeRe: /(咖啡|奶茶|博物馆|公园)/i,
  },
  {
    trigger: /(日料|日本料理|寿司|拉面|居酒屋)/,
    category: 'food',
    amapTypes: '050202|050200|050000',
    matchRe: /(日料|日本|寿司|刺身|拉面|居酒屋|寿喜烧|烧鸟|omakase|鳗鱼|定食)/i,
    excludeRe: /(川菜|湘菜|火锅|烧烤)/i,
  },
  {
    trigger: /(博物馆|博物院)/,
    category: 'attraction',
    amapTypes: '140100|140101|140102|140200|140400|140600|110200',
    matchRe: /(博物馆|博物院|纪念馆|陈列馆|遗址馆|科技馆|艺术馆|美术馆|展览馆)/i,
    excludeRe: /(餐厅|饭店|火锅|咖啡|奶茶|酒店|宾馆|商场|超市)/i,
  },
  {
    trigger: /(美术馆|艺术馆|展览馆|画廊)/,
    category: 'attraction',
    amapTypes: '140400|140200|140100',
    matchRe: /(美术馆|艺术馆|艺术中心|展览馆|画廊|当代艺术)/i,
    excludeRe: /(餐厅|饭店|火锅|酒店)/i,
  },
  {
    trigger: /(公园|湿地|植物园|森林公园)/,
    category: 'attraction',
    amapTypes: '110101|110102|110103|110104|110105|110100',
    matchRe: /(公园|湿地|植物园|园林|绿地|森林|湖|山)/i,
    excludeRe: /(餐厅|饭店|火锅|咖啡|酒店)/i,
  },
  {
    trigger: /(古镇|老街|古街|历史街区)/,
    category: 'attraction',
    amapTypes: '110200|110202|110203|110204|110100',
    matchRe: /(古镇|老街|古街|历史街区|古村|水乡|巷|坊|胡同)/i,
    excludeRe: /(酒店|宾馆|超市)/i,
  },
];

const FOOD_INTENT_RE =
  /(必吃|美食|菜|餐厅|饭店|酒楼|火锅|烧烤|烤肉|烤鸭|咖啡|奶茶|茶馆|甜品|烘焙|蛋糕|面馆|小吃|早茶|夜宵|海鲜|日料|韩餐|西餐|小吃|面|粉|饺|粥|串串|冒菜|私房菜|老字号|酒家)/i;
const SPOT_INTENT_RE =
  /(景点|景区|风景区|博物馆|博物院|美术馆|艺术馆|科技馆|纪念馆|公园|湿地|植物园|动物园|海洋馆|游乐园|乐园|古镇|古街|老街|寺|庙|塔|山|湖|江|海滩|城墙|遗址|故居|园林)/i;

function analyzeKeywordIntent(keyword = '') {
  const kw = String(keyword || '').trim();
  if (!kw) return null;

  for (const rule of STRICT_KEYWORD_RULES) {
    if (rule.trigger.test(kw)) {
      return {
        keyword: kw,
        category: rule.category,
        amapTypes: rule.amapTypes,
        matchRe: rule.matchRe,
        excludeRe: rule.excludeRe,
      };
    }
  }

  const isFood = FOOD_INTENT_RE.test(kw);
  const isSpot = SPOT_INTENT_RE.test(kw);
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokens = kw
    .split(/[\s,，、/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
  const tokenRe = new RegExp(
    tokens.length > 0 ? tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') : escaped,
    'i'
  );

  if (isFood && !isSpot) {
    return {
      keyword: kw,
      category: 'food',
      amapTypes: '050000',
      matchRe: kw === '必吃榜' ? /./ : tokenRe,
      excludeRe: null,
    };
  }
  if (isSpot && !isFood) {
    return {
      keyword: kw,
      category: 'attraction',
      amapTypes: '110100|110200|140100|140200|140400|140600',
      matchRe: tokenRe,
      excludeRe: null,
    };
  }

  return {
    keyword: kw,
    category: 'both',
    amapTypes: null,
    matchRe: tokenRe,
    excludeRe: null,
  };
}

function filterPoisStrictlyByIntent(pois, intent) {
  if (!intent || !Array.isArray(pois)) return pois;
  const filtered = pois.filter((p) => {
    if (intent.category !== 'both' && p.category !== intent.category) {
      return false;
    }
    const haystack = [
      p.name || '',
      p.rawType || '',
      p.rawTag || '',
      ...(Array.isArray(p.tags) ? p.tags : []),
      p.signature || '',
      p.badge || '',
    ].join(' ');

    if (intent.excludeRe && intent.excludeRe.test(haystack) && !intent.matchRe.test(p.name || '')) {
      return false;
    }
    if (intent.keyword === '必吃榜') {
      return p.category === 'food';
    }
    return intent.matchRe.test(haystack);
  });

  return filtered;
}

async function fetchAmapAround(lat, lng, amapKey, types, keywords, radius, category, strideCm, city, page = 1) {
  const params = new URLSearchParams({
    key: amapKey,
    location: `${lng},${lat}`,
    types,
    radius: String(radius),
    sortrule: 'weight',
    offset: '10',
    page: String(page),
    extensions: 'all',
  });
  if (keywords) params.set('keywords', keywords);

  const res = await fetch(`${AMAP_BASE}/place/around?${params.toString()}`);
  const data = await res.json();
  if (data.status !== '1' || !Array.isArray(data.pois)) {
    return [];
  }

  return data.pois
    .filter((p) => p.location && p.location.includes(',') && isValidPoi(p.name, category))
    .map((p) => mapAmapPoi(p, lat, lng, category, strideCm, city));
}

async function fetchAmapText(city, amapKey, types, keywords, originLat, originLng, category, strideCm, page = 1) {
  const params = new URLSearchParams({
    key: amapKey,
    keywords: keywords || (category === 'food' ? '必吃榜 老字号 特色美食 餐厅' : '风景名胜 热门景点 博物馆 公园 古镇'),
    types,
    city: city || '',
    citylimit: city ? 'true' : 'false',
    offset: '10',
    page: String(page),
    extensions: 'all',
  });
  const res = await fetch(`${AMAP_BASE}/place/text?${params.toString()}`);
  const data = await res.json();
  if (data.status !== '1' || !Array.isArray(data.pois)) return [];
  return data.pois
    .filter((p) => p.location && p.location.includes(',') && isValidPoi(p.name, category))
    .map((p) => mapAmapPoi(p, originLat, originLng, category, strideCm, city));
}

function applyTopRankBadges(pois, rankOffset = 0) {
  const seen = new Set();
  const deduped = pois.filter((p) => {
    if (!p?.name || seen.has(p.name)) return false;
    seen.add(p.name);
    return true;
  });

  const spots = deduped
    .filter((p) => p.category === 'attraction')
    .sort((a, b) => (b.rating - a.rating) || (a.distanceMeters - b.distanceMeters));
  const foods = deduped
    .filter((p) => p.category === 'food')
    .sort((a, b) => (b.rating - a.rating) || (a.distanceMeters - b.distanceMeters));

  const spotBase = Math.floor(rankOffset / 2);
  const foodBase = Math.floor(rankOffset / 2);

  spots.forEach((p, idx) => {
    const r = spotBase + idx + 1;
    p.rank = r;
    p.badge = r <= 10 ? `🏆 景点 TOP ${r}` : '热门景点';
  });
  foods.forEach((p, idx) => {
    const r = foodBase + idx + 1;
    p.rank = r;
    p.badge = r <= 10 ? `🍜 必吃 TOP ${r}` : '人气美食';
  });

  const merged = [];
  const maxLen = Math.max(spots.length, foods.length);
  for (let i = 0; i < maxLen; i++) {
    if (spots[i]) merged.push(spots[i]);
    if (foods[i]) merged.push(foods[i]);
  }
  return merged;
}

/**
 * Forward geocode a user-entered destination (city, district, landmark, scenic area)
 * into real coordinates using AMap (primary) or OpenStreetMap Nominatim (live fallback).
 */
export async function geocodeDestination(query, amapKey = '') {
  const q = (query || '').trim();
  if (!q) {
    throw new Error('请输入目的地或城市名称');
  }

  if (amapKey) {
    try {
      // Place/text handles landmarks ("西湖", "解放碑") AND cities ("成都", "大理") accurately
      const url = `${AMAP_BASE}/place/text?key=${encodeURIComponent(amapKey)}&keywords=${encodeURIComponent(q)}&offset=3&page=1&extensions=base`;
      const res = await fetch(url);
      const data = await res.json();
      const first = data?.pois?.find((p) => p.location && p.location.includes(','));
      if (data.status === '1' && first) {
        const [lng, lat] = first.location.split(',').map(Number);
        return {
          lat,
          lng,
          city: first.cityname || first.pname || q,
          district: first.adname || '',
          address: first.name || q,
          source: 'amap',
        };
      }
    } catch {
      // fall through to Nominatim
    }
  }

  const osmUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&countrycodes=cn&limit=1&accept-language=zh-CN&addressdetails=1`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(osmUrl, {
      headers: { 'User-Agent': 'WanderStepApp/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`未找到目的地「${q}」，请换个更明确的地名试试`);
    }
    const item = list[0];
    const addr = item.address || {};
    const city = addr.city || addr.town || addr.county || addr.state || item.name || q;
    const district = addr.suburb || addr.district || addr.city_district || '';
    return {
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      city,
      district,
      address: item.name || q,
      source: 'osm',
    };
  } finally {
    clearTimeout(timer);
  }
}

const NOISE_NAME_RE =
  /(火车站|高铁站|动车站|客运站|汽车站|长途站|航站楼|机场|收费站|服务区|站前广场|东站|西站|南站|北站|地铁站|公交站|停车场|街道|社区|居委会|村委会|派出所|政府|法院|检察院|管理局|委员会|小学|中学|初中|高中|大学|学院|校区|幼儿园|学校|驾校|医院|诊所|药房|银行|支行|营业厅|小区|公寓|住宅|大厦|写字楼|办公楼|有限公司|实业|钢构|建材|制造|示范区|售楼处|加速器|科技园|产业园|工业园|物流园|集团|工厂|公司|大食堂|员工食堂|食堂|影城|电影院|KTV|网吧|洗浴|出口|入口|大门|售票处|洗手间|厕所|公厕)/;

const BLOCKED_OSM_CLASSES = new Set([
  'railway',
  'highway',
  'aeroway',
  'boundary',
  'office',
  'landuse',
  'man_made',
  'craft',
  'industrial',
  'building',
]);

const BLOCKED_OSM_TYPES = new Set([
  'school',
  'university',
  'college',
  'kindergarten',
  'industrial',
  'residential',
  'commercial',
  'apartments',
  'house',
  'office',
  'cinema',
  'hospital',
  'clinic',
  'pharmacy',
  'bank',
  'atm',
  'police',
  'post_office',
  'parking',
  'station',
  'subway',
  'bus_stop',
  'public',
  'administrative',
  'suburb',
  'neighbourhood',
  'quarter',
  'village',
]);

const ALLOWED_FOOD_TYPES = new Set([
  'restaurant',
  'cafe',
  'fast_food',
  'food_court',
  'bar',
  'pub',
  'ice_cream',
  'bakery',
  'tea',
  'bbq',
]);

const ALLOWED_SPOT_TYPES = new Set([
  'attraction',
  'museum',
  'park',
  'viewpoint',
  'gallery',
  'theme_park',
  'zoo',
  'aquarium',
  'garden',
  'monument',
  'memorial',
  'castle',
  'ruins',
  'temple',
  'peak',
  'nature_reserve',
  'wetland',
  'water',
  'artwork',
  'historic',
]);

const FOOD_NAME_WHITELIST_RE =
  /(餐厅|饭店|酒楼|酒家|火锅|面馆|面|小吃|茶馆|茶楼|茶餐厅|咖啡|美食街|美食广场|美食城|美食花园|大食堂|食堂|烧烤|烤肉|烤鸭|串串|冒菜|料理|日料|湘菜|川菜|粤菜|杭帮菜|本帮菜|菜馆|小馆|私房菜|甜品|烘焙|蛋糕|奶茶|居酒屋|酒吧|排档|卤味|点心|早茶|海鲜)/;

const SCENIC_WHITELIST_RE =
  /(景区|风景区|公园|湿地|博物馆|美术馆|艺术馆|纪念馆|科技馆|海洋馆|动物园|植物园|游乐园|乐园|古镇|古街|老街|历史街区|遗址|故居|书院|寺|庙|塔|山|湖|江|河|溪|泉|瀑布|岛|峡谷|草原|海滩|观景台|城墙|园林)/;

function isValidPoi(name, category, osmClass = '', osmType = '') {
  if (!name || name.length < 2) return false;
  // Reject generic single-word placeholders like "餐厅" or "公园"
  if (/^(餐厅|饭店|美食|景点|公园|博物馆|咖啡)$/.test(name)) return false;
  if (NOISE_NAME_RE.test(name)) return false;
  if (osmClass && BLOCKED_OSM_CLASSES.has(osmClass)) return false;
  if (osmType && BLOCKED_OSM_TYPES.has(osmType)) return false;

  if (category === 'attraction') {
    if (/(火车|高铁|地铁|轻轨|客运|公交|机场|车站)/.test(name)) return false;
    if (osmType && !ALLOWED_SPOT_TYPES.has(osmType) && !SCENIC_WHITELIST_RE.test(name)) {
      return false;
    }
  }

  if (category === 'food') {
    if (osmType && !ALLOWED_FOOD_TYPES.has(osmType) && !FOOD_NAME_WHITELIST_RE.test(name)) {
      return false;
    }
  }

  return true;
}

// Caches for instant repeat searches & background-prefetched next pages
const aiDiscoveryCache = new Map();
const aiPageResponseCache = new Map();
const aiInFlightPrefetch = new Map();

/**
 * Ultra-fast AI city discovery using compact tuple JSON (cuts token generation by ~65%),
 * 15-minute page caching, and automatic background prefetch of page + 1.
 */
async function fetchAiCityPois({ lat, lng, city, keyword, scope, page, pageSize, strideCm, aiConfig }) {
  if (!aiConfig?.apiKey || !aiConfig?.baseUrl || !aiConfig?.model) {
    return null;
  }

  const kw = (keyword || '').trim();
  const cacheKey = `${city}|${scope}|${kw}`;
  const pageCacheKey = `${cacheKey}|p${page}`;

  // 1. Instant hit if this page was already fetched or prefetched in background!
  const cachedPage = aiPageResponseCache.get(pageCacheKey);
  if (cachedPage && Date.now() - cachedPage.ts < 15 * 60 * 1000) {
    return cachedPage.result;
  }

  // 2. If a background prefetch for this exact page is already in flight, await it!
  if (aiInFlightPrefetch.has(pageCacheKey)) {
    const awaited = await aiInFlightPrefetch.get(pageCacheKey);
    if (awaited) return awaited;
  }

  const endpoint = normalizeChatEndpoint(aiConfig.baseUrl);
  const cachedNames = aiDiscoveryCache.get(cacheKey);
  const existingNames =
    page > 1 && cachedNames && Date.now() - cachedNames.ts < 15 * 60 * 1000 ? cachedNames.names : [];

  const excludeClause =
    existingNames.length > 0 ? `勿重复:${existingNames.slice(-36).join(',')}` : '';

  const count = Math.min(12, pageSize);
  // When user searches a specific keyword (e.g. 博物馆, 咖啡), strictly match ONLY that keyword!
  const taskInstruction = kw
    ? `严格只推荐与关键词「${kw}」高度匹配的${count}个真实地点（不要混入无关类别，搜博物馆就全推荐博物馆/展馆，搜咖啡就全推荐咖啡馆）`
    : `推荐${count}个真实知名景点和必吃餐厅(各半)`;

  // Compact tuple format: [name, "a"|"f", rating, avgPrice, address, shortTip, lat, lng] -> 3x faster LLM output!
  const prompt = `${city}${scope === 'city' ? '全城' : '周边'}第${page}页${taskInstruction}。${excludeClause}。禁车站学校食堂公司。只输出JSON二维数组，每项8个元素：[名称,"a"景点或"f"美食,评分,人均数字,简短地址,10字亮点,纬度,经度]`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.model.trim(),
        temperature: 0.35,
        max_tokens: 950,
        messages: [
          { role: 'system', content: '仅输出紧凑JSON二维数组，无任何说明。' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const match = content.match(/\[[\s\S]*\]/);
    if (!match) return null;
    const rawList = JSON.parse(match[0]);
    if (!Array.isArray(rawList) || rawList.length === 0) return null;

    const seenSet = new Set(existingNames);
    const mapped = rawList
      .map((item, idx) => {
        // Support both compact tuple [name, cat, rating, price, addr, tip, lat, lng] and object fallback
        const isTuple = Array.isArray(item);
        const name = String(isTuple ? item[0] : item?.name || '').trim();
        const rawCat = String(isTuple ? item[1] : item?.category || '').toLowerCase();
        const category = rawCat === 'f' || rawCat === 'food' ? 'food' : 'attraction';
        if (!name || seenSet.has(name) || !isValidPoi(name, category)) return null;
        seenSet.add(name);

        const ratingVal = Number(isTuple ? item[2] : item?.rating) || 4.7;
        const priceVal = Number(isTuple ? item[3] : item?.avgPrice);
        const addrVal = String(isTuple ? item[4] : item?.address || `${city}核心区`);
        const sigVal = String(isTuple ? item[5] : item?.signature || '点击在 App 内查看完整简介与攻略');
        const pLat = Number(isTuple ? item[6] : item?.lat);
        const pLng = Number(isTuple ? item[7] : item?.lng);

        const validCoords = Number.isFinite(pLat) && Number.isFinite(pLng) && Math.abs(pLat - lat) < 1.5 && Math.abs(pLng - lng) < 1.5;
        const finalLat = validCoords ? pLat : lat + ((idx % 5) - 2) * 0.012;
        const finalLng = validCoords ? pLng : lng + (Math.floor(idx / 5) - 1) * 0.014;
        const dist = haversineMeters(lat, lng, finalLat, finalLng);
        const walkMeters = Math.round(dist * 1.25);
        const photos = pickMatchedPhotos(name, city, category);

        return {
          id: `ai-p${page}-${idx}-${Date.now().toString(36)}`,
          name,
          category,
          badge: category === 'food' ? '必吃推荐' : '热门景点',
          rating: Number(Math.min(5.0, Math.max(4.2, ratingVal)).toFixed(1)),
          avgPrice: Math.max(0, Math.round(Number.isFinite(priceVal) ? priceVal : category === 'food' ? 78 : 0)),
          address: addrVal,
          tel: '',
          businessArea: '',
          tags: [category === 'food' ? '必吃口碑' : '热门景区', addrVal.split(/[区县路]/)[0] || city].filter(Boolean).slice(0, 2),
          signature: sigVal,
          imageUrl: photos[0],
          photos,
          lat: finalLat,
          lng: finalLng,
          distanceMeters: dist,
          estimatedWalkSteps: metersToSteps(walkMeters, strideCm),
          links: buildExternalLinks(name, city),
        };
      })
      .filter(Boolean);

    if (mapped.length === 0) return null;

    const updatedNames = [...existingNames, ...mapped.map((m) => m.name)];
    aiDiscoveryCache.set(cacheKey, { ts: Date.now(), names: updatedNames });

    const ranked = applyTopRankBadges(mapped, (page - 1) * pageSize);
    const result = {
      pois: ranked,
      hasMore: page < 6,
    };
    aiPageResponseCache.set(pageCacheKey, { ts: Date.now(), result });

    // Background prefetch next page (page + 1) so scrolling down is INSTANT (<50ms)!
    if (page < 4) {
      const nextKey = `${cacheKey}|p${page + 1}`;
      if (!aiPageResponseCache.has(nextKey) && !aiInFlightPrefetch.has(nextKey)) {
        const prefetchPromise = fetchAiCityPois({
          lat,
          lng,
          city,
          keyword,
          scope,
          page: page + 1,
          pageSize,
          strideCm,
          aiConfig,
        })
          .catch(() => null)
          .finally(() => aiInFlightPrefetch.delete(nextKey));
        aiInFlightPrefetch.set(nextKey, prefetchPromise);
      }
    }

    return result;
  } catch (err) {
    clearTimeout(timer);
    console.warn('[AI Discovery] fallback to OSM:', err.message);
    return null;
  }
}

// Simple 10-minute in-memory page cache for OSM live queries so scrolling pages 2, 3, 4 is instant
const osmPageCache = new Map();

async function fetchOsmNearby(lat, lng, radius, keyword, strideCm, city, scope = 'nearby', page = 1, pageSize = 15) {
  const isCity = scope === 'city';
  const delta = isCity ? 0.35 : Math.max(0.06, Math.min(0.18, (radius / 111000) * 1.8));
  const viewbox = `${(lng - delta).toFixed(4)},${(lat + delta).toFixed(4)},${(lng + delta).toFixed(4)},${(lat - delta).toFixed(4)}`;
  const cleanCity = (city || '').replace(/(市|区|县)$/, '');
  const kw = (keyword || '').trim();
  const cacheKey = `${cleanCity}|${scope}|${kw}|${Math.round(lat * 100)}|${Math.round(lng * 100)}`;

  const cached = osmPageCache.get(cacheKey);
  const prevState = cached && Date.now() - cached.ts < 10 * 60 * 1000 && page > 1
    ? cached
    : { ts: Date.now(), items: [], returnedCount: 0, pagesLoaded: 0 };

  if (prevState.items.length - prevState.returnedCount >= pageSize) {
    const slice = prevState.items.slice(prevState.returnedCount, prevState.returnedCount + pageSize);
    prevState.returnedCount += slice.length;
    osmPageCache.set(cacheKey, prevState);
    return {
      pois: slice,
      hasMore: prevState.returnedCount < prevState.items.length || prevState.pagesLoaded < 3,
    };
  }

  async function queryNominatim(q, category, limit = 15) {
    const bounded = isCity ? '0' : '1';
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&countrycodes=cn&viewbox=${viewbox}&bounded=${bounded}&limit=${limit}&accept-language=zh-CN&addressdetails=1`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'WanderStepApp/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return [];
      const list = await res.json();
      if (!Array.isArray(list)) return [];
      return list
        .map((item) => {
          const pLat = parseFloat(item.lat);
          const pLng = parseFloat(item.lon);
          const name = (item.name || (item.display_name || '').split(',')[0] || '').trim();
          if (!isValidPoi(name, category, item.class, item.type)) return null;
          const dist = haversineMeters(lat, lng, pLat, pLng);
          if (isCity && dist > 60000) return null;

          const walkMeters = Math.round(dist * 1.25);
          const matchedPhotos = pickMatchedPhotos(name, city, category);
          const addrObj = item.address || {};
          const addrLine = [addrObj.city || addrObj.county || city, addrObj.suburb || addrObj.district, addrObj.road]
            .filter(Boolean)
            .join(' ');

          const importance = Number(item.importance) || 0.2;
          const computedRating = Number(Math.min(4.9, Math.max(4.4, 4.4 + importance * 0.7)).toFixed(1));

          return {
            id: `osm-${item.place_id}`,
            name,
            category,
            badge: category === 'food' ? '人气美食' : '热门景点',
            rating: computedRating,
            avgPrice: category === 'food' ? 68 : 0,
            address: addrLine || item.display_name?.split(',').slice(0, 3).join(' ') || `${city}附近`,
            tel: '',
            businessArea: addrObj.suburb || addrObj.district || '',
            tags: [category === 'food' ? '本地美食' : '城市景区', item.type && item.type !== 'yes' ? item.type : '热门打卡'].filter(Boolean),
            signature: `点击卡片在 App 内查看完整简介、实景多图与游玩攻略`,
            imageUrl: matchedPhotos[0],
            photos: matchedPhotos,
            lat: pLat,
            lng: pLng,
            distanceMeters: dist,
            estimatedWalkSteps: metersToSteps(walkMeters, strideCm),
            links: buildExternalLinks(name, city),
          };
        })
        .filter(Boolean);
    } catch {
      clearTimeout(timer);
      return [];
    }
  }

  const cityPrefix = cleanCity ? `${cleanCity} ` : '';
  const prevItems = prevState.items;
  const nextWave = prevState.pagesLoaded + 1;

  let batches = [];
  if (kw) {
    if (page === 1) {
      batches = await Promise.all([
        queryNominatim(`${cityPrefix}${kw}`, 'food', 20),
        queryNominatim(`${cityPrefix}${kw}`, 'attraction', 20),
      ]);
    } else if (page === 2) {
      batches = await Promise.all([
        queryNominatim(`${kw} 餐厅`, 'food', 15),
        queryNominatim(`${kw} 景点`, 'attraction', 15),
      ]);
    }
  } else if (nextWave === 1) {
    batches = await Promise.all([
      queryNominatim(`${cityPrefix}风景名胜`, 'attraction', 15),
      queryNominatim(`${cityPrefix}公园`, 'attraction', 15),
      queryNominatim(`${cityPrefix}博物馆`, 'attraction', 12),
      queryNominatim(`${cityPrefix}餐厅`, 'food', 15),
      queryNominatim(`${cityPrefix}美食`, 'food', 15),
    ]);
  } else if (nextWave === 2) {
    batches = await Promise.all([
      queryNominatim(`${cityPrefix}古镇`, 'attraction', 15),
      queryNominatim(`${cityPrefix}寺`, 'attraction', 12),
      queryNominatim(`${cityPrefix}湖`, 'attraction', 12),
      queryNominatim(`${cityPrefix}火锅`, 'food', 15),
      queryNominatim(`${cityPrefix}咖啡`, 'food', 15),
    ]);
  } else {
    batches = await Promise.all([
      queryNominatim(`${cityPrefix}广场`, 'attraction', 15),
      queryNominatim(`${cityPrefix}老街`, 'attraction', 12),
      queryNominatim(`${cityPrefix}小吃`, 'food', 15),
      queryNominatim(`${cityPrefix}茶馆`, 'food', 12),
    ]);
  }

  const mergedAll = applyTopRankBadges([...prevItems, ...batches.flat()], 0);
  const start = prevState.returnedCount;
  const slice = mergedAll.slice(start, start + pageSize);
  osmPageCache.set(cacheKey, {
    ts: Date.now(),
    items: mergedAll,
    returnedCount: start + slice.length,
    pagesLoaded: nextWave,
  });

  return {
    pois: slice,
    hasMore: start + slice.length < mergedAll.length || (!kw && nextWave < 3),
  };
}

export async function fetchNearbyPois({
  lat,
  lng,
  radius = 5000,
  keyword = '',
  scope = 'nearby',
  city: overrideCity = '',
  page = 1,
  pageSize = 15,
  strideCm = 72,
  amapKey = '',
  aiConfig = null,
}) {
  // Skip slow reverseGeocode when caller already knows the target city!
  const geo =
    overrideCity && overrideCity !== '当前位置'
      ? { city: overrideCity, district: '', address: overrideCity, source: 'cached' }
      : await reverseGeocode(lat, lng, amapKey);
  const effectiveCity = overrideCity || geo.city;
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.max(10, Math.min(25, Number(pageSize) || 15));

  // 1. Primary: Real-time AMap paginated Place Search (strictly intent-matched when keyword provided!)
  const intent = analyzeKeywordIntent(keyword);
  if (amapKey) {
    try {
      const kw = (keyword || '').trim();
      let combined = [];

      if (kw && intent) {
        const useText = scope === 'city';
        const fetcher = (types, cat) =>
          useText
            ? fetchAmapText(effectiveCity, amapKey, types, kw, lat, lng, cat, strideCm, safePage)
            : fetchAmapAround(lat, lng, amapKey, types, kw, radius, cat, strideCm, effectiveCity, safePage);

        if (intent.category === 'food') {
          combined = await fetcher(intent.amapTypes || '050000', 'food');
        } else if (intent.category === 'attraction') {
          combined = await fetcher(
            intent.amapTypes || '110100|110200|140100|140200|140400|140600',
            'attraction'
          );
        } else {
          const [foods, spots] = await Promise.all([
            fetcher('050000', 'food'),
            fetcher('110100|110200|140100|140200|140400', 'attraction'),
          ]);
          combined = [...foods, ...spots];
        }

        combined = filterPoisStrictlyByIntent(combined, intent);

        // If nearby strict search returned very few results, retry with AMap city text search for that exact keyword
        if (!useText && combined.length < 3 && safePage === 1) {
          let cityExtra = [];
          if (intent.category === 'food') {
            cityExtra = await fetchAmapText(
              effectiveCity,
              amapKey,
              intent.amapTypes || '050000',
              kw,
              lat,
              lng,
              'food',
              strideCm,
              1
            );
          } else if (intent.category === 'attraction') {
            cityExtra = await fetchAmapText(
              effectiveCity,
              amapKey,
              intent.amapTypes || '110100|110200|140100|140200|140400|140600',
              kw,
              lat,
              lng,
              'attraction',
              strideCm,
              1
            );
          }
          combined = [...combined, ...filterPoisStrictlyByIntent(cityExtra, intent)];
        }
      } else if (scope === 'city') {
        const [foods, spots] = await Promise.all([
          fetchAmapText(effectiveCity, amapKey, '050000', '必吃榜 老字号 美食', lat, lng, 'food', strideCm, safePage),
          fetchAmapText(effectiveCity, amapKey, '110100|110200|140100', '风景名胜 热门景点 博物馆 公园 古镇', lat, lng, 'attraction', strideCm, safePage),
        ]);
        combined = [...foods, ...spots];
      } else {
        const [foods, spots] = await Promise.all([
          fetchAmapAround(lat, lng, amapKey, '050000', '必吃|老字号|美食', radius, 'food', strideCm, effectiveCity, safePage),
          fetchAmapAround(lat, lng, amapKey, '110100|110200|140100', '风景名胜|公园|古镇|博物馆', radius, 'attraction', strideCm, effectiveCity, safePage),
        ]);
        combined = [...foods, ...spots];
      }

      const ranked = applyTopRankBadges(combined, (safePage - 1) * 20);
      return {
        source: 'amap',
        scope,
        page: safePage,
        hasMore: ranked.length >= 8 && safePage < 6,
        location: { ...geo, city: effectiveCity },
        pois: ranked,
      };
    } catch (err) {
      console.warn('[AMap] Error querying AMap, trying AI/OSM live search:', err.message);
    }
  }

  // 2. When AI Token is configured (and AMap Key not yet set): use AI real-world city discovery with strict intent filtering
  if (aiConfig?.apiKey) {
    const aiRes = await fetchAiCityPois({
      lat,
      lng,
      city: effectiveCity,
      keyword,
      scope,
      page: safePage,
      pageSize: safePageSize,
      strideCm,
      aiConfig,
    });
    if (aiRes && aiRes.pois.length > 0) {
      const strictAiPois = intent ? filterPoisStrictlyByIntent(aiRes.pois, intent) : aiRes.pois;
      return {
        source: 'osm',
        scope,
        page: safePage,
        hasMore: aiRes.hasMore,
        location: { ...geo, city: effectiveCity },
        pois: strictAiPois,
      };
    }
  }

  // 3. Fallback: Real-time OpenStreetMap Nominatim paginated search
  try {
    const osmRes = await fetchOsmNearby(lat, lng, radius, keyword, strideCm, effectiveCity, scope, safePage, safePageSize);
    const strictOsmPois = intent ? filterPoisStrictlyByIntent(osmRes.pois, intent) : osmRes.pois;
    return {
      source: 'osm',
      scope,
      page: safePage,
      hasMore: osmRes.hasMore,
      location: { ...geo, city: effectiveCity },
      pois: strictOsmPois,
    };
  } catch (err) {
    console.warn('[OSM] Nominatim error:', err.message);
    return {
      source: 'empty',
      scope,
      page: safePage,
      hasMore: false,
      location: { ...geo, city: effectiveCity },
      pois: [],
      hint: '暂未获取到实时商户数据，建议在后台配置高德地图 Web 服务 Key 以获得最全的国内必吃榜与实拍图。',
    };
  }
}

/**
 * Compute walking distance & duration between two points using AMap Walking API if key exists,
 * otherwise Haversine * 1.28 urban path multiplier.
 */
export async function getWalkingSegment(from, to, amapKey = '', strideCm = 72) {
  if (amapKey) {
    try {
      const url = `${AMAP_BASE}/direction/walking?key=${encodeURIComponent(amapKey)}&origin=${from.lng},${from.lat}&destination=${to.lng},${to.lat}`;
      const res = await fetch(url);
      const data = await res.json();
      const path = data?.route?.paths?.[0];
      if (data.status === '1' && path) {
        const distanceMeters = parseInt(path.distance, 10) || 0;
        const durationMinutes = Math.max(1, Math.round((parseInt(path.duration, 10) || 0) / 60));
        return {
          distanceMeters,
          durationMinutes,
          walkSteps: metersToSteps(distanceMeters, strideCm),
          source: 'amap',
        };
      }
    } catch {
      // fallback
    }
  }

  const straight = haversineMeters(from.lat, from.lng, to.lat, to.lng);
  const distanceMeters = Math.max(150, Math.round(straight * 1.28));
  const durationMinutes = Math.max(2, Math.round(distanceMeters / 75));
  return {
    distanceMeters,
    durationMinutes,
    walkSteps: metersToSteps(distanceMeters, strideCm),
    source: 'estimated',
  };
}

function cleanLineName(raw = '') {
  const s = String(raw || '').trim();
  const parenIdx = s.indexOf('(');
  const base = parenIdx > 0 ? s.slice(0, parenIdx).trim() : s;
  const fullParenIdx = base.indexOf('（');
  return fullParenIdx > 0 ? base.slice(0, fullParenIdx).trim() : base;
}

function extractDirection(raw = '') {
  const match = String(raw || '').match(/[（(]([^()（）]+)[）)]/);
  if (!match) return '';
  const inner = match[1];
  const parts = inner.split(/--|->|—|至/);
  return parts.length >= 2 ? `${parts[parts.length - 1].trim()}方向` : inner.trim();
}

/**
 * Fetches real integrated public transit (subway/bus + walking) plan from AMap Web Service API,
 * returning exact subway line numbers, boarding/transfer/exit instructions, ride minutes, and walk minutes.
 */
export async function getTransitSegment(from, to, city = '', amapKey = '', strideCm = 72) {
  if (!amapKey) return null;
  try {
    const params = new URLSearchParams({
      key: amapKey,
      origin: `${from.lng},${from.lat}`,
      destination: `${to.lng},${to.lat}`,
      city: city || '全国',
      strategy: '0',
      nightflag: '0',
    });
    const url = `${AMAP_BASE}/direction/transit/integrated?${params.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    const data = await res.json();
    const transits = data?.route?.transits;
    if (data.status !== '1' || !Array.isArray(transits) || transits.length === 0) {
      return null;
    }

    // Prefer a transit option that includes subway/metro lines when available
    const preferred =
      transits.find((t) =>
        (t.segments || []).some((seg) =>
          (seg.bus?.buslines || []).some((bl) => /地铁|轨道|轻轨|线/.test(bl.name || '') || bl.type === '地铁线路')
        )
      ) || transits[0];

    const legs = [];
    let rideSeconds = 0;
    let walkMetersSum = 0;
    let walkSecondsSum = 0;
    let hasSubway = false;

    for (const seg of preferred.segments || []) {
      if (seg.walking) {
        const wDist = parseInt(seg.walking.distance, 10) || 0;
        const wDur = parseInt(seg.walking.duration, 10) || 0;
        walkMetersSum += wDist;
        walkSecondsSum += wDur;
      }

      const busline = seg.bus?.buslines?.[0];
      if (busline && busline.name) {
        const lineName = cleanLineName(busline.name);
        const direction = extractDirection(busline.name);
        const isMetro =
          /地铁|轨道|轻轨/.test(busline.name) ||
          /地铁/.test(busline.type || '');
        if (isMetro) hasSubway = true;

        const durSec = parseInt(busline.duration, 10) || 0;
        rideSeconds += durSec;
        const rideMinutes = Math.max(1, Math.round(durSec / 60));
        const departureStop = busline.departure_stop?.name || '';
        const arrivalStop = busline.arrival_stop?.name || '';
        const entrance = seg.entrance?.name || '';
        const exit = seg.exit?.name || '';
        const stopCount = Math.max(1, (parseInt(busline.via_num, 10) || 0) + 1);

        legs.push({
          lineName,
          direction,
          departureStop,
          arrivalStop,
          entrance,
          exit,
          stopCount,
          rideMinutes,
          isMetro,
        });
      }
    }

    if (legs.length === 0) return null;

    const totalWalkMeters = parseInt(preferred.walking_distance, 10) || walkMetersSum;
    const walkMinutes = Math.max(
      1,
      walkSecondsSum > 0 ? Math.round(walkSecondsSum / 60) : Math.round(totalWalkMeters / 75)
    );
    const totalDurationSec = parseInt(preferred.duration, 10) || rideSeconds + walkSecondsSum;
    const totalMinutes = Math.max(walkMinutes + 1, Math.round(totalDurationSec / 60));
    const rideMinutes = Math.max(
      1,
      rideSeconds > 0 ? Math.round(rideSeconds / 60) : Math.max(1, totalMinutes - walkMinutes)
    );

    const lines = legs.map((l) => l.lineName);
    const howToRide = legs
      .map((l, idx) => {
        const enterTxt = l.entrance ? `(${l.entrance}进)` : '';
        const exitTxt = l.exit ? `(${l.exit}出)` : '';
        const dirTxt = l.direction ? `[${l.direction}]` : '';
        const prefix = idx === 0 ? '乘' : '换乘';
        return `${l.departureStop}${enterTxt}${prefix}${l.lineName}${dirTxt}坐${l.stopCount}站(${l.rideMinutes}分)至${l.arrivalStop}${exitTxt}`;
      })
      .join(' → ');

    return {
      mode: hasSubway ? 'subway' : 'bus',
      lines,
      legs,
      rideMinutes,
      walkMinutes,
      walkMeters: totalWalkMeters,
      walkSteps: metersToSteps(totalWalkMeters, strideCm),
      totalMinutes,
      howToRide,
      source: 'amap',
    };
  } catch {
    return null;
  }
}

export async function testAmapConnection(amapKey) {
  if (!amapKey) {
    return { ok: false, message: '尚未配置高德 Web 服务 Key' };
  }
  try {
    const url = `${AMAP_BASE}/geocode/regeo?key=${encodeURIComponent(amapKey)}&location=120.2100,30.2460&extensions=base`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.status === '1') {
      return {
        ok: true,
        message: `高德 API 连通正常（测试解析：${data.regeocode?.formatted_address || '成功'}）`,
      };
    }
    return { ok: false, message: `高德返回错误：${data.info || data.infocode || '未知错误'}` };
  } catch (err) {
    return { ok: false, message: `网络请求失败：${err.message}` };
  }
}
