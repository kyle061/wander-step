import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { RoutePlan } from '../types';
import { theme } from '../theme';
import { StepRingCard } from '../components/StepRingCard';

interface Props {
  currentSteps: number;
  sensorAvailable: boolean;
  sensorStatus: string;
  strideCm: number;
  plan: RoutePlan | null;
  completedStopIds: string[];
  onAddSimulatedSteps: (delta: number) => void;
  onResetSimulatedSteps: () => void;
  onSyncSteps: () => Promise<void>;
}

export function StepsScreen({
  currentSteps,
  sensorAvailable,
  sensorStatus,
  strideCm,
  plan,
  completedStopIds,
  onAddSimulatedSteps,
  onResetSimulatedSteps,
  onSyncSteps,
}: Props) {
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const plannedSteps = plan?.metrics.totalEstimatedSteps || 0;
  const remainingStops = (plan?.stops || []).filter((s) => !completedStopIds.includes(s.id));
  const remainingStopsSteps = remainingStops.reduce((acc, s) => acc + s.segmentTotalSteps, 0);

  async function handleSync() {
    setSyncMsg('正在同步至后台...');
    try {
      await onSyncSteps();
      setSyncMsg('已同步今日步数记录到服务端');
    } catch (err: any) {
      setSyncMsg(`同步失败：${err?.message || '请检查后端连接'}`);
    }
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <StepRingCard
        currentSteps={currentSteps}
        plannedSteps={plannedSteps}
        strideCm={strideCm}
        intensityLabel={plan?.intensityLabel}
      />

      {/* Sensor Status & Quick Simulator */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            <Ionicons
              name={sensorAvailable ? 'hardware-chip-outline' : 'walk-outline'}
              size={18}
              color={theme.colors.accent}
            />
            <Text style={styles.cardTitle}>步数采集来源</Text>
          </View>
          <View style={[styles.badge, sensorAvailable ? styles.badgeOk : styles.badgeWarn]}>
            <Text style={[styles.badgeText, sensorAvailable ? styles.badgeOkText : styles.badgeWarnText]}>
              {sensorAvailable ? '硬件计步器' : '模拟/手动校准'}
            </Text>
          </View>
        </View>

        <Text style={styles.desc}>{sensorStatus}</Text>
        <Text style={styles.desc}>当前步幅校准：{strideCm} 厘米/步（可在「设置」页微调）</Text>

        <View style={styles.simRow}>
          <Pressable style={styles.simBtn} onPress={() => onAddSimulatedSteps(500)}>
            <Text style={styles.simBtnText}>+500 步</Text>
          </Pressable>
          <Pressable style={styles.simBtn} onPress={() => onAddSimulatedSteps(2000)}>
            <Text style={styles.simBtnText}>+2,000 步</Text>
          </Pressable>
          <Pressable style={styles.simBtnMuted} onPress={onResetSimulatedSteps}>
            <Text style={styles.simBtnMutedText}>重置模拟</Text>
          </Pressable>
        </View>

        <Pressable style={styles.syncBtn} onPress={handleSync}>
          <Ionicons name="cloud-upload-outline" size={16} color="#fff" />
          <Text style={styles.syncBtnText}>同步今日步数到服务端</Text>
        </Pressable>
        {syncMsg ? <Text style={styles.syncMsg}>{syncMsg}</Text> : null}
      </View>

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
          <Text style={styles.desc}>请先在「路线规划」页生成一条行程，这里将展示每一站还需走多少步。</Text>
        )}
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
  badge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: theme.radius.pill },
  badgeOk: { backgroundColor: theme.colors.spotSoft },
  badgeWarn: { backgroundColor: theme.colors.foodSoft },
  badgeText: { fontSize: 11, fontWeight: '700' },
  badgeOkText: { color: theme.colors.spot },
  badgeWarnText: { color: theme.colors.food },
  simRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  simBtn: {
    flex: 1,
    backgroundColor: theme.colors.accentSoft,
    paddingVertical: 9,
    borderRadius: theme.radius.sm,
    alignItems: 'center',
  },
  simBtnText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.accent },
  simBtnMuted: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius.sm,
    backgroundColor: theme.colors.surfaceMuted,
    alignItems: 'center',
  },
  simBtnMutedText: { fontSize: 12.5, fontWeight: '600', color: theme.colors.inkSecondary },
  syncBtn: {
    backgroundColor: theme.colors.ink,
    borderRadius: theme.radius.md,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  syncBtnText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },
  syncMsg: { fontSize: 12, color: theme.colors.spot, textAlign: 'center' },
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
});
