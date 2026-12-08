import { LocationInfo, Poi } from '../types';
import { haversineMeters } from '../services/cloudSyncService';

export function hasValidCoordinates(loc?: { lat: number; lng: number } | null): boolean {
  if (!loc) return false;
  return (
    Number.isFinite(loc.lat) &&
    Number.isFinite(loc.lng) &&
    (Math.abs(loc.lat) > 0.0001 || Math.abs(loc.lng) > 0.0001)
  );
}

/**
 * Convert straight-line GPS meters to realistic walking road meters (x1.18 road factor).
 */
export function straightToRoadMeters(straightMeters: number): number {
  if (!Number.isFinite(straightMeters) || straightMeters <= 0) return 0;
  return Math.round(straightMeters * 1.18);
}

/**
 * Convert walking distance in meters to estimated steps using the user's personal stride length.
 */
export function metersToSteps(meters: number, strideCm = 72): number {
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  const clampedCm = Math.max(45, Math.min(110, strideCm || 72));
  const strideM = clampedCm / 100;
  return Math.max(1, Math.round(meters / strideM));
}

/**
 * Compute live distance & walk steps from the user's real-time GPS location to any target coordinate.
 */
export function computeLiveDistanceAndSteps(
  origin: Pick<LocationInfo, 'lat' | 'lng'> | null | undefined,
  target: { lat: number; lng: number } | null | undefined,
  strideCm = 72,
  fallbackMeters = 0
): {
  straightMeters: number;
  roadMeters: number;
  walkSteps: number;
  walkMinutes: number;
  transitMinutes: number;
  driveMinutes: number;
  isLiveGps: boolean;
} {
  let straightMeters = Math.max(0, Math.round(fallbackMeters || 0));
  let isLiveGps = false;

  if (hasValidCoordinates(origin) && hasValidCoordinates(target)) {
    straightMeters = haversineMeters(origin!.lat, origin!.lng, target!.lat, target!.lng);
    isLiveGps = true;
  }

  const roadMeters = straightToRoadMeters(straightMeters);
  const walkSteps = metersToSteps(roadMeters, strideCm);
  const walkMinutes = Math.max(1, Math.round(roadMeters / 75));
  const transitMinutes = Math.max(6, Math.round(roadMeters / 420) + 5);
  const driveMinutes = Math.max(3, Math.round((straightMeters * 1.28) / 520) + 3);

  return {
    straightMeters,
    roadMeters,
    walkSteps,
    walkMinutes,
    transitMinutes,
    driveMinutes,
    isLiveGps,
  };
}

export function formatDistanceShort(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.max(1, Math.round(meters))}m`;
}

export interface DepartureDateOption {
  date: string; // YYYY-MM-DD
  shortLabel: string; // 今天 / 明天 / 后天 / 本周六 / 下周五 / 12/15
  subLabel: string; // 12/08 周二
  isHighlight?: boolean;
}

function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const CN_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/**
 * Builds the next 14 days of selectable departure dates, highlighting quick options
 * such as 今天, 明天, 后天, 本周六/日, and 下周五.
 */
export function buildDepartureDateOptions(daysCount = 14): DepartureDateOption[] {
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayDow = base.getDay(); // 0=Sun..6=Sat
  const daysToNextMonday = ((8 - todayDow) % 7) || 7;
  const nextWeekStart = daysToNextMonday;
  const nextWeekEnd = daysToNextMonday + 6;

  const list: DepartureDateOption[] = [];
  for (let i = 0; i < daysCount; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const ymd = toYmd(d);
    const dow = d.getDay();
    const w = CN_WEEKDAYS[dow];
    const md = `${d.getMonth() + 1}/${d.getDate()}`;

    let shortLabel = `${w}`;
    let isHighlight = false;
    if (i === 0) {
      shortLabel = '今天';
      isHighlight = true;
    } else if (i === 1) {
      shortLabel = '明天';
      isHighlight = true;
    } else if (i === 2) {
      shortLabel = '后天';
    } else if (i >= nextWeekStart && i <= nextWeekEnd) {
      shortLabel = `下${w}`;
      if (dow === 5 || dow === 6) isHighlight = true;
    } else if (dow === 6 || dow === 0) {
      shortLabel = `本${w}`;
      isHighlight = true;
    }

    list.push({
      date: ymd,
      shortLabel,
      subLabel: `${md} ${w}`,
      isHighlight,
    });
  }
  return list;
}

export function getPoiLiveMetrics(
  origin: Pick<LocationInfo, 'lat' | 'lng'> | null | undefined,
  poi: Pick<Poi, 'lat' | 'lng' | 'distanceMeters'>,
  strideCm = 72
) {
  return computeLiveDistanceAndSteps(origin, poi, strideCm, poi.distanceMeters);
}
