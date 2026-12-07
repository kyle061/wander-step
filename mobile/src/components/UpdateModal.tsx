import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppReleaseInfo } from '../types';
import { CurrentAppVersion } from '../services/appUpdateService';
import { theme } from '../theme';

interface Props {
  visible: boolean;
  current: CurrentAppVersion;
  release: AppReleaseInfo | null;
  downloading: boolean;
  progress: number;
  error: string | null;
  onStartUpdate: () => void;
  onDismiss: () => void;
  onSkipVersion: () => void;
}

function formatSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateModal({
  visible,
  current,
  release,
  downloading,
  progress,
  error,
  onStartUpdate,
  onDismiss,
  onSkipVersion,
}: Props) {
  if (!release) return null;

  const sizeLabel = Platform.OS === 'android' ? formatSizeMb(release.androidApkSize) : '';

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={downloading ? undefined : onDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.iconCircle}>
              <Ionicons name="cloud-download-outline" size={22} color={theme.colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>发现新版本</Text>
              <Text style={styles.sub}>
                v{current.version} (Build {current.buildCode}) → v{release.version}
                {release.buildCode > 0 ? ` (Build ${release.buildCode})` : ''}
                {sizeLabel ? ` · ${sizeLabel}` : ''}
              </Text>
            </View>
          </View>

          {release.releaseNotes ? (
            <ScrollView style={styles.notesBox} showsVerticalScrollIndicator={false}>
              <Text style={styles.notesText}>{release.releaseNotes}</Text>
            </ScrollView>
          ) : (
            <Text style={styles.defaultNote}>包含最新功能优化与体验改进，建议更新到最新版本。</Text>
          )}

          {downloading ? (
            <View style={styles.progressWrap}>
              <View style={styles.progressHeader}>
                <ActivityIndicator size="small" color={theme.colors.accent} />
                <Text style={styles.progressLabel}>正在下载安装包... {progress}%</Text>
              </View>
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.max(4, progress)}%` }]} />
              </View>
            </View>
          ) : null}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.actions}>
            <Pressable
              style={[styles.primaryBtn, downloading && styles.btnDisabled]}
              onPress={onStartUpdate}
              disabled={downloading}
            >
              <Text style={styles.primaryBtnText}>
                {downloading
                  ? '下载中...'
                  : Platform.OS === 'android'
                    ? '立即下载并安装'
                    : '前往下载更新'}
              </Text>
            </Pressable>

            {!downloading ? (
              <View style={styles.secondaryRow}>
                <Pressable style={styles.ghostBtn} onPress={onDismiss}>
                  <Text style={styles.ghostBtnText}>稍后提醒</Text>
                </Pressable>
                <Pressable style={styles.ghostBtn} onPress={onSkipVersion}>
                  <Text style={styles.ghostBtnMuted}>忽略此版本</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(28, 25, 23, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: theme.colors.surface,
    borderRadius: 20,
    padding: 18,
    gap: 14,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: theme.colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '800', color: theme.colors.ink },
  sub: { fontSize: 12, color: theme.colors.inkMuted, marginTop: 2 },
  notesBox: {
    maxHeight: 140,
    backgroundColor: theme.colors.bg,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  notesText: { fontSize: 12.5, color: theme.colors.inkSecondary, lineHeight: 19 },
  defaultNote: { fontSize: 13, color: theme.colors.inkSecondary, lineHeight: 19 },
  progressWrap: { gap: 8 },
  progressHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progressLabel: { fontSize: 12.5, fontWeight: '700', color: theme.colors.accent },
  barTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: theme.colors.surfaceMuted,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: theme.colors.accent,
  },
  errorText: { fontSize: 12, color: theme.colors.danger },
  actions: { gap: 8 },
  primaryBtn: {
    backgroundColor: theme.colors.accent,
    borderRadius: theme.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnDisabled: { opacity: 0.65 },
  primaryBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  secondaryRow: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 2 },
  ghostBtn: { paddingVertical: 6, paddingHorizontal: 14 },
  ghostBtnText: { fontSize: 12.5, fontWeight: '700', color: theme.colors.inkSecondary },
  ghostBtnMuted: { fontSize: 12.5, fontWeight: '600', color: theme.colors.inkMuted },
});
