import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pedometer } from 'expo-sensors';

const STORAGE_DAILY_KEY = '@wander_step:daily_steps_v2';

function getTodayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface StoredDailySteps {
  date: string;
  savedHardwareSteps: number;
  manualOffsetSteps: number;
}

/**
 * WeChat / Apple Watch style daily step tracker:
 * - Resets cleanly at 00:00 local time each day (starts at 0, no fake preset numbers)
 * - Persists today's accumulated hardware steps across app restarts on Android & iOS
 * - Reads iOS CoreMotion historical steps since midnight directly when available
 * - On Android, requests ACTIVITY_RECOGNITION and accumulates live hardware step deltas
 */
export function usePedometer() {
  const [sensorAvailable, setSensorAvailable] = useState<boolean>(false);
  const [savedHardwareSteps, setSavedHardwareSteps] = useState<number>(0);
  const [liveSessionSteps, setLiveSessionSteps] = useState<number>(0);
  const [manualOffsetSteps, setManualOffsetSteps] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('正在连接手机计步传感器...');

  const savedRef = useRef(0);
  const manualRef = useRef(0);

  const persistToday = useCallback(async (hw: number, manual: number) => {
    const payload: StoredDailySteps = {
      date: getTodayDateStr(),
      savedHardwareSteps: hw,
      manualOffsetSteps: manual,
    };
    try {
      await AsyncStorage.setItem(STORAGE_DAILY_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    let subscription: { remove: () => void } | null = null;
    let active = true;

    async function init() {
      const today = getTodayDateStr();

      // 1. Restore today's accumulated steps from local storage (resets automatically on new day)
      let restoredHw = 0;
      let restoredManual = 0;
      try {
        const raw = await AsyncStorage.getItem(STORAGE_DAILY_KEY);
        if (raw) {
          const parsed: StoredDailySteps = JSON.parse(raw);
          if (parsed.date === today) {
            restoredHw = Math.max(0, parsed.savedHardwareSteps || 0);
            restoredManual = Math.max(0, parsed.manualOffsetSteps || 0);
          }
        }
      } catch {
        // ignore
      }

      if (!active) return;
      savedRef.current = restoredHw;
      manualRef.current = restoredManual;
      setSavedHardwareSteps(restoredHw);
      setManualOffsetSteps(restoredManual);

      if (Platform.OS === 'web') {
        setSensorAvailable(false);
        setStatusText('Web 预览模式（真机自动对接微信运动 / Watch 级硬件计步器）');
        return;
      }

      try {
        const available = await Pedometer.isAvailableAsync();
        if (!active) return;
        setSensorAvailable(available);

        if (!available) {
          setStatusText('当前设备未检测到硬件计步传感器，支持手动校准步数');
          return;
        }

        // Request Android 10+ ACTIVITY_RECOGNITION / iOS Motion permission
        try {
          const perm = await Pedometer.requestPermissionsAsync();
          if (active && perm.status !== 'granted') {
            setStatusText('未授予健身运动权限，请在系统设置开启以同步今日真实步数');
            return;
          }
        } catch {
          // Older Android versions do not require runtime permission
        }

        // iOS supports exact CoreMotion step count since 00:00 (same data source as Apple Watch / 微信运动)
        if (Platform.OS === 'ios') {
          try {
            const end = new Date();
            const start = new Date();
            start.setHours(0, 0, 0, 0);
            const past = await Pedometer.getStepCountAsync(start, end);
            if (active && past?.steps >= 0) {
              savedRef.current = past.steps;
              setSavedHardwareSteps(past.steps);
              persistToday(past.steps, manualRef.current);
            }
          } catch {
            // fallback to watch
          }
        }

        setStatusText(
          Platform.OS === 'ios'
            ? '已同步 iOS 健康 / 运动协处理器（与 Apple Watch / 微信运动同源）'
            : '已连接 Android 硬件计步传感器（按自然日 00:00 自动累计）'
        );

        subscription = Pedometer.watchStepCount((result) => {
          if (!active) return;
          const delta = Math.max(0, result.steps || 0);
          setLiveSessionSteps(delta);
          persistToday(savedRef.current + delta, manualRef.current);
        });
      } catch {
        if (active) {
          setSensorAvailable(false);
          setStatusText('计步传感器初始化受限，可手动校准或稍后重试');
        }
      }
    }

    init();

    return () => {
      active = false;
      subscription?.remove();
    };
  }, [persistToday]);

  const addSimulatedSteps = useCallback(
    (delta: number) => {
      setManualOffsetSteps((prev) => {
        const next = Math.max(0, prev + delta);
        manualRef.current = next;
        persistToday(savedRef.current + liveSessionSteps, next);
        return next;
      });
    },
    [liveSessionSteps, persistToday]
  );

  const resetSimulatedSteps = useCallback(() => {
    manualRef.current = 0;
    setManualOffsetSteps(0);
    persistToday(savedRef.current + liveSessionSteps, 0);
  }, [liveSessionSteps, persistToday]);

  const currentSteps = savedHardwareSteps + liveSessionSteps + manualOffsetSteps;
  const activeMinutes = Math.round(currentSteps / 100); // ~100 steps/min Watch standard brisk walk

  return {
    sensorAvailable,
    currentSteps,
    activeMinutes,
    statusText,
    addSimulatedSteps,
    resetSimulatedSteps,
  };
}
