import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import { StrideCalibrationSample, StrideProfile } from '../types';

const KEY_STRIDE_PROFILE = '@wander_step:stride_profile_v1';
const KEY_MOTION_SAMPLES = '@wander_step:stride_motion_samples_v1';

const DEFAULT_STRIDE_CM = 72;
const MIN_VALID_STRIDE_CM = 48;
const MAX_VALID_STRIDE_CM = 98;

export function createDefaultStrideProfile(): StrideProfile {
  return {
    strideCm: DEFAULT_STRIDE_CM,
    source: 'default',
    permissionStatus: 'undetermined',
    comparedDays: 0,
    sampleCount: 0,
    totalMatchedMeters: 0,
    totalMatchedSteps: 0,
    statusMessage: '授权健康权限后将自动比对历史步数与距离，为本人校准专属步长',
    calibratedAt: null,
    samples: [],
  };
}

export async function loadLocalStrideProfile(): Promise<StrideProfile> {
  try {
    const raw = await AsyncStorage.getItem(KEY_STRIDE_PROFILE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Number.isFinite(parsed.strideCm)) {
        return {
          ...createDefaultStrideProfile(),
          ...parsed,
          strideCm: clampStride(parsed.strideCm),
        };
      }
    }
  } catch {
    // ignore
  }
  return createDefaultStrideProfile();
}

export async function saveLocalStrideProfile(profile: StrideProfile): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_STRIDE_PROFILE, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

function clampStride(val: number): number {
  return Math.max(50, Math.min(95, Math.round(val)));
}

function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Computes a robust weighted median stride length (in cm) from matched walking samples,
 * naturally resisting outlier days (e.g. driving/cycling mixed into distance records).
 */
export function computeWeightedMedianStride(samples: StrideCalibrationSample[]): number {
  if (!samples.length) return DEFAULT_STRIDE_CM;

  const valid = samples
    .filter(
      (s) =>
        Number.isFinite(s.strideCm) &&
        s.strideCm >= MIN_VALID_STRIDE_CM &&
        s.strideCm <= MAX_VALID_STRIDE_CM &&
        s.steps > 0 &&
        s.distanceMeters > 0
    )
    .sort((a, b) => a.strideCm - b.strideCm);

  if (!valid.length) return DEFAULT_STRIDE_CM;

  const totalWeight = valid.reduce((acc, s) => acc + Math.max(1, s.steps), 0);
  let cumulative = 0;
  for (const s of valid) {
    cumulative += Math.max(1, s.steps);
    if (cumulative >= totalWeight / 2) {
      return clampStride(s.strideCm);
    }
  }
  return clampStride(valid[Math.floor(valid.length / 2)].strideCm);
}

/**
 * Android Health Connect: reads past 30 days of Steps & Distance records,
 * pairs each day's historical steps with walking distance, filters non-walking outliers,
 * and computes this individual user's calibrated stride length.
 */
async function calibrateViaAndroidHealthConnect(requestInteractive: boolean): Promise<StrideProfile | null> {
  if (Platform.OS !== 'android') return null;

  let hc: typeof import('react-native-health-connect');
  try {
    hc = require('react-native-health-connect');
  } catch {
    return null;
  }

  try {
    const sdkStatus = await hc.getSdkStatus();
    if (sdkStatus !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) {
      return {
        ...createDefaultStrideProfile(),
        permissionStatus: 'unavailable',
        statusMessage: '当前设备未启用 Health Connect，将在日常步行时通过定位与计步自动校准步长',
      };
    }

    const ok = await hc.initialize();
    if (!ok) {
      return {
        ...createDefaultStrideProfile(),
        permissionStatus: 'unavailable',
        statusMessage: '健康服务初始化受限，将在步行时通过定位与计步自动校准步长',
      };
    }

    const wantedPermissions: import('react-native-health-connect').Permission[] = [
      { accessType: 'read', recordType: 'Steps' },
      { accessType: 'read', recordType: 'Distance' },
    ];

    let granted: any[] = await hc.getGrantedPermissions();
    const hasSteps = () =>
      granted.some((p: any) => p.recordType === 'Steps' && p.accessType === 'read');
    const hasDistance = () =>
      granted.some((p: any) => p.recordType === 'Distance' && p.accessType === 'read');

    if ((!hasSteps() || !hasDistance()) && requestInteractive) {
      granted = await hc.requestPermission(wantedPermissions);
    }

    if (!hasSteps() || !hasDistance()) {
      return {
        ...createDefaultStrideProfile(),
        permissionStatus: requestInteractive ? 'denied' : 'undetermined',
        statusMessage: requestInteractive
          ? '未授予系统健康「步数 + 距离」读取权限，请授权以自动比对历史步长'
          : '点击授权健康权限，自动比对近 30 天步数与距离校准个人步长',
      };
    }

    const now = new Date();
    const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const timeRangeFilter = {
      operator: 'between' as const,
      startTime: start.toISOString(),
      endTime: now.toISOString(),
    };

    const [stepsRes, distRes] = await Promise.all([
      hc.readRecords('Steps', { timeRangeFilter }),
      hc.readRecords('Distance', { timeRangeFilter }),
    ]);

    // Aggregate historical steps and walking distances by local calendar day
    const daySteps = new Map<string, number>();
    for (const rec of stepsRes.records || []) {
      const day = toLocalDateKey(rec.startTime || rec.endTime);
      const count = Number(rec.count || 0);
      if (day && count > 0) {
        daySteps.set(day, (daySteps.get(day) || 0) + count);
      }
    }

    const dayMeters = new Map<string, number>();
    for (const rec of distRes.records || []) {
      const day = toLocalDateKey(rec.startTime || rec.endTime);
      const meters = Number(rec.distance?.inMeters || 0);
      if (day && meters > 0) {
        dayMeters.set(day, (dayMeters.get(day) || 0) + meters);
      }
    }

    const matchedSamples: StrideCalibrationSample[] = [];
    for (const [day, steps] of daySteps.entries()) {
      const meters = dayMeters.get(day) || 0;
      if (steps < 250 || meters < 150) continue;
      const impliedCm = (meters * 100) / steps;
      if (impliedCm < MIN_VALID_STRIDE_CM || impliedCm > MAX_VALID_STRIDE_CM) continue;

      matchedSamples.push({
        date: day,
        steps: Math.round(steps),
        distanceMeters: Math.round(meters),
        strideCm: Math.round(impliedCm * 10) / 10,
        source: 'health_connect',
      });
    }

    if (matchedSamples.length === 0) {
      return {
        ...createDefaultStrideProfile(),
        permissionStatus: 'granted',
        statusMessage: '已获得健康权限，暂未读到足够的步数/距离历史记录，步行时将自动持续校准',
        calibratedAt: new Date().toISOString(),
      };
    }

    const calibratedStrideCm = computeWeightedMedianStride(matchedSamples);
    const totalMatchedSteps = matchedSamples.reduce((a, b) => a + b.steps, 0);
    const totalMatchedMeters = matchedSamples.reduce((a, b) => a + b.distanceMeters, 0);
    const totalKm = (totalMatchedMeters / 1000).toFixed(1);

    return {
      strideCm: calibratedStrideCm,
      source: 'health_connect',
      permissionStatus: 'granted',
      comparedDays: matchedSamples.length,
      sampleCount: matchedSamples.length,
      totalMatchedMeters,
      totalMatchedSteps,
      statusMessage: `已比对近 30 天 ${matchedSamples.length} 天健康历史（${totalKm} km / ${totalMatchedSteps.toLocaleString()} 步）`,
      calibratedAt: new Date().toISOString(),
      samples: matchedSamples.slice(-14),
    };
  } catch {
    return null;
  }
}

/**
 * iOS Apple HealthKit bridge (used when AppleHealthKit native module is linked in iOS build).
 */
async function calibrateViaAppleHealthKit(requestInteractive: boolean): Promise<StrideProfile | null> {
  if (Platform.OS !== 'ios') return null;
  const hk = (NativeModules as any).AppleHealthKit;
  if (!hk || typeof hk.initHealthKit !== 'function') return null;

  return new Promise((resolve) => {
    const permissions = {
      permissions: {
        read: ['StepCount', 'DistanceWalkingRunning', 'WalkingStepLength'],
        write: [],
      },
    };
    if (!requestInteractive && typeof hk.getAuthStatus === 'function') {
      // Allow quiet attempt through initHealthKit
    }
    hk.initHealthKit(permissions, (err: any) => {
      if (err) {
        resolve({
          ...createDefaultStrideProfile(),
          permissionStatus: 'denied',
          statusMessage: '请在「健康」中允许步履寻味读取历史步数与步行距离以自动校准步长',
        });
        return;
      }

      const now = new Date();
      const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const opts = {
        startDate: start.toISOString(),
        endDate: now.toISOString(),
      };

      if (typeof hk.getDailyStepCountSamples !== 'function' || typeof hk.getDailyDistanceWalkingRunningSamples !== 'function') {
        resolve(null);
        return;
      }

      hk.getDailyStepCountSamples(opts, (sErr: any, stepRows: any[]) => {
        if (sErr || !Array.isArray(stepRows)) {
          resolve(null);
          return;
        }
        hk.getDailyDistanceWalkingRunningSamples(opts, (dErr: any, distRows: any[]) => {
          if (dErr || !Array.isArray(distRows)) {
            resolve(null);
            return;
          }
          const daySteps = new Map<string, number>();
          for (const r of stepRows) {
            const d = toLocalDateKey(r.startDate || r.endDate);
            if (d && r.value > 0) daySteps.set(d, (daySteps.get(d) || 0) + Number(r.value));
          }
          const dayMeters = new Map<string, number>();
          for (const r of distRows) {
            const d = toLocalDateKey(r.startDate || r.endDate);
            if (d && r.value > 0) dayMeters.set(d, (dayMeters.get(d) || 0) + Number(r.value));
          }
          const matched: StrideCalibrationSample[] = [];
          for (const [day, steps] of daySteps.entries()) {
            const meters = dayMeters.get(day) || 0;
            if (steps < 250 || meters < 150) continue;
            const cm = (meters * 100) / steps;
            if (cm < MIN_VALID_STRIDE_CM || cm > MAX_VALID_STRIDE_CM) continue;
            matched.push({
              date: day,
              steps: Math.round(steps),
              distanceMeters: Math.round(meters),
              strideCm: Math.round(cm * 10) / 10,
              source: 'apple_health',
            });
          }
          if (!matched.length) {
            resolve({
              ...createDefaultStrideProfile(),
              permissionStatus: 'granted',
              statusMessage: '已连接 Apple 健康，暂未读到足够历史步行记录，步行时将自动校准',
              calibratedAt: new Date().toISOString(),
            });
            return;
          }
          const strideCm = computeWeightedMedianStride(matched);
          const totalSteps = matched.reduce((a, b) => a + b.steps, 0);
          const totalMeters = matched.reduce((a, b) => a + b.distanceMeters, 0);
          resolve({
            strideCm,
            source: 'apple_health',
            permissionStatus: 'granted',
            comparedDays: matched.length,
            sampleCount: matched.length,
            totalMatchedMeters: totalMeters,
            totalMatchedSteps: totalSteps,
            statusMessage: `已比对近 30 天 ${matched.length} 天 Apple 健康历史（${(totalMeters / 1000).toFixed(1)} km / ${totalSteps.toLocaleString()} 步）`,
            calibratedAt: new Date().toISOString(),
            samples: matched.slice(-14),
          });
        });
      });
    });
  });
}

async function loadMotionSamples(): Promise<StrideCalibrationSample[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY_MOTION_SAMPLES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

/**
 * Fallback real-time walking sample calibration:
 * compares actual GPS walking distance with hardware pedometer step deltas
 * (strictly filtering walking speeds 0.5-2.6 m/s so cars/subways never pollute stride).
 */
export async function recordWalkingMotionSample(params: {
  distanceMeters: number;
  stepsDelta: number;
  durationSeconds: number;
}): Promise<StrideProfile | null> {
  const { distanceMeters, stepsDelta, durationSeconds } = params;
  if (distanceMeters < 35 || stepsDelta < 45 || durationSeconds < 20) return null;

  const speedMps = distanceMeters / durationSeconds;
  if (speedMps < 0.5 || speedMps > 2.6) return null; // Only genuine walking

  const impliedCm = (distanceMeters * 100) / stepsDelta;
  if (impliedCm < MIN_VALID_STRIDE_CM || impliedCm > MAX_VALID_STRIDE_CM) return null;

  const existing = await loadMotionSamples();
  const nextSample: StrideCalibrationSample = {
    date: toLocalDateKey(new Date()),
    steps: Math.round(stepsDelta),
    distanceMeters: Math.round(distanceMeters),
    strideCm: Math.round(impliedCm * 10) / 10,
    source: 'motion_gps',
  };
  const nextList = [...existing, nextSample].slice(-40);
  try {
    await AsyncStorage.setItem(KEY_MOTION_SAMPLES, JSON.stringify(nextList));
  } catch {
    // ignore
  }

  const currentProfile = await loadLocalStrideProfile();
  // If user already has multi-day Health Connect / Apple Health history, keep health history as primary
  if (
    (currentProfile.source === 'health_connect' || currentProfile.source === 'apple_health') &&
    currentProfile.comparedDays >= 3
  ) {
    return null;
  }

  const strideCm = computeWeightedMedianStride(nextList);
  const totalSteps = nextList.reduce((a, b) => a + b.steps, 0);
  const totalMeters = nextList.reduce((a, b) => a + b.distanceMeters, 0);
  const uniqueDays = new Set(nextList.map((s) => s.date)).size;

  const updated: StrideProfile = {
    strideCm,
    source: 'motion_gps',
    permissionStatus: currentProfile.permissionStatus,
    comparedDays: uniqueDays,
    sampleCount: nextList.length,
    totalMatchedMeters: totalMeters,
    totalMatchedSteps: totalSteps,
    statusMessage: `已通过本人 ${nextList.length} 段真实步行记录自动校准（${(totalMeters / 1000).toFixed(2)} km / ${totalSteps.toLocaleString()} 步）`,
    calibratedAt: new Date().toISOString(),
    samples: nextList.slice(-14),
  };
  await saveLocalStrideProfile(updated);
  return updated;
}

/**
 * Main entry: runs automatic per-user stride calibration using system Health permissions
 * (Android Health Connect / iOS Apple HealthKit), falling back cleanly to recorded
 * personal walking history samples when Health Connect has no history yet.
 */
export async function calibratePersonalStride(
  requestInteractive = false
): Promise<StrideProfile> {
  const existing = await loadLocalStrideProfile();

  const healthResult =
    Platform.OS === 'android'
      ? await calibrateViaAndroidHealthConnect(requestInteractive)
      : Platform.OS === 'ios'
        ? await calibrateViaAppleHealthKit(requestInteractive)
        : null;

  if (healthResult && healthResult.sampleCount > 0) {
    await saveLocalStrideProfile(healthResult);
    return healthResult;
  }

  // Fallback to accumulated real GPS + Pedometer walking samples if available
  const motionSamples = await loadMotionSamples();
  if (motionSamples.length > 0) {
    const strideCm = computeWeightedMedianStride(motionSamples);
    const totalSteps = motionSamples.reduce((a, b) => a + b.steps, 0);
    const totalMeters = motionSamples.reduce((a, b) => a + b.distanceMeters, 0);
    const uniqueDays = new Set(motionSamples.map((s) => s.date)).size;
    const motionProfile: StrideProfile = {
      strideCm,
      source: 'motion_gps',
      permissionStatus: healthResult?.permissionStatus || existing.permissionStatus,
      comparedDays: uniqueDays,
      sampleCount: motionSamples.length,
      totalMatchedMeters: totalMeters,
      totalMatchedSteps: totalSteps,
      statusMessage: `已通过本人 ${motionSamples.length} 段步行历史自动校准（${(totalMeters / 1000).toFixed(2)} km / ${totalSteps.toLocaleString()} 步）`,
      calibratedAt: new Date().toISOString(),
      samples: motionSamples.slice(-14),
    };
    await saveLocalStrideProfile(motionProfile);
    return motionProfile;
  }

  // Preserve previous cloud/local calibrated stride if we had one, while updating permission message
  if (existing.sampleCount > 0) {
    const merged: StrideProfile = {
      ...existing,
      permissionStatus: healthResult?.permissionStatus || existing.permissionStatus,
    };
    await saveLocalStrideProfile(merged);
    return merged;
  }

  const fallback = healthResult || existing;
  await saveLocalStrideProfile(fallback);
  return fallback;
}
