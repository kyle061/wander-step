import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActiveRouteSession, PlanStop } from '../types';
import { theme } from '../theme';
import { openAmapNavigation } from './RouteMapCard';

interface Props {
  session: ActiveRouteSession;
  nextStop: PlanStop | null;
  distanceToNextMeters: number | null;
  currentSteps: number;
  onPressOpenPlanner: () => void;
  onStopRoute: () => void;
}

function formatDistance(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '定位中';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.max(1, Math.round(meters))}m`;
}

export function ActiveRouteBanner({
  session,
  nextStop,
  distanceToNextMeters,
  currentSteps,
  onPressOpenPlanner,
  onStopRoute,
}: Props) {
  const totalStops = session.plan.stops.length;
  const completedCount = session.completedStopIds.length;
  const modeLabel =
    session.liveMode === 'dynamic_island' ? '灵动岛同步中' : '后台挂起中';

  return (
    <Pressable style={styles.wrap} onPress={onPressOpenPlanner}>
      <View style={styles.left}>
        <View style={styles.statusRow}>
          <View style={styles.liveDot} />
          <Text style={styles.modeText}>{modeLabel}</Text>
          <Text style={styles.sep}>·</Text>
          <Text style={styles.progressText}>
            已打卡 {completedCount}/{totalStops}
          </Text>
          <Text style={styles.sep}>·</Text>
          <Text style={styles.stepsText}>{currentSteps.toLocaleString()} 步</Text>
        </View>

        <Text style={styles.nextLine} numberOfLines={1}>
          {nextStop
            ? `下一站：${nextStop.name}（距 ${formatDistance(distanceToNextMeters)} · 到达自动打卡）`
            : `🎉 ${session.plan.title} 已全部打卡完成`}
        </Text>
      </View>

      <View style={styles.actions}>
        {nextStop ? (
          <Pressable
            style={styles.navBtn}
            onPress={(e) => {
              e.stopPropagation();
              openAmapNavigation(
                nextStop.lat,
                nextStop.lng,
                nextStop.name,
                nextStop.transitMode || 'walk'
              );
            }}
          >
            <Ionicons name="navigate" size={14} color="#fff" />
          </Pressable>
        ) : null}
        <Pressable
          style={styles.stopBtn}
          onPress={(e) => {
            e.stopPropagation();
            onStopRoute();
          }}
        >
          <Text style={styles.stopBtnText}>结束</Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginHorizontal: 12,
    marginBottom: 8,
    backgroundColor: theme.colors.ink,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  left: { flex: 1, gap: 3 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  modeText: { fontSize: 11, fontWeight: '700', color: '#86EFAC' },
  sep: { fontSize: 11, color: '#78716C' },
  progressText: { fontSize: 11, fontWeight: '700', color: '#F5F5F4' },
  stepsText: { fontSize: 11, fontWeight: '600', color: '#D6D3D1' },
  nextLine: { fontSize: 12.5, fontWeight: '700', color: '#fff' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  stopBtnText: { fontSize: 11.5, fontWeight: '700', color: '#FCA5A5' },
});
