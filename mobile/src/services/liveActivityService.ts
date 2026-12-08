import { NativeModules, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { ActiveRouteSession, LiveDisplayMode, PlanStop, TravelButlerReport } from '../types';

export type WeatherCartoonMood = 'rain' | 'hot_sun' | 'cold' | 'sunny_mild';

let latestWeatherButler: TravelButlerReport | null = null;
let walkFrameCounter = 0;

export function setLiveWeatherButler(butler: TravelButlerReport | null) {
  latestWeatherButler = butler;
}

export function resolveWeatherMood(butler: TravelButlerReport | null): {
  mood: WeatherCartoonMood;
  emoji: string;
  tempLabel: string;
  moodTag: string;
} {
  if (!butler?.weather) {
    return { mood: 'sunny_mild', emoji: '🌤️', tempLabel: '', moodTag: '舒适漫步' };
  }
  const w = butler.weather;
  const tempVal = Math.round(w.tempMax);
  const tempLabel = `${tempVal}°`;

  if (butler.needsUmbrella || w.rainProb >= 40 || w.rainMm >= 1 || w.weatherCode >= 51) {
    return { mood: 'rain', emoji: '🌧️', tempLabel, moodTag: '撑伞漫步' };
  }
  if (w.tempMax >= 28 || w.uvIndexMax >= 6 || (butler.needsSunscreen && w.tempMax >= 24)) {
    return { mood: 'hot_sun', emoji: '☀️', tempLabel, moodTag: '烈日防晒' };
  }
  if (w.tempMax <= 10 || w.tempMin <= 4) {
    return { mood: 'cold', emoji: '❄️', tempLabel, moodTag: '天冷保暖' };
  }
  return { mood: 'sunny_mild', emoji: '🌤️', tempLabel, moodTag: '舒适漫步' };
}

const CHANNEL_LIVE_ISLAND = 'wanderstep-live-island';
const CHANNEL_AUTO_CHECKIN = 'wanderstep-auto-checkin';
const LIVE_NOTIFICATION_ID = 'wanderstep-active-route-live';

interface NativeLiveActivityBridge {
  isSupported?: () => boolean | Promise<boolean>;
  startActivity?: (payload: Record<string, any>) => Promise<string | void>;
  updateActivity?: (payload: Record<string, any>) => Promise<void>;
  endActivity?: () => Promise<void>;
}

interface NativeAndroidCapsuleBridge {
  startOrUpdateCapsule?: (payload: Record<string, any>) => Promise<boolean>;
  stopCapsule?: () => Promise<boolean>;
}

function getNativeAndroidCapsuleBridge(): NativeAndroidCapsuleBridge | null {
  if (Platform.OS !== 'android') return null;
  const candidate = (NativeModules as any).WanderStepLiveCapsule || null;
  if (candidate && typeof candidate.startOrUpdateCapsule === 'function') {
    return candidate as NativeAndroidCapsuleBridge;
  }
  return null;
}

function getNativeDynamicIslandBridge(): NativeLiveActivityBridge | null {
  if (Platform.OS !== 'ios') return null;
  const candidate =
    (NativeModules as any).WanderStepLiveActivity ||
    (NativeModules as any).LiveActivityModule ||
    null;
  if (candidate && typeof candidate.startActivity === 'function') {
    return candidate as NativeLiveActivityBridge;
  }
  return null;
}

let notificationsInitialized = false;

export async function initNotifications(): Promise<void> {
  if (Platform.OS === 'web' || notificationsInitialized) return;
  notificationsInitialized = true;

  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as Record<string, any> | undefined;
      const isOngoingLive = data?.type === 'live_route_status';
      return {
        shouldShowAlert: !isOngoingLive,
        shouldPlaySound: !isOngoingLive,
        shouldSetBadge: false,
      };
    },
  });

  if (Platform.OS === 'android') {
    try {
      // Silent DEFAULT importance channel so Android 14-16 / ColorOS Fluid Cloud displays it prominently in background
      await Notifications.setNotificationChannelAsync(CHANNEL_LIVE_ISLAND, {
        name: '行程灵动胶囊与实时进度',
        importance: Notifications.AndroidImportance.DEFAULT,
        sound: null,
        vibrationPattern: [0],
        enableVibrate: false,
        showBadge: false,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        bypassDnd: false,
      });
      await Notifications.setNotificationChannelAsync(CHANNEL_AUTO_CHECKIN, {
        name: '到达景点自动打卡提醒',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 180, 120, 180],
        enableVibrate: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      });
    } catch {
      // ignore channel setup failures
    }
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    await initNotifications();
    const current = await Notifications.getPermissionsAsync();
    if (current.status === 'granted') return true;
    const req = await Notifications.requestPermissionsAsync();
    return req.status === 'granted';
  } catch {
    return false;
  }
}

export async function isDynamicIslandSupported(): Promise<boolean> {
  const bridge = getNativeDynamicIslandBridge();
  if (!bridge) return false;
  try {
    if (typeof bridge.isSupported === 'function') {
      return Boolean(await bridge.isSupported());
    }
    return true;
  } catch {
    return false;
  }
}

function formatDistanceText(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.max(1, Math.round(meters))}m`;
}

export function buildLiveTransitSummary(stop: PlanStop | null): string {
  if (!stop) return '全部站点已打卡';
  const td = stop.transitDetail;
  if (stop.needsSubway && td) {
    const linePart = td.lines?.length ? td.lines.join('→') : '地铁';
    return `🚇 ${linePart} 乘车${td.rideMinutes}分 · 走路${td.walkMinutes}分`;
  }
  if (stop.needsSubway) {
    return `🚇 乘地铁 · 走路约${stop.walkFromPrevMinutes}分`;
  }
  const walkMin = td?.walkMinutes ?? stop.walkFromPrevMinutes;
  return `🚶 走路约${walkMin}分`;
}

export async function startOrUpdateLiveRouteDisplay(params: {
  session: ActiveRouteSession;
  nextStop: PlanStop | null;
  distanceToNextMeters: number | null;
  currentSteps: number;
  isInitialStart?: boolean;
}): Promise<LiveDisplayMode> {
  const { session, nextStop, distanceToNextMeters, currentSteps, isInitialStart } = params;
  const totalCount = session.plan.stops.length;
  const completedCount = session.completedStopIds.length;
  const distStr = formatDistanceText(distanceToNextMeters);
  const transitBrief = buildLiveTransitSummary(nextStop);
  const strideCm = session.plan.metrics?.strideCm || 72;
  const distToNextSteps =
    distanceToNextMeters !== null && Number.isFinite(distanceToNextMeters)
      ? Math.max(0, Math.round((distanceToNextMeters * 1.18) / (Math.max(45, strideCm) / 100)))
      : null;

  const title = nextStop
    ? `${nextStop.name}${distStr ? ` · ${distStr}` : ''}${distToNextSteps !== null ? ` (约${distToNextSteps}步)` : ''} (${completedCount}/${totalCount})`
    : `行程已全部打卡 (${completedCount}/${totalCount})`;
  const body = nextStop
    ? `本次已走 ${currentSteps.toLocaleString()} 步 · ${transitBrief}${nextStop.transitDetail?.howToRide && nextStop.needsSubway ? ` | ${nextStop.transitDetail.howToRide}` : ''}`
    : `${session.plan.title} 已全部完成 · 本次实走 ${currentSteps.toLocaleString()} 步`;

  // 1. Native iOS Dynamic Island / Live Activity when available
  const bridge = getNativeDynamicIslandBridge();
  if (bridge && (await isDynamicIslandSupported())) {
    const td = nextStop?.transitDetail;
    const payload = {
      planId: session.planId,
      routeTitle: session.plan.title,
      city: session.plan.city,
      nextStopName: nextStop?.name || '全部完成',
      nextStopCategory: nextStop?.category || 'attraction',
      subwayLine: td?.lines?.join('→') || '',
      howToRide: td?.howToRide || nextStop?.transitAdvice || '',
      rideMinutes: td?.rideMinutes || 0,
      walkMinutes: td?.walkMinutes ?? nextStop?.walkFromPrevMinutes ?? 0,
      transitBrief,
      distanceMeters: distanceToNextMeters ?? -1,
      distanceText: distStr || '定位中',
      completedCount,
      totalCount,
      currentSteps,
      allDone: !nextStop,
    };
    try {
      if (isInitialStart && bridge.startActivity) {
        await bridge.startActivity(payload);
      } else if (bridge.updateActivity) {
        await bridge.updateActivity(payload);
      } else if (bridge.startActivity) {
        await bridge.startActivity(payload);
      }
      return 'dynamic_island';
    } catch {
      // Fall through to persistent background notification
    }
  }

  // 2. Native Android 16/17 Live Updates / ColorOS Fluid Cloud (weather-adaptive cute cartoon ProgressStyle!)
  const androidCapsule = getNativeAndroidCapsuleBridge();
  if (androidCapsule && androidCapsule.startOrUpdateCapsule) {
    try {
      const effectiveButler = latestWeatherButler || session.plan.weatherButler || null;
      const weatherState = resolveWeatherMood(effectiveButler);
      walkFrameCounter = (walkFrameCounter + 1) % 4;

      const chipCore = nextStop
        ? distStr || (distToNextSteps !== null ? `${distToNextSteps}步` : nextStop.name.slice(0, 4))
        : `${completedCount}/${totalCount}`;
      const chipText = `${weatherState.emoji}${weatherState.tempLabel ? `${weatherState.tempLabel}` : ''}${chipCore}`.slice(0, 10);

      let subProgress = 0;
      if (nextStop && distanceToNextMeters !== null && distanceToNextMeters !== undefined) {
        const legTotal = Math.max(300, nextStop.transitDistanceMeters || nextStop.walkFromPrevMeters || 1200);
        subProgress = Math.max(0.1, Math.min(0.9, 1 - distanceToNextMeters / legTotal));
      } else if (nextStop) {
        subProgress = 0.2;
      }
      const progressRatio =
        totalCount > 0 ? Math.min(1, (completedCount + (nextStop ? subProgress : 0)) / totalCount) : 0;

      const subText = `${weatherState.emoji} ${weatherState.moodTag}${weatherState.tempLabel ? ` ${weatherState.tempLabel}C` : ''} · ${completedCount}/${totalCount}站`;

      await androidCapsule.startOrUpdateCapsule({
        title,
        body,
        chipText,
        subText,
        weatherMood: weatherState.mood,
        walkFrame: walkFrameCounter,
        completedCount,
        totalCount,
        progressRatio,
      });
      return 'dynamic_island';
    } catch {
      // Fall back cleanly to in-app floating banner
    }
  }

  return 'banner';
}

export async function stopLiveRouteDisplay(): Promise<void> {
  const bridge = getNativeDynamicIslandBridge();
  if (bridge?.endActivity) {
    try {
      await bridge.endActivity();
    } catch {
      // ignore
    }
  }

  const androidCapsule = getNativeAndroidCapsuleBridge();
  if (androidCapsule?.stopCapsule) {
    try {
      await androidCapsule.stopCapsule();
    } catch {
      // ignore
    }
  }

  if (Platform.OS !== 'web') {
    try {
      await Notifications.dismissNotificationAsync(LIVE_NOTIFICATION_ID);
      await Notifications.cancelScheduledNotificationAsync(LIVE_NOTIFICATION_ID);
    } catch {
      // ignore
    }
  }
}

export async function sendAutoCheckInNotification(params: {
  stop: PlanStop;
  planId: string;
  completedCount: number;
  totalCount: number;
  nextStopName?: string;
}): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await initNotifications();
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;

    const remainingHint = params.nextStopName
      ? `下一站：${params.nextStopName}`
      : '本条路线全部站点已打卡完成！';

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `已到达并自动打卡：${params.stop.name}`,
        body: `进度 ${params.completedCount}/${params.totalCount} · ${remainingHint}`,
        sound: true,
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: {
          type: 'auto_checkin',
          planId: params.planId,
          stopId: params.stop.id,
        },
      },
      trigger:
        Platform.OS === 'android'
          ? { channelId: CHANNEL_AUTO_CHECKIN }
          : null,
    });
  } catch {
    // ignore notification errors
  }
}
