import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  ActiveRouteSession,
  IntensityMode,
  LocationInfo,
  MealMode,
  Poi,
  RoutePlan,
  TravelButlerReport,
  TravelMode,
  VisitedSpot,
} from '../types';
import { theme } from '../theme';
import {
  RouteMapCard,
  openAmapNavigation,
  resolveFallbackLineColor,
} from '../components/RouteMapCard';
import { RouteProgressTrack } from '../components/RouteProgressTrack';
import { TravelButlerCard } from '../components/TravelButlerCard';
import { SwipeableStopRow } from '../components/SwipeableStopRow';
import { StopPickerModal } from '../components/StopPickerModal';
import { DragHandle } from '../components/DragHandle';
import { findVisitedSpotMatch, formatVisitDateShort } from '../services/cloudSyncService';
import {
  computeLiveDistanceAndSteps,
  formatDistanceShort,
  hasValidCoordinates,
} from '../utils/distanceSteps';

interface Props {
  location: LocationInfo;
  strideCm: number;
  intensity: IntensityMode;
  travelMode: TravelMode;
  mealMode: MealMode;
  departureDate: string;
  weatherButler: TravelButlerReport | null;
  loadingButler: boolean;
  userPreference: string;
  selectedPoiCount: number;
  plan: RoutePlan | null;
  savedPlans: RoutePlan[];
  activeSession: ActiveRouteSession | null;
  distanceToNextMeters: number | null;
  startingRoute: boolean;
  generating: boolean;
  error: string | null;
  completedStopIds: string[];
  visitedSpots: VisitedSpot[];
  currentSteps: number;
  onChangeIntensity: (mode: IntensityMode) => void;
  onChangeTravelMode: (mode: TravelMode) => void;
  onChangeMealMode: (mode: MealMode) => void;
  onChangeDepartureDate: (date: string) => void;
  onChangePreference: (val: string) => void;
  onGeneratePlan: () => void;
  onSelectSavedPlan: (plan: RoutePlan) => void;
  onRemovePlan: (planId: string) => void;
  onStartRoute: (plan: RoutePlan) => void;
  onStopRoute: () => void;
  onToggleStopCompleted: (stopId: string) => void;
  onOpenDetail: (poi: Poi) => void;
  candidatePois: Poi[];
  onRemoveStop: (stopId: string) => void;
  onReplaceStop: (stopId: string, newPoi: Poi) => void;
  onAddStop: (newPoi: Poi) => void;
  onMoveStop: (stopId: string, direction: 'up' | 'down') => void;
  onReorderStop: (fromIdx: number, toIdx: number, deferHydrate?: boolean) => void;
  onFinishReorder: () => void;
  onSelectStopTravelMode: (stopId: string, mode: 'walk' | 'subway' | 'taxi') => void;
}

const TRAVEL_MODE_OPTIONS: {
  id: TravelMode;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'auto', label: '智能推荐', icon: 'sparkles-outline' },
  { id: 'walk', label: '纯步行', icon: 'walk-outline' },
  { id: 'transit', label: '地铁公交', icon: 'subway-outline' },
  { id: 'drive', label: '开车自驾', icon: 'car-outline' },
  { id: 'roadtrip', label: '高速沿途', icon: 'map-outline' },
];

const MEAL_MODE_OPTIONS: {
  id: MealMode;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: 'auto', label: '景食均衡', icon: 'restaurant-outline' },
  { id: 'none', label: '纯玩不含餐', icon: 'compass-outline' },
  { id: 'one_meal', label: '中途吃一顿', icon: 'fast-food-outline' },
  { id: 'foodie', label: '美食为主', icon: 'flame-outline' },
];

const INTENSITY_OPTIONS: {
  id: IntensityMode;
  title: string;
  desc: string;
  stepRange: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    id: 'high',
    title: '特种兵高强度',
    desc: '6-7 站密集打卡',
    stepRange: '约 18,000+ 步',
    icon: 'flame-outline',
  },
  {
    id: 'balanced',
    title: '经典平衡游',
    desc: '4-5 站景食均衡',
    stepRange: '约 10,000-14,000 步',
    icon: 'walk-outline',
  },
  {
    id: 'relaxed',
    title: '轻松慢漫游',
    desc: '3 站少走不累脚',
    stepRange: '约 5,000-8,500 步',
    icon: 'cafe-outline',
  },
  {
    id: 'foodie',
    title: '必吃美食专享',
    desc: '高分老店+顺路消食',
    stepRange: '约 7,000-11,500 步',
    icon: 'restaurant-outline',
  },
];

export function PlannerScreen({
  location,
  strideCm,
  intensity,
  travelMode,
  mealMode,
  departureDate,
  weatherButler,
  loadingButler,
  userPreference,
  selectedPoiCount,
  plan,
  savedPlans,
  activeSession,
  distanceToNextMeters,
  startingRoute,
  generating,
  error,
  completedStopIds,
  visitedSpots,
  currentSteps,
  onChangeIntensity,
  onChangeTravelMode,
  onChangeMealMode,
  onChangeDepartureDate,
  onChangePreference,
  onGeneratePlan,
  onSelectSavedPlan,
  onRemovePlan,
  onStartRoute,
  onStopRoute,
  onToggleStopCompleted,
  onOpenDetail,
  candidatePois,
  onRemoveStop,
  onReplaceStop,
  onAddStop,
  onMoveStop,
  onReorderStop,
  onFinishReorder,
  onSelectStopTravelMode,
}: Props) {
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerMode, setPickerMode] = useState<'add' | 'replace'>('add');
  const [replaceTarget, setReplaceTarget] = useState<{ id: string; name: string } | null>(null);
  const [draggingStopId, setDraggingStopId] = useState<string | null>(null);
  const dragOffsetY = useRef(new Animated.Value(0)).current;
  const dragScaleAnim = useRef(new Animated.Value(1)).current;
  const shiftAnimsRef = useRef<Record<string, Animated.Value>>({});
  const itemHeightsRef = useRef<Record<string, number>>({});
  const dragSessionRef = useRef<{
    stopId: string;
    fromIdx: number;
    targetIdx: number;
    heights: number[];
  } | null>(null);

  const getShiftAnim = (id: string): Animated.Value => {
    if (!shiftAnimsRef.current[id]) {
      shiftAnimsRef.current[id] = new Animated.Value(0);
    }
    return shiftAnimsRef.current[id];
  };

  const openAddModal = () => {
    setPickerMode('add');
    setReplaceTarget(null);
    setPickerVisible(true);
  };

  const openReplaceModal = (stopId: string, stopName: string) => {
    setPickerMode('replace');
    setReplaceTarget({ id: stopId, name: stopName });
    setPickerVisible(true);
  };
  const isThisPlanActive = Boolean(activeSession?.isActive && plan && activeSession.planId === plan.id);
  const autoCheckedSet = new Set(activeSession?.autoCheckedStopIds || []);
  const nextUncompletedStop = plan
    ? plan.stops.find((s) => !completedStopIds.includes(s.id)) || null
    : null;
  const gpsOrigin = !location.isSimulated && hasValidCoordinates(location)
    ? { lat: location.lat, lng: location.lng }
    : null;

  // Live GPS distance & steps to next stop
  const liveToNext = nextUncompletedStop
    ? computeLiveDistanceAndSteps(
        hasValidCoordinates(location) ? location : null,
        nextUncompletedStop,
        strideCm,
        distanceToNextMeters ?? nextUncompletedStop.walkFromPrevMeters
      )
    : null;

  // Live remaining steps across all uncompleted stops from current GPS
  const liveRemainingTotalSteps = plan
    ? (() => {
        const remaining = plan.stops.filter((s) => !completedStopIds.includes(s.id));
        if (remaining.length === 0) return 0;
        const firstSteps = (liveToNext?.walkSteps ?? remaining[0].walkFromPrevSteps) + remaining[0].venueExploreSteps;
        const restSteps = remaining.slice(1).reduce((acc, s) => acc + s.segmentTotalSteps, 0);
        return firstSteps + restSteps;
      })()
    : 0;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
      scrollEnabled={!draggingStopId}
    >
      {/* Travel Butler: Departure Date Picker + Weather + Outfit / Umbrella / Sunscreen */}
      <TravelButlerCard
        city={location.city}
        selectedDate={departureDate}
        onSelectDate={onChangeDepartureDate}
        butler={weatherButler}
        loading={loadingButler}
      />

      {/* Intensity & Travel Mode Selector */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>选择出行方式与强度</Text>
        <Text style={styles.sectionSub}>
          支持步行、地铁公交、开车自驾多方案对比，结合实时定位自动换算距离与步数。
        </Text>

        {/* Multi-Modal Travel Mode Selector */}
        <View style={styles.travelModeRow}>
          {TRAVEL_MODE_OPTIONS.map((opt) => {
            const active = travelMode === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => onChangeTravelMode(opt.id)}
                style={[styles.travelModeChip, active && styles.travelModeChipActive]}
              >
                <Ionicons
                  name={opt.icon}
                  size={14}
                  color={active ? '#fff' : theme.colors.inkSecondary}
                />
                <Text style={[styles.travelModeText, active && styles.travelModeTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Meal Arrangement Selector */}
        <Text style={styles.subGroupLabel}>用餐安排</Text>
        <View style={styles.travelModeRow}>
          {MEAL_MODE_OPTIONS.map((opt) => {
            const active = mealMode === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => onChangeMealMode(opt.id)}
                style={[styles.travelModeChip, active && styles.mealModeChipActive]}
              >
                <Ionicons
                  name={opt.icon}
                  size={13}
                  color={active ? '#fff' : theme.colors.accent}
                />
                <Text style={[styles.travelModeText, active && styles.travelModeTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.modeGrid}>
          {INTENSITY_OPTIONS.map((opt) => {
            const active = intensity === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => onChangeIntensity(opt.id)}
                style={[styles.modeCard, active && styles.modeCardActive]}
              >
                <View style={styles.modeHeader}>
                  <Ionicons
                    name={opt.icon}
                    size={18}
                    color={active ? '#fff' : theme.colors.accent}
                  />
                  <Text style={[styles.modeTitle, active && styles.modeTextLight]}>{opt.title}</Text>
                </View>
                <Text style={[styles.modeDesc, active && styles.modeSubLight]}>{opt.desc}</Text>
                <Text style={[styles.modeSteps, active && styles.modeSubLight]}>{opt.stepRange}</Text>
              </Pressable>
            );
          })}
        </View>

        <TextInput
          style={styles.input}
          value={userPreference}
          onChangeText={onChangePreference}
          placeholder="如：「热门景区+中途吃一顿」或「从杭州走高速去广东沿途美食攻略」"
          placeholderTextColor={theme.colors.inkMuted}
        />

        <Pressable style={styles.generateBtn} onPress={onGeneratePlan} disabled={generating}>
          {generating ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="sparkles" size={16} color="#fff" />
              <Text style={styles.generateBtnText}>
                {selectedPoiCount > 0
                  ? `智能规划路线（含已选 ${selectedPoiCount} 处）`
                  : '一键生成 AI 专属路线'}
              </Text>
            </>
          )}
        </Pressable>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </View>

      {/* Saved / Previously Started Routes */}
      {savedPlans.length > 0 ? (
        <View style={styles.savedWrap}>
          <Text style={styles.savedHeader}>已开启的历史行程（点击切换或移除）</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.savedRow}>
            {savedPlans.slice(0, 8).map((item) => {
              const selected = plan?.id === item.id;
              const running = Boolean(activeSession?.isActive && activeSession.planId === item.id);
              return (
                <Pressable
                  key={item.id}
                  style={[styles.savedChip, selected && styles.savedChipActive]}
                  onPress={() => onSelectSavedPlan(item)}
                >
                  <View style={styles.savedChipTop}>
                    {running ? <View style={styles.savedLiveDot} /> : null}
                    <Text style={[styles.savedChipCity, selected && styles.savedChipTextLight]}>
                      {item.city}
                    </Text>
                    <Text style={[styles.savedChipBadge, selected && styles.savedChipTextLight]}>
                      {running ? '进行中' : `${item.stops.length}站`}
                    </Text>
                    <Pressable
                      hitSlop={8}
                      onPress={(e) => {
                        e.stopPropagation();
                        onRemovePlan(item.id);
                      }}
                    >
                      <Ionicons
                        name="close-circle"
                        size={15}
                        color={selected ? 'rgba(255,255,255,0.75)' : theme.colors.inkMuted}
                      />
                    </Pressable>
                  </View>
                  <Text
                    style={[styles.savedChipTitle, selected && styles.savedChipTextLight]}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Generated Itinerary */}
      {plan ? (
        <>
          <View style={styles.planHero}>
            <View style={styles.planBadges}>
              <View style={styles.planPill}>
                <Text style={styles.planPillText}>{plan.intensityLabel}</Text>
              </View>
              <View style={[styles.planPill, plan.aiPowered ? styles.aiPill : styles.localPill]}>
                <Text style={[styles.planPillText, plan.aiPowered ? styles.aiPillText : styles.localPillText]}>
                  {plan.aiPowered ? 'AI 大模型定制' : '本地智能顺路算法'}
                </Text>
              </View>
              {(() => {
                const subwayLegs = plan.stops.filter((s) => s.needsSubway).length;
                return (
                  <View style={[styles.planPill, subwayLegs > 0 ? styles.subwaySummaryPill : styles.walkSummaryPill]}>
                    <Text style={[styles.planPillText, subwayLegs > 0 ? styles.subwaySummaryText : styles.walkSummaryText]}>
                      {subwayLegs > 0 ? `含 ${subwayLegs} 段地铁/打车` : '全程纯步行可达'}
                    </Text>
                  </View>
                );
              })()}
            </View>

            <View style={styles.planTitleRow}>
              <Text style={styles.planTitle}>{plan.title}</Text>
              <Pressable style={styles.removePlanBtn} onPress={() => onRemovePlan(plan.id)}>
                <Ionicons name="trash-outline" size={14} color={theme.colors.danger} />
                <Text style={styles.removePlanText}>移除</Text>
              </Pressable>
            </View>
            <Text style={styles.planSummary}>{plan.summary}</Text>

            <View style={styles.metricsRow}>
              <View style={styles.metricItem}>
                <Text style={styles.metricValue}>
                  {isThisPlanActive
                    ? currentSteps.toLocaleString()
                    : plan.metrics.totalEstimatedSteps.toLocaleString()}
                </Text>
                <Text style={styles.metricLabel}>
                  {isThisPlanActive ? '本次已实走(含绕路)' : '预计总步数'}
                </Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricItem}>
                <Text style={[styles.metricValue, { color: theme.colors.accent }]}>
                  {liveToNext ? liveToNext.walkSteps.toLocaleString() : liveRemainingTotalSteps.toLocaleString()}
                </Text>
                <Text style={styles.metricLabel}>
                  {liveToNext ? `距下一站约(${formatDistanceShort(liveToNext.straightMeters)})` : '剩余路线步数'}
                </Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricItem}>
                <Text style={styles.metricValue}>{liveRemainingTotalSteps.toLocaleString()}</Text>
                <Text style={styles.metricLabel}>剩余总步数</Text>
              </View>
            </View>

            {isThisPlanActive ? (
              <View style={styles.localStepHint}>
                <Ionicons name="shield-checkmark-outline" size={13} color={theme.colors.spot} />
                <Text style={styles.localStepHintText}>
                  实时计步仅在手机本地运行，永不上传服务器；中途去洗手间等绕路步数都会真实计入本次足迹。
                </Text>
              </View>
            ) : null}

            <View style={styles.adviceBox}>
              <Ionicons name="bulb-outline" size={15} color={theme.colors.accent} />
              <Text style={styles.adviceText}>{plan.paceAdvice}</Text>
            </View>

            {/* Start / Background Active Route Control (Minimal + Current Location Nav) */}
            {isThisPlanActive ? (
              <View style={styles.activeRouteRow}>
                <View style={styles.activeStatusLeft}>
                  <View style={styles.activePulseDot} />
                  <Text style={styles.activeStatusTitle} numberOfLines={1}>
                    {nextUncompletedStop ? `下一站 ${nextUncompletedStop.name}` : '已全部打卡完成'}
                  </Text>
                </View>
                <View style={styles.activeActionBtns}>
                  {nextUncompletedStop ? (
                    <Pressable
                      style={styles.navNowPill}
                      onPress={() =>
                        openAmapNavigation(
                          nextUncompletedStop.lat,
                          nextUncompletedStop.lng,
                          nextUncompletedStop.name,
                          nextUncompletedStop.transitMode || 'walk',
                          gpsOrigin
                        )
                      }
                    >
                      <Ionicons name="navigate" size={13} color="#fff" />
                      <Text style={styles.navNowPillText}>出发导航</Text>
                    </Pressable>
                  ) : null}
                  <Pressable style={styles.stopRoutePill} onPress={onStopRoute}>
                    <Text style={styles.stopRoutePillText}>结束</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.startActionRow}>
                <Pressable
                  style={[styles.startRouteBtn, { flex: 1 }]}
                  onPress={() => onStartRoute(plan)}
                  disabled={startingRoute}
                >
                  {startingRoute ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <>
                      <Ionicons name="play-circle" size={18} color="#fff" />
                      <Text style={styles.startRouteBtnTitle}>开启此路线</Text>
                    </>
                  )}
                </Pressable>
                {plan.stops[0] ? (
                  <Pressable
                    style={styles.navStartBtn}
                    onPress={() =>
                      openAmapNavigation(
                        plan.stops[0].lat,
                        plan.stops[0].lng,
                        plan.stops[0].name,
                        plan.stops[0].transitMode || 'walk',
                        gpsOrigin
                      )
                    }
                  >
                    <Ionicons name="navigate" size={16} color={theme.colors.accent} />
                    <Text style={styles.navStartBtnText}>去起点</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>

          {/* Cyber-Tech Segmented Destination Progress Bar with Cartoon Avatar */}
          <RouteProgressTrack
            stops={plan.stops}
            completedStopIds={completedStopIds}
            distanceToNextMeters={isThisPlanActive ? distanceToNextMeters : null}
            isActive={isThisPlanActive}
            onPressStop={onOpenDetail}
          />

          <RouteMapCard origin={{ lat: location.lat, lng: location.lng }} stops={plan.stops} />

          {/* Timeline Stops */}
          <View style={styles.timeline}>
            <View style={styles.timelineHintRow}>
              <Ionicons name="swap-vertical-outline" size={13} color={theme.colors.inkMuted} />
              <Text style={styles.timelineHintText}>
                按住右侧 ≡ 可拖拽排序 · 左滑站点更换/删除 · 点击交通方案切换路线与轨迹
              </Text>
            </View>

            {plan.stops.map((stop, stopIdx) => {
              const done = completedStopIds.includes(stop.id);
              const autoDone = autoCheckedSet.has(stop.id);
              const isFood = stop.category === 'food';
              const visitedBefore = findVisitedSpotMatch(stop, visitedSpots, plan.city);
              const activeMode: 'walk' | 'subway' | 'taxi' =
                stop.transitMode || (stop.needsSubway ? 'subway' : 'walk');
              const activeOpt =
                stop.travelOptions?.find((o) => o.mode === activeMode) ||
                stop.travelOptions?.[0];

              const firstLeg = stop.transitDetail?.legs?.[0];
              const primaryTransitColor = firstLeg
                ? firstLeg.lineColor || resolveFallbackLineColor(firstLeg.lineName, firstLeg.isMetro)
                : theme.colors.blue;

              const shiftAnim = getShiftAnim(stop.id);
              const isDraggingThis = draggingStopId === stop.id;

              const trafficStatus = activeOpt?.trafficStatus || '';
              const trafficStyle =
                trafficStatus === '严重拥堵' || trafficStatus === '拥堵'
                  ? { bg: '#FEE2E2', border: '#FCA5A5', text: '#DC2626', dot: '#DC2626' }
                  : trafficStatus === '缓行'
                  ? { bg: '#FEF3C7', border: '#FCD34D', text: '#B45309', dot: '#D97706' }
                  : { bg: '#DCFCE7', border: '#86EFAC', text: '#15803D', dot: '#16A34A' };

              return (
                <Animated.View
                  key={stop.id}
                  onLayout={(e) => {
                    itemHeightsRef.current[stop.id] = e.nativeEvent.layout.height;
                  }}
                  style={[
                    styles.stopBlock,
                    isDraggingThis && styles.stopBlockDragging,
                    isDraggingThis
                      ? {
                          transform: [{ translateY: dragOffsetY }, { scale: dragScaleAnim }],
                        }
                      : {
                          transform: [{ translateY: shiftAnim }],
                        },
                  ]}
                >

                  {/* Per-Segment Multi-Modal Route Switcher & Details */}
                  <View style={[styles.walkRow, isDraggingThis && { opacity: 0.32 }]}>
                    <View
                      style={[
                        styles.walkLine,
                        activeMode === 'subway' && { backgroundColor: primaryTransitColor },
                        activeMode === 'taxi' && styles.driveLine,
                      ]}
                    />
                    <View style={{ flex: 1, gap: 6 }}>
                      {/* Interactive Mode Switcher Pills */}
                      {stop.travelOptions && stop.travelOptions.length > 0 ? (
                        <View style={styles.segmentModeRow}>
                          {stop.travelOptions.map((opt) => {
                            const selected = opt.mode === activeMode;
                            const isCongested =
                              opt.mode === 'taxi' &&
                              (opt.trafficStatus === '拥堵' || opt.trafficStatus === '严重拥堵');
                            const pillLabel =
                              opt.mode === 'subway' && firstLeg?.lineName
                                ? firstLeg.lineName.replace('地铁', '')
                                : opt.label;
                            return (
                              <Pressable
                                key={opt.mode}
                                style={[
                                  styles.segmentModeBtn,
                                  selected && styles.segmentModeBtnActive,
                                  selected &&
                                    opt.mode === 'subway' && {
                                      backgroundColor: primaryTransitColor,
                                      borderColor: primaryTransitColor,
                                    },
                                  selected && opt.mode === 'taxi' && styles.segmentModeBtnDrive,
                                ]}
                                onPress={() => onSelectStopTravelMode(stop.id, opt.mode)}
                              >
                                <Ionicons
                                  name={
                                    opt.mode === 'walk'
                                      ? 'walk-outline'
                                      : opt.mode === 'subway'
                                      ? 'subway-outline'
                                      : 'car-outline'
                                  }
                                  size={12}
                                  color={selected ? '#fff' : theme.colors.inkSecondary}
                                />
                                <Text
                                  style={[
                                    styles.segmentModeText,
                                    selected && styles.segmentModeTextActive,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {pillLabel} {opt.durationMinutes}分
                                </Text>
                                {isCongested ? (
                                  <View style={styles.congestionDot} />
                                ) : null}
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}

                      {/* Selected Mode Individual Route Detail */}
                      {activeMode === 'taxi' ? (
                        <View style={styles.driveCard}>
                          <View style={styles.driveTopRow}>
                            <View style={styles.drivePill}>
                              <Ionicons name="car-outline" size={12} color="#fff" />
                              <Text style={styles.drivePillText}>
                                开车/打车 · 约 {activeOpt?.durationMinutes ?? stop.walkFromPrevMinutes} 分钟
                              </Text>
                            </View>
                            {trafficStatus ? (
                              <View
                                style={[
                                  styles.trafficBadge,
                                  {
                                    backgroundColor: trafficStyle.bg,
                                    borderColor: trafficStyle.border,
                                  },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.trafficDot,
                                    { backgroundColor: trafficStyle.dot },
                                  ]}
                                />
                                <Text style={[styles.trafficText, { color: trafficStyle.text }]}>
                                  路况{trafficStatus}
                                  {activeOpt?.congestionMeters && activeOpt.congestionMeters >= 300
                                    ? ` (${formatDistanceShort(activeOpt.congestionMeters)})`
                                    : ''}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <View style={styles.durationRow}>
                            <View style={styles.driveMetaChip}>
                              <Ionicons name="speedometer-outline" size={11} color="#0F766E" />
                              <Text style={styles.driveMetaText}>
                                全程 {formatDistanceShort(activeOpt?.distanceMeters ?? stop.walkFromPrevMeters)}
                              </Text>
                            </View>
                            {activeOpt?.trafficLights ? (
                              <View style={styles.driveMetaChip}>
                                <Ionicons name="radio-button-on-outline" size={11} color="#0F766E" />
                                <Text style={styles.driveMetaText}>
                                  红绿灯 {activeOpt.trafficLights} 个
                                </Text>
                              </View>
                            ) : null}
                            {activeOpt?.tollYuan && activeOpt.tollYuan > 0 ? (
                              <View style={styles.driveMetaChip}>
                                <Ionicons name="card-outline" size={11} color="#B45309" />
                                <Text style={[styles.driveMetaText, { color: '#B45309' }]}>
                                  高速费约 ¥{activeOpt.tollYuan}
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <Text style={styles.transitAdviceText}>
                            {activeOpt?.detailText ||
                              activeOpt?.summary ||
                              '建议驾车前往，出发前可点击右下角高德驾车导航查看实时车道级避堵。'}
                          </Text>
                        </View>
                      ) : activeMode === 'subway' ? (
                        <View style={styles.transitCard}>
                          <View style={styles.transitTopRow}>
                            {stop.transitDetail?.legs && stop.transitDetail.legs.length > 0 ? (
                              stop.transitDetail.legs.map((leg, lIdx) => {
                                const color =
                                  leg.lineColor ||
                                  resolveFallbackLineColor(leg.lineName, leg.isMetro);
                                return (
                                  <View key={`${leg.lineName}-${lIdx}`} style={styles.transitLineWrap}>
                                    {lIdx > 0 ? (
                                      <Ionicons
                                        name="arrow-forward"
                                        size={12}
                                        color={theme.colors.inkMuted}
                                      />
                                    ) : null}
                                    <View style={[styles.linePill, { backgroundColor: color }]}>
                                      <Ionicons
                                        name={leg.isMetro ? 'train-outline' : 'bus-outline'}
                                        size={12}
                                        color="#fff"
                                      />
                                      <Text style={styles.linePillText}>{leg.lineName}</Text>
                                    </View>
                                  </View>
                                );
                              })
                            ) : stop.transitDetail?.lines && stop.transitDetail.lines.length > 0 ? (
                              stop.transitDetail.lines.map((line, lIdx) => (
                                <View
                                  key={`${line}-${lIdx}`}
                                  style={[
                                    styles.linePill,
                                    { backgroundColor: resolveFallbackLineColor(line, true) },
                                  ]}
                                >
                                  <Ionicons name="train-outline" size={12} color="#fff" />
                                  <Text style={styles.linePillText}>{line}</Text>
                                </View>
                              ))
                            ) : (
                              <View style={styles.linePill}>
                                <Ionicons name="train-outline" size={12} color="#fff" />
                                <Text style={styles.linePillText}>地铁/公交方案</Text>
                              </View>
                            )}
                            {stop.transitDetail?.legs && stop.transitDetail.legs.length > 1 ? (
                              <View style={styles.transferBadge}>
                                <Text style={styles.transferBadgeText}>
                                  换乘 {stop.transitDetail.legs.length - 1} 次
                                </Text>
                              </View>
                            ) : null}
                          </View>

                          <View style={styles.durationRow}>
                            <View style={styles.durationChip}>
                              <Ionicons name="time-outline" size={12} color={theme.colors.ink} />
                              <Text style={[styles.durationChipText, { color: theme.colors.ink }]}>
                                全程约 {stop.transitDetail?.totalMinutes ?? activeOpt?.durationMinutes ?? Math.max(10, stop.walkFromPrevMinutes)} 分钟
                              </Text>
                            </View>
                            <View style={styles.durationChip}>
                              <Ionicons name="subway-outline" size={12} color={primaryTransitColor} />
                              <Text style={[styles.durationChipText, { color: primaryTransitColor }]}>
                                乘车 {stop.transitDetail?.rideMinutes ?? activeOpt?.durationMinutes ?? Math.max(8, stop.walkFromPrevMinutes)} 分
                              </Text>
                            </View>
                            <View style={styles.durationChipWalk}>
                              <Ionicons name="walk-outline" size={12} color={theme.colors.accent} />
                              <Text style={styles.durationChipWalkText}>
                                步行 {stop.transitDetail?.walkMinutes ?? Math.max(3, Math.round((activeOpt?.walkSteps || 400) / 100))} 分
                                {stop.transitDetail?.walkMeters ? `(${stop.transitDetail.walkMeters}m)` : ''}
                              </Text>
                            </View>
                          </View>

                          {stop.transitDetail?.legs && stop.transitDetail.legs.length > 0 ? (
                            <View style={styles.legList}>
                              {stop.transitDetail.legs.map((leg, idx) => {
                                const legColor =
                                  leg.lineColor ||
                                  resolveFallbackLineColor(leg.lineName, leg.isMetro);
                                return (
                                  <View key={`${leg.lineName}-${idx}`} style={styles.legItemRow}>
                                    <View
                                      style={[styles.legColorDot, { backgroundColor: legColor }]}
                                    />
                                    <Text style={styles.legText}>
                                      {leg.departureStop}
                                      {leg.entrance ? `(${leg.entrance}进)` : ''} 乘{' '}
                                      <Text style={{ color: legColor, fontWeight: '800' }}>
                                        {leg.lineName}
                                      </Text>
                                      {leg.direction ? ` [${leg.direction}]` : ''} 坐 {leg.stopCount}{' '}
                                      站（约 {leg.rideMinutes} 分钟）→ {leg.arrivalStop}
                                      {leg.exit ? `(${leg.exit}出)` : ''}
                                    </Text>
                                  </View>
                                );
                              })}
                            </View>
                          ) : (
                            <Text style={styles.transitAdviceText}>
                              怎么乘坐：{stop.transitDetail?.howToRide || activeOpt?.detailText || stop.transitAdvice || '建议乘坐地铁或公交前往'}
                            </Text>
                          )}
                        </View>
                      ) : (
                        <View style={styles.walkChip}>
                          <Ionicons name="walk-outline" size={13} color={theme.colors.accent} />
                          <Text style={styles.walkChipText}>
                            {activeOpt?.detailText ||
                              `走路约 ${activeOpt?.durationMinutes ?? stop.walkFromPrevMinutes} 分钟（${formatDistanceShort(activeOpt?.distanceMeters ?? stop.walkFromPrevMeters)} · 约 ${(activeOpt?.walkSteps ?? stop.walkFromPrevSteps).toLocaleString()} 步）`}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <SwipeableStopRow
                    resetKey={`${plan.id}-${plan.stops.length}-${stop.id}`}
                    onReplace={() => openReplaceModal(stop.id, stop.name)}
                    onDelete={() => onRemoveStop(stop.id)}
                  >
                    <Pressable
                      onPress={() => onOpenDetail(stop)}
                      style={[
                        styles.stopCard,
                        done && styles.stopCardDone,
                        isDraggingThis && styles.stopCardDragging,
                      ]}
                    >
                      <View style={styles.stopTop}>
                        {stop.imageUrl ? (
                          <Image source={{ uri: stop.imageUrl }} style={styles.stopThumb} resizeMode="cover" />
                        ) : (
                          <View style={[styles.orderDot, { backgroundColor: isFood ? theme.colors.food : theme.colors.spot }]}>
                            <Text style={styles.orderText}>{stop.order}</Text>
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <Text style={styles.timeText}>
                            第 {stop.order} 站 · {stop.arrivalTime} - {stop.departureTime}
                          </Text>
                          <Text style={styles.stopName} numberOfLines={1}>{stop.name}</Text>
                        </View>

                        <Pressable
                          style={[styles.checkBtn, done && styles.checkBtnDone]}
                          onPress={(e) => {
                            e.stopPropagation();
                            onToggleStopCompleted(stop.id);
                          }}
                        >
                          <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={done ? theme.colors.spot : theme.colors.inkMuted} />
                          <Text style={[styles.checkBtnText, done && styles.checkBtnTextDone]}>
                            {autoDone ? '已自动打卡' : done ? '已打卡' : '打卡'}
                          </Text>
                        </Pressable>

                        {/* 60fps native-driver live drag-and-drop reorder handle */}
                        {plan.stops.length > 1 ? (
                          <DragHandle
                            active={isDraggingThis}
                            onDragStart={() => {
                              const heights = plan.stops.map(
                                (s) => (itemHeightsRef.current[s.id] || 200) + 4
                              );
                              plan.stops.forEach((s) => getShiftAnim(s.id).setValue(0));
                              dragOffsetY.setValue(0);
                              Animated.timing(dragScaleAnim, {
                                toValue: 1.025,
                                duration: 120,
                                easing: Easing.out(Easing.cubic),
                                useNativeDriver: true,
                              }).start();
                              dragSessionRef.current = {
                                stopId: stop.id,
                                fromIdx: stopIdx,
                                targetIdx: stopIdx,
                                heights,
                              };
                              setDraggingStopId(stop.id);
                            }}
                            onDragMove={(dy) => {
                              const session = dragSessionRef.current;
                              if (!session || session.stopId !== stop.id) return;
                              // 1:1 finger tracking with zero React re-renders
                              dragOffsetY.setValue(dy);

                              const { fromIdx, heights } = session;
                              const total = plan.stops.length;
                              let nextTarget = fromIdx;

                              if (dy > 0) {
                                let acc = 0;
                                for (let k = fromIdx + 1; k < total; k++) {
                                  if (dy >= acc + heights[k] * 0.42) {
                                    nextTarget = k;
                                    acc += heights[k];
                                  } else {
                                    break;
                                  }
                                }
                              } else if (dy < 0) {
                                let acc = 0;
                                for (let k = fromIdx - 1; k >= 0; k--) {
                                  if (-dy >= acc + heights[k] * 0.42) {
                                    nextTarget = k;
                                    acc += heights[k];
                                  } else {
                                    break;
                                  }
                                }
                              }

                              if (nextTarget !== session.targetIdx) {
                                session.targetIdx = nextTarget;
                                Vibration.vibrate(12);
                                const fromH = heights[fromIdx];
                                plan.stops.forEach((s, j) => {
                                  if (j === fromIdx) return;
                                  let toValue = 0;
                                  if (nextTarget > fromIdx && j > fromIdx && j <= nextTarget) {
                                    toValue = -fromH;
                                  } else if (nextTarget < fromIdx && j >= nextTarget && j < fromIdx) {
                                    toValue = fromH;
                                  }
                                  Animated.timing(getShiftAnim(s.id), {
                                    toValue,
                                    duration: 190,
                                    easing: Easing.out(Easing.cubic),
                                    useNativeDriver: true,
                                  }).start();
                                });
                              }
                            }}
                            onDragEnd={() => {
                              const session = dragSessionRef.current;
                              dragSessionRef.current = null;
                              if (!session) {
                                dragOffsetY.setValue(0);
                                dragScaleAnim.setValue(1);
                                setDraggingStopId(null);
                                return;
                              }
                              const { fromIdx, targetIdx, heights } = session;
                              let finalOffsetY = 0;
                              if (targetIdx > fromIdx) {
                                for (let k = fromIdx + 1; k <= targetIdx; k++) {
                                  finalOffsetY += heights[k];
                                }
                              } else if (targetIdx < fromIdx) {
                                for (let k = targetIdx; k < fromIdx; k++) {
                                  finalOffsetY -= heights[k];
                                }
                              }

                              Animated.parallel([
                                Animated.timing(dragOffsetY, {
                                  toValue: finalOffsetY,
                                  duration: 165,
                                  easing: Easing.out(Easing.cubic),
                                  useNativeDriver: true,
                                }),
                                Animated.timing(dragScaleAnim, {
                                  toValue: 1,
                                  duration: 165,
                                  easing: Easing.out(Easing.cubic),
                                  useNativeDriver: true,
                                }),
                              ]).start(() => {
                                dragOffsetY.setValue(0);
                                plan.stops.forEach((s) => getShiftAnim(s.id).setValue(0));
                                setDraggingStopId(null);
                                if (targetIdx !== fromIdx) {
                                  onReorderStop(fromIdx, targetIdx, false);
                                }
                              });
                            }}
                          />
                        ) : null}
                      </View>

                      {visitedBefore && !done ? (
                        <View style={styles.prevVisitedBadge}>
                          <Ionicons name="checkmark-done-outline" size={13} color={theme.colors.spot} />
                          <Text style={styles.prevVisitedText}>
                            历史足迹提示：这个地点你之前已去过（{formatVisitDateShort(visitedBefore.lastVisitedAt)}）
                          </Text>
                        </View>
                      ) : null}

                      <Text style={styles.highlightText}>✨ {stop.highlight}</Text>
                      <Text style={styles.tipText}>💡 {stop.tip}</Text>

                      {/* Live GPS distance & steps from user's current position */}
                      {hasValidCoordinates(location) ? (
                        (() => {
                          const liveStop = computeLiveDistanceAndSteps(location, stop, strideCm, stop.distanceMeters);
                          return (
                            <View style={styles.liveGpsStrip}>
                              <Ionicons name="locate-outline" size={12} color={theme.colors.accent} />
                              <Text style={styles.liveGpsText}>
                                距你当前位置 {formatDistanceShort(liveStop.straightMeters)} · 步行约{' '}
                                {liveStop.walkSteps.toLocaleString()} 步（{liveStop.walkMinutes} 分钟）
                              </Text>
                            </View>
                          );
                        })()
                      ) : null}

                      <View style={styles.stopBottom}>
                        <Text style={styles.segSteps}>
                          本段约 {stop.segmentTotalSteps.toLocaleString()} 步 · 左滑更换/删除
                        </Text>
                        <Pressable
                          style={styles.navLink}
                          onPress={(e) => {
                            e.stopPropagation();
                            openAmapNavigation(stop.lat, stop.lng, stop.name, activeMode, gpsOrigin);
                          }}
                        >
                          <Ionicons name="navigate-outline" size={13} color={theme.colors.accent} />
                          <Text style={styles.navLinkText}>
                            {activeMode === 'taxi'
                              ? '高德驾车导航'
                              : activeMode === 'subway'
                              ? '高德地铁导航'
                              : '高德步行导航'}
                          </Text>
                        </Pressable>
                      </View>
                    </Pressable>
                  </SwipeableStopRow>
                </Animated.View>
              );
            })}

            {/* Add Custom Stop Button */}
            <Pressable style={styles.addStopBtn} onPress={openAddModal}>
              <Ionicons name="add-circle-outline" size={18} color={theme.colors.accent} />
              <Text style={styles.addStopBtnText}>添加自定义站点（地图与步数将同步更新）</Text>
            </Pressable>
          </View>

          <StopPickerModal
            visible={pickerVisible}
            mode={pickerMode}
            targetStopName={replaceTarget?.name}
            city={plan.city || location.city}
            location={location}
            strideCm={strideCm}
            existingStopIds={plan.stops.map((s) => s.id)}
            candidatePois={candidatePois}
            onSelectPoi={(poi) => {
              if (pickerMode === 'replace' && replaceTarget) {
                onReplaceStop(replaceTarget.id, poi);
              } else {
                onAddStop(poi);
              }
            }}
            onClose={() => setPickerVisible(false)}
          />
        </>
      ) : (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="map-outline" size={30} color={theme.colors.accent} />
          </View>
          <Text style={styles.emptyTitle}>尚未生成路线</Text>
          <Text style={styles.emptySub}>挑选出行强度并一键生成，自动编排含地铁几号线、乘车与步行时长的顺路行程。</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 14, paddingBottom: 110, gap: 14 },
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    gap: 12,
  },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.ink },
  sectionSub: { fontSize: 12.5, color: theme.colors.inkMuted, lineHeight: 18 },
  travelModeRow: { flexDirection: 'row', gap: 7, flexWrap: 'wrap' },
  travelModeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  travelModeChipActive: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  mealModeChipActive: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
  },
  subGroupLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.inkSecondary,
    marginTop: 2,
  },
  travelModeText: { fontSize: 12, fontWeight: '700', color: theme.colors.inkSecondary },
  travelModeTextActive: { color: '#fff' },
  localStepHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: theme.radius.sm,
  },
  localStepHintText: { flex: 1, fontSize: 11, color: theme.colors.spot, lineHeight: 16 },
  liveGpsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  liveGpsText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.accent },
  multiModalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  multiModalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  multiModalPillRec: {
    backgroundColor: theme.colors.accentSoft,
    borderColor: 'rgba(200,90,50,0.35)',
  },
  multiModalText: { fontSize: 10.5, fontWeight: '600', color: theme.colors.inkSecondary },
  multiModalTextRec: { color: theme.colors.accent, fontWeight: '800' },
  modeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  modeCard: {
    width: '48%',
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 4,
  },
  modeCardActive: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  modeHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  modeTitle: { fontSize: 13.5, fontWeight: '700', color: theme.colors.ink },
  modeDesc: { fontSize: 11.5, color: theme.colors.inkSecondary },
  modeSteps: { fontSize: 11, fontWeight: '700', color: theme.colors.accent, marginTop: 2 },
  modeTextLight: { color: '#fff' },
  modeSubLight: { color: 'rgba(255,255,255,0.88)' },
  input: {
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: theme.colors.ink,
  },
  generateBtn: {
    backgroundColor: theme.colors.ink,
    borderRadius: theme.radius.md,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  generateBtnText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  errorText: { color: theme.colors.danger, fontSize: 12.5 },
  planHero: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 10,
  },
  planBadges: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  planPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accentSoft,
  },
  planPillText: { fontSize: 11, fontWeight: '700', color: theme.colors.accent },
  aiPill: { backgroundColor: theme.colors.spotSoft },
  aiPillText: { color: theme.colors.spot },
  localPill: { backgroundColor: theme.colors.surfaceMuted },
  localPillText: { color: theme.colors.inkSecondary },
  subwaySummaryPill: { backgroundColor: theme.colors.blueSoft },
  subwaySummaryText: { color: theme.colors.blue },
  walkSummaryPill: { backgroundColor: theme.colors.spotSoft },
  walkSummaryText: { color: theme.colors.spot },
  planTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  planTitle: { flex: 1, fontSize: 19, fontWeight: '800', color: theme.colors.ink },
  removePlanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  removePlanText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.danger },
  planSummary: { fontSize: 13, color: theme.colors.inkSecondary, lineHeight: 19 },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    paddingVertical: 12,
  },
  metricItem: { flex: 1, alignItems: 'center' },
  metricValue: { fontSize: 17, fontWeight: '800', color: theme.colors.ink },
  metricLabel: { fontSize: 11, color: theme.colors.inkMuted, marginTop: 2 },
  metricDivider: { width: 1, height: 26, backgroundColor: theme.colors.border },
  adviceBox: {
    flexDirection: 'row',
    gap: 7,
    backgroundColor: theme.colors.accentSoft,
    padding: 10,
    borderRadius: theme.radius.sm,
    alignItems: 'flex-start',
  },
  adviceText: { flex: 1, fontSize: 12, color: theme.colors.ink, lineHeight: 17 },
  savedWrap: { gap: 8 },
  savedHeader: { fontSize: 12.5, fontWeight: '700', color: theme.colors.inkSecondary, marginLeft: 2 },
  savedRow: { gap: 8, paddingVertical: 2 },
  savedChip: {
    width: 175,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 4,
  },
  savedChipActive: { backgroundColor: theme.colors.ink, borderColor: theme.colors.ink },
  savedChipTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  savedLiveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#22C55E' },
  savedChipCity: { fontSize: 11, fontWeight: '700', color: theme.colors.accent },
  savedChipBadge: { fontSize: 10.5, fontWeight: '600', color: theme.colors.inkMuted, marginLeft: 'auto' },
  savedChipTitle: { fontSize: 12.5, fontWeight: '700', color: theme.colors.ink },
  savedChipTextLight: { color: '#fff' },
  startActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  navStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.accentSoft,
  },
  navStartBtnText: { fontSize: 13, fontWeight: '800', color: theme.colors.accent },
  activeActionBtns: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navNowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accent,
  },
  navNowPillText: { fontSize: 12, fontWeight: '800', color: '#fff' },
  startRouteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: theme.colors.spot,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  startRouteBtnTitle: { color: '#fff', fontSize: 14, fontWeight: '800' },
  activeRouteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.spotSoft,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#B8E2CB',
  },
  activeStatusLeft: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  activePulseDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#16A34A' },
  activeStatusTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.spot, flexShrink: 1 },
  stopRoutePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  stopRoutePillText: { fontSize: 12, fontWeight: '700', color: theme.colors.danger },
  transitCard: {
    backgroundColor: '#F3F7FE',
    borderRadius: theme.radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: '#D6E4FF',
    gap: 6,
  },
  transitTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  linePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.blue,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  linePillText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  durationRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  durationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  durationChipText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.blue },
  durationChipWalk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  durationChipWalkText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.accent },
  legList: { gap: 5 },
  legItemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  legColorDot: { width: 7, height: 7, borderRadius: 3.5, marginTop: 5 },
  legText: { flex: 1, fontSize: 11.5, color: theme.colors.ink, lineHeight: 17, fontWeight: '600' },
  transitLineWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  transferBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: theme.radius.pill,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
  },
  transferBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#C2410C',
  },
  stopBlockDragging: {
    zIndex: 50,
    elevation: 12,
  },
  stopCardDragging: {
    borderColor: theme.colors.accent,
    borderWidth: 1.5,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  dropIndicator: {
    marginVertical: 4,
    paddingVertical: 6,
    borderRadius: theme.radius.sm,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accentSoft,
    alignItems: 'center',
  },
  dropIndicatorText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: theme.colors.accent,
  },
  prevVisitedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  prevVisitedText: { flex: 1, fontSize: 11.5, fontWeight: '700', color: theme.colors.spot },
  timeline: { gap: 4 },
  stopBlock: { gap: 4 },
  walkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingLeft: 14, paddingVertical: 6 },
  walkLine: { width: 2.5, minHeight: 28, backgroundColor: theme.colors.accent, borderRadius: 2, marginTop: 2 },
  subwayLine: { backgroundColor: theme.colors.blue },
  driveLine: { backgroundColor: '#0F766E' },
  timelineHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 4,
    paddingBottom: 2,
  },
  timelineHintText: {
    flex: 1,
    fontSize: 11.5,
    color: theme.colors.inkMuted,
    fontWeight: '600',
  },
  segmentModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  segmentModeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  segmentModeBtnActive: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
  },
  segmentModeBtnSubway: {
    backgroundColor: theme.colors.blue,
    borderColor: theme.colors.blue,
  },
  segmentModeBtnDrive: {
    backgroundColor: '#0F766E',
    borderColor: '#0F766E',
  },
  segmentModeText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.inkSecondary,
  },
  segmentModeTextActive: {
    color: '#fff',
  },
  congestionDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#EF4444',
  },
  driveCard: {
    backgroundColor: '#F0FDFA',
    borderRadius: theme.radius.md,
    padding: 10,
    borderWidth: 1,
    borderColor: '#CCFBF1',
    gap: 6,
  },
  driveTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  drivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#0F766E',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  drivePillText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  trafficBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
  },
  trafficDot: { width: 6, height: 6, borderRadius: 3 },
  trafficText: { fontSize: 11, fontWeight: '800' },
  driveMetaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  driveMetaText: { fontSize: 11, fontWeight: '700', color: '#0F766E' },
  reorderGroup: {
    flexDirection: 'column',
    gap: 2,
  },
  reorderBtn: {
    width: 24,
    height: 18,
    borderRadius: 5,
    backgroundColor: theme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reorderBtnDisabled: {
    opacity: 0.3,
  },
  addStopBtn: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: theme.radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accentSoft,
  },
  addStopBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.accent,
  },
  walkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.sm,
    alignSelf: 'flex-start',
  },
  subwayChip: { backgroundColor: theme.colors.blueSoft },
  walkChipText: { fontSize: 11.5, color: theme.colors.accent, fontWeight: '700', flexShrink: 1 },
  subwayChipText: { color: theme.colors.blue },
  transitAdviceText: { fontSize: 11.5, color: theme.colors.inkSecondary, lineHeight: 16, paddingLeft: 2 },
  stopCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 8,
  },
  stopCardDone: { opacity: 0.72, borderColor: theme.colors.spot },
  stopTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stopThumb: { width: 46, height: 46, borderRadius: 10, backgroundColor: theme.colors.surfaceMuted },
  orderDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  orderText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  timeText: { fontSize: 11.5, color: theme.colors.inkMuted, fontWeight: '600' },
  stopName: { fontSize: 15.5, fontWeight: '700', color: theme.colors.ink, marginTop: 1 },
  checkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.bg,
  },
  checkBtnDone: { backgroundColor: theme.colors.spotSoft },
  checkBtnText: { fontSize: 11.5, fontWeight: '600', color: theme.colors.inkSecondary },
  checkBtnTextDone: { color: theme.colors.spot },
  highlightText: { fontSize: 13, color: theme.colors.ink, lineHeight: 18 },
  tipText: { fontSize: 12, color: theme.colors.inkSecondary, lineHeight: 17 },
  stopBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  segSteps: { fontSize: 11.5, color: theme.colors.inkMuted, fontWeight: '600' },
  navLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  navLinkText: { fontSize: 12, fontWeight: '700', color: theme.colors.accent },
  emptyBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.84)',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    gap: 9,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.95)',
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: theme.colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: theme.colors.ink },
  emptySub: { fontSize: 12.5, color: theme.colors.inkMuted, textAlign: 'center', lineHeight: 18 },
});
