import React, { useEffect, useRef } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../theme';

interface Props {
  active?: boolean;
  onDragStart: () => void;
  onDragMove: (dy: number) => void;
  onDragEnd: (dy: number) => void;
}

/**
 * Tactile vertical drag handle (`≡`) that immediately claims drag gestures
 * without conflicting with ScrollView scrolling or horizontal swipe-to-edit.
 */
export function DragHandle({ active, onDragStart, onDragMove, onDragEnd }: Props) {
  const callbacksRef = useRef({ onDragStart, onDragMove, onDragEnd });
  useEffect(() => {
    callbacksRef.current = { onDragStart, onDragMove, onDragEnd };
  }, [onDragStart, onDragMove, onDragEnd]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        callbacksRef.current.onDragStart();
      },
      onPanResponderMove: (_evt, g) => {
        callbacksRef.current.onDragMove(g.dy);
      },
      onPanResponderRelease: (_evt, g) => {
        callbacksRef.current.onDragEnd(g.dy);
      },
      onPanResponderTerminate: (_evt, g) => {
        callbacksRef.current.onDragEnd(g.dy);
      },
    })
  ).current;

  return (
    <View
      style={[styles.handle, active && styles.handleActive]}
      {...panResponder.panHandlers}
    >
      <Ionicons
        name="reorder-three-outline"
        size={19}
        color={active ? '#fff' : theme.colors.inkSecondary}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  handle: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleActive: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
  },
});
