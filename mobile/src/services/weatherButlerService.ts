import { DailyWeatherForecast, TravelButlerReport, TravelMode } from '../types';

const CN_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function mapWmoCode(code: number): { condition: string; icon: string } {
  switch (code) {
    case 0:
      return { condition: '晴朗', icon: 'sunny' };
    case 1:
      return { condition: '大部晴朗', icon: 'sunny' };
    case 2:
      return { condition: '多云', icon: 'partly-sunny' };
    case 3:
      return { condition: '阴天', icon: 'cloudy' };
    case 45:
    case 48:
      return { condition: '有雾', icon: 'cloudy' };
    case 51:
    case 53:
    case 55:
    case 56:
    case 57:
      return { condition: '毛毛细雨', icon: 'rainy' };
    case 61:
    case 63:
      return { condition: '小到中雨', icon: 'rainy' };
    case 65:
    case 66:
    case 67:
      return { condition: '大雨', icon: 'rainy' };
    case 71:
    case 73:
    case 75:
    case 77:
    case 85:
    case 86:
      return { condition: '降雪', icon: 'snow' };
    case 80:
    case 81:
    case 82:
      return { condition: '阵雨', icon: 'rainy' };
    case 95:
    case 96:
    case 99:
      return { condition: '雷阵雨', icon: 'thunderstorm' };
    default:
      return { condition: '多云', icon: 'partly-sunny' };
  }
}

function isRainCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
}

function formatWeekdayLabel(dateStr: string, daysAhead: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const w = CN_WEEKDAYS[d.getDay()] || '';
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  if (daysAhead === 0) return `今天 (${w} · ${md})`;
  if (daysAhead === 1) return `明天 (${w} · ${md})`;
  if (daysAhead === 2) return `后天 (${w} · ${md})`;
  if (daysAhead >= 6 && daysAhead <= 13) return `下${w} (${md})`;
  return `${w} (${md})`;
}

const forecastCache = new Map<string, { ts: number; days: DailyWeatherForecast[] }>();

export async function fetchDirectOpenMeteoButler(params: {
  lat: number;
  lng: number;
  city?: string;
  date?: string;
  travelMode?: TravelMode;
}): Promise<TravelButlerReport> {
  const key = `${params.lat.toFixed(2)},${params.lng.toFixed(2)}`;
  let days = forecastCache.get(key)?.days;
  const cached = forecastCache.get(key);
  if (!cached || Date.now() - cached.ts > 20 * 60 * 1000) {
    const q = new URLSearchParams({
      latitude: params.lat.toFixed(4),
      longitude: params.lng.toFixed(4),
      current: 'weather_code,precipitation',
      daily:
        'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,precipitation_probability_max,uv_index_max,wind_speed_10m_max',
      timezone: 'Asia/Shanghai',
      forecast_days: '16',
    });
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q.toString()}`);
    if (!res.ok) throw new Error(`天气接口请求失败 (${res.status})`);
    const json = await res.json();
    const currentWeatherCode =
      json?.current?.weather_code !== undefined ? Number(json.current.weather_code) : null;
    const currentPrecip =
      json?.current?.precipitation !== undefined ? Number(json.current.precipitation) : null;
    const daily = json?.daily || {};
    const times: string[] = Array.isArray(daily.time) ? daily.time : [];
    const now = new Date();
    const todayBase = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    days = times.map((dStr, i) => {
      const [y, m, dayNum] = dStr.split('-').map(Number);
      const ts = new Date(y, (m || 1) - 1, dayNum || 1).getTime();
      const daysAhead = Math.round((ts - todayBase) / 86400000);
      // For today, reflect real-time current weather_code so rain effects stop as soon as rain stops!
      const code =
        daysAhead === 0 && currentWeatherCode !== null
          ? currentWeatherCode
          : Number(daily.weather_code?.[i] ?? 2);
      const mapped = mapWmoCode(code);
      const rainMmVal =
        daysAhead === 0 && currentPrecip !== null
          ? Math.round(currentPrecip * 10) / 10
          : Math.round(Number(daily.precipitation_sum?.[i] ?? 0) * 10) / 10;
      return {
        date: dStr,
        weekdayLabel: formatWeekdayLabel(dStr, daysAhead),
        daysAhead,
        weatherCode: code,
        condition: mapped.condition,
        icon: mapped.icon,
        tempMin: Math.round(Number(daily.temperature_2m_min?.[i] ?? 10) * 10) / 10,
        tempMax: Math.round(Number(daily.temperature_2m_max?.[i] ?? 18) * 10) / 10,
        apparentMin: Math.round(Number(daily.apparent_temperature_min?.[i] ?? 10) * 10) / 10,
        apparentMax: Math.round(Number(daily.apparent_temperature_max?.[i] ?? 18) * 10) / 10,
        rainProb: Math.round(Number(daily.precipitation_probability_max?.[i] ?? 0)),
        rainMm: rainMmVal,
        uvIndexMax: Math.round(Number(daily.uv_index_max?.[i] ?? 3) * 10) / 10,
        windSpeedKmh: Math.round(Number(daily.wind_speed_10m_max?.[i] ?? 10) * 10) / 10,
      };
    });
    if (days.length > 0) {
      forecastCache.set(key, { ts: Date.now(), days });
    }
  }

  if (!days || days.length === 0) {
    throw new Error('暂无天气数据');
  }

  const targetDate = (params.date || '').trim() || days[0].date;
  const matched =
    days.find((d) => d.date === targetDate) ||
    (targetDate < days[0].date ? days[0] : days[days.length - 1]);

  const city = (params.city || '目的地').trim() || '目的地';
  const swing = matched.tempMax - matched.tempMin;
  const avgTemp = (matched.tempMax + matched.tempMin) / 2;
  const packing: string[] = [];

  let outfitAdvice = '';
  if (matched.tempMax <= 6) {
    outfitAdvice = `全天偏冷（${Math.round(matched.tempMin)}°C~${Math.round(matched.tempMax)}°C），建议保暖内衣 + 厚毛衣 + 羽绒服/防风大衣，可备围巾手套。`;
    packing.push('羽绒服/厚大衣', '保暖围巾');
  } else if (matched.tempMax <= 14) {
    outfitAdvice = `气温凉爽偏冷（${Math.round(matched.tempMin)}°C~${Math.round(matched.tempMax)}°C），建议洋葱式叠穿：打底衫 + 卫衣/针织 + 轻羽绒或风衣。`;
    packing.push('防风外套/轻羽绒');
  } else if (matched.tempMax <= 22) {
    if (swing >= 8) {
      outfitAdvice = `白天舒适（${Math.round(matched.tempMax)}°C）但早晚偏凉（${Math.round(matched.tempMin)}°C），建议长袖外搭薄外套或开衫，方便穿脱。`;
      packing.push('薄外套/开衫');
    } else {
      outfitAdvice = `体感非常舒适（${Math.round(matched.tempMin)}°C~${Math.round(matched.tempMax)}°C），穿长袖卫衣、薄针织或衬衫即可轻松逛吃。`;
    }
  } else if (matched.tempMax <= 28) {
    outfitAdvice = `白天较温暖（${Math.round(matched.tempMin)}°C~${Math.round(matched.tempMax)}°C），建议透气短袖或薄长袖，早晚起风可备一件轻薄防晒衫。`;
    packing.push('透气轻便衣物');
  } else {
    outfitAdvice = `天气偏热（最高 ${Math.round(matched.tempMax)}°C），建议穿速干/棉麻短袖，注意随时补水防中暑。`;
    packing.push('透气短袖', '便携水杯');
  }
  if (matched.windSpeedKmh >= 28) {
    outfitAdvice += ` 当日阵风较大（约 ${Math.round(matched.windSpeedKmh)} km/h），优先选防风外套。`;
  }

  const needsUmbrella = matched.rainProb >= 40 || matched.rainMm >= 1 || isRainCode(matched.weatherCode);
  let umbrellaAdvice = '';
  if (matched.rainMm >= 10 || matched.rainProb >= 75) {
    umbrellaAdvice = `降水概率 ${matched.rainProb}%（预计 ${matched.rainMm}mm），明显降雨风险高，务必携带结实折叠伞并穿防滑防水鞋。`;
    packing.push('结实雨伞', '防滑防水鞋');
  } else if (needsUmbrella) {
    umbrellaAdvice = `降水概率 ${matched.rainProb}%（${matched.condition}），可能遇阵雨或小雨，建议包里常备一把轻便晴雨两用伞。`;
    packing.push('折叠晴雨伞');
  } else if (matched.rainProb >= 20) {
    umbrellaAdvice = `降水概率 ${matched.rainProb}%，以${matched.condition}为主，基本不用打伞，怕淋雨可备一把超轻折叠伞。`;
  } else {
    umbrellaAdvice = `降水概率仅 ${matched.rainProb}%（${matched.condition}），基本无降雨风险，可以轻装出门不用带伞。`;
  }

  const needsSunscreen = matched.uvIndexMax >= 3;
  let uvLevel = '偏弱';
  let sunscreenAdvice = '';
  if (matched.uvIndexMax >= 8) {
    uvLevel = '极强';
    sunscreenAdvice = `紫外线指数 ${matched.uvIndexMax.toFixed(1)}（极强），强烈建议涂抹 SPF50+ 防晒霜并佩戴墨镜、遮阳帽。`;
    packing.push('SPF50+防晒霜', '墨镜/遮阳帽');
  } else if (matched.uvIndexMax >= 6) {
    uvLevel = '强';
    sunscreenAdvice = `紫外线指数 ${matched.uvIndexMax.toFixed(1)}（强），户外游览建议涂抹 SPF30+ 防晒霜并佩戴墨镜或遮阳帽。`;
    packing.push('SPF30+防晒霜', '遮阳帽/墨镜');
  } else if (matched.uvIndexMax >= 3) {
    uvLevel = '中等';
    sunscreenAdvice = `紫外线指数 ${matched.uvIndexMax.toFixed(1)}（中等），中午户外行走建议涂抹轻薄防晒乳。`;
    packing.push('日常防晒乳');
  } else {
    uvLevel = '偏弱';
    sunscreenAdvice = `紫外线指数 ${matched.uvIndexMax.toFixed(1)}（偏弱），无需刻意重度防晒，做好日常保湿即可。`;
  }

  let travelModeAdvice = '';
  if (needsUmbrella) {
    travelModeAdvice =
      params.travelMode === 'drive'
        ? '雨天路面湿滑，自驾请预留停车与拥堵时间，优先选地下车库。'
        : '当天有降雨可能，长距离路段建议优先「地铁公交」或「打车/开车」减少淋雨。';
  } else if (avgTemp >= 12 && avgTemp <= 25) {
    travelModeAdvice = '当天天气非常宜人，非常适合 CityWalk 步行探索，跨区搭配地铁更省力！';
  } else {
    travelModeAdvice = '跨区路段建议搭配地铁或开车减少户外奔波，把体力留给核心景点与美食。';
  }

  packing.push('舒适步行鞋', '充电宝');

  const butlerSummary = `${city} ${matched.weekdayLabel} ${matched.condition}，${Math.round(matched.tempMin)}°C~${Math.round(matched.tempMax)}°C。${
    needsUmbrella ? '记得带伞，' : '不用带伞，'
  }${needsSunscreen ? '注意做好防晒。' : '紫外线柔和很适合出门。'}`;

  return {
    city,
    date: matched.date,
    weekdayLabel: matched.weekdayLabel,
    daysAhead: matched.daysAhead,
    source: 'open-meteo-direct',
    weather: matched,
    weeklyPreview: days.slice(0, 14),
    needsUmbrella,
    needsSunscreen,
    uvLevel,
    outfitAdvice,
    umbrellaAdvice,
    sunscreenAdvice,
    travelModeAdvice,
    butlerSummary,
    packingChecklist: Array.from(new Set(packing)),
  };
}
