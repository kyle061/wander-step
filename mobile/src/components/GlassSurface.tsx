import React from 'react';
import { Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';

interface Props {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  tint?: 'light' | 'dark';
  intensity?: number;
}

/**
 * Apple Liquid Glass inspired frosted translucent container:
 * uses native BlurView with specular top highlight border and soft ambient depth.
 */
export function GlassSurface({
  children,
  style,
  contentStyle,
  tint = 'light',
  intensity = 42,
}: Props) {
  const isDark = tint === 'dark';

  return (
    <View
      style={[
        styles.outer,
        isDark ? styles.outerDark : styles.outerLight,
        style,
      ]}
    >
      {Platform.OS !== 'web' ? (
        <BlurView
          intensity={intensity}
          tint={isDark ? 'dark' : 'light'}
          experimentalBlurMethod={Platform.OS === 'android' ? 'dimezisBlurView' : undefined}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View
        style={[
          styles.innerSheen,
          isDark ? styles.sheenDark : styles.sheenLight,
          contentStyle,
        ]}
      >
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    overflow: 'hidden',
    borderWidth: 1,
    ...Platform.select({
      ios: {
        shadowColor: '#1C1917',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.08,
        shadowRadius: 18,
      },
      android: {
        elevation: 4,
      },
      default: {},
    }),
  },
  outerLight: {
    borderColor: 'rgba(255, 255, 255, 0.75)',
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  outerDark: {
    borderColor: 'rgba(255, 255, 255, 0.22)',
    backgroundColor: 'rgba(28, 25, 23, 0.80)',
  },
  innerSheen: {
    width: '100%',
  },
  sheenLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },
  sheenDark: {
    backgroundColor: 'rgba(28, 25, 23, 0.24)',
  },
});
