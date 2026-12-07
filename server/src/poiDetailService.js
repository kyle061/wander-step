import { normalizeChatEndpoint } from './aiPlannerService.js';

export function buildRealSearchImages(name, city = '', category = 'attraction') {
  const suffix1 = category === 'food' ? '美食 招牌菜' : '景点 实景';
  const suffix2 = category === 'food' ? '探店 环境' : '旅游 打卡';
  const q1 = encodeURIComponent(`${city} ${name} ${suffix1}`.trim());
  const q2 = encodeURIComponent(`${city} ${name} ${suffix2}`.trim());
  return [
    `https://ts1.cn.mm.bing.net/th?q=${q1}&w=800&h=500&c=7&rs=1&p=0`,
    `https://cn.bing.com/th?q=${q2}&w=800&h=500&c=7&rs=1&p=0`,
  ];
}

async function fetchBaiduBaike(name) {
  const cleanName = name.replace(/（.*?）|\(.*?\)/g, '').trim();
  const candidates = [cleanName, name].filter(Boolean);

  for (const key of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const url = `https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.abstract) {
        return {
          title: data.title || key,
          abstract: data.abstract,
          image: typeof data.image === 'string' ? data.image.replace(/^http:\/\//, 'https://') : '',
          desc: data.desc || '',
        };
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchAiPoiGuide({ aiConfig, name, city, category, address, baikeAbstract }) {
  if (!aiConfig?.apiKey || !aiConfig?.baseUrl || !aiConfig?.model) {
    return null;
  }
  const endpoint = normalizeChatEndpoint(aiConfig.baseUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);

  const prompt = `请为「${city || ''} ${name}」（类型：${category === 'food' ? '美食餐厅' : '旅游景点'}，地址：${address || '未知'}）生成一份精炼实用的 App 内详情攻略。
${baikeAbstract ? `参考百科简介：${baikeAbstract}` : ''}

严格输出 JSON（不要 markdown 代码块以外的内容）：
{
  "intro": "80字以内的客观特色介绍",
  "highlights": ["必吃菜品或必玩看点1", "必吃菜品或必玩看点2", "必吃菜品或必玩看点3"],
  "bestTime": "推荐前往时段（15字以内）",
  "tips": "实用避坑或排队/拍照建议（45字以内）"
}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.model,
        temperature: 0.6,
        messages: [
          { role: 'system', content: '你是专业的中国本地吃喝玩乐攻略编辑，回答真实精炼，只输出合法 JSON。' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const match = content.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

const poiDetailCache = new Map();

export async function getPoiRichDetail({ poi, city = '', aiConfig }) {
  const name = poi?.name || '';
  const category = poi?.category || 'attraction';
  const cacheKey = `${city}|${name}`;
  const cached = poiDetailCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.value;
  }

  const [baike, aiGuide] = await Promise.all([
    fetchBaiduBaike(name),
    fetchAiPoiGuide({
      aiConfig,
      name,
      city,
      category,
      address: poi?.address,
      baikeAbstract: '',
    }),
  ]);

  const existingPhotos = Array.isArray(poi?.photos) ? poi.photos : poi?.imageUrl ? [poi.imageUrl] : [];
  const searchPhotos = buildRealSearchImages(name, city, category);
  const allPhotos = [
    ...(baike?.image ? [baike.image] : []),
    ...existingPhotos,
    ...searchPhotos,
  ].filter(Boolean);

  // Deduplicate photos
  const photos = [...new Set(allPhotos)].slice(0, 4);

  const intro =
    aiGuide?.intro ||
    baike?.abstract ||
    (category === 'food'
      ? `${name}位于${poi?.address || city}，是周边人气口碑餐饮去处，适合在逛玩途中安排品尝当地风味。`
      : `${name}位于${poi?.address || city}，是当地具有代表性的游览打卡地，适合结合周边步行路线一起探索。`);

  const highlights =
    Array.isArray(aiGuide?.highlights) && aiGuide.highlights.length > 0
      ? aiGuide.highlights
      : category === 'food'
        ? [
            poi?.signature && !poi.signature.includes('小红书') ? `招牌推荐：${poi.signature}` : '推荐品尝店内高人气本地招牌菜',
            poi?.avgPrice > 0 ? `参考人均消费约 ¥${poi.avgPrice}` : '丰俭由人，适合结伴打卡',
            `距当前定位约 ${poi?.distanceMeters >= 1000 ? `${(poi.distanceMeters / 1000).toFixed(1)}km` : `${poi?.distanceMeters || 0}m`}`,
          ]
        : [
            baike?.desc ? `地标特色：${baike.desc}` : '感受当地特色人文与自然风貌',
            '适合安排 1～2 小时深度漫步拍照',
            `步行前往预计消耗约 ${poi?.estimatedWalkSteps?.toLocaleString() || '--'} 步`,
          ];

  const bestTime =
    aiGuide?.bestTime ||
    (category === 'food' ? '建议错峰 11:30 前或 17:30 前到店' : '建议上午 9:00-11:00 或傍晚 16:00-18:00');

  const tips =
    aiGuide?.tips ||
    (category === 'food'
      ? '热门时段可能需要等位，建议提前规划好前后景点的步行衔接时间。'
      : '建议穿舒适步行鞋，可将周边必吃美食一起加入行程由 AI 顺路串联。');

  const result = {
    name,
    category,
    photos,
    intro,
    highlights,
    bestTime,
    tips,
    baikeMatched: Boolean(baike),
    aiEnhanced: Boolean(aiGuide),
  };
  poiDetailCache.set(cacheKey, { ts: Date.now(), value: result });
  return result;
}
