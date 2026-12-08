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
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import kotlin.math.max

/**
 * True Native Android 16 / 17 (API 36 / 37) Live Updates & ColorOS Fluid Cloud Capsule:
 * - ZERO WindowManager floating overlay!
 * - Uses official Android 16/17 Promoted Ongoing Notification API:
 *   POST_PROMOTED_NOTIFICATIONS + setRequestPromotedOngoing(true) +
 *   setShortCriticalText(...) + Notification.ProgressStyle with our custom
 *   "科技小人" (Cyber Tech Traveler) progressTrackerIcon and multi-stop segments.
 * - Renders natively in the system status bar capsule (ColorOS 流体云 / 灵动岛)
 *   and expands smoothly when tapped.
 */
class WanderStepLiveCapsuleModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val TAG = "WanderStepCapsule"
    private const val CHANNEL_ID = "wanderstep-live-updates-v2"
    private const val CHANNEL_NAME = "行程实况灵动岛"
    private const val NOTIFICATION_ID = 9001
  }

  private var promptedPromotionSettings = false

  override fun getName(): String = "WanderStepLiveCapsule"

  private fun getNotificationManager(): NotificationManager {
    return reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
  }

  private fun ensureChannel(nm: NotificationManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val existing = nm.getNotificationChannel(CHANNEL_ID)
      if (existing == null) {
        val ch = NotificationChannel(
          CHANNEL_ID,
          CHANNEL_NAME,
          NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
          description = "用于在一加流体云 / Android 实况灵动岛展示实时行程进度与步数"
          setSound(null, null)
          enableVibration(false)
          enableLights(false)
          setShowBadge(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(ch)
      }
    }
  }

  private fun canPostPromoted(nm: NotificationManager): Boolean {
    if (Build.VERSION.SDK_INT < 36) return true
    return try {
      val method = nm.javaClass.getMethod("canPostPromotedNotifications")
      (method.invoke(nm) as? Boolean) ?: false
    } catch (t: Throwable) {
      Log.w(TAG, "canPostPromotedNotifications reflection failed: \${t.message}")
      true
    }
  }

  private fun openPromotionSettings() {
    try {
      val intent = if (Build.VERSION.SDK_INT >= 36) {
        Intent("android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS").apply {
          putExtra("android.provider.extra.APP_PACKAGE", reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      } else {
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }
      reactContext.startActivity(intent)
    } catch (t: Throwable) {
      Log.w(TAG, "openPromotionSettings failed: \${t.message}")
      try {
        val fallback = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
          putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(fallback)
      } catch (_: Throwable) {
      }
    }
  }

  /**
   * Draws our crisp Cyber Tech Traveler ("科技小人") icon bitmap for the native
   * Android 16/17 Notification.ProgressStyle tracker icon.
   */
  private fun buildTechTravelerBitmap(sizePx: Int = 96): Bitmap {
    val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    val s = sizePx / 48f

    // Subtle dark-cyan badge ring so the character pops on light & dark Fluid Cloud cards
    p.color = Color.parseColor("#0F172A")
    c.drawCircle(24f * s, 24f * s, 22f * s, p)
    p.style = Paint.Style.STROKE
    p.strokeWidth = 2.2f * s
    p.color = Color.parseColor("#38BDF8")
    c.drawCircle(24f * s, 24f * s, 21f * s, p)
    p.style = Paint.Style.FILL

    // Antenna
    p.color = Color.parseColor("#38BDF8")
    p.strokeWidth = 2.2f * s
    c.drawLine(24f * s, 9f * s, 24f * s, 5.5f * s, p)
    c.drawCircle(24f * s, 5f * s, 2.2f * s, p)

    // Helmet
    p.color = Color.parseColor("#F8FAFC")
    c.drawRoundRect(RectF(15f * s, 9f * s, 33f * s, 23f * s), 6f * s, 6f * s, p)

    // Cyber Visor
    p.color = Color.parseColor("#0284C7")
    c.drawRoundRect(RectF(17.5f * s, 12.5f * s, 30.5f * s, 19.5f * s), 3.2f * s, 3.2f * s, p)

    // Glowing Eyes
    p.color = Color.parseColor("#7DD3FC")
    c.drawCircle(21.5f * s, 16f * s, 1.8f * s, p)
    c.drawCircle(26.5f * s, 16f * s, 1.8f * s, p)

    // Orange tech jacket body
    p.color = Color.parseColor("#F97316")
    c.drawRoundRect(RectF(17f * s, 24f * s, 31f * s, 34f * s), 4f * s, 4f * s, p)

    // Legs in walking stride
    p.color = Color.parseColor("#E2E8F0")
    p.strokeWidth = 3.2f * s
    p.strokeCap = Paint.Cap.ROUND
    c.drawLine(21f * s, 34f * s, 18f * s, 41f * s, p)
    c.drawLine(27f * s, 34f * s, 31f * s, 40f * s, p)

    return bmp
  }

  private fun buildProgressStyle(
    progressInt: Int,
    completedCount: Int,
    totalCount: Int
  ): Notification.Style? {
    if (Build.VERSION.SDK_INT < 36) return null
    return try {
      val styleClass = Class.forName("android.app.Notification" + '$' + "ProgressStyle")
      val segmentClass = Class.forName("android.app.Notification" + '$' + "ProgressStyle" + '$' + "Segment")
      val styleObj = styleClass.getDeclaredConstructor().newInstance()

      // setProgress(int)
      styleClass.getMethod("setProgress", Int::class.javaPrimitiveType)
        .invoke(styleObj, progressInt)

      // setStyledByProgress(boolean)
      try {
        styleClass.getMethod("setStyledByProgress", Boolean::class.javaPrimitiveType)
          .invoke(styleObj, true)
      } catch (_: Throwable) {
      }

      // setProgressTrackerIcon(Icon) -> our Cyber Tech Traveler ("科技小人")
      try {
        val icon = Icon.createWithBitmap(buildTechTravelerBitmap(96))
        styleClass.getMethod("setProgressTrackerIcon", Icon::class.java)
          .invoke(styleObj, icon)
      } catch (t: Throwable) {
        Log.w(TAG, "setProgressTrackerIcon failed: \${t.message}")
      }

      // Build multi-stop colored segments summing to 1000
      val safeTotal = max(1, totalCount)
      val baseLen = 1000 / safeTotal
      val remainder = 1000 - baseLen * safeTotal
      val segments = ArrayList<Any>(safeTotal)
      val segCtor = segmentClass.getDeclaredConstructor(Int::class.javaPrimitiveType)
      val segSetColor = segmentClass.getMethod("setColor", Int::class.javaPrimitiveType)
      for (i in 0 until safeTotal) {
        val len = baseLen + if (i == safeTotal - 1) remainder else 0
        val seg = segCtor.newInstance(len)
        val color = when {
          i < completedCount -> Color.parseColor("#22C55E") // completed stop
          i == completedCount -> Color.parseColor("#F97316") // active leg
          else -> Color.parseColor("#CBD5E1") // upcoming
        }
        segSetColor.invoke(seg, color)
        segments.add(seg)
      }
      styleClass.getMethod("setProgressSegments", List::class.java)
        .invoke(styleObj, segments)

      styleObj as Notification.Style
    } catch (t: Throwable) {
      Log.e(TAG, "buildProgressStyle failed: \${t.message}", t)
      null
    }
  }

  @ReactMethod
  fun canDrawCapsule(promise: Promise) {
    promise.resolve(canPostPromoted(getNotificationManager()))
  }

  @ReactMethod
  fun requestCapsulePermission(promise: Promise) {
    openPromotionSettings()
    promise.resolve(true)
  }

  @ReactMethod
  fun startOrUpdateCapsule(payload: ReadableMap, promise: Promise) {
    try {
      val nm = getNotificationManager()
      ensureChannel(nm)

      val titleText = if (payload.hasKey("title")) payload.getString("title") ?: "步履寻味 · 行程中" else "步履寻味 · 行程中"
      val bodyText = if (payload.hasKey("body")) payload.getString("body") ?: "" else ""
      val rawChip = if (payload.hasKey("chipText")) payload.getString("chipText") ?: "行程中" else "行程中"
      val subText = if (payload.hasKey("subText")) payload.getString("subText") ?: "" else ""
      val completedCount = if (payload.hasKey("completedCount")) payload.getInt("completedCount") else 0
      val totalCount = max(1, if (payload.hasKey("totalCount")) payload.getInt("totalCount") else 1)
      val progressRatio = if (payload.hasKey("progressRatio")) {
        payload.getDouble("progressRatio").coerceIn(0.0, 1.0)
      } else {
        completedCount.toDouble() / totalCount.toDouble()
      }
      val progressInt = (progressRatio * 1000.0).toInt().coerceIn(0, 1000)

      // Android 16/17 status-bar Live Update chip works best with concise critical text (<= 10 chars)
      val shortChip = rawChip.trim().take(10).ifEmpty { "\$completedCount/\$totalCount" }

      val launchIntent = reactContext.packageManager.getLaunchIntentForPackage(reactContext.packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
      val pendingIntent = if (launchIntent != null) {
        PendingIntent.getActivity(
          reactContext,
          9001,
          launchIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      } else {
        null
      }

      val smallIconRes = reactContext.applicationInfo.icon
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(reactContext, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(reactContext)
      }

      builder
        .setSmallIcon(smallIconRes)
        .setContentTitle(titleText)
        .setContentText(bodyText)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setAutoCancel(false)
        .setColorized(false)
        .setCategory(Notification.CATEGORY_NAVIGATION)
        .setVisibility(Notification.VISIBILITY_PUBLIC)

      if (subText.isNotBlank()) {
        builder.setSubText(subText)
      }
      if (pendingIntent != null) {
        builder.setContentIntent(pendingIntent)
      }

      // Android 16 / 17 (API 36 / 37) Official Live Updates Promotion + ProgressStyle
      if (Build.VERSION.SDK_INT >= 36) {
        val extras = Bundle().apply {
          putBoolean("android.requestPromotedOngoing", true)
        }
        builder.addExtras(extras)

        try {
          builder.javaClass.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType)
            .invoke(builder, true)
        } catch (t: Throwable) {
          Log.w(TAG, "setRequestPromotedOngoing reflection failed: \${t.message}")
        }

        try {
          builder.javaClass.getMethod("setShortCriticalText", CharSequence::class.java)
            .invoke(builder, shortChip)
        } catch (t: Throwable) {
          Log.w(TAG, "setShortCriticalText reflection failed: \${t.message}")
        }

        val progressStyle = buildProgressStyle(progressInt, completedCount, totalCount)
        if (progressStyle != null) {
          builder.setStyle(progressStyle)
        }
      } else {
        builder.setProgress(1000, progressInt, false)
      }

      val notification = builder.build()

      var hasPromotable = false
      if (Build.VERSION.SDK_INT >= 36) {
        try {
          hasPromotable = (notification.javaClass.getMethod("hasPromotableCharacteristics")
            .invoke(notification) as? Boolean) ?: false
        } catch (t: Throwable) {
          Log.w(TAG, "hasPromotableCharacteristics check failed: \${t.message}")
        }
      }

      val canPromoted = canPostPromoted(nm)
      nm.notify(NOTIFICATION_ID, notification)

      Log.i(
        TAG,
        "Posted Native Live Update: sdk=\${Build.VERSION.SDK_INT}, canPostPromoted=\$canPromoted, hasPromotable=\$hasPromotable, chip=\$shortChip, progress=\$progressInt"
      )

      if (Build.VERSION.SDK_INT >= 36 && !canPromoted && !promptedPromotionSettings) {
        promptedPromotionSettings = true
        openPromotionSettings()
      }

      promise.resolve(canPromoted && hasPromotable)
    } catch (e: Exception) {
      Log.e(TAG, "startOrUpdateCapsule failed: \${e.message}", e)
      promise.reject("CAPSULE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stopCapsule(promise: Promise) {
    try {
      getNotificationManager().cancel(NOTIFICATION_ID)
      Log.i(TAG, "Cancelled Native Live Update capsule")
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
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
  // 1. Add POST_PROMOTED_NOTIFICATIONS (Android 16/17 official Live Updates / ColorOS Fluid Cloud)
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

  // 3. Register WanderStepLiveCapsulePackage in MainApplication.kt (Expo SDK 52 compatible)
  config = withMainApplication(config, (cfg) => {
    let contents = cfg.modResults.contents;
    if (!contents.includes('WanderStepLiveCapsulePackage')) {
      if (/PackageList\(this\)\.packages\.apply\s*\{/.test(contents)) {
        contents = contents.replace(
          /(PackageList\(this\)\.packages\.apply\s*\{)/,
          `$1\n              add(WanderStepLiveCapsulePackage())`
        );
      } else if (/val\s+packages\s*=\s*PackageList\(this\)\.packages/.test(contents)) {
        contents = contents.replace(
          /(val\s+packages\s*=\s*PackageList\(this\)\.packages[^\n]*)/,
          `$1\n            packages.add(WanderStepLiveCapsulePackage())`
        );
      } else if (/return\s+packages/.test(contents)) {
        contents = contents.replace(
          /return\s+packages/,
          `packages.add(WanderStepLiveCapsulePackage())\n            return packages`
        );
      } else {
        throw new Error('withNativeLiveCapsule: failed to locate getPackages() in MainApplication.kt');
      }
    }
    cfg.modResults.contents = contents;
    return cfg;
  });

  return config;
};
