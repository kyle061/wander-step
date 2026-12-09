import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { PlanStop } from '../types';
import { theme } from '../theme';

interface Props {
  stops: PlanStop[];
  completedStopIds: string[];
  distanceToNextMeters?: number | null;
  isActive: boolean;
  onPressStop?: (stop: PlanStop) => void;
}

/**
 * Cyber-tech segmented route progress track:
 * - Renders exact N segments for N planned destinations
 * - Flowing neon tech light lines & circuit accents
 * - Cute animated personal cartoon traveler avatar positioned at current journey progress
 */
export function RouteProgressTrack({
  stops,
  completedStopIds,
  distanceToNextMeters,
  isActive,
  onPressStop,
}: Props) {
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const bounceAnim = useRef(new Animated.Value(0)).current;
  const swayAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const flow = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: 2100,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const bounce = Animated.loop(
      Animated.sequence([
        Animated.timing(bounceAnim, {
          toValue: -4.5,
          duration: 380,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(bounceAnim, {
          toValue: 0,
          duration: 380,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    const sway = Animated.loop(
      Animated.sequence([
        Animated.timing(swayAnim, {
          toValue: 1,
          duration: 420,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(swayAnim, {
          toValue: -1,
          duration: 420,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    flow.start();
    bounce.start();
    sway.start();
    return () => {
      flow.stop();
      bounce.stop();
      sway.stop();
    };
  }, [pulseAnim, bounceAnim, swayAnim]);

  const completedSet = useMemo(() => new Set(completedStopIds), [completedStopIds]);
  const totalStops = stops.length;
  const completedCount = stops.filter((s) => completedSet.has(s.id)).length;
  const nextIndex = stops.findIndex((s) => !completedSet.has(s.id));

  // Progress ratio across the N destinations (0..1)
  const progressRatio = useMemo(() => {
    if (totalStops === 0) return 0;
    if (completedCount >= totalStops) return 1;
    // Partial progress within current segment if we know live distance to next stop
    let subProgress = 0;
    if (isActive && nextIndex >= 0 && distanceToNextMeters !== null && distanceToNextMeters !== undefined) {
      const legTotal = Math.max(300, stops[nextIndex]?.transitDistanceMeters || stops[nextIndex]?.walkFromPrevMeters || 1200);
      subProgress = Math.max(0.12, Math.min(0.88, 1 - distanceToNextMeters / legTotal));
    } else if (isActive) {
      subProgress = 0.25;
    }
    return Math.min(1, (completedCount + subProgress) / totalStops);
  }, [totalStops, completedCount, nextIndex, isActive, distanceToNextMeters, stops]);

  if (totalStops === 0) return null;

  const pctDisplay = Math.round((completedCount / totalStops) * 100);
  const avatarLeftPct = Math.max(4, Math.min(92, Math.round(progressRatio * 100)));

  return (
    <LinearGradient
      colors={['#121826', '#1B253A', '#151E30']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.container}
    >
      {/* Subtle decorative cyber tech corner lines */}
      <View style={styles.techGridLineTop} />
      <View style={styles.techCornerAccent} />

      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={[styles.liveDot, isActive ? styles.liveDotOn : styles.liveDotIdle]} />
          <Text style={styles.headerTitle}>
            {completedCount >= totalStops
              ? '全线目的地已打卡完成'
              : isActive
                ? `正在前往第 ${nextIndex + 1} 站 · ${stops[nextIndex]?.name}`
                : `共 ${totalStops} 段规划目的地`}
          </Text>
        </View>
        <View style={styles.pctBadge}>
          <Text style={styles.pctBadgeText}>
            {completedCount}/{totalStops} · {pctDisplay}%
          </Text>
        </View>
      </View>

      {/* Hand-Drawn Line Puppy ("线条小狗 小白") Avatar Track */}
      <View style={styles.avatarLane}>
        <Animated.View
          style={[
            styles.avatarWrap,
            {
              left: `${avatarLeftPct}%`,
              transform: [
                { translateX: -20 },
                { translateY: bounceAnim },
                {
                  rotate: swayAnim.interpolate({
                    inputRange: [-1, 1],
                    outputRange: ['-7deg', '7deg'],
                  }),
                },
              ],
            },
          ]}
        >
          {/* Cute Line Puppy Xiaobai (纯白团子 + 粗黑手绘描边 + 圆圆竖耳 + 挥手小短爪) */}
          <View style={styles.puppyStage}>
            {/* Left & Right Upright Rounded Ears */}
            <View style={styles.puppyEarLeft} />
            <View style={styles.puppyEarRight} />
            {/* Raised Stubby Waving Arms */}
            <View style={styles.puppyArmLeft} />
            <View style={styles.puppyArmRight} />
            {/* Chubby Pure-White Marshmallow Body */}
            <View style={styles.puppyBody}>
              <View style={styles.puppyEyesRow}>
                <View style={styles.puppyEyeDot} />
                <View style={styles.puppyNoseDot} />
                <View style={styles.puppyEyeDot} />
              </View>
              <View style={styles.puppyMouthRow}>
                <View style={styles.puppyBlush} />
                <Text style={styles.puppyMouth}>ω</Text>
                <View style={styles.puppyBlush} />
              </View>
            </View>
            {/* Tiny Stubby Feet */}
            <View style={styles.puppyFeetRow}>
              <View style={styles.puppyFoot} />
              <View style={styles.puppyFoot} />
            </View>
          </View>
          <View style={styles.avatarShadow} />
        </Animated.View>
      </View>

      {/* Segmented Cyber-Tech Progress Bar (1 segment per destination!) */}
      <View style={styles.trackWrap}>
        {/* Start Node */}
        <View style={styles.startNode}>
          <Ionicons name="locate" size={11} color="#38BDF8" />
        </View>

        {stops.map((stop, idx) => {
          const done = completedSet.has(stop.id);
          const isCurrent = idx === nextIndex;

          return (
            <React.Fragment key={stop.id}>
              {/* Tech connector segment leading to this destination */}
              <View style={styles.segmentTrack}>
                {done ? (
                  <LinearGradient
                    colors={['#38BDF8', '#22C55E']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.segmentFillDone}
                  />
                ) : isCurrent && isActive ? (
                  <View style={styles.segmentActiveWrap}>
                    <LinearGradient
                      colors={['rgba(56,189,248,0.45)', 'rgba(200,90,50,0.85)']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={StyleSheet.absoluteFill}
                    />
                    <Animated.View
                      style={[
                        styles.techLightPulse,
                        {
                          transform: [
                            {
                              translateX: pulseAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [-20, 60],
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                  </View>
                ) : (
                  <View style={styles.segmentDashed} />
                )}
              </View>

              {/* Destination Node */}
              <Pressable
                style={[
                  styles.stopNode,
                  done && styles.stopNodeDone,
                  isCurrent && isActive && styles.stopNodeCurrent,
                ]}
                onPress={() => onPressStop?.(stop)}
              >
                {done ? (
                  <Ionicons name="checkmark" size={11} color="#fff" />
                ) : (
                  <Text style={[styles.stopNodeNum, isCurrent && isActive && styles.stopNodeNumCurrent]}>
                    {idx + 1}
                  </Text>
                )}
              </Pressable>
            </React.Fragment>
          );
        })}
      </View>

      {/* Segmented Destination Labels */}
      <View style={styles.labelsRow}>
        {stops.map((stop, idx) => {
          const done = completedSet.has(stop.id);
          const isCurrent = idx === nextIndex;
          return (
            <Pressable
              key={stop.id}
              style={styles.labelItem}
              onPress={() => onPressStop?.(stop)}
            >
              <Text
                style={[
                  styles.labelText,
                  done && styles.labelDone,
                  isCurrent && isActive && styles.labelCurrent,
                ]}
                numberOfLines={1}
              >
                {stop.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
    overflow: 'hidden',
    gap: 8,
  },
  techGridLineTop: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1.5,
    backgroundColor: 'rgba(56, 189, 248, 0.45)',
  },
  techCornerAccent: {
    position: 'absolute',
    right: -18,
    top: -18,
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.16)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  liveDotOn: { backgroundColor: '#22C55E' },
  liveDotIdle: { backgroundColor: '#38BDF8' },
  headerTitle: { color: '#F8FAFC', fontSize: 12.5, fontWeight: '800', flexShrink: 1 },
  pctBadge: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 999,
  },
  pctBadgeText: { color: '#7DD3FC', fontSize: 11, fontWeight: '800' },
  avatarLane: {
    height: 46,
    position: 'relative',
    marginTop: 2,
  },
  avatarWrap: {
    position: 'absolute',
    bottom: 0,
    alignItems: 'center',
    width: 40,
  },
  puppyStage: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  puppyEarLeft: {
    position: 'absolute',
    top: 0,
    left: 5,
    width: 9,
    height: 12,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#18181B',
    transform: [{ rotate: '-24deg' }],
  },
  puppyEarRight: {
    position: 'absolute',
    top: 0,
    right: 5,
    width: 9,
    height: 12,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#18181B',
    transform: [{ rotate: '24deg' }],
  },
  puppyArmLeft: {
    position: 'absolute',
    top: 15,
    left: 1,
    width: 9,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#18181B',
    transform: [{ rotate: '-28deg' }],
  },
  puppyArmRight: {
    position: 'absolute',
    top: 15,
    right: 1,
    width: 9,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#18181B',
    transform: [{ rotate: '28deg' }],
  },
  puppyBody: {
    width: 26,
    height: 27,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.2,
    borderColor: '#18181B',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 5,
    zIndex: 2,
  },
  puppyEyesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4.5,
    marginTop: -2,
  },
  puppyEyeDot: {
    width: 2.8,
    height: 2.8,
    borderRadius: 1.5,
    backgroundColor: '#18181B',
  },
  puppyNoseDot: {
    width: 2.6,
    height: 2,
    borderRadius: 1.5,
    backgroundColor: '#18181B',
    marginTop: 2,
  },
  puppyMouthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    marginTop: -2,
  },
  puppyBlush: {
    width: 4,
    height: 2.2,
    borderRadius: 1.5,
    backgroundColor: 'rgba(251, 113, 133, 0.72)',
  },
  puppyMouth: {
    fontSize: 8,
    fontWeight: '900',
    color: '#18181B',
    lineHeight: 9,
  },
  puppyFeetRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: -3,
    zIndex: 1,
  },
  puppyFoot: {
    width: 7,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.8,
    borderColor: '#18181B',
  },
  avatarShadow: {
    width: 20,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(56, 189, 248, 0.42)',
    marginTop: 1,
  },
  trackWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  startNode: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
    borderWidth: 1.2,
    borderColor: '#38BDF8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentTrack: {
    flex: 1,
    height: 4,
    marginHorizontal: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(148, 163, 184, 0.22)',
  },
  segmentFillDone: {
    width: '100%',
    height: '100%',
  },
  segmentActiveWrap: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  techLightPulse: {
    width: 26,
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderRadius: 2,
  },
  segmentDashed: {
    width: '100%',
    height: '100%',
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: 'rgba(125, 211, 252, 0.35)',
  },
  stopNode: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(30, 41, 59, 0.95)',
    borderWidth: 1.5,
    borderColor: 'rgba(148, 163, 184, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopNodeDone: {
    backgroundColor: '#16A34A',
    borderColor: '#86EFAC',
  },
  stopNodeCurrent: {
    backgroundColor: theme.colors.accent,
    borderColor: '#FDE68A',
  },
  stopNodeNum: { color: '#CBD5E1', fontSize: 10.5, fontWeight: '800' },
  stopNodeNumCurrent: { color: '#fff' },
  labelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
    paddingLeft: 18,
  },
  labelItem: { flex: 1, alignItems: 'center' },
  labelText: { fontSize: 10, color: '#94A3B8', fontWeight: '600' },
  labelDone: { color: '#86EFAC' },
  labelCurrent: { color: '#FDE68A', fontWeight: '800' },
});
