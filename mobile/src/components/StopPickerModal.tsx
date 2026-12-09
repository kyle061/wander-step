import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LocationInfo, Poi } from '../types';
import { theme } from '../theme';
import { fetchNearby } from '../services/api';
import {
  computeLiveDistanceAndSteps,
  formatDistanceShort,
  hasValidCoordinates,
} from '../utils/distanceSteps';

interface Props {
  visible: boolean;
  mode: 'add' | 'replace';
  targetStopName?: string;
  city: string;
  location: LocationInfo;
  strideCm: number;
  existingStopIds: string[];
  candidatePois: Poi[];
  onSelectPoi: (poi: Poi) => void;
  onClose: () => void;
}

type FilterTab = 'all' | 'attraction' | 'food';

export function StopPickerModal({
  visible,
  mode,
  targetStopName,
  city,
  location,
  strideCm,
  existingStopIds,
  candidatePois,
  onSelectPoi,
  onClose,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [results, setResults] = useState<Poi[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (visible) {
      setKeyword('');
      setFilterTab('all');
      setResults([]);
    }
  }, [visible]);

  const handleSearch = async (overrideKw?: string) => {
    const q = (overrideKw !== undefined ? overrideKw : keyword).trim();
    if (!hasValidCoordinates(location)) return;
    setLoading(true);
    try {
      const res = await fetchNearby({
        lat: location.lat,
        lng: location.lng,
        keyword: q,
        scope: 'city',
        city: city || location.city,
        sort: 'popular',
        page: 1,
        pageSize: 25,
        strideCm,
      });
      setResults(res.pois || []);
    } catch {
      // Keep current candidates on network failure
    } finally {
      setLoading(false);
    }
  };

  const existingSet = useMemo(() => new Set(existingStopIds), [existingStopIds]);

  const displayList = useMemo(() => {
    const base = results.length > 0 ? results : candidatePois;
    return base.filter((p) => {
      if (existingSet.has(p.id)) return false;
      if (filterTab !== 'all' && p.category !== filterTab) return false;
      return true;
    });
  }, [results, candidatePois, existingSet, filterTab]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {mode === 'replace' ? `更换「${targetStopName || '此站'}」` : '添加自定义站点'}
              </Text>
              <Text style={styles.sub}>
                搜索 {city || location.city || '当前城市'} 的景点或美食，选定后将实时更新路线与地图
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose}>
              <Ionicons name="close" size={20} color={theme.colors.ink} />
            </Pressable>
          </View>

          {/* Search Bar */}
          <View style={styles.searchRow}>
            <View style={styles.searchInputWrap}>
              <Ionicons name="search-outline" size={16} color={theme.colors.inkMuted} />
              <TextInput
                style={styles.searchInput}
                value={keyword}
                onChangeText={setKeyword}
                placeholder="搜地点，如：西湖、灵隐寺、知味观、咖啡..."
                placeholderTextColor={theme.colors.inkMuted}
                returnKeyType="search"
                onSubmitEditing={() => handleSearch()}
              />
              {keyword.length > 0 ? (
                <Pressable
                  onPress={() => {
                    setKeyword('');
                    setResults([]);
                  }}
                >
                  <Ionicons name="close-circle" size={16} color={theme.colors.inkMuted} />
                </Pressable>
              ) : null}
            </View>
            <Pressable style={styles.searchBtn} onPress={() => handleSearch()} disabled={loading}>
              {loading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.searchBtnText}>搜索</Text>
              )}
            </Pressable>
          </View>

          {/* Filter Tabs */}
          <View style={styles.filterRow}>
            {(
              [
                { id: 'all', label: '全部推荐' },
                { id: 'attraction', label: '热门景点' },
                { id: 'food', label: '口碑美食' },
              ] as { id: FilterTab; label: string }[]
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setFilterTab(tab.id)}
                >
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* POI List */}
          <FlatList
            data={displayList}
            keyExtractor={(item) => item.id}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Ionicons name="search-outline" size={26} color={theme.colors.inkMuted} />
                <Text style={styles.emptyText}>
                  {loading ? '正在搜索地点...' : '暂无匹配地点，试试输入关键词搜索全城'}
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const live = computeLiveDistanceAndSteps(location, item, strideCm, item.distanceMeters);
              const isFood = item.category === 'food';
              return (
                <Pressable
                  style={styles.poiRow}
                  onPress={() => {
                    onSelectPoi(item);
                    onClose();
                  }}
                >
                  {item.imageUrl ? (
                    <Image source={{ uri: item.imageUrl }} style={styles.thumb} resizeMode="cover" />
                  ) : (
                    <View
                      style={[
                        styles.thumbPlaceholder,
                        { backgroundColor: isFood ? theme.colors.foodSoft : theme.colors.spotSoft },
                      ]}
                    >
                      <Ionicons
                        name={isFood ? 'restaurant-outline' : 'compass-outline'}
                        size={18}
                        color={isFood ? theme.colors.food : theme.colors.spot}
                      />
                    </View>
                  )}

                  <View style={styles.poiMeta}>
                    <View style={styles.poiTop}>
                      <Text style={styles.poiName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <View
                        style={[
                          styles.catBadge,
                          { backgroundColor: isFood ? theme.colors.foodSoft : theme.colors.spotSoft },
                        ]}
                      >
                        <Text
                          style={[
                            styles.catBadgeText,
                            { color: isFood ? theme.colors.food : theme.colors.spot },
                          ]}
                        >
                          {isFood ? '美食' : '景点'}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.poiSub} numberOfLines={1}>
                      {item.rating ? `★ ${item.rating.toFixed(1)} · ` : ''}
                      距你 {formatDistanceShort(live.straightMeters)} · 约 {live.walkSteps.toLocaleString()} 步
                    </Text>
                    {item.address ? (
                      <Text style={styles.poiAddr} numberOfLines={1}>
                        {item.address}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.pickBtn}>
                    <Text style={styles.pickBtnText}>{mode === 'replace' ? '选用' : '添加'}</Text>
                  </View>
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 24,
    maxHeight: '84%',
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  title: {
    fontSize: 16.5,
    fontWeight: '800',
    color: theme.colors.ink,
  },
  sub: {
    fontSize: 12,
    color: theme.colors.inkMuted,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: 10,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: theme.colors.ink,
    paddingVertical: 0,
  },
  searchBtn: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  filterChipActive: {
    backgroundColor: theme.colors.accent,
    borderColor: theme.colors.accent,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.inkSecondary,
  },
  filterTextActive: {
    color: '#fff',
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: 8,
    paddingBottom: 12,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: 32,
    gap: 8,
  },
  emptyText: {
    fontSize: 12.5,
    color: theme.colors.inkMuted,
  },
  poiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  thumb: {
    width: 46,
    height: 46,
    borderRadius: 10,
  },
  thumbPlaceholder: {
    width: 46,
    height: 46,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  poiMeta: {
    flex: 1,
    gap: 2,
  },
  poiTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  poiName: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.colors.ink,
    flexShrink: 1,
  },
  catBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  catBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  poiSub: {
    fontSize: 11.5,
    color: theme.colors.accent,
    fontWeight: '600',
  },
  poiAddr: {
    fontSize: 11,
    color: theme.colors.inkMuted,
  },
  pickBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.accentSoft,
    borderWidth: 1,
    borderColor: theme.colors.accent,
  },
  pickBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: theme.colors.accent,
  },
});
