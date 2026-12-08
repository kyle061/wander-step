import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as Location from 'expo-location';
import { LocationInfo } from '../types';

export interface CityPreset {
  id: string;
  label: string;
  city: string;
  district: string;
  lat: number;
  lng: number;
}

export const CITY_PRESETS: CityPreset[] = [
  { id: 'hangzhou', label: '杭州 · 西湖/钱江', city: '杭州市', district: '上城区', lat: 30.2460, lng: 120.2100 },
  { id: 'chengdu', label: '成都 · 春熙路', city: '成都市', district: '锦江区', lat: 30.6574, lng: 104.0658 },
  { id: 'beijing', label: '北京 · 故宫/景山', city: '北京市', district: '东城区', lat: 39.9163, lng: 116.3972 },
  { id: 'shanghai', label: '上海 · 外滩/黄浦', city: '上海市', district: '黄浦区', lat: 31.2304, lng: 121.4737 },
];

export type GpsPermissionState = 'checking' | 'granted' | 'denied' | 'undetermined' | 'services_off';

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('GPS 信号较弱，定位超时')), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function useLocation() {
  // ZERO hardcoded default coordinates/district: always wait for real-time phone GPS!
  const [location, setLocation] = useState<LocationInfo>({
    lat: 0,
    lng: 0,
    city: '',
    district: '',
    address: '正在获取实时 GPS 定位...',
    isSimulated: false,
  });
  const [permissionStatus, setPermissionStatus] = useState<GpsPermissionState>('checking');
  const [canAskAgain, setCanAskAgain] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const openLocationSettings = useCallback(() => {
    Linking.openSettings().catch(() => {});
  }, []);

  const locateGps = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Check & request foreground GPS permission
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        perm = await Location.requestForegroundPermissionsAsync();
      }
      setCanAskAgain(perm.canAskAgain ?? true);

      if (perm.status !== 'granted') {
        setPermissionStatus('denied');
        setError('未获得手机 GPS 定位权限，请点击下方按钮开启定位权限');
        return;
      }

      // 2. Check if system GPS switch is enabled
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        setPermissionStatus('services_off');
        setError('手机系统定位服务未开启，请在系统设置中打开位置信息');
        return;
      }

      setPermissionStatus('granted');

      // 3. Fast lock via last known position first (works instantly indoors)
      let gotFix = false;
      try {
        const lastKnown = await Location.getLastKnownPositionAsync({
          maxAge: 1000 * 60 * 30,
          requiredAccuracy: 1500,
        });
        if (lastKnown?.coords) {
          gotFix = true;
          setLocation({
            lat: Number(lastKnown.coords.latitude.toFixed(6)),
            lng: Number(lastKnown.coords.longitude.toFixed(6)),
            city: '',
            district: '',
            address: `GPS ${lastKnown.coords.latitude.toFixed(4)}, ${lastKnown.coords.longitude.toFixed(4)}`,
            isSimulated: false,
          });
        }
      } catch {
        // continue to fresh fix
      }

      // 4. Request fresh live GPS position (Balanced -> Low fallback indoors so OnePlus/ColorOS never stalls)
      try {
        const pos = await withTimeout(
          Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          }),
          8000
        );
        setLocation({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          city: '',
          district: '',
          address: `GPS ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
          isSimulated: false,
        });
      } catch (freshErr: any) {
        if (!gotFix) {
          try {
            const lowPos = await withTimeout(
              Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Low,
              }),
              5000
            );
            setLocation({
              lat: Number(lowPos.coords.latitude.toFixed(6)),
              lng: Number(lowPos.coords.longitude.toFixed(6)),
              city: '',
              district: '',
              address: `GPS ${lowPos.coords.latitude.toFixed(4)}, ${lowPos.coords.longitude.toFixed(4)}`,
              isSimulated: false,
            });
          } catch {
            setError(`室内 GPS 信号较弱（${freshErr?.message || '定位超时'}），请移步窗边重试或选择城市`);
          }
        }
      }
    } catch (err: any) {
      setError(`GPS 获取失败：${err?.message || '未知错误'}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const setCustomDestination = useCallback(
    (dest: { lat: number; lng: number; city: string; district: string; address: string }) => {
      setError(null);
      setLocation({
        lat: Number(dest.lat.toFixed(6)),
        lng: Number(dest.lng.toFixed(6)),
        city: dest.city,
        district: dest.district,
        address: dest.address,
        isSimulated: true,
      });
    },
    []
  );

  const selectPreset = useCallback((preset: CityPreset) => {
    setError(null);
    setLocation({
      lat: preset.lat,
      lng: preset.lng,
      city: preset.city,
      district: preset.district,
      address: `${preset.city}${preset.district}`,
      isSimulated: true,
    });
  }, []);

  const updateAddressMeta = useCallback((meta: { city: string; district: string; address: string }) => {
    setLocation((prev) => ({
      ...prev,
      city: meta.city || prev.city,
      // Always accept fresh district from backend ReverseGeocode so switching districts (e.g. 萧山区) updates immediately!
      district: meta.district !== undefined ? meta.district : prev.district,
      address: meta.address || prev.address,
    }));
  }, []);

  useEffect(() => {
    locateGps();
  }, [locateGps]);

  return {
    location,
    permissionStatus,
    canAskAgain,
    loading,
    error,
    locateGps,
    openLocationSettings,
    setCustomDestination,
    selectPreset,
    updateAddressMeta,
  };
}
