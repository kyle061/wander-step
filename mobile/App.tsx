import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';

import {
  ActiveRouteSession,
  AppReleaseInfo,
  ClientConfig,
  IntensityMode,
  MealMode,
  Poi,
  PoiSortMode,
  RoutePlan,
  StrideProfile,
  TravelButlerReport,
  TravelMode,
  VisitedSpot,
} from './src/types';
import {
  createRoutePlan,
  fetchClientConfig,
  fetchNearby,
  fetchWeatherButler,
  geocodeDestination,
  recalculatePlanSegments,
  reportPoiCompletion,
} from './src/services/api';
import {
  findVisitedSpotMatch,
  haversineMeters,
  hydrateFromCloud,
  loadLocalSnapshot,
  performCloudUpload,
  recordVisitedSpotLocal,
  registerAutoBackgroundSync,
  removeLocalPlan,
  removeVisitedSpotLocal,
  saveLocalActiveSession,
  saveLocalPlan,
  saveLocalStrideCm,
} from './src/services/cloudSyncService';
import { createPlanStopFromPoi, rebuildPlanAfterMutation } from './src/utils/planEditor';
import {
  calibratePersonalStride,
  createDefaultStrideProfile,
  recordWalkingMotionSample,
} from './src/services/strideCalibrationService';
import {
  checkForAppUpdate,
  downloadAndInstallUpdate,
  getAutoUpdateEnabled,
  getCurrentAppVersion,
  markReleaseAutoAttempted,
  setAutoUpdateEnabled,
  shouldAutoDownloadRelease,
  skipReleaseTag,
} from './src/services/appUpdateService';
import {
  getNextUncompletedStop,
  processLocationForActiveRoute,
  refreshBackgroundLiveDisplay,
  resumeActiveRouteIfNeeded,
  setTrackedStepsForBackground,
  startActiveRoute,
  stopActiveRoute,
  subscribeActiveRouteEvents,
  updateActiveRouteSessionStops,
} from './src/services/activeRouteService';
import { initNotifications, setLiveWeatherButler } from './src/services/liveActivityService';
import { useLocation } from './src/hooks/useLocation';
import { usePedometer } from './src/hooks/usePedometer';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { PlannerScreen } from './src/screens/PlannerScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { PoiDetailModal } from './src/components/PoiDetailModal';
import { ActiveRouteBanner } from './src/components/ActiveRouteBanner';
import { UpdateModal } from './src/components/UpdateModal';
import { WeatherEffectsOverlay } from './src/components/WeatherEffectsOverlay';
import { GlassSurface } from './src/components/GlassSurface';
import { LinearGradient } from 'expo-linear-gradient';
import { theme } from './src/theme';
import { buildDepartureDateOptions, hasValidCoordinates } from './src/utils/distanceSteps';

type TabKey = 'explore' | 'planner' | 'profile';

function MainApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [clientConfig, setClientConfig] = useState<ClientConfig | null>(null);
  const [strideProfile, setStrideProfile] = useState<StrideProfile>(createDefaultStrideProfile());
  const [calibratingStride, setCalibratingStride] = useState<boolean>(false);
  const strideCm = strideProfile.strideCm;

  const {
    location,
    permissionStatus,
    canAskAgain,
    loading: locating,
    error: locationError,
    locateGps,
    openLocationSettings,
    setCustomDestination,
    updateAddressMeta,
  } = useLocation();
  const [pois, setPois] = useState<Poi[]>([]);
  const [poiSource, setPoiSource] = useState<'amap' | 'osm' | 'empty'>('osm');
  const [loadingPois, setLoadingPois] = useState<boolean>(false);
  const [loadingMorePois, setLoadingMorePois] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasMorePois, setHasMorePois] = useState<boolean>(false);
  const [searchScope, setSearchScope] = useState<'nearby' | 'city'>('nearby');
  const [sortBy, setSortBy] = useState<PoiSortMode>('default');
  const [emptyReason, setEmptyReason] = useState<string | null>(null);
  const [destinationInput, setDestinationInput] = useState<string>('');
  const [resolvingDestination, setResolvingDestination] = useState<boolean>(false);
  const [destinationError, setDestinationError] = useState<string | null>(null);
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [selectedPoiIds, setSelectedPoiIds] = useState<string[]>([]);
  const [detailPoi, setDetailPoi] = useState<Poi | null>(null);

  const [intensity, setIntensity] = useState<IntensityMode>('balanced');
  const [travelMode, setTravelMode] = useState<TravelMode>('auto');
  const [mealMode, setMealMode] = useState<MealMode>('auto');
  const [departureDate, setDepartureDate] = useState<string>(
    () => buildDepartureDateOptions(1)[0]?.date || new Date().toISOString().slice(0, 10)
  );
  const [weatherButler, setWeatherButler] = useState<TravelButlerReport | null>(null);
  const [loadingButler, setLoadingButler] = useState<boolean>(false);
  const [userPreference, setUserPreference] = useState<string>('');
  const [plan, setPlan] = useState<RoutePlan | null>(null);
  const [savedPlans, setSavedPlans] = useState<RoutePlan[]>([]);
  const [generatingPlan, setGeneratingPlan] = useState<boolean>(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [completedStopIds, setCompletedStopIds] = useState<string[]>([]);

  // Cloud sync, visit history & active background route states (steps stay local-only)
  const [visitedSpots, setVisitedSpots] = useState<VisitedSpot[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<ActiveRouteSession | null>(null);
  const [distanceToNextMeters, setDistanceToNextMeters] = useState<number | null>(null);
  const [startingRoute, setStartingRoute] = useState<boolean>(false);

  // Local-only pedometer: ONLY tracks steps while an active route is started!
  const { currentSteps } = usePedometer({
    isTracking: Boolean(activeSession?.isActive),
    sessionKey: activeSession?.isActive ? `${activeSession.planId}:${activeSession.startedAt}` : null,
    planId: activeSession?.isActive ? activeSession.planId : null,
  });

  // App auto-update states
  const currentAppVersion = useMemo(() => getCurrentAppVersion(), []);
  const [autoUpdateEnabled, setAutoUpdateEnabledState] = useState<boolean>(true);
  const [weatherEffectsEnabled, setWeatherEffectsEnabledState] = useState<boolean>(false);
  const [availableRelease, setAvailableRelease] = useState<AppReleaseInfo | null>(null);
  const [updateModalVisible, setUpdateModalVisible] = useState<boolean>(false);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [downloadingUpdate, setDownloadingUpdate] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const stepsRef = useRef<number>(currentSteps);
  const locationRef = useRef(location);
  const idleSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const walkAnchorRef = useRef<{ lat: number; lng: number; steps: number; ts: number } | null>(null);

  useEffect(() => {
    stepsRef.current = currentSteps;
    setTrackedStepsForBackground(currentSteps);
    // Keep native Dynamic Island capsule updated with live local walked steps
    if (activeSession?.isActive && currentSteps > 0 && currentSteps % 15 === 0) {
      refreshBackgroundLiveDisplay(
        currentSteps,
        hasValidCoordinates(locationRef.current)
          ? { lat: locationRef.current.lat, lng: locationRef.current.lng }
          : undefined
      ).catch(() => {});
    }
  }, [currentSteps, activeSession?.isActive]);

  // Fetch Weather + Travel Butler advice whenever location, departure date, or travel mode changes
  useEffect(() => {
    if (!hasValidCoordinates(location)) return;
    let cancelled = false;
    setLoadingButler(true);
    fetchWeatherButler({
      lat: location.lat,
      lng: location.lng,
      city: location.city,
      date: departureDate,
      travelMode,
    })
      .then((res) => {
        if (!cancelled && res.butler) {
          setWeatherButler(res.butler);
          setLiveWeatherButler(res.butler);
          if (activeSession?.isActive) {
            refreshBackgroundLiveDisplay(
              stepsRef.current,
              hasValidCoordinates(locationRef.current)
                ? { lat: locationRef.current.lat, lng: locationRef.current.lng }
                : undefined
            ).catch(() => {});
          }
        }
      })
      .catch(() => {
        // keep previous butler report if offline
      })
      .finally(() => {
        if (!cancelled) setLoadingButler(false);
      });
    return () => {
      cancelled = true;
    };
  }, [location.lat, location.lng, location.city, departureDate, travelMode]);

  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  const nextActiveStop = useMemo(() => getNextUncompletedStop(activeSession), [activeSession]);

  const scheduleIdleCloudUpload = useCallback(() => {
    if (idleSyncTimerRef.current) {
      clearTimeout(idleSyncTimerRef.current);
    }
    idleSyncTimerRef.current = setTimeout(() => {
      performCloudUpload('background_idle')
        .then((res) => {
          if (res) {
            setVisitedSpots(res.visitedSpots);
            setSavedPlans(res.savedPlans);
            setLastSyncedAt(res.lastSyncedAt);
          }
        })
        .catch(() => {});
    }, 15000);
  }, []);

  const handleCalibrateStride = useCallback(async () => {
    setCalibratingStride(true);
    try {
      const next = await calibratePersonalStride(true);
      setStrideProfile(next);
      await saveLocalStrideCm(next.strideCm);
      scheduleIdleCloudUpload();
    } finally {
      setCalibratingStride(false);
    }
  }, [scheduleIdleCloudUpload]);

  const handleStartAppUpdate = useCallback(async (targetRelease?: AppReleaseInfo | null) => {
    const rel = targetRelease || availableRelease;
    if (!rel) return;
    setDownloadingUpdate(true);
    setDownloadProgress(0);
    setUpdateError(null);
    try {
      await downloadAndInstallUpdate(rel, (pct) => setDownloadProgress(pct));
    } catch (err: any) {
      setUpdateError(err?.message || '更新下载失败，请稍后重试');
    } finally {
      setDownloadingUpdate(false);
    }
  }, [availableRelease]);

  const handleManualCheckUpdate = useCallback(async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const res = await checkForAppUpdate(true);
      if (res.hasUpdate && res.latest) {
        setAvailableRelease(res.latest);
        setUpdateModalVisible(true);
      } else {
        setAvailableRelease(null);
        Alert.alert(
          '已是最新版本',
          `当前已安装最新版 v${res.current.version} (Build ${res.current.buildCode})。`
        );
      }
    } catch {
      Alert.alert('检查更新失败', '请检查网络连接后重试。');
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  const handleToggleAutoUpdate = useCallback((enabled: boolean) => {
    setAutoUpdateEnabledState(enabled);
    setAutoUpdateEnabled(enabled).catch(() => {});
  }, []);

  const handleToggleWeatherEffects = useCallback((enabled: boolean) => {
    setWeatherEffectsEnabledState(enabled);
    AsyncStorage.setItem('@wander_step:weather_effects_enabled_v1', enabled ? '1' : '0').catch(() => {});
  }, []);

  useEffect(() => {
    AsyncStorage.getItem('@wander_step:weather_effects_enabled_v1')
      .then((v) => {
        if (v === '1') setWeatherEffectsEnabledState(true);
      })
      .catch(() => {});
  }, []);

  // Auto-check GitHub Releases on app launch (and optionally auto-download on first open)
  useEffect(() => {
    let active = true;
    async function runStartupUpdateCheck() {
      const enabled = await getAutoUpdateEnabled();
      if (!active) return;
      setAutoUpdateEnabledState(enabled);
      if (!enabled) return;

      const res = await checkForAppUpdate(false);
      if (!active || !res.hasUpdate || !res.latest) return;
      setAvailableRelease(res.latest);
      if (!res.skipped) {
        setUpdateModalVisible(true);
        // First time seeing this new release on Android: auto-download & launch installer immediately
        if (Platform.OS === 'android' && res.latest.androidApkUrl) {
          const firstTime = await shouldAutoDownloadRelease(res.latest.tagName);
          if (active && firstTime) {
            await markReleaseAutoAttempted(res.latest.tagName);
            handleStartAppUpdate(res.latest).catch(() => {});
          }
        }
      }
    }
    const timer = setTimeout(() => {
      runStartupUpdateCheck().catch(() => {});
    }, 2500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await fetchClientConfig();
      setClientConfig(cfg);
    } catch {
      // Backend might not be reachable yet
    }
  }, []);

  // Hydrate local + cloud history, auto-calibrate personal stride from health history,
  // register daily dawn / idle background sync & resume active route
  useEffect(() => {
    let mounted = true;
    initNotifications().catch(() => {});
    registerAutoBackgroundSync().catch(() => {});

    async function bootstrapCloudState() {
      const local = await loadLocalSnapshot();
      if (mounted) {
        setStrideProfile(local.strideProfile);
        setVisitedSpots(local.visitedSpots);
        setSavedPlans(local.savedPlans);
        setLastSyncedAt(local.lastSyncedAt);
        if (local.activeSession?.isActive) {
          setActiveSession(local.activeSession);
          setPlan(local.activeSession.plan);
          setCompletedStopIds(local.activeSession.completedStopIds || []);
        } else if (local.savedPlans.length > 0) {
          setPlan(local.savedPlans[0]);
        }
      }

      const hydrated = await hydrateFromCloud();
      if (!mounted) return;
      setStrideProfile(hydrated.strideProfile);
      setVisitedSpots(hydrated.visitedSpots);
      setSavedPlans(hydrated.savedPlans);
      setLastSyncedAt(hydrated.lastSyncedAt);

      // Silently compare Health Connect / Apple Health 30-day history to auto-calibrate stride
      calibratePersonalStride(false)
        .then((calibrated) => {
          if (!mounted) return;
          if (
            calibrated.sampleCount > 0 ||
            hydrated.strideProfile.sampleCount === 0
          ) {
            setStrideProfile(calibrated);
            saveLocalStrideCm(calibrated.strideCm).catch(() => {});
            if (calibrated.strideCm !== hydrated.strideProfile.strideCm) {
              scheduleIdleCloudUpload();
            }
          }
        })
        .catch(() => {});

      if (hydrated.activeSession?.isActive) {
        setActiveSession(hydrated.activeSession);
        setPlan(hydrated.activeSession.plan);
        setCompletedStopIds(hydrated.activeSession.completedStopIds || []);
        resumeActiveRouteIfNeeded(stepsRef.current, {
          lat: locationRef.current.lat,
          lng: locationRef.current.lng,
        }).catch(() => {});
      } else if (!local.activeSession?.isActive && hydrated.savedPlans.length > 0) {
        setPlan((prev) => prev || hydrated.savedPlans[0]);
      }
    }

    bootstrapCloudState();
    return () => {
      mounted = false;
      if (idleSyncTimerRef.current) clearTimeout(idleSyncTimerRef.current);
    };
  }, [scheduleIdleCloudUpload]);

  // Subscribe to background / foreground active-route auto check-in events
  useEffect(() => {
    const unsubscribe = subscribeActiveRouteEvents((event) => {
      setActiveSession(event.session);
      setDistanceToNextMeters(event.distanceToNextMeters);
      if (event.session) {
        setCompletedStopIds(event.session.completedStopIds || []);
      }
      if (event.updatedVisitedSpots) {
        setVisitedSpots(event.updatedVisitedSpots);
      }
    });
    return unsubscribe;
  }, []);

  // Handle tapping an arrival auto-check-in notification or ongoing live route notification
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as Record<string, any> | undefined;
      if (data?.type === 'auto_checkin' || data?.type === 'live_route_status') {
        setActiveTab('planner');
        if (data?.stopId) {
          setActiveSession((currentSession) => {
            const matchedStop = currentSession?.plan.stops.find((s) => s.id === data.stopId);
            if (matchedStop) setDetailPoi(matchedStop);
            return currentSession;
          });
        }
      }
    });
    return () => sub.remove();
  }, []);

  // Auto-sync when app moves to background, push fresh Dynamic Island / background live capsule,
  // and re-hydrate any background auto check-ins on resume
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        refreshBackgroundLiveDisplay(
          stepsRef.current,
          !locationRef.current.isSimulated
            ? { lat: locationRef.current.lat, lng: locationRef.current.lng }
            : undefined
        ).catch(() => {});
        performCloudUpload('background_idle')
          .then((res) => {
            if (res) setLastSyncedAt(res.lastSyncedAt);
          })
          .catch(() => {});
      } else if (nextState === 'active') {
        loadLocalSnapshot()
          .then((snap) => {
            setVisitedSpots(snap.visitedSpots);
            setSavedPlans(snap.savedPlans);
            setLastSyncedAt(snap.lastSyncedAt);
            if (snap.activeSession?.isActive) {
              setActiveSession(snap.activeSession);
              setCompletedStopIds(snap.activeSession.completedStopIds || []);
              refreshBackgroundLiveDisplay(
                stepsRef.current,
                hasValidCoordinates(locationRef.current)
                  ? { lat: locationRef.current.lat, lng: locationRef.current.lng }
                  : undefined
              ).catch(() => {});
            }
          })
          .catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  // Foreground continuous GPS watcher while an active route is running (auto check-in <= 120m)
  useEffect(() => {
    if (!activeSession?.isActive || Platform.OS === 'web') {
      if (!activeSession?.isActive) setDistanceToNextMeters(null);
      return;
    }

    let watchSub: Location.LocationSubscription | null = null;
    let active = true;

    async function startForegroundWatcher() {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted' || !active) return;

        watchSub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: 8000,
            distanceInterval: 15,
          },
          (pos) => {
            if (!active || !pos?.coords) return;
            processLocationForActiveRoute(
              pos.coords.latitude,
              pos.coords.longitude,
              stepsRef.current
            ).catch(() => {});

            // Passive walking stride calibration fallback using GPS distance / pedometer steps
            if ((pos.coords.accuracy ?? 999) <= 30) {
              const nowTs = Date.now();
              const anchor = walkAnchorRef.current;
              if (!anchor) {
                walkAnchorRef.current = {
                  lat: pos.coords.latitude,
                  lng: pos.coords.longitude,
                  steps: stepsRef.current,
                  ts: nowTs,
                };
              } else {
                const dist = haversineMeters(
                  anchor.lat,
                  anchor.lng,
                  pos.coords.latitude,
                  pos.coords.longitude
                );
                const stepsDelta = stepsRef.current - anchor.steps;
                const durationSec = (nowTs - anchor.ts) / 1000;
                if (dist >= 40 && stepsDelta >= 45 && durationSec >= 25) {
                  walkAnchorRef.current = {
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    steps: stepsRef.current,
                    ts: nowTs,
                  };
                  recordWalkingMotionSample({
                    distanceMeters: dist,
                    stepsDelta,
                    durationSeconds: durationSec,
                  })
                    .then((updatedProfile) => {
                      if (updatedProfile) {
                        setStrideProfile(updatedProfile);
                        saveLocalStrideCm(updatedProfile.strideCm).catch(() => {});
                        scheduleIdleCloudUpload();
                      }
                    })
                    .catch(() => {});
                } else if (durationSec > 180) {
                  walkAnchorRef.current = {
                    lat: pos.coords.latitude,
                    lng: pos.coords.longitude,
                    steps: stepsRef.current,
                    ts: nowTs,
                  };
                }
              }
            }
          }
        );
      } catch {
        // background task will still handle updates if granted
      }
    }

    startForegroundWatcher();
    return () => {
      active = false;
      watchSub?.remove();
    };
  }, [activeSession?.isActive, activeSession?.planId]);

  const loadNearby = useCallback(
    async (
      overrideKeyword?: string,
      overrideScope?: 'nearby' | 'city',
      targetPage = 1,
      append = false,
      overrideSort?: PoiSortMode
    ) => {
      if (location.lat === 0 && location.lng === 0) {
        return;
      }
      if (append) {
        setLoadingMorePois(true);
      } else {
        setLoadingPois(true);
      }
      const kw = overrideKeyword !== undefined ? overrideKeyword : searchKeyword;
      const scope = overrideScope !== undefined ? overrideScope : searchScope;
      const sort = overrideSort !== undefined ? overrideSort : sortBy;
      try {
        const res = await fetchNearby({
          lat: location.lat,
          lng: location.lng,
          keyword: kw,
          scope,
          // In real GPS mode, let backend ReverseGeocode resolve the exact current city & district (e.g. 萧山区)!
          city: location.isSimulated ? location.city : (scope === 'city' ? location.city : ''),
          sort,
          page: targetPage,
          pageSize: 25,
          strideCm,
        });
        setPoiSource(res.source);
        setCurrentPage(targetPage);
        setHasMorePois(Boolean(res.hasMore));
        setEmptyReason(res.emptyReason || null);
        if (append) {
          setPois((prev) => {
            const seen = new Set(prev.map((item) => item.id));
            const next = res.pois.filter((item) => !seen.has(item.id));
            return [...prev, ...next];
          });
        } else {
          setPois(res.pois);
        }
        if (res.location && !location.isSimulated && !append) {
          updateAddressMeta(res.location);
        }
      } catch {
        // Keep previous list if offline
      } finally {
        setLoadingPois(false);
        setLoadingMorePois(false);
      }
    },
    [location.lat, location.lng, location.city, location.isSimulated, searchKeyword, searchScope, sortBy, strideCm, updateAddressMeta]
  );

  const handleLoadMorePois = useCallback(() => {
    if (loadingPois || loadingMorePois || !hasMorePois) return;
    loadNearby(undefined, undefined, currentPage + 1, true);
  }, [loadingPois, loadingMorePois, hasMorePois, currentPage, loadNearby]);

  const handleSubmitDestination = useCallback(
    async (overrideDest?: string) => {
      const q = (overrideDest !== undefined ? overrideDest : destinationInput).trim();
      if (!q) return;
      setResolvingDestination(true);
      setDestinationError(null);
      try {
        const res = await geocodeDestination(q);
        setCustomDestination(res.location);
        setSearchScope('city');
        setSelectedPoiIds([]);
      } catch (err: any) {
        setDestinationError(err?.message || '目的地解析失败，请换个地名重试');
      } finally {
        setResolvingDestination(false);
      }
    },
    [destinationInput, setCustomDestination]
  );

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    loadNearby();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.lat, location.lng, searchScope, sortBy, strideCm]);

  const handleToggleSelectPoi = useCallback((id: string) => {
    setSelectedPoiIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleGeneratePlan = useCallback(async () => {
    setGeneratingPlan(true);
    setPlanError(null);
    try {
      const res = await createRoutePlan({
        lat: location.lat,
        lng: location.lng,
        city: location.city,
        intensity,
        travelMode,
        mealMode,
        departureDate,
        selectedPoiIds,
        userPreference,
        strideCm,
        pois,
      });
      setPlan(res.plan);
      if (res.plan.weatherButler) {
        setWeatherButler(res.plan.weatherButler);
      }
      setCompletedStopIds([]);
      // Only persist & upload the full route to cloud when the user explicitly starts ("开启此路线")
    } catch (err: any) {
      setPlanError(err?.message || '生成路线失败，请检查后端服务');
    } finally {
      setGeneratingPlan(false);
    }
  }, [
    location.lat,
    location.lng,
    location.city,
    intensity,
    travelMode,
    mealMode,
    departureDate,
    selectedPoiIds,
    userPreference,
    strideCm,
    pois,
  ]);

  const handleSelectSavedPlan = useCallback(
    (selected: RoutePlan) => {
      setPlan(selected);
      setActiveTab('planner');
      if (activeSession?.isActive && activeSession.planId === selected.id) {
        setCompletedStopIds(activeSession.completedStopIds || []);
      } else {
        setCompletedStopIds([]);
      }
    },
    [activeSession]
  );

  const handleRemovePlan = useCallback(
    (planId: string) => {
      Alert.alert('移除规划行程', '确定移除这条规划行程吗？若行程正在运行将同步结束后台挂起。', [
        { text: '取消', style: 'cancel' },
        {
          text: '确定移除',
          style: 'destructive',
          onPress: async () => {
            if (activeSession?.isActive && activeSession.planId === planId) {
              await stopActiveRoute();
              setActiveSession(null);
              setDistanceToNextMeters(null);
            }
            const remaining = await removeLocalPlan(planId);
            setSavedPlans(remaining);
            setPlan((prev) => (prev?.id === planId ? remaining[0] || null : prev));
            performCloudUpload('realtime')
              .then((res) => {
                if (res) setLastSyncedAt(res.lastSyncedAt);
              })
              .catch(() => {});
          },
        },
      ]);
    },
    [activeSession]
  );

  const handleStartRoute = useCallback(
    async (targetPlan: RoutePlan) => {
      setStartingRoute(true);
      try {
        // Persist the entire route to cloud ONLY when starting this route!
        const updatedPlans = await saveLocalPlan(targetPlan);
        setSavedPlans(updatedPlans);

        const result = await startActiveRoute({
          plan: targetPlan,
          completedStopIds: plan?.id === targetPlan.id ? completedStopIds : [],
          currentSteps: stepsRef.current,
          currentLocation: !location.isSimulated
            ? { lat: location.lat, lng: location.lng }
            : undefined,
        });
        setActiveSession(result.session);
        setPlan(targetPlan);
        setCompletedStopIds(result.session.completedStopIds || []);
        setDistanceToNextMeters(result.distanceToNextMeters);
        const snap = await loadLocalSnapshot();
        setVisitedSpots(snap.visitedSpots);
      } finally {
        setStartingRoute(false);
      }
    },
    [plan?.id, completedStopIds, location.isSimulated, location.lat, location.lng]
  );

  const handleStopRoute = useCallback(async () => {
    await stopActiveRoute();
    setActiveSession(null);
    setDistanceToNextMeters(null);
  }, []);

  const handleToggleStopCompleted = useCallback(
    (stopId: string) => {
      setCompletedStopIds((prev) => {
        const alreadyDone = prev.includes(stopId);
        const next = alreadyDone ? prev.filter((id) => id !== stopId) : [...prev, stopId];

        // Record visited footprint when checking in a stop
        if (!alreadyDone && plan) {
          const stop = plan.stops.find((s) => s.id === stopId);
          if (stop) {
            reportPoiCompletion({
              id: stop.id,
              name: stop.name,
              city: plan.city || location.city,
              category: stop.category,
            }).catch(() => {});
            recordVisitedSpotLocal({
              poi: stop,
              city: plan.city || location.city,
              district: location.district,
              source: 'manual',
              routeTitle: plan.title,
            })
              .then((updated) => {
                setVisitedSpots(updated);
                performCloudUpload('realtime')
                  .then((res) => {
                    if (res) setLastSyncedAt(res.lastSyncedAt);
                  })
                  .catch(() => {});
              })
              .catch(() => {});
          }
        }

        // Keep active route Live Activity / ongoing notification in sync
        if (activeSession?.isActive && plan && activeSession.planId === plan.id) {
          updateActiveRouteSessionStops({
            session: activeSession,
            completedStopIds: next,
            currentSteps: stepsRef.current,
            currentLocation: !location.isSimulated
              ? { lat: location.lat, lng: location.lng }
              : undefined,
          })
            .then(setActiveSession)
            .catch(() => {});
        }

        return next;
      });
    },
    [plan, activeSession, location.city, location.district, location.isSimulated, location.lat, location.lng]
  );

  const syncMutatedPlan = useCallback(
    async (nextPlan: RoutePlan) => {
      setPlan(nextPlan);
      const validIds = new Set(nextPlan.stops.map((s) => s.id));
      const nextCompleted = completedStopIds.filter((id) => validIds.has(id));
      if (nextCompleted.length !== completedStopIds.length) {
        setCompletedStopIds(nextCompleted);
      }

      // If this plan is already saved locally, keep the saved copy in sync
      if (savedPlans.some((p) => p.id === nextPlan.id)) {
        saveLocalPlan(nextPlan)
          .then(setSavedPlans)
          .catch(() => {});
      }

      // If this plan is currently active, keep activeSession & Fluid Cloud live display in sync
      if (activeSession?.isActive && activeSession.planId === nextPlan.id) {
        const updatedSession: ActiveRouteSession = {
          ...activeSession,
          plan: nextPlan,
          completedStopIds: nextCompleted,
        };
        setActiveSession(updatedSession);
        await saveLocalActiveSession(updatedSession).catch(() => {});
        refreshBackgroundLiveDisplay(
          stepsRef.current,
          hasValidCoordinates(locationRef.current)
            ? { lat: locationRef.current.lat, lng: locationRef.current.lng }
            : undefined
        ).catch(() => {});
      }
    },
    [completedStopIds, savedPlans, activeSession]
  );

  const hydrateRealSegments = useCallback(
    async (targetPlan: RoutePlan) => {
      if (!targetPlan.stops.length || !hasValidCoordinates(locationRef.current)) return;
      try {
        const res = await recalculatePlanSegments({
          originLat: locationRef.current.lat,
          originLng: locationRef.current.lng,
          city: targetPlan.city || locationRef.current.city,
          strideCm,
          stops: targetPlan.stops.map((s) => ({
            id: s.id,
            lat: s.lat,
            lng: s.lng,
            transitMode: s.transitMode || (s.needsSubway ? 'subway' : 'walk'),
          })),
        });
        if (!res.segments?.length) return;
        const byId = new Map(res.segments.map((seg) => [seg.id, seg]));
        setPlan((current) => {
          if (!current || current.id !== targetPlan.id) return current;
          const hydratedStops = current.stops.map((s) => {
            const seg = byId.get(s.id);
            if (!seg) return s;
            const activeMode = s.transitMode || (s.needsSubway ? 'subway' : 'walk');
            const activeOpt = seg.travelOptions?.find((o) => o.mode === activeMode);
            const walkSteps = activeOpt ? activeOpt.walkSteps : seg.walkFromPrevSteps;
            const venueExploreSteps = s.venueExploreSteps || (s.category === 'food' ? 450 : 2200);
            return {
              ...s,
              transitDetail: seg.transitDetail || s.transitDetail,
              travelOptions: seg.travelOptions && seg.travelOptions.length > 0 ? seg.travelOptions : s.travelOptions,
              walkFromPrevMeters: seg.walkFromPrevMeters || s.walkFromPrevMeters,
              walkFromPrevMinutes: activeOpt ? activeOpt.durationMinutes : seg.walkFromPrevMinutes,
              walkFromPrevSteps: walkSteps,
              segmentTotalSteps: walkSteps + venueExploreSteps,
            };
          });
          return rebuildPlanAfterMutation(
            current,
            hydratedStops,
            { lat: locationRef.current.lat, lng: locationRef.current.lng },
            strideCm,
            hydratedStops.length
          );
        });
      } catch {
        // Keep optimistic local metrics if offline
      }
    },
    [strideCm]
  );

  const handleRemoveStop = useCallback(
    (stopId: string) => {
      if (!plan) return;
      if (plan.stops.length <= 1) {
        Alert.alert('至少保留 1 站', '路线至少需要保留一个目的地，可以先添加或更换其他地点。');
        return;
      }
      const idx = plan.stops.findIndex((s) => s.id === stopId);
      if (idx < 0) return;
      const remaining = plan.stops.filter((s) => s.id !== stopId);
      const nextPlan = rebuildPlanAfterMutation(
        plan,
        remaining,
        { lat: location.lat, lng: location.lng },
        strideCm,
        idx
      );
      syncMutatedPlan(nextPlan);
      hydrateRealSegments(nextPlan);
    },
    [plan, location.lat, location.lng, strideCm, syncMutatedPlan, hydrateRealSegments]
  );

  const handleReplaceStop = useCallback(
    (stopId: string, newPoi: Poi) => {
      if (!plan) return;
      const idx = plan.stops.findIndex((s) => s.id === stopId);
      if (idx < 0) return;
      const prevPoint =
        idx === 0
          ? { lat: location.lat, lng: location.lng }
          : { lat: plan.stops[idx - 1].lat, lng: plan.stops[idx - 1].lng };
      const replacement = createPlanStopFromPoi(newPoi, idx + 1, prevPoint, strideCm);
      const nextStops = [...plan.stops];
      nextStops[idx] = replacement;
      const nextPlan = rebuildPlanAfterMutation(
        plan,
        nextStops,
        { lat: location.lat, lng: location.lng },
        strideCm,
        idx
      );
      syncMutatedPlan(nextPlan);
      hydrateRealSegments(nextPlan);
    },
    [plan, location.lat, location.lng, strideCm, syncMutatedPlan, hydrateRealSegments]
  );

  const handleAddStop = useCallback(
    (newPoi: Poi) => {
      if (!plan) return;
      if (plan.stops.some((s) => s.id === newPoi.id)) return;
      const lastStop = plan.stops[plan.stops.length - 1];
      const prevPoint = lastStop
        ? { lat: lastStop.lat, lng: lastStop.lng }
        : { lat: location.lat, lng: location.lng };
      const added = createPlanStopFromPoi(newPoi, plan.stops.length + 1, prevPoint, strideCm);
      const nextStops = [...plan.stops, added];
      const nextPlan = rebuildPlanAfterMutation(
        plan,
        nextStops,
        { lat: location.lat, lng: location.lng },
        strideCm,
        plan.stops.length
      );
      syncMutatedPlan(nextPlan);
      hydrateRealSegments(nextPlan);
    },
    [plan, location.lat, location.lng, strideCm, syncMutatedPlan, hydrateRealSegments]
  );

  const handleMoveStop = useCallback(
    (stopId: string, direction: 'up' | 'down') => {
      if (!plan) return;
      const idx = plan.stops.findIndex((s) => s.id === stopId);
      if (idx < 0) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= plan.stops.length) return;
      const nextStops = [...plan.stops];
      const [moved] = nextStops.splice(idx, 1);
      nextStops.splice(targetIdx, 0, moved);
      const nextPlan = rebuildPlanAfterMutation(
        plan,
        nextStops,
        { lat: location.lat, lng: location.lng },
        strideCm,
        Math.min(idx, targetIdx)
      );
      syncMutatedPlan(nextPlan);
      hydrateRealSegments(nextPlan);
    },
    [plan, location.lat, location.lng, strideCm, syncMutatedPlan, hydrateRealSegments]
  );

  const handleReorderStop = useCallback(
    (fromIdx: number, toIdx: number, deferHydrate = false) => {
      setPlan((current) => {
        if (!current) return current;
        if (
          fromIdx < 0 ||
          toIdx < 0 ||
          fromIdx >= current.stops.length ||
          toIdx >= current.stops.length ||
          fromIdx === toIdx
        ) {
          return current;
        }
        const nextStops = [...current.stops];
        const [moved] = nextStops.splice(fromIdx, 1);
        nextStops.splice(toIdx, 0, moved);
        const nextPlan = rebuildPlanAfterMutation(
          current,
          nextStops,
          { lat: locationRef.current.lat, lng: locationRef.current.lng },
          strideCm,
          Math.min(fromIdx, toIdx)
        );
        if (!deferHydrate) {
          syncMutatedPlan(nextPlan);
          hydrateRealSegments(nextPlan);
        }
        return nextPlan;
      });
    },
    [strideCm, syncMutatedPlan, hydrateRealSegments]
  );

  const handleFinishReorder = useCallback(() => {
    setPlan((current) => {
      if (current) {
        syncMutatedPlan(current);
        hydrateRealSegments(current);
      }
      return current;
    });
  }, [syncMutatedPlan, hydrateRealSegments]);

  const handleSelectStopTravelMode = useCallback(
    (stopId: string, mode: 'walk' | 'subway' | 'taxi') => {
      if (!plan) return;
      const nextStops = plan.stops.map((s) => {
        if (s.id !== stopId) return s;
        const opt = s.travelOptions?.find((o) => o.mode === mode);
        return {
          ...s,
          transitMode: mode,
          needsSubway: mode === 'subway',
          walkFromPrevMinutes: opt ? opt.durationMinutes : s.walkFromPrevMinutes,
          walkFromPrevSteps: opt ? opt.walkSteps : s.walkFromPrevSteps,
        };
      });
      const nextPlan = rebuildPlanAfterMutation(
        plan,
        nextStops,
        { lat: location.lat, lng: location.lng },
        strideCm,
        nextStops.length // preserve existing backend traffic/transit details on all stops
      );
      syncMutatedPlan(nextPlan);
    },
    [plan, location.lat, location.lng, strideCm, syncMutatedPlan]
  );

  const handleToggleVisitedPoi = useCallback(
    async (poi: Poi) => {
      const existing = findVisitedSpotMatch(poi, visitedSpots, location.city);
      if (existing) {
        const updated = await removeVisitedSpotLocal(existing.key);
        setVisitedSpots(updated);
      } else {
        const updated = await recordVisitedSpotLocal({
          poi,
          city: location.city,
          district: location.district,
          source: 'manual',
        });
        setVisitedSpots(updated);
        reportPoiCompletion({
          id: poi.id,
          name: poi.name,
          city: location.city,
          category: poi.category,
        }).catch(() => {});
      }
      performCloudUpload('realtime')
        .then((res) => {
          if (res) setLastSyncedAt(res.lastSyncedAt);
        })
        .catch(() => {});
    },
    [visitedSpots, location.city, location.district]
  );

  const detailVisitedRecord = useMemo(
    () => (detailPoi ? findVisitedSpotMatch(detailPoi, visitedSpots, location.city) : null),
    [detailPoi, visitedSpots, location.city]
  );

  const [exploreScrollTopSignal, setExploreScrollTopSignal] = useState(0);
  const lastExploreTapRef = useRef<number>(0);

  const tabs: {
    key: TabKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    activeIcon: keyof typeof Ionicons.glyphMap;
  }[] = [
    { key: 'explore', label: '探索', icon: 'compass-outline', activeIcon: 'compass' },
    { key: 'planner', label: '规划', icon: 'map-outline', activeIcon: 'map' },
    { key: 'profile', label: '我的', icon: 'person-outline', activeIcon: 'person' },
  ];

  return (
    <LinearGradient
      colors={['#FAF7F2', '#F4EFE6', '#F7F5F0']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.bgGradient}
    >
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <StatusBar style="dark" />

      {/* Active Screen */}
      <View style={styles.body}>
        {activeTab === 'explore' && (
          <ExploreScreen
            location={location}
            strideCm={strideCm}
            permissionStatus={permissionStatus}
            canAskAgain={canAskAgain}
            locating={locating}
            locationError={locationError}
            pois={pois}
            poiSource={poiSource}
            loadingPois={loadingPois}
            loadingMorePois={loadingMorePois}
            hasMorePois={hasMorePois}
            searchScope={searchScope}
            sortBy={sortBy}
            emptyReason={emptyReason}
            destinationInput={destinationInput}
            resolvingDestination={resolvingDestination}
            destinationError={destinationError}
            searchKeyword={searchKeyword}
            selectedPoiIds={selectedPoiIds}
            visitedSpots={visitedSpots}
            onChangeScope={(sc) => setSearchScope(sc)}
            onChangeSortBy={(s) => setSortBy(s)}
            onChangeDestinationInput={setDestinationInput}
            onSubmitDestination={handleSubmitDestination}
            onChangeSearchKeyword={setSearchKeyword}
            onSubmitSearch={(kw) => loadNearby(kw, undefined, 1, false)}
            onLoadMore={handleLoadMorePois}
            onLocateGps={() => {
              setSearchScope('nearby');
              locateGps();
            }}
            onOpenLocationSettings={openLocationSettings}
            onRefreshPois={() => loadNearby(undefined, undefined, 1, false)}
            onToggleSelectPoi={handleToggleSelectPoi}
            onOpenDetail={setDetailPoi}
            onGoToPlanner={() => setActiveTab('planner')}
            scrollToTopSignal={exploreScrollTopSignal}
          />
        )}
        {activeTab === 'planner' && (
          <PlannerScreen
            location={location}
            strideCm={strideCm}
            intensity={intensity}
            travelMode={travelMode}
            mealMode={mealMode}
            departureDate={departureDate}
            weatherButler={weatherButler}
            loadingButler={loadingButler}
            userPreference={userPreference}
            selectedPoiCount={selectedPoiIds.length}
            plan={plan}
            savedPlans={savedPlans}
            activeSession={activeSession}
            distanceToNextMeters={distanceToNextMeters}
            startingRoute={startingRoute}
            generating={generatingPlan}
            error={planError}
            completedStopIds={completedStopIds}
            visitedSpots={visitedSpots}
            currentSteps={currentSteps}
            onChangeIntensity={setIntensity}
            onChangeTravelMode={setTravelMode}
            onChangeMealMode={setMealMode}
            onChangeDepartureDate={setDepartureDate}
            onChangePreference={setUserPreference}
            onGeneratePlan={handleGeneratePlan}
            onSelectSavedPlan={handleSelectSavedPlan}
            onRemovePlan={handleRemovePlan}
            onStartRoute={handleStartRoute}
            onStopRoute={handleStopRoute}
            onToggleStopCompleted={handleToggleStopCompleted}
            onOpenDetail={setDetailPoi}
            candidatePois={pois}
            onRemoveStop={handleRemoveStop}
            onReplaceStop={handleReplaceStop}
            onAddStop={handleAddStop}
            onMoveStop={handleMoveStop}
            onReorderStop={handleReorderStop}
            onFinishReorder={handleFinishReorder}
            onSelectStopTravelMode={handleSelectStopTravelMode}
          />
        )}
        {activeTab === 'profile' && (
          <ProfileScreen
            location={location}
            isRouteActive={Boolean(activeSession?.isActive)}
            currentSteps={currentSteps}
            strideCm={strideCm}
            plan={plan}
            savedPlans={savedPlans}
            completedStopIds={completedStopIds}
            visitedSpots={visitedSpots}
            clientConfig={clientConfig}
            healthGranted={strideProfile.permissionStatus === 'granted'}
            calibratingHealth={calibratingStride}
            lastSyncedAt={lastSyncedAt}
            currentVersionLabel={`v${currentAppVersion.version} (Build ${currentAppVersion.buildCode})`}
            hasAvailableUpdate={Boolean(availableRelease)}
            checkingUpdate={checkingUpdate}
            autoUpdateEnabled={autoUpdateEnabled}
            weatherEffectsEnabled={weatherEffectsEnabled}
            onSelectSavedPlan={handleSelectSavedPlan}
            onRemovePlan={handleRemovePlan}
            onToggleAutoUpdate={handleToggleAutoUpdate}
            onToggleWeatherEffects={handleToggleWeatherEffects}
            onCheckUpdate={handleManualCheckUpdate}
            onRequestHealthPermission={handleCalibrateStride}
            onReloadBackend={async () => {
              await loadConfig();
              await loadNearby();
              const synced = await hydrateFromCloud();
              setStrideProfile(synced.strideProfile);
              setVisitedSpots(synced.visitedSpots);
              setSavedPlans(synced.savedPlans);
              setLastSyncedAt(synced.lastSyncedAt);
            }}
          />
        )}
      </View>

      {/* Swipeable Fixed Floating Active Route Card */}
      {activeSession?.isActive ? (
        <ActiveRouteBanner
          session={activeSession}
          nextStop={nextActiveStop}
          currentLocation={location}
          distanceToNextMeters={distanceToNextMeters}
          strideCm={strideCm}
          currentSteps={currentSteps}
          onPressOpenPlanner={() => {
            setPlan(activeSession.plan);
            setActiveTab('planner');
          }}
          onPressStopDetail={(stop) => setDetailPoi(stop)}
          onStopRoute={handleStopRoute}
        />
      ) : null}

      {/* In-App Rich POI Detail Modal */}
      <PoiDetailModal
        poi={detailPoi}
        city={location.city}
        isSelected={Boolean(detailPoi && selectedPoiIds.includes(detailPoi.id))}
        visitedRecord={detailVisitedRecord}
        onClose={() => setDetailPoi(null)}
        onToggleSelect={handleToggleSelectPoi}
        onToggleVisited={handleToggleVisitedPoi}
        onSelectNearbyPoi={(nearbyPoi) => setDetailPoi(nearbyPoi)}
      />

      {/* In-App Auto-Update Modal (GitHub Releases) */}
      <UpdateModal
        visible={updateModalVisible}
        current={currentAppVersion}
        release={availableRelease}
        downloading={downloadingUpdate}
        progress={downloadProgress}
        error={updateError}
        onStartUpdate={() => handleStartAppUpdate(availableRelease)}
        onDismiss={() => setUpdateModalVisible(false)}
        onSkipVersion={() => {
          if (availableRelease?.tagName) {
            skipReleaseTag(availableRelease.tagName).catch(() => {});
          }
          setUpdateModalVisible(false);
        }}
      />

      {/* Floating Liquid Glass Bottom Tab Bar */}
      <View style={styles.tabBarOuter}>
        <GlassSurface style={styles.tabBarGlass} contentStyle={styles.tabBar} intensity={60}>
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                style={[styles.tabItem, active && styles.tabItemActive]}
                onPress={() => {
                  if (tab.key === 'explore' && activeTab === 'explore') {
                    const now = Date.now();
                    if (now - lastExploreTapRef.current < 380) {
                      lastExploreTapRef.current = 0;
                      setExploreScrollTopSignal((n) => n + 1);
                      loadNearby(undefined, undefined, 1, false);
                      return;
                    }
                    lastExploreTapRef.current = now;
                  } else {
                    lastExploreTapRef.current = 0;
                  }
                  setActiveTab(tab.key);
                }}
              >
                <View style={styles.tabIconWrap}>
                  <Ionicons
                    name={active ? tab.activeIcon : tab.icon}
                    size={21}
                    color={active ? theme.colors.accent : theme.colors.inkMuted}
                  />
                  {tab.key === 'profile' && availableRelease ? <View style={styles.tabBadgeDot} /> : null}
                </View>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </GlassSurface>
      </View>
      </SafeAreaView>
      <WeatherEffectsOverlay
        enabled={weatherEffectsEnabled}
        weather={weatherButler?.weather || null}
      />
    </LinearGradient>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bgGradient: { flex: 1 },
  safeArea: { flex: 1 },
  body: { flex: 1 },
  tabBarOuter: {
    paddingHorizontal: 14,
    paddingBottom: 6,
    paddingTop: 2,
  },
  tabBarGlass: {
    borderRadius: 24,
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    borderRadius: 18,
    gap: 2,
  },
  tabItemActive: {
    backgroundColor: 'rgba(200, 90, 50, 0.12)',
  },
  tabIconWrap: { position: 'relative' },
  tabBadgeDot: {
    position: 'absolute',
    top: -1,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  tabLabel: { fontSize: 11, fontWeight: '600', color: theme.colors.inkMuted },
  tabLabelActive: { color: theme.colors.accent, fontWeight: '800' },
});
