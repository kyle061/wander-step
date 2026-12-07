import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Pedometer } from 'expo-sensors';
import { Ionicons } from '@expo/vector-icons';
import { ClientConfig, StrideProfile } from '../types';
import { getServerUrl, setServerUrl } from '../services/api';
import { theme } from '../theme';

interface Props {
  clientConfig: ClientConfig | null;
  strideCm: number;
  strideProfile: StrideProfile;
  calibratingStride: boolean;
  lastSyncedAt: string | null;
  visitedCount: number;
  onCalibrateStride: () => Promise<void>;
  onReloadBackend: () => Promise<void>;
}

const STORAGE_NOTIFY_KEY = '@wander_step:notify_enabled';
const STORAGE_STEP_ALERT_KEY = '@wander_step:step_goal_alert';

export function SettingsScreen({
  clientConfig,
  strideCm,
  strideProfile,
  calibratingStride,
  lastSyncedAt,
  visitedCount,
  onCalibrateStride,
  onReloadBackend,
}: Props) {
  const [urlInput, setUrlInput] = useState('http://localhost:3001');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showDevConfig, setShowDevConfig] = useState(false);

  // Real system permission states
  const [gpsGranted, setGpsGranted] = useState<boolean>(false);
  const [gpsServiceOn, setGpsServiceOn] = useState<boolean>(true);
  const [motionGranted, setMotionGranted] = useState<boolean>(false);

  // User notification & app preferences
  const [notifyEnabled, setNotifyEnabled] = useState<boolean>(true);
  const [stepGoalAlert, setStepGoalAlert] = useState<boolean>(true);

  // In-app legal modal
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  const refreshPermissions = useCallback(async () => {
    try {
      const locPerm = await Location.getForegroundPermissionsAsync();
      setGpsGranted(locPerm.status === 'granted');
      const svc = await Location.hasServicesEnabledAsync();
      setGpsServiceOn(svc);
    } catch {
      // ignore
    }
    try {
      const pedoPerm = await Pedometer.getPermissionsAsync();
      setMotionGranted(pedoPerm.status === 'granted');
    } catch {
      setMotionGranted(false);
    }
  }, []);

  useEffect(() => {
    getServerUrl().then(setUrlInput);
    refreshPermissions();
    AsyncStorage.getItem(STORAGE_NOTIFY_KEY).then((v) => {
      if (v !== null) setNotifyEnabled(v === '1');
    });
    AsyncStorage.getItem(STORAGE_STEP_ALERT_KEY).then((v) => {
      if (v !== null) setStepGoalAlert(v === '1');
    });
  }, [refreshPermissions]);

  async function handleRequestGps() {
    try {
      const res = await Location.requestForegroundPermissionsAsync();
      setGpsGranted(res.status === 'granted');
      if (res.status !== 'granted') {
        Linking.openSettings().catch(() => {});
      }
    } catch {
      Linking.openSettings().catch(() => {});
    }
  }

  async function handleRequestMotion() {
    try {
      const res = await Pedometer.requestPermissionsAsync();
      setMotionGranted(res.status === 'granted');
      if (res.status !== 'granted') {
        Linking.openSettings().catch(() => {});
      }
    } catch {
      Linking.openSettings().catch(() => {});
    }
  }

  async function toggleNotify(val: boolean) {
    setNotifyEnabled(val);
    await AsyncStorage.setItem(STORAGE_NOTIFY_KEY, val ? '1' : '0');
  }

  async function toggleStepAlert(val: boolean) {
    setStepGoalAlert(val);
    await AsyncStorage.setItem(STORAGE_STEP_ALERT_KEY, val ? '1' : '0');
  }

  async function handleClearCache() {
    try {
      await AsyncStorage.removeItem('@wander_step:daily_steps_v2');
      Alert.alert('清理完成', '已清理本地临时步数与缓存数据。');
    } catch {
      Alert.alert('提示', '本地缓存已清空。');
    }
  }

  async function handleSaveUrl() {
    setStatusMsg('正在连接服务...');
    try {
      await setServerUrl(urlInput);
      await onReloadBackend();
      setStatusMsg('服务连接正常，配置已更新');
    } catch (err: any) {
      setStatusMsg(`连接失败：${err?.message || '请检查网络或服务地址'}`);
    }
  }

  function openBackendPath(path: string) {
    const clean = urlInput.trim().replace(/\/+$/, '');
    Linking.openURL(`${clean}${path}`);
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      {/* Section 1: Permissions & Notifications */}
      <Text style={styles.groupHeader}>系统权限与通知管理</Text>
      <View style={styles.card}>
        <Pressable style={styles.settingRow} onPress={handleRequestGps}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.accentSoft }]}>
            <Ionicons name="location-outline" size={18} color={theme.colors.accent} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>GPS 定位权限</Text>
            <Text style={styles.rowSub}>
              {!gpsServiceOn
                ? '系统定位总开关未开启'
                : gpsGranted
                  ? '已授权 · 用于实时定位周边美食与景点'
                  : '未授权 · 点击立即开启定位权限'}
            </Text>
          </View>
          <View style={[styles.statusBadge, gpsGranted && gpsServiceOn ? styles.badgeOk : styles.badgeWarn]}>
            <Text style={[styles.statusBadgeText, gpsGranted && gpsServiceOn ? styles.badgeOkText : styles.badgeWarnText]}>
              {gpsGranted && gpsServiceOn ? '已开启' : '去开启'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
        </Pressable>

        <View style={styles.divider} />

        <Pressable style={styles.settingRow} onPress={handleRequestMotion}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.spotSoft }]}>
            <Ionicons name="footsteps-outline" size={18} color={theme.colors.spot} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>运动与健身计步权限</Text>
            <Text style={styles.rowSub}>
              {motionGranted ? '已授权 · 自动同步手机硬件真实步数' : '未授权 · 点击开启硬件计步权限'}
            </Text>
          </View>
          <View style={[styles.statusBadge, motionGranted ? styles.badgeOk : styles.badgeWarn]}>
            <Text style={[styles.statusBadgeText, motionGranted ? styles.badgeOkText : styles.badgeWarnText]}>
              {motionGranted ? '已开启' : '去开启'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
        </Pressable>

        <View style={styles.divider} />

        <View style={styles.settingRow}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.blueSoft }]}>
            <Ionicons name="notifications-outline" size={18} color={theme.colors.blue} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>行程与打卡提醒通知</Text>
            <Text style={styles.rowSub}>到点提醒出发、用餐错峰与景点打卡</Text>
          </View>
          <Switch
            value={notifyEnabled}
            onValueChange={toggleNotify}
            trackColor={{ false: '#D6D3D1', true: theme.colors.accent }}
            thumbColor="#fff"
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.settingRow}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.foodSoft }]}>
            <Ionicons name="trophy-outline" size={18} color={theme.colors.food} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>每日步数目标达成提醒</Text>
            <Text style={styles.rowSub}>达成微信/Watch 每日步数或路线目标时提示</Text>
          </View>
          <Switch
            value={stepGoalAlert}
            onValueChange={toggleStepAlert}
            trackColor={{ false: '#D6D3D1', true: theme.colors.accent }}
            thumbColor="#fff"
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.settingRow}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.spotSoft }]}>
            <Ionicons name="cloud-done-outline" size={18} color={theme.colors.spot} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>云端自动同步与凌晨上传</Text>
            <Text style={styles.rowSub}>
              已记录 {visitedCount} 处足迹 · 每日凌晨及空闲时段自动上传
              {lastSyncedAt ? `（最近：${new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}）` : ''}
            </Text>
          </View>
          <View style={[styles.statusBadge, styles.badgeOk]}>
            <Text style={[styles.statusBadgeText, styles.badgeOkText]}>自动</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <Pressable style={styles.settingRow} onPress={() => Linking.openSettings().catch(() => {})}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceMuted }]}>
            <Ionicons name="options-outline" size={18} color={theme.colors.inkSecondary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>前往系统应用权限设置</Text>
            <Text style={styles.rowSub}>管理通知横幅、后台定位与自启动设置</Text>
          </View>
          <Ionicons name="open-outline" size={16} color={theme.colors.inkMuted} />
        </Pressable>
      </View>

      {/* Section 2: Automatic Health-Calibrated Personal Stride (No Manual Input) */}
      <Text style={styles.groupHeader}>个人步长（健康记录自动校准）</Text>
      <View style={styles.cardPadded}>
        <View style={styles.strideHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>健康历史自动步长比对</Text>
            <Text style={styles.sub}>
              无需手动填写，系统调用健康权限读取历史步数与步行距离，自动为本人计算专属步长。
            </Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              strideProfile.source !== 'default' ? styles.badgeOk : styles.badgeWarn,
            ]}
          >
            <Text
              style={[
                styles.statusBadgeText,
                strideProfile.source !== 'default' ? styles.badgeOkText : styles.badgeWarnText,
              ]}
            >
              {strideProfile.source === 'health_connect'
                ? '健康历史已校准'
                : strideProfile.source === 'apple_health'
                  ? 'Apple 健康已校准'
                  : strideProfile.source === 'motion_gps'
                    ? '步行轨迹已校准'
                    : '待授权校准'}
            </Text>
          </View>
        </View>

        <View style={styles.autoStrideBox}>
          <Text style={styles.strideValue}>{strideCm} cm</Text>
          <Text style={styles.strideHint}>
            每 1 公里约 {Math.round(1000 / (strideCm / 100)).toLocaleString()} 步
          </Text>
          <Text style={styles.strideDetail}>{strideProfile.statusMessage}</Text>
        </View>

        <Pressable
          style={styles.calibrateBtn}
          onPress={onCalibrateStride}
          disabled={calibratingStride}
        >
          {calibratingStride ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="heart-outline" size={16} color="#fff" />
              <Text style={styles.calibrateBtnText}>
                {strideProfile.permissionStatus === 'granted'
                  ? '重新从健康历史比对步长'
                  : '授权健康权限并自动比对步长'}
              </Text>
            </>
          )}
        </Pressable>
      </View>

      {/* Section 3: General, Privacy & About */}
      <Text style={styles.groupHeader}>通用与隐私协议</Text>
      <View style={styles.card}>
        <Pressable style={styles.settingRow} onPress={handleClearCache}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceMuted }]}>
            <Ionicons name="trash-outline" size={17} color={theme.colors.inkSecondary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>清理本地缓存</Text>
            <Text style={styles.rowSub}>清空本地临时步数记录与缓存</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
        </Pressable>

        <View style={styles.divider} />

        <Pressable style={styles.settingRow} onPress={() => setLegalModal('privacy')}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.spotSoft }]}>
            <Ionicons name="shield-checkmark-outline" size={17} color={theme.colors.spot} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>隐私政策</Text>
            <Text style={styles.rowSub}>了解定位与运动数据的保护说明</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
        </Pressable>

        <View style={styles.divider} />

        <Pressable style={styles.settingRow} onPress={() => setLegalModal('terms')}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceMuted }]}>
            <Ionicons name="document-text-outline" size={17} color={theme.colors.inkSecondary} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>用户服务协议</Text>
            <Text style={styles.rowSub}>步履寻味使用条款与免责声明</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.colors.inkMuted} />
        </Pressable>

        <View style={styles.divider} />

        <View style={styles.settingRow}>
          <View style={[styles.iconBox, { backgroundColor: theme.colors.accentSoft }]}>
            <Ionicons name="information-circle-outline" size={18} color={theme.colors.accent} />
          </View>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>关于步履寻味</Text>
            <Text style={styles.rowSub}>当前版本 v1.0.0 · 跨平台出行规划</Text>
          </View>
          <Text style={styles.versionTag}>最新版</Text>
        </View>
      </View>

      {/* Section 4: Collapsible Backend & Admin Config */}
      <Text style={styles.groupHeader}>服务端与后台配置</Text>
      <View style={styles.cardPadded}>
        <Pressable
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
          onPress={() => setShowDevConfig((v) => !v)}
        >
          <View>
            <Text style={styles.title}>AI Token 与高德 API 状态</Text>
            <Text style={styles.sub}>点击展开修改后端连接地址或进入管理后台</Text>
          </View>
          <Ionicons
            name={showDevConfig ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={theme.colors.inkSecondary}
          />
        </Pressable>

        <View style={styles.statusRow}>
          <View style={[styles.pill, clientConfig?.aiConfigured ? styles.pillOk : styles.pillWarn]}>
            <Text style={[styles.pillText, clientConfig?.aiConfigured ? styles.pillOkText : styles.pillWarnText]}>
              {clientConfig?.aiConfigured ? 'AI 大模型已配置' : 'AI Token 待配置'}
            </Text>
          </View>
          <View style={[styles.pill, clientConfig?.amapConfigured ? styles.pillOk : styles.pillWarn]}>
            <Text style={[styles.pillText, clientConfig?.amapConfigured ? styles.pillOkText : styles.pillWarnText]}>
              {clientConfig?.amapConfigured ? '高德实时地图已接入' : '开源实时地图模式'}
            </Text>
          </View>
        </View>

        {showDevConfig ? (
          <>
            <Text style={styles.label}>服务端 API 地址</Text>
            <TextInput
              style={styles.input}
              value={urlInput}
              onChangeText={setUrlInput}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://api.your-domain.com"
            />

            <View style={styles.btnRow}>
              <Pressable style={styles.primaryBtn} onPress={handleSaveUrl}>
                <Text style={styles.primaryBtnText}>保存并测试连接</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} onPress={() => openBackendPath('/admin')}>
                <Ionicons name="open-outline" size={15} color={theme.colors.ink} />
                <Text style={styles.secondaryBtnText}>打开配置后台</Text>
              </Pressable>
            </View>

            {statusMsg ? <Text style={styles.msg}>{statusMsg}</Text> : null}
          </>
        ) : null}
      </View>

      {/* In-App Legal Modal */}
      <Modal visible={Boolean(legalModal)} animationType="slide" transparent onRequestClose={() => setLegalModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {legalModal === 'privacy' ? '《步履寻味》隐私政策' : '《步履寻味》用户服务协议'}
              </Text>
              <Pressable onPress={() => setLegalModal(null)}>
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.modalBody}>
              {legalModal === 'privacy' ? (
                <>
                  <Text style={styles.modalPara}>
                    1. 位置信息（GPS）：仅在您主动使用附近搜索、全城推荐和路线规划时读取，用于匹配周边美食景点与计算步行距离。您可以随时在系统设置中关闭。
                  </Text>
                  <Text style={styles.modalPara}>
                    2. 运动与健身（步数）：仅用于读取手机硬件计步传感器以统计今日已走步数和路线剩余步数，不用于广告或任何跨应用追踪。
                  </Text>
                  <Text style={styles.modalPara}>
                    3. 数据安全：您的 AI Token 与高德 API Key 仅保存在服务端管理后台，移动端本地仅保存步幅偏好与当日匿名步数基线。
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.modalPara}>
                    1. 本应用提供基于地理位置的美食景点检索、AI 路线规划与步数估算服务，行程时间与步数估算仅供参考，请结合自身身体状况合理安排出行强度。
                  </Text>
                  <Text style={styles.modalPara}>
                    2. 商户营业时间、价格与景区开放状态可能随时变动，出行前请留意现场公告。
                  </Text>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  scroll: { padding: 16, paddingBottom: 42, gap: 10 },
  groupHeader: {
    fontSize: 12.5,
    fontWeight: '700',
    color: theme.colors.inkMuted,
    marginTop: 6,
    marginLeft: 4,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    overflow: 'hidden',
  },
  cardPadded: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 10,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1 },
  rowTitle: { fontSize: 14.5, fontWeight: '700', color: theme.colors.ink },
  rowSub: { fontSize: 11.5, color: theme.colors.inkMuted, marginTop: 2 },
  divider: { height: 1, backgroundColor: theme.colors.border, marginLeft: 60 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.radius.pill },
  badgeOk: { backgroundColor: theme.colors.spotSoft },
  badgeWarn: { backgroundColor: theme.colors.foodSoft },
  statusBadgeText: { fontSize: 11, fontWeight: '700' },
  badgeOkText: { color: theme.colors.spot },
  badgeWarnText: { color: theme.colors.food },
  versionTag: { fontSize: 11.5, color: theme.colors.inkMuted, fontWeight: '600' },
  title: { fontSize: 15.5, fontWeight: '800', color: theme.colors.ink },
  sub: { fontSize: 12, color: theme.colors.inkMuted, lineHeight: 17 },
  statusRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: theme.radius.pill },
  pillOk: { backgroundColor: theme.colors.spotSoft },
  pillWarn: { backgroundColor: theme.colors.foodSoft },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  pillOkText: { color: theme.colors.spot },
  pillWarnText: { color: theme.colors.food },
  label: { fontSize: 12.5, fontWeight: '600', color: theme.colors.inkSecondary, marginTop: 4 },
  input: {
    backgroundColor: theme.colors.bg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    color: theme.colors.ink,
  },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  primaryBtn: {
    flex: 1,
    backgroundColor: theme.colors.accent,
    paddingVertical: 11,
    borderRadius: theme.radius.sm,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    flex: 1,
    backgroundColor: theme.colors.surfaceMuted,
    paddingVertical: 11,
    borderRadius: theme.radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  secondaryBtnText: { color: theme.colors.ink, fontSize: 13, fontWeight: '700' },
  msg: { fontSize: 12, color: theme.colors.inkSecondary, textAlign: 'center' },
  strideHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  autoStrideBox: {
    alignItems: 'center',
    backgroundColor: theme.colors.bg,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: theme.radius.md,
    gap: 4,
  },
  strideValue: { fontSize: 26, fontWeight: '800', color: theme.colors.ink },
  strideHint: { fontSize: 12, color: theme.colors.inkSecondary, fontWeight: '600' },
  strideDetail: {
    fontSize: 11.5,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    lineHeight: 16,
    marginTop: 2,
  },
  calibrateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: theme.colors.spot,
    paddingVertical: 11,
    borderRadius: theme.radius.sm,
  },
  calibrateBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(28,25,23,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '72%',
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  modalBody: { paddingVertical: 14, gap: 12 },
  modalPara: { fontSize: 13.5, color: theme.colors.inkSecondary, lineHeight: 21 },
});
