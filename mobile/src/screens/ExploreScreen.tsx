import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { LocationInfo, Poi, PoiSortMode, VisitedSpot } from '../types';
import { GpsPermissionState } from '../hooks/useLocation';
import { theme } from '../theme';
import { openAmapNavigation } from '../components/RouteMapCard';
import { GlassSurface } from '../components/GlassSurface';
import {
  findVisitedSpotMatch,
  formatVisitDateShort,
  getVisitedSpotsInCity,
} from '../services/cloudSyncService';
import { formatDistanceShort, getPoiLiveMetrics } from '../utils/distanceSteps';

interface Props {
  location: LocationInfo;
  strideCm: number;
  permissionStatus: GpsPermissionState;
  canAskAgain: boolean;
  locating: boolean;
  locationError: string | null;
  pois: Poi[];
  poiSource: 'amap' | 'osm' | 'empty';
  loadingPois: boolean;
  loadingMorePois: boolean;
  hasMorePois: boolean;
  searchScope: 'nearby' | 'city';
  sortBy: PoiSortMode;
  emptyReason: string | null;
  destinationInput: string;
  resolvingDestination: boolean;
  destinationError: string | null;
  searchKeyword: string;
  selectedPoiIds: string[];
  visitedSpots: VisitedSpot[];
  onChangeScope: (scope: 'nearby' | 'city') => void;
  onChangeSortBy: (sort: PoiSortMode) => void;
  onChangeDestinationInput: (val: string) => void;
  onSubmitDestination: (val?: string) => void;
  onChangeSearchKeyword: (kw: string) => void;
  onSubmitSearch: (kw?: string) => void;
  onLoadMore: () => void;
  onLocateGps: () => void;
  onOpenLocationSettings: () => void;
  onRefreshPois: () => void;
  onToggleSelectPoi: (id: string) => void;
  onOpenDetail: (poi: Poi) => void;
  onGoToPlanner: () => void;
  scrollToTopSignal?: number;
}

const QUICK_DESTINATIONS = ['杭州', '成都', '重庆', '上海', '北京', '厦门', '西安', '南京', '广州'];

const QUICK_SEARCHES: { label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: '必吃榜', icon: 'flame-outline' },
  { label: '杭帮菜', icon: 'restaurant-outline' },
  { label: '川菜', icon: 'bonfire-outline' },
  { label: '火锅', icon: 'cafe-outline' },
  { label: '博物馆', icon: 'business-outline' },
  { label: '咖啡', icon: 'wine-outline' },
  { label: '公园', icon: 'leaf-outline' },
];

export function ExploreScreen({
  location,
  strideCm,
  permissionStatus,
  canAskAgain,
  locating,
  locationError,
  pois,
  loadingPois,
  loadingMorePois,
  hasMorePois,
  searchScope,
  sortBy,
  emptyReason,
  destinationInput,
  resolvingDestination,
  destinationError,
  searchKeyword,
  selectedPoiIds,
  visitedSpots,
  onChangeScope,
  onChangeSortBy,
  onChangeDestinationInput,
  onSubmitDestination,
  onChangeSearchKeyword,
  onSubmitSearch,
  onLoadMore,
  onLocateGps,
  onOpenLocationSettings,
  onRefreshPois,
  onToggleSelectPoi,
  onOpenDetail,
  onGoToPlanner,
  scrollToTopSignal,
}: Props) {
  const [regionModalVisible, setRegionModalVisible] = useState<boolean>(false);
  const [filter, setFilter] = useState<'all' | 'food' | 'attraction'>('all');
  const [hideVisited, setHideVisited] = useState<boolean>(false);
  const [showBackToTop, setShowBackToTop] = useState<boolean>(false);
  const [filtersVisible, setFiltersVisible] = useState<boolean>(true);
  const scrollRef = useRef<ScrollView | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const scrollDirAccRef = useRef<number>(0);
  const filtersVisibleRef = useRef<boolean>(true);
  const filterAnim = useRef(new Animated.Value(1)).current;

  const setFiltersShown = (shown: boolean) => {
    if (filtersVisibleRef.current === shown) return;
    filtersVisibleRef.current = shown;
    scrollDirAccRef.current = 0;
    setFiltersVisible(shown);
    Animated.timing(filterAnim, {
      toValue: shown ? 1 : 0,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  useEffect(() => {
    if (!scrollToTopSignal) return;
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setFiltersShown(true);
    setShowBackToTop(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToTopSignal]);

  const visitedCitiesSummary = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of visitedSpots) {
      const c = (s.city || '').replace(/市$/, '').trim();
      if (!c) continue;
      map.set(c, (map.get(c) || 0) + 1);
    }
    return Array.from(map.entries()).map(([city, count]) => ({ city, count }));
  }, [visitedSpots]);

  const cityVisitedSpots = useMemo(
    () => getVisitedSpotsInCity(visitedSpots, location.city),
    [visitedSpots, location.city]
  );

  const visitedMatchMap = useMemo(() => {
    const map = new Map<string, VisitedSpot>();
    for (const p of pois) {
      const match = findVisitedSpotMatch(p, visitedSpots, location.city);
      if (match) map.set(p.id, match);
    }
    return map;
  }, [pois, visitedSpots, location.city]);

  const filteredPois = useMemo(() => {
    return pois.filter((p) => {
      if (filter !== 'all' && p.category !== filter) return false;
      if (hideVisited && visitedMatchMap.has(p.id)) return false;
      return true;
    });
  }, [pois, filter, hideVisited, visitedMatchMap]);

  const foodCount = useMemo(() => pois.filter((p) => p.category === 'food').length, [pois]);
  const spotCount = useMemo(() => pois.filter((p) => p.category === 'attraction').length, [pois]);
  const shortCity = (location.city || '当前位置').replace(/市$/, '');

  return (
    <View style={styles.root}>
      {/* Fixed Top Search Bar */}
      <View style={styles.topStickyArea}>
        <GlassSurface style={styles.topBarGlass} contentStyle={styles.topBarInner} intensity={50}>
          {/* Tappable City / Region Pill (opens AMap / Meituan style Region Picker Sheet) */}
          <Pressable style={styles.cityTrigger} onPress={() => setRegionModalVisible(true)}>
            <Ionicons name="location" size={15} color={theme.colors.accent} />
            <Text style={styles.cityTriggerText} numberOfLines={1}>
              {shortCity}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={theme.colors.inkSecondary}
            />
          </Pressable>

          <View style={styles.topBarDivider} />

          {/* Inline Search Input */}
          <Ionicons name="search-outline" size={16} color={theme.colors.inkMuted} />
          <TextInput
            style={styles.topSearchInput}
            value={searchKeyword}
            onChangeText={onChangeSearchKeyword}
            onSubmitEditing={() => onSubmitSearch()}
            returnKeyType="search"
            placeholder="搜杭帮菜、川菜、博物馆..."
            placeholderTextColor={theme.colors.inkMuted}
          />
          {searchKeyword ? (
            <Pressable
              onPress={() => {
                onChangeSearchKeyword('');
                onSubmitSearch('');
              }}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={17} color={theme.colors.inkMuted} />
            </Pressable>
          ) : null}
          <Pressable style={styles.topSearchBtn} onPress={() => onSubmitSearch()}>
            <Text style={styles.topSearchBtnText}>搜索</Text>
          </Pressable>
        </GlassSurface>
      </View>

      {/* Body container: absolute native-driver overlay filter tray + unchanging ScrollView viewport */}
      <View style={styles.listViewport}>
        <Animated.View
          pointerEvents={filtersVisible ? 'auto' : 'none'}
          style={[
            styles.floatingFilterTray,
            {
              opacity: filterAnim,
              transform: [
                {
                  translateY: filterAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-132, 0],
                  }),
                },
              ],
            },
          ]}
        >
          {/* Quick Category / Keyword Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickChipsBar}>
            {QUICK_SEARCHES.map((item) => {
              const active = searchKeyword === item.label;
              return (
                <Pressable
                  key={item.label}
                  style={[styles.quickChip, active && styles.quickChipActive]}
                  onPress={() => {
                    if (active) {
                      onChangeSearchKeyword('');
                      onSubmitSearch('');
                    } else {
                      onChangeSearchKeyword(item.label);
                      onSubmitSearch(item.label);
                    }
                  }}
                >
                  <Ionicons
                    name={item.icon}
                    size={13}
                    color={active ? '#fff' : theme.colors.accent}
                  />
                  <Text style={[styles.quickChipText, active && styles.quickChipTextActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Category Filter Tabs (no numbers) */}
          <View style={styles.filterRow}>
            {[
              { key: 'all', label: '全部', icon: 'grid-outline' as const },
              { key: 'food', label: '美食', icon: 'restaurant-outline' as const },
              { key: 'attraction', label: '景点', icon: 'compass-outline' as const },
            ].map((tab) => {
              const active = filter === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  onPress={() => setFilter(tab.key as any)}
                  style={[styles.filterTab, active && styles.filterTabActive]}
                >
                  <Ionicons
                    name={tab.icon}
                    size={13}
                    color={active ? '#fff' : theme.colors.inkSecondary}
                  />
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>{tab.label}</Text>
                </Pressable>
              );
            })}
            <Pressable style={styles.refreshIcon} onPress={onRefreshPois}>
              <Ionicons name="refresh-outline" size={17} color={theme.colors.inkSecondary} />
            </Pressable>
          </View>

          {/* Sort Bar */}
          <View style={styles.sortRow}>
            <View style={styles.sortLabelWrap}>
              <Ionicons name="swap-vertical-outline" size={13} color={theme.colors.inkMuted} />
              <Text style={styles.sortLabel}>排序</Text>
            </View>
            {[
              { key: 'default' as const, label: '综合推荐', icon: 'sparkles-outline' as const },
              { key: 'rating' as const, label: '高评分', icon: 'star-outline' as const },
              { key: 'popular' as const, label: '人多的', icon: 'flame-outline' as const },
            ].map((opt) => {
              const active = sortBy === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  style={[styles.sortChip, active && styles.sortChipActive]}
                  onPress={() => onChangeSortBy(opt.key)}
                >
                  <Ionicons
                    name={opt.icon}
                    size={12}
                    color={active ? '#fff' : opt.key === 'popular' ? '#D97706' : theme.colors.accent}
                  />
                  <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          const maxScrollY = Math.max(0, contentSize.height - layoutMeasurement.height);
          const y = Math.max(0, Math.min(contentOffset.y, maxScrollY));
          const dy = y - lastScrollYRef.current;
          lastScrollYRef.current = y;

          if (y <= 24) {
            setFiltersShown(true);
          } else if (Math.abs(dy) >= 1) {
            // Reset accumulator on direction reversal
            if ((dy > 0 && scrollDirAccRef.current < 0) || (dy < 0 && scrollDirAccRef.current > 0)) {
              scrollDirAccRef.current = 0;
            }
            scrollDirAccRef.current += dy;
            if (scrollDirAccRef.current > 28 && y > 56) {
              setFiltersShown(false);
            } else if (scrollDirAccRef.current < -18) {
              setFiltersShown(true);
            }
          }

          const shouldShowTop = y > 360;
          if (shouldShowTop !== showBackToTop) {
            setShowBackToTop(shouldShowTop);
          }

          const distFromBottom = contentSize.height - (layoutMeasurement.height + y);
          if (distFromBottom < 520 && hasMorePois && !loadingMorePois && !loadingPois) {
            onLoadMore();
          }
        }}
      >
        {/* GPS Permission Prompt Banner (only when needed) */}
        {permissionStatus === 'denied' || permissionStatus === 'services_off' ? (
          <View style={styles.permBanner}>
            <Ionicons name="warning-outline" size={16} color={theme.colors.food} />
            <Text style={styles.permText}>
              {permissionStatus === 'services_off'
                ? '定位服务已关闭，请开启系统定位'
                : '授权 GPS 定位以发现身边美食与景点'}
            </Text>
            <Pressable
              style={styles.permBtn}
              onPress={canAskAgain && permissionStatus === 'denied' ? onLocateGps : onOpenLocationSettings}
            >
              <Text style={styles.permBtnText}>
                {canAskAgain && permissionStatus === 'denied' ? '立即授权' : '去设置'}
              </Text>
            </Pressable>
          </View>
        ) : locationError ? (
          <View style={styles.permBanner}>
            <Ionicons name="information-circle-outline" size={16} color={theme.colors.food} />
            <Text style={styles.permText}>{locationError}</Text>
          </View>
        ) : null}

        {/* City Visited Footprint Reminder */}
        {cityVisitedSpots.length > 0 ? (
          <GlassSurface style={styles.cityVisitedGlass} contentStyle={styles.cityVisitedBanner} intensity={40}>
            <View style={styles.cityVisitedLeft}>
              <View style={styles.cityVisitedTitleRow}>
                <Ionicons name="checkmark-done-circle" size={16} color={theme.colors.spot} />
                <Text style={styles.cityVisitedTitle}>
                  你在 {shortCity} 已去过 {cityVisitedSpots.length} 处地点
                </Text>
              </View>
              <Text style={styles.cityVisitedSub} numberOfLines={1}>
                足迹：{cityVisitedSpots.slice(0, 3).map((s) => s.name).join('、')}
                {cityVisitedSpots.length > 3 ? ' 等' : ''}
              </Text>
            </View>
            <Pressable
              style={[styles.hideVisitedBtn, hideVisited && styles.hideVisitedBtnActive]}
              onPress={() => setHideVisited((v) => !v)}
            >
              <Text style={[styles.hideVisitedText, hideVisited && styles.hideVisitedTextActive]}>
                {hideVisited ? '显示全部' : '仅看未去过'}
              </Text>
            </Pressable>
          </GlassSurface>
        ) : null}

        {/* POI List */}
        {loadingPois ? (
          <GlassSurface style={styles.stateGlass} contentStyle={styles.loadingBox}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
            <Text style={styles.loadingTitle}>
              {searchKeyword ? `正在精准检索「${searchKeyword}」...` : `正在探索 ${shortCity} 精选美食与景点...`}
            </Text>
            <Text style={styles.loadingSub}>已自动过滤无关品类，仅展示高匹配结果</Text>
          </GlassSurface>
        ) : filteredPois.length === 0 ? (
          <GlassSurface style={styles.stateGlass} contentStyle={styles.emptyBox}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="compass-outline" size={30} color={theme.colors.accent} />
            </View>
            <Text style={styles.emptyTitle}>
              {emptyReason ||
                (searchKeyword ? `当前地区暂未找到符合「${searchKeyword}」条件的地点` : '当前区域暂无匹配推荐')}
            </Text>
            <Text style={styles.emptySub}>
              {searchScope === 'nearby'
                ? '可切换到「看全城」扩大范围，或试试下方热门品类'
                : '试试更换其他菜系、景点关键词或切换探索城市'}
            </Text>
            <View style={styles.emptyActionRow}>
              {searchScope === 'nearby' ? (
                <Pressable
                  style={styles.emptyPrimaryBtn}
                  onPress={() => onChangeScope('city')}
                >
                  <Ionicons name="business-outline" size={14} color="#fff" />
                  <Text style={styles.emptyPrimaryBtnText}>切换看全城 ({shortCity})</Text>
                </Pressable>
              ) : null}
              {searchKeyword ? (
                <Pressable
                  style={styles.emptyGhostBtn}
                  onPress={() => {
                    onChangeSearchKeyword('');
                    onSubmitSearch('');
                  }}
                >
                  <Ionicons name="refresh-outline" size={14} color={theme.colors.accent} />
                  <Text style={styles.emptyGhostBtnText}>清除搜索</Text>
                </Pressable>
              ) : null}
            </View>
          </GlassSurface>
        ) : (
          <View style={styles.list}>
            {filteredPois.map((poi) => {
              const isSelected = selectedPoiIds.includes(poi.id);
              const isFood = poi.category === 'food';
              const visited = visitedMatchMap.get(poi.id) || null;
              const liveMetrics = getPoiLiveMetrics(location, poi, strideCm);
              const displayTags = (poi.tags || []).filter(Boolean).slice(0, 3);

              return (
                <Pressable
                  key={poi.id}
                  onPress={() => onOpenDetail(poi)}
                  style={[styles.poiCard, isSelected && styles.poiCardSelected]}
                >
                  {/* Cover Image OR Curated Gradient Banner (never bare!) */}
                  <View style={styles.coverWrap}>
                    {poi.imageUrl ? (
                      <Image source={{ uri: poi.imageUrl }} style={styles.coverImg} resizeMode="cover" />
                    ) : (
                      <LinearGradient
                        colors={isFood ? ['#FEF3C7', '#FDE68A'] : ['#DCFCE7', '#BBF7D0']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={styles.coverFallback}
                      >
                        <View style={styles.coverFallbackIcon}>
                          <Ionicons
                            name={isFood ? 'restaurant' : 'compass'}
                            size={30}
                            color={isFood ? '#B45309' : '#1E7A4C'}
                          />
                        </View>
                        <Text style={[styles.coverFallbackLabel, { color: isFood ? '#92400E' : '#166534' }]}>
                          {isFood ? '精选口碑美食' : '城市精选景点'}
                        </Text>
                      </LinearGradient>
                    )}

                    <View style={[styles.catBadgeFloat, isFood ? styles.foodBadge : styles.spotBadge]}>
                      <Ionicons
                        name={isFood ? 'restaurant-outline' : 'compass-outline'}
                        size={11}
                        color="#fff"
                      />
                      <Text style={styles.catBadgeFloatText}>{poi.badge}</Text>
                    </View>

                    {visited ? (
                      <View style={styles.visitedFloat}>
                        <Ionicons name="checkmark-circle" size={12} color="#fff" />
                        <Text style={styles.visitedFloatText}>
                          已去过{visited.visitCount > 1 ? ` ${visited.visitCount}次` : ''}
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.detailHintFloat}>
                      <Ionicons name="sparkles-outline" size={11} color="#fff" />
                      <Text style={styles.detailHintText}>详情</Text>
                    </View>
                  </View>

                  <View style={styles.poiBody}>
                    <View style={styles.poiHeader}>
                      <Text style={styles.poiName} numberOfLines={1}>
                        {poi.name}
                      </Text>
                      <View style={styles.ratingPill}>
                        <Ionicons name="star" size={12} color="#F59E0B" />
                        <Text style={styles.ratingText}>{poi.rating.toFixed(1)}</Text>
                        {poi.avgPrice > 0 ? (
                          <Text style={styles.priceText}> · ¥{poi.avgPrice}</Text>
                        ) : null}
                      </View>
                    </View>

                    {visited ? (
                      <View style={styles.visitedInlineRow}>
                        <Ionicons name="checkmark-circle" size={13} color={theme.colors.spot} />
                        <Text style={styles.visitedInlineText}>
                          这个地点你已经去过（{formatVisitDateShort(visited.lastVisitedAt)}
                          {visited.visitCount > 1 ? ` · 共 ${visited.visitCount} 次` : ''}）
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.addressRow}>
                      <Ionicons name="location-outline" size={13} color={theme.colors.inkMuted} />
                      <Text style={styles.poiSig} numberOfLines={1}>
                        {poi.address || `${location.city}核心区`}
                      </Text>
                    </View>

                    <View style={styles.tagRow}>
                      {(displayTags.length > 0 ? displayTags : [isFood ? '口碑美食' : '人气景点']).map((t) => (
                        <View key={t} style={styles.tag}>
                          <Ionicons
                            name={isFood ? 'pricetag-outline' : 'flag-outline'}
                            size={10}
                            color={theme.colors.inkMuted}
                          />
                          <Text style={styles.tagText}>{t}</Text>
                        </View>
                      ))}
                    </View>

                    {poi.popularity ? (
                      <View style={styles.popularityStrip}>
                        <Ionicons name="flame" size={12} color="#EA580C" />
                        <Text style={styles.popularityText} numberOfLines={1}>
                          热度{' '}
                          {poi.popularity.totalHeat >= 10000
                            ? `${(poi.popularity.totalHeat / 10000).toFixed(1)}万`
                            : poi.popularity.totalHeat >= 1000
                              ? `${(poi.popularity.totalHeat / 1000).toFixed(1)}k`
                              : `${poi.popularity.totalHeat}`}
                        </Text>
                      </View>
                    ) : null}

                    <View style={styles.poiFooter}>
                      <View style={styles.distInfo}>
                        <Ionicons name="walk-outline" size={14} color={theme.colors.accent} />
                        <Text style={styles.distText}>
                          {formatDistanceShort(liveMetrics.straightMeters)} · 约{' '}
                          {liveMetrics.walkSteps.toLocaleString()} 步 · {liveMetrics.walkMinutes}分
                        </Text>
                      </View>

                      <View style={styles.poiActions}>
                        <Pressable
                          style={styles.miniNavBtn}
                          onPress={(e) => {
                            e.stopPropagation();
                            openAmapNavigation(poi.lat, poi.lng, poi.name);
                          }}
                        >
                          <Ionicons name="navigate-outline" size={14} color={theme.colors.inkSecondary} />
                        </Pressable>
                        <Pressable
                          style={[styles.selectBtn, isSelected && styles.selectBtnActive]}
                          onPress={(e) => {
                            e.stopPropagation();
                            onToggleSelectPoi(poi.id);
                          }}
                        >
                          <Ionicons
                            name={isSelected ? 'checkmark' : 'add'}
                            size={15}
                            color={isSelected ? '#fff' : theme.colors.accent}
                          />
                          <Text style={[styles.selectBtnText, isSelected && styles.selectBtnTextActive]}>
                            {isSelected ? '已选' : '加入'}
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </Pressable>
              );
            })}

            {/* Silent Infinite Scroll Footer (no text prompts) */}
            {loadingMorePois ? (
              <View style={styles.loadMoreFooter}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
              </View>
            ) : (
              <View style={{ height: 18 }} />
            )}
          </View>
        )}
      </ScrollView>
      </View>

      {/* AMap / Meituan Style Region & City Selector Bottom Sheet */}
      <Modal
        visible={regionModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setRegionModalVisible(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setRegionModalVisible(false)} />
          <View style={styles.sheetPanel}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View style={styles.sheetTitleRow}>
                <Ionicons name="location" size={18} color={theme.colors.accent} />
                <Text style={styles.sheetTitle}>选择探索地区</Text>
              </View>
              <Pressable style={styles.sheetCloseBtn} onPress={() => setRegionModalVisible(false)}>
                <Ionicons name="close" size={19} color={theme.colors.inkSecondary} />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetScroll}>
              {/* Current GPS Location Card */}
              <View style={styles.gpsCard}>
                <View style={styles.gpsCardLeft}>
                  <View style={styles.gpsBadgeRow}>
                    <View style={[styles.gpsStatusDot, !location.isSimulated && styles.gpsStatusDotLive]} />
                    <Text style={styles.gpsBadgeText}>
                      {location.isSimulated ? '当前探索区域' : 'GPS 实时定位'}
                    </Text>
                  </View>
                  <Text style={styles.gpsCityLine}>
                    {location.city} {location.district}
                  </Text>
                  <Text style={styles.gpsAddrLine} numberOfLines={1}>
                    {location.address}
                  </Text>
                </View>
                <Pressable
                  style={styles.relocateBtn}
                  onPress={() => {
                    onLocateGps();
                    setRegionModalVisible(false);
                  }}
                  disabled={locating}
                >
                  {locating ? (
                    <ActivityIndicator size="small" color={theme.colors.accent} />
                  ) : (
                    <>
                      <Ionicons name="locate" size={15} color={theme.colors.accent} />
                      <Text style={styles.relocateBtnText}>重新定位</Text>
                    </>
                  )}
                </Pressable>
              </View>

              {/* Scope Switcher */}
              <Text style={styles.sheetSectionLabel}>探索范围</Text>
              <View style={styles.scopeRow}>
                <Pressable
                  style={[styles.scopeBtn, searchScope === 'nearby' && styles.scopeBtnActive]}
                  onPress={() => {
                    onChangeScope('nearby');
                    setRegionModalVisible(false);
                  }}
                >
                  <Ionicons
                    name="radio-outline"
                    size={15}
                    color={searchScope === 'nearby' ? '#fff' : theme.colors.inkSecondary}
                  />
                  <Text style={[styles.scopeText, searchScope === 'nearby' && styles.scopeTextActive]}>
                    附近探索 (5km)
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.scopeBtn, searchScope === 'city' && styles.scopeBtnActive]}
                  onPress={() => {
                    onChangeScope('city');
                    setRegionModalVisible(false);
                  }}
                >
                  <Ionicons
                    name="business-outline"
                    size={15}
                    color={searchScope === 'city' ? '#fff' : theme.colors.inkSecondary}
                  />
                  <Text style={[styles.scopeText, searchScope === 'city' && styles.scopeTextActive]}>
                    看全城 ({shortCity})
                  </Text>
                </Pressable>
              </View>

              {/* Search City or Business District */}
              <Text style={styles.sheetSectionLabel}>切换城市或商圈</Text>
              <View style={styles.destInputRow}>
                <Ionicons name="search-outline" size={16} color={theme.colors.inkMuted} />
                <TextInput
                  style={styles.destInput}
                  value={destinationInput}
                  onChangeText={onChangeDestinationInput}
                  onSubmitEditing={() => {
                    onSubmitDestination();
                    setRegionModalVisible(false);
                  }}
                  returnKeyType="go"
                  placeholder="输入城市、区县或商圈（如：成都、西湖、解放碑）"
                  placeholderTextColor={theme.colors.inkMuted}
                />
                <Pressable
                  style={styles.destGoBtn}
                  onPress={() => {
                    onSubmitDestination();
                    setRegionModalVisible(false);
                  }}
                  disabled={resolvingDestination}
                >
                  {resolvingDestination ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.destGoBtnText}>切换</Text>
                  )}
                </Pressable>
              </View>
              {destinationError ? <Text style={styles.warnText}>{destinationError}</Text> : null}

              {/* Visited Cities Quick Access */}
              {visitedCitiesSummary.length > 0 ? (
                <>
                  <Text style={styles.sheetSectionLabel}>我曾去过的城市</Text>
                  <View style={styles.visitedCitiesRow}>
                    {visitedCitiesSummary.map((item) => (
                      <Pressable
                        key={item.city}
                        style={styles.visitedCityChip}
                        onPress={() => {
                          onChangeDestinationInput(item.city);
                          onSubmitDestination(item.city);
                          setRegionModalVisible(false);
                        }}
                      >
                        <Ionicons name="checkmark-circle" size={13} color={theme.colors.spot} />
                        <Text style={styles.visitedCityText}>{item.city}</Text>
                        <Text style={styles.visitedCityCount}>{item.count}处</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              {/* Popular Cities 3-Column Grid */}
              <Text style={styles.sheetSectionLabel}>热门目的地城市</Text>
              <View style={styles.cityGrid}>
                {QUICK_DESTINATIONS.map((cityName) => {
                  const active = shortCity === cityName;
                  return (
                    <Pressable
                      key={cityName}
                      style={[styles.cityGridCell, active && styles.cityGridCellActive]}
                      onPress={() => {
                        onChangeDestinationInput(cityName);
                        onSubmitDestination(cityName);
                        setRegionModalVisible(false);
                      }}
                    >
                      <Ionicons
                        name="location-outline"
                        size={13}
                        color={active ? '#fff' : theme.colors.accent}
                      />
                      <Text style={[styles.cityGridText, active && styles.cityGridTextActive]}>
                        {cityName}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Back to Top Floating Button */}
      {showBackToTop ? (
        <Pressable
          style={styles.backToTopBtn}
          onPress={() => {
            scrollRef.current?.scrollTo({ y: 0, animated: true });
            setFiltersShown(true);
          }}
        >
          <Ionicons name="arrow-up" size={19} color={theme.colors.ink} />
        </Pressable>
      ) : null}

      {/* Compact Liquid Glass Floating AI Planner Pill */}
      <Pressable style={styles.fabTouch} onPress={onGoToPlanner}>
        <GlassSurface tint="dark" intensity={55} style={styles.fabGlass} contentStyle={styles.fabInner}>
          <Ionicons name="sparkles" size={15} color="#FDE68A" />
          <Text style={styles.fabText}>
            {selectedPoiIds.length > 0 ? `规划 (${selectedPoiIds.length})` : 'AI 规划'}
          </Text>
        </GlassSurface>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backToTopBtn: {
    position: 'absolute',
    right: 16,
    bottom: 138,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
    zIndex: 25,
  },
  topStickyArea: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
    zIndex: 25,
  },
  listViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  floatingFilterTray: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 18,
    paddingHorizontal: 14,
    paddingTop: 2,
    paddingBottom: 8,
    gap: 8,
    backgroundColor: 'rgba(247, 244, 238, 0.96)',
  },
  topBarGlass: {
    borderRadius: 18,
  },
  topBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 7,
  },
  cityTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: 96,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(200, 90, 50, 0.08)',
  },
  cityTriggerText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: theme.colors.ink,
    flexShrink: 1,
  },
  topBarDivider: {
    width: 1,
    height: 18,
    backgroundColor: 'rgba(28, 25, 23, 0.12)',
  },
  topSearchInput: {
    flex: 1,
    fontSize: 13.5,
    color: theme.colors.ink,
    paddingVertical: 5,
  },
  topSearchBtn: {
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
  },
  topSearchBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  regionDrawer: {
    borderRadius: 18,
  },
  regionDrawerInner: {
    padding: 13,
    gap: 10,
  },
  regionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  regionLocInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  regionTitle: { fontSize: 14, fontWeight: '800', color: theme.colors.ink, flexShrink: 1 },
  regionScopeTag: {
    fontSize: 10.5,
    fontWeight: '700',
    color: theme.colors.spot,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: theme.radius.pill,
  },
  gpsMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
  },
  gpsMiniText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.accent },
  scopeRow: { flexDirection: 'row', gap: 8 },
  scopeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 11,
    backgroundColor: 'rgba(247, 245, 240, 0.85)',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  scopeBtnActive: { backgroundColor: theme.colors.ink, borderColor: theme.colors.ink },
  scopeText: { fontSize: 12, fontWeight: '700', color: theme.colors.inkSecondary },
  scopeTextActive: { color: '#fff' },
  destInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(247, 245, 240, 0.9)',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    paddingLeft: 10,
    paddingRight: 5,
    paddingVertical: 4,
  },
  destInput: { flex: 1, fontSize: 13, color: theme.colors.ink, paddingVertical: 5 },
  destGoBtn: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
  },
  destGoBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  warnText: { fontSize: 11.5, color: theme.colors.food },
  quickRow: { gap: 7, paddingVertical: 2 },
  destChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accentSoft,
  },
  destChipText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.accent },
  quickChipsBar: { gap: 7, paddingVertical: 2 },
  quickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.95)',
  },
  quickChipActive: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  quickChipText: { fontSize: 12, fontWeight: '700', color: theme.colors.inkSecondary },
  quickChipTextActive: { color: '#fff' },
  scroll: { paddingHorizontal: 14, paddingTop: 124, paddingBottom: 110, gap: 12 },
  permBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.foodSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  permText: { flex: 1, fontSize: 12, color: theme.colors.ink, lineHeight: 17 },
  permBtn: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  permBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  cityVisitedGlass: { borderRadius: 16 },
  cityVisitedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
    backgroundColor: 'rgba(230, 244, 236, 0.65)',
  },
  cityVisitedLeft: { flex: 1, gap: 2 },
  cityVisitedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cityVisitedTitle: { fontSize: 13, fontWeight: '800', color: theme.colors.spot },
  cityVisitedSub: { fontSize: 11.5, color: theme.colors.inkSecondary },
  hideVisitedBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#B4DFC8',
  },
  hideVisitedBtnActive: { backgroundColor: theme.colors.spot, borderColor: theme.colors.spot },
  hideVisitedText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.spot },
  hideVisitedTextActive: { color: '#fff' },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterTabActive: { backgroundColor: theme.colors.ink, borderColor: theme.colors.ink },
  filterText: { fontSize: 12, fontWeight: '700', color: theme.colors.inkSecondary },
  filterTextActive: { color: '#fff' },
  refreshIcon: {
    marginLeft: 'auto',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateGlass: { borderRadius: 20 },
  loadingBox: { paddingVertical: 42, paddingHorizontal: 20, alignItems: 'center', gap: 10 },
  loadingTitle: { fontSize: 14.5, fontWeight: '700', color: theme.colors.ink },
  loadingSub: { fontSize: 12, color: theme.colors.inkMuted },
  emptyBox: { padding: 28, alignItems: 'center', gap: 10 },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: theme.colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 15.5, fontWeight: '800', color: theme.colors.ink, textAlign: 'center' },
  emptySub: { fontSize: 12.5, color: theme.colors.inkMuted, textAlign: 'center', lineHeight: 18 },
  emptyActionRow: { flexDirection: 'row', gap: 10, marginTop: 4, flexWrap: 'wrap', justifyContent: 'center' },
  emptyPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius.pill,
  },
  emptyPrimaryBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  emptyGhostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius.pill,
  },
  emptyGhostBtnText: { color: theme.colors.accent, fontSize: 12.5, fontWeight: '700' },
  list: { gap: 13 },
  poiCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#1C1917',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.06,
        shadowRadius: 14,
      },
      android: { elevation: 3 },
      default: {},
    }),
  },
  poiCardSelected: { borderColor: theme.colors.accent, borderWidth: 1.5 },
  coverWrap: { position: 'relative', height: 150, backgroundColor: theme.colors.surfaceMuted },
  coverImg: { width: '100%', height: '100%' },
  coverFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  coverFallbackIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(255,255,255,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverFallbackLabel: { fontSize: 12.5, fontWeight: '700' },
  catBadgeFloat: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  foodBadge: { backgroundColor: 'rgba(217, 119, 6, 0.92)' },
  spotBadge: { backgroundColor: 'rgba(30, 122, 76, 0.92)' },
  catBadgeFloatText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  visitedFloat: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(30, 122, 76, 0.94)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  visitedFloatText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  detailHintFloat: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(28, 25, 23, 0.68)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  detailHintText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  poiBody: { padding: 14, gap: 8 },
  poiHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  poiName: { flex: 1, fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  ratingText: { fontSize: 12.5, fontWeight: '800', color: '#B45309', marginLeft: 3 },
  priceText: { fontSize: 11.5, fontWeight: '700', color: '#92400E' },
  visitedInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  visitedInlineText: { flex: 1, fontSize: 11.5, fontWeight: '700', color: theme.colors.spot },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  poiSig: { flex: 1, fontSize: 12.5, color: theme.colors.inkSecondary },
  tagRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: theme.colors.bg,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
  },
  tagText: { fontSize: 11, fontWeight: '600', color: theme.colors.inkSecondary },
  poiFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(232, 226, 217, 0.8)',
  },
  distInfo: { flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 },
  distText: { fontSize: 12, fontWeight: '700', color: theme.colors.inkSecondary },
  poiActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  miniNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accentSoft,
  },
  selectBtnActive: { backgroundColor: theme.colors.accent },
  selectBtnText: { fontSize: 12, fontWeight: '700', color: theme.colors.accent },
  selectBtnTextActive: { color: '#fff' },
  loadMoreFooter: { paddingVertical: 14, alignItems: 'center' },
  loadMoreRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  loadMoreText: { fontSize: 12.5, color: theme.colors.inkMuted },
  loadMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  loadMoreBtnText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.accent },
  loadMoreEnd: { fontSize: 12, color: theme.colors.inkMuted },
  fabTouch: {
    position: 'absolute',
    right: 16,
    bottom: 16,
  },
  fabGlass: {
    borderRadius: theme.radius.pill,
  },
  fabInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  fabText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.48)',
    justifyContent: 'flex-end',
  },
  sheetPanel: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    maxHeight: '80%',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D6D3D1',
    alignSelf: 'center',
    marginBottom: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.ink },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: { gap: 12, paddingBottom: 10 },
  gpsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.bg,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  gpsCardLeft: { flex: 1, gap: 2 },
  gpsBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  gpsStatusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.colors.accent },
  gpsStatusDotLive: { backgroundColor: '#16A34A' },
  gpsBadgeText: { fontSize: 11, fontWeight: '700', color: theme.colors.inkMuted },
  gpsCityLine: { fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  gpsAddrLine: { fontSize: 11.5, color: theme.colors.inkSecondary },
  relocateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
  },
  relocateBtnText: { fontSize: 12, fontWeight: '800', color: theme.colors.accent },
  sheetSectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: theme.colors.inkMuted,
    marginTop: 2,
  },
  visitedCitiesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  visitedCityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: theme.radius.pill,
  },
  visitedCityText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.spot },
  visitedCityCount: { fontSize: 11, fontWeight: '600', color: theme.colors.inkSecondary },
  cityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  cityGridCell: {
    width: '31%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    paddingVertical: 10,
  },
  cityGridCellActive: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  cityGridText: { fontSize: 13, fontWeight: '700', color: theme.colors.ink },
  cityGridTextActive: { color: '#fff' },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: -2,
  },
  sortLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingRight: 2,
  },
  sortLabel: { fontSize: 11.5, fontWeight: '700', color: theme.colors.inkMuted },
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  sortChipActive: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
  },
  sortChipText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.inkSecondary },
  sortChipTextActive: { color: '#fff' },
  popularityStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FFEDD5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  popularityText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
    color: '#9A3412',
  },
});
