import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { LocationInfo, Poi, VisitedSpot } from '../types';
import { GpsPermissionState } from '../hooks/useLocation';
import { theme } from '../theme';
import { openAmapNavigation } from '../components/RouteMapCard';
import { GlassSurface } from '../components/GlassSurface';
import {
  findVisitedSpotMatch,
  formatVisitDateShort,
  getVisitedSpotsInCity,
} from '../services/cloudSyncService';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface Props {
  location: LocationInfo;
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
  destinationInput: string;
  resolvingDestination: boolean;
  destinationError: string | null;
  searchKeyword: string;
  selectedPoiIds: string[];
  visitedSpots: VisitedSpot[];
  onChangeScope: (scope: 'nearby' | 'city') => void;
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
}

const QUICK_DESTINATIONS = ['杭州', '成都', '重庆', '上海', '北京', '厦门'];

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
  permissionStatus,
  canAskAgain,
  locating,
  locationError,
  pois,
  loadingPois,
  loadingMorePois,
  hasMorePois,
  searchScope,
  destinationInput,
  resolvingDestination,
  destinationError,
  searchKeyword,
  selectedPoiIds,
  visitedSpots,
  onChangeScope,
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
}: Props) {
  const [regionExpanded, setRegionExpanded] = useState<boolean>(false);
  const [filter, setFilter] = useState<'all' | 'food' | 'attraction'>('all');
  const [hideVisited, setHideVisited] = useState<boolean>(false);

  const toggleRegionPanel = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setRegionExpanded((v) => !v);
  };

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
      {/* Compact AMap-style Liquid Glass Top Search & Collapsible Region Bar */}
      <View style={styles.topStickyArea}>
        <GlassSurface style={styles.topBarGlass} contentStyle={styles.topBarInner} intensity={50}>
          {/* Tappable City / Region Pill */}
          <Pressable style={styles.cityTrigger} onPress={toggleRegionPanel}>
            <Ionicons name="location" size={15} color={theme.colors.accent} />
            <Text style={styles.cityTriggerText} numberOfLines={1}>
              {shortCity}
            </Text>
            <Ionicons
              name={regionExpanded ? 'chevron-up' : 'chevron-down'}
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

        {/* Collapsible Region / Scope Drawer (Hidden by default, expands on click) */}
        {regionExpanded ? (
          <GlassSurface style={styles.regionDrawer} contentStyle={styles.regionDrawerInner} intensity={55}>
            <View style={styles.regionHeader}>
              <View style={styles.regionLocInfo}>
                <Ionicons name="navigate-circle-outline" size={16} color={theme.colors.accent} />
                <Text style={styles.regionTitle} numberOfLines={1}>
                  {location.city} {location.district}
                </Text>
                <Text style={styles.regionScopeTag}>
                  {searchScope === 'nearby' ? '附近 5km' : '全城'}
                </Text>
              </View>
              <Pressable
                style={styles.gpsMiniBtn}
                onPress={() => {
                  onLocateGps();
                  toggleRegionPanel();
                }}
                disabled={locating}
              >
                {locating ? (
                  <ActivityIndicator size="small" color={theme.colors.accent} />
                ) : (
                  <>
                    <Ionicons name="locate" size={13} color={theme.colors.accent} />
                    <Text style={styles.gpsMiniText}>当前定位</Text>
                  </>
                )}
              </Pressable>
            </View>

            {/* Scope Toggle */}
            <View style={styles.scopeRow}>
              <Pressable
                style={[styles.scopeBtn, searchScope === 'nearby' && styles.scopeBtnActive]}
                onPress={() => {
                  onChangeScope('nearby');
                  toggleRegionPanel();
                }}
              >
                <Ionicons
                  name="radio-outline"
                  size={14}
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
                  toggleRegionPanel();
                }}
              >
                <Ionicons
                  name="business-outline"
                  size={14}
                  color={searchScope === 'city' ? '#fff' : theme.colors.inkSecondary}
                />
                <Text style={[styles.scopeText, searchScope === 'city' && styles.scopeTextActive]}>
                  看全城 ({shortCity})
                </Text>
              </Pressable>
            </View>

            {/* Switch City / Landmark */}
            <View style={styles.destInputRow}>
              <Ionicons name="paper-plane-outline" size={15} color={theme.colors.accent} />
              <TextInput
                style={styles.destInput}
                value={destinationInput}
                onChangeText={onChangeDestinationInput}
                onSubmitEditing={() => {
                  onSubmitDestination();
                  toggleRegionPanel();
                }}
                returnKeyType="go"
                placeholder="切换城市或地标（如：成都、西湖、重庆解放碑）"
                placeholderTextColor={theme.colors.inkMuted}
              />
              <Pressable
                style={styles.destGoBtn}
                onPress={() => {
                  onSubmitDestination();
                  toggleRegionPanel();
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

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
              {QUICK_DESTINATIONS.map((cityName) => (
                <Pressable
                  key={cityName}
                  style={styles.destChip}
                  onPress={() => {
                    onChangeDestinationInput(cityName);
                    onSubmitDestination(cityName);
                    toggleRegionPanel();
                  }}
                >
                  <Ionicons name="location-outline" size={12} color={theme.colors.accent} />
                  <Text style={styles.destChipText}>{cityName}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </GlassSurface>
        ) : null}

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
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={200}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          const distFromBottom = contentSize.height - (layoutMeasurement.height + contentOffset.y);
          if (distFromBottom < 260 && hasMorePois && !loadingMorePois && !loadingPois) {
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

        {/* Category Filter Tabs */}
        <View style={styles.filterRow}>
          {[
            { key: 'all', label: `全部 ${pois.length}`, icon: 'grid-outline' as const },
            { key: 'food', label: `美食 ${foodCount}`, icon: 'restaurant-outline' as const },
            { key: 'attraction', label: `景点 ${spotCount}`, icon: 'compass-outline' as const },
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
              {searchKeyword ? `暂未找到精准匹配的「${searchKeyword}」` : '当前区域暂无匹配推荐'}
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
              const estWalkMin = Math.max(2, Math.round((poi.distanceMeters * 1.25) / 75));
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

                    <View style={styles.poiFooter}>
                      <View style={styles.distInfo}>
                        <Ionicons name="walk-outline" size={14} color={theme.colors.accent} />
                        <Text style={styles.distText}>
                          {poi.distanceMeters >= 1000
                            ? `${(poi.distanceMeters / 1000).toFixed(1)}km`
                            : `${poi.distanceMeters}m`}{' '}
                          · 约 {estWalkMin} 分钟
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

            {/* Infinite Scroll Footer */}
            <View style={styles.loadMoreFooter}>
              {loadingMorePois ? (
                <View style={styles.loadMoreRow}>
                  <ActivityIndicator size="small" color={theme.colors.accent} />
                  <Text style={styles.loadMoreText}>正在加载更多...</Text>
                </View>
              ) : hasMorePois ? (
                <Pressable style={styles.loadMoreBtn} onPress={onLoadMore}>
                  <Ionicons name="chevron-down-circle-outline" size={15} color={theme.colors.accent} />
                  <Text style={styles.loadMoreBtnText}>加载更多（已展示 {pois.length} 条）</Text>
                </Pressable>
              ) : (
                <Text style={styles.loadMoreEnd}>已展示全部 {pois.length} 条精准结果</Text>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Compact Liquid Glass Floating AI Planner Pill (Unobtrusive corner FAB, only expands badge when POIs selected) */}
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
  topStickyArea: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
    gap: 8,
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
  scroll: { paddingHorizontal: 14, paddingTop: 4, paddingBottom: 110, gap: 12 },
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
});
