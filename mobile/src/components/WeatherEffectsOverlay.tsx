import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';
import { DailyWeatherForecast } from '../types';

interface Props {
  enabled: boolean;
  weather: DailyWeatherForecast | null;
}

type WeatherEffectKind = 'none' | 'rain_light' | 'rain_medium' | 'rain_heavy' | 'snow_light' | 'snow_heavy' | 'sleet';

interface ParticleSpec {
  id: number;
  kind: 'rain' | 'snow';
  xRatio: number;
  size: number;
  length: number;
  durationMs: number;
  delayMs: number;
  swayPx: number;
  opacity: number;
}

function classifyWeatherEffect(weather: DailyWeatherForecast | null): WeatherEffectKind {
  if (!weather) return 'none';
  const code = Number(weather.weatherCode ?? 0);
  const rainMm = Number(weather.rainMm ?? 0);
  const tempMin = Number(weather.tempMin ?? 15);

  // Only show effects on real rain / snow / sleet weather (stops immediately when rain stops!)
  if (code === 56 || code === 57 || code === 66 || code === 67) {
    return 'sleet';
  }
  const isSnowCode = (code >= 71 && code <= 77) || code === 85 || code === 86;
  const isRainCode = (code >= 51 && code <= 65) || (code >= 80 && code <= 82) || code >= 95;

  if (isRainCode && tempMin <= 2) {
    return 'sleet';
  }
  if (isSnowCode) {
    return code === 75 || code === 86 ? 'snow_heavy' : 'snow_light';
  }
  if (isRainCode) {
    if (code === 65 || code === 82 || code >= 95 || rainMm >= 15) {
      return 'rain_heavy';
    }
    if (code === 63 || code === 81 || rainMm >= 5) {
      return 'rain_medium';
    }
    return 'rain_light';
  }
  return 'none';
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function buildParticles(effect: WeatherEffectKind): ParticleSpec[] {
  if (effect === 'none') return [];

  let rainCount = 0;
  let snowCount = 0;
  let rainSpeedFactor = 1.0;

  switch (effect) {
    case 'rain_light':
      rainCount = 18;
      rainSpeedFactor = 1.15;
      break;
    case 'rain_medium':
      rainCount = 34;
      rainSpeedFactor = 0.9;
      break;
    case 'rain_heavy':
      rainCount = 54;
      rainSpeedFactor = 0.68;
      break;
    case 'snow_light':
      snowCount = 24;
      break;
    case 'snow_heavy':
      snowCount = 44;
      break;
    case 'sleet':
      rainCount = 24;
      snowCount = 20;
      rainSpeedFactor = 0.85;
      break;
  }

  const out: ParticleSpec[] = [];
  let idx = 0;

  for (let i = 0; i < rainCount; i++) {
    const r1 = seededRand(idx + 1);
    const r2 = seededRand(idx + 17);
    const r3 = seededRand(idx + 37);
    const isHeavy = effect === 'rain_heavy';
    out.push({
      id: idx++,
      kind: 'rain',
      xRatio: r1,
      size: isHeavy ? 1.8 + r2 * 1.1 : 1.3 + r2 * 0.8,
      length: isHeavy ? 22 + r3 * 16 : 14 + r3 * 12,
      durationMs: Math.round((680 + r2 * 420) * rainSpeedFactor),
      delayMs: Math.round(r3 * 900),
      swayPx: -26 - r2 * 18,
      opacity: isHeavy ? 0.42 + r3 * 0.25 : 0.28 + r3 * 0.22,
    });
  }

  for (let i = 0; i < snowCount; i++) {
    const r1 = seededRand(idx + 5);
    const r2 = seededRand(idx + 23);
    const r3 = seededRand(idx + 41);
    const sz = 4.5 + r2 * 5.5;
    out.push({
      id: idx++,
      kind: 'snow',
      xRatio: r1,
      size: sz,
      length: sz,
      durationMs: Math.round(3600 + r2 * 2800),
      delayMs: Math.round(r3 * 2400),
      swayPx: (r3 > 0.5 ? 1 : -1) * (18 + r2 * 24),
      opacity: 0.55 + r3 * 0.35,
    });
  }

  return out;
}

const ParticleItem = React.memo(function ParticleItem({
  spec,
  screenWidth,
  screenHeight,
}: {
  spec: ParticleSpec;
  screenWidth: number;
  screenHeight: number;
}) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let stopped = false;
    let loop: Animated.CompositeAnimation | null = null;
    progress.setValue(0);

    // One-shot initial stagger, then continuous zero-pause 0 -> 1 -> 0 loop forever!
    const timer = setTimeout(() => {
      if (stopped) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(progress, {
            toValue: 1,
            duration: spec.durationMs,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
          Animated.timing(progress, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
    }, spec.delayMs);

    return () => {
      stopped = true;
      clearTimeout(timer);
      loop?.stop();
    };
  }, [progress, spec.delayMs, spec.durationMs]);

  const startX = spec.xRatio * screenWidth;
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-40, screenHeight + 40],
  });

  const translateX =
    spec.kind === 'rain'
      ? progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, spec.swayPx],
        })
      : progress.interpolate({
          inputRange: [0, 0.25, 0.5, 0.75, 1],
          outputRange: [0, spec.swayPx * 0.7, 0, -spec.swayPx * 0.7, 0],
        });

  if (spec.kind === 'rain') {
    return (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.rainDrop,
          {
            left: startX,
            width: spec.size,
            height: spec.length,
            opacity: spec.opacity,
            transform: [{ translateY }, { translateX }, { rotate: '12deg' }],
          },
        ]}
      />
    );
  }

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.snowFlake,
        {
          left: startX,
          width: spec.size,
          height: spec.size,
          borderRadius: spec.size / 2,
          opacity: spec.opacity,
          transform: [{ translateY }, { translateX }],
        },
      ]}
    />
  );
});

export function WeatherEffectsOverlay({ enabled, weather }: Props) {
  const { width, height } = Dimensions.get('window');
  const effect = useMemo(() => (enabled ? classifyWeatherEffect(weather) : 'none'), [enabled, weather]);
  const particles = useMemo(() => buildParticles(effect), [effect]);

  if (!enabled || effect === 'none' || particles.length === 0) {
    return null;
  }

  return (
    <View style={styles.overlay} pointerEvents="none">
      {particles.map((spec) => (
        <ParticleItem
          key={`${effect}-${spec.id}`}
          spec={spec}
          screenWidth={width}
          screenHeight={height}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 999,
    overflow: 'hidden',
  },
  rainDrop: {
    position: 'absolute',
    top: 0,
    backgroundColor: '#38BDF8',
    borderRadius: 999,
  },
  snowFlake: {
    position: 'absolute',
    top: 0,
    backgroundColor: '#FFFFFF',
    shadowColor: '#93C5FD',
    shadowOpacity: 0.75,
    shadowRadius: 3,
    elevation: 1,
  },
});
