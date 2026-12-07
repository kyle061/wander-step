import { execute, query, queryOne } from './db.js';
import {
  haversineMeters,
  stepsToCalories,
  stepsToDistanceKm,
  syncDailySteps,
} from './stepService.js';

export function normalizeCityName(city = '') {
  return String(city || '')
    .trim()
    .replace(/(特别行政区|自治州|地区|盟|市)$/u, '')
    .toLowerCase();
}

export function normalizeSpotName(name = '') {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·\-_()（）【】[\]「」]/g, '');
}

export function buildVisitedKey(spot) {
  const normName = normalizeSpotName(spot?.name);
  const normCity = normalizeCityName(spot?.city);
  if (normName && normCity) {
    return `${normCity}::${normName}`;
  }
  if (normName) {
    return `global::${normName}`;
  }
  return String(spot?.poiId || spot?.key || `spot_${Date.now()}`);
}

function mapVisitedRow(row) {
  return {
    key: row.spot_key,
    poiId: row.poi_id || '',
    name: row.name,
    city: row.city || '',
    district: row.district || '',
    category: row.category || 'attraction',
    address: row.address || '',
    imageUrl: row.image_url || '',
    lat: Number(row.lat || 0),
    lng: Number(row.lng || 0),
    firstVisitedAt: row.first_visited_at,
    lastVisitedAt: row.last_visited_at,
    visitCount: Number(row.visit_count || 1),
    source: row.source || 'manual',
    routeTitle: row.route_title || '',
  };
}

function mapDailyStepRow(row) {
  let completedStopIds = [];
  try {
    const parsed = JSON.parse(row.completed_stop_ids || '[]');
    if (Array.isArray(parsed)) completedStopIds = parsed;
  } catch {
    completedStopIds = [];
  }
  return {
    date: row.step_date,
    steps: Number(row.steps || 0),
    plannedSteps: Number(row.planned_steps || 0),
    strideCm: Number(row.stride_cm || 72),
    distanceKm: Number(row.distance_km || 0),
    caloriesBurned: Number(row.calories_burned || 0),
    completedStopIds,
    updatedAt: row.updated_at,
  };
}

export async function getCloudSyncState(deviceId = 'default') {
  const safeId = String(deviceId || 'default').trim() || 'default';

  const [sessionRow, visitedRows, stepRows, planRows] = await Promise.all([
    queryOne('SELECT * FROM device_sessions WHERE device_id = $1', [safeId]),
    query(
      'SELECT * FROM visited_spots WHERE device_id = $1 ORDER BY last_visited_at DESC',
      [safeId]
    ),
    query(
      'SELECT * FROM daily_steps WHERE device_id = $1 ORDER BY step_date DESC LIMIT 90',
      [safeId]
    ),
    query(
      'SELECT * FROM saved_plans WHERE device_id = $1 ORDER BY created_at DESC LIMIT 20',
      [safeId]
    ),
  ]);

  const visitedSpots = visitedRows.map(mapVisitedRow);
  const dailyStepsHistory = stepRows.map(mapDailyStepRow);
  const dailySteps = {};
  for (const item of dailyStepsHistory) {
    dailySteps[item.date] = item;
  }

  const savedPlans = [];
  for (const row of planRows) {
    try {
      const parsed = JSON.parse(row.plan_json);
      if (parsed && parsed.id) savedPlans.push(parsed);
    } catch {
      // ignore corrupted entry
    }
  }

  let activeSession = null;
  if (sessionRow?.active_session_json) {
    try {
      activeSession = JSON.parse(sessionRow.active_session_json);
    } catch {
      activeSession = null;
    }
  }

  let strideProfile = null;
  if (sessionRow?.stride_profile_json) {
    try {
      strideProfile = JSON.parse(sessionRow.stride_profile_json);
    } catch {
      strideProfile = null;
    }
  }

  return {
    deviceId: safeId,
    strideCm: Number(strideProfile?.strideCm || sessionRow?.stride_cm || 72),
    strideProfile,
    visitedSpots,
    dailySteps,
    dailyStepsHistory,
    savedPlans,
    activeSession,
    lastSyncedAt: sessionRow?.last_synced_at || null,
    lastDailyAutoSyncDate: sessionRow?.last_daily_auto_sync_date || null,
  };
}

export async function listVisitedSpots(deviceId = 'default', city = '') {
  const safeId = String(deviceId || 'default').trim() || 'default';
  const normTarget = normalizeCityName(city);

  const rows = normTarget
    ? await query(
        'SELECT * FROM visited_spots WHERE device_id = $1 AND norm_city = $2 ORDER BY last_visited_at DESC',
        [safeId, normTarget]
      )
    : await query(
        'SELECT * FROM visited_spots WHERE device_id = $1 ORDER BY last_visited_at DESC',
        [safeId]
      );

  return rows.map(mapVisitedRow);
}

export async function checkVisitedSpot(deviceId = 'default', { poiId = '', name = '', city = '', lat = 0, lng = 0 } = {}) {
  const safeId = String(deviceId || 'default').trim() || 'default';
  if (poiId) {
    const byId = await queryOne(
      'SELECT * FROM visited_spots WHERE device_id = $1 AND poi_id = $2 LIMIT 1',
      [safeId, String(poiId)]
    );
    if (byId) return mapVisitedRow(byId);
  }

  const normName = normalizeSpotName(name);
  const normCity = normalizeCityName(city);
  if (normName && normCity) {
    const byCityName = await queryOne(
      'SELECT * FROM visited_spots WHERE device_id = $1 AND norm_city = $2 AND norm_name = $3 LIMIT 1',
      [safeId, normCity, normName]
    );
    if (byCityName) return mapVisitedRow(byCityName);
  }

  if (normName) {
    const candidates = await query(
      'SELECT * FROM visited_spots WHERE device_id = $1',
      [safeId]
    );
    for (const row of candidates) {
      const sameName =
        row.norm_name === normName ||
        (row.norm_name.length >= 3 &&
          normName.length >= 3 &&
          (row.norm_name.includes(normName) || normName.includes(row.norm_name)));
      if (!sameName) continue;
      if (normCity && row.norm_city && row.norm_city === normCity) {
        return mapVisitedRow(row);
      }
      if (lat && lng && row.lat && row.lng) {
        if (haversineMeters(Number(lat), Number(lng), Number(row.lat), Number(row.lng)) <= 200) {
          return mapVisitedRow(row);
        }
      }
    }
  }
  return null;
}

export async function uploadCloudSync(payload = {}) {
  const deviceId = String(payload.deviceId || 'default').trim() || 'default';
  const nowIso = new Date().toISOString();
  const todayKey = nowIso.slice(0, 10);

  const existingSession = await queryOne(
    'SELECT * FROM device_sessions WHERE device_id = $1',
    [deviceId]
  );

  const effectiveStride =
    Number(payload.strideCm) >= 45 && Number(payload.strideCm) <= 110
      ? Math.round(Number(payload.strideCm))
      : Number(existingSession?.stride_cm || 72);

  // 1. Merge daily steps
  const incomingStepsEntries = Array.isArray(payload.dailySteps)
    ? payload.dailySteps
    : payload.dailySteps && typeof payload.dailySteps === 'object'
      ? Object.values(payload.dailySteps)
      : [];

  for (const item of incomingStepsEntries) {
    if (!item || !item.date) continue;
    await syncDailySteps({
      deviceId,
      date: String(item.date).slice(0, 10),
      currentSteps: Number(item.steps ?? item.currentSteps ?? 0),
      plannedSteps: Number(item.plannedSteps || 0),
      strideCm: effectiveStride,
      completedStopIds: Array.isArray(item.completedStopIds) ? item.completedStopIds : [],
    });
  }

  // 2. Delete explicitly unmarked visited spots
  if (Array.isArray(payload.removedVisitedKeys)) {
    for (const key of payload.removedVisitedKeys) {
      if (!key) continue;
      await execute(
        'DELETE FROM visited_spots WHERE device_id = $1 AND spot_key = $2',
        [deviceId, String(key)]
      );
    }
  }

  // 3. Upsert visited spots
  const incomingVisited = Array.isArray(payload.visitedSpots)
    ? payload.visitedSpots
    : payload.visitedSpots && typeof payload.visitedSpots === 'object'
      ? Object.values(payload.visitedSpots)
      : [];

  for (const spot of incomingVisited) {
    if (!spot || !spot.name) continue;
    const spotKey = spot.key || buildVisitedKey(spot);
    const prev = await queryOne(
      'SELECT * FROM visited_spots WHERE device_id = $1 AND spot_key = $2',
      [deviceId, spotKey]
    );

    const visitedAt = spot.lastVisitedAt || spot.visitedAt || nowIso;
    const firstVisitedAt =
      prev?.first_visited_at && prev.first_visited_at < visitedAt
        ? prev.first_visited_at
        : spot.firstVisitedAt || visitedAt;
    const lastVisitedAt =
      prev?.last_visited_at && prev.last_visited_at > visitedAt
        ? prev.last_visited_at
        : visitedAt;
    const visitCount = Math.max(1, Number(prev?.visit_count || 0), Number(spot.visitCount || 1));
    const city = spot.city || prev?.city || '';
    const normCity = normalizeCityName(city);
    const normName = normalizeSpotName(spot.name);

    await execute(
      `INSERT INTO visited_spots (
        device_id, spot_key, poi_id, name, norm_name, city, norm_city,
        district, category, address, image_url, lat, lng,
        first_visited_at, last_visited_at, visit_count, source, route_title
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18
      )
      ON CONFLICT (device_id, spot_key) DO UPDATE SET
        poi_id = EXCLUDED.poi_id,
        name = EXCLUDED.name,
        norm_name = EXCLUDED.norm_name,
        city = EXCLUDED.city,
        norm_city = EXCLUDED.norm_city,
        district = EXCLUDED.district,
        category = EXCLUDED.category,
        address = EXCLUDED.address,
        image_url = EXCLUDED.image_url,
        lat = EXCLUDED.lat,
        lng = EXCLUDED.lng,
        first_visited_at = EXCLUDED.first_visited_at,
        last_visited_at = EXCLUDED.last_visited_at,
        visit_count = EXCLUDED.visit_count,
        source = EXCLUDED.source,
        route_title = EXCLUDED.route_title`,
      [
        deviceId,
        spotKey,
        spot.poiId || prev?.poi_id || '',
        spot.name,
        normName,
        city,
        normCity,
        spot.district || prev?.district || '',
        spot.category || prev?.category || 'attraction',
        spot.address || prev?.address || '',
        spot.imageUrl || prev?.image_url || '',
        Number.isFinite(Number(spot.lat)) ? Number(spot.lat) : Number(prev?.lat || 0),
        Number.isFinite(Number(spot.lng)) ? Number(spot.lng) : Number(prev?.lng || 0),
        firstVisitedAt,
        lastVisitedAt,
        visitCount,
        spot.source || prev?.source || 'manual',
        spot.routeTitle || prev?.route_title || '',
      ]
    );
  }

  // 4. Upsert saved plans (keep newest 20 per device)
  if (Array.isArray(payload.savedPlans)) {
    for (const plan of payload.savedPlans) {
      if (!plan?.id) continue;
      await execute(
        `INSERT INTO saved_plans (
          device_id, plan_id, city, title, plan_json, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (device_id, plan_id) DO UPDATE SET
          city = EXCLUDED.city,
          title = EXCLUDED.title,
          plan_json = EXCLUDED.plan_json,
          updated_at = EXCLUDED.updated_at`,
        [
          deviceId,
          String(plan.id),
          String(plan.city || ''),
          String(plan.title || ''),
          JSON.stringify(plan),
          String(plan.createdAt || nowIso),
          nowIso,
        ]
      );
    }
  }

  // 5. Upsert device session & active background route state
  let nextActiveSessionJson = existingSession?.active_session_json || null;
  if (payload.activeSession !== undefined) {
    let prevUpdated = '';
    if (existingSession?.active_session_json) {
      try {
        prevUpdated = JSON.parse(existingSession.active_session_json)?.updatedAt || '';
      } catch {
        prevUpdated = '';
      }
    }
    const incomingUpdated =
      payload.activeSession?.updatedAt || payload.activeSessionUpdatedAt || nowIso;
    if (!prevUpdated || incomingUpdated >= prevUpdated) {
      nextActiveSessionJson = payload.activeSession ? JSON.stringify(payload.activeSession) : null;
    }
  }

  const nextDailyDawnDate =
    payload.syncTrigger === 'daily_dawn'
      ? todayKey
      : existingSession?.last_daily_auto_sync_date || null;

  let nextStrideProfileJson = existingSession?.stride_profile_json || null;
  if (payload.strideProfile && typeof payload.strideProfile === 'object') {
    nextStrideProfileJson = JSON.stringify(payload.strideProfile);
  }

  await execute(
    `INSERT INTO device_sessions (
      device_id, stride_cm, stride_profile_json, active_session_json, last_synced_at,
      last_daily_auto_sync_date, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (device_id) DO UPDATE SET
      stride_cm = EXCLUDED.stride_cm,
      stride_profile_json = EXCLUDED.stride_profile_json,
      active_session_json = EXCLUDED.active_session_json,
      last_synced_at = EXCLUDED.last_synced_at,
      last_daily_auto_sync_date = EXCLUDED.last_daily_auto_sync_date,
      updated_at = EXCLUDED.updated_at`,
    [
      deviceId,
      effectiveStride,
      nextStrideProfileJson,
      nextActiveSessionJson,
      nowIso,
      nextDailyDawnDate,
      nowIso,
    ]
  );

  return getCloudSyncState(deviceId);
}
