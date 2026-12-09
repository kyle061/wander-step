import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TravelButlerReport } from '../types';
import { theme } from '../theme';
import { buildDepartureDateOptions } from '../utils/distanceSteps';

interface Props {
  city: string;
  selectedDate: string;
  onSelectDate: (ymd: string) => void;
  butler: TravelButlerReport | null;
  loading: boolean;
}

function getWeatherIonicon(icon?: string): keyof typeof Ionicons.glyphMap {
  switch (icon) {
    case 'sunny':
      return 'sunny';
    case 'partly-sunny':
      return 'partly-sunny';
    case 'cloudy':
      return 'cloudy';
    case 'rainy':
      return 'rainy';
    case 'thunderstorm':
      return 'thunderstorm';
    case 'snow':
      return 'snow';
    default:
      return 'partly-sunny';
  }
}

export function TravelButlerCard({
  city,
  selectedDate,
  onSelectDate,
  butler,
  loading,
}: Props) {
  const [expanded, setExpanded] = useState<boolean>(false);
  const dateOptions = useMemo(() => buildDepartureDateOptions(14), []);

  // Collapsed compact bar by default (weather still fetched silently in background for rain/snow effects)
  if (!expanded) {
    return (
      <Pressable style={styles.compactBar} onPress={() => setExpanded(true)}>
        <View style={styles.compactLeft}>
          <Ionicons
            name={getWeatherIonicon(butler?.weather?.icon)}
            size={18}
            color={butler?.needsUmbrella ? '#2563EB' : theme.colors.accent}
          />
          <Text style={styles.compactText} numberOfLines={1}>
            {butler
              ? `${(city || butler.city || '').replace(/市$/, '')} · ${butler.weather.condition} ${Math.round(butler.weather.tempMin)}°~${Math.round(butler.weather.tempMax)}°C${butler.needsUmbrella ? ' · 建议带伞' : ''}`
              : loading
                ? '正在获取今日天气...'
                : '出行天气与穿衣管家'}
          </Text>
        </View>
        <View style={styles.compactRight}>
          <Text style={styles.compactAction}>14天预报</Text>
          <Ionicons name="chevron-down" size={14} color={theme.colors.inkMuted} />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.card}>
      <Pressable style={styles.headerRow} onPress={() => setExpanded(false)}>
        <View style={styles.headerLeft}>
          <View style={styles.butlerIcon}>
            <Ionicons name="partly-sunny" size={16} color="#fff" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title}>贴心出行管家 · 天气与穿搭</Text>
            <Text style={styles.sub}>选择预计出发日（支持未来 14 天，点击收起）</Text>
          </View>
        </View>
        <View style={styles.collapseRight}>
          {city ? (
            <View style={styles.cityPill}>
              <Ionicons name="location-outline" size={11} color={theme.colors.accent} />
              <Text style={styles.cityPillText}>{city.replace(/市$/, '')}</Text>
            </View>
          ) : null}
          <Ionicons name="chevron-up" size={16} color={theme.colors.inkMuted} />
        </View>
      </Pressable>

      {/* Scrollable 14-day Departure Date Picker */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.dateRow}
      >
        {dateOptions.map((opt) => {
          const active = opt.date === selectedDate;
          return (
            <Pressable
              key={opt.date}
              onPress={() => onSelectDate(opt.date)}
              style={[
                styles.dateChip,
                opt.isHighlight && !active && styles.dateChipHighlight,
                active && styles.dateChipActive,
              ]}
            >
              <Text style={[styles.dateShort, active && styles.dateTextActive]}>
                {opt.shortLabel}
              </Text>
              <Text style={[styles.dateSub, active && styles.dateSubActive]}>
                {opt.subLabel}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Weather + Butler Analysis Body */}
      {loading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={theme.colors.accent} />
          <Text style={styles.loadingText}>正在查询出发当日天气并生成穿衣/雨具/防晒建议...</Text>
        </View>
      ) : butler ? (
        <View style={styles.reportWrap}>
          {/* Hero Weather Strip */}
          <View style={styles.weatherHero}>
            <View style={styles.weatherHeroTop}>
              <Ionicons
                name={getWeatherIonicon(butler.weather.icon)}
                size={26}
                color={butler.needsUmbrella ? '#2563EB' : '#D97706'}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.weatherMain} numberOfLines={1}>
                  {butler.weather.condition} · {Math.round(butler.weather.tempMin)}° ~{' '}
                  {Math.round(butler.weather.tempMax)}°C
                </Text>
                <Text style={styles.weatherDateLine} numberOfLines={1}>
                  {butler.weekdayLabel}
                </Text>
              </View>
            </View>
            <View style={styles.weatherTagsRow}>
              <View style={styles.weatherTagChip}>
                <Text style={styles.weatherTagText}>降水 {butler.weather.rainProb}%</Text>
              </View>
              <View style={styles.weatherTagChip}>
                <Text style={styles.weatherTagText}>
                  紫外线 {butler.weather.uvIndexMax.toFixed(1)} ({butler.uvLevel})
                </Text>
              </View>
              <View style={styles.weatherTagChip}>
                <Text style={styles.weatherTagText}>
                  风速 {Math.round(butler.weather.windSpeedKmh)}km/h
                </Text>
              </View>
            </View>
          </View>

          {/* Butler Greeting */}
          <Text style={styles.butlerSummary}>{butler.butlerSummary}</Text>

          {/* 3 Structured Butler Advice Rows */}
          <View style={styles.adviceList}>
            <View style={styles.adviceRow}>
              <View style={[styles.adviceBadge, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="shirt-outline" size={14} color="#B45309" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.adviceLabel}>穿衣建议</Text>
                <Text style={styles.adviceBody}>{butler.outfitAdvice}</Text>
              </View>
            </View>

            <View style={styles.adviceRow}>
              <View
                style={[
                  styles.adviceBadge,
                  { backgroundColor: butler.needsUmbrella ? '#DBEAFE' : '#DCFCE7' },
                ]}
              >
                <Ionicons
                  name="umbrella-outline"
                  size={14}
                  color={butler.needsUmbrella ? '#1D4ED8' : '#15803D'}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.adviceLabel}>
                  带伞提醒 {butler.needsUmbrella ? '· 建议带伞' : '· 无需带伞'}
                </Text>
                <Text style={styles.adviceBody}>{butler.umbrellaAdvice}</Text>
              </View>
            </View>

            <View style={styles.adviceRow}>
              <View
                style={[
                  styles.adviceBadge,
                  { backgroundColor: butler.needsSunscreen ? '#FFEDD5' : '#F3F4F6' },
                ]}
              >
                <Ionicons
                  name="sunny-outline"
                  size={14}
                  color={butler.needsSunscreen ? '#C2410C' : '#6B7280'}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.adviceLabel}>
                  防晒指南 · UV {butler.uvLevel}
                </Text>
                <Text style={styles.adviceBody}>{butler.sunscreenAdvice}</Text>
              </View>
            </View>

            {butler.travelModeAdvice ? (
              <View style={styles.adviceRow}>
                <View style={[styles.adviceBadge, { backgroundColor: '#EDE9FE' }]}>
                  <Ionicons name="compass-outline" size={14} color="#6D28D9" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.adviceLabel}>管家出行建议</Text>
                  <Text style={styles.adviceBody}>{butler.travelModeAdvice}</Text>
                </View>
              </View>
            ) : null}
          </View>

          {/* Packing Checklist Chips */}
          {butler.packingChecklist?.length > 0 ? (
            <View style={styles.packingWrap}>
              <Text style={styles.packingTitle}>出发随身清单：</Text>
              <View style={styles.packingChips}>
                {butler.packingChecklist.map((item) => (
                  <View key={item} style={styles.packingChip}>
                    <Ionicons name="checkmark-circle-outline" size={11} color={theme.colors.spot} />
                    <Text style={styles.packingChipText}>{item}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : (
        <Text style={styles.emptyText}>定位就绪后将自动加载出发当日天气与贴心穿衣建议。</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  compactBar: {
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  compactLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 },
  compactText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.ink, flexShrink: 1 },
  compactRight: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  compactAction: { fontSize: 11.5, fontWeight: '700', color: theme.colors.accent },
  collapseRight: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 15,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 11,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
  },
  butlerIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 14.5, fontWeight: '800', color: theme.colors.ink },
  sub: { fontSize: 11, color: theme.colors.inkMuted, marginTop: 1 },
  cityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: theme.colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  cityPillText: { fontSize: 11, fontWeight: '700', color: theme.colors.accent },
  dateRow: { gap: 7, paddingVertical: 2 },
  dateChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    minWidth: 62,
  },
  dateChipHighlight: {
    borderColor: 'rgba(200, 90, 50, 0.35)',
    backgroundColor: '#FFF9F5',
  },
  dateChipActive: {
    backgroundColor: theme.colors.ink,
    borderColor: theme.colors.ink,
  },
  dateShort: { fontSize: 12, fontWeight: '800', color: theme.colors.ink },
  dateSub: { fontSize: 10, color: theme.colors.inkMuted, marginTop: 2 },
  dateTextActive: { color: '#fff' },
  dateSubActive: { color: 'rgba(255,255,255,0.78)' },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  loadingText: { fontSize: 12, color: theme.colors.inkSecondary, flex: 1 },
  reportWrap: { gap: 10 },
  weatherHero: {
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    padding: 11,
    gap: 8,
    overflow: 'hidden',
  },
  weatherHeroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  weatherMain: { fontSize: 14, fontWeight: '800', color: theme.colors.ink },
  weatherDateLine: { fontSize: 11.5, color: theme.colors.inkSecondary, marginTop: 2 },
  weatherTagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  weatherTagChip: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  weatherTagText: { fontSize: 11, fontWeight: '600', color: theme.colors.inkSecondary },
  butlerSummary: {
    fontSize: 12.5,
    fontWeight: '600',
    color: theme.colors.ink,
    lineHeight: 18,
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: theme.radius.sm,
  },
  adviceList: { gap: 8 },
  adviceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  adviceBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  adviceLabel: { fontSize: 12, fontWeight: '800', color: theme.colors.ink },
  adviceBody: { fontSize: 11.5, color: theme.colors.inkSecondary, lineHeight: 17, marginTop: 1 },
  packingWrap: { gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: theme.colors.border },
  packingTitle: { fontSize: 11.5, fontWeight: '700', color: theme.colors.inkSecondary },
  packingChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  packingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: theme.colors.spotSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
  },
  packingChipText: { fontSize: 11, fontWeight: '700', color: theme.colors.spot },
  emptyText: { fontSize: 12, color: theme.colors.inkMuted },
});
