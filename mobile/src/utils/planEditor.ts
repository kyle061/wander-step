import { PlanStop, Poi, RoutePlan, TravelOption } from '../types';
import {
  computeLiveDistanceAndSteps,
  formatDistanceShort,
  hasValidCoordinates,
} from './distanceSteps';

function buildTravelOptionsForSegment(
  prevPoint: { lat: number; lng: number },
  target: { lat: number; lng: number },
  strideCm: number,
  preferredMode?: 'walk' | 'subway' | 'taxi'
): {
  walkMeters: number;
  walkMinutes: number;
  walkSteps: number;
  defaultMode: 'walk' | 'subway' | 'taxi';
  options: TravelOption[];
} {
  const calc = computeLiveDistanceAndSteps(prevPoint, target, strideCm, 1200);
  const walkMeters = calc.roadMeters;
  const walkMinutes = calc.walkMinutes;
  const walkSteps = calc.walkSteps;
  const transitMinutes = calc.transitMinutes;
  const driveMinutes = calc.driveMinutes;
  const driveMeters = Math.max(walkMeters, Math.round(calc.straightMeters * 1.28));
  const transitWalkSteps = Math.max(250, Math.round(walkSteps * 0.25));

  const autoMode: 'walk' | 'subway' | 'taxi' =
    walkMeters > 8000 ? 'taxi' : walkMeters > 2200 ? 'subway' : 'walk';
  const activeMode = preferredMode || autoMode;

  const options: TravelOption[] = [
    {
      mode: 'walk',
      label: '步行',
      durationMinutes: walkMinutes,
      distanceMeters: walkMeters,
      walkSteps,
      summary: `步行约 ${walkMinutes} 分钟（${formatDistanceShort(walkMeters)} · 约 ${walkSteps.toLocaleString()} 步）`,
      detailText: `全程步行约 ${formatDistanceShort(walkMeters)}，预计 ${walkMinutes} 分钟，约 ${walkSteps.toLocaleString()} 步`,
      recommended: activeMode === 'walk',
    },
    {
      mode: 'subway',
      label: '地铁公交',
      durationMinutes: transitMinutes,
      distanceMeters: walkMeters,
      walkSteps: transitWalkSteps,
      summary: `地铁/公交约 ${transitMinutes} 分钟（含接驳步行）`,
      detailText: `建议乘地铁或公交约 ${transitMinutes} 分钟（含进出站接驳步行约 ${transitWalkSteps.toLocaleString()} 步），点击下方导航查看实时换乘`,
      recommended: activeMode === 'subway',
    },
    {
      mode: 'taxi',
      label: '开车自驾',
      durationMinutes: driveMinutes,
      distanceMeters: driveMeters,
      walkSteps: 120,
      summary: `驾车/打车约 ${driveMinutes} 分钟（${formatDistanceShort(driveMeters)}）`,
      detailText: `驾车约 ${formatDistanceShort(driveMeters)}，预计 ${driveMinutes} 分钟（实时路况可在高德导航中同步查看）`,
      recommended: activeMode === 'taxi',
    },
  ];

  return {
    walkMeters,
    walkMinutes,
    walkSteps,
    defaultMode: activeMode,
    options,
  };
}

/**
 * Convert a regular POI into a PlanStop so it can be added or swapped into a RoutePlan.
 */
export function createPlanStopFromPoi(
  poi: Poi,
  order: number,
  prevPoint: { lat: number; lng: number },
  strideCm: number
): PlanStop {
  const seg = buildTravelOptionsForSegment(prevPoint, poi, strideCm);
  const venueExploreSteps = poi.category === 'food' ? 450 : 2200;
  const isSubwayOrDrive = seg.defaultMode !== 'walk';
  const walkStepsForMode =
    seg.defaultMode === 'walk'
      ? seg.walkSteps
      : seg.defaultMode === 'subway'
      ? Math.max(250, Math.round(seg.walkSteps * 0.25))
      : 120;

  return {
    ...poi,
    order,
    arrivalTime: '自由安排',
    departureTime: '顺路衔接',
    stayMinutes: poi.category === 'food' ? 50 : 75,
    transitMode: seg.defaultMode,
    needsSubway: seg.defaultMode === 'subway',
    transitDistanceMeters: seg.walkMeters,
    travelOptions: seg.options,
    transitLabel:
      seg.defaultMode === 'taxi'
        ? '开车自驾'
        : seg.defaultMode === 'subway'
        ? '地铁公交'
        : '直接步行',
    transitAdvice:
      seg.options.find((o) => o.mode === seg.defaultMode)?.detailText ||
      (isSubwayOrDrive ? '建议乘车前往' : '顺路步行可达'),
    walkFromPrevMeters: seg.walkMeters,
    walkFromPrevMinutes: seg.walkMinutes,
    walkFromPrevSteps: walkStepsForMode,
    venueExploreSteps,
    segmentTotalSteps: walkStepsForMode + venueExploreSteps,
    highlight: poi.signature || (poi.category === 'food' ? '口碑特色美食，值得打卡' : '热门精选景点，顺路游览'),
    tip: poi.address ? `地址：${poi.address}` : '可点击右侧高德导航一键出发',
  };
}

/**
 * Recalculate stop order, segment distances/steps/options (only for changed links),
 * and overall plan metrics after adding, removing, replacing, reordering, or switching travel mode.
 */
export function rebuildPlanAfterMutation(
  prevPlan: RoutePlan,
  nextStops: PlanStop[],
  origin: { lat: number; lng: number },
  strideCm: number,
  recalcFromIndex = 0
): RoutePlan {
  const safeOrigin = hasValidCoordinates(origin)
    ? origin
    : nextStops[0]
    ? { lat: nextStops[0].lat, lng: nextStops[0].lng }
    : { lat: 0, lng: 0 };

  let totalWalkMeters = 0;
  let totalWalkMinutes = 0;
  let totalEstimatedSteps = 0;
  let foodCount = 0;
  let spotCount = 0;

  const rebuiltStops: PlanStop[] = nextStops.map((stop, idx) => {
    const prevPoint =
      idx === 0
        ? safeOrigin
        : { lat: nextStops[idx - 1].lat, lng: nextStops[idx - 1].lng };

    const needsRecalc = idx >= recalcFromIndex || !stop.travelOptions || stop.travelOptions.length === 0;
    let updated: PlanStop = {
      ...stop,
      order: idx + 1,
    };

    if (needsRecalc) {
      const seg = buildTravelOptionsForSegment(prevPoint, stop, strideCm, stop.transitMode);
      const activeOpt =
        seg.options.find((o) => o.mode === (stop.transitMode || seg.defaultMode)) || seg.options[0];
      const activeMode = activeOpt.mode;
      const venueExploreSteps = stop.venueExploreSteps || (stop.category === 'food' ? 450 : 2200);
      updated = {
        ...updated,
        transitMode: activeMode,
        needsSubway: activeMode === 'subway',
        transitDistanceMeters: seg.walkMeters,
        travelOptions: seg.options,
        walkFromPrevMeters: seg.walkMeters,
        walkFromPrevMinutes: activeMode === 'walk' ? seg.walkMinutes : activeOpt.durationMinutes,
        walkFromPrevSteps: activeOpt.walkSteps,
        venueExploreSteps,
        segmentTotalSteps: activeOpt.walkSteps + venueExploreSteps,
      };
    } else {
      const activeMode = stop.transitMode || (stop.needsSubway ? 'subway' : 'walk');
      const activeOpt = stop.travelOptions?.find((o) => o.mode === activeMode);
      const walkSteps = activeOpt ? activeOpt.walkSteps : stop.walkFromPrevSteps;
      const venueExploreSteps = stop.venueExploreSteps || (stop.category === 'food' ? 450 : 2200);
      updated = {
        ...updated,
        transitMode: activeMode,
        needsSubway: activeMode === 'subway',
        walkFromPrevSteps: walkSteps,
        segmentTotalSteps: walkSteps + venueExploreSteps,
      };
    }

    if (updated.category === 'food') foodCount += 1;
    else spotCount += 1;

    totalWalkMeters += updated.walkFromPrevMeters || 0;
    totalWalkMinutes += updated.walkFromPrevMinutes || 0;
    totalEstimatedSteps += updated.segmentTotalSteps || 0;

    return updated;
  });

  const strideM = Math.max(45, Math.min(110, strideCm || 72)) / 100;
  const totalDistanceWithExploreKm = Number(((totalEstimatedSteps * strideM) / 1000).toFixed(1));
  const totalWalkKm = Number((totalWalkMeters / 1000).toFixed(1));

  return {
    ...prevPlan,
    stops: rebuiltStops,
    metrics: {
      ...prevPlan.metrics,
      totalStops: rebuiltStops.length,
      foodCount,
      spotCount,
      totalWalkMeters,
      totalWalkKm,
      totalWalkMinutes,
      totalEstimatedSteps,
      totalDistanceWithExploreKm,
      estimatedCalories: Math.round(totalEstimatedSteps * 0.042),
      strideCm: strideCm || prevPlan.metrics.strideCm || 72,
    },
  };
}
