const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const KOTLIN_MODULE_SOURCE = `package com.wanderstep.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

/**
 * Native Android Top Capsule / Live Updates Notification Module:
 * Promotes active itinerary status into the top status-bar capsule on Android 16+ / ColorOS
 * and persistent high-visibility live navigation notification on Android 8-15.
 */
class WanderStepLiveCapsuleModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val CHANNEL_ID = "wanderstep_top_capsule"
    private const val NOTIFICATION_ID = 42088
  }

  override fun getName(): String = "WanderStepLiveCapsule"

  private fun ensureChannel(nm: NotificationManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val existing = nm.getNotificationChannel(CHANNEL_ID)
      if (existing == null) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "行程实时胶囊（灵动显示）",
          NotificationManager.IMPORTANCE_HIGH
        ).apply {
          description = "开启规划路线后在状态栏胶囊与锁屏展示下一站、地铁线路与进度"
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(channel)
      }
    }
  }

  @ReactMethod
  fun startOrUpdateCapsule(payload: ReadableMap, promise: Promise) {
    try {
      val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      ensureChannel(nm)

      val title = if (payload.hasKey("title")) payload.getString("title") ?: "步履寻味 · 行程中" else "步履寻味 · 行程中"
      val body = if (payload.hasKey("body")) payload.getString("body") ?: "" else ""
      val chipText = if (payload.hasKey("chipText")) payload.getString("chipText") ?: title else title
      val subText = if (payload.hasKey("subText")) payload.getString("subText") ?: "" else ""
      val completed = if (payload.hasKey("completedCount")) payload.getInt("completedCount") else 0
      val total = if (payload.hasKey("totalCount")) payload.getInt("totalCount") else 1

      val launchIntent = reactContext.packageManager.getLaunchIntentForPackage(reactContext.packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pendingIntent = if (launchIntent != null) {
        PendingIntent.getActivity(
          reactContext,
          0,
          launchIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      } else null

      val extras = Bundle().apply {
        putBoolean("android.requestPromotedOngoing", true)
        putString("android.shortCriticalText", chipText.take(18))
        putString("android.substName", "步履寻味")
      }

      val builder = NotificationCompat.Builder(reactContext, CHANNEL_ID)
        .setSmallIcon(reactContext.applicationInfo.icon)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setSubText(subText.ifEmpty { "已打卡 $completed/$total" })
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setAutoCancel(false)
        .setSilent(true)
        .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setColor(0xFFC85A32.toInt())
        .setColorized(true)
        .setUsesChronometer(true)
        .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        .setProgress(maxOf(1, total), minOf(completed, maxOf(1, total)), false)
        .addExtras(extras)

      if (pendingIntent != null) {
        builder.setContentIntent(pendingIntent)
      }

      // Safely invoke Android 16 (API 36) Live Updates promotion APIs via reflection when running on Android 16+
      try {
        val mPromote = builder.javaClass.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType)
        mPromote.invoke(builder, true)
      } catch (_: Throwable) {
        // Not on API 36 / AndroidX Core 1.16+
      }
      try {
        val mShort = builder.javaClass.getMethod("setShortCriticalText", String::class.java)
        mShort.invoke(builder, chipText.take(18))
      } catch (_: Throwable) {
        // Fallback handled via extras
      }

      val notification = builder.build()
      notification.flags = notification.flags or Notification.FLAG_ONGOING_EVENT or Notification.FLAG_NO_CLEAR
      nm.notify(NOTIFICATION_ID, notification)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CAPSULE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stopCapsule(promise: Promise) {
    try {
      val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(NOTIFICATION_ID)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CAPSULE_STOP_ERROR", e.message, e)
    }
  }
}
`;

const KOTLIN_PACKAGE_SOURCE = `package com.wanderstep.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class WanderStepLiveCapsulePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(WanderStepLiveCapsuleModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

module.exports = function withNativeLiveCapsule(config) {
  // 1. Add Android 16 promoted ongoing live notification permission
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest['uses-permission']) manifest['uses-permission'] = [];
    const perm = 'android.permission.POST_PROMOTED_NOTIFICATIONS';
    const exists = manifest['uses-permission'].some((p) => p.$ && p.$['android:name'] === perm);
    if (!exists) {
      manifest['uses-permission'].push({ $: { 'android:name': perm } });
    }
    return cfg;
  });

  // 2. Write Kotlin native module + ReactPackage files into Android project
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkgDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app/src/main/java/com/wanderstep/app'
      );
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'WanderStepLiveCapsuleModule.kt'), KOTLIN_MODULE_SOURCE, 'utf-8');
      fs.writeFileSync(path.join(pkgDir, 'WanderStepLiveCapsulePackage.kt'), KOTLIN_PACKAGE_SOURCE, 'utf-8');
      return cfg;
    },
  ]);

  // 3. Register WanderStepLiveCapsulePackage in MainApplication.kt
  config = withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('WanderStepLiveCapsulePackage')) {
      contents = contents.replace(
        /(PackageList\(this\)\.packages\.apply\s*\{)/,
        `$1\n              add(WanderStepLiveCapsulePackage())`
      );
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

  return config;
};
