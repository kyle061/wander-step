import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { ActiveRouteSession, PlanStop, RoutePlan, VisitedSpot } from '../types';
import {
  haversineMeters,
  loadLocalActiveSession,
  performCloudUpload,
  recordVisitedSpotLocal,
  saveLocalActiveSession,
  upsertLocalDailySteps,
  loadLocalStrideCm,
} from './cloudSyncService';
import {
  buildLiveTransitSummary,
  requestNotificationPermission,
  sendAutoCheckInNotification,
  startOrUpdateLiveRouteDisplay,
  stopLiveRouteDisplay,
} from './liveActivityService';

export const WANDER_STEP_ROUTE_TRACKING_TASK = 'WANDER_STEP_ROUTE_TRACKING_TASK';
export const ARRIVAL_RADIUS_METERS = 120;

export interface ActiveRouteUpdateEvent {
  session: ActiveRouteSession | null;
  distanceToNextMeters: number | null;
  nextStop: PlanStop | null;
  autoCheckedStops: PlanStop[];
  updatedVisitedSpots?: VisitedSpot[];
}

type RouteEventListener = (event: ActiveRouteUpdateEvent) => void;
const listeners = new Set<RouteEventListener>();
let latestStepsCache = 0;

export function setTrackedStepsForBackground(steps: number) {
  latestStepsCache = Math.max(0, Math.round(steps || 0));
}

export function subscribeActiveRouteEvents(listener: RouteEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitRouteEvent(event: ActiveRouteUpdateEvent) {
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getNextUncompletedStop(session: ActiveRouteSession | null): PlanStop | null {
  if (!session || !session.plan?.stops?.length) return null;
  const doneSet = new Set(session.completedStopIds || []);
  return session.plan.stops.find((s) => !doneSet.has(s.id)) || null;
}

export async function processLocationForActiveRoute(
  lat: number,
  lng: number,
  currentStepsOverride?: number
): Promise<ActiveRouteUpdateEvent | null> {
  const session = await loadLocalActiveSession();
  if (!session || !session.isActive) return null;

  const steps = currentStepsOverride !== undefined ? currentStepsOverride : latestStepsCache;
  const doneSet = new Set(session.completedStopIds || []);
  const autoSet = new Set(session.autoCheckedStopIds || []);
  const newlyAutoChecked: PlanStop[] = [];
  let updatedVisitedSpots: VisitedSpot[] | undefined;

  for (const stop of session.plan.stops) {
    if (doneSet.has(stop.id)) continue;
    const dist = haversineMeters(lat, lng, stop.lat, stop.lng);
    if (dist <= ARRIVAL_RADIUS_METERS) {
      doneSet.add(stop.id);
      autoSet.add(stop.id);
      newlyAutoChecked.push(stop);

      updatedVisitedSpots = await recordVisitedSpotLocal({
        poi: stop,
        city: session.plan.city,
        source: 'auto',
        routeTitle: session.plan.title,
      });
    }
  }

  let workingSession = session;
  const nextStopAfter =
    session.plan.stops.find((s) => !doneSet.has(s.id)) || null;
  const distanceToNext = nextStopAfter
    ? haversineMeters(lat, lng, nextStopAfter.lat, nextStopAfter.lng)
    : 0;

  if (newlyAutoChecked.length > 0) {
    const lastStop = newlyAutoChecked[newlyAutoChecked.length - 1];
    workingSession = {
      ...session,
      completedStopIds: Array.from(doneSet),
      autoCheckedStopIds: Array.from(autoSet),
      lastAutoCheckedStopId: lastStop.id,
      lastAutoCheckedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveLocalActiveSession(workingSession);

    const strideCm = await loadLocalStrideCm();
    await upsertLocalDailySteps({
      steps,
      plannedSteps: session.plan.metrics.totalEstimatedSteps,
      strideCm,
      completedStopIds: workingSession.completedStopIds,
    });

    for (const stop of newlyAutoChecked) {
      await sendAutoCheckInNotification({
        stop,
        planId: session.planId,
        completedCount: workingSession.completedStopIds.length,
        totalCount: session.plan.stops.length,
        nextStopName: nextStopAfter?.name,
      });
    }

    // Trigger silent cloud upload in background on auto check-in
    performCloudUpload('realtime').catch(() => {});

    // Refresh Android foreground service notification to reflect the new next stop
    startBackgroundLocationUpdates(nextStopAfter).catch(() => {});
  }

  const liveMode = await startOrUpdateLiveRouteDisplay({
    session: workingSession,
    nextStop: nextStopAfter,
    distanceToNextMeters: nextStopAfter ? distanceToNext : null,
    currentSteps: steps,
    isInitialStart: false,
  });

  if (liveMode !== workingSession.liveMode) {
    workingSession = { ...workingSession, liveMode, updatedAt: new Date().toISOString() };
    await saveLocalActiveSession(workingSession);
  }

  const event: ActiveRouteUpdateEvent = {
    session: workingSession,
    distanceToNextMeters: nextStopAfter ? distanceToNext : null,
    nextStop: nextStopAfter,
    autoCheckedStops: newlyAutoChecked,
    updatedVisitedSpots,
  };
  emitRouteEvent(event);
  return event;
}

// Top-level background GPS location task for active routes
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(WANDER_STEP_ROUTE_TRACKING_TASK)) {
  TaskManager.defineTask(WANDER_STEP_ROUTE_TRACKING_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const locations = (data as { locations?: Location.LocationObject[] }).locations;
    const latest = locations?.[locations.length - 1];
    if (!latest?.coords) return;

    try {
      await processLocationForActiveRoute(latest.coords.latitude, latest.coords.longitude);
    } catch {
      // keep background task resilient
    }
  });
}

async function startBackgroundLocationUpdates(nextStop: PlanStop | null): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    let fg = await Location.getForegroundPermissionsAsync();
    if (fg.status !== 'granted') {
      fg = await Location.requestForegroundPermissionsAsync();
    }
    if (fg.status !== 'granted') return false;

    try {
      let bg = await Location.getBackgroundPermissionsAsync();
      if (bg.status !== 'granted') {
        bg = await Location.requestBackgroundPermissionsAsync();
      }
      if (bg.status !== 'granted') {
        return false;
      }
    } catch {
      return false;
    }

    const alreadyStarted = await Location.hasStartedLocationUpdatesAsync(
      WANDER_STEP_ROUTE_TRACKING_TASK
    );
    if (alreadyStarted) {
      await Location.stopLocationUpdatesAsync(WANDER_STEP_ROUTE_TRACKING_TASK);
    }

    const transitBrief = buildLiveTransitSummary(nextStop);
    await Location.startLocationUpdatesAsync(WANDER_STEP_ROUTE_TRACKING_TASK, {
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 10000,
      distanceInterval: 15,
      deferredUpdatesInterval: 10000,
      showsBackgroundLocationIndicator: true,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Fitness,
      foregroundService: {
        notificationTitle: nextStop ? `下一站：${nextStop.name}` : '步履寻味 · 行程已完成',
        notificationBody: nextStop ? transitBrief : '所有站点已打卡完成',
        notificationColor: '#C85A32',
      },
    });
    return true;
  } catch {
    return false;
  }
}

async function stopBackgroundLocationUpdates(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(WANDER_STEP_ROUTE_TRACKING_TASK);
    if (started) {
      await Location.stopLocationUpdatesAsync(WANDER_STEP_ROUTE_TRACKING_TASK);
    }
  } catch {
    // ignore
  }
}

export async function startActiveRoute(params: {
  plan: RoutePlan;
  completedStopIds: string[];
  currentSteps: number;
  currentLocation?: { lat: number; lng: number };
}): Promise<{
  session: ActiveRouteSession;
  backgroundTrackingActive: boolean;
  distanceToNextMeters: number | null;
}> {
  latestStepsCache = params.currentSteps;
  await requestNotificationPermission();

  const nowIso = new Date().toISOString();
  const baseSession: ActiveRouteSession = {
    isActive: true,
    planId: params.plan.id,
    plan: params.plan,
    startedAt: nowIso,
    completedStopIds: Array.from(new Set(params.completedStopIds || [])),
    autoCheckedStopIds: [],
    lastAutoCheckedStopId: null,
    lastAutoCheckedAt: null,
    liveMode: 'banner',
    updatedAt: nowIso,
  };

  const nextStop = getNextUncompletedStop(baseSession);
  const distanceToNext =
    nextStop && params.currentLocation
      ? haversineMeters(
          params.currentLocation.lat,
          params.currentLocation.lng,
          nextStop.lat,
          nextStop.lng
        )
      : null;

  const liveMode = await startOrUpdateLiveRouteDisplay({
    session: baseSession,
    nextStop,
    distanceToNextMeters: distanceToNext,
    currentSteps: params.currentSteps,
    isInitialStart: true,
  });

  const session: ActiveRouteSession = { ...baseSession, liveMode };
  await saveLocalActiveSession(session);

  const backgroundTrackingActive = await startBackgroundLocationUpdates(nextStop);

  // If user is already right at a stop when starting, evaluate immediately
  if (params.currentLocation) {
    const immediate = await processLocationForActiveRoute(
      params.currentLocation.lat,
      params.currentLocation.lng,
      params.currentSteps
    );
    if (immediate?.session) {
      return {
        session: immediate.session,
        backgroundTrackingActive,
        distanceToNextMeters: immediate.distanceToNextMeters,
      };
    }
  }

  performCloudUpload('realtime').catch(() => {});

  return {
    session,
    backgroundTrackingActive,
    distanceToNextMeters: distanceToNext,
  };
}

export async function updateActiveRouteSessionStops(params: {
  session: ActiveRouteSession;
  completedStopIds: string[];
  currentSteps: number;
  currentLocation?: { lat: number; lng: number };
}): Promise<ActiveRouteSession> {
  latestStepsCache = params.currentSteps;
  const nextSession: ActiveRouteSession = {
    ...params.session,
    completedStopIds: Array.from(new Set(params.completedStopIds)),
    updatedAt: new Date().toISOString(),
  };
  await saveLocalActiveSession(nextSession);

  const nextStop = getNextUncompletedStop(nextSession);
  const dist =
    nextStop && params.currentLocation
      ? haversineMeters(
          params.currentLocation.lat,
          params.currentLocation.lng,
          nextStop.lat,
          nextStop.lng
        )
      : null;

  const liveMode = await startOrUpdateLiveRouteDisplay({
    session: nextSession,
    nextStop,
    distanceToNextMeters: dist,
    currentSteps: params.currentSteps,
    isInitialStart: false,
  });

  if (liveMode !== nextSession.liveMode) {
    nextSession.liveMode = liveMode;
    await saveLocalActiveSession(nextSession);
  }
  return nextSession;
}

export async function refreshBackgroundLiveDisplay(
  currentSteps: number,
  currentLocation?: { lat: number; lng: number }
): Promise<void> {
  latestStepsCache = currentSteps;
  const session = await loadLocalActiveSession();
  if (!session || !session.isActive) return;

  const nextStop = getNextUncompletedStop(session);
  const dist =
    nextStop && currentLocation
      ? haversineMeters(
          currentLocation.lat,
          currentLocation.lng,
          nextStop.lat,
          nextStop.lng
        )
      : null;

  await startOrUpdateLiveRouteDisplay({
    session,
    nextStop,
    distanceToNextMeters: dist,
    currentSteps,
    isInitialStart: false,
  });
}

export async function stopActiveRoute(): Promise<void> {
  await stopBackgroundLocationUpdates();
  await stopLiveRouteDisplay();
  await saveLocalActiveSession(null);
  emitRouteEvent({
    session: null,
    distanceToNextMeters: null,
    nextStop: null,
    autoCheckedStops: [],
  });
  performCloudUpload('realtime').catch(() => {});
}

export async function resumeActiveRouteIfNeeded(
  currentSteps: number,
  currentLocation?: { lat: number; lng: number }
): Promise<ActiveRouteSession | null> {
  latestStepsCache = currentSteps;
  const session = await loadLocalActiveSession();
  if (!session || !session.isActive) return null;

  const nextStop = getNextUncompletedStop(session);
  const dist =
    nextStop && currentLocation
      ? haversineMeters(
          currentLocation.lat,
          currentLocation.lng,
          nextStop.lat,
          nextStop.lng
        )
      : null;

  const liveMode = await startOrUpdateLiveRouteDisplay({
    session,
    nextStop,
    distanceToNextMeters: dist,
    currentSteps,
    isInitialStart: false,
  });

  await startBackgroundLocationUpdates(nextStop);

  if (liveMode !== session.liveMode) {
    const updated = { ...session, liveMode, updatedAt: new Date().toISOString() };
    await saveLocalActiveSession(updated);
    return updated;
  }
  return session;
}
