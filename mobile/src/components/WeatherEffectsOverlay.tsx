import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Dimensions, Easing, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { DailyWeatherForecast } from '../types';

interface Props {
  enabled: boolean;
  weather: DailyWeatherForecast | null;
}

type WeatherEffectKind =
  | 'none'
  | 'rain_light'
  | 'rain_medium'
  | 'rain_heavy'
  | 'thunderstorm'
  | 'snow_light'
  | 'snow_heavy'
  | 'sleet';

interface ParticleSpec {
  id: number;
  kind: 'rain' | 'snow';
  depth: 0 | 1 | 2; // 0 = far, 1 = mid, 2 = near
  xRatio: number;
  size: number;
  length: number;
  durationMs: number;
  delayMs: number;
  swayPx: number;
  opacity: number;
  spinDir: 1 | -1;
}

interface SplashSpec {
  id: number;
  xRatio: number;
  yOffsetBottom: number;
  size: number;
  durationMs: number;
  delayMs: number;
}

function classifyWeatherEffect(weather: DailyWeatherForecast | null): WeatherEffectKind {
  if (!weather) return 'none';
  const code = Number(weather.weatherCode ?? 0);
  const rainMm = Number(weather.rainMm ?? 0);
  const tempMin = Number(weather.tempMin ?? 15);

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
  if (code >= 95) {
    return 'thunderstorm';
  }
  if (isRainCode) {
    if (code === 65 || code === 82 || rainMm >= 15) {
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

function buildParticles(effect: WeatherEffectKind): {
  particles: ParticleSpec[];
  splashes: SplashSpec[];
} {
  if (effect === 'none') return { particles: [], splashes: [] };

  let rainCount = 0;
  let snowCount = 0;
  let splashCount = 0;
  let rainSpeedFactor = 1.0;

  switch (effect) {
    case 'rain_light':
      rainCount = 22;
      splashCount = 6;
      rainSpeedFactor = 1.15;
      break;
    case 'rain_medium':
      rainCount = 38;
      splashCount = 10;
      rainSpeedFactor = 0.88;
      break;
    case 'rain_heavy':
    case 'thunderstorm':
      rainCount = 58;
      splashCount = 14;
      rainSpeedFactor = 0.65;
      break;
    case 'snow_light':
      snowCount = 28;
      break;
    case 'snow_heavy':
      snowCount = 48;
      break;
    case 'sleet':
      rainCount = 26;
      snowCount = 22;
      splashCount = 6;
      rainSpeedFactor = 0.85;
      break;
  }

  const particles: ParticleSpec[] = [];
  let idx = 0;

  for (let i = 0; i < rainCount; i++) {
    const r1 = seededRand(idx + 1);
    const r2 = seededRand(idx + 17);
    const r3 = seededRand(idx + 37);
    const depth: 0 | 1 | 2 = i % 5 === 0 ? 2 : i % 3 === 0 ? 0 : 1;
    const isHeavy = effect === 'rain_heavy' || effect === 'thunderstorm';

    const depthWidth = depth === 2 ? 2.2 : depth === 1 ? 1.5 : 1.0;
    const depthLen = depth === 2 ? 42 : depth === 1 ? 26 : 16;
    const depthSpeed = depth === 2 ? 0.78 : depth === 1 ? 1.0 : 1.32;
    const depthAlpha = depth === 2 ? 0.72 : depth === 1 ? 0.48 : 0.25;

    particles.push({
      id: idx++,
      kind: 'rain',
      depth,
      xRatio: r1,
      size: depthWidth + (isHeavy ? 0.35 : 0),
      length: Math.round((depthLen + r3 * 14) * (isHeavy ? 1.25 : 1)),
      durationMs: Math.round((560 + r2 * 260) * rainSpeedFactor * depthSpeed),
      delayMs: Math.round(r3 * 750),
      swayPx: -34 - depth * 12 - r2 * 14,
      opacity: Math.min(0.88, depthAlpha + r3 * 0.14),
      spinDir: 1,
    });
  }

  for (let i = 0; i < snowCount; i++) {
    const r1 = seededRand(idx + 5);
    const r2 = seededRand(idx + 23);
    const r3 = seededRand(idx + 41);
    const depth: 0 | 1 | 2 = i % 5 === 0 ? 2 : i % 3 === 0 ? 0 : 1;
    const sz = depth === 2 ? 9 + r2 * 4.5 : depth === 1 ? 5.5 + r2 * 3.5 : 3 + r2 * 2;
    const depthDur = depth === 2 ? 4200 : depth === 1 ? 5800 : 7600;

    particles.push({
      id: idx++,
      kind: 'snow',
      depth,
      xRatio: r1,
      size: sz,
      length: sz,
      durationMs: Math.round(depthDur + r2 * 2400),
      delayMs: Math.round(r3 * 3200),
      swayPx: (r3 > 0.5 ? 1 : -1) * (20 + depth * 12 + r2 * 18),
      opacity: depth === 2 ? 0.85 : depth === 1 ? 0.65 : 0.38,
      spinDir: r2 > 0.5 ? 1 : -1,
    });
  }

  const splashes: SplashSpec[] = [];
  for (let i = 0; i < splashCount; i++) {
    const r1 = seededRand(i * 13 + 7);
    const r2 = seededRand(i * 29 + 3);
    splashes.push({
      id: i,
      xRatio: 0.05 + r1 * 0.9,
      yOffsetBottom: 14 + r2 * 56,
      size: 10 + r2 * 10,
      durationMs: Math.round(420 + r1 * 260),
      delayMs: Math.round(r2 * 1100),
    });
  }

  return { particles, splashes };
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

  const startX = spec.xRatio * screenWidth + (spec.kind === 'rain' ? 28 : 0);
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-spec.length - 20, screenHeight + 30],
  });

  if (spec.kind === 'rain') {
    const translateX = progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, spec.swayPx],
    });
    return (
      <Animated.View
        pointerEvents="none"
        style={[
          styles.rainWrap,
          {
            left: startX,
            width: spec.size,
            height: spec.length,
            opacity: spec.opacity,
            transform: [{ translateY }, { translateX }, { rotate: '11deg' }],
          },
        ]}
      >
        <LinearGradient
          colors={['rgba(186,230,253,0.02)', 'rgba(125,211,252,0.65)', 'rgba(240,249,255,0.95)']}
          start={{ x: 0.5, y: 0 }}
          end={{ x: 0.5, y: 1 }}
          style={styles.rainGradient}
        />
      </Animated.View>
    );
  }

  // Realistic gently swaying & rotating snow crystal with soft fade near bottom
  const translateX = progress.interpolate({
    inputRange: [0, 0.2, 0.45, 0.72, 1],
    outputRange: [
      0,
      spec.swayPx * 0.65,
      -spec.swayPx * 0.45,
      spec.swayPx * 0.8,
      spec.swayPx * 0.15,
    ],
  });
  const rotate = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', spec.spinDir > 0 ? '360deg' : '-360deg'],
  });
  const snowOpacity = progress.interpolate({
    inputRange: [0, 0.08, 0.85, 1],
    outputRange: [0, spec.opacity, spec.opacity, 0],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.snowWrap,
        {
          left: startX,
          width: spec.size,
          height: spec.size,
          opacity: snowOpacity,
          transform: [{ translateY }, { translateX }, { rotate }],
        },
      ]}
    >
      {/* Soft glowing snow core */}
      <View
        style={[
          styles.snowCore,
          {
            width: spec.size,
            height: spec.size,
            borderRadius: spec.size / 2,
          },
        ]}
      />
      {/* Delicate crystal cross arms on mid/near flakes */}
      {spec.depth >= 1 ? (
        <>
          <View
            style={[
              styles.snowArm,
              { width: spec.size * 1.15, height: Math.max(1, spec.size * 0.16) },
            ]}
          />
          <View
            style={[
              styles.snowArm,
              {
                width: spec.size * 1.15,
                height: Math.max(1, spec.size * 0.16),
                transform: [{ rotate: '60deg' }],
              },
            ]}
          />
          <View
            style={[
              styles.snowArm,
              {
                width: spec.size * 1.15,
                height: Math.max(1, spec.size * 0.16),
                transform: [{ rotate: '120deg' }],
              },
            ]}
          />
        </>
      ) : null}
    </Animated.View>
  );
});

const SplashRing = React.memo(function SplashRing({
  spec,
  screenWidth,
}: {
  spec: SplashSpec;
  screenWidth: number;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let stopped = false;
    let loop: Animated.CompositeAnimation | null = null;
    anim.setValue(0);

    const timer = setTimeout(() => {
      if (stopped) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(anim, {
            toValue: 1,
            duration: spec.durationMs,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
          Animated.delay(220),
        ])
      );
      loop.start();
    }, spec.delayMs);

    return () => {
      stopped = true;
      clearTimeout(timer);
      loop?.stop();
    };
  }, [anim, spec.delayMs, spec.durationMs]);

  const scaleX = anim.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1.4] });
  const scaleY = anim.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.45] });
  const opacity = anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.55, 0] });

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.splashRing,
        {
          left: spec.xRatio * screenWidth,
          bottom: spec.yOffsetBottom,
          width: spec.size,
          height: spec.size,
          borderRadius: spec.size / 2,
          opacity,
          transform: [{ scaleX }, { scaleY }],
        },
      ]}
    />
  );
});

export function WeatherEffectsOverlay({ enabled, weather }: Props) {
  const { width, height } = Dimensions.get('window');
  const effect = useMemo(() => (enabled ? classifyWeatherEffect(weather) : 'none'), [enabled, weather]);
  const { particles, splashes } = useMemo(() => buildParticles(effect), [effect]);
  const flashAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!enabled || effect !== 'thunderstorm') {
      flashAnim.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(3800),
        Animated.timing(flashAnim, { toValue: 0.22, duration: 70, useNativeDriver: true }),
        Animated.timing(flashAnim, { toValue: 0, duration: 140, useNativeDriver: true }),
        Animated.delay(110),
        Animated.timing(flashAnim, { toValue: 0.14, duration: 60, useNativeDriver: true }),
        Animated.timing(flashAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
        Animated.delay(2600),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [enabled, effect, flashAnim]);

  if (!enabled || effect === 'none' || particles.length === 0) {
    return null;
  }

  return (
    <View style={styles.overlay} pointerEvents="none">
      {effect === 'thunderstorm' ? (
        <Animated.View style={[styles.lightningFlash, { opacity: flashAnim }]} />
      ) : null}
      {particles.map((spec) => (
        <ParticleItem
          key={`${effect}-${spec.id}`}
          spec={spec}
          screenWidth={width}
          screenHeight={height}
        />
      ))}
      {splashes.map((sp) => (
        <SplashRing key={`${effect}-sp-${sp.id}`} spec={sp} screenWidth={width} />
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
  lightningFlash: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#E0F2FE',
  },
  rainWrap: {
    position: 'absolute',
    top: 0,
    borderRadius: 999,
    overflow: 'hidden',
  },
  rainGradient: {
    flex: 1,
    borderRadius: 999,
  },
  snowWrap: {
    position: 'absolute',
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  snowCore: {
    backgroundColor: 'rgba(255,255,255,0.9)',
    shadowColor: '#93C5FD',
    shadowOpacity: 0.85,
    shadowRadius: 4,
    elevation: 1,
  },
  snowArm: {
    position: 'absolute',
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 999,
  },
  splashRing: {
    position: 'absolute',
    borderWidth: 1.2,
    borderColor: 'rgba(125,211,252,0.8)',
  },
});
