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
import android.graphics.Path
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
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

/**
 * True Native Android 16 / 17 (API 36 / 37) Live Updates & ColorOS Fluid Cloud Capsule:
 * - ZERO WindowManager floating overlay!
 * - Uses official Android 16/17 Promoted Ongoing Notification API:
 *   POST_PROMOTED_NOTIFICATIONS + setRequestPromotedOngoing(true) +
 *   setShortCriticalText(...) + Notification.ProgressStyle + setProgressTrackerIcon + setLargeIcon.
 * - Features 4 weather- & temperature-adaptive cute cartoon forms:
 *   1) "rain": cute chibi traveler holding an umbrella in a yellow raincoat with falling raindrops
 *   2) "hot_sun": cute chibi traveler wearing a straw sunhat & sunglasses under radiating sunbeams
 *   3) "cold": cute chibi traveler in a knitted beanie & fluttering red scarf with snowflakes
 *   4) "sunny_mild": cheerful cute chibi traveler with explorer cap walking happily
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
          description = "用于在一加流体云 / Android 实况灵动岛展示实时行程进度与天气卡通形象"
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
   * Renders our adorable weather- & temperature-adaptive cartoon traveler bitmap
   * for both the native ProgressStyle tracker icon and the expanded Fluid Cloud LargeIcon.
   *
   * weatherMood: "rain" | "hot_sun" | "cold" | "sunny_mild"
   * walkFrame: 0..3 (animates walking legs, raindrops, sunbeams, and scarf)
   */
  private fun buildCuteWeatherTravelerBitmap(
    sizePx: Int,
    weatherMood: String,
    walkFrame: Int
  ): Bitmap {
    val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    val s = sizePx / 64f
    val stepSwing = when (walkFrame % 4) {
      0 -> -3.2f * s
      1 -> 0.8f * s
      2 -> 3.2f * s
      else -> -0.8f * s
    }
    val bobY = if (walkFrame % 2 == 0) -0.9f * s else 0.7f * s

    // 1. Weather-matched circular backdrop + accent ring
    val bgColor = when (weatherMood) {
      "rain" -> Color.parseColor("#0C4A6E")       // cozy rainy sky blue
      "hot_sun" -> Color.parseColor("#7C2D12")    // warm sunny amber-brown
      "cold" -> Color.parseColor("#1E293B")       // crisp winter slate
      else -> Color.parseColor("#064E3B")         // fresh sunny-mild emerald
    }
    val ringColor = when (weatherMood) {
      "rain" -> Color.parseColor("#38BDF8")
      "hot_sun" -> Color.parseColor("#FBBF24")
      "cold" -> Color.parseColor("#93C5FD")
      else -> Color.parseColor("#34D399")
    }
    p.style = Paint.Style.FILL
    p.color = bgColor
    c.drawCircle(32f * s, 32f * s, 30f * s, p)
    p.style = Paint.Style.STROKE
    p.strokeWidth = 2.4f * s
    p.color = ringColor
    c.drawCircle(32f * s, 32f * s, 29f * s, p)
    p.style = Paint.Style.FILL

    // 2. Weather Background Effects
    when (weatherMood) {
      "rain" -> {
        // Animated falling raindrops
        p.color = Color.parseColor("#7DD3FC")
        p.strokeWidth = 1.9f * s
        p.strokeCap = Paint.Cap.ROUND
        val rainShift = (walkFrame % 2) * 3.5f * s
        val drops = arrayOf(
          floatArrayOf(12f, 14f),
          floatArrayOf(50f, 16f),
          floatArrayOf(14f, 34f),
          floatArrayOf(52f, 36f),
          floatArrayOf(20f, 48f),
          floatArrayOf(46f, 50f)
        )
        for (d in drops) {
          val rx = d[0] * s
          val ry = d[1] * s + rainShift
          c.drawLine(rx, ry, rx - 2.2f * s, ry + 5.2f * s, p)
        }
      }
      "hot_sun" -> {
        // Glowing sun & animated sunbeams in top-right
        val sunX = 50f * s
        val sunY = 14f * s
        p.color = Color.parseColor("#FDE047")
        c.drawCircle(sunX, sunY, 5.2f * s, p)
        p.strokeWidth = 1.7f * s
        p.strokeCap = Paint.Cap.ROUND
        val angleOffset = (walkFrame % 2) * 0.35
        for (k in 0 until 8) {
          val a = k * (Math.PI / 4.0) + angleOffset
          val r1 = 6.8f * s
          val r2 = 9.4f * s
          c.drawLine(
            sunX + (cos(a) * r1).toFloat(),
            sunY + (sin(a) * r1).toFloat(),
            sunX + (cos(a) * r2).toFloat(),
            sunY + (sin(a) * r2).toFloat(),
            p
          )
        }
      }
      "cold" -> {
        // Soft snowflakes
        p.color = Color.parseColor("#E0F2FE")
        val snowShift = (walkFrame % 2) * 2.5f * s
        c.drawCircle(13f * s, 18f * s + snowShift, 1.9f * s, p)
        c.drawCircle(50f * s, 16f * s + snowShift, 2.2f * s, p)
        c.drawCircle(15f * s, 42f * s + snowShift, 1.6f * s, p)
        c.drawCircle(49f * s, 39f * s + snowShift, 1.8f * s, p)
      }
      else -> {
        // Soft floating sunny cloud + sparkles
        p.color = Color.argb(95, 255, 255, 255)
        c.drawCircle(47f * s, 15f * s, 4.2f * s, p)
        c.drawCircle(51f * s, 16f * s, 3.4f * s, p)
        c.drawCircle(43f * s, 16.5f * s, 3.0f * s, p)
        p.color = Color.parseColor("#FDE047")
        c.drawCircle(15f * s, 16f * s, 2.0f * s, p)
      }
    }

    val cx = 32f * s
    val headY = (if (weatherMood == "rain") 32f else 27f) * s + bobY

    // 3. Cute Legs (walking animation!)
    p.color = Color.parseColor("#334155")
    p.strokeWidth = 3.8f * s
    p.strokeCap = Paint.Cap.ROUND
    val hipY = headY + 19f * s
    val footY = hipY + 9f * s
    c.drawLine(cx - 3.5f * s, hipY, cx - 3.5f * s + stepSwing, footY, p)
    c.drawLine(cx + 3.5f * s, hipY, cx + 3.5f * s - stepSwing, footY, p)

    // Tiny shoes
    p.color = if (weatherMood == "rain") Color.parseColor("#FACC15") else Color.parseColor("#F97316")
    c.drawCircle(cx - 3.5f * s + stepSwing, footY, 2.3f * s, p)
    c.drawCircle(cx + 3.5f * s - stepSwing, footY, 2.3f * s, p)

    // 4. Cute Chibi Body (outfit adapts to weather & temperature!)
    val outfitColor = when (weatherMood) {
      "rain" -> Color.parseColor("#FACC15")     // bright yellow raincoat
      "hot_sun" -> Color.parseColor("#38BDF8")  // cool breathable sky tee
      "cold" -> Color.parseColor("#60A5FA")     // cozy winter puffer jacket
      else -> Color.parseColor("#FB923C")       // cheerful coral travel hoodie
    }
    p.color = outfitColor
    c.drawRoundRect(
      RectF(cx - 8.5f * s, headY + 8.5f * s, cx + 8.5f * s, hipY + 1.5f * s),
      5.5f * s,
      5.5f * s,
      p
    )

    // Arms
    p.color = outfitColor
    p.strokeWidth = 3.2f * s
    if (weatherMood == "rain") {
      // Right arm raised holding umbrella handle!
      c.drawLine(cx + 7.5f * s, headY + 11f * s, cx + 12.5f * s, headY + 4f * s, p)
      c.drawLine(cx - 7.5f * s, headY + 11f * s, cx - 11f * s, headY + 16f * s, p)
    } else {
      c.drawLine(cx - 7.5f * s, headY + 11f * s, cx - 11.5f * s, headY + 15f * s - stepSwing * 0.4f, p)
      c.drawLine(cx + 7.5f * s, headY + 11f * s, cx + 11.5f * s, headY + 15f * s + stepSwing * 0.4f, p)
    }

    // Cold weather fluttering red scarf
    if (weatherMood == "cold") {
      p.color = Color.parseColor("#EF4444")
      c.drawRoundRect(
        RectF(cx - 8.5f * s, headY + 7.2f * s, cx + 8.5f * s, headY + 11.5f * s),
        2.5f * s,
        2.5f * s,
        p
      )
      // Fluttering scarf tail
      val scarfEnd = if (walkFrame % 2 == 0) 15f * s else 13f * s
      c.drawRoundRect(
        RectF(cx + 5f * s, headY + 9.5f * s, cx + scarfEnd, headY + 13.5f * s),
        2f * s,
        2f * s,
        p
      )
    }

    // 5. Cute Round Chibi Head
    p.color = Color.parseColor("#FFE4C4") // warm peach skin
    c.drawCircle(cx, headY, 9.6f * s, p)

    // Rosy cheeks
    p.color = Color.argb(140, 251, 113, 133)
    c.drawCircle(cx - 5.4f * s, headY + 2.5f * s, 2.1f * s, p)
    c.drawCircle(cx + 5.4f * s, headY + 2.5f * s, 2.1f * s, p)

    // Eyes / Sunglasses
    if (weatherMood == "hot_sun") {
      // Cool UV sunglasses!
      p.color = Color.parseColor("#0F172A")
      c.drawRoundRect(RectF(cx - 7.6f * s, headY - 2.6f * s, cx - 0.8f * s, headY + 2.2f * s), 1.8f * s, 1.8f * s, p)
      c.drawRoundRect(RectF(cx + 0.8f * s, headY - 2.6f * s, cx + 7.6f * s, headY + 2.2f * s), 1.8f * s, 1.8f * s, p)
      p.strokeWidth = 1.4f * s
      c.drawLine(cx - 1f * s, headY - 0.4f * s, cx + 1f * s, headY - 0.4f * s, p)
      // Sunglasses shine
      p.color = Color.WHITE
      c.drawCircle(cx - 5.2f * s, headY - 0.9f * s, 0.9f * s, p)
      c.drawCircle(cx + 3.2f * s, headY - 0.9f * s, 0.9f * s, p)
      // Cute sweat drop
      p.color = Color.parseColor("#38BDF8")
      c.drawCircle(cx + 9.2f * s, headY - 3.8f * s, 1.7f * s, p)
    } else {
      // Sparkling cute eyes
      p.color = Color.parseColor("#1E293B")
      c.drawCircle(cx - 3.4f * s, headY - 0.6f * s, 1.7f * s, p)
      c.drawCircle(cx + 3.4f * s, headY - 0.6f * s, 1.7f * s, p)
      p.color = Color.WHITE
      c.drawCircle(cx - 3.9f * s, headY - 1.2f * s, 0.65f * s, p)
      c.drawCircle(cx + 2.9f * s, headY - 1.2f * s, 0.65f * s, p)
    }

    // Happy smile
    p.style = Paint.Style.STROKE
    p.color = Color.parseColor("#9A3412")
    p.strokeWidth = 1.4f * s
    c.drawArc(
      RectF(cx - 2.6f * s, headY + 1.5f * s, cx + 2.6f * s, headY + 5.2f * s),
      15f,
      150f,
      false,
      p
    )
    p.style = Paint.Style.FILL

    // 6. Weather Headgear / Umbrella!
    when (weatherMood) {
      "rain" -> {
        // Umbrella stick held by right hand up through canopy
        p.color = Color.parseColor("#E2E8F0")
        p.strokeWidth = 2.0f * s
        c.drawLine(cx + 12.5f * s, headY + 5f * s, cx + 2f * s, headY - 14.5f * s, p)
        // Bright coral-red cute umbrella dome!
        val umbRect = RectF(cx - 17f * s, headY - 21f * s, cx + 19f * s, headY - 3f * s)
        p.color = Color.parseColor("#FB7185")
        c.drawArc(umbRect, 180f, 180f, true, p)
        // Cute white stripe accent on umbrella
        p.color = Color.parseColor("#FDA4AF")
        c.drawArc(RectF(cx - 6f * s, headY - 21f * s, cx + 8f * s, headY - 3f * s), 180f, 180f, true, p)
        // Umbrella top tip
        p.color = Color.parseColor("#FDE047")
        c.drawCircle(cx + 1f * s, headY - 21.5f * s, 1.8f * s, p)
      }
      "hot_sun" -> {
        // Wide-brim straw sunhat!
        p.color = Color.parseColor("#FDE047")
        c.drawOval(RectF(cx - 14.5f * s, headY - 10.5f * s, cx + 14.5f * s, headY - 4.2f * s), p)
        c.drawArc(RectF(cx - 9f * s, headY - 16.5f * s, cx + 9f * s, headY - 4.5f * s), 180f, 180f, true, p)
        // Coral hat ribbon
        p.color = Color.parseColor("#F97316")
        c.drawRect(cx - 8.5f * s, headY - 9.2f * s, cx + 8.5f * s, headY - 7.0f * s, p)
      }
      "cold" -> {
        // Cozy knitted beanie with pom-pom
        p.color = Color.parseColor("#3B82F6")
        c.drawArc(RectF(cx - 10.2f * s, headY - 15.5f * s, cx + 10.2f * s, headY - 1.5f * s), 180f, 180f, true, p)
        p.color = Color.parseColor("#DBEAFE")
        c.drawRoundRect(RectF(cx - 10.5f * s, headY - 9.5f * s, cx + 10.5f * s, headY - 5.5f * s), 2.5f * s, 2.5f * s, p)
        c.drawCircle(cx, headY - 16.5f * s, 3.0f * s, p)
      }
      else -> {
        // Cheerful explorer cap + tiny green sprout
        p.color = Color.parseColor("#10B981")
        c.drawArc(RectF(cx - 9.8f * s, headY - 14.5f * s, cx + 9.8f * s, headY - 1.5f * s), 180f, 180f, true, p)
        c.drawRoundRect(RectF(cx - 4f * s, headY - 9.2f * s, cx + 12.5f * s, headY - 6.0f * s), 2.2f * s, 2.2f * s, p)
        p.color = Color.parseColor("#FEF08A")
        c.drawCircle(cx, headY - 11.2f * s, 1.8f * s, p)
      }
    }

    return bmp
  }

  private fun buildProgressStyle(
    progressInt: Int,
    completedCount: Int,
    totalCount: Int,
    weatherMood: String,
    walkFrame: Int
  ): Notification.Style? {
    if (Build.VERSION.SDK_INT < 36) return null
    return try {
      val styleClass = Class.forName("android.app.Notification" + '$' + "ProgressStyle")
      val segmentClass = Class.forName("android.app.Notification" + '$' + "ProgressStyle" + '$' + "Segment")
      val styleObj = styleClass.getDeclaredConstructor().newInstance()

      styleClass.getMethod("setProgress", Int::class.javaPrimitiveType)
        .invoke(styleObj, progressInt)

      try {
        styleClass.getMethod("setStyledByProgress", Boolean::class.javaPrimitiveType)
          .invoke(styleObj, true)
      } catch (_: Throwable) {
      }

      // Attach our weather-adaptive cute cartoon traveler right on the native progress tracker!
      try {
        val trackerIcon = Icon.createWithBitmap(buildCuteWeatherTravelerBitmap(96, weatherMood, walkFrame))
        styleClass.getMethod("setProgressTrackerIcon", Icon::class.java)
          .invoke(styleObj, trackerIcon)
      } catch (t: Throwable) {
        Log.w(TAG, "setProgressTrackerIcon failed: \${t.message}")
      }

      val activeLegColor = when (weatherMood) {
        "rain" -> Color.parseColor("#38BDF8")
        "hot_sun" -> Color.parseColor("#F59E0B")
        "cold" -> Color.parseColor("#60A5FA")
        else -> Color.parseColor("#F97316")
      }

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
          i < completedCount -> Color.parseColor("#22C55E")
          i == completedCount -> activeLegColor
          else -> Color.parseColor("#CBD5E1")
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
      val weatherMood = if (payload.hasKey("weatherMood")) payload.getString("weatherMood") ?: "sunny_mild" else "sunny_mild"
      val walkFrame = if (payload.hasKey("walkFrame")) payload.getInt("walkFrame") else 0
      val completedCount = if (payload.hasKey("completedCount")) payload.getInt("completedCount") else 0
      val totalCount = max(1, if (payload.hasKey("totalCount")) payload.getInt("totalCount") else 1)
      val progressRatio = if (payload.hasKey("progressRatio")) {
        payload.getDouble("progressRatio").coerceIn(0.0, 1.0)
      } else {
        completedCount.toDouble() / totalCount.toDouble()
      }
      val progressInt = (progressRatio * 1000.0).toInt().coerceIn(0, 1000)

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

      val largeAvatarBmp = buildCuteWeatherTravelerBitmap(160, weatherMood, walkFrame)

      builder
        .setSmallIcon(smallIconRes)
        .setLargeIcon(largeAvatarBmp)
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

        val progressStyle = buildProgressStyle(progressInt, completedCount, totalCount, weatherMood, walkFrame)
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
        "Posted Native Live Update: sdk=\${Build.VERSION.SDK_INT}, mood=\$weatherMood, frame=\$walkFrame, canPostPromoted=\$canPromoted, hasPromotable=\$hasPromotable, chip=\$shortChip"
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
