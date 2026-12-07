import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';

interface Props {
  currentSteps: number;
  plannedSteps: number;
  strideCm: number;
  activeMinutes?: number;
  intensityLabel?: string;
}

export function StepRingCard({ currentSteps, plannedSteps, strideCm, activeMinutes, intensityLabel }: Props) {
  const effectiveGoal = plannedSteps > 0 ? plannedSteps : 10000; // WeChat / Apple Watch 10,000 daily goal fallback
  const remainingSteps = Math.max(0, effectiveGoal - currentSteps);
  const progress = Math.min(1, currentSteps / effectiveGoal);
  const pct = Math.round(progress * 100);
  const remainingKm = ((remainingSteps * (strideCm / 100)) / 1000).toFixed(2);
  const walkedKm = ((currentSteps * (strideCm / 100)) / 1000).toFixed(2);
  const calories = Math.round(currentSteps * 0.042);
  const mins = activeMinutes ?? Math.round(currentSteps / 100);

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View>
          <Text style={styles.kicker}>今日步数与行程估算</Text>
          <Text style={styles.bigNumber}>
            {currentSteps.toLocaleString()}
            <Text style={styles.unit}> 步</Text>
          </Text>
        </View>
        {intensityLabel ? (
          <View style={styles.badge}>
            <Ionicons name="flame-outline" size={14} color={theme.colors.accent} />
            <Text style={styles.badgeText}>{intensityLabel}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${Math.max(4, pct)}%` }]} />
      </View>

      <View style={styles.progressRow}>
        <Text style={styles.progressText}>
          {remainingSteps > 0
            ? `${plannedSteps > 0 ? '当前路线' : '今日微信/Watch 10,000步目标'}还需约走 ${remainingSteps.toLocaleString()} 步（约 ${remainingKm} km）`
            : '太棒了！今日步数目标已全部达成'}
        </Text>
        <Text style={styles.pctText}>{pct}%</Text>
      </View>

      <View style={styles.statsGrid}>
        <View style={styles.statBox}>
          <Text style={styles.statLabel}>{plannedSteps > 0 ? '路线总步数' : '每日目标'}</Text>
          <Text style={styles.statValue}>{effectiveGoal.toLocaleString()} 步</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statLabel}>步行里程</Text>
          <Text style={styles.statValue}>{walkedKm} km</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statLabel}>活跃时长</Text>
          <Text style={styles.statValue}>{mins} 分钟</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={styles.statLabel}>活动热量</Text>
          <Text style={styles.statValue}>{calories} kcal</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  kicker: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.inkMuted,
  },
  bigNumber: {
    fontSize: 32,
    fontWeight: '800',
    color: theme.colors.ink,
    marginTop: 2,
  },
  unit: {
    fontSize: 15,
    fontWeight: '600',
    color: theme.colors.inkSecondary,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.accent,
  },
  barTrack: {
    height: 10,
    backgroundColor: theme.colors.surfaceMuted,
    borderRadius: 999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: theme.colors.accent,
    borderRadius: 999,
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  progressText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: theme.colors.inkSecondary,
  },
  pctText: {
    fontSize: 13,
    fontWeight: '800',
    color: theme.colors.accent,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  statBox: {
    flex: 1,
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.sm,
    padding: 10,
  },
  statLabel: {
    fontSize: 11,
    color: theme.colors.inkMuted,
  },
  statValue: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.ink,
    marginTop: 3,
  },
});
