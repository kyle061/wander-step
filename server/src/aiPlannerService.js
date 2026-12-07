import { getTransitSegment, getWalkingSegment } from './amapService.js';
import { buildRealSearchImages } from './poiDetailService.js';
import { estimateVenueSteps, haversineMeters, stepsToCalories, stepsToDistanceKm } from './stepService.js';

const INTENSITY_META = {
  high: {
    id: 'high',
    label: '特种兵高强度',
    subtitle: '高效打卡 · 暴走暴食全都要',
    maxStops: 7,
    startHour: 8.5,
    staySpotMin: 75,
    stayFoodMin: 45,
    paceTips: '建议穿舒适缓震跑鞋，错峰排队，善用高德步行导航抄近道。',
  },
  balanced: {
    id: 'balanced',
    label: '经典平衡游',
    subtitle: '张弛有度 · 景食搭配刚刚好',
    maxStops: 5,
    startHour: 9.5,
    staySpotMin: 90,
    stayFoodMin: 60,
    paceTips: '上午游览核心景点，午间享必吃榜美食，下午悠闲漫步并预留咖啡休息时间。',
  },
  relaxed: {
    id: 'relaxed',
    label: '轻松慢漫游',
    subtitle: '少走弯路 · 佛系逛吃不累脚',
    maxStops: 3,
    startHour: 10.5,
    staySpotMin: 110,
    stayFoodMin: 75,
    paceTips: '精选 3 处精华点位，全程步数友好，适合想彻底放松的你。',
  },
  foodie: {
    id: 'foodie',
    label: '必吃美食专享',
    subtitle: '舌尖巡礼 · 边吃边逛顺便消食',
    maxStops: 5,
    startHour: 10.0,
    staySpotMin: 50,
    stayFoodMin: 65,
    paceTips: '以高分必吃榜餐厅与地道小吃为主轴，穿插轻量街区漫步帮助消食，留好胃口！',
  },
};

export function normalizeChatEndpoint(baseUrl) {
  const clean = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (clean.endsWith('/chat/completions')) return clean;
  if (/\/v\d+(beta)?(\/openai)?$/i.test(clean) || clean.includes('/compatible-mode/v1')) {
    return `${clean}/chat/completions`;
  }
  return `${clean}/v1/chat/completions`;
}

function formatClock(totalMinutes) {
  const hrs = Math.floor(totalMinutes / 60) % 24;
  const mins = Math.round(totalMinutes % 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function orderPoisByRoute(startPoint, pois, intensity = 'balanced') {
  const remaining = [...pois];
  const ordered = [];
  let current = { lat: startPoint.lat, lng: startPoint.lng };

  if (intensity !== 'foodie') {
    let firstSpotIdx = -1;
    let bestSpotDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i].category === 'attraction') {
        const d = haversineMeters(current.lat, current.lng, remaining[i].lat, remaining[i].lng);
        if (d < bestSpotDist) {
          bestSpotDist = d;
          firstSpotIdx = i;
        }
      }
    }
    if (firstSpotIdx >= 0) {
      const [first] = remaining.splice(firstSpotIdx, 1);
      ordered.push(first);
      current = { lat: first.lat, lng: first.lng };
    }
  }

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineMeters(current.lat, current.lng, remaining[i].lat, remaining[i].lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    current = { lat: picked.lat, lng: picked.lng };
  }
  return ordered;
}

function selectPoisForIntensity(pois, intensity, selectedPoiIds = []) {
  const meta = INTENSITY_META[intensity] || INTENSITY_META.balanced;
  const pinned = pois.filter((p) => selectedPoiIds.includes(p.id));
  const rest = pois.filter((p) => !selectedPoiIds.includes(p.id));

  const foods = rest.filter((p) => p.category === 'food').sort((a, b) => b.rating - a.rating);
  const spots = rest.filter((p) => p.category === 'attraction').sort((a, b) => b.rating - a.rating);

  const chosen = [...pinned];
  const targetCount = Math.max(pinned.length, Math.min(meta.maxStops, pois.length));

  let wantFoodFirst = intensity === 'foodie';
  while (chosen.length < targetCount && (foods.length > 0 || spots.length > 0)) {
    if (intensity === 'foodie') {
      if (foods.length > 0 && chosen.filter((c) => c.category === 'food').length < Math.ceil(targetCount * 0.7)) {
        chosen.push(foods.shift());
      } else if (spots.length > 0) {
        chosen.push(spots.shift());
      } else if (foods.length > 0) {
        chosen.push(foods.shift());
      }
    } else {
      if (wantFoodFirst && foods.length > 0) {
        chosen.push(foods.shift());
      } else if (spots.length > 0) {
        chosen.push(spots.shift());
      } else if (foods.length > 0) {
        chosen.push(foods.shift());
      }
      wantFoodFirst = !wantFoodFirst;
    }
  }
  return chosen;
}

/**
 * Full AI-driven route planner: AI directly chooses stops, order, time slots, and recommendations
 * strictly obeying the user's custom requirements (`userPreference`), intensity, and pinned stops.
 */
async function callAiFullPlanner({
  aiConfig,
  origin,
  city,
  intensityMeta,
  pois,
  selectedPoiIds,
  userPreference,
}) {
  if (!aiConfig?.apiKey || !aiConfig?.baseUrl || !aiConfig?.model) {
    return null;
  }

  const endpoint = normalizeChatEndpoint(aiConfig.baseUrl);
  const pinned = pois.filter((p) => selectedPoiIds.includes(p.id));
  const pinnedText = pinned.length
    ? pinned.map((p) => `${p.name}(${p.category === 'food' ? '美食' : '景点'}, ${p.lat},${p.lng})`).join('；')
    : '无强制指定';

  const candidatesText = pois
    .slice(0, 12)
    .map((p) => `${p.name}(${p.category === 'food' ? '美食' : '景点'}, ${p.address || ''})`)
    .join('；');

  const systemPrompt = [
    '你是顶级中国城市旅行与美食路线规划师。',
    '核心原则：必须严格、完整地执行用户的自定义要求（包括出发时间、想去的地点、想吃的菜系、排除项、同行人群等），你可以自由挑选最合适的真实景点与口碑餐厅，不受候选列表限制。',
    '只输出合法的 JSON 对象，不要包含任何多余文字。',
    aiConfig.systemPromptExtra || '',
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = `城市：${city}（用户当前坐标：${origin.lat.toFixed(4)}, ${origin.lng.toFixed(4)}）
强度模式：${intensityMeta.label}（建议 ${intensityMeta.maxStops} 站左右，${intensityMeta.subtitle}）
用户收藏必去点位：${pinnedText}
【用户明确要求（最高优先级，必须严格满足）】：${userPreference || '合理安排今日好玩又好吃的顺路行程'}
周边参考点位（可选用，也可自行推荐更贴合用户要求的真实地点）：${candidatesText || '无'}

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
}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.model.trim(),
        temperature: aiConfig.temperature ?? 0.6,
        max_tokens: 2200,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('AI response did not contain valid JSON');
    }
    const parsed = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed.stops) || parsed.stops.length === 0) {
      throw new Error('AI returned empty stops');
    }
    return parsed;
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateRoutePlan({
  origin,
  city = '当前城市',
  pois = [],
  intensity = 'balanced',
  selectedPoiIds = [],
  userPreference = '',
  strideCm = 72,
  aiConfig,
  amapKey = '',
}) {
  const meta = INTENSITY_META[intensity] || INTENSITY_META.balanced;

  let aiPowered = false;
  let aiError = null;
  let title = `${city} · ${meta.label}一日精华线`;
  let summary = `为您串联周边必吃美食与口碑景点，兼顾顺路程度与「${meta.label}」节奏。`;
  let paceAdvice = meta.paceTips;
  let rawStops = [];

  // 1. If AI Token is configured, let AI directly plan the entire itinerary obeying userPreference!
  try {
    const aiPlan = await callAiFullPlanner({
      aiConfig,
      origin,
      city,
      intensityMeta: meta,
      pois,
      selectedPoiIds,
      userPreference,
    });

    if (aiPlan) {
      aiPowered = true;
      if (aiPlan.title) title = aiPlan.title;
      if (aiPlan.summary) summary = aiPlan.summary;
      if (aiPlan.paceAdvice) paceAdvice = aiPlan.paceAdvice;

      const poiByName = new Map(pois.map((p) => [p.name, p]));
      rawStops = aiPlan.stops.map((s, idx) => {
        const matched = poiByName.get(s.name);
        const category = s.category === 'food' ? 'food' : 'attraction';
        const pLat = Number(s.lat);
        const pLng = Number(s.lng);
        const validCoords =
          Number.isFinite(pLat) &&
          Number.isFinite(pLng) &&
          Math.abs(pLat - origin.lat) < 2 &&
          Math.abs(pLng - origin.lng) < 2;
        const lat = matched?.lat ?? (validCoords ? pLat : origin.lat + (idx + 1) * 0.008);
        const lng = matched?.lng ?? (validCoords ? pLng : origin.lng + (idx % 2 === 0 ? 0.008 : -0.006));
        const photos =
          matched?.photos && matched.photos.length > 0
            ? matched.photos
            : buildRealSearchImages(s.name, city, category);

        return {
          id: matched?.id || `ai-stop-${idx + 1}-${Date.now().toString(36)}`,
          name: s.name,
          category,
          badge: matched?.badge || (category === 'food' ? 'AI 必吃推荐' : 'AI 推荐景点'),
          rating: Number(s.rating) || matched?.rating || 4.8,
          avgPrice: Number(s.avgPrice) ?? matched?.avgPrice ?? (category === 'food' ? 80 : 0),
          address: s.address || matched?.address || `${city}核心区`,
          tags: Array.isArray(s.tags) && s.tags.length ? s.tags : matched?.tags || [category === 'food' ? '美食' : '景点'],
          signature: s.highlight || matched?.signature || '',
          imageUrl: photos[0],
          photos,
          lat,
          lng,
          arrivalTime: s.arrivalTime || '',
          departureTime: s.departureTime || '',
          stayMinutes: Number(s.stayMinutes) || (category === 'food' ? meta.stayFoodMin : meta.staySpotMin),
          highlight: s.highlight || '推荐前往打卡体验',
          aiSubwayLine: s.subwayLine || '',
          aiHowToRide: s.howToRide || '',
          aiRideMinutes: Number(s.rideMinutes) || 0,
          aiWalkMinutes: Number(s.walkMinutes) || 0,
          transitAdvice: s.transitAdvice || '',
          tip: s.tip || '',
        };
      });
    }
  } catch (err) {
    aiError = err.message;
    console.warn('[AI Planner] Falling back to local planner:', err.message);
  }

  // 2. Local fallback when AI is not configured or failed
  if (rawStops.length === 0) {
    const chosen = selectPoisForIntensity(pois, intensity, selectedPoiIds);
    rawStops = orderPoisByRoute(origin, chosen, intensity);
  }

  // 3. Compute accurate walking/transit segments & realistic step counts for every stop
  let cursor = { lat: origin.lat, lng: origin.lng };
  let clockMinutes = meta.startHour * 60;
  let totalWalkMeters = 0;
  let totalWalkMinutes = 0;
  let totalSteps = 0;

  const stops = [];
  for (let i = 0; i < rawStops.length; i++) {
    const poi = rawStops[i];
    const seg = await getWalkingSegment(cursor, { lat: poi.lat, lng: poi.lng }, amapKey, strideCm);
    const venueSteps = estimateVenueSteps(poi.category, intensity);
    const stayMin = poi.stayMinutes || (poi.category === 'food' ? meta.stayFoodMin : meta.staySpotMin);

    // Fetch real AMap subway/bus transit plan whenever walking distance > 1000m
    let transitPlan = null;
    if (seg.distanceMeters > 1000) {
      transitPlan = await getTransitSegment(cursor, { lat: poi.lat, lng: poi.lng }, city, amapKey, strideCm);
    }

    const useRealTransit = Boolean(transitPlan && transitPlan.legs.length > 0 && seg.distanceMeters > 1000);
    const isTransit = useRealTransit || seg.distanceMeters > 1500;
    const transitMode = useRealTransit
      ? transitPlan.mode === 'bus'
        ? 'subway'
        : transitPlan.mode
      : seg.distanceMeters > 10000
        ? 'taxi'
        : isTransit
          ? 'subway'
          : 'walk';

    const effectiveWalkMeters = useRealTransit
      ? transitPlan.walkMeters
      : isTransit
        ? Math.min(700, Math.max(320, Math.round(seg.distanceMeters * 0.14)))
        : seg.distanceMeters;
    const effectiveWalkSteps = useRealTransit
      ? transitPlan.walkSteps
      : isTransit
        ? Math.round(effectiveWalkMeters / (strideCm / 100))
        : seg.walkSteps;
    const walkOnlyMinutes = useRealTransit
      ? transitPlan.walkMinutes
      : isTransit
        ? poi.aiWalkMinutes || Math.max(4, Math.round(effectiveWalkMeters / 75))
        : seg.durationMinutes;
    const rideMinutes = useRealTransit
      ? transitPlan.rideMinutes
      : isTransit
        ? poi.aiRideMinutes || Math.max(8, Math.round(seg.distanceMeters / 450))
        : 0;
    const effectiveMoveMinutes = useRealTransit
      ? transitPlan.totalMinutes
      : isTransit
        ? rideMinutes + walkOnlyMinutes
        : seg.durationMinutes;

    clockMinutes += effectiveMoveMinutes;
    const arrivalTime = poi.arrivalTime || formatClock(clockMinutes);
    clockMinutes += stayMin;
    const departureTime = poi.departureTime || formatClock(clockMinutes);

    totalWalkMeters += effectiveWalkMeters;
    totalWalkMinutes += walkOnlyMinutes;
    totalSteps += effectiveWalkSteps + venueSteps;

    const distKm = (seg.distanceMeters / 1000).toFixed(1);
    const transitDetail = useRealTransit
      ? {
          mode: transitPlan.mode,
          lines: transitPlan.lines,
          legs: transitPlan.legs,
          rideMinutes: transitPlan.rideMinutes,
          walkMinutes: transitPlan.walkMinutes,
          walkMeters: transitPlan.walkMeters,
          totalMinutes: transitPlan.totalMinutes,
          howToRide: transitPlan.howToRide,
        }
      : isTransit
        ? {
            mode: transitMode,
            lines: poi.aiSubwayLine ? [poi.aiSubwayLine] : [],
            legs: [],
            rideMinutes,
            walkMinutes: walkOnlyMinutes,
            walkMeters: effectiveWalkMeters,
            totalMinutes: effectiveMoveMinutes,
            howToRide:
              poi.aiHowToRide ||
              poi.transitAdvice ||
              `建议乘地铁/公交前往（约 ${distKm}km），乘车约 ${rideMinutes} 分钟，进出站步行约 ${walkOnlyMinutes} 分钟`,
          }
        : {
            mode: 'walk',
            lines: [],
            legs: [],
            rideMinutes: 0,
            walkMinutes: walkOnlyMinutes,
            walkMeters: effectiveWalkMeters,
            totalMinutes: walkOnlyMinutes,
            howToRide: '距离较近，直接步行前往即可',
          };

    const linesSummary = transitDetail.lines.length > 0 ? transitDetail.lines.join(' → ') : '地铁/公交';
    const transitLabel =
      transitMode === 'walk'
        ? `步行 ${effectiveWalkMeters}m · 走路约 ${walkOnlyMinutes} 分钟`
        : `${linesSummary} · 乘车 ${rideMinutes} 分钟 · 走路 ${walkOnlyMinutes} 分钟`;

    stops.push({
      order: i + 1,
      ...poi,
      distanceMeters: haversineMeters(origin.lat, origin.lng, poi.lat, poi.lng),
      estimatedWalkSteps: effectiveWalkSteps,
      arrivalTime,
      departureTime,
      stayMinutes: stayMin,
      transitMode,
      needsSubway: isTransit,
      transitDistanceMeters: seg.distanceMeters,
      transitDetail,
      transitLabel,
      transitAdvice: transitDetail.howToRide,
      walkFromPrevMeters: effectiveWalkMeters,
      walkFromPrevMinutes: walkOnlyMinutes,
      walkFromPrevSteps: effectiveWalkSteps,
      venueExploreSteps: venueSteps,
      segmentTotalSteps: effectiveWalkSteps + venueSteps,
      highlight:
        poi.highlight ||
        poi.signature ||
        (poi.category === 'food' ? '推荐品尝店内招牌必吃菜品' : '感受当地核心地标与人文氛围'),
      tip: poi.tip || '注意合理安排游览节奏',
    });

    cursor = { lat: poi.lat, lng: poi.lng };
  }

  return {
    id: `plan-${Date.now()}`,
    title,
    summary,
    paceAdvice,
    city,
    intensity: meta.id,
    intensityLabel: meta.label,
    aiPowered,
    aiError,
    createdAt: new Date().toISOString(),
    metrics: {
      totalStops: stops.length,
      foodCount: stops.filter((s) => s.category === 'food').length,
      spotCount: stops.filter((s) => s.category === 'attraction').length,
      totalWalkMeters,
      totalWalkKm: Number((totalWalkMeters / 1000).toFixed(2)),
      totalWalkMinutes,
      totalEstimatedSteps: totalSteps,
      totalDistanceWithExploreKm: stepsToDistanceKm(totalSteps, strideCm),
      estimatedCalories: stepsToCalories(totalSteps),
      strideCm,
    },
    stops,
  };
}

export async function testAiConnection(aiConfig) {
  if (!aiConfig?.apiKey) {
    return { ok: false, message: '尚未配置 AI Token (API Key)' };
  }
  if (!aiConfig?.baseUrl || !aiConfig?.model) {
    return { ok: false, message: '请填写完整的 AI Base URL 和 Model 名称' };
  }

  const endpoint = normalizeChatEndpoint(aiConfig.baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.model.trim(),
        max_tokens: 30,
        messages: [{ role: 'user', content: '请只回复：连接成功' }],
      }),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, message: `AI 接口 (${endpoint}) 返回 HTTP ${res.status}：${text.slice(0, 180)}` };
    }
    if (text.trim().startsWith('<')) {
      return {
        ok: false,
        message: `AI 接口 (${endpoint}) 返回了网页 HTML 而非 JSON，请检查 Base URL 是否正确（通常应以 /v1 结尾）`,
      };
    }
    const parsed = JSON.parse(text);
    const reply = parsed?.choices?.[0]?.message?.content?.trim() || 'OK';
    return {
      ok: true,
      message: `AI 模型 (${aiConfig.model}) 连接成功！响应：「${reply.slice(0, 40)}」`,
    };
  } catch (err) {
    return { ok: false, message: `AI 请求异常 (${endpoint})：${err.message}` };
  } finally {
    clearTimeout(timeout);
  }
}
