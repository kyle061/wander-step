import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  appendLog,
  getPublicAdminConfig,
  loadConfig,
  readLogs,
  saveConfig,
} from './configStore.js';
import { fetchNearbyPois, geocodeDestination, testAmapConnection } from './amapService.js';
import { getPoiRichDetail } from './poiDetailService.js';
import { generateRoutePlan, testAiConnection } from './aiPlannerService.js';
import { getDailySteps, syncDailySteps } from './stepService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Serve Admin Dashboard at /admin and App Store legal pages at /privacy, /support
const adminDir = path.resolve(__dirname, '../public/admin');
const legalDir = path.resolve(__dirname, '../public/legal');
app.use('/admin', express.static(adminDir));
app.get('/privacy', (_req, res) => {
  res.sendFile(path.join(legalDir, 'privacy.html'));
});
app.get('/support', (_req, res) => {
  res.sendFile(path.join(legalDir, 'support.html'));
});
app.get('/', (_req, res) => {
  res.redirect('/admin');
});

// Optional production admin password protection (set ADMIN_PASSWORD env var when deploying publicly)
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
function requireAdminAuth(req, res, next) {
  if (!ADMIN_PASSWORD) return next();
  const provided = req.headers['x-admin-password'] || '';
  if (provided !== ADMIN_PASSWORD) {
    return res.status(401).json({ ok: false, error: '需要管理员密码验证' });
  }
  return next();
}

// Health check
app.get('/api/health', (_req, res) => {
  const cfg = loadConfig();
  res.json({
    ok: true,
    service: 'wander-step-server',
    aiConfigured: Boolean(cfg.ai.apiKey),
    amapConfigured: Boolean(cfg.amap.webServiceKey),
    adminProtected: Boolean(ADMIN_PASSWORD),
    timestamp: new Date().toISOString(),
  });
});

// ========================
// Admin Configuration APIs
// ========================
app.use('/api/admin', requireAdminAuth);
app.get('/api/admin/config', (_req, res) => {
  res.json({
    ok: true,
    config: getPublicAdminConfig(),
  });
});

app.put('/api/admin/config', (req, res) => {
  try {
    saveConfig(req.body || {});
    appendLog({
      type: 'config_update',
      status: 'ok',
      summary: '管理员更新了 AI Token / 高德地图配置',
    });
    res.json({
      ok: true,
      config: getPublicAdminConfig(),
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/test-ai', async (req, res) => {
  const saved = loadConfig();
  const bodyAi = req.body?.ai || {};
  const effectiveAi = {
    ...saved.ai,
    ...bodyAi,
    apiKey:
      bodyAi.apiKey && !bodyAi.apiKey.includes('****')
        ? bodyAi.apiKey
        : saved.ai.apiKey,
  };
  const result = await testAiConnection(effectiveAi);
  appendLog({
    type: 'test_ai',
    status: result.ok ? 'ok' : 'error',
    summary: result.message,
  });
  res.json(result);
});

app.post('/api/admin/test-amap', async (req, res) => {
  const saved = loadConfig();
  const rawKey = req.body?.webServiceKey;
  const effectiveKey =
    rawKey && !rawKey.includes('****') ? rawKey : saved.amap.webServiceKey;
  const result = await testAmapConnection(effectiveKey);
  appendLog({
    type: 'test_amap',
    status: result.ok ? 'ok' : 'error',
    summary: result.message,
  });
  res.json(result);
});

app.get('/api/admin/logs', (_req, res) => {
  res.json({ ok: true, logs: readLogs() });
});

// ========================
// Mobile App APIs
// ========================

// Public client config (non-secret: JS map key for WebView if configured + stride defaults)
app.get('/api/client-config', (_req, res) => {
  const cfg = loadConfig();
  res.json({
    ok: true,
    aiConfigured: Boolean(cfg.ai.apiKey),
    amapConfigured: Boolean(cfg.amap.webServiceKey),
    amapJsApiKey: cfg.amap.jsApiKey || '',
    amapJsSecurityCode: cfg.amap.jsSecurityCode || '',
    defaultStrideCm: cfg.planner.defaultStrideCm,
    intensityProfiles: cfg.planner.intensityProfiles,
  });
});

// Geocode a typed destination (city, district, scenic area, landmark)
app.get('/api/geocode', async (req, res) => {
  try {
    const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
    if (!query) {
      return res.status(400).json({ ok: false, error: '请输入要搜索的目的地名称' });
    }
    const cfg = loadConfig();
    const location = await geocodeDestination(query, cfg.amap.webServiceKey);
    appendLog({
      type: 'geocode',
      status: 'ok',
      summary: `目的地解析「${query}」-> ${location.city} (${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}) [${location.source}]`,
    });
    res.json({ ok: true, location });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Nearby / Whole-City & Keyword Search for Must-Eat & Attractions
app.get('/api/nearby', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ ok: false, error: '需要有效的 lat 和 lng 经纬度参数' });
    }
    const cfg = loadConfig();
    const radius = parseInt(req.query.radius, 10) || cfg.amap.defaultRadiusMeters || 5000;
    const strideCm = parseInt(req.query.strideCm, 10) || cfg.planner.defaultStrideCm || 72;
    const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : '';
    const scope = req.query.scope === 'city' ? 'city' : 'nearby';
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const page = parseInt(req.query.page, 10) || 1;
    const pageSize = parseInt(req.query.pageSize, 10) || 15;

    const result = await fetchNearbyPois({
      lat,
      lng,
      radius,
      keyword,
      scope,
      city,
      page,
      pageSize,
      strideCm,
      amapKey: cfg.amap.webServiceKey,
      aiConfig: cfg.ai,
    });

    appendLog({
      type: 'nearby_query',
      status: 'ok',
      summary: `[${scope === 'city' ? '全城' : '附近'} 第${page}页] (${lat.toFixed(4)}, ${lng.toFixed(4)}) ${keyword ? `搜索「${keyword}」` : ''}-> ${result.location.city} · 返回 ${result.pois.length} 条 [${result.source}]`,
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// In-App Rich POI Detail (Baidu Baike + AI Guide + Exact-Match Photos)
app.post('/api/poi-detail', async (req, res) => {
  try {
    const { poi, city = '' } = req.body || {};
    if (!poi?.name) {
      return res.status(400).json({ ok: false, error: '缺少地点信息' });
    }
    const cfg = loadConfig();
    const detail = await getPoiRichDetail({
      poi,
      city,
      aiConfig: cfg.ai,
    });
    res.json({ ok: true, detail });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// AI + AMap Itinerary & Step Planner
app.post('/api/plan', async (req, res) => {
  try {
    const {
      lat,
      lng,
      intensity = 'balanced',
      selectedPoiIds = [],
      userPreference = '',
      strideCm,
      pois: providedPois,
      city: providedCity,
    } = req.body || {};

    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return res.status(400).json({ ok: false, error: '请提供当前 GPS 经纬度 (lat, lng)' });
    }

    const cfg = loadConfig();
    const effectiveStride = Number(strideCm) || cfg.planner.defaultStrideCm || 72;

    let pois = Array.isArray(providedPois) && providedPois.length > 0 ? providedPois : null;
    let city = providedCity || '当前城市';

    if (!pois) {
      const nearby = await fetchNearbyPois({
        lat: Number(lat),
        lng: Number(lng),
        radius: cfg.amap.defaultRadiusMeters || 5000,
        strideCm: effectiveStride,
        amapKey: cfg.amap.webServiceKey,
      });
      pois = nearby.pois;
      city = nearby.location.city;
    }

    const plan = await generateRoutePlan({
      origin: { lat: Number(lat), lng: Number(lng) },
      city,
      pois,
      intensity,
      selectedPoiIds,
      userPreference,
      strideCm: effectiveStride,
      aiConfig: cfg.ai,
      amapKey: cfg.amap.webServiceKey,
    });

    appendLog({
      type: 'route_plan',
      status: 'ok',
      summary: `生成「${plan.intensityLabel}」路线：${plan.title}（约 ${plan.metrics.totalEstimatedSteps} 步 · ${plan.aiPowered ? 'AI驱动' : '本地智能算法'}）`,
    });

    res.json({ ok: true, plan });
  } catch (err) {
    appendLog({ type: 'route_plan', status: 'error', summary: err.message });
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Step Tracking & Remaining Steps Sync
app.get('/api/steps/summary', (req, res) => {
  const deviceId = String(req.query.deviceId || 'default');
  res.json({ ok: true, summary: getDailySteps(deviceId) });
});

app.post('/api/steps/sync', (req, res) => {
  const summary = syncDailySteps(req.body || {});
  res.json({ ok: true, summary });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 步履寻味 (WanderStep) 后端服务已启动`);
  console.log(`   - 管理后台: http://localhost:${PORT}/admin`);
  console.log(`   - API 地址: http://localhost:${PORT}/api/health\n`);
});
