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
 * - Collapsed capsule: crisp cute Xiaobai-style pet silhouette (setSmallIcon) + destination name (setShortCriticalText).
 * - Expanded card: ultra-clean minimal text + animated Xiaobai-style cute pet adapting to weather & temperature:
 *   1) "rain": Xiaobai in yellow raincoat holding an umbrella with falling raindrops
 *   2) "hot_sun": Xiaobai wearing cool sunglasses & straw sunhat under radiating sunbeams
 *   3) "cold": Xiaobai wearing cozy beanie & fluttering red scarf with snowflakes
 *   4) "sunny_mild": cheerful bouncy Xiaobai walking happily with wagging tail & floppy ears
 */
class WanderStepLiveCapsuleModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val TAG = "WanderStepCapsule"
    private const val CHANNEL_ID = "wanderstep-live-updates-v2"
    private const val CHANNEL_NAME = "行程实况灵动岛"
    private const val NOTIFICATION_ID = 9001
    private const val ANIM_INTERVAL_MS = 1800L
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private var promptedPromotionSettings = false
  private var isAnimating = false
  private var currentWalkFrame = 0

  // Cached latest state for smooth frame-by-frame pet animation
  private var lastTitle = "步履寻味"
  private var lastBody = ""
  private var lastChip = "行程中"
  private var lastSubText = ""
  private var lastMood = "sunny_mild"
  private var lastCompleted = 0
  private var lastTotal = 1
  private var lastProgressInt = 0

  private val animRunnable = object : Runnable {
    override fun run() {
      if (!isAnimating) return
      currentWalkFrame = (currentWalkFrame + 1) % 4
      try {
        postLiveNotification(isFrameTick = true)
      } catch (t: Throwable) {
        Log.w(TAG, "anim tick failed: \${t.message}")
      }
      mainHandler.postDelayed(this, ANIM_INTERVAL_MS)
    }
  }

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
          description = "用于在一加流体云 / Android 实况灵动岛展示实时目的地与可爱天气宠物"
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
    }
  }

  /**
   * Monochrome white alpha-masked silhouette of cute Xiaobai pet for the COLLAPSED
   * status-bar Dynamic Island / Fluid Cloud capsule (setSmallIcon).
   */
  private fun buildSmallXiaobaiIcon(weatherMood: String, walkFrame: Int): Icon {
    val size = 72
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    val s = size / 24f
    val bob = if (walkFrame % 2 == 0) -0.5f * s else 0.5f * s

    p.color = Color.WHITE
    p.style = Paint.Style.FILL

    if (weatherMood == "rain") {
      // Cute umbrella dome above Xiaobai in collapsed capsule!
      c.drawArc(RectF(4f * s, 1.5f * s + bob, 20f * s, 11.5f * s + bob), 180f, 180f, true, p)
      p.strokeWidth = 1.4f * s
      c.drawLine(12f * s, 6.5f * s + bob, 12f * s, 12.5f * s + bob, p)
    } else if (weatherMood == "hot_sun") {
      // Tiny sun sparkle in top-right
      c.drawCircle(19.5f * s, 4.5f * s, 2.2f * s, p)
    }

    val cy = (if (weatherMood == "rain") 15.2f else 12.2f) * s + bob
    // Floppy ears
    c.drawOval(RectF(3.2f * s, cy - 3.5f * s, 7.6f * s, cy + 3.2f * s), p)
    c.drawOval(RectF(16.4f * s, cy - 3.5f * s, 20.8f * s, cy + 3.2f * s), p)
    // Squishy round Xiaobai head + body
    c.drawOval(RectF(5.5f * s, cy - 5.2f * s, 18.5f * s, cy + 4.8f * s), p)
    c.drawRoundRect(RectF(7.2f * s, cy + 2.5f * s, 16.8f * s, cy + 7.8f * s), 3f * s, 3f * s, p)

    // Cut out cute eyes using CLEAR so the face is super recognizable in the status bar!
    val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      xfermode = android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.CLEAR)
    }
    if (weatherMood == "hot_sun") {
      c.drawRoundRect(RectF(7.4f * s, cy - 1.6f * s, 11.4f * s, cy + 1.0f * s), 0.8f * s, 0.8f * s, clearPaint)
      c.drawRoundRect(RectF(12.6f * s, cy - 1.6f * s, 16.6f * s, cy + 1.0f * s), 0.8f * s, 0.8f * s, clearPaint)
    } else {
      c.drawCircle(9.6f * s, cy - 0.3f * s, 1.25f * s, clearPaint)
      c.drawCircle(14.4f * s, cy - 0.3f * s, 1.25f * s, clearPaint)
    }

    return Icon.createWithBitmap(bmp)
  }

  /**
   * Full-color adorable Xiaobai-style bouncy pet companion (codex-pets.net/pets/xiaobai vibe)
   * with 4 dynamic weather & temperature outfits + 4-frame walking animation.
   */
  private fun buildCuteXiaobaiBitmap(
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
    val bobY = if (walkFrame % 2 == 0) -1.4f * s else 1.0f * s
    val earBounce = if (walkFrame % 2 == 0) -1.2f * s else 1.0f * s

    // 1. Cozy soft pastel backdrop circle matching weather
    val bgColor = when (weatherMood) {
      "rain" -> Color.parseColor("#0C4A6E")
      "hot_sun" -> Color.parseColor("#9A3412")
      "cold" -> Color.parseColor("#1E3A5F")
      else -> Color.parseColor("#065F46")
    }
    val ringColor = when (weatherMood) {
      "rain" -> Color.parseColor("#38BDF8")
      "hot_sun" -> Color.parseColor("#FBBF24")
      "cold" -> Color.parseColor("#93C5FD")
      else -> Color.parseColor("#6EE7B7")
    }
    p.style = Paint.Style.FILL
    p.color = bgColor
    c.drawCircle(32f * s, 32f * s, 30.5f * s, p)
    p.style = Paint.Style.STROKE
    p.strokeWidth = 2.2f * s
    p.color = ringColor
    c.drawCircle(32f * s, 32f * s, 29.4f * s, p)
    p.style = Paint.Style.FILL

    // 2. Weather Ambient Effects
    when (weatherMood) {
      "rain" -> {
        p.color = Color.parseColor("#7DD3FC")
        p.strokeWidth = 2.0f * s
        p.strokeCap = Paint.Cap.ROUND
        val shift = (walkFrame % 4) * 2.2f * s
        val drops = arrayOf(
          floatArrayOf(11f, 12f), floatArrayOf(51f, 14f),
          floatArrayOf(13f, 32f), floatArrayOf(52f, 35f),
          floatArrayOf(18f, 48f), floatArrayOf(47f, 49f)
        )
        for (d in drops) {
          val rx = d[0] * s
          val ry = d[1] * s + shift
          c.drawLine(rx, ry, rx - 2.3f * s, ry + 5.4f * s, p)
        }
      }
      "hot_sun" -> {
        val sunX = 50f * s
        val sunY = 14f * s
        p.color = Color.parseColor("#FDE047")
        c.drawCircle(sunX, sunY, 5.2f * s, p)
        p.strokeWidth = 1.8f * s
        p.strokeCap = Paint.Cap.ROUND
        val aOff = (walkFrame % 2) * 0.38
        for (k in 0 until 8) {
          val a = k * (Math.PI / 4.0) + aOff
          c.drawLine(
            sunX + (cos(a) * 6.8f * s).toFloat(),
            sunY + (sin(a) * 6.8f * s).toFloat(),
            sunX + (cos(a) * 9.8f * s).toFloat(),
            sunY + (sin(a) * 9.8f * s).toFloat(),
            p
          )
        }
      }
      "cold" -> {
        p.color = Color.parseColor("#E0F2FE")
        val shift = (walkFrame % 4) * 1.6f * s
        c.drawCircle(13f * s, 16f * s + shift, 2.0f * s, p)
        c.drawCircle(50f * s, 15f * s + shift, 2.2f * s, p)
        c.drawCircle(14f * s, 40f * s + shift, 1.7f * s, p)
        c.drawCircle(49f * s, 38f * s + shift, 1.9f * s, p)
      }
      else -> {
        p.color = Color.argb(110, 255, 255, 255)
        c.drawCircle(47f * s, 14f * s, 4.0f * s, p)
        c.drawCircle(51f * s, 15f * s, 3.2f * s, p)
        c.drawCircle(43f * s, 15.5f * s, 2.8f * s, p)
        p.color = Color.parseColor("#FEF08A")
        c.drawCircle(14f * s, 15f * s + (if (walkFrame % 2 == 0) -1f * s else 1f * s), 2.1f * s, p)
      }
    }

    val cx = 32f * s
    val headY = (if (weatherMood == "rain") 33f else 28f) * s + bobY

    // Ground soft shadow (squishes with walk bounce!)
    p.color = Color.argb(75, 0, 0, 0)
    val shadowW = if (walkFrame % 2 == 0) 11f * s else 13f * s
    c.drawOval(RectF(cx - shadowW, headY + 23.5f * s, cx + shadowW, headY + 27.5f * s), p)

    // Wagging fluffy white tail on the left
    p.color = Color.parseColor("#F8FAFC")
    val tailY = headY + 14f * s + (if (walkFrame % 2 == 0) -2.2f * s else 1.5f * s)
    c.drawCircle(cx - 11.5f * s, tailY, 3.4f * s, p)

    // Bouncy little white paws
    p.color = Color.parseColor("#FFFFFF")
    val pawY = headY + 21.5f * s
    c.drawOval(RectF(cx - 8f * s + stepSwing, pawY - 2.5f * s, cx - 1.5f * s + stepSwing, pawY + 3.2f * s), p)
    c.drawOval(RectF(cx + 1.5f * s - stepSwing, pawY - 2.5f * s, cx + 8f * s - stepSwing, pawY + 3.2f * s), p)

    // Chubby squishy Xiaobai white body
    p.color = Color.parseColor("#FFFFFF")
    c.drawOval(RectF(cx - 11f * s, headY + 6.5f * s, cx + 11f * s, headY + 22.5f * s), p)

    // Weather outfit over Xiaobai's squishy body
    when (weatherMood) {
      "rain" -> {
        // Cute yellow raincoat cape
        p.color = Color.parseColor("#FACC15")
        c.drawRoundRect(RectF(cx - 11.2f * s, headY + 7.5f * s, cx + 11.2f * s, headY + 20.5f * s), 6f * s, 6f * s, p)
      }
      "cold" -> {
        // Cozy red scarf with fluttering tail
        p.color = Color.parseColor("#EF4444")
        c.drawRoundRect(RectF(cx - 10.5f * s, headY + 7.0f * s, cx + 10.5f * s, headY + 11.8f * s), 3f * s, 3f * s, p)
        val tailLen = if (walkFrame % 2 == 0) 16.5f * s else 14f * s
        c.drawRoundRect(RectF(cx + 5f * s, headY + 9.2f * s, cx + tailLen, headY + 13.5f * s), 2f * s, 2f * s, p)
      }
      "hot_sun" -> {
        // Cool sky-blue summer bandana
        p.color = Color.parseColor("#38BDF8")
        c.drawRoundRect(RectF(cx - 9.5f * s, headY + 7.5f * s, cx + 9.5f * s, headY + 11.5f * s), 2.5f * s, 2.5f * s, p)
      }
      else -> {
        // Cute coral explorer kerchief
        p.color = Color.parseColor("#FB923C")
        c.drawRoundRect(RectF(cx - 9.2f * s, headY + 7.5f * s, cx + 9.2f * s, headY + 11.2f * s), 2.5f * s, 2.5f * s, p)
      }
    }

    // Floppy bouncy white puppy ears (signature Xiaobai look!)
    p.color = Color.parseColor("#F1F5F9")
    c.drawOval(RectF(cx - 16.2f * s, headY - 6.5f * s + earBounce, cx - 8.2f * s, headY + 6.5f * s + earBounce), p)
    c.drawOval(RectF(cx + 8.2f * s, headY - 6.5f * s - earBounce, cx + 16.2f * s, headY + 6.5f * s - earBounce), p)

    // Squishy round snow-white Xiaobai head
    p.color = Color.parseColor("#FFFFFF")
    c.drawOval(RectF(cx - 12.2f * s, headY - 10.2f * s, cx + 12.2f * s, headY + 9.8f * s), p)

    // Rosy kawaii pink blush
    p.color = Color.argb(165, 251, 113, 133)
    c.drawOval(RectF(cx - 9.2f * s, headY + 1.2f * s, cx - 4.8f * s, headY + 4.2f * s), p)
    c.drawOval(RectF(cx + 4.8f * s, headY + 1.2f * s, cx + 9.2f * s, headY + 4.2f * s), p)

    // Eyes / Sunglasses
    if (weatherMood == "hot_sun") {
      p.color = Color.parseColor("#0F172A")
      c.drawRoundRect(RectF(cx - 8.6f * s, headY - 3.2f * s, cx - 0.8f * s, headY + 2.0f * s), 2f * s, 2f * s, p)
      c.drawRoundRect(RectF(cx + 0.8f * s, headY - 3.2f * s, cx + 8.6f * s, headY + 2.0f * s), 2f * s, 2f * s, p)
      p.strokeWidth = 1.6f * s
      c.drawLine(cx - 1f * s, headY - 0.8f * s, cx + 1f * s, headY - 0.8f * s, p)
      p.color = Color.WHITE
      c.drawCircle(cx - 6.0f * s, headY - 1.4f * s, 1.0f * s, p)
      c.drawCircle(cx + 3.4f * s, headY - 1.4f * s, 1.0f * s, p)
      // Cute sweat drop
      p.color = Color.parseColor("#38BDF8")
      c.drawCircle(cx + 10.8f * s, headY - 4.5f * s, 1.9f * s, p)
    } else {
      // Big kawaii sparkling dot eyes
      p.color = Color.parseColor("#1E293B")
      c.drawCircle(cx - 4.4f * s, headY - 1.0f * s, 2.0f * s, p)
      c.drawCircle(cx + 4.4f * s, headY - 1.0f * s, 2.0f * s, p)
      p.color = Color.WHITE
      c.drawCircle(cx - 5.0f * s, headY - 1.7f * s, 0.75f * s, p)
      c.drawCircle(cx + 3.8f * s, headY - 1.7f * s, 0.75f * s, p)
    }

    // Cute tiny puppy nose + happy "w" smile
    p.color = Color.parseColor("#334155")
    c.drawOval(RectF(cx - 1.4f * s, headY + 0.6f * s, cx + 1.4f * s, headY + 2.4f * s), p)
    p.style = Paint.Style.STROKE
    p.color = Color.parseColor("#475569")
    p.strokeWidth = 1.3f * s
    c.drawArc(RectF(cx - 3.2f * s, headY + 1.6f * s, cx, headY + 4.8f * s), 10f, 160f, false, p)
    c.drawArc(RectF(cx, headY + 1.6f * s, cx + 3.2f * s, headY + 4.8f * s), 10f, 160f, false, p)
    p.style = Paint.Style.FILL

    // Weather Headgear / Umbrella
    when (weatherMood) {
      "rain" -> {
        // Umbrella held overhead
        p.color = Color.parseColor("#E2E8F0")
        p.strokeWidth = 2.0f * s
        c.drawLine(cx + 12f * s, headY + 11f * s, cx + 1f * s, headY - 14.5f * s, p)
        p.color = Color.parseColor("#FB7185")
        c.drawArc(RectF(cx - 18f * s, headY - 22f * s, cx + 20f * s, headY - 3f * s), 180f, 180f, true, p)
        p.color = Color.parseColor("#FDA4AF")
        c.drawArc(RectF(cx - 6.5f * s, headY - 22f * s, cx + 8.5f * s, headY - 3f * s), 180f, 180f, true, p)
        p.color = Color.parseColor("#FDE047")
        c.drawCircle(cx + 1f * s, headY - 22.5f * s, 1.9f * s, p)
      }
      "hot_sun" -> {
        // Wide straw sunhat
        p.color = Color.parseColor("#FDE047")
        c.drawOval(RectF(cx - 16f * s, headY - 12.5f * s, cx + 16f * s, headY - 5.5f * s), p)
        c.drawArc(RectF(cx - 10f * s, headY - 18.5f * s, cx + 10f * s, headY - 6f * s), 180f, 180f, true, p)
        p.color = Color.parseColor("#F97316")
        c.drawRect(cx - 9.5f * s, headY - 11.2f * s, cx + 9.5f * s, headY - 8.8f * s, p)
      }
      "cold" -> {
        // Knitted winter beanie with fluffy pom-pom
        p.color = Color.parseColor("#3B82F6")
        c.drawArc(RectF(cx - 11.5f * s, headY - 17.5f * s, cx + 11.5f * s, headY - 3f * s), 180f, 180f, true, p)
        p.color = Color.parseColor("#DBEAFE")
        c.drawRoundRect(RectF(cx - 11.8f * s, headY - 11.2f * s, cx + 11.8f * s, headY - 7.0f * s), 2.8f * s, 2.8f * s, p)
        c.drawCircle(cx, headY - 18.5f * s, 3.2f * s, p)
      }
      else -> {
        // Cute green sprout on Xiaobai's head!
        p.color = Color.parseColor("#34D399")
        p.strokeWidth = 2.0f * s
        c.drawLine(cx, headY - 10f * s, cx, headY - 14.5f * s, p)
        c.drawOval(RectF(cx - 5.5f * s, headY - 18f * s, cx + 0.5f * s, headY - 13f * s), p)
        c.drawOval(RectF(cx - 0.5f * s, headY - 18f * s, cx + 5.5f * s, headY - 13f * s), p)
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

      try {
        val trackerIcon = Icon.createWithBitmap(buildCuteXiaobaiBitmap(96, weatherMood, walkFrame))
        styleClass.getMethod("setProgressTrackerIcon", Icon::class.java)
          .invoke(styleObj, trackerIcon)
      } catch (t: Throwable) {
        Log.w(TAG, "setProgressTrackerIcon failed: \${t.message}")
      }

      val activeLegColor = when (weatherMood) {
        "rain" -> Color.parseColor("#38BDF8")
        "hot_sun" -> Color.parseColor("#F59E0B")
        "cold" -> Color.parseColor("#60A5FA")
        else -> Color.parseColor("#10B981")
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

  private fun postLiveNotification(isFrameTick: Boolean): Boolean {
    val nm = getNotificationManager()
    ensureChannel(nm)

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

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(reactContext, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(reactContext)
    }

    val largeAvatarBmp = buildCuteXiaobaiBitmap(160, lastMood, currentWalkFrame)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      builder.setSmallIcon(buildSmallXiaobaiIcon(lastMood, currentWalkFrame))
    } else {
      builder.setSmallIcon(reactContext.applicationInfo.icon)
    }

    builder
      .setLargeIcon(largeAvatarBmp)
      .setContentTitle(lastTitle)
      .setContentText(lastBody)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setAutoCancel(false)
      .setColorized(false)
      .setCategory(Notification.CATEGORY_NAVIGATION)
      .setVisibility(Notification.VISIBILITY_PUBLIC)

    if (lastSubText.isNotBlank()) {
      builder.setSubText(lastSubText)
    }
    if (pendingIntent != null) {
      builder.setContentIntent(pendingIntent)
    }

    if (Build.VERSION.SDK_INT >= 36) {
      val extras = Bundle().apply {
        putBoolean("android.requestPromotedOngoing", true)
      }
      builder.addExtras(extras)

      try {
        builder.javaClass.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType)
          .invoke(builder, true)
      } catch (t: Throwable) {
        if (!isFrameTick) Log.w(TAG, "setRequestPromotedOngoing failed: \${t.message}")
      }

      try {
        builder.javaClass.getMethod("setShortCriticalText", CharSequence::class.java)
          .invoke(builder, lastChip)
      } catch (t: Throwable) {
        if (!isFrameTick) Log.w(TAG, "setShortCriticalText failed: \${t.message}")
      }

      val progressStyle = buildProgressStyle(lastProgressInt, lastCompleted, lastTotal, lastMood, currentWalkFrame)
      if (progressStyle != null) {
        builder.setStyle(progressStyle)
      }
    } else {
      builder.setProgress(1000, lastProgressInt, false)
    }

    val notification = builder.build()
    val canPromoted = canPostPromoted(nm)
    nm.notify(NOTIFICATION_ID, notification)

    if (!isFrameTick) {
      var hasPromotable = false
      if (Build.VERSION.SDK_INT >= 36) {
        try {
          hasPromotable = (notification.javaClass.getMethod("hasPromotableCharacteristics")
            .invoke(notification) as? Boolean) ?: false
        } catch (_: Throwable) {
        }
      }
      Log.i(
        TAG,
        "Posted Xiaobai Live Update: mood=\$lastMood, chip=\$lastChip, canPostPromoted=\$canPromoted, hasPromotable=\$hasPromotable"
      )
      if (Build.VERSION.SDK_INT >= 36 && !canPromoted && !promptedPromotionSettings) {
        promptedPromotionSettings = true
        openPromotionSettings()
      }
      return canPromoted && hasPromotable
    }
    return canPromoted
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
      lastTitle = if (payload.hasKey("title")) payload.getString("title") ?: "步履寻味" else "步履寻味"
      lastBody = if (payload.hasKey("body")) payload.getString("body") ?: "" else ""
      val rawChip = if (payload.hasKey("chipText")) payload.getString("chipText") ?: "行程中" else "行程中"
      lastChip = rawChip.trim().take(10).ifEmpty { "行程中" }
      lastSubText = if (payload.hasKey("subText")) payload.getString("subText") ?: "" else ""
      lastMood = if (payload.hasKey("weatherMood")) payload.getString("weatherMood") ?: "sunny_mild" else "sunny_mild"
      if (payload.hasKey("walkFrame")) {
        currentWalkFrame = payload.getInt("walkFrame") % 4
      }
      lastCompleted = if (payload.hasKey("completedCount")) payload.getInt("completedCount") else 0
      lastTotal = max(1, if (payload.hasKey("totalCount")) payload.getInt("totalCount") else 1)
      val progressRatio = if (payload.hasKey("progressRatio")) {
        payload.getDouble("progressRatio").coerceIn(0.0, 1.0)
      } else {
        lastCompleted.toDouble() / lastTotal.toDouble()
      }
      lastProgressInt = (progressRatio * 1000.0).toInt().coerceIn(0, 1000)

      val ok = postLiveNotification(isFrameTick = false)

      if (!isAnimating) {
        isAnimating = true
        mainHandler.removeCallbacks(animRunnable)
        mainHandler.postDelayed(animRunnable, ANIM_INTERVAL_MS)
      }

      promise.resolve(ok)
    } catch (e: Exception) {
      Log.e(TAG, "startOrUpdateCapsule failed: \${e.message}", e)
      promise.reject("CAPSULE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stopCapsule(promise: Promise) {
    isAnimating = false
    mainHandler.removeCallbacks(animRunnable)
    try {
      getNotificationManager().cancel(NOTIFICATION_ID)
      Log.i(TAG, "Cancelled Xiaobai Live Update capsule")
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  override fun invalidate() {
    isAnimating = false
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
