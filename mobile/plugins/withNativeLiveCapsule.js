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
import android.os.Handler
import android.os.Looper
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

/**
 * Native Android Top Capsule / ColorOS Fluid Cloud / Android 16 Live Updates Module:
 * - Renders our animated Cyber Tech Traveler ("科技小人") directly onto the native
 *   Notification.ProgressStyle tracker icon + status-bar capsule small icon.
 * - Uses native Android 16 Live Updates (setRequestPromotedOngoing + setShortCriticalText + ProgressStyle)
 *   and ColorOS Fluid Cloud promotion extras instead of a plain notification-bar alert.
 */
class WanderStepLiveCapsuleModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val CHANNEL_ID = "wanderstep_live_capsule_v2"
    private const val NOTIFICATION_ID = 42088
    private const val ANIM_INTERVAL_MS = 1200L
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private var isCapsuleActive = false
  private var animFrame = 0

  private var lastTitle = "步履寻味 · 行程中"
  private var lastBody = ""
  private var lastChipText = "行程中"
  private var lastSubText = ""
  private var lastCompleted = 0
  private var lastTotal = 1
  private var lastProgressRatio = 0.0

  private val animRunnable = object : Runnable {
    override fun run() {
      if (!isCapsuleActive) return
      animFrame = (animFrame + 1) % 2
      try {
        postNativeCapsule(animFrame)
      } catch (_: Throwable) {
        // Ignore transient UI thread errors
      }
      mainHandler.postDelayed(this, ANIM_INTERVAL_MS)
    }
  }

  override fun getName(): String = "WanderStepLiveCapsule"

  private fun ensureChannel(nm: NotificationManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val existing = nm.getNotificationChannel(CHANNEL_ID)
      if (existing == null) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "行程实时胶囊（灵动岛 / 流体云）",
          NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
          description = "在顶部状态栏胶囊与流体云实时展示科技小人进度与下一站信息"
          setSound(null, null)
          enableVibration(false)
          setShowBadge(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(channel)
      }
    }
  }

  /**
   * Programmatically draws the cute Cyber Tech Traveler ("科技小人") with 2 walking frames.
   * When monochrome=true, draws a crisp white silhouette suitable for the top status-bar capsule icon.
   */
  private fun drawTechCharacterBitmap(sizePx: Int, frame: Int, monochrome: Boolean): Bitmap {
    val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val s = sizePx / 64f
    val bobY = if (frame == 1) -2.2f * s else 0f

    if (monochrome) {
      paint.color = Color.WHITE
      // Head / cyber helmet
      canvas.drawRoundRect(RectF(18f * s, (8f + bobY / s) * s, 46f * s, (30f + bobY / s) * s), 10f * s, 10f * s, paint)
      // Antenna dot
      canvas.drawCircle(32f * s, (5f + bobY / s) * s, 3f * s, paint)
      // Torso
      canvas.drawRoundRect(RectF(20f * s, (32f + bobY / s) * s, 44f * s, (49f + bobY / s) * s), 6f * s, 6f * s, paint)
      // Animated stepping legs
      val leftLegX = if (frame == 0) 24f else 21f
      val rightLegX = if (frame == 0) 36f else 39f
      canvas.drawRoundRect(RectF(leftLegX * s, 48f * s, (leftLegX + 6f) * s, 60f * s), 3f * s, 3f * s, paint)
      canvas.drawRoundRect(RectF(rightLegX * s, 48f * s, (rightLegX + 6f) * s, 58f * s), 3f * s, 3f * s, paint)
      return bmp
    }

    // Full-color Cyber Tech Traveler ("科技小人") for native ProgressStyle tracker icon
    // Subtle dark cyber aura circle
    paint.color = Color.parseColor("#111827")
    canvas.drawCircle(32f * s, 32f * s, 30f * s, paint)
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 2.4f * s
    paint.color = Color.parseColor("#38BDF8")
    canvas.drawCircle(32f * s, 32f * s, 28.5f * s, paint)
    paint.style = Paint.Style.FILL

    // Antenna
    paint.color = Color.parseColor("#38BDF8")
    canvas.drawCircle(32f * s, 9f * s + bobY, 3f * s, paint)

    // Cyber helmet
    paint.color = Color.parseColor("#E2E8F0")
    canvas.drawRoundRect(RectF(18f * s, 12f * s + bobY, 46f * s, 32f * s + bobY), 10f * s, 10f * s, paint)

    // Glowing cyan visor
    paint.color = Color.parseColor("#0F172A")
    canvas.drawRoundRect(RectF(21f * s, 16f * s + bobY, 43f * s, 27f * s + bobY), 5f * s, 5f * s, paint)
    paint.color = Color.parseColor("#38BDF8")
    canvas.drawCircle(27.5f * s, 21.5f * s + bobY, 2.3f * s, paint)
    canvas.drawCircle(36.5f * s, 21.5f * s + bobY, 2.3f * s, paint)

    // Explorer terracotta jacket + golden compass core
    paint.color = Color.parseColor("#C85A32")
    canvas.drawRoundRect(RectF(20f * s, 33f * s + bobY, 44f * s, 48f * s + bobY), 6f * s, 6f * s, paint)
    paint.color = Color.parseColor("#FDE68A")
    canvas.drawCircle(32f * s, 40.5f * s + bobY, 3.2f * s, paint)

    // Animated stepping legs
    paint.color = Color.parseColor("#38BDF8")
    val lX = if (frame == 0) 23f else 20f
    val rX = if (frame == 0) 35f else 38f
    val lBot = if (frame == 0) 57f else 54f
    val rBot = if (frame == 0) 54f else 57f
    canvas.drawRoundRect(RectF(lX * s, 47f * s, (lX + 5.5f) * s, lBot * s), 2.8f * s, 2.8f * s, paint)
    canvas.drawRoundRect(RectF(rX * s, 47f * s, (rX + 5.5f) * s, rBot * s), 2.8f * s, 2.8f * s, paint)

    return bmp
  }

  private fun postNativeCapsule(frame: Int) {
    val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    ensureChannel(nm)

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

    val safeTotal = maxOf(1, lastTotal)
    val safeCompleted = minOf(maxOf(0, lastCompleted), safeTotal)
    val progressMax = 1000
    val progressNow = minOf(progressMax, maxOf(0, (lastProgressRatio * progressMax).toInt()))

    val techCharSmall = drawTechCharacterBitmap(48, frame, true)
    val techCharTracker = drawTechCharacterBitmap(96, frame, false)

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(reactContext, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(reactContext)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      builder.setSmallIcon(Icon.createWithBitmap(techCharSmall))
    } else {
      builder.setSmallIcon(reactContext.applicationInfo.icon)
    }

    builder
      .setContentTitle(lastTitle)
      .setContentText(lastBody)
      .setSubText(lastSubText.ifEmpty { "已打卡 $safeCompleted/$safeTotal" })
      .setLargeIcon(techCharTracker)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setAutoCancel(false)
      .setCategory(Notification.CATEGORY_NAVIGATION)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setColor(0xFF0F172A.toInt())
      .setColorized(true)
      .setUsesChronometer(true)
      .setProgress(progressMax, progressNow, false)

    if (pendingIntent != null) {
      builder.setContentIntent(pendingIntent)
    }

    val extras = Bundle().apply {
      putBoolean("android.requestPromotedOngoing", true)
      putString("android.shortCriticalText", lastChipText.take(18))
      putString("android.substName", "步履寻味")
      // ColorOS / OnePlus Fluid Cloud promotion hints
      putBoolean("oplus.live_capsule", true)
      putString("oplus.live_capsule_text", lastChipText.take(18))
    }
    builder.addExtras(extras)

    // Native Android 16 (API 36) / ColorOS 16 Live Updates: Notification.ProgressStyle + Tech Character Tracker Icon!
    var appliedProgressStyle = false
    try {
      val dollar = '\$'
      val progressStyleClass = Class.forName("android.app.Notification" + dollar + "ProgressStyle")
      val segmentClass = Class.forName("android.app.Notification" + dollar + "ProgressStyle" + dollar + "Segment")
      val pointClass = Class.forName("android.app.Notification" + dollar + "ProgressStyle" + dollar + "Point")

      val ps = progressStyleClass.getDeclaredConstructor().newInstance()
      progressStyleClass.getMethod("setStyledByProgress", Boolean::class.javaPrimitiveType).invoke(ps, true)
      progressStyleClass.getMethod("setProgress", Int::class.javaPrimitiveType).invoke(ps, progressNow)

      // Attach our animated 科技小人 directly as the moving ProgressTrackerIcon on the native capsule!
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val trackerIcon = Icon.createWithBitmap(techCharTracker)
        progressStyleClass.getMethod("setProgressTrackerIcon", Icon::class.java).invoke(ps, trackerIcon)
      }

      // Build exact N cyber-tech colored segments for N planned destinations
      val segWeight = maxOf(1, progressMax / safeTotal)
      val addSegMethod = progressStyleClass.getMethod("addProgressSegment", segmentClass)
      val addPtMethod = progressStyleClass.getMethod("addProgressPoint", pointClass)
      val segColorMethod = segmentClass.getMethod("setColor", Int::class.javaPrimitiveType)
      val ptColorMethod = pointClass.getMethod("setColor", Int::class.javaPrimitiveType)

      for (i in 0 until safeTotal) {
        val seg = segmentClass.getDeclaredConstructor(Int::class.javaPrimitiveType).newInstance(segWeight)
        val segColor = when {
          i < safeCompleted -> 0xFF22C55E.toInt() // Completed: neon emerald
          i == safeCompleted -> 0xFF38BDF8.toInt() // Active: cyber cyan
          else -> 0xFF334155.toInt() // Upcoming: dark slate
        }
        segColorMethod.invoke(seg, segColor)
        addSegMethod.invoke(ps, seg)

        val ptPos = minOf(progressMax, (i + 1) * segWeight)
        val pt = pointClass.getDeclaredConstructor(Int::class.javaPrimitiveType).newInstance(ptPos)
        ptColorMethod.invoke(pt, if (i < safeCompleted) 0xFF22C55E.toInt() else 0xFFC85A32.toInt())
        addPtMethod.invoke(ps, pt)
      }

      builder.setStyle(ps as Notification.Style)
      appliedProgressStyle = true
    } catch (_: Throwable) {
      // Device OS < Android 16 API 36; falls back cleanly to promoted ongoing capsule with tech-character icon
    }

    if (!appliedProgressStyle) {
      builder.setStyle(Notification.BigTextStyle().bigText(lastBody))
    }

    // Native Android 16 Live Updates capsule promotion methods (reflection-safe across SDKs)
    try {
      builder.javaClass.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType)
        .invoke(builder, true)
    } catch (_: Throwable) {
    }
    try {
      builder.javaClass.getMethod("setShortCriticalText", String::class.java)
        .invoke(builder, lastChipText.take(18))
    } catch (_: Throwable) {
    }

    val notification = builder.build()
    notification.flags = notification.flags or Notification.FLAG_ONGOING_EVENT or Notification.FLAG_NO_CLEAR
    nm.notify(NOTIFICATION_ID, notification)
  }

  @ReactMethod
  fun startOrUpdateCapsule(payload: ReadableMap, promise: Promise) {
    try {
      lastTitle = if (payload.hasKey("title")) payload.getString("title") ?: "步履寻味 · 行程中" else "步履寻味 · 行程中"
      lastBody = if (payload.hasKey("body")) payload.getString("body") ?: "" else ""
      lastChipText = if (payload.hasKey("chipText")) payload.getString("chipText") ?: lastTitle else lastTitle
      lastSubText = if (payload.hasKey("subText")) payload.getString("subText") ?: "" else ""
      lastCompleted = if (payload.hasKey("completedCount")) payload.getInt("completedCount") else 0
      lastTotal = if (payload.hasKey("totalCount")) payload.getInt("totalCount") else 1
      lastProgressRatio = if (payload.hasKey("progressRatio")) {
        payload.getDouble("progressRatio")
      } else {
        lastCompleted.toDouble() / maxOf(1, lastTotal).toDouble()
      }

      postNativeCapsule(animFrame)

      if (!isCapsuleActive) {
        isCapsuleActive = true
        mainHandler.removeCallbacks(animRunnable)
        mainHandler.postDelayed(animRunnable, ANIM_INTERVAL_MS)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CAPSULE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stopCapsule(promise: Promise) {
    try {
      isCapsuleActive = false
      mainHandler.removeCallbacks(animRunnable)
      val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.cancel(NOTIFICATION_ID)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CAPSULE_STOP_ERROR", e.message, e)
    }
  }

  override fun invalidate() {
    isCapsuleActive = false
    mainHandler.removeCallbacks(animRunnable)
    super.invalidate()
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
