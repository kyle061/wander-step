import React, { useEffect, useRef } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';

interface Props {
  children: React.ReactNode;
  onReplace: () => void;
  onDelete: () => void;
  resetKey?: string | number;
}

const ACTION_WIDTH = 136;

/**
 * Lightweight swipe-left container for itinerary stop cards.
 * Swipe left to reveal 「更换」 (Replace) and 「删除」 (Delete) without interfering with vertical scroll.
 */
export function SwipeableStopRow({ children, onReplace, onDelete, resetKey }: Props) {
  const translateX = useRef(new Animated.Value(0)).current;
  const isOpenRef = useRef(false);

  const animateTo = (toValue: number) => {
    isOpenRef.current = toValue < 0;
    Animated.spring(translateX, {
      toValue,
      useNativeDriver: true,
      tension: 95,
      friction: 13,
    }).start();
  };

  useEffect(() => {
    if (isOpenRef.current) {
      animateTo(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, g) => {
        const isHorizontal = Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.45;
        if (!isHorizontal) return false;
        // Only capture left swipe when closed, or right swipe when open
        return (!isOpenRef.current && g.dx < -14) || (isOpenRef.current && g.dx > 12);
      },
      onPanResponderMove: (_evt, g) => {
        const base = isOpenRef.current ? -ACTION_WIDTH : 0;
        const clamped = Math.max(-ACTION_WIDTH - 16, Math.min(0, base + g.dx));
        translateX.setValue(clamped);
      },
      onPanResponderRelease: (_evt, g) => {
        const base = isOpenRef.current ? -ACTION_WIDTH : 0;
        const projected = base + g.dx;
        if (projected < -ACTION_WIDTH * 0.42 || g.vx < -0.35) {
          animateTo(-ACTION_WIDTH);
        } else {
          animateTo(0);
        }
      },
      onPanResponderTerminate: () => {
        animateTo(isOpenRef.current ? -ACTION_WIDTH : 0);
      },
    })
  ).current;

  return (
    <View style={styles.container}>
      {/* Background action buttons revealed on swipe-left */}
      <View style={styles.actionsWrap}>
        <Pressable
          style={[styles.actionBtn, styles.replaceBtn]}
          onPress={() => {
            animateTo(0);
            onReplace();
          }}
        >
          <Ionicons name="swap-horizontal-outline" size={18} color="#fff" />
          <Text style={styles.actionText}>更换</Text>
        </Pressable>
        <Pressable
          style={[styles.actionBtn, styles.deleteBtn]}
          onPress={() => {
            animateTo(0);
            onDelete();
          }}
        >
          <Ionicons name="trash-outline" size={18} color="#fff" />
          <Text style={styles.actionText}>删除</Text>
        </Pressable>
      </View>

      {/* Foreground swipeable card */}
      <Animated.View
        style={[styles.foreground, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: theme.radius.lg,
  },
  actionsWrap: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: ACTION_WIDTH,
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingLeft: 6,
    gap: 6,
  },
  actionBtn: {
    flex: 1,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  replaceBtn: {
    backgroundColor: theme.colors.blue,
  },
  deleteBtn: {
    backgroundColor: theme.colors.danger,
  },
  actionText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  foreground: {
    width: '100%',
  },
});
