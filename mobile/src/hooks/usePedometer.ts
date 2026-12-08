import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pedometer } from 'expo-sensors';

const STORAGE_ACTIVE_ROUTE_STEPS = '@wander_step:active_route_steps_v1';
const STORAGE_ROUTE_STEPS_MAP = '@wander_step:local_route_steps_map_v1';

interface StoredActiveRouteSteps {
  sessionKey: string;
  planId: string;
  accumulatedSteps: number;
  updatedAt: string;
}

export async function loadLocalRouteStepsMap(): Promise<Record<string, number>> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_ROUTE_STEPS_MAP);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

async function saveLocalRouteStepsForPlan(planId: string, steps: number): Promise<void> {
  if (!planId || steps <= 0) return;
  try {
    const map = await loadLocalRouteStepsMap();
    map[planId] = Math.max(map[planId] || 0, Math.round(steps));
    await AsyncStorage.setItem(STORAGE_ROUTE_STEPS_MAP, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/**
 * Active-route-only, 100% local-device pedometer:
 * - NEVER uploads step counts to any server.
 * - Only activates hardware step counting while a route is explicitly started ("开启此路线").
 * - Counts EVERY real step walked during the active route — including detours like going to
 *   the restroom, grabbing coffee, or exploring side alleys.
 * - Persists active route steps locally across app restarts, and saves local footprint steps
 *   per planId.
 */
export function usePedometer(options?: {
  isTracking?: boolean;
  sessionKey?: string | null;
  planId?: string | null;
}) {
  const isTracking = Boolean(options?.isTracking);
  const sessionKey = options?.sessionKey || null;
  const planId = options?.planId || null;

  const [sensorAvailable, setSensorAvailable] = useState<boolean>(false);
  const [savedRouteSteps, setSavedRouteSteps] = useState<number>(0);
  const [liveDeltaSteps, setLiveDeltaSteps] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('开启路线后自动启用本地实时计步（不上传服务器）');

  const baseStepsRef = useRef<number>(0);
  const lastLiveDeltaRef = useRef<number>(0);

  const persistActiveSteps = useCallback(
    async (key: string, pid: string, total: number) => {
      const safeTotal = Math.max(0, Math.round(total));
      const payload: StoredActiveRouteSteps = {
        sessionKey: key,
        planId: pid,
        accumulatedSteps: safeTotal,
        updatedAt: new Date().toISOString(),
      };
      try {
        await AsyncStorage.setItem(STORAGE_ACTIVE_ROUTE_STEPS, JSON.stringify(payload));
      } catch {
        // ignore
      }
      if (pid) {
        saveLocalRouteStepsForPlan(pid, safeTotal).catch(() => {});
      }
    },
    []
  );

  useEffect(() => {
    let subscription: { remove: () => void } | null = null;
    let active = true;

    // Only track steps when a route is actively started!
    if (!isTracking || !sessionKey || !planId) {
      baseStepsRef.current = 0;
      lastLiveDeltaRef.current = 0;
      setSavedRouteSteps(0);
      setLiveDeltaSteps(0);
      setStatusText('开启路线后自动启用本地实时计步（不上传服务器）');
      return;
    }

    async function startRoutePedometer() {
      // 1. Restore any previously accumulated steps for this exact active route session
      let restored = 0;
      try {
        const raw = await AsyncStorage.getItem(STORAGE_ACTIVE_ROUTE_STEPS);
        if (raw) {
          const parsed: StoredActiveRouteSteps = JSON.parse(raw);
          if (parsed.sessionKey === sessionKey) {
            restored = Math.max(0, parsed.accumulatedSteps || 0);
          }
        }
      } catch {
        // ignore
      }

      if (!active) return;
      baseStepsRef.current = restored;
      lastLiveDeltaRef.current = 0;
      setSavedRouteSteps(restored);
      setLiveDeltaSteps(0);

      if (Platform.OS === 'web') {
        setSensorAvailable(false);
        setStatusText('Web 预览模式（真机开启路线后自动实时计步）');
        return;
      }

      try {
        const available = await Pedometer.isAvailableAsync();
        if (!active) return;
        setSensorAvailable(available);

        if (!available) {
          setStatusText('当前设备未检测到硬件计步传感器');
          return;
        }

        try {
          const perm = await Pedometer.requestPermissionsAsync();
          if (active && perm.status !== 'granted') {
            setStatusText('未授予健身运动权限，请在系统设置开启以实时记录路线步数');
            return;
          }
        } catch {
          // Older Android versions do not require runtime permission
        }

        setStatusText('路线计步中（仅本地实时统计，含中途绕路/洗手间全部步数）');

        subscription = Pedometer.watchStepCount((result) => {
          if (!active) return;
          const delta = Math.max(0, Math.round(result.steps || 0));
          lastLiveDeltaRef.current = delta;
          setLiveDeltaSteps(delta);
          persistActiveSteps(sessionKey!, planId!, baseStepsRef.current + delta);
        });
      } catch {
        if (active) {
          setSensorAvailable(false);
          setStatusText('计步传感器初始化受限，稍后重试');
        }
      }
    }

    startRoutePedometer();

    return () => {
      active = false;
      subscription?.remove();
      if (sessionKey && planId) {
        const finalTotal = baseStepsRef.current + lastLiveDeltaRef.current;
        if (finalTotal > 0) {
          persistActiveSteps(sessionKey, planId, finalTotal).catch(() => {});
        }
      }
    };
  }, [isTracking, sessionKey, planId, persistActiveSteps]);

  const currentSteps = isTracking ? savedRouteSteps + liveDeltaSteps : 0;
  const activeMinutes = Math.round(currentSteps / 100);

  return {
    sensorAvailable,
    isTracking,
    currentSteps,
    activeMinutes,
    statusText,
  };
}
