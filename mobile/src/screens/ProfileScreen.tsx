import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Pedometer } from 'expo-sensors';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ClientConfig, LocationInfo, RoutePlan, VisitedSpot } from '../types';
import { getServerUrl, setServerUrl } from '../services/api';
import { formatVisitDateShort } from '../services/cloudSyncService';
import { computeLiveDistanceAndSteps, formatDistanceShort, hasValidCoordinates } from '../utils/distanceSteps';
import { StepRingCard } from '../components/StepRingCard';
import { GlassSurface } from '../components/GlassSurface';
import { theme } from '../theme';

interface Props {
  location: LocationInfo;
  isRouteActive: boolean;
  currentSteps: number;
  strideCm: number;
  plan: RoutePlan | null;
  savedPlans: RoutePlan[];
  completedStopIds: string[];
  visitedSpots: VisitedSpot[];
  clientConfig: ClientConfig | null;
  healthGranted: boolean;
  calibratingHealth: boolean;
  lastSyncedAt: string | null;
  currentVersionLabel: string;
  hasAvailableUpdate: boolean;
  checkingUpdate: boolean;
  autoUpdateEnabled: boolean;
  weatherEffectsEnabled: boolean;
  onSelectSavedPlan: (plan: RoutePlan) => void;
  onRemovePlan: (planId: string) => void;
  onToggleAutoUpdate: (enabled: boolean) => void;
  onToggleWeatherEffects: (enabled: boolean) => void;
  onCheckUpdate: () => Promise<void>;
  onRequestHealthPermission: () => Promise<void>;
  onReloadBackend: () => Promise<void>;
}

const STORAGE_NOTIFY_KEY = '@wander_step:notify_enabled';
const STORAGE_STEP_ALERT_KEY = '@wander_step:step_goal_alert';

function formatSyncTime(iso: string | null): string {
  if (!iso) return '等待空闲或凌晨自动上传';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '已同步';
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function ProfileScreen({
  location,
  isRouteActive,
  currentSteps,
  strideCm,
  plan,
  savedPlans,
  completedStopIds,
  visitedSpots,
  clientConfig,
  healthGranted,
  calibratingHealth,
  lastSyncedAt,
  currentVersionLabel,
  hasAvailableUpdate,
  checkingUpdate,
  autoUpdateEnabled,
  weatherEffectsEnabled,
  onSelectSavedPlan,
  onRemovePlan,
  onToggleAutoUpdate,
  onToggleWeatherEffects,
  onCheckUpdate,
  onRequestHealthPermission,
  onReloadBackend,
}: Props) {
  const [section, setSection] = useState<'records' | 'settings'>('records');
  const [urlInput, setUrlInput] = useState('http://177.0.143.62:3001');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showDevConfig, setShowDevConfig] = useState(false);

  const [gpsGranted, setGpsGranted] = useState<boolean>(false);
  const [gpsServiceOn, setGpsServiceOn] = useState<boolean>(true);
  const [motionGranted, setMotionGranted] = useState<boolean>(false);
  const [notifyEnabled, setNotifyEnabled] = useState<boolean>(true);
  const [stepGoalAlert, setStepGoalAlert] = useState<boolean>(true);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  const plannedSteps = plan?.metrics.totalEstimatedSteps || 0;
  const remainingStops = (plan?.stops || []).filter((s) => !completedStopIds.includes(s.id));
  const liveFirstRemaining =
    remainingStops.length > 0 && hasValidCoordinates(location)
      ? computeLiveDistanceAndSteps(location, remainingStops[0], strideCm, remainingStops[0].walkFromPrevMeters)
      : null;
  const remainingStopsSteps = remainingStops.length > 0
    ? (liveFirstRemaining ? liveFirstRemaining.walkSteps + remainingStops[0].venueExploreSteps : remainingStops[0].segmentTotalSteps) +
      remainingStops.slice(1).reduce((acc, s) => acc + s.segmentTotalSteps, 0)
    : 0;

  const visitedCityCount = useMemo(
    () => new Set(visitedSpots.map((v) => v.city).filter(Boolean)).size,
    [visitedSpots]
  );
  const walkedKm = ((currentSteps * (strideCm / 100)) / 1000).toFixed(1);

  const combinedHealthMotionGranted = motionGranted && healthGranted;

  const refreshPermissions = useCallback(async () => {
    try {
      const locPerm = await Location.getForegroundPermissionsAsync();
      setGpsGranted(locPerm.status === 'granted');
      const svc = await Location.hasServicesEnabledAsync();
      setGpsServiceOn(svc);
    } catch {
      // ignore
    }
    try {
      const pedoPerm = await Pedometer.getPermissionsAsync();
      setMotionGranted(pedoPerm.status === 'granted');
    } catch {
      setMotionGranted(false);
    }
  }, []);

  useEffect(() => {
    getServerUrl().then(setUrlInput);
    refreshPermissions();
    AsyncStorage.getItem(STORAGE_NOTIFY_KEY).then((v) => {
      if (v !== null) setNotifyEnabled(v === '1');
    });
    AsyncStorage.getItem(STORAGE_STEP_ALERT_KEY).then((v) => {
      if (v !== null) setStepGoalAlert(v === '1');
    });
  }, [refreshPermissions]);

  async function handleRequestGps() {
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      setGpsGranted(res.status === 'granted');
      if (res.status !== 'granted') Linking.openSettings().catch(() => {});
    } catch {
      Linking.openSettings().catch(() => {});
    }
  }

  /**
   * Unified Motion + Health permission request:
   * requests hardware pedometer permission AND system Health Connect / Apple Health history together.
   */
  async function handleRequestUnifiedMotionHealth() {
    try {
      const res = await Pedometer.requestPermissionsAsync();
      setMotionGranted(res.status === 'granted');
    } catch {
      // continue to health permission
    }
    try {
      await onRequestHealthPermission();
    } catch {
      // ignore
    }
    await refreshPermissions();
  }

  async function toggleNotify(val: boolean) {
    setNotifyEnabled(val);
    await AsyncStorage.setItem(STORAGE_NOTIFY_KEY, val ? '1' : '0');
  }

  async function toggleStepAlert(val: boolean) {
    setStepGoalAlert(val);
    await AsyncStorage.setItem(STORAGE_STEP_ALERT_KEY, val ? '1' : '0');
  }

  async function handleClearCache() {
    try {
      await AsyncStorage.removeItem('@wander_step:daily_steps_v2');
      Alert.alert('清理完成', '已清理本地临时缓存数据。');
    } catch {
      Alert.alert('提示', '本地缓存已清空。');
    }
  }

  async function handleSaveUrl() {
    setStatusMsg('正在连接服务...');
    try {
      await setServerUrl(urlInput);
      await onReloadBackend();
      setStatusMsg('服务连接正常，配置已更新');
    } catch (err: any) {
      setStatusMsg(`连接失败：${err?.message || '请检查网络或服务地址'}`);
    }
  }

  function openBackendPath(path: string) {
    const clean = urlInput.trim().replace(/\/+$/, '');
    Linking.openURL(`${clean}${path}`);
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      {/* Liquid Glass Personal Overview Card */}
      <GlassSurface style={styles.heroGlass} intensity={50}>
        <LinearGradient
          colors={['rgba(200, 90, 50, 0.14)', 'rgba(30, 122, 76, 0.08)', 'rgba(255,255,255,0.2)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroInner}
        >
          <View style={styles.heroTopRow}>
            <View style={styles.avatarCircle}>
              <Ionicons name="footsteps" size={24} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle}>我的出行足迹</Text>
              <View style={styles.heroSyncRow}>
                <Ionicons name="cloud-done-outline" size={13} color={theme.colors.spot} />
                <Text style={styles.heroSub}>云端自动同步 · {formatSyncTime(lastSyncedAt)}</Text>
              </View>
            </View>
            {hasAvailableUpdate ? (
              <Pressable style={styles.updatePill} onPress={onCheckUpdate}>
                <Ionicons name="arrow-up-circle" size={14} color="#fff" />
                <Text style={styles.updatePillText}>有更新</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.summaryGrid}>
            <View style={styles.summaryTile}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.accentSoft }]}>
                <Ionicons name="footsteps-outline" size={16} color={theme.colors.accent} />
              </View>
              <Text style={styles.tileVal}>{isRouteActive ? currentSteps.toLocaleString() : '待开启'}</Text>
              <Text style={styles.tileLabel}>路线实走步数</Text>
            </View>
            <View style={styles.summaryTile}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.spotSoft }]}>
                <Ionicons name="map-outline" size={16} color={theme.colors.spot} />
              </View>
              <Text style={styles.tileVal}>{visitedCityCount}</Text>
              <Text style={styles.tileLabel}>探索城市</Text>
            </View>
            <View style={styles.summaryTile}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.foodSoft }]}>
                <Ionicons name="flag-outline" size={16} color={theme.colors.food} />
              </View>
              <Text style={styles.tileVal}>{visitedSpots.length}</Text>
              <Text style={styles.tileLabel}>去过地点</Text>
            </View>
            <View style={styles.summaryTile}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.blueSoft }]}>
                <Ionicons name="walk-outline" size={16} color={theme.colors.blue} />
              </View>
              <Text style={styles.tileVal}>{isRouteActive ? walkedKm : '0.0'}</Text>
              <Text style={styles.tileLabel}>本次 km</Text>
            </View>
          </View>
        </LinearGradient>
      </GlassSurface>

      {/* Liquid Glass Segmented Switcher: History & Steps vs Settings */}
      <GlassSurface style={styles.segmentGlass} contentStyle={styles.segmentRow} intensity={45}>
        <Pressable
          style={[styles.segmentBtn, section === 'records' && styles.segmentBtnActive]}
          onPress={() => setSection('records')}
        >
          <Ionicons
            name="time-outline"
            size={15}
            color={section === 'records' ? '#fff' : theme.colors.inkSecondary}
          />
          <Text style={[styles.segmentText, section === 'records' && styles.segmentTextActive]}>
            足迹与步数记录
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segmentBtn, section === 'settings' && styles.segmentBtnActive]}
          onPress={() => setSection('settings')}
        >
          <Ionicons
            name="settings-outline"
            size={15}
            color={section === 'settings' ? '#fff' : theme.colors.inkSecondary}
          />
          <Text style={[styles.segmentText, section === 'settings' && styles.segmentTextActive]}>
            系统设置
          </Text>
          {hasAvailableUpdate ? <View style={styles.redDot} /> : null}
        </Pressable>
      </GlassSurface>

      {section === 'records' ? (
        <View style={styles.sectionStack}>
          <StepRingCard
            currentSteps={currentSteps}
            plannedSteps={plannedSteps}
            strideCm={strideCm}
            intensityLabel={plan?.intensityLabel}
            isRouteActive={isRouteActive}
            remainingLiveSteps={remainingStopsSteps}
          />

          {/* Remaining Stops Breakdown (only shown when a plan exists) */}
          {plan ? (
            <GlassSurface style={styles.cardGlass} contentStyle={styles.cardBody}>
              <View style={styles.rowBetween}>
                <View style={styles.rowGap}>
                  <Ionicons name="trail-sign-outline" size={17} color={theme.colors.accent} />
                  <Text style={styles.cardTitle}>当前路线待打卡站点</Text>
                </View>
                <View style={styles.countPillAmber}>
                  <Text style={styles.countPillAmberText}>剩 {remainingStops.length} 站</Text>
                </View>
              </View>

              {remainingStops.length > 0 ? (
                <>
                  <Text style={styles.desc}>
                    顺次完成预计还需步行约{' '}
                    <Text style={{ fontWeight: '800', color: theme.colors.accent }}>
                      {remainingStopsSteps.toLocaleString()} 步
                    </Text>
                  </Text>
                  <View style={styles.stopList}>
                    {remainingStops.map((s) => (
                      <View key={s.id} style={styles.stopRow}>
                        <View style={styles.stopNum}>
                          <Text style={styles.stopNumText}>{s.order}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.stopName}>{s.name}</Text>
                          <Text style={styles.stopMeta}>
                            路程 {s.walkFromPrevSteps.toLocaleString()} 步 + 游览 {s.venueExploreSteps.toLocaleString()} 步
                          </Text>
                        </View>
                        <Text style={styles.stopTotal}>{s.segmentTotalSteps.toLocaleString()} 步</Text>
                      </View>
                    ))}
                  </View>
                </>
              ) : (
                <View style={styles.inlineDone}>
                  <Ionicons name="trophy" size={18} color={theme.colors.spot} />
                  <Text style={styles.inlineDoneText}>当前路线所有站点已全部打卡完成！</Text>
                </View>
              )}
            </GlassSurface>
          ) : null}

          {/* Visited Footprints History */}
          <GlassSurface style={styles.cardGlass} contentStyle={styles.cardBody}>
            <View style={styles.rowBetween}>
              <View style={styles.rowGap}>
                <Ionicons name="bookmarks-outline" size={17} color={theme.colors.spot} />
                <Text style={styles.cardTitle}>历史足迹记录</Text>
              </View>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>
                  {visitedCityCount} 城 · {visitedSpots.length} 处
                </Text>
              </View>
            </View>

            {visitedSpots.length > 0 ? (
              <View style={styles.visitList}>
                {visitedSpots.slice(0, 15).map((spot) => (
                  <View key={spot.key} style={styles.visitRow}>
                    <View
                      style={[
                        styles.visitIcon,
                        {
                          backgroundColor:
                            spot.category === 'food' ? theme.colors.foodSoft : theme.colors.spotSoft,
                        },
                      ]}
                    >
                      <Ionicons
                        name={spot.category === 'food' ? 'restaurant-outline' : 'location-outline'}
                        size={16}
                        color={spot.category === 'food' ? theme.colors.food : theme.colors.spot}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={styles.visitTitleRow}>
                        <Text style={styles.visitName} numberOfLines={1}>
                          {spot.name}
                        </Text>
                        {spot.source === 'auto' ? (
                          <View style={styles.autoTag}>
                            <Ionicons name="sparkles" size={9} color={theme.colors.spot} />
                            <Text style={styles.autoTagText}>自动打卡</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.visitMeta} numberOfLines={1}>
                        {spot.city} · {formatVisitDateShort(spot.lastVisitedAt)}
                        {spot.visitCount > 1 ? ` · 共去过 ${spot.visitCount} 次` : ''}
                      </Text>
                    </View>
                    <Ionicons name="checkmark-circle" size={17} color={theme.colors.spot} />
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.emptyCardInner}>
                <View style={styles.emptyMiniIcon}>
                  <Ionicons name="map-outline" size={24} color={theme.colors.spot} />
                </View>
                <Text style={styles.emptyMiniTitle}>还没有打卡足迹</Text>
                <Text style={styles.emptyMiniSub}>
                  开启路线后到达景点会自动打卡，或在详情页手动标记「已去过」，数据将永久存入云端数据库。
                </Text>
              </View>
            )}
          </GlassSurface>

          {/* Started Cloud Routes History (Saved only when user starts a route!) */}
          <GlassSurface style={styles.cardGlass} contentStyle={styles.cardBody}>
            <View style={styles.rowBetween}>
              <View style={styles.rowGap}>
                <Ionicons name="map-outline" size={16} color={theme.colors.blue} />
                <Text style={styles.cardTitle}>已开启的云端行程</Text>
              </View>
              <Text style={styles.mutedSmall}>{savedPlans.length} 条</Text>
            </View>

            {savedPlans.length > 0 ? (
              <View style={styles.visitList}>
                {savedPlans.map((item) => (
                  <Pressable
                    key={item.id}
                    style={styles.visitRow}
                    onPress={() => onSelectSavedPlan(item)}
                  >
                    <View style={[styles.visitIcon, { backgroundColor: theme.colors.blueSoft }]}>
                      <Ionicons name="navigate-outline" size={16} color={theme.colors.blue} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.visitName} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.visitMeta} numberOfLines={1}>
                        {item.city} · {item.stops.length} 段目的地 · {item.intensityLabel}
                      </Text>
                    </View>
                    <Pressable
                      hitSlop={8}
                      onPress={(e) => {
                        e.stopPropagation();
                        onRemovePlan(item.id);
                      }}
                    >
                      <Ionicons name="trash-outline" size={16} color={theme.colors.danger} />
                    </Pressable>
                  </Pressable>
                ))}
              </View>
            ) : (
              <View style={styles.emptyCardInner}>
                <View style={[styles.emptyMiniIcon, { backgroundColor: theme.colors.blueSoft }]}>
                  <Ionicons name="compass-outline" size={24} color={theme.colors.blue} />
                </View>
                <Text style={styles.emptyMiniTitle}>暂无已开启的行程记录</Text>
                <Text style={styles.emptyMiniSub}>
                  仅在点击「开启此路线」后才会把完整路线同步到云端保存，步数仅保留在本机。
                </Text>
              </View>
            )}
          </GlassSurface>
        </View>
      ) : (
        <View style={styles.sectionStack}>
          {/* Permissions & Notifications */}
          <Text style={styles.groupHeader}>系统权限与通知管理</Text>
          <GlassSurface style={styles.cardGlass} contentStyle={{ padding: 0 }}>
            <Pressable style={styles.settingRow} onPress={handleRequestGps}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.accentSoft }]}>
                <Ionicons name="location-outline" size={18} color={theme.colors.accent} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>GPS 定位权限</Text>
                <Text style={styles.rowSub}>
                  {!gpsServiceOn
                    ? '系统定位总开关未开启'
                    : gpsGranted
                      ? '已授权 · 实时探索周边与到达自动打卡'
                      : '未授权 · 点击立即开启定位权限'}
                </Text>
              </View>
              <View style={[styles.statusBadge, gpsGranted && gpsServiceOn ? styles.badgeOk : styles.badgeWarn]}>
                <Text
                  style={[
                    styles.statusBadgeText,
                    gpsGranted && gpsServiceOn ? styles.badgeOkText : styles.badgeWarnText,
                  ]}
                >
                  {gpsGranted && gpsServiceOn ? '已开启' : '去开启'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
            </Pressable>

            <View style={styles.divider} />

            {/* Unified Motion + Health Permission Row (No Stride Display) */}
            <Pressable
              style={styles.settingRow}
              onPress={handleRequestUnifiedMotionHealth}
              disabled={calibratingHealth}
            >
              <View style={[styles.iconBox, { backgroundColor: theme.colors.spotSoft }]}>
                <Ionicons name="heart-outline" size={18} color={theme.colors.spot} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>运动与健康权限</Text>
                <Text style={styles.rowSub}>
                  {combinedHealthMotionGranted
                    ? '已授权 · 自动同步硬件计步与系统健康记录'
                    : motionGranted || healthGranted
                      ? '部分已开启 · 点击补全运动与健康数据授权'
                      : '未授权 · 一键授权计步传感器与健康历史记录'}
                </Text>
              </View>
              {calibratingHealth ? (
                <ActivityIndicator size="small" color={theme.colors.accent} />
              ) : (
                <>
                  <View
                    style={[
                      styles.statusBadge,
                      combinedHealthMotionGranted ? styles.badgeOk : styles.badgeWarn,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        combinedHealthMotionGranted ? styles.badgeOkText : styles.badgeWarnText,
                      ]}
                    >
                      {combinedHealthMotionGranted ? '已开启' : '去开启'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
                </>
              )}
            </Pressable>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.blueSoft }]}>
                <Ionicons name="notifications-outline" size={18} color={theme.colors.blue} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>行程与打卡提醒通知</Text>
                <Text style={styles.rowSub}>后台灵动岛/胶囊展示与到达自动打卡提醒</Text>
              </View>
              <Switch
                value={notifyEnabled}
                onValueChange={toggleNotify}
                trackColor={{ false: '#D6D3D1', true: theme.colors.accent }}
                thumbColor="#fff"
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={[styles.iconBox, { backgroundColor: '#E0F2FE' }]}>
                <Ionicons name="rainy-outline" size={18} color="#0284C7" />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>天气页面特效</Text>
                <Text style={styles.rowSub}>按小/中/大雨、下雪与雨夹雪展示动态粒子（默认关闭）</Text>
              </View>
              <Switch
                value={weatherEffectsEnabled}
                onValueChange={onToggleWeatherEffects}
                trackColor={{ false: '#D6D3D1', true: theme.colors.accent }}
                thumbColor="#fff"
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.foodSoft }]}>
                <Ionicons name="trophy-outline" size={18} color={theme.colors.food} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>每日步数目标达成提醒</Text>
                <Text style={styles.rowSub}>达成每日步数或路线目标时提示</Text>
              </View>
              <Switch
                value={stepGoalAlert}
                onValueChange={toggleStepAlert}
                trackColor={{ false: '#D6D3D1', true: theme.colors.accent }}
                thumbColor="#fff"
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.spotSoft }]}>
                <Ionicons name="cloud-done-outline" size={18} color={theme.colors.spot} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>云端自动同步与凌晨上传</Text>
                <Text style={styles.rowSub}>
                  已记录 {visitedSpots.length} 处足迹 · 每日凌晨及空闲自动上传
                </Text>
              </View>
              <View style={[styles.statusBadge, styles.badgeOk]}>
                <Text style={[styles.statusBadgeText, styles.badgeOkText]}>自动</Text>
              </View>
            </View>

            <View style={styles.divider} />

            <Pressable style={styles.settingRow} onPress={() => Linking.openSettings().catch(() => {})}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceMuted }]}>
                <Ionicons name="options-outline" size={18} color={theme.colors.inkSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>前往系统应用权限设置</Text>
                <Text style={styles.rowSub}>管理后台定位、通知横幅与自启动设置</Text>
              </View>
              <Ionicons name="open-outline" size={16} color={theme.colors.inkMuted} />
            </Pressable>
          </GlassSurface>

          {/* Updates, General & Privacy */}
          <Text style={styles.groupHeader}>应用更新与通用</Text>
          <GlassSurface style={styles.cardGlass} contentStyle={{ padding: 0 }}>
            <View style={styles.settingRow}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.blueSoft }]}>
                <Ionicons name="refresh-circle-outline" size={18} color={theme.colors.blue} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>启动时自动检测更新</Text>
                <Text style={styles.rowSub}>首次打开新版本自动比对 GitHub Releases 并下载</Text>
              </View>
              <Switch
                value={autoUpdateEnabled}
                onValueChange={onToggleAutoUpdate}
                trackColor={{ false: '#D6D3D1', true: theme.colors.accent }}
                thumbColor="#fff"
              />
            </View>

            <View style={styles.divider} />

            <Pressable style={styles.settingRow} onPress={onCheckUpdate} disabled={checkingUpdate}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.accentSoft }]}>
                <Ionicons name="cloud-download-outline" size={18} color={theme.colors.accent} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>检查版本更新</Text>
                <Text style={styles.rowSub}>当前版本 {currentVersionLabel}</Text>
              </View>
              {checkingUpdate ? (
                <ActivityIndicator size="small" color={theme.colors.accent} />
              ) : hasAvailableUpdate ? (
                <View style={[styles.statusBadge, styles.badgeWarn]}>
                  <Text style={[styles.statusBadgeText, styles.badgeWarnText]}>发现新版本</Text>
                </View>
              ) : (
                <Text style={styles.versionTag}>检查更新</Text>
              )}
              <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable style={styles.settingRow} onPress={handleClearCache}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceMuted }]}>
                <Ionicons name="trash-outline" size={17} color={theme.colors.inkSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>清理本地缓存</Text>
                <Text style={styles.rowSub}>清空本地临时步数缓存（不影响云端足迹）</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable style={styles.settingRow} onPress={() => setLegalModal('privacy')}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.spotSoft }]}>
                <Ionicons name="shield-checkmark-outline" size={17} color={theme.colors.spot} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>隐私政策</Text>
                <Text style={styles.rowSub}>了解定位与运动健康数据的保护说明</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable style={styles.settingRow} onPress={() => setLegalModal('terms')}>
              <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceMuted }]}>
                <Ionicons name="document-text-outline" size={17} color={theme.colors.inkSecondary} />
              </View>
              <View style={styles.rowBody}>
                <Text style={styles.rowTitle}>用户服务协议</Text>
                <Text style={styles.rowSub}>步履寻味使用条款与免责声明</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
            </Pressable>
          </GlassSurface>

          {/* Collapsible Server & Admin Config */}
          <Text style={styles.groupHeader}>服务端与后台配置</Text>
          <GlassSurface style={styles.cardGlass} contentStyle={styles.cardBody}>
            <Pressable
              style={styles.rowBetween}
              onPress={() => setShowDevConfig((v) => !v)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>AI 与高德地图服务状态</Text>
                <Text style={styles.mutedSmall}>点击展开修改后端地址或进入管理后台</Text>
              </View>
              <Ionicons
                name={showDevConfig ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={theme.colors.inkSecondary}
              />
            </Pressable>

            <View style={styles.statusRow}>
              <View style={[styles.pill, clientConfig?.aiConfigured ? styles.pillOk : styles.pillWarn]}>
                <Ionicons
                  name={clientConfig?.aiConfigured ? 'sparkles' : 'sparkles-outline'}
                  size={12}
                  color={clientConfig?.aiConfigured ? theme.colors.spot : theme.colors.food}
                />
                <Text
                  style={[
                    styles.pillText,
                    clientConfig?.aiConfigured ? styles.pillOkText : styles.pillWarnText,
                  ]}
                >
                  {clientConfig?.aiConfigured ? 'AI 大模型已配置' : 'AI Token 待配置'}
                </Text>
              </View>
              <View style={[styles.pill, clientConfig?.amapConfigured ? styles.pillOk : styles.pillWarn]}>
                <Ionicons
                  name={clientConfig?.amapConfigured ? 'map' : 'map-outline'}
                  size={12}
                  color={clientConfig?.amapConfigured ? theme.colors.spot : theme.colors.food}
                />
                <Text
                  style={[
                    styles.pillText,
                    clientConfig?.amapConfigured ? styles.pillOkText : styles.pillWarnText,
                  ]}
                >
                  {clientConfig?.amapConfigured ? '高德实时地图已接入' : '开源地图模式'}
                </Text>
              </View>
            </View>

            {showDevConfig ? (
              <>
                <Text style={styles.label}>服务端 API 地址</Text>
                <TextInput
                  style={styles.input}
                  value={urlInput}
                  onChangeText={setUrlInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="http://177.0.143.62:3001"
                />

                <View style={styles.btnRow}>
                  <Pressable style={styles.primaryBtn} onPress={handleSaveUrl}>
                    <Text style={styles.primaryBtnText}>保存并测试连接</Text>
                  </Pressable>
                  <Pressable style={styles.secondaryBtn} onPress={() => openBackendPath('/admin')}>
                    <Ionicons name="open-outline" size={15} color={theme.colors.ink} />
                    <Text style={styles.secondaryBtnText}>打开配置后台</Text>
                  </Pressable>
                </View>

                {statusMsg ? <Text style={styles.msg}>{statusMsg}</Text> : null}
              </>
            ) : null}
          </GlassSurface>
        </View>
      )}

      {/* In-App Legal Modal */}
      <Modal
        visible={Boolean(legalModal)}
        animationType="slide"
        transparent
        onRequestClose={() => setLegalModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {legalModal === 'privacy' ? '《步履寻味》隐私政策' : '《步履寻味》用户服务协议'}
              </Text>
              <Pressable onPress={() => setLegalModal(null)}>
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody}>
              {legalModal === 'privacy' ? (
                <>
                  <Text style={styles.modalPara}>
                    1. 位置信息（GPS）：用于周边与全城美食景点探索、AI 顺路规划以及开启行程后的到达自动打卡，您可随时在系统设置中管理。
                  </Text>
                  <Text style={styles.modalPara}>
                    2. 运动与健康数据：仅用于读取硬件计步与历史健康记录以准确估算今日步行与行程进度，不用于广告或跨应用追踪。
                  </Text>
                  <Text style={styles.modalPara}>
                    3. 数据安全：历史足迹与步数同步存储于您指定的私有云端数据库，AI 与地图密钥仅保存在服务端。
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.modalPara}>
                    1. 本应用提供基于地理位置的美食景点精准检索、AI 地铁/步行路线规划与足迹记录服务，行程时间与步数估算仅供参考。
                  </Text>
                  <Text style={styles.modalPara}>
                    2. 商户营业时间、价格与景区开放状态可能随时变动，出行前请留意现场公告。
                  </Text>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 14, paddingBottom: 110, gap: 12 },
  heroGlass: { borderRadius: 22 },
  heroInner: { padding: 16, gap: 14 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { fontSize: 18, fontWeight: '800', color: theme.colors.ink },
  heroSyncRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  heroSub: { fontSize: 11.5, color: theme.colors.inkSecondary, fontWeight: '600' },
  updatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
  },
  updatePillText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  summaryGrid: { flexDirection: 'row', gap: 8 },
  summaryTile: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.9)',
  },
  tileIcon: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileVal: { fontSize: 15, fontWeight: '800', color: theme.colors.ink },
  tileLabel: { fontSize: 10.5, color: theme.colors.inkMuted, fontWeight: '600' },
  segmentGlass: { borderRadius: 16 },
  segmentRow: { flexDirection: 'row', padding: 5, gap: 6 },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 12,
  },
  segmentBtnActive: { backgroundColor: theme.colors.ink },
  segmentText: { fontSize: 13, fontWeight: '700', color: theme.colors.inkSecondary },
  segmentTextActive: { color: '#fff' },
  redDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#EF4444' },
  sectionStack: { gap: 12 },
  groupHeader: {
    fontSize: 12.5,
    fontWeight: '700',
    color: theme.colors.inkMuted,
    marginTop: 2,
    marginLeft: 4,
  },
  cardGlass: { borderRadius: 20 },
  cardBody: { padding: 15, gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: theme.colors.ink },
  mutedSmall: { fontSize: 11.5, color: theme.colors.inkMuted, marginTop: 1 },
  desc: { fontSize: 12.5, color: theme.colors.inkSecondary, lineHeight: 18 },
  countPill: {
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  countPillText: { fontSize: 11, fontWeight: '700', color: theme.colors.spot },
  countPillAmber: {
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  countPillAmberText: { fontSize: 11, fontWeight: '700', color: theme.colors.accent },
  stopList: { gap: 8 },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(247, 245, 240, 0.8)',
    padding: 10,
    borderRadius: 12,
  },
  stopNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: theme.colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNumText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  stopName: { fontSize: 13.5, fontWeight: '700', color: theme.colors.ink },
  stopMeta: { fontSize: 11, color: theme.colors.inkMuted, marginTop: 2 },
  stopTotal: { fontSize: 13, fontWeight: '800', color: theme.colors.accent },
  inlineDone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.spotSoft,
    padding: 11,
    borderRadius: 12,
  },
  inlineDoneText: { fontSize: 13, fontWeight: '700', color: theme.colors.spot },
  visitList: { gap: 8 },
  visitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(247, 245, 240, 0.85)',
    padding: 10,
    borderRadius: 12,
  },
  visitIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visitTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  visitName: { fontSize: 13.5, fontWeight: '700', color: theme.colors.ink, flexShrink: 1 },
  autoTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  autoTagText: { fontSize: 10, fontWeight: '700', color: theme.colors.spot },
  visitMeta: { fontSize: 11.5, color: theme.colors.inkMuted, marginTop: 2 },
  emptyCardInner: { alignItems: 'center', paddingVertical: 14, paddingHorizontal: 10, gap: 6 },
  emptyMiniIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: theme.colors.spotSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyMiniTitle: { fontSize: 14, fontWeight: '800', color: theme.colors.ink },
  emptyMiniSub: { fontSize: 12, color: theme.colors.inkMuted, textAlign: 'center', lineHeight: 17 },
  dayList: { gap: 9 },
  dayRow: {
    backgroundColor: 'rgba(247, 245, 240, 0.85)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    gap: 6,
  },
  dayTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dayDate: { fontSize: 12.5, fontWeight: '600', color: theme.colors.inkSecondary },
  daySteps: { fontSize: 13, fontWeight: '800', color: theme.colors.ink },
  dayBarTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(28, 25, 23, 0.08)',
    overflow: 'hidden',
  },
  dayBarFill: { height: '100%', borderRadius: 999, backgroundColor: theme.colors.accent },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 14.5, fontWeight: '700', color: theme.colors.ink },
  rowSub: { fontSize: 11.5, color: theme.colors.inkMuted, marginTop: 2 },
  divider: { height: 1, backgroundColor: 'rgba(232, 226, 217, 0.75)', marginLeft: 60 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.radius.pill },
  badgeOk: { backgroundColor: theme.colors.spotSoft },
  badgeWarn: { backgroundColor: theme.colors.foodSoft },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  badgeOkText: { color: theme.colors.spot },
  badgeWarnText: { color: theme.colors.food },
  versionTag: { fontSize: 11.5, color: theme.colors.inkMuted, fontWeight: '600' },
  statusRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  pillOk: { backgroundColor: theme.colors.spotSoft },
  pillWarn: { backgroundColor: theme.colors.foodSoft },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  pillOkText: { color: theme.colors.spot },
  pillWarnText: { color: theme.colors.food },
  label: { fontSize: 12.5, fontWeight: '600', color: theme.colors.inkSecondary, marginTop: 4 },
  input: {
    backgroundColor: 'rgba(247, 245, 240, 0.9)',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: theme.colors.ink,
  },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primaryBtn: {
    flex: 1,
    backgroundColor: theme.colors.accent,
    paddingVertical: 11,
    borderRadius: 11,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    flex: 1,
    backgroundColor: theme.colors.surfaceMuted,
    paddingVertical: 11,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  secondaryBtnText: { color: theme.colors.ink, fontSize: 13, fontWeight: '700' },
  msg: { fontSize: 12, color: theme.colors.inkSecondary, textAlign: 'center' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28,25,23,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '72%',
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  modalBody: { paddingVertical: 14, gap: 12 },
  modalPara: { fontSize: 13.5, color: theme.colors.inkSecondary, lineHeight: 21 },
});
