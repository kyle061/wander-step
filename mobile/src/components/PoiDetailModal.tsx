import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Poi, VisitedSpot } from '../types';
import { fetchPoiDetail, PoiRichDetail } from '../services/api';
import { formatVisitDateShort } from '../services/cloudSyncService';
import { theme } from '../theme';
import { openAmapNavigation } from './RouteMapCard';

interface Props {
  poi: Poi | null;
  city: string;
  isSelected: boolean;
  visitedRecord: VisitedSpot | null;
  onClose: () => void;
  onToggleSelect: (id: string) => void;
  onToggleVisited: (poi: Poi) => void;
  onSelectNearbyPoi?: (poi: Poi) => void;
}

type DetailTabKey = 'intro' | 'myths' | 'nearby';

const SCREEN_WIDTH = Dimensions.get('window').width;

function formatHeat(n: number) {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function PoiDetailModal({
  poi,
  city,
  isSelected,
  visitedRecord,
  onClose,
  onToggleSelect,
  onToggleVisited,
  onSelectNearbyPoi,
}: Props) {
  const [detail, setDetail] = useState<PoiRichDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<DetailTabKey>('intro');

  useEffect(() => {
    let active = true;
    if (!poi) {
      setDetail(null);
      setPhotoIndex(0);
      setActiveTab('intro');
      return;
    }

    setLoading(true);
    setDetail(null);
    setPhotoIndex(0);
    setActiveTab('intro');

    fetchPoiDetail(poi, city)
      .then((res) => {
        if (active) setDetail(res.detail);
      })
      .catch(() => {
        // Keep base POI fields if offline
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [poi, city]);

  if (!poi) return null;

  const isFood = poi.category === 'food';
  const photos =
    detail?.photos && detail.photos.length > 0
      ? detail.photos
      : poi.photos && poi.photos.length > 0
        ? poi.photos
        : poi.imageUrl
          ? [poi.imageUrl]
          : [];

  const myths = detail?.myths?.stories || [];
  const hasMyths = myths.length > 0;
  const nearbyAttractions = detail?.nearbyAttractions || [];
  const nearbyScenicAreas = detail?.nearbyScenicAreas || [];
  const totalNearby = nearbyAttractions.length + nearbyScenicAreas.length;
  const popularity = detail?.popularity || poi.popularity;

  return (
    <Modal visible={Boolean(poi)} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          {/* Top Swipeable Photo Gallery */}
          <View style={styles.mediaWrap}>
            {photos.length > 0 ? (
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                  setPhotoIndex(idx);
                }}
                style={styles.carousel}
              >
                {photos.map((uri, idx) => (
                  <Image
                    key={`${uri}-${idx}`}
                    source={{ uri }}
                    style={styles.heroImg}
                    resizeMode="cover"
                  />
                ))}
              </ScrollView>
            ) : (
              <View style={[styles.heroImg, styles.heroPlaceholder]}>
                <Ionicons name={isFood ? 'restaurant' : 'compass'} size={42} color={theme.colors.inkMuted} />
              </View>
            )}

            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color="#fff" />
            </Pressable>

            <View style={[styles.badgeFloat, isFood ? styles.foodBadge : styles.spotBadge]}>
              <Text style={styles.badgeFloatText}>{poi.badge}</Text>
            </View>

            {photos.length > 1 ? (
              <View style={styles.counterFloat}>
                <Text style={styles.counterText}>
                  {photoIndex + 1} / {photos.length}
                </Text>
              </View>
            ) : null}
          </View>

          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {/* Title & Rating */}
            <Text style={styles.title}>{poi.name}</Text>

            {visitedRecord ? (
              <View style={styles.visitedBanner}>
                <Ionicons name="checkmark-circle" size={16} color={theme.colors.spot} />
                <Text style={styles.visitedBannerText}>
                  你已去过这里 · {formatVisitDateShort(visitedRecord.lastVisitedAt)}
                  {visitedRecord.visitCount > 1 ? `（共去过 ${visitedRecord.visitCount} 次）` : ''}
                  {visitedRecord.source === 'auto' ? ' · 到达自动打卡' : ''}
                </Text>
              </View>
            ) : null}

            <View style={styles.metaRow}>
              <View style={styles.ratingChip}>
                <Ionicons name="star" size={14} color="#F59E0B" />
                <Text style={styles.ratingText}>{poi.rating.toFixed(1)} 分</Text>
              </View>
              <Text style={styles.metaText}>
                {poi.avgPrice > 0 ? `人均 ¥${poi.avgPrice}` : '免费 / 按需消费'}
              </Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.metaText}>
                距当前 {poi.distanceMeters >= 1000 ? `${(poi.distanceMeters / 1000).toFixed(1)}km` : `${poi.distanceMeters}m`}
              </Text>
            </View>

            {/* Multi-Platform Aggregated Popularity Breakdown (Local DB + AMap + Dianping) */}
            {popularity ? (
              <View style={styles.popCard}>
                <View style={styles.popHeader}>
                  <Ionicons name="flame" size={15} color="#EA580C" />
                  <Text style={styles.popTitle}>全网人气汇总 · 总热度 {formatHeat(popularity.totalHeat)}</Text>
                </View>
                <View style={styles.popGrid}>
                  <View style={styles.popCell}>
                    <Text style={styles.popCellVal}>{popularity.localCompletions} 次</Text>
                    <Text style={styles.popCellLbl}>本站完成</Text>
                  </View>
                  <View style={styles.popDivider} />
                  <View style={styles.popCell}>
                    <Text style={styles.popCellVal}>{formatHeat(popularity.amapHeat)}</Text>
                    <Text style={styles.popCellLbl}>高德人气</Text>
                  </View>
                  <View style={styles.popDivider} />
                  <View style={styles.popCell}>
                    <Text style={styles.popCellVal}>{formatHeat(popularity.dianpingHeat)}</Text>
                    <Text style={styles.popCellLbl}>大众点评</Text>
                  </View>
                </View>
              </View>
            ) : null}

            {/* Dedicated Section Tabs: Intro | Myths & Legends | Nearby Attractions & Scenic Areas */}
            <View style={styles.tabStrip}>
              <Pressable
                style={[styles.detailTab, activeTab === 'intro' && styles.detailTabActive]}
                onPress={() => setActiveTab('intro')}
              >
                <Ionicons
                  name="document-text-outline"
                  size={14}
                  color={activeTab === 'intro' ? '#fff' : theme.colors.inkSecondary}
                />
                <Text style={[styles.detailTabText, activeTab === 'intro' && styles.detailTabTextActive]}>
                  景点详情
                </Text>
              </Pressable>

              {hasMyths || !isFood ? (
                <Pressable
                  style={[
                    styles.detailTab,
                    activeTab === 'myths' && styles.detailTabMythActive,
                  ]}
                  onPress={() => setActiveTab('myths')}
                >
                  <Ionicons
                    name="sparkles"
                    size={13}
                    color={activeTab === 'myths' ? '#fff' : '#B45309'}
                  />
                  <Text style={[styles.detailTabText, activeTab === 'myths' && styles.detailTabTextActive]}>
                    神话故事{hasMyths ? ` (${myths.length})` : ''}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                style={[styles.detailTab, activeTab === 'nearby' && styles.detailTabActive]}
                onPress={() => setActiveTab('nearby')}
              >
                <Ionicons
                  name="map-outline"
                  size={14}
                  color={activeTab === 'nearby' ? '#fff' : theme.colors.inkSecondary}
                />
                <Text style={[styles.detailTabText, activeTab === 'nearby' && styles.detailTabTextActive]}>
                  附近景区{totalNearby > 0 ? ` (${totalNearby})` : ''}
                </Text>
              </Pressable>
            </View>

            {loading ? (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
                <Text style={styles.loadingText}>正在加载景点详细介绍、神话传说与附近景区...</Text>
              </View>
            ) : activeTab === 'intro' ? (
              <>
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>{isFood ? '门店与风味简介' : '景点与文化详细介绍'}</Text>
                  <Text style={styles.introText}>
                    {detail?.intro || poi.signature || `${poi.name}位于${poi.address}。`}
                  </Text>
                </View>

                {hasMyths ? (
                  <Pressable style={styles.mythTeaserBanner} onPress={() => setActiveTab('myths')}>
                    <View style={styles.mythTeaserIcon}>
                      <Ionicons name="book" size={16} color="#B45309" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.mythTeaserTitle}>
                        收录 {myths.length} 个中国神话与传说故事：{myths[0].title}
                      </Text>
                      <Text style={styles.mythTeaserSub}>点击切换「神话故事」分栏阅读完整传说</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color="#B45309" />
                  </Pressable>
                ) : null}

                {detail?.highlights && detail.highlights.length > 0 ? (
                  <View style={styles.sectionCard}>
                    <Text style={styles.sectionHeading}>{isFood ? '必吃招牌与亮点' : '必玩看点与推荐'}</Text>
                    <View style={styles.bulletList}>
                      {detail.highlights.map((item, idx) => (
                        <View key={idx} style={styles.bulletRow}>
                          <View style={styles.bulletDot} />
                          <Text style={styles.bulletText}>{item}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {detail ? (
                  <View style={styles.sectionCard}>
                    <Text style={styles.sectionHeading}>实用攻略与贴士</Text>
                    <View style={styles.infoLine}>
                      <Ionicons name="time-outline" size={15} color={theme.colors.accent} />
                      <Text style={styles.infoText}>推荐时段：{detail.bestTime}</Text>
                    </View>
                    <View style={styles.infoLine}>
                      <Ionicons name="bulb-outline" size={15} color={theme.colors.food} />
                      <Text style={styles.infoText}>{detail.tips}</Text>
                    </View>
                  </View>
                ) : null}
              </>
            ) : activeTab === 'myths' ? (
              <View style={styles.mythsWrap}>
                {hasMyths ? (
                  myths.map((story, idx) => (
                    <View key={`${story.title}-${idx}`} style={styles.mythCard}>
                      <View style={styles.mythCardHeader}>
                        <View style={styles.mythNumBadge}>
                          <Text style={styles.mythNumText}>{idx + 1}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.mythTitle}>{story.title}</Text>
                          {story.era ? <Text style={styles.mythEra}>{story.era}</Text> : null}
                        </View>
                      </View>
                      {story.characters && story.characters.length > 0 ? (
                        <View style={styles.charRow}>
                          {story.characters.map((ch) => (
                            <View key={ch} style={styles.charChip}>
                              <Text style={styles.charChipText}>{ch}</Text>
                            </View>
                          ))}
                        </View>
                      ) : null}
                      <Text style={styles.mythSummary}>{story.summary}</Text>
                    </View>
                  ))
                ) : (
                  <View style={styles.emptySubBox}>
                    <Ionicons name="book-outline" size={26} color={theme.colors.inkMuted} />
                    <Text style={styles.emptySubTitle}>该地点暂无收录的传统神话或民间传说</Text>
                    <Text style={styles.emptySubText}>西湖、雷峰塔、灵隐寺、黄山、泰山、长城等中国名胜景区均已收录专属神话故事</Text>
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.nearbyWrap}>
                {/* Section 1: Nearby Attractions */}
                <View style={styles.sectionCard}>
                  <View style={styles.nearbyHeadingRow}>
                    <Ionicons name="compass" size={15} color={theme.colors.spot} />
                    <Text style={styles.sectionHeading}>附近景点（3km内）</Text>
                  </View>
                  {nearbyAttractions.length > 0 ? (
                    nearbyAttractions.map((item) => (
                      <Pressable
                        key={item.id}
                        style={styles.nearbyItem}
                        onPress={() => onSelectNearbyPoi?.(item)}
                      >
                        {item.imageUrl ? (
                          <Image source={{ uri: item.imageUrl }} style={styles.nearbyThumb} />
                        ) : (
                          <View style={[styles.nearbyThumb, styles.nearbyThumbPlaceholder]}>
                            <Ionicons name="compass-outline" size={18} color={theme.colors.spot} />
                          </View>
                        )}
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.nearbyName} numberOfLines={1}>{item.name}</Text>
                          <Text style={styles.nearbyMeta} numberOfLines={1}>
                            ⭐ {item.rating.toFixed(1)} · 距此 {item.distanceMeters >= 1000 ? `${(item.distanceMeters / 1000).toFixed(1)}km` : `${item.distanceMeters}m`}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
                      </Pressable>
                    ))
                  ) : (
                    <Text style={styles.nearbyEmptyText}>附近 3km 暂未检索到其他景点</Text>
                  )}
                </View>

                {/* Section 2: Nearby Scenic Areas */}
                <View style={styles.sectionCard}>
                  <View style={styles.nearbyHeadingRow}>
                    <Ionicons name="leaf" size={15} color={theme.colors.accent} />
                    <Text style={styles.sectionHeading}>附近景区（8km内）</Text>
                  </View>
                  {nearbyScenicAreas.length > 0 ? (
                    nearbyScenicAreas.map((item) => (
                      <Pressable
                        key={item.id}
                        style={styles.nearbyItem}
                        onPress={() => onSelectNearbyPoi?.(item)}
                      >
                        {item.imageUrl ? (
                          <Image source={{ uri: item.imageUrl }} style={styles.nearbyThumb} />
                        ) : (
                          <View style={[styles.nearbyThumb, styles.nearbyThumbPlaceholder]}>
                            <Ionicons name="leaf-outline" size={18} color={theme.colors.accent} />
                          </View>
                        )}
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.nearbyName} numberOfLines={1}>{item.name}</Text>
                          <Text style={styles.nearbyMeta} numberOfLines={1}>
                            ⭐ {item.rating.toFixed(1)} · 距此 {item.distanceMeters >= 1000 ? `${(item.distanceMeters / 1000).toFixed(1)}km` : `${item.distanceMeters}m`}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
                      </Pressable>
                    ))
                  ) : (
                    <Text style={styles.nearbyEmptyText}>附近 8km 暂未检索到其他大型景区</Text>
                  )}
                </View>
              </View>
            )}

            {/* Address & Phone */}
            <View style={styles.infoBox}>
              <View style={styles.infoLine}>
                <Ionicons name="location-outline" size={16} color={theme.colors.inkSecondary} />
                <Text style={styles.infoText}>{poi.address}</Text>
              </View>
              {poi.tel ? (
                <Pressable
                  style={styles.infoLine}
                  onPress={() => Linking.openURL(`tel:${poi.tel?.split(';')[0]}`)}
                >
                  <Ionicons name="call-outline" size={16} color={theme.colors.accent} />
                  <Text style={[styles.infoText, { color: theme.colors.accent }]}>{poi.tel}</Text>
                </Pressable>
              ) : null}
            </View>

            {/* Primary Actions */}
            <View style={styles.footerActions}>
              <Pressable
                style={[styles.visitedBtn, visitedRecord && styles.visitedBtnActive]}
                onPress={() => onToggleVisited(poi)}
              >
                <Ionicons
                  name={visitedRecord ? 'checkmark-done' : 'flag-outline'}
                  size={16}
                  color={visitedRecord ? '#fff' : theme.colors.spot}
                />
                <Text style={[styles.visitedBtnText, visitedRecord && styles.visitedBtnTextActive]}>
                  {visitedRecord ? '已去过' : '标记去过'}
                </Text>
              </Pressable>

              <Pressable
                style={[styles.planBtn, isSelected && styles.planBtnActive]}
                onPress={() => onToggleSelect(poi.id)}
              >
                <Ionicons
                  name={isSelected ? 'checkmark-circle' : 'add-circle-outline'}
                  size={17}
                  color={isSelected ? '#fff' : theme.colors.accent}
                />
                <Text style={[styles.planBtnText, isSelected && styles.planBtnTextActive]}>
                  {isSelected ? '已加入' : '加入行程'}
                </Text>
              </Pressable>

              <Pressable
                style={styles.amapBtn}
                onPress={() => openAmapNavigation(poi.lat, poi.lng, poi.name)}
              >
                <Ionicons name="navigate" size={16} color="#fff" />
                <Text style={styles.amapBtnText}>导航</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  mediaWrap: { position: 'relative', height: 220, backgroundColor: theme.colors.surfaceMuted },
  carousel: { width: '100%', height: 220 },
  heroImg: { width: SCREEN_WIDTH, height: 220 },
  heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeFloat: {
    position: 'absolute',
    bottom: 12,
    left: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  foodBadge: { backgroundColor: '#D97706' },
  spotBadge: { backgroundColor: '#1E7A4C' },
  badgeFloatText: { color: '#fff', fontSize: 11.5, fontWeight: '800' },
  counterFloat: {
    position: 'absolute',
    bottom: 12,
    right: 16,
    backgroundColor: 'rgba(0,0,0,0.58)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  counterText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  content: { padding: 18, paddingBottom: 34, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', color: theme.colors.ink },
  visitedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: theme.radius.sm,
  },
  visitedBannerText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: theme.colors.spot,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  ratingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  ratingText: { fontSize: 13, fontWeight: '800', color: '#B45309' },
  metaText: { fontSize: 13, color: theme.colors.inkSecondary, fontWeight: '600' },
  metaDot: { color: theme.colors.inkMuted },
  popCard: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: theme.radius.md,
    padding: 12,
    gap: 8,
  },
  popHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  popTitle: { fontSize: 12.5, fontWeight: '800', color: '#9A3412' },
  popGrid: { flexDirection: 'row', alignItems: 'center' },
  popCell: { flex: 1, alignItems: 'center', gap: 2 },
  popCellVal: { fontSize: 14, fontWeight: '800', color: theme.colors.ink },
  popCellLbl: { fontSize: 11, fontWeight: '600', color: '#C2410C' },
  popDivider: { width: 1, height: 24, backgroundColor: '#FED7AA' },
  tabStrip: {
    flexDirection: 'row',
    gap: 7,
    backgroundColor: theme.colors.bg,
    padding: 4,
    borderRadius: 14,
  },
  detailTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    borderRadius: 11,
  },
  detailTabActive: { backgroundColor: theme.colors.ink },
  detailTabMythActive: { backgroundColor: '#B45309' },
  detailTabText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.inkSecondary },
  detailTabTextActive: { color: '#fff' },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 24,
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
  },
  loadingText: { fontSize: 12.5, color: theme.colors.inkMuted },
  sectionCard: {
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    padding: 14,
    gap: 8,
  },
  sectionHeading: { fontSize: 14, fontWeight: '800', color: theme.colors.ink },
  introText: { fontSize: 13.5, color: theme.colors.inkSecondary, lineHeight: 21 },
  mythTeaserBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: theme.radius.md,
    padding: 12,
  },
  mythTeaserIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mythTeaserTitle: { fontSize: 13, fontWeight: '800', color: '#92400E' },
  mythTeaserSub: { fontSize: 11.5, color: '#B45309', marginTop: 2 },
  mythsWrap: { gap: 10 },
  mythCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: theme.radius.md,
    padding: 14,
    gap: 9,
  },
  mythCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  mythNumBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#B45309',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mythNumText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  mythTitle: { fontSize: 15, fontWeight: '800', color: '#78350F' },
  mythEra: { fontSize: 11.5, fontWeight: '600', color: '#B45309', marginTop: 1 },
  charRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  charChip: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  charChipText: { fontSize: 11.5, fontWeight: '700', color: '#92400E' },
  mythSummary: { fontSize: 13.5, color: '#451A03', lineHeight: 21 },
  emptySubBox: {
    alignItems: 'center',
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    padding: 24,
    gap: 6,
  },
  emptySubTitle: { fontSize: 13.5, fontWeight: '700', color: theme.colors.ink },
  emptySubText: { fontSize: 12, color: theme.colors.inkMuted, textAlign: 'center', lineHeight: 18 },
  nearbyWrap: { gap: 10 },
  nearbyHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nearbyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 9,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  nearbyThumb: { width: 46, height: 46, borderRadius: 10, backgroundColor: theme.colors.surfaceMuted },
  nearbyThumbPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  nearbyName: { fontSize: 13.5, fontWeight: '700', color: theme.colors.ink },
  nearbyMeta: { fontSize: 11.5, color: theme.colors.inkMuted },
  nearbyEmptyText: { fontSize: 12.5, color: theme.colors.inkMuted, paddingVertical: 4 },
  bulletList: { gap: 7 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.accent,
    marginTop: 7,
  },
  bulletText: { flex: 1, fontSize: 13, color: theme.colors.ink, lineHeight: 19 },
  infoBox: {
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    padding: 13,
    gap: 9,
  },
  infoLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  infoText: { flex: 1, fontSize: 13, color: theme.colors.inkSecondary, lineHeight: 19 },
  footerActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  visitedBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 12,
    paddingVertical: 13,
    borderRadius: theme.radius.md,
  },
  visitedBtnActive: { backgroundColor: theme.colors.spot },
  visitedBtnText: { color: theme.colors.spot, fontSize: 13, fontWeight: '700' },
  visitedBtnTextActive: { color: '#fff' },
  amapBtn: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: theme.colors.ink,
    paddingVertical: 13,
    borderRadius: theme.radius.md,
  },
  amapBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  planBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: theme.colors.accentSoft,
    paddingVertical: 13,
    borderRadius: theme.radius.md,
  },
  planBtnActive: { backgroundColor: theme.colors.accent },
  planBtnText: { color: theme.colors.accent, fontSize: 13.5, fontWeight: '700' },
  planBtnTextActive: { color: '#fff' },
});
