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
}

const SCREEN_WIDTH = Dimensions.get('window').width;

export function PoiDetailModal({
  poi,
  city,
  isSelected,
  visitedRecord,
  onClose,
  onToggleSelect,
  onToggleVisited,
}: Props) {
  const [detail, setDetail] = useState<PoiRichDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);

  useEffect(() => {
    let active = true;
    if (!poi) {
      setDetail(null);
      setPhotoIndex(0);
      return;
    }

    setLoading(true);
    setDetail(null);
    setPhotoIndex(0);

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

            {/* Step Estimate Banner */}
            <View style={styles.stepBanner}>
              <Ionicons name="footsteps" size={16} color={theme.colors.accent} />
              <Text style={styles.stepBannerText}>
                步行前往预计{' '}
                <Text style={{ fontWeight: '800', color: theme.colors.accent }}>
                  {poi.estimatedWalkSteps.toLocaleString()} 步
                </Text>
                （约 {Math.max(2, Math.round((poi.distanceMeters * 1.25) / 75))} 分钟）
              </Text>
            </View>

            {/* Tags */}
            <View style={styles.tagRow}>
              {poi.tags.map((t) => (
                <View key={t} style={styles.tag}>
                  <Text style={styles.tagText}>{t}</Text>
                </View>
              ))}
              {detail?.baikeMatched ? (
                <View style={[styles.tag, { backgroundColor: theme.colors.spotSoft }]}>
                  <Text style={[styles.tagText, { color: theme.colors.spot }]}>百科已收录</Text>
                </View>
              ) : null}
              {detail?.aiEnhanced ? (
                <View style={[styles.tag, { backgroundColor: theme.colors.accentSoft }]}>
                  <Text style={[styles.tagText, { color: theme.colors.accent }]}>AI 精选攻略</Text>
                </View>
              ) : null}
            </View>

            {/* In-App Rich Intro & Highlights */}
            {loading ? (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
                <Text style={styles.loadingText}>正在 App 内加载详细介绍与实景攻略...</Text>
              </View>
            ) : (
              <>
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionHeading}>{isFood ? '门店与风味简介' : '景区与地标简介'}</Text>
                  <Text style={styles.introText}>
                    {detail?.intro || poi.signature || `${poi.name}位于${poi.address}。`}
                  </Text>
                </View>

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

            {/* Clean In-App Primary Actions */}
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
    maxHeight: '90%',
    overflow: 'hidden',
  },
  mediaWrap: { position: 'relative', height: 230, backgroundColor: theme.colors.surfaceMuted },
  carousel: { width: '100%', height: 230 },
  heroImg: { width: SCREEN_WIDTH, height: 230 },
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
  content: { padding: 18, paddingBottom: 34, gap: 13 },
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
  stepBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius.sm,
  },
  stepBannerText: { flex: 1, fontSize: 12.5, color: theme.colors.ink, lineHeight: 18 },
  tagRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  tag: { backgroundColor: theme.colors.bg, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7 },
  tagText: { fontSize: 11.5, color: theme.colors.inkSecondary, fontWeight: '600' },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 20,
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
  introText: { fontSize: 13, color: theme.colors.inkSecondary, lineHeight: 20 },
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
