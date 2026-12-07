import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STEPS_PATH = path.resolve(__dirname, '../data/steps.json');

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
    attraction: 1600, // parks, museums, scenic areas require walking inside
    food: 280,        // restaurants require short walking / queuing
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

function readStepsDb() {
  try {
    if (fs.existsSync(STEPS_PATH)) {
      return JSON.parse(fs.readFileSync(STEPS_PATH, 'utf-8'));
    }
  } catch {
    return {};
  }
  return {};
}

function writeStepsDb(db) {
  const dir = path.dirname(STEPS_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(STEPS_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function syncDailySteps({
  deviceId = 'default',
  currentSteps = 0,
  plannedSteps = 0,
  strideCm = 72,
  completedStopIds = [],
}) {
  const db = readStepsDb();
  const today = getTodayKey();
  const key = `${deviceId}:${today}`;

  const safeCurrent = Math.max(0, Math.round(Number(currentSteps) || 0));
  const safePlanned = Math.max(0, Math.round(Number(plannedSteps) || 0));
  const remainingSteps = Math.max(0, safePlanned - safeCurrent);
  const progressPct =
    safePlanned > 0 ? Math.min(100, Math.round((safeCurrent / safePlanned) * 100)) : 0;

  const record = {
    deviceId,
    date: today,
    currentSteps: safeCurrent,
    plannedSteps: safePlanned,
    remainingSteps,
    progressPct,
    distanceKm: stepsToDistanceKm(safeCurrent, strideCm),
    remainingKm: stepsToDistanceKm(remainingSteps, strideCm),
    caloriesBurned: stepsToCalories(safeCurrent),
    completedStopIds,
    strideCm,
    updatedAt: new Date().toISOString(),
  };

  db[key] = record;
  writeStepsDb(db);
  return record;
}

export function getDailySteps(deviceId = 'default') {
  const db = readStepsDb();
  const today = getTodayKey();
  const key = `${deviceId}:${today}`;
  return (
    db[key] || {
      deviceId,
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
    }
  );
}
