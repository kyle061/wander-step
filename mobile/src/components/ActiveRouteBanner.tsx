import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActiveRouteSession, PlanStop } from '../types';
import { theme } from '../theme';
import { haversineMeters } from '../services/cloudSyncService';
import { metersToSteps, straightToRoadMeters } from '../utils/distanceSteps';
import { openAmapNavigation } from './RouteMapCard';
import { GlassSurface } from './GlassSurface';

interface Props {
  session: ActiveRouteSession;
  nextStop: PlanStop | null;
  currentLocation?: { lat: number; lng: number; isSimulated?: boolean };
  distanceToNextMeters: number | null;
  strideCm: number;
  currentSteps: number;
  onPressOpenPlanner: () => void;
  onPressStopDetail: (stop: PlanStop) => void;
  onStopRoute: () => void;
}

function formatDistance(meters: number | null): string {
  if (meters === null || !Number.isFinite(meters)) return '';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.max(1, Math.round(meters))}m`;
}

function buildCompactTransitLine(stop: PlanStop): string {
  const td = stop.transitDetail;
  if (stop.needsSubway && td) {
    const linePart = td.lines?.length ? td.lines.join('→') : '地铁';
    return `🚇 ${linePart} · 乘车${td.rideMinutes}分 · 走路${td.walkMinutes}分`;
  }
  if (stop.needsSubway) {
    return `🚇 地铁/公交 · 走路约${stop.walkFromPrevMinutes}分`;
  }
  const walkMin = td?.walkMinutes ?? stop.walkFromPrevMinutes;
  const walkM = td?.walkMeters ?? stop.walkFromPrevMeters;
  return `🚶 走路约${walkMin}分 · ${walkM}m`;
}

export function ActiveRouteBanner({
  session,
  nextStop,
  currentLocation,
  distanceToNextMeters,
  strideCm,
  currentSteps,
  onPressOpenPlanner,
  onPressStopDetail,
  onStopRoute,
}: Props) {
  const stops = session.plan.stops || [];
  const completedSet = useMemo(() => new Set(session.completedStopIds || []), [session.completedStopIds]);
  const scrollRef = useRef<ScrollView | null>(null);
  const [cardWidth, setCardWidth] = useState<number>(Dimensions.get('window').width - 24);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const nextStopIndex = useMemo(() => {
    if (!stops.length) return 0;
    if (!nextStop) return stops.length - 1;
    const idx = stops.findIndex((s) => s.id === nextStop.id);
    return idx >= 0 ? idx : 0;
  }, [stops, nextStop]);

  // Automatically focus the current next uncompleted stop when route starts or advances
  useEffect(() => {
    setActiveIndex(nextStopIndex);
    if (scrollRef.current && cardWidth > 0) {
      scrollRef.current.scrollTo({ x: nextStopIndex * cardWidth, animated: true });
    }
  }, [nextStopIndex, cardWidth, session.planId]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = Math.floor(e.nativeEvent.layout.width);
    if (w > 0 && Math.abs(w - cardWidth) > 2) {
      setCardWidth(w);
    }
  };

  if (!stops.length) return null;

  return (
    <GlassSurface tint="dark" intensity={55} style={styles.outerWrap}>
      <View onLayout={handleLayout}>
        <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        onMomentumScrollEnd={(e) => {
          if (cardWidth <= 0) return;
          const idx = Math.round(e.nativeEvent.contentOffset.x / cardWidth);
          setActiveIndex(Math.max(0, Math.min(stops.length - 1, idx)));
        }}
      >
        {stops.map((stop, idx) => {
          const isDone = completedSet.has(stop.id);
          const isCurrentNext = nextStop?.id === stop.id;
          let distMeters: number | null = null;
          if (isCurrentNext && distanceToNextMeters !== null) {
            distMeters = distanceToNextMeters;
          } else if (currentLocation && !currentLocation.isSimulated) {
            distMeters = haversineMeters(
              currentLocation.lat,
              currentLocation.lng,
              stop.lat,
              stop.lng
            );
          }
          const distStr = formatDistance(distMeters);
          const distSteps =
            distMeters !== null && Number.isFinite(distMeters)
              ? metersToSteps(straightToRoadMeters(distMeters), strideCm)
              : null;
          const transitSummary = buildCompactTransitLine(stop);

          return (
            <Pressable
              key={stop.id}
              style={[styles.slide, { width: cardWidth }]}
              onPress={() => onPressStopDetail(stop)}
              onLongPress={onPressOpenPlanner}
            >
              <View style={styles.left}>
                <View style={styles.topRow}>
                  <View style={[styles.dot, isDone ? styles.dotDone : isCurrentNext ? styles.dotLive : styles.dotPending]} />
                  <Text style={styles.indexText}>
                    第 {idx + 1}/{stops.length} 站
                  </Text>
                  <Text style={styles.stopName} numberOfLines={1}>
                    {stop.name}
                  </Text>
                  {isDone ? (
                    <Text style={styles.doneTag}>已打卡</Text>
                  ) : distStr ? (
                    <Text style={styles.distTag}>
                      {distStr}{distSteps !== null ? ` · 约${distSteps}步` : ''}
                    </Text>
                  ) : null}
                </View>

                <Text style={styles.transitLine} numberOfLines={1}>
                  已走 {currentSteps.toLocaleString()} 步 · {transitSummary}
                </Text>
              </View>

              <View style={styles.actions}>
                <Pressable
                  style={styles.navBtn}
                  onPress={(e) => {
                    e.stopPropagation();
                    openAmapNavigation(
                      stop.lat,
                      stop.lng,
                      stop.name,
                      stop.transitMode || 'walk',
                      currentLocation && !currentLocation.isSimulated
                        ? { lat: currentLocation.lat, lng: currentLocation.lng }
                        : null
                    );
                  }}
                >
                  <Ionicons name="navigate" size={14} color="#fff" />
                </Pressable>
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
        })}
      </ScrollView>

      {/* Swipe pagination dots */}
      {stops.length > 1 ? (
        <View style={styles.dotsRow}>
          {stops.map((s, idx) => (
            <View
              key={s.id}
              style={[
                styles.pageDot,
                idx === activeIndex && styles.pageDotActive,
                completedSet.has(s.id) && idx !== activeIndex && styles.pageDotDone,
              ]}
            />
          ))}
        </View>
      ) : null}
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    marginHorizontal: 14,
    marginBottom: 8,
    borderRadius: 20,
  },
  slide: {
    paddingHorizontal: 13,
    paddingTop: 10,
    paddingBottom: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  left: { flex: 1, gap: 4 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotLive: { backgroundColor: '#22C55E' },
  dotDone: { backgroundColor: '#60A5FA' },
  dotPending: { backgroundColor: '#A8A29E' },
  indexText: { fontSize: 11, fontWeight: '700', color: '#D6D3D1' },
  stopName: { flex: 1, fontSize: 13.5, fontWeight: '800', color: '#fff' },
  doneTag: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#86EFAC',
    backgroundColor: 'rgba(34,197,94,0.18)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  distTag: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#FDE68A',
    backgroundColor: 'rgba(251,191,36,0.16)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  transitLine: { fontSize: 11.5, fontWeight: '600', color: '#E7E5E4' },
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
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    paddingBottom: 6,
  },
  pageDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  pageDotActive: {
    width: 14,
    backgroundColor: theme.colors.accent,
  },
  pageDotDone: {
    backgroundColor: '#22C55E',
  },
});
