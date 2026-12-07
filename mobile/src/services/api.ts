import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { ClientConfig, IntensityMode, Poi, RoutePlan } from '../types';

const STORAGE_SERVER_URL = '@wander_step:server_url';

function getDefaultServerUrl() {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }
  if (Platform.OS === 'android') {
    // Android emulator loopback to host machine
    return 'http://10.0.2.2:3001';
  }
  return 'http://localhost:3001';
}

export async function getServerUrl(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(STORAGE_SERVER_URL);
    return saved || getDefaultServerUrl();
  } catch {
    return getDefaultServerUrl();
  }
}

export async function setServerUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/+$/, '');
  await AsyncStorage.setItem(STORAGE_SERVER_URL, cleaned);
  return cleaned;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = await getServerUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `请求失败 (HTTP ${res.status})`);
  }
  return data as T;
}

export async function fetchClientConfig(): Promise<ClientConfig> {
  return apiFetch<ClientConfig>('/api/client-config');
}

export async function geocodeDestination(query: string): Promise<{
  location: {
    lat: number;
    lng: number;
    city: string;
    district: string;
    address: string;
    source: string;
  };
}> {
  const q = new URLSearchParams({ query: query.trim() });
  return apiFetch(`/api/geocode?${q.toString()}`);
}

export async function fetchNearby(params: {
  lat: number;
  lng: number;
  keyword?: string;
  scope?: 'nearby' | 'city';
  city?: string;
  page?: number;
  pageSize?: number;
  strideCm?: number;
}): Promise<{
  source: 'amap' | 'osm' | 'empty';
  scope?: 'nearby' | 'city';
  page?: number;
  hasMore?: boolean;
  location: { city: string; district: string; address: string };
  pois: Poi[];
  hint?: string;
}> {
  const q = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    scope: params.scope || 'nearby',
    page: String(params.page || 1),
    pageSize: String(params.pageSize || 15),
    strideCm: String(params.strideCm || 72),
  });
  if (params.keyword && params.keyword.trim()) {
    q.set('keyword', params.keyword.trim());
  }
  if (params.city && params.city.trim()) {
    q.set('city', params.city.trim());
  }
  return apiFetch(`/api/nearby?${q.toString()}`);
}

export interface PoiRichDetail {
  name: string;
  category: string;
  photos: string[];
  intro: string;
  highlights: string[];
  bestTime: string;
  tips: string;
  baikeMatched: boolean;
  aiEnhanced: boolean;
}

export async function fetchPoiDetail(poi: Poi, city: string): Promise<{ detail: PoiRichDetail }> {
  return apiFetch('/api/poi-detail', {
    method: 'POST',
    body: JSON.stringify({ poi, city }),
  });
}

export async function createRoutePlan(body: {
  lat: number;
  lng: number;
  city?: string;
  intensity: IntensityMode;
  selectedPoiIds: string[];
  userPreference?: string;
  strideCm: number;
  pois?: Poi[];
}): Promise<{ plan: RoutePlan }> {
  return apiFetch('/api/plan', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function syncStepsToServer(body: {
  deviceId: string;
  currentSteps: number;
  plannedSteps: number;
  strideCm: number;
  completedStopIds: string[];
}) {
  return apiFetch('/api/steps/sync', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
