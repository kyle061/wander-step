export type PoiCategory = 'food' | 'attraction';

export type PoiSortMode = 'default' | 'rating' | 'popular';

export type IntensityMode = 'high' | 'balanced' | 'relaxed' | 'foodie';

export type TravelMode = 'auto' | 'walk' | 'transit' | 'drive' | 'roadtrip';

export type MealMode = 'auto' | 'none' | 'one_meal' | 'foodie';

export interface TravelOption {
  mode: 'walk' | 'subway' | 'taxi';
  label: string;
  durationMinutes: number;
  distanceMeters: number;
  walkSteps: number;
  summary: string;
  detailText?: string;
  trafficStatus?: string;
  congestionMeters?: number;
  trafficLights?: number;
  tollYuan?: number;
  polyline?: [number, number][];
  recommended?: boolean;
}

export interface DailyWeatherForecast {
  date: string;
  weekdayLabel: string;
  daysAhead: number;
  weatherCode: number;
  condition: string;
  icon: string;
  tempMin: number;
  tempMax: number;
  apparentMin: number;
  apparentMax: number;
  rainProb: number;
  rainMm: number;
  uvIndexMax: number;
  windSpeedKmh: number;
}

export interface TravelButlerReport {
  city: string;
  date: string;
  weekdayLabel: string;
  daysAhead: number;
  source: string;
  weather: DailyWeatherForecast;
  weeklyPreview?: DailyWeatherForecast[];
  needsUmbrella: boolean;
  needsSunscreen: boolean;
  uvLevel: string;
  outfitAdvice: string;
  umbrellaAdvice: string;
  sunscreenAdvice: string;
  travelModeAdvice: string;
  butlerSummary: string;
  packingChecklist: string[];
}

export interface PoiExternalLinks {
  xiaohongshuApp: string;
  xiaohongshuWeb: string;
  dianpingApp: string;
  dianpingWeb: string;
}

export interface PoiPopularitySource {
  platform: 'local' | 'amap' | 'dianping';
  label: string;
  count: number;
}

export interface PoiPopularity {
  localCompletions: number;
  amapHeat: number;
  dianpingHeat: number;
  totalHeat: number;
  displayText: string;
  sources: PoiPopularitySource[];
}

export interface PoiMythStory {
  title: string;
  era: string;
  characters: string[];
  summary: string;
}

export interface PoiMythSection {
  hasMyths: boolean;
  sectionTitle: string;
  stories: PoiMythStory[];
}

export interface Poi {
  id: string;
  name: string;
  category: PoiCategory;
  badge: string;
  rating: number;
  avgPrice: number;
  address: string;
  tel?: string;
  businessArea?: string;
  tags: string[];
  signature: string;
  imageUrl?: string;
  photos?: string[];
  lat: number;
  lng: number;
  distanceMeters: number;
  estimatedWalkSteps: number;
  links?: PoiExternalLinks;
  popularity?: PoiPopularity;
}

export interface LocationInfo {
  lat: number;
  lng: number;
  city: string;
  district: string;
  address: string;
  isSimulated: boolean;
}

export interface TransitLegDetail {
  lineName: string;
  lineColor?: string;
  direction?: string;
  departureStop: string;
  arrivalStop: string;
  entrance?: string;
  exit?: string;
  stopCount: number;
  rideMinutes: number;
  isMetro?: boolean;
  polyline?: [number, number][];
}

export interface TransitDetail {
  mode: 'walk' | 'subway' | 'bus' | 'taxi';
  lines: string[];
  legs: TransitLegDetail[];
  walkPolylines?: [number, number][][];
  rideMinutes: number;
  walkMinutes: number;
  walkMeters: number;
  totalMinutes: number;
  howToRide: string;
}

export interface PlanStop extends Poi {
  order: number;
  arrivalTime: string;
  departureTime: string;
  stayMinutes: number;
  transitMode?: 'walk' | 'subway' | 'taxi';
  needsSubway?: boolean;
  transitDistanceMeters?: number;
  transitDetail?: TransitDetail;
  travelOptions?: TravelOption[];
  transitLabel?: string;
  transitAdvice?: string;
  walkFromPrevMeters: number;
  walkFromPrevMinutes: number;
  walkFromPrevSteps: number;
  venueExploreSteps: number;
  segmentTotalSteps: number;
  highlight: string;
  tip: string;
}

export interface RoutePlan {
  id: string;
  title: string;
  summary: string;
  paceAdvice: string;
  city: string;
  intensity: IntensityMode;
  intensityLabel: string;
  travelMode?: TravelMode;
  mealMode?: MealMode;
  isRoadTrip?: boolean;
  departureDate?: string;
  weatherButler?: TravelButlerReport | null;
  aiPowered: boolean;
  aiError?: string | null;
  createdAt: string;
  metrics: {
    totalStops: number;
    foodCount: number;
    spotCount: number;
    totalWalkMeters: number;
    totalWalkKm: number;
    totalWalkMinutes: number;
    totalEstimatedSteps: number;
    totalDistanceWithExploreKm: number;
    estimatedCalories: number;
    strideCm: number;
  };
  stops: PlanStop[];
}

export interface ClientConfig {
  aiConfigured: boolean;
  amapConfigured: boolean;
  amapJsApiKey: string;
  amapJsSecurityCode: string;
  defaultStrideCm: number;
}

export interface VisitedSpot {
  key: string;
  poiId: string;
  name: string;
  city: string;
  district?: string;
  category: PoiCategory;
  address?: string;
  imageUrl?: string;
  lat: number;
  lng: number;
  firstVisitedAt: string;
  lastVisitedAt: string;
  visitCount: number;
  source: 'auto' | 'manual';
  routeTitle?: string;
}

export interface DailyStepRecord {
  date: string;
  steps: number;
  plannedSteps: number;
  strideCm: number;
  distanceKm?: number;
  caloriesBurned?: number;
  completedStopIds: string[];
  updatedAt: string;
}

export type LiveDisplayMode = 'dynamic_island' | 'ongoing_notification' | 'banner';

export interface ActiveRouteSession {
  isActive: boolean;
  planId: string;
  plan: RoutePlan;
  startedAt: string;
  completedStopIds: string[];
  autoCheckedStopIds: string[];
  lastAutoCheckedStopId?: string | null;
  lastAutoCheckedAt?: string | null;
  liveMode: LiveDisplayMode;
  updatedAt: string;
}

export type StrideCalibrationSource =
  | 'health_connect'
  | 'apple_health'
  | 'motion_gps'
  | 'default';

export interface StrideCalibrationSample {
  date: string;
  steps: number;
  distanceMeters: number;
  strideCm: number;
  source: StrideCalibrationSource;
}

export interface StrideProfile {
  strideCm: number;
  source: StrideCalibrationSource;
  permissionStatus: 'granted' | 'denied' | 'unavailable' | 'undetermined';
  comparedDays: number;
  sampleCount: number;
  totalMatchedMeters: number;
  totalMatchedSteps: number;
  statusMessage: string;
  calibratedAt: string | null;
  samples?: StrideCalibrationSample[];
}

export interface CloudSyncState {
  deviceId: string;
  strideCm: number;
  strideProfile?: StrideProfile | null;
  visitedSpots: VisitedSpot[];
  dailySteps: Record<string, DailyStepRecord>;
  dailyStepsHistory: DailyStepRecord[];
  savedPlans: RoutePlan[];
  activeSession: ActiveRouteSession | null;
  lastSyncedAt: string | null;
  lastDailyAutoSyncDate: string | null;
}

export interface AppReleaseInfo {
  tagName: string;
  name: string;
  version: string;
  buildCode: number;
  releaseNotes: string;
  publishedAt: string | null;
  releasePageUrl: string;
  androidApkUrl: string;
  androidApkName: string;
  androidApkSize: number;
  iosIpaUrl: string;
  iosIpaName: string;
}
