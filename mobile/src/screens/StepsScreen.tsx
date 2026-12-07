import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DailyStepRecord, RoutePlan, VisitedSpot } from '../types';
import { theme } from '../theme';
import { StepRingCard } from '../components/StepRingCard';
import { formatVisitDateShort } from '../services/cloudSyncService';

interface Props {
  currentSteps: number;
  strideCm: number;
  plan: RoutePlan | null;
  completedStopIds: string[];
  visitedSpots: VisitedSpot[];
  dailyStepsHistory: DailyStepRecord[];
  lastSyncedAt: string | null;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return '等待空闲或凌晨自动上传';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '已自动同步至云端';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `上次自动同步：${mm}-${dd} ${hh}:${min}`;
}

export function StepsScreen({
  currentSteps,
  strideCm,
  plan,
  completedStopIds,
  visitedSpots,
  dailyStepsHistory,
  lastSyncedAt,
}: Props) {
  const plannedSteps = plan?.metrics.totalEstimatedSteps || 0;
  const remainingStops = (plan?.stops || []).filter((s) => !completedStopIds.includes(s.id));
  const remainingStopsSteps = remainingStops.reduce((acc, s) => acc + s.segmentTotalSteps, 0);

  const visitedCityCount = useMemo(() => {
    const cities = new Set(visitedSpots.map((v) => v.city).filter(Boolean));
    return cities.size;
  }, [visitedSpots]);

  const recentDays = useMemo(() => dailyStepsHistory.slice(0, 7), [dailyStepsHistory]);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <StepRingCard
        currentSteps={currentSteps}
        plannedSteps={plannedSteps}
        strideCm={strideCm}
        intensityLabel={plan?.intensityLabel}
      />

      {/* Remaining Stops Breakdown */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>未打卡站点步数明细</Text>
        {plan ? (
          remainingStops.length > 0 ? (
            <>
              <Text style={styles.desc}>
                剩余 {remainingStops.length} 站，按路线顺次完成预计还需步行约{' '}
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
                        路程 {s.walkFromPrevSteps.toLocaleString()} 步 + 馆内/街区游览 {s.venueExploreSteps.toLocaleString()} 步
                      </Text>
                    </View>
                    <Text style={styles.stopTotal}>{s.segmentTotalSteps.toLocaleString()} 步</Text>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <Text style={styles.desc}>当前规划的所有站点均已打卡完成！</Text>
          )
        ) : (
          <Text style={styles.desc}>请先在「AI 规划」页生成一条行程，这里将展示每一站还需走多少步。</Text>
        )}
      </View>

      {/* Visited Footprints History */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            <Ionicons name="footsteps-outline" size={17} color={theme.colors.spot} />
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
            {visitedSpots.slice(0, 12).map((spot) => (
              <View key={spot.key} style={styles.visitRow}>
                <View
                  style={[
                    styles.visitIcon,
                    { backgroundColor: spot.category === 'food' ? theme.colors.foodSoft : theme.colors.spotSoft },
                  ]}
                >
                  <Ionicons
                    name={spot.category === 'food' ? 'restaurant-outline' : 'checkmark-done-outline'}
                    size={15}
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
                        <Text style={styles.autoTagText}>自动打卡</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.visitMeta} numberOfLines={1}>
                    {spot.city} · {formatVisitDateShort(spot.lastVisitedAt)}
                    {spot.visitCount > 1 ? ` · 共去过 ${spot.visitCount} 次` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.desc}>
            打卡过的景点与美食会自动保存到云端，下次搜索或再次来到该城市时会自动提示「已去过」。
          </Text>
        )}
      </View>

      {/* Recent Daily Step History */}
      {recentDays.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>近期云端步数记录</Text>
          <View style={styles.dayList}>
            {recentDays.map((item) => (
              <View key={item.date} style={styles.dayRow}>
                <Text style={styles.dayDate}>{item.date}</Text>
                <Text style={styles.daySteps}>{item.steps.toLocaleString()} 步</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.syncFooter}>
        <Ionicons name="cloud-done-outline" size={14} color={theme.colors.inkMuted} />
        <Text style={styles.syncFooterText}>
          数据已自动同步至云端（每日凌晨与空闲时段自动上传）· {formatSyncTime(lastSyncedAt)}
        </Text>
      </View>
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
    gap: 10,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: theme.colors.ink },
  desc: { fontSize: 12.5, color: theme.colors.inkSecondary, lineHeight: 18 },
  countPill: {
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  countPillText: { fontSize: 11, fontWeight: '700', color: theme.colors.spot },
  stopList: { gap: 10, marginTop: 4 },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.colors.bg,
    padding: 10,
    borderRadius: theme.radius.sm,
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
  visitList: { gap: 8 },
  visitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: theme.colors.bg,
    padding: 10,
    borderRadius: theme.radius.sm,
  },
  visitIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  visitTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  visitName: { fontSize: 13.5, fontWeight: '700', color: theme.colors.ink, flexShrink: 1 },
  autoTag: {
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  autoTagText: { fontSize: 10, fontWeight: '700', color: theme.colors.spot },
  visitMeta: { fontSize: 11.5, color: theme.colors.inkMuted, marginTop: 2 },
  dayList: { gap: 6 },
  dayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: theme.colors.bg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.radius.sm,
  },
  dayDate: { fontSize: 12.5, fontWeight: '600', color: theme.colors.inkSecondary },
  daySteps: { fontSize: 13, fontWeight: '800', color: theme.colors.ink },
  syncFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  syncFooterText: {
    fontSize: 11,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    flexShrink: 1,
  },
});
