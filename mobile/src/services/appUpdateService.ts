import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';
import { AppReleaseInfo } from '../types';
import { fetchLatestAppRelease } from './api';

const GITHUB_REPO = 'kyle061/wander-step';
const KEY_AUTO_UPDATE_ENABLED = '@wander_step:auto_update_enabled';
const KEY_SKIPPED_TAG = '@wander_step:skipped_release_tag';
const KEY_AUTO_ATTEMPTED_TAG = '@wander_step:auto_attempted_release_tag';

export interface CurrentAppVersion {
  version: string;
  buildCode: number;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  current: CurrentAppVersion;
  latest: AppReleaseInfo | null;
  skipped: boolean;
}

export function getCurrentAppVersion(): CurrentAppVersion {
  const cfg = Constants.expoConfig;
  const fallbackVer = cfg?.version || '1.0.0';
  const fallbackBuild =
    Platform.OS === 'android'
      ? Number(cfg?.android?.versionCode || 1)
      : Number(cfg?.ios?.buildNumber || 1);

  const nativeVer = Application.nativeApplicationVersion || fallbackVer;
  const nativeBuild = Number(Application.nativeBuildVersion);

  return {
    version: nativeVer,
    buildCode: Number.isFinite(nativeBuild) && nativeBuild > 0 ? nativeBuild : fallbackBuild,
  };
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function isReleaseNewer(latest: AppReleaseInfo, current: CurrentAppVersion): boolean {
  const verDiff = compareSemver(latest.version, current.version);
  if (verDiff > 0) return true;
  if (verDiff < 0) return false;
  if (latest.buildCode > 0 && current.buildCode > 0) {
    return latest.buildCode > current.buildCode;
  }
  return false;
}

function parseGithubReleaseRaw(rel: any): AppReleaseInfo | null {
  if (!rel) return null;
  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const apkAsset = assets.find((a: any) => /\.apk$/i.test(a.name || ''));
  const ipaAsset = assets.find((a: any) => /\.(ipa|tar\.gz)$/i.test(a.name || ''));
  const tag = String(rel.tag_name || '');
  const versionMatch =
    (apkAsset?.name || tag).match(/v(\d+\.\d+\.\d+)/i) || tag.match(/(\d+\.\d+\.\d+)/);
  const version = versionMatch ? versionMatch[1] : '1.0.0';
  const buildMatch =
    (apkAsset?.name || '').match(/-b(\d+)/i) ||
    (ipaAsset?.name || '').match(/-b(\d+)/i) ||
    tag.match(/-(?:b|r)(\d+)/i);
  const buildCode = buildMatch ? Number(buildMatch[1]) : 0;

  return {
    tagName: tag,
    name: rel.name || tag || `v${version}`,
    version,
    buildCode,
    releaseNotes: String(rel.body || '').trim(),
    publishedAt: rel.published_at || rel.created_at || null,
    releasePageUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases`,
    androidApkUrl: apkAsset?.browser_download_url || '',
    androidApkName: apkAsset?.name || '',
    androidApkSize: Number(apkAsset?.size || 0),
    iosIpaUrl: ipaAsset?.browser_download_url || '',
    iosIpaName: ipaAsset?.name || '',
  };
}

async function fetchDirectFromGithub(): Promise<AppReleaseInfo | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (res.ok) {
      return parseGithubReleaseRaw(await res.json());
    }
    const listRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=1`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (listRes.ok) {
      const list = await listRes.json();
      if (Array.isArray(list) && list.length > 0) {
        return parseGithubReleaseRaw(list[0]);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function getAutoUpdateEnabled(): Promise<boolean> {
  try {
    const v = await AsyncStorage.getItem(KEY_AUTO_UPDATE_ENABLED);
    if (v === null) return true; // Enabled by default
    return v === '1';
  } catch {
    return true;
  }
}

export async function setAutoUpdateEnabled(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_AUTO_UPDATE_ENABLED, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export async function skipReleaseTag(tagName: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY_SKIPPED_TAG, tagName);
  } catch {
    // ignore
  }
}

export async function shouldAutoDownloadRelease(tagName: string): Promise<boolean> {
  if (!tagName) return false;
  try {
    const prev = await AsyncStorage.getItem(KEY_AUTO_ATTEMPTED_TAG);
    return prev !== tagName;
  } catch {
    return false;
  }
}

export async function markReleaseAutoAttempted(tagName: string): Promise<void> {
  if (!tagName) return;
  try {
    await AsyncStorage.setItem(KEY_AUTO_ATTEMPTED_TAG, tagName);
  } catch {
    // ignore
  }
}

export async function checkForAppUpdate(manual = false): Promise<UpdateCheckResult> {
  const current = getCurrentAppVersion();
  let latest: AppReleaseInfo | null = null;

  try {
    const res = await fetchLatestAppRelease(manual);
    latest = res.release || null;
  } catch {
    latest = await fetchDirectFromGithub();
  }

  if (!latest) {
    return { hasUpdate: false, current, latest: null, skipped: false };
  }

  const newer = isReleaseNewer(latest, current);
  const hasPlatformAsset =
    Platform.OS === 'android'
      ? Boolean(latest.androidApkUrl || latest.releasePageUrl)
      : Boolean(latest.iosIpaUrl || latest.releasePageUrl);

  let skipped = false;
  if (!manual && newer) {
    try {
      const skippedTag = await AsyncStorage.getItem(KEY_SKIPPED_TAG);
      if (skippedTag && skippedTag === latest.tagName) {
        skipped = true;
      }
    } catch {
      // ignore
    }
  }

  return {
    hasUpdate: newer && hasPlatformAsset,
    current,
    latest,
    skipped,
  };
}

export async function downloadAndInstallUpdate(
  release: AppReleaseInfo,
  onProgress?: (pct: number) => void
): Promise<{ installed: boolean; fallbackOpened?: boolean }> {
  // iOS / Web opens GitHub Release page directly
  if (Platform.OS !== 'android' || !release.androidApkUrl) {
    const targetUrl =
      Platform.OS === 'ios'
        ? release.releasePageUrl || release.iosIpaUrl
        : release.androidApkUrl || release.releasePageUrl;
    if (targetUrl) {
      await Linking.openURL(targetUrl);
    }
    return { installed: false, fallbackOpened: true };
  }

  const safeName = (release.androidApkName || `wanderstep-v${release.version}-b${release.buildCode}.apk`)
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const destUri = `${FileSystem.cacheDirectory}${safeName}`;

  try {
    onProgress?.(1);
    const downloadResumable = FileSystem.createDownloadResumable(
      release.androidApkUrl,
      destUri,
      {},
      (prog) => {
        if (prog.totalBytesExpectedToWrite > 0) {
          const pct = Math.min(
            99,
            Math.max(1, Math.round((prog.totalBytesWritten / prog.totalBytesExpectedToWrite) * 100))
          );
          onProgress?.(pct);
        }
      }
    );

    const downloaded = await downloadResumable.downloadAsync();
    if (!downloaded?.uri) {
      throw new Error('下载未返回有效文件路径');
    }
    onProgress?.(100);

    const contentUri = await FileSystem.getContentUriAsync(downloaded.uri);
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      type: 'application/vnd.android.package-archive',
    });
    return { installed: true };
  } catch {
    // Fallback to browser download if direct APK install intent is blocked
    await Linking.openURL(release.androidApkUrl || release.releasePageUrl);
    return { installed: false, fallbackOpened: true };
  }
}
