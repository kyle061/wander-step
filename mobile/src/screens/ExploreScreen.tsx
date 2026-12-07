import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LocationInfo, Poi, VisitedSpot } from '../types';
import { GpsPermissionState } from '../hooks/useLocation';
import { theme } from '../theme';
import { openAmapNavigation } from '../components/RouteMapCard';
import {
  findVisitedSpotMatch,
  formatVisitDateShort,
  getVisitedSpotsInCity,
} from '../services/cloudSyncService';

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
const QUICK_SEARCHES = ['必吃榜', '火锅', '本地菜', '咖啡', '公园', '博物馆'];

export function ExploreScreen({
  location,
  permissionStatus,
  canAskAgain,
  locating,
  locationError,
  pois,
  poiSource,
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
  const [filter, setFilter] = useState<'all' | 'food' | 'attraction'>('all');
  const [hideVisited, setHideVisited] = useState<boolean>(false);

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

  return (
    <View style={styles.root}>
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
        {/* GPS & Live Search Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.locRow}>
              <Ionicons name="location" size={18} color={theme.colors.accent} />
              <Text style={styles.cityText}>
                {location.city} {location.district}
              </Text>
              <View style={[styles.sourceChip, poiSource === 'amap' ? styles.sourceAmap : styles.sourceOsm]}>
                <Text style={[styles.sourceChipText, poiSource === 'amap' ? styles.sourceAmapText : styles.sourceOsmText]}>
                  {poiSource === 'amap' ? '高德实时' : '在线实时检索'}
                </Text>
              </View>
            </View>
            <Pressable style={styles.gpsBtn} onPress={onLocateGps} disabled={locating}>
              {locating ? (
                <ActivityIndicator size="small" color={theme.colors.accent} />
              ) : (
                <>
                  <Ionicons name="locate-outline" size={15} color={theme.colors.accent} />
                  <Text style={styles.gpsBtnText}>刷新 GPS</Text>
                </>
              )}
            </Pressable>
          </View>

          <Text style={styles.addrText} numberOfLines={1}>
            {location.isSimulated ? `当前目的地：${location.address}` : '实时 GPS 已锁定'} · {location.lat.toFixed(4)}, {location.lng.toFixed(4)}
          </Text>

          {/* Scope Switcher: Nearby vs Whole City */}
          <View style={styles.scopeRow}>
            <Pressable
              style={[styles.scopeBtn, searchScope === 'nearby' && styles.scopeBtnActive]}
              onPress={() => onChangeScope('nearby')}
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
              onPress={() => onChangeScope('city')}
            >
              <Ionicons
                name="business-outline"
                size={14}
                color={searchScope === 'city' ? '#fff' : theme.colors.inkSecondary}
              />
              <Text style={[styles.scopeText, searchScope === 'city' && styles.scopeTextActive]}>
                看全城 ({location.city})
              </Text>
            </Pressable>
          </View>

          {/* Destination Input Bar */}
          <View style={styles.searchBar}>
            <Ionicons name="paper-plane-outline" size={16} color={theme.colors.accent} />
            <TextInput
              style={styles.searchInput}
              value={destinationInput}
              onChangeText={onChangeDestinationInput}
              onSubmitEditing={() => onSubmitDestination()}
              returnKeyType="go"
              placeholder="输入目的地或城市（如：成都、西湖、重庆解放碑）"
              placeholderTextColor={theme.colors.inkMuted}
            />
            <Pressable
              style={[styles.searchBtn, { backgroundColor: theme.colors.accent }]}
              onPress={() => onSubmitDestination()}
              disabled={resolvingDestination}
            >
              {resolvingDestination ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.searchBtnText}>切换区域</Text>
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
                }}
              >
                <Ionicons name="location-outline" size={12} color={theme.colors.accent} />
                <Text style={styles.destChipText}>{cityName}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {permissionStatus === 'denied' || permissionStatus === 'services_off' ? (
            <View style={styles.permBanner}>
              <Text style={styles.permText}>
                {permissionStatus === 'services_off'
                  ? '手机定位服务已关闭，请开启系统定位开关'
                  : '需要授予 GPS 定位权限以搜索您身边的美食与景点'}
              </Text>
              <Pressable
                style={styles.permBtn}
                onPress={canAskAgain && permissionStatus === 'denied' ? onLocateGps : onOpenLocationSettings}
              >
                <Text style={styles.permBtnText}>
                  {canAskAgain && permissionStatus === 'denied' ? '立即授权 GPS' : '去系统设置开启'}
                </Text>
              </Pressable>
            </View>
          ) : locationError ? (
            <Text style={styles.warnText}>{locationError}</Text>
          ) : null}

          {/* Real-time Search Bar */}
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={17} color={theme.colors.inkMuted} />
            <TextInput
              style={styles.searchInput}
              value={searchKeyword}
              onChangeText={onChangeSearchKeyword}
              onSubmitEditing={() => onSubmitSearch()}
              returnKeyType="search"
              placeholder="实时搜索附近美食、必吃榜、景点、咖啡..."
              placeholderTextColor={theme.colors.inkMuted}
            />
            {searchKeyword ? (
              <Pressable
                onPress={() => {
                  onChangeSearchKeyword('');
                  onSubmitSearch('');
                }}
              >
                <Ionicons name="close-circle" size={17} color={theme.colors.inkMuted} />
              </Pressable>
            ) : null}
            <Pressable style={styles.searchBtn} onPress={() => onSubmitSearch()}>
              <Text style={styles.searchBtnText}>搜索</Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
            {QUICK_SEARCHES.map((kw) => {
              const active = searchKeyword === kw;
              return (
                <Pressable
                  key={kw}
                  style={[styles.quickChip, active && styles.quickChipActive]}
                  onPress={() => {
                    onChangeSearchKeyword(kw);
                    onSubmitSearch(kw);
                  }}
                >
                  <Text style={[styles.quickChipText, active && styles.quickChipTextActive]}>{kw}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {/* City Visited Footprint Reminder */}
        {cityVisitedSpots.length > 0 ? (
          <View style={styles.cityVisitedBanner}>
            <View style={styles.cityVisitedLeft}>
              <View style={styles.cityVisitedTitleRow}>
                <Ionicons name="checkmark-done-circle" size={16} color={theme.colors.spot} />
                <Text style={styles.cityVisitedTitle}>
                  你在 {location.city} 已去过 {cityVisitedSpots.length} 处地点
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
          </View>
        ) : null}

        {/* Category Filter */}
        <View style={styles.filterRow}>
          {[
            { key: 'all', label: `全部 (${pois.length})` },
            { key: 'food', label: `美食 (${foodCount})` },
            { key: 'attraction', label: `景点 (${spotCount})` },
          ].map((tab) => {
            const active = filter === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => setFilter(tab.key as any)}
                style={[styles.filterTab, active && styles.filterTabActive]}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{tab.label}</Text>
              </Pressable>
            );
          })}
          <Pressable style={styles.refreshIcon} onPress={onRefreshPois}>
            <Ionicons name="refresh-outline" size={18} color={theme.colors.inkSecondary} />
          </Pressable>
        </View>

        {/* POI List with Real Cover Images */}
        {loadingPois ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
            <Text style={styles.loadingText}>正在根据当前 GPS 实时搜索周边商户与景点...</Text>
          </View>
        ) : filteredPois.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="search-outline" size={34} color={theme.colors.inkMuted} />
            <Text style={styles.emptyTitle}>暂未搜到匹配结果</Text>
            <Text style={styles.emptySub}>
              换个关键词试试，或在管理后台配置「高德 Web 服务 Key」获取全国最全必吃榜与实拍图。
            </Text>
          </View>
        ) : (
          <View style={styles.list}>
            {filteredPois.map((poi) => {
              const isSelected = selectedPoiIds.includes(poi.id);
              const isFood = poi.category === 'food';
              const visited = visitedMatchMap.get(poi.id) || null;
              return (
                <Pressable
                  key={poi.id}
                  onPress={() => onOpenDetail(poi)}
                  style={[styles.poiCard, isSelected && styles.poiCardSelected]}
                >
                  {/* Cover Image */}
                  {poi.imageUrl ? (
                    <View style={styles.coverWrap}>
                      <Image source={{ uri: poi.imageUrl }} style={styles.coverImg} resizeMode="cover" />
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
                        <Text style={styles.detailHintText}>查看详情 ›</Text>
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.poiBody}>
                    <View style={styles.poiHeader}>
                      <Text style={styles.poiName} numberOfLines={1}>
                        {poi.name}
                      </Text>
                      <View style={styles.ratingWrap}>
                        <Ionicons name="star" size={13} color="#F59E0B" />
                        <Text style={styles.ratingText}>{poi.rating.toFixed(1)}</Text>
                        {poi.avgPrice > 0 ? (
                          <Text style={styles.priceText}>· ¥{poi.avgPrice}</Text>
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

                    <Text style={styles.poiSig} numberOfLines={2}>
                      {poi.address}
                    </Text>

                    <View style={styles.tagRow}>
                      {poi.tags.slice(0, 3).map((t) => (
                        <View key={t} style={styles.tag}>
                          <Text style={styles.tagText}>{t}</Text>
                        </View>
                      ))}
                    </View>

                    <View style={styles.poiFooter}>
                      <View style={styles.distInfo}>
                        <Ionicons name="footsteps-outline" size={14} color={theme.colors.inkSecondary} />
                        <Text style={styles.distText}>
                          {poi.distanceMeters >= 1000
                            ? `${(poi.distanceMeters / 1000).toFixed(1)}km`
                            : `${poi.distanceMeters}m`}{' '}
                          · 约 {poi.estimatedWalkSteps.toLocaleString()} 步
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
                            {isSelected ? '已加入' : '加入行程'}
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
                  <Text style={styles.loadMoreText}>正在加载更多美食与景点...</Text>
                </View>
              ) : hasMorePois ? (
                <Pressable style={styles.loadMoreBtn} onPress={onLoadMore}>
                  <Text style={styles.loadMoreBtnText}>继续加载更多（当前已展示 {pois.length} 条）</Text>
                </Pressable>
              ) : (
                <Text style={styles.loadMoreEnd}>已加载全部 {pois.length} 条结果</Text>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Bottom Floating CTA */}
      <View style={styles.floatingBar}>
        <View>
          <Text style={styles.floatingTitle}>
            {selectedPoiIds.length > 0 ? `已选 ${selectedPoiIds.length} 处必去点位` : 'AI 智能规划附近吃玩路线'}
          </Text>
          <Text style={styles.floatingSub}>支持高强度特种兵或轻松慢游模式</Text>
        </View>
        <Pressable style={styles.floatingBtn} onPress={onGoToPlanner}>
          <Text style={styles.floatingBtnText}>去 AI 规划</Text>
          <Ionicons name="arrow-forward" size={15} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { padding: 16, paddingBottom: 100, gap: 14 },
  heroCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 15,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 10,
  },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexWrap: 'wrap' },
  cityText: { fontSize: 17, fontWeight: '800', color: theme.colors.ink },
  sourceChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: theme.radius.pill },
  sourceAmap: { backgroundColor: theme.colors.spotSoft },
  sourceOsm: { backgroundColor: theme.colors.blueSoft },
  sourceChipText: { fontSize: 10.5, fontWeight: '700' },
  sourceAmapText: { color: theme.colors.spot },
  sourceOsmText: { color: theme.colors.blue },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  gpsBtnText: { fontSize: 12, fontWeight: '700', color: theme.colors.accent },
  addrText: { fontSize: 12, color: theme.colors.inkMuted },
  warnText: { fontSize: 11.5, color: theme.colors.food },
  scopeRow: { flexDirection: 'row', gap: 8 },
  scopeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  scopeBtnActive: { backgroundColor: theme.colors.ink, borderColor: theme.colors.ink },
  scopeText: { fontSize: 12, fontWeight: '700', color: theme.colors.inkSecondary },
  scopeTextActive: { color: '#fff' },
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
  permBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.foodSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: theme.radius.sm,
  },
  permText: { flex: 1, fontSize: 12, color: theme.colors.ink, lineHeight: 17 },
  permBtn: {
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  permBtnText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingLeft: 12,
    paddingRight: 5,
    paddingVertical: 5,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: theme.colors.ink, paddingVertical: 6 },
  searchBtn: {
    backgroundColor: theme.colors.ink,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: theme.radius.sm,
  },
  searchBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  quickRow: { gap: 8, paddingVertical: 2 },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  quickChipActive: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  quickChipText: { fontSize: 12, fontWeight: '600', color: theme.colors.inkSecondary },
  quickChipTextActive: { color: '#fff' },
  cityVisitedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.spotSoft,
    borderRadius: theme.radius.md,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#C6E7D5',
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
  hideVisitedBtnActive: {
    backgroundColor: theme.colors.spot,
    borderColor: theme.colors.spot,
  },
  hideVisitedText: { fontSize: 11.5, fontWeight: '700', color: theme.colors.spot },
  hideVisitedTextActive: { color: '#fff' },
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
  visitedInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  visitedInlineText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: theme.colors.spot,
  },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterTab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterTabActive: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
  filterText: { fontSize: 12, fontWeight: '600', color: theme.colors.inkSecondary },
  filterTextActive: { color: '#fff' },
  refreshIcon: {
    marginLeft: 'auto',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingBox: { paddingVertical: 48, alignItems: 'center', gap: 12 },
  loadingText: { fontSize: 13, color: theme.colors.inkMuted },
  emptyBox: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 32,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: theme.colors.ink },
  emptySub: { fontSize: 12.5, color: theme.colors.inkMuted, textAlign: 'center', lineHeight: 18 },
  list: { gap: 14 },
  poiCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
  },
  poiCardSelected: { borderColor: theme.colors.accent, borderWidth: 1.5 },
  coverWrap: { position: 'relative', height: 156, backgroundColor: theme.colors.surfaceMuted },
  coverImg: { width: '100%', height: '100%' },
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
  detailHintFloat: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    backgroundColor: 'rgba(28, 25, 23, 0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  detailHintText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  poiBody: { padding: 14, gap: 8 },
  poiHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  poiName: { flex: 1, fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  ratingWrap: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  ratingText: { fontSize: 13, fontWeight: '800', color: theme.colors.ink },
  priceText: { fontSize: 12, color: theme.colors.inkMuted },
  poiSig: { fontSize: 12.5, color: theme.colors.inkSecondary, lineHeight: 18 },
  tagRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  tag: { backgroundColor: theme.colors.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  tagText: { fontSize: 11, color: theme.colors.inkSecondary },
  poiFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  distInfo: { flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 },
  distText: { fontSize: 12, fontWeight: '600', color: theme.colors.inkSecondary },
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
  floatingBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 12,
    backgroundColor: theme.colors.ink,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  floatingTitle: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  floatingSub: { color: '#A8A29E', fontSize: 11, marginTop: 1 },
  floatingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius.pill,
  },
  floatingBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  loadMoreFooter: { paddingVertical: 14, alignItems: 'center' },
  loadMoreRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  loadMoreText: { fontSize: 12.5, color: theme.colors.inkMuted },
  loadMoreBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  loadMoreBtnText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.accent },
  loadMoreEnd: { fontSize: 12, color: theme.colors.inkMuted },
});
