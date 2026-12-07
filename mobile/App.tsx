import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { ClientConfig, IntensityMode, Poi, RoutePlan } from './src/types';
import {
  createRoutePlan,
  fetchClientConfig,
  fetchNearby,
  geocodeDestination,
  syncStepsToServer,
} from './src/services/api';
import { useLocation } from './src/hooks/useLocation';
import { usePedometer } from './src/hooks/usePedometer';
import { ExploreScreen } from './src/screens/ExploreScreen';
import { PlannerScreen } from './src/screens/PlannerScreen';
import { StepsScreen } from './src/screens/StepsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { PoiDetailModal } from './src/components/PoiDetailModal';
import { theme } from './src/theme';

type TabKey = 'explore' | 'planner' | 'steps' | 'settings';

function MainApp() {
  const [activeTab, setActiveTab] = useState<TabKey>('explore');
  const [clientConfig, setClientConfig] = useState<ClientConfig | null>(null);
  const [strideCm, setStrideCm] = useState<number>(72);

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
  const { sensorAvailable, currentSteps, statusText, addSimulatedSteps, resetSimulatedSteps } = usePedometer();

  const [pois, setPois] = useState<Poi[]>([]);
  const [poiSource, setPoiSource] = useState<'amap' | 'osm' | 'empty'>('osm');
  const [loadingPois, setLoadingPois] = useState<boolean>(false);
  const [loadingMorePois, setLoadingMorePois] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasMorePois, setHasMorePois] = useState<boolean>(false);
  const [searchScope, setSearchScope] = useState<'nearby' | 'city'>('nearby');
  const [destinationInput, setDestinationInput] = useState<string>('');
  const [resolvingDestination, setResolvingDestination] = useState<boolean>(false);
  const [destinationError, setDestinationError] = useState<string | null>(null);
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [selectedPoiIds, setSelectedPoiIds] = useState<string[]>([]);
  const [detailPoi, setDetailPoi] = useState<Poi | null>(null);

  const [intensity, setIntensity] = useState<IntensityMode>('balanced');
  const [userPreference, setUserPreference] = useState<string>('');
  const [plan, setPlan] = useState<RoutePlan | null>(null);
  const [generatingPlan, setGeneratingPlan] = useState<boolean>(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [completedStopIds, setCompletedStopIds] = useState<string[]>([]);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await fetchClientConfig();
      setClientConfig(cfg);
      if (cfg.defaultStrideCm) setStrideCm(cfg.defaultStrideCm);
    } catch {
      // Backend might not be reachable yet; handled in Settings
    }
  }, []);

  const loadNearby = useCallback(
    async (overrideKeyword?: string, overrideScope?: 'nearby' | 'city', targetPage = 1, append = false) => {
      if (append) {
        setLoadingMorePois(true);
      } else {
        setLoadingPois(true);
      }
      const kw = overrideKeyword !== undefined ? overrideKeyword : searchKeyword;
      const scope = overrideScope !== undefined ? overrideScope : searchScope;
      try {
        const res = await fetchNearby({
          lat: location.lat,
          lng: location.lng,
          keyword: kw,
          scope,
          city: location.city,
          page: targetPage,
          pageSize: 15,
          strideCm,
        });
        setPoiSource(res.source);
        setCurrentPage(targetPage);
        setHasMorePois(Boolean(res.hasMore));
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
    [location.lat, location.lng, location.city, location.isSimulated, searchKeyword, searchScope, strideCm, updateAddressMeta]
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
  }, [location.lat, location.lng, searchScope, strideCm]);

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
        selectedPoiIds,
        userPreference,
        strideCm,
        pois,
      });
      setPlan(res.plan);
      setCompletedStopIds([]);
    } catch (err: any) {
      setPlanError(err?.message || '生成路线失败，请检查后端服务');
    } finally {
      setGeneratingPlan(false);
    }
  }, [location.lat, location.lng, location.city, intensity, selectedPoiIds, userPreference, strideCm, pois]);

  const handleToggleStopCompleted = useCallback((stopId: string) => {
    setCompletedStopIds((prev) =>
      prev.includes(stopId) ? prev.filter((id) => id !== stopId) : [...prev, stopId]
    );
  }, []);

  const handleSyncSteps = useCallback(async () => {
    await syncStepsToServer({
      deviceId: 'mobile-user',
      currentSteps,
      plannedSteps: plan?.metrics.totalEstimatedSteps || 0,
      strideCm,
      completedStopIds,
    });
  }, [currentSteps, plan, strideCm, completedStopIds]);

  const tabs: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'explore', label: '搜索探索', icon: 'compass-outline' },
    { key: 'planner', label: 'AI 规划', icon: 'map-outline' },
    { key: 'steps', label: '步数统计', icon: 'footsteps-outline' },
    { key: 'settings', label: '设置', icon: 'settings-outline' },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />

      {/* App Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoText}>步</Text>
          </View>
          <View>
            <Text style={styles.appName}>步履寻味</Text>
            <Text style={styles.appTagline}>实时检索 · AI 路线 · Watch 级计步</Text>
          </View>
        </View>
        <Pressable style={styles.stepPill} onPress={() => setActiveTab('steps')}>
          <Ionicons name="footsteps" size={13} color={theme.colors.accent} />
          <Text style={styles.stepPillText}>{currentSteps.toLocaleString()} 步</Text>
        </Pressable>
      </View>

      {/* Active Screen */}
      <View style={styles.body}>
        {activeTab === 'explore' && (
          <ExploreScreen
            location={location}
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
            destinationInput={destinationInput}
            resolvingDestination={resolvingDestination}
            destinationError={destinationError}
            searchKeyword={searchKeyword}
            selectedPoiIds={selectedPoiIds}
            onChangeScope={(sc) => setSearchScope(sc)}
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
          />
        )}
        {activeTab === 'planner' && (
          <PlannerScreen
            location={location}
            intensity={intensity}
            userPreference={userPreference}
            selectedPoiCount={selectedPoiIds.length}
            plan={plan}
            generating={generatingPlan}
            error={planError}
            completedStopIds={completedStopIds}
            currentSteps={currentSteps}
            onChangeIntensity={setIntensity}
            onChangePreference={setUserPreference}
            onGeneratePlan={handleGeneratePlan}
            onToggleStopCompleted={handleToggleStopCompleted}
            onOpenDetail={setDetailPoi}
          />
        )}
        {activeTab === 'steps' && (
          <StepsScreen
            currentSteps={currentSteps}
            sensorAvailable={sensorAvailable}
            sensorStatus={statusText}
            strideCm={strideCm}
            plan={plan}
            completedStopIds={completedStopIds}
            onAddSimulatedSteps={addSimulatedSteps}
            onResetSimulatedSteps={resetSimulatedSteps}
            onSyncSteps={handleSyncSteps}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsScreen
            clientConfig={clientConfig}
            strideCm={strideCm}
            onChangeStride={setStrideCm}
            onReloadBackend={async () => {
              await loadConfig();
              await loadNearby();
            }}
          />
        )}
      </View>

      {/* In-App Rich POI Detail Modal */}
      <PoiDetailModal
        poi={detailPoi}
        city={location.city}
        isSelected={Boolean(detailPoi && selectedPoiIds.includes(detailPoi.id))}
        onClose={() => setDetailPoi(null)}
        onToggleSelect={handleToggleSelectPoi}
      />

      {/* Bottom Tab Bar */}
      <View style={styles.tabBar}>
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={styles.tabItem}
              onPress={() => setActiveTab(tab.key)}
            >
              <Ionicons
                name={tab.icon}
                size={21}
                color={active ? theme.colors.accent : theme.colors.inkMuted}
              />
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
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
  safeArea: { flex: 1, backgroundColor: theme.colors.bg },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logoBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  appName: { fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  appTagline: { fontSize: 11, color: theme.colors.inkMuted },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  stepPillText: { fontSize: 12, fontWeight: '800', color: theme.colors.accent },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 8,
    paddingBottom: 6,
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 3 },
  tabLabel: { fontSize: 11, fontWeight: '600', color: theme.colors.inkMuted },
  tabLabelActive: { color: theme.colors.accent, fontWeight: '700' },
});
