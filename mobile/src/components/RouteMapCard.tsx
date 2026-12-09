import React, { useMemo } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { PlanStop } from '../types';
import { theme } from '../theme';

interface Props {
  origin: { lat: number; lng: number };
  stops: PlanStop[];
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
    stops.map((s) => ({
      order: s.order,
      name: s.name,
      lat: s.lat,
      lng: s.lng,
      category: s.category,
      transitMode: s.transitMode || (s.needsSubway ? 'subway' : 'walk'),
      needsSubway: Boolean(s.needsSubway),
    }))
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
    .leaflet-control-attribution { display: none !important; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const origin = ${safeOrigin};
    const stops = ${safeStops};

    const map = L.map('map', { zoomControl: false, attributionControl: false });
    // High-definition Chinese AMap street & subway tile layer (fast in China, no key needed)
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

      // Color-code polylines by per-stop travel mode: walk (solid terracotta), subway (dashed blue), drive/taxi (dashed teal)
      const isDrive = s.transitMode === 'taxi';
      const isSubway = s.transitMode === 'subway' || (!s.transitMode && s.needsSubway);
      L.polyline([prev, curr], {
        color: isDrive ? '#0F766E' : isSubway ? '#2563EB' : '#C85A32',
        weight: 4,
        opacity: 0.9,
        dashArray: isDrive || isSubway ? '7, 7' : null
      }).addTo(map);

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

    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
  </script>
</body>
</html>`;
}

/**
 * Real interactive Chinese street & subway map showing the full itinerary polyline
 * (solid terracotta = walk, dashed blue = subway/taxi) + one-tap AMap navigation.
 */
export function RouteMapCard({ origin, stops }: Props) {
  const html = useMemo(() => buildMapHtml(origin, stops), [origin, stops]);
  const mapKey = useMemo(
    () =>
      `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}|` +
      stops
        .map(
          (s) =>
            `${s.order}:${s.id}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}:${s.transitMode || (s.needsSubway ? 'subway' : 'walk')}`
        )
        .join('|'),
    [origin.lat, origin.lng, stops]
  );
  if (!stops.length) return null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Ionicons name="map" size={16} color={theme.colors.accent} />
          <Text style={styles.title}>实时路线地图（可双指缩放）</Text>
        </View>
      </View>

      <View style={styles.mapFrame}>
        <WebView
          key={mapKey}
          originWhitelist={['*']}
          source={{ html }}
          style={styles.webview}
          javaScriptEnabled
          domStorageEnabled
          nestedScrollEnabled
          scrollEnabled
        />
      </View>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: theme.colors.accent }]} />
          <Text style={styles.legendText}>步行</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: theme.colors.blue }]} />
          <Text style={styles.legendText}>地铁公交</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: '#0F766E' }]} />
          <Text style={styles.legendText}>开车自驾</Text>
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
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
  },
  navBtnText: {
    color: '#fff',
    fontSize: 11.5,
    fontWeight: '700',
  },
  mapFrame: {
    height: 230,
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
