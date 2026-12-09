import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchDirectOpenMeteoButler } from './weatherButlerService';
import {
  ActiveRouteSession,
  AppReleaseInfo,
  ClientConfig,
  CloudSyncState,
  DailyStepRecord,
  IntensityMode,
  MealMode,
  Poi,
  PoiMythSection,
  PoiPopularity,
  PoiSortMode,
  RoutePlan,
  StrideProfile,
  TransitDetail,
  TravelButlerReport,
  TravelMode,
  TravelOption,
  VisitedSpot,
} from '../types';

const STORAGE_SERVER_URL = '@wander_step:server_url';

const DEFAULT_CLOUD_SERVER_URL = 'http://177.0.143.62:3001';

function getDefaultServerUrl() {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.startsWith('http')) {
    return envUrl.replace(/\/+$/, '');
  }
  return DEFAULT_CLOUD_SERVER_URL;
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
  sort?: PoiSortMode;
  page?: number;
  pageSize?: number;
  strideCm?: number;
}): Promise<{
  source: 'amap' | 'osm' | 'empty';
  scope?: 'nearby' | 'city';
  sort?: PoiSortMode;
  page?: number;
  totalCount?: number;
  hasMore?: boolean;
  location: { city: string; district: string; address: string };
  pois: Poi[];
  emptyReason?: string;
  hint?: string;
}> {
  const q = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    scope: params.scope || 'nearby',
    sort: params.sort || 'default',
    page: String(params.page || 1),
    pageSize: String(params.pageSize || 25),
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
  myths?: PoiMythSection;
  nearbyAttractions?: Poi[];
  nearbyScenicAreas?: Poi[];
  popularity?: PoiPopularity;
}

export async function fetchPoiDetail(poi: Poi, city: string): Promise<{ detail: PoiRichDetail }> {
  return apiFetch('/api/poi-detail', {
    method: 'POST',
    body: JSON.stringify({ poi, city }),
  });
}

export async function reportPoiCompletion(poi: {
  id?: string;
  name: string;
  city?: string;
  category?: string;
}): Promise<{ popularity?: PoiPopularity }> {
  return apiFetch('/api/poi/completion', {
    method: 'POST',
    body: JSON.stringify({
      poiId: poi.id || '',
      name: poi.name,
      city: poi.city || '',
      category: poi.category || 'attraction',
    }),
  });
}

export async function fetchWeatherButler(params: {
  lat: number;
  lng: number;
  city?: string;
  date?: string;
  travelMode?: TravelMode;
}): Promise<{ butler: TravelButlerReport }> {
  const q = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
  });
  if (params.city && params.city.trim()) q.set('city', params.city.trim());
  if (params.date && params.date.trim()) q.set('date', params.date.trim());
  if (params.travelMode) q.set('travelMode', params.travelMode);
  try {
    return await apiFetch<{ butler: TravelButlerReport }>(`/api/weather-butler?${q.toString()}`);
  } catch {
    const direct = await fetchDirectOpenMeteoButler(params);
    return { butler: direct };
  }
}

export async function createRoutePlan(body: {
  lat: number;
  lng: number;
  city?: string;
  intensity: IntensityMode;
  travelMode?: TravelMode;
  mealMode?: MealMode;
  departureDate?: string;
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

export interface RecalcSegmentItem {
  id: string;
  transitDetail?: TransitDetail | null;
  travelOptions?: TravelOption[];
  walkFromPrevMeters: number;
  walkFromPrevMinutes: number;
  walkFromPrevSteps: number;
}

export async function recalculatePlanSegments(body: {
  originLat: number;
  originLng: number;
  city?: string;
  strideCm: number;
  stops: { id: string; lat: number; lng: number; transitMode?: string }[];
}): Promise<{ segments: RecalcSegmentItem[] }> {
  return apiFetch('/api/plan/recalculate', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function fetchCloudSyncState(deviceId: string): Promise<{ state: CloudSyncState }> {
  const q = new URLSearchParams({ deviceId });
  return apiFetch(`/api/sync/state?${q.toString()}`);
}

export async function uploadCloudSyncPayload(body: {
  deviceId: string;
  strideCm: number;
  strideProfile?: StrideProfile | null;
  visitedSpots?: VisitedSpot[];
  removedVisitedKeys?: string[];
  savedPlans?: RoutePlan[];
  removedPlanIds?: string[];
  activeSession?: ActiveRouteSession | null;
  activeSessionUpdatedAt?: string;
  syncTrigger?: 'realtime' | 'background_idle' | 'daily_dawn';
}): Promise<{ state: CloudSyncState; syncedAt: string }> {
  return apiFetch('/api/sync/upload', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function fetchVisitedSpotsByCity(
  deviceId: string,
  city?: string
): Promise<{ visits: VisitedSpot[] }> {
  const q = new URLSearchParams({ deviceId });
  if (city && city.trim()) q.set('city', city.trim());
  return apiFetch(`/api/visits?${q.toString()}`);
}

export async function fetchLatestAppRelease(
  force = false
): Promise<{ release: AppReleaseInfo | null }> {
  return apiFetch(`/api/app/latest-release${force ? '?force=1' : ''}`);
}
