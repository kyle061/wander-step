import React from 'react';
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
import { IntensityMode, LocationInfo, Poi, RoutePlan } from '../types';
import { theme } from '../theme';
import { RouteMapCard, openAmapNavigation } from '../components/RouteMapCard';

interface Props {
  location: LocationInfo;
  intensity: IntensityMode;
  userPreference: string;
  selectedPoiCount: number;
  plan: RoutePlan | null;
  generating: boolean;
  error: string | null;
  completedStopIds: string[];
  currentSteps: number;
  onChangeIntensity: (mode: IntensityMode) => void;
  onChangePreference: (val: string) => void;
  onGeneratePlan: () => void;
  onToggleStopCompleted: (stopId: string) => void;
  onOpenDetail: (poi: Poi) => void;
}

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
  intensity,
  userPreference,
  selectedPoiCount,
  plan,
  generating,
  error,
  completedStopIds,
  currentSteps,
  onChangeIntensity,
  onChangePreference,
  onGeneratePlan,
  onToggleStopCompleted,
  onOpenDetail,
}: Props) {
  const remainingSteps = plan
    ? Math.max(0, plan.metrics.totalEstimatedSteps - currentSteps)
    : 0;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      {/* Intensity Selector */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>选择您的出行强度</Text>
        <Text style={styles.sectionSub}>
          系统将结合高德步行距离与 AI 规划，按您偏好的节奏编排「必吃榜 + 景点」顺路行程。
        </Text>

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
          placeholder="补充需求（可选）：如「不吃太辣、下午想喝茶拍照、带老人」"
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

            <Text style={styles.planTitle}>{plan.title}</Text>
            <Text style={styles.planSummary}>{plan.summary}</Text>

            <View style={styles.metricsRow}>
              <View style={styles.metricItem}>
                <Text style={styles.metricValue}>{plan.metrics.totalEstimatedSteps.toLocaleString()}</Text>
                <Text style={styles.metricLabel}>预计总步数</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricItem}>
                <Text style={[styles.metricValue, { color: theme.colors.accent }]}>
                  {remainingSteps.toLocaleString()}
                </Text>
                <Text style={styles.metricLabel}>当前还需约走</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricItem}>
                <Text style={styles.metricValue}>{plan.metrics.totalWalkKm} km</Text>
                <Text style={styles.metricLabel}>纯点间步行</Text>
              </View>
            </View>

            <View style={styles.adviceBox}>
              <Ionicons name="bulb-outline" size={15} color={theme.colors.accent} />
              <Text style={styles.adviceText}>{plan.paceAdvice}</Text>
            </View>
          </View>

          <RouteMapCard origin={{ lat: location.lat, lng: location.lng }} stops={plan.stops} />

          {/* Timeline Stops */}
          <View style={styles.timeline}>
            {plan.stops.map((stop) => {
              const done = completedStopIds.includes(stop.id);
              const isFood = stop.category === 'food';
              return (
                <View key={stop.id} style={styles.stopBlock}>
                  {/* Walking / Subway Transit Connector */}
                  <View style={styles.walkRow}>
                    <View style={[styles.walkLine, stop.needsSubway && styles.subwayLine]} />
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={[styles.walkChip, stop.needsSubway && styles.subwayChip]}>
                        <Ionicons
                          name={stop.needsSubway ? 'train-outline' : 'footsteps-outline'}
                          size={13}
                          color={stop.needsSubway ? theme.colors.blue : theme.colors.accent}
                        />
                        <Text style={[styles.walkChipText, stop.needsSubway && styles.subwayChipText]}>
                          {stop.transitLabel ||
                            `步行 ${stop.walkFromPrevMeters}m · ${stop.walkFromPrevMinutes} 分钟 · 约 ${stop.walkFromPrevSteps.toLocaleString()} 步`}
                        </Text>
                      </View>
                      {stop.transitAdvice ? (
                        <Text style={styles.transitAdviceText}>
                          {stop.needsSubway ? '🚇 懒人乘车建议：' : '🚶 '}
                          {stop.transitAdvice}
                        </Text>
                      ) : null}
                    </View>
                  </View>

                  <Pressable
                    onPress={() => onOpenDetail(stop)}
                    style={[styles.stopCard, done && styles.stopCardDone]}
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
                          {done ? '已打卡' : '打卡'}
                        </Text>
                      </Pressable>
                    </View>

                    <Text style={styles.highlightText}>✨ {stop.highlight}</Text>
                    <Text style={styles.tipText}>💡 {stop.tip}</Text>

                    <View style={styles.stopBottom}>
                      <Text style={styles.segSteps}>
                        本段约 {stop.segmentTotalSteps.toLocaleString()} 步 · 点击查看详情
                      </Text>
                      <Pressable
                        style={styles.navLink}
                        onPress={(e) => {
                          e.stopPropagation();
                          openAmapNavigation(stop.lat, stop.lng, stop.name, stop.transitMode || 'walk');
                        }}
                      >
                        <Ionicons name="navigate-outline" size={13} color={theme.colors.accent} />
                        <Text style={styles.navLinkText}>
                          {stop.needsSubway ? '高德地铁/打车' : '高德步行导航'}
                        </Text>
                      </Pressable>
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </>
      ) : (
        <View style={styles.emptyBox}>
          <Ionicons name="map-outline" size={36} color={theme.colors.inkMuted} />
          <Text style={styles.emptyTitle}>尚未生成路线</Text>
          <Text style={styles.emptySub}>在上方挑选您喜欢的出行强度，点击按钮即可规划今日吃玩路线与步数预算。</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { padding: 16, paddingBottom: 40, gap: 14 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 12,
  },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: theme.colors.ink },
  sectionSub: { fontSize: 12.5, color: theme.colors.inkMuted, lineHeight: 18 },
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
  planTitle: { fontSize: 19, fontWeight: '800', color: theme.colors.ink },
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
  timeline: { gap: 4 },
  stopBlock: { gap: 4 },
  walkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingLeft: 14, paddingVertical: 6 },
  walkLine: { width: 2.5, minHeight: 28, backgroundColor: theme.colors.accent, borderRadius: 2, marginTop: 2 },
  subwayLine: { backgroundColor: theme.colors.blue },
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
});
