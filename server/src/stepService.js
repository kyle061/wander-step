import { execute, queryOne } from './db.js';

/**
 * Haversine distance in meters between two WGS84/GCJ02 coordinates.
 */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Convert walking meters to estimated step count.
 * strideCm defaults to 72cm (0.72m per step).
 */
export function metersToSteps(meters, strideCm = 72) {
  const strideM = Math.max(0.45, Math.min(1.1, strideCm / 100));
  return Math.round(meters / strideM);
}

/**
 * Estimate in-venue exploration steps based on POI category and intensity.
 */
export function estimateVenueSteps(poiType, intensity = 'balanced') {
  const baseByType = {
    attraction: 1600,
    food: 280,
  };
  const intensityFactor = {
    high: 1.35,
    balanced: 1.1,
    relaxed: 0.85,
    foodie: 0.95,
  };
  const base = baseByType[poiType] ?? 600;
  return Math.round(base * (intensityFactor[intensity] ?? 1.0));
}

export function stepsToCalories(steps) {
  return Math.round(steps * 0.042);
}

export function stepsToDistanceKm(steps, strideCm = 72) {
  return Number(((steps * (strideCm / 100)) / 1000).toFixed(2));
}

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

function parseJsonArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function syncDailySteps({
  deviceId = 'default',
  currentSteps = 0,
  plannedSteps = 0,
  strideCm = 72,
  completedStopIds = [],
  date = null,
}) {
  const safeDeviceId = String(deviceId || 'default').trim() || 'default';
  const stepDate = date ? String(date).slice(0, 10) : getTodayKey();
  const safeStride = Math.max(45, Math.min(110, Math.round(Number(strideCm) || 72)));
  const incomingSteps = Math.max(0, Math.round(Number(currentSteps) || 0));
  const incomingPlanned = Math.max(0, Math.round(Number(plannedSteps) || 0));
  const nowIso = new Date().toISOString();

  const existing = await queryOne(
    'SELECT * FROM daily_steps WHERE device_id = $1 AND step_date = $2',
    [safeDeviceId, stepDate]
  );

  const safeCurrent = Math.max(Number(existing?.steps || 0), incomingSteps);
  const safePlanned = Math.max(Number(existing?.planned_steps || 0), incomingPlanned);
  const mergedStops = Array.from(
    new Set([
      ...parseJsonArray(existing?.completed_stop_ids),
      ...(Array.isArray(completedStopIds) ? completedStopIds : []),
    ])
  );

  const remainingSteps = Math.max(0, safePlanned - safeCurrent);
  const progressPct =
    safePlanned > 0 ? Math.min(100, Math.round((safeCurrent / safePlanned) * 100)) : 0;
  const distanceKm = stepsToDistanceKm(safeCurrent, safeStride);
  const caloriesBurned = stepsToCalories(safeCurrent);

  await execute(
    `INSERT INTO daily_steps (
      device_id, step_date, steps, planned_steps, stride_cm,
      distance_km, calories_burned, completed_stop_ids, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    ON CONFLICT (device_id, step_date) DO UPDATE SET
      steps = EXCLUDED.steps,
      planned_steps = EXCLUDED.planned_steps,
      stride_cm = EXCLUDED.stride_cm,
      distance_km = EXCLUDED.distance_km,
      calories_burned = EXCLUDED.calories_burned,
      completed_stop_ids = EXCLUDED.completed_stop_ids,
      updated_at = EXCLUDED.updated_at`,
    [
      safeDeviceId,
      stepDate,
      safeCurrent,
      safePlanned,
      safeStride,
      distanceKm,
      caloriesBurned,
      JSON.stringify(mergedStops),
      nowIso,
    ]
  );

  return {
    deviceId: safeDeviceId,
    date: stepDate,
    currentSteps: safeCurrent,
    plannedSteps: safePlanned,
    remainingSteps,
    progressPct,
    distanceKm,
    remainingKm: stepsToDistanceKm(remainingSteps, safeStride),
    caloriesBurned,
    completedStopIds: mergedStops,
    strideCm: safeStride,
    updatedAt: nowIso,
  };
}

export async function getDailySteps(deviceId = 'default') {
  const safeDeviceId = String(deviceId || 'default').trim() || 'default';
  const today = getTodayKey();
  const row = await queryOne(
    'SELECT * FROM daily_steps WHERE device_id = $1 AND step_date = $2',
    [safeDeviceId, today]
  );

  if (!row) {
    return {
      deviceId: safeDeviceId,
      date: today,
      currentSteps: 0,
      plannedSteps: 0,
      remainingSteps: 0,
      progressPct: 0,
      distanceKm: 0,
      remainingKm: 0,
      caloriesBurned: 0,
      completedStopIds: [],
      strideCm: 72,
      updatedAt: null,
    };
  }

  const currentSteps = Number(row.steps || 0);
  const plannedSteps = Number(row.planned_steps || 0);
  const strideCm = Number(row.stride_cm || 72);
  const remainingSteps = Math.max(0, plannedSteps - currentSteps);
  const progressPct =
    plannedSteps > 0 ? Math.min(100, Math.round((currentSteps / plannedSteps) * 100)) : 0;

  return {
    deviceId: safeDeviceId,
    date: row.step_date,
    currentSteps,
    plannedSteps,
    remainingSteps,
    progressPct,
    distanceKm: Number(row.distance_km || 0),
    remainingKm: stepsToDistanceKm(remainingSteps, strideCm),
    caloriesBurned: Number(row.calories_burned || 0),
    completedStopIds: parseJsonArray(row.completed_stop_ids),
    strideCm,
    updatedAt: row.updated_at || null,
  };
}
