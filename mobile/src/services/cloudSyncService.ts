import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import {
  ActiveRouteSession,
  CloudSyncState,
  DailyStepRecord,
  Poi,
  RoutePlan,
  StrideProfile,
  VisitedSpot,
} from '../types';
import { fetchCloudSyncState, uploadCloudSyncPayload } from './api';
import { loadLocalStrideProfile, saveLocalStrideProfile } from './strideCalibrationService';

export const WANDER_STEP_AUTO_SYNC_TASK = 'WANDER_STEP_AUTO_SYNC_TASK';

const KEY_DEVICE_ID = '@wander_step:device_id';
const KEY_VISITED_SPOTS = '@wander_step:visited_spots_v1';
const KEY_DAILY_STEPS_HISTORY = '@wander_step:daily_steps_history_v1';
const KEY_SAVED_PLANS = '@wander_step:saved_plans_v1';
const KEY_ACTIVE_SESSION = '@wander_step:active_route_session_v1';
const KEY_SYNC_META = '@wander_step:sync_meta_v1';
const KEY_STRIDE_CM = '@wander_step:stride_cm_v1';

export interface SyncMeta {
  lastSyncedAt: string | null;
  lastDailyDawnSyncDate: string | null;
  pendingDirty: boolean;
  removedVisitedKeys: string[];
  removedPlanIds: string[];
}

export function getTodayDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function normalizeCityName(city = ''): string {
  return String(city || '')
    .trim()
    .replace(/(特别行政区|自治州|地区|盟|市)$/u, '')
    .toLowerCase();
}

export function normalizeSpotName(name = ''): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·\-_()（）【】[\]「」]/g, '');
}

export function buildVisitedKey(spot: { name?: string; city?: string; poiId?: string; id?: string }): string {
  const normName = normalizeSpotName(spot.name);
  const normCity = normalizeCityName(spot.city);
  if (normName && normCity) {
    return `${normCity}::${normName}`;
  }
  if (normName) {
    return `global::${normName}`;
  }
  return spot.poiId || spot.id || `spot_${Date.now()}`;
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function findVisitedSpotMatch(
  poi: Pick<Poi, 'id' | 'name' | 'lat' | 'lng'>,
  visitedSpots: VisitedSpot[],
  fallbackCity = ''
): VisitedSpot | null {
  if (!visitedSpots.length) return null;
  const normTargetName = normalizeSpotName(poi.name);
  const normTargetCity = normalizeCityName(fallbackCity);

  for (const spot of visitedSpots) {
    if (poi.id && spot.poiId && spot.poiId === poi.id) {
      return spot;
    }
    const normSpotName = normalizeSpotName(spot.name);
    if (!normSpotName || !normTargetName) continue;

    const sameName =
      normSpotName === normTargetName ||
      (normSpotName.length >= 3 &&
        normTargetName.length >= 3 &&
        (normSpotName.includes(normTargetName) || normTargetName.includes(normSpotName)));

    if (!sameName) continue;

    const normSpotCity = normalizeCityName(spot.city);
    if (normTargetCity && normSpotCity && normTargetCity === normSpotCity) {
      return spot;
    }

    if (poi.lat && poi.lng && spot.lat && spot.lng) {
      const dist = haversineMeters(poi.lat, poi.lng, spot.lat, spot.lng);
      if (dist <= 200) {
        return spot;
      }
    }
  }
  return null;
}

export function getVisitedSpotsInCity(visitedSpots: VisitedSpot[], city: string): VisitedSpot[] {
  const target = normalizeCityName(city);
  if (!target) return [];
  return visitedSpots.filter((spot) => normalizeCityName(spot.city) === target);
}

export function formatVisitDateShort(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  if (
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate()
  ) {
    return '今天去过';
  }
  if (d.getFullYear() === today.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日去过`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}去过`;
}

export async function getOrCreateDeviceId(): Promise<string> {
  try {
    const existing = await AsyncStorage.getItem(KEY_DEVICE_ID);
    if (existing) return existing;
    const generated = `ws_${Platform.OS}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    await AsyncStorage.setItem(KEY_DEVICE_ID, generated);
    return generated;
  } catch {
    return 'mobile-user';
  }
}

export async function loadSyncMeta(): Promise<SyncMeta> {
  try {
    const raw = await AsyncStorage.getItem(KEY_SYNC_META);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        lastSyncedAt: parsed.lastSyncedAt || null,
        lastDailyDawnSyncDate: parsed.lastDailyDawnSyncDate || null,
        pendingDirty: Boolean(parsed.pendingDirty),
        removedVisitedKeys: Array.isArray(parsed.removedVisitedKeys) ? parsed.removedVisitedKeys : [],
        removedPlanIds: Array.isArray(parsed.removedPlanIds) ? parsed.removedPlanIds : [],
      };
    }
  } catch {
    // ignore
  }
  return {
    lastSyncedAt: null,
    lastDailyDawnSyncDate: null,
    pendingDirty: false,
    removedVisitedKeys: [],
    removedPlanIds: [],
  };
}

export async function saveSyncMeta(patch: Partial<SyncMeta>): Promise<SyncMeta> {
  const current = await loadSyncMeta();
  const next: SyncMeta = { ...current, ...patch };
  try {
    await AsyncStorage.setItem(KEY_SYNC_META, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export async function loadLocalStrideCm(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(KEY_STRIDE_CM);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 45 && num <= 110) return num;
  } catch {
    // ignore
  }
  return 72;
}

export async function saveLocalStrideCm(strideCm: number): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_STRIDE_CM, String(strideCm));
  } catch {
    // ignore
  }
}

export async function loadLocalVisitedSpots(): Promise<VisitedSpot[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY_VISITED_SPOTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export async function saveLocalVisitedSpots(spots: VisitedSpot[]): Promise<void> {
  try {
    const sorted = [...spots].sort((a, b) =>
      String(b.lastVisitedAt || '').localeCompare(String(a.lastVisitedAt || ''))
    );
    await AsyncStorage.setItem(KEY_VISITED_SPOTS, JSON.stringify(sorted));
  } catch {
    // ignore
  }
}

export async function recordVisitedSpotLocal(params: {
  poi: Pick<Poi, 'id' | 'name' | 'category' | 'address' | 'imageUrl' | 'lat' | 'lng'>;
  city: string;
  district?: string;
  source: 'auto' | 'manual';
  routeTitle?: string;
}): Promise<VisitedSpot[]> {
  const current = await loadLocalVisitedSpots();
  const nowIso = new Date().toISOString();
  const key = buildVisitedKey({
    poiId: params.poi.id,
    name: params.poi.name,
    city: params.city,
  });

  const idx = current.findIndex(
    (item) => item.key === key || (params.poi.id && item.poiId === params.poi.id)
  );

  let next: VisitedSpot[];
  if (idx >= 0) {
    const prev = current[idx];
    const lastTs = new Date(prev.lastVisitedAt).getTime();
    // Avoid inflating visitCount if checked in again within 2 hours
    const shouldIncrement = Number.isNaN(lastTs) || Date.now() - lastTs > 2 * 60 * 60 * 1000;
    const updated: VisitedSpot = {
      ...prev,
      poiId: params.poi.id || prev.poiId,
      city: params.city || prev.city,
      district: params.district || prev.district,
      address: params.poi.address || prev.address,
      imageUrl: params.poi.imageUrl || prev.imageUrl,
      lat: params.poi.lat || prev.lat,
      lng: params.poi.lng || prev.lng,
      lastVisitedAt: nowIso,
      visitCount: shouldIncrement ? prev.visitCount + 1 : prev.visitCount,
      source: params.source,
      routeTitle: params.routeTitle || prev.routeTitle,
    };
    next = [updated, ...current.filter((_, i) => i !== idx)];
  } else {
    const created: VisitedSpot = {
      key,
      poiId: params.poi.id,
      name: params.poi.name,
      city: params.city || '当前城市',
      district: params.district || '',
      category: params.poi.category || 'attraction',
      address: params.poi.address || '',
      imageUrl: params.poi.imageUrl || '',
      lat: params.poi.lat,
      lng: params.poi.lng,
      firstVisitedAt: nowIso,
      lastVisitedAt: nowIso,
      visitCount: 1,
      source: params.source,
      routeTitle: params.routeTitle || '',
    };
    next = [created, ...current];
  }

  await saveLocalVisitedSpots(next);
  const meta = await loadSyncMeta();
  await saveSyncMeta({
    pendingDirty: true,
    removedVisitedKeys: meta.removedVisitedKeys.filter((k) => k !== key),
  });
  return next;
}

export async function removeVisitedSpotLocal(key: string): Promise<VisitedSpot[]> {
  const current = await loadLocalVisitedSpots();
  const next = current.filter((item) => item.key !== key);
  await saveLocalVisitedSpots(next);
  const meta = await loadSyncMeta();
  const removed = Array.from(new Set([...meta.removedVisitedKeys, key]));
  await saveSyncMeta({ pendingDirty: true, removedVisitedKeys: removed });
  return next;
}

export async function loadLocalDailyStepsHistory(): Promise<Record<string, DailyStepRecord>> {
  try {
    const raw = await AsyncStorage.getItem(KEY_DAILY_STEPS_HISTORY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

export async function upsertLocalDailySteps(record: {
  date?: string;
  steps: number;
  plannedSteps: number;
  strideCm: number;
  completedStopIds: string[];
}): Promise<Record<string, DailyStepRecord>> {
  const history = await loadLocalDailyStepsHistory();
  const date = record.date || getTodayDateStr();
  const prev = history[date];
  const mergedSteps = Math.max(prev?.steps || 0, Math.max(0, Math.round(record.steps || 0)));
  const mergedPlanned = Math.max(
    prev?.plannedSteps || 0,
    Math.max(0, Math.round(record.plannedSteps || 0))
  );
  const mergedStops = Array.from(
    new Set([...(prev?.completedStopIds || []), ...(record.completedStopIds || [])])
  );

  history[date] = {
    date,
    steps: mergedSteps,
    plannedSteps: mergedPlanned,
    strideCm: record.strideCm || 72,
    completedStopIds: mergedStops,
    updatedAt: new Date().toISOString(),
  };

  // Keep last 90 days locally
  const keys = Object.keys(history).sort().reverse().slice(0, 90);
  const trimmed: Record<string, DailyStepRecord> = {};
  for (const k of keys) trimmed[k] = history[k];

  try {
    await AsyncStorage.setItem(KEY_DAILY_STEPS_HISTORY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
  await saveSyncMeta({ pendingDirty: true });
  return trimmed;
}

export async function loadLocalSavedPlans(): Promise<RoutePlan[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY_SAVED_PLANS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export async function saveLocalPlan(plan: RoutePlan): Promise<RoutePlan[]> {
  const existing = await loadLocalSavedPlans();
  const filtered = existing.filter((p) => p.id !== plan.id);
  const next = [plan, ...filtered].slice(0, 20);
  try {
    await AsyncStorage.setItem(KEY_SAVED_PLANS, JSON.stringify(next));
  } catch {
    // ignore
  }
  const meta = await loadSyncMeta();
  await saveSyncMeta({
    pendingDirty: true,
    removedPlanIds: meta.removedPlanIds.filter((id) => id !== plan.id),
  });
  return next;
}

export async function removeLocalPlan(planId: string): Promise<RoutePlan[]> {
  const existing = await loadLocalSavedPlans();
  const next = existing.filter((p) => p.id !== planId);
  try {
    await AsyncStorage.setItem(KEY_SAVED_PLANS, JSON.stringify(next));
  } catch {
    // ignore
  }
  const meta = await loadSyncMeta();
  await saveSyncMeta({
    pendingDirty: true,
    removedPlanIds: Array.from(new Set([...meta.removedPlanIds, planId])),
  });
  return next;
}

export async function loadLocalActiveSession(): Promise<ActiveRouteSession | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY_ACTIVE_SESSION);
    if (raw) {
      const parsed: ActiveRouteSession = JSON.parse(raw);
      if (parsed && parsed.plan && Array.isArray(parsed.plan.stops)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveLocalActiveSession(session: ActiveRouteSession | null): Promise<void> {
  try {
    if (session) {
      await AsyncStorage.setItem(KEY_ACTIVE_SESSION, JSON.stringify(session));
    } else {
      await AsyncStorage.removeItem(KEY_ACTIVE_SESSION);
    }
  } catch {
    // ignore
  }
  await saveSyncMeta({ pendingDirty: true });
}

function mergeVisitedLists(
  local: VisitedSpot[],
  remote: VisitedSpot[],
  removedKeys: string[]
): VisitedSpot[] {
  const removedSet = new Set(removedKeys);
  const map = new Map<string, VisitedSpot>();
  for (const item of remote || []) {
    if (!item?.key || removedSet.has(item.key)) continue;
    map.set(item.key, item);
  }
  for (const item of local || []) {
    if (!item?.key || removedSet.has(item.key)) continue;
    const prev = map.get(item.key);
    if (!prev) {
      map.set(item.key, item);
    } else {
      const latest =
        String(item.lastVisitedAt) >= String(prev.lastVisitedAt) ? item : prev;
      const earliestFirst =
        String(item.firstVisitedAt) <= String(prev.firstVisitedAt)
          ? item.firstVisitedAt
          : prev.firstVisitedAt;
      map.set(item.key, {
        ...prev,
        ...latest,
        firstVisitedAt: earliestFirst,
        visitCount: Math.max(prev.visitCount || 1, item.visitCount || 1),
      });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.lastVisitedAt || '').localeCompare(String(a.lastVisitedAt || ''))
  );
}

function mergeDailyStepsMaps(
  local: Record<string, DailyStepRecord>,
  remote: Record<string, DailyStepRecord>
): Record<string, DailyStepRecord> {
  const merged: Record<string, DailyStepRecord> = { ...(remote || {}) };
  for (const [date, item] of Object.entries(local || {})) {
    const prev = merged[date];
    if (!prev) {
      merged[date] = item;
    } else {
      merged[date] = {
        ...prev,
        ...item,
        steps: Math.max(prev.steps || 0, item.steps || 0),
        plannedSteps: Math.max(prev.plannedSteps || 0, item.plannedSteps || 0),
        completedStopIds: Array.from(
          new Set([...(prev.completedStopIds || []), ...(item.completedStopIds || [])])
        ),
      };
    }
  }
  return merged;
}

function mergePlans(local: RoutePlan[], remote: RoutePlan[], removedIds: string[] = []): RoutePlan[] {
  const removedSet = new Set(removedIds);
  const map = new Map<string, RoutePlan>();
  for (const p of remote || []) {
    if (p?.id && !removedSet.has(p.id)) map.set(p.id, p);
  }
  for (const p of local || []) {
    if (p?.id && !removedSet.has(p.id)) map.set(p.id, p);
  }
  return Array.from(map.values())
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 20);
}

export interface HydratedCloudData {
  deviceId: string;
  strideProfile: StrideProfile;
  visitedSpots: VisitedSpot[];
  dailySteps: Record<string, DailyStepRecord>;
  savedPlans: RoutePlan[];
  activeSession: ActiveRouteSession | null;
  lastSyncedAt: string | null;
}

export async function loadLocalSnapshot(): Promise<HydratedCloudData> {
  const [deviceId, strideProfile, visitedSpots, dailySteps, savedPlans, activeSession, meta] =
    await Promise.all([
      getOrCreateDeviceId(),
      loadLocalStrideProfile(),
      loadLocalVisitedSpots(),
      loadLocalDailyStepsHistory(),
      loadLocalSavedPlans(),
      loadLocalActiveSession(),
      loadSyncMeta(),
    ]);
  return {
    deviceId,
    strideProfile,
    visitedSpots,
    dailySteps,
    savedPlans,
    activeSession,
    lastSyncedAt: meta.lastSyncedAt,
  };
}

export async function hydrateFromCloud(): Promise<HydratedCloudData> {
  const local = await loadLocalSnapshot();
  const meta = await loadSyncMeta();
  try {
    const res = await fetchCloudSyncState(local.deviceId);
    const remote: CloudSyncState = res.state;
    const mergedVisited = mergeVisitedLists(
      local.visitedSpots,
      remote.visitedSpots || [],
      meta.removedVisitedKeys
    );
    const mergedSteps = local.dailySteps;
    const mergedPlans = mergePlans(local.savedPlans, remote.savedPlans || [], meta.removedPlanIds);
    const mergedActive =
      local.activeSession && remote.activeSession
        ? String(local.activeSession.updatedAt || '') >= String(remote.activeSession.updatedAt || '')
          ? local.activeSession
          : remote.activeSession
        : local.activeSession || remote.activeSession || null;

    const mergedStride =
      remote.strideProfile &&
      (remote.strideProfile.sampleCount > local.strideProfile.sampleCount ||
        (remote.strideProfile.calibratedAt &&
          String(remote.strideProfile.calibratedAt) > String(local.strideProfile.calibratedAt || '')))
        ? remote.strideProfile
        : local.strideProfile;

    await Promise.all([
      saveLocalStrideProfile(mergedStride),
      saveLocalStrideCm(mergedStride.strideCm),
      saveLocalVisitedSpots(mergedVisited),
      AsyncStorage.setItem(KEY_DAILY_STEPS_HISTORY, JSON.stringify(mergedSteps)),
      AsyncStorage.setItem(KEY_SAVED_PLANS, JSON.stringify(mergedPlans)),
      mergedActive
        ? AsyncStorage.setItem(KEY_ACTIVE_SESSION, JSON.stringify(mergedActive))
        : Promise.resolve(),
      saveSyncMeta({ lastSyncedAt: remote.lastSyncedAt || meta.lastSyncedAt }),
    ]);

    return {
      deviceId: local.deviceId,
      strideProfile: mergedStride,
      visitedSpots: mergedVisited,
      dailySteps: mergedSteps,
      savedPlans: mergedPlans,
      activeSession: mergedActive,
      lastSyncedAt: remote.lastSyncedAt || meta.lastSyncedAt,
    };
  } catch {
    return local;
  }
}

let uploadInFlight: Promise<HydratedCloudData | null> | null = null;

export async function performCloudUpload(
  trigger: 'realtime' | 'background_idle' | 'daily_dawn' = 'background_idle'
): Promise<HydratedCloudData | null> {
  if (uploadInFlight) return uploadInFlight;

  uploadInFlight = (async () => {
    try {
      const [local, meta, strideCm] = await Promise.all([
        loadLocalSnapshot(),
        loadSyncMeta(),
        loadLocalStrideCm(),
      ]);

      // Steps and raw health step samples NEVER leave the device!
      // Only sync strideCm scalar, visited footprints, saved plans, and active session status.
      const res = await uploadCloudSyncPayload({
        deviceId: local.deviceId,
        strideCm: local.strideProfile.strideCm || strideCm,
        visitedSpots: local.visitedSpots,
        removedVisitedKeys: meta.removedVisitedKeys,
        savedPlans: local.savedPlans,
        removedPlanIds: meta.removedPlanIds,
        activeSession: local.activeSession,
        activeSessionUpdatedAt: local.activeSession?.updatedAt || new Date().toISOString(),
        syncTrigger: trigger,
      });

      const remote = res.state;
      const mergedVisited = mergeVisitedLists(local.visitedSpots, remote.visitedSpots || [], []);
      const mergedSteps = local.dailySteps;
      const mergedPlans = mergePlans(local.savedPlans, remote.savedPlans || [], []);
      const today = getTodayDateStr();
      const hour = new Date().getHours();
      const isDawnWindow = hour >= 0 && hour < 6;

      await Promise.all([
        saveLocalVisitedSpots(mergedVisited),
        AsyncStorage.setItem(KEY_SAVED_PLANS, JSON.stringify(mergedPlans)),
        saveSyncMeta({
          pendingDirty: false,
          removedVisitedKeys: [],
          removedPlanIds: [],
          lastSyncedAt: res.syncedAt,
          lastDailyDawnSyncDate:
            trigger === 'daily_dawn' || isDawnWindow ? today : meta.lastDailyDawnSyncDate,
        }),
      ]);

      return {
        deviceId: local.deviceId,
        strideProfile: local.strideProfile,
        visitedSpots: mergedVisited,
        dailySteps: mergedSteps,
        savedPlans: mergedPlans,
        activeSession: local.activeSession,
        lastSyncedAt: res.syncedAt,
      };
    } catch {
      return null;
    } finally {
      uploadInFlight = null;
    }
  })();

  return uploadInFlight;
}

// Register top-level background fetch task for daily early-morning (00:00-06:00) & idle auto-upload
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(WANDER_STEP_AUTO_SYNC_TASK)) {
  TaskManager.defineTask(WANDER_STEP_AUTO_SYNC_TASK, async () => {
    try {
      const meta = await loadSyncMeta();
      const today = getTodayDateStr();
      const hour = new Date().getHours();
      const inDawnWindow = hour >= 0 && hour < 6;
      const needsDailyDawnUpload = inDawnWindow && meta.lastDailyDawnSyncDate !== today;
      const staleOver6Hours =
        !meta.lastSyncedAt || Date.now() - new Date(meta.lastSyncedAt).getTime() > 6 * 60 * 60 * 1000;

      if (!meta.pendingDirty && !needsDailyDawnUpload && !staleOver6Hours) {
        return BackgroundFetch.BackgroundFetchResult.NoData;
      }

      const trigger = needsDailyDawnUpload ? 'daily_dawn' : 'background_idle';
      const synced = await performCloudUpload(trigger);
      return synced
        ? BackgroundFetch.BackgroundFetchResult.NewData
        : BackgroundFetch.BackgroundFetchResult.Failed;
    } catch {
      return BackgroundFetch.BackgroundFetchResult.Failed;
    }
  });
}

export async function registerAutoBackgroundSync(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const status = await BackgroundFetch.getStatusAsync();
    if (
      status === BackgroundFetch.BackgroundFetchStatus.Restricted ||
      status === BackgroundFetch.BackgroundFetchStatus.Denied
    ) {
      return false;
    }
    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(WANDER_STEP_AUTO_SYNC_TASK);
    if (!alreadyRegistered) {
      await BackgroundFetch.registerTaskAsync(WANDER_STEP_AUTO_SYNC_TASK, {
        minimumInterval: 30 * 60, // 30 min minimum; OS schedules during idle & early-morning windows
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
    return true;
  } catch {
    return false;
  }
}
