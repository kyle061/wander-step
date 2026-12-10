import React, { useMemo } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { PlanStop } from '../types';
import { theme } from '../theme';

interface Props {
  origin: { lat: number; lng: number };
  stops: PlanStop[];
}

export function resolveFallbackLineColor(lineName: string, isMetro?: boolean): string {
  if (!isMetro && !/(地铁|轨道|轻轨|号线)/.test(lineName)) {
    if (lineName.includes('快速公交') || lineName.toUpperCase().includes('BRT')) return '#0EA5E9';
    return '#2563EB';
  }
  const m = lineName.match(/(\d+)\s*号线/);
  const map: Record<string, string> = {
    '1': '#E4002B',
    '2': '#F58220',
    '3': '#EAB308',
    '4': '#009A44',
    '5': '#00A9E0',
    '6': '#0057B8',
    '7': '#7B3F9E',
    '8': '#C8102E',
    '9': '#B45309',
    '10': '#D97706',
    '11': '#9333EA',
    '12': '#0D9488',
    '13': '#EC4899',
    '14': '#65A30D',
    '15': '#6366F1',
    '16': '#EA580C',
    '17': '#0284C7',
    '18': '#15803D',
    '19': '#00B2A9',
  };
  if (m && map[m[1]]) return map[m[1]];
  if (lineName.includes('机场') || lineName.includes('快线')) return '#00B2A9';
  return '#2563EB';
}

/**
 * Launches 高德地图 directly into the right transport mode:
 * - walk: t=2 (步行)
 * - subway: t=1 (公交/地铁)
 * - taxi: t=0 (驾车/打车)
 */
export async function openAmapNavigation(
  lat: number,
  lng: number,
  name: string,
  mode: 'walk' | 'subway' | 'taxi' = 'walk',
  origin?: { lat: number; lng: number } | null
) {
  const encodedName = encodeURIComponent(name);
  const encodedOriginName = encodeURIComponent('我的位置');
  const tCode = mode === 'subway' ? 1 : mode === 'taxi' ? 0 : 2;
  const webMode = mode === 'subway' ? 'bus' : mode === 'taxi' ? 'car' : 'walk';

  const originQueryNative = origin
    ? `&slat=${origin.lat}&slon=${origin.lng}&sname=${encodedOriginName}`
    : '';
  const originQueryWeb = origin
    ? `from=${origin.lng},${origin.lat},${encodedOriginName}&`
    : '';

  const nativeUrl =
    Platform.OS === 'ios'
      ? `iosamap://path?sourceApplication=wanderstep${originQueryNative}&dlat=${lat}&dlon=${lng}&dname=${encodedName}&dev=0&t=${tCode}`
      : `amapuri://route/plan/?sourceApplication=wanderstep${originQueryNative}&dlat=${lat}&dlon=${lng}&dname=${encodedName}&dev=0&t=${tCode}`;
  const webUrl = `https://uri.amap.com/navigation?${originQueryWeb}to=${lng},${lat},${encodedName}&mode=${webMode}&callnative=1`;

  if (Platform.OS === 'web') {
    Linking.openURL(webUrl);
    return;
  }

  try {
    await Linking.openURL(nativeUrl);
  } catch {
    await Linking.openURL(webUrl);
  }
}

function buildMapHtml(origin: { lat: number; lng: number }, stops: PlanStop[]) {
  const safeOrigin = JSON.stringify(origin);
  const safeStops = JSON.stringify(
    stops.map((s) => {
      const mode = s.transitMode || (s.needsSubway ? 'subway' : 'walk');
      const walkOpt = s.travelOptions?.find((o) => o.mode === 'walk');
      const driveOpt = s.travelOptions?.find((o) => o.mode === 'taxi');
      const legs = (s.transitDetail?.legs || []).map((leg) => ({
        lineName: leg.lineName,
        lineColor: leg.lineColor || resolveFallbackLineColor(leg.lineName, leg.isMetro),
        departureStop: leg.departureStop,
        arrivalStop: leg.arrivalStop,
        stopCount: leg.stopCount,
        isMetro: Boolean(leg.isMetro),
        polyline: leg.polyline || [],
      }));
      return {
        order: s.order,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        category: s.category,
        transitMode: mode,
        walkPolyline: walkOpt?.polyline || [],
        drivePolyline: driveOpt?.polyline || [],
        walkTransferPolylines: s.transitDetail?.walkPolylines || [],
        transitLegs: legs,
      };
    })
  );

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://cdn.staticfile.net/leaflet/1.9.4/leaflet.min.css" />
  <script src="https://cdn.staticfile.net/leaflet/1.9.4/leaflet.min.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #EFECE3; }
    .pin {
      width: 26px; height: 26px; border-radius: 50%;
      color: #fff; font-weight: 800; font-size: 12px;
      display: flex; align-items: center; justify-content: center;
      border: 2.5px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.28);
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .pin-origin { width: 16px; height: 16px; background: #2563EB; }
    .pin-food { background: #D97706; }
    .pin-spot { background: #1E7A4C; }
    .line-tag {
      padding: 2px 6px;
      border-radius: 10px;
      color: #fff;
      font-weight: 800;
      font-size: 10px;
      white-space: nowrap;
      border: 1.5px solid #fff;
      box-shadow: 0 1px 5px rgba(0,0,0,0.32);
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
      display: inline-block;
      transform: translate(-50%, -50%);
    }
    .station-dot {
      width: 9px; height: 9px; border-radius: 50%;
      background: #fff; border: 2.5px solid #2563EB;
      box-shadow: 0 1px 3px rgba(0,0,0,0.3);
    }
    .leaflet-control-attribution { display: none !important; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const origin = ${safeOrigin};
    const stops = ${safeStops};

    const map = L.map('map', { zoomControl: false, attributionControl: false });
    L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
      subdomains: ['1', '2', '3', '4'],
      maxZoom: 18,
      minZoom: 3
    }).addTo(map);

    const bounds = [[origin.lat, origin.lng]];

    const originIcon = L.divIcon({
      className: '',
      html: '<div class="pin pin-origin"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8]
    });
    L.marker([origin.lat, origin.lng], { icon: originIcon })
      .addTo(map)
      .bindPopup('<b>当前起点</b>');

    let prev = [origin.lat, origin.lng];
    stops.forEach((s) => {
      const curr = [s.lat, s.lng];
      bounds.push(curr);

      const mode = s.transitMode || 'walk';

      if (mode === 'subway' && s.transitLegs && s.transitLegs.length > 0) {
        // 1. Draw dotted walking transfer segments
        if (s.walkTransferPolylines && s.walkTransferPolylines.length > 0) {
          s.walkTransferPolylines.forEach((wp) => {
            if (wp && wp.length >= 2) {
              wp.forEach((pt) => bounds.push(pt));
              L.polyline(wp, {
                color: '#C85A32',
                weight: 3,
                opacity: 0.85,
                dashArray: '4, 6'
              }).addTo(map);
            }
          });
        }

        // 2. Draw each transit leg trajectory in its official line color + line badge + station dots
        let drewRealLeg = false;
        s.transitLegs.forEach((leg) => {
          const color = leg.lineColor || '#2563EB';
          if (leg.polyline && leg.polyline.length >= 2) {
            drewRealLeg = true;
            leg.polyline.forEach((pt) => bounds.push(pt));
            // White casing underneath so colored line pops clearly over AMap tiles
            L.polyline(leg.polyline, {
              color: '#FFFFFF',
              weight: 8,
              opacity: 0.9,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(map);
            L.polyline(leg.polyline, {
              color: color,
              weight: 5,
              opacity: 0.96,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(map).bindPopup('<b>' + leg.lineName + '</b><br/>' + leg.departureStop + ' → ' + leg.arrivalStop + ' (' + leg.stopCount + '站)');

            // Midpoint line name pill on the trajectory
            const midPt = leg.polyline[Math.floor(leg.polyline.length / 2)];
            const shortLabel = leg.lineName.replace('地铁', '');
            L.marker(midPt, {
              interactive: false,
              icon: L.divIcon({
                className: '',
                html: '<div class="line-tag" style="background:' + color + ';">' + shortLabel + '</div>',
                iconSize: [0, 0]
              })
            }).addTo(map);

            // Departure & arrival station dots
            const startPt = leg.polyline[0];
            const endPt = leg.polyline[leg.polyline.length - 1];
            const dotIcon = L.divIcon({
              className: '',
              html: '<div class="station-dot" style="border-color:' + color + ';"></div>',
              iconSize: [9, 9],
              iconAnchor: [4.5, 4.5]
            });
            L.marker(startPt, { icon: dotIcon }).addTo(map).bindPopup('上车站：' + leg.departureStop);
            L.marker(endPt, { icon: dotIcon }).addTo(map).bindPopup('下车站：' + leg.arrivalStop);
          }
        });

        if (!drewRealLeg) {
          const fallbackColor = s.transitLegs[0].lineColor || '#2563EB';
          L.polyline([prev, curr], {
            color: fallbackColor,
            weight: 4.5,
            opacity: 0.92,
            dashArray: '8, 6'
          }).addTo(map);
        }
      } else if (mode === 'taxi') {
        const pts = (s.drivePolyline && s.drivePolyline.length >= 2) ? s.drivePolyline : [prev, curr];
        pts.forEach((pt) => bounds.push(pt));
        L.polyline(pts, {
          color: '#FFFFFF',
          weight: 7,
          opacity: 0.85
        }).addTo(map);
        L.polyline(pts, {
          color: '#0F766E',
          weight: 4.5,
          opacity: 0.94,
          dashArray: (s.drivePolyline && s.drivePolyline.length >= 2) ? null : '7, 7'
        }).addTo(map);
      } else if (mode === 'subway') {
        L.polyline([prev, curr], {
          color: '#2563EB',
          weight: 4,
          opacity: 0.9,
          dashArray: '7, 7'
        }).addTo(map);
      } else {
        const pts = (s.walkPolyline && s.walkPolyline.length >= 2) ? s.walkPolyline : [prev, curr];
        pts.forEach((pt) => bounds.push(pt));
        L.polyline(pts, {
          color: '#C85A32',
          weight: 4,
          opacity: 0.92
        }).addTo(map);
      }

      const icon = L.divIcon({
        className: '',
        html: '<div class="pin ' + (s.category === 'food' ? 'pin-food' : 'pin-spot') + '">' + s.order + '</div>',
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });
      L.marker(curr, { icon })
        .addTo(map)
        .bindPopup('<b>' + s.order + '. ' + s.name + '</b>');

      prev = curr;
    });

    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
  </script>
</body>
</html>`;
}

/**
 * Real interactive Chinese street & subway map showing authentic AMap trajectories:
 * - Public transit: official colored metro/bus track + midpoint line label + station dots + walk transfer dashes
 * - Driving: real road track in teal
 * - Walking: real walking track in terracotta
 */
export function RouteMapCard({ origin, stops }: Props) {
  // Quantize origin to ~110m (3 decimals) & build a primitive signature so pedometer ticks,
  // minor GPS drift, or parent re-renders NEVER recreate `source={{ html }}` or reload the WebView!
  const qOriginLat = Math.round((origin.lat || 0) * 1000) / 1000;
  const qOriginLng = Math.round((origin.lng || 0) * 1000) / 1000;

  const stopsSignature = useMemo(
    () =>
      stops
        .map((s) => {
          const mode = s.transitMode || (s.needsSubway ? 'subway' : 'walk');
          const legsCount = s.transitDetail?.legs?.length || 0;
          const legPts =
            s.transitDetail?.legs?.reduce((acc, l) => acc + (l.polyline?.length || 0), 0) || 0;
          const optPts =
            s.travelOptions?.reduce((acc, o) => acc + (o.polyline?.length || 0), 0) || 0;
          return `${s.order}:${s.id}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}:${mode}:${legsCount}:${legPts}:${optPts}`;
        })
        .join('|'),
    [stops]
  );

  const webViewSource = useMemo(
    () => ({
      html: buildMapHtml({ lat: qOriginLat, lng: qOriginLng }, stops),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qOriginLat, qOriginLng, stopsSignature]
  );

  // Collect unique active transit lines & their official colors to show in the map legend
  const activeTransitLines = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of stops) {
      const mode = s.transitMode || (s.needsSubway ? 'subway' : 'walk');
      if (mode !== 'subway' || !s.transitDetail?.legs?.length) continue;
      for (const leg of s.transitDetail.legs) {
        if (!leg.lineName) continue;
        if (!seen.has(leg.lineName)) {
          seen.set(
            leg.lineName,
            leg.lineColor || resolveFallbackLineColor(leg.lineName, leg.isMetro)
          );
        }
      }
    }
    return Array.from(seen.entries()).map(([name, color]) => ({ name, color }));
  }, [stops]);

  if (!stops.length) return null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="map" size={16} color={theme.colors.accent} />
          <Text style={styles.title}>实时路线轨迹地图（可双指缩放）</Text>
        </View>
      </View>

      <View style={styles.mapFrame}>
        <WebView
          key={stopsSignature}
          originWhitelist={['*']}
          source={webViewSource}
          style={styles.webview}
          javaScriptEnabled
          domStorageEnabled
          nestedScrollEnabled
          scrollEnabled
        />
      </View>

      {/* Active colored transit line badges on map */}
      {activeTransitLines.length > 0 ? (
        <View style={styles.transitLegendRow}>
          {activeTransitLines.map((line) => (
            <View
              key={line.name}
              style={[styles.transitLegendBadge, { backgroundColor: line.color }]}
            >
              <Ionicons name="train-outline" size={11} color="#fff" />
              <Text style={styles.transitLegendBadgeText}>{line.name}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: theme.colors.accent }]} />
          <Text style={styles.legendText}>步行轨迹</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: theme.colors.blue }]} />
          <Text style={styles.legendText}>公交/地铁（按线路色）</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: '#0F766E' }]} />
          <Text style={styles.legendText}>驾车轨迹</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: theme.colors.spot }]} />
          <Text style={styles.legendText}>景点</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: theme.colors.food }]} />
          <Text style={styles.legendText}>美食</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  title: {
    fontSize: 13.5,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  mapFrame: {
    height: 250,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: '#EFECE3',
  },
  webview: {
    flex: 1,
    backgroundColor: '#EFECE3',
  },
  transitLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  transitLegendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  transitLegendBadgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendLine: {
    width: 14,
    height: 3.5,
    borderRadius: 2,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 11,
    color: theme.colors.inkSecondary,
    fontWeight: '600',
  },
});
