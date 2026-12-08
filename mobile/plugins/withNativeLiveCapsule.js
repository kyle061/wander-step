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
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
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
 * - Collapsed capsule: Line Puppy ("线条小狗 小白") silhouette (setSmallIcon) + destination name (setShortCriticalText(String)).
 * - Expanded card: ultra-clean minimal text + hand-drawn thick-black-outline Line Puppy Xiaobai
 *   bouncing & dancing with 4 weather- & temperature-adaptive forms:
 *   1) "rain": Line Puppy holding a cute hand-drawn umbrella with falling raindrops & puddle splashes
 *   2) "hot_sun": Line Puppy wearing cool sunglasses & straw sunhat under a radiating sun + sweat drop
 *   3) "cold": Line Puppy wearing cozy knitted beanie & red scarf with falling snowflakes
 *   4) "sunny_mild": Happy dancing Line Puppy with floating yellow/green music notes & pink sakura petals
 */
class WanderStepLiveCapsuleModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val TAG = "WanderStepCapsule"
    private const val CHANNEL_ID = "wanderstep-live-updates-v2"
    private const val CHANNEL_NAME = "行程实况灵动岛"
    private const val NOTIFICATION_ID = 9001
    private const val MARQUEE_INTERVAL_MS = 2200L
    private const val TOTAL_ANIM_FRAMES = 16
    private const val CHIP_WINDOW_CHARS = 6
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private var promptedPromotionSettings = false
  private var isAnimating = false
  private var currentWalkFrame = 0
  private var marqueeOffset = 0
  private var stableWhenMs = 0L

  private var lastTitle = "步履寻味"
  private var lastBody = ""
  private var lastFullChip = "行程中"
  private var lastSubText = ""
  private var lastMood = "sunny_mild"
  private var lastCompleted = 0
  private var lastTotal = 1
  private var lastProgressInt = 0

  private val animRunnable = object : Runnable {
    override fun run() {
      if (!isAnimating) return
      // Only tick when destination text is longer than collapsed capsule window;
      // avoids rapid notify() calls that cause ColorOS Fluid Cloud to flicker!
      if (lastFullChip.trim().length <= CHIP_WINDOW_CHARS) {
        isAnimating = false
        return
      }
      currentWalkFrame = (currentWalkFrame + 1) % TOTAL_ANIM_FRAMES
      marqueeOffset += 1
      try {
        postLiveNotification(isFrameTick = true)
      } catch (t: Throwable) {
        Log.w(TAG, "marquee tick failed: \${t.message}")
      }
      mainHandler.postDelayed(this, MARQUEE_INTERVAL_MS)
    }
  }

  private fun currentMarqueeChip(): String {
    val clean = lastFullChip.trim().ifEmpty { "行程中" }
    if (clean.length <= CHIP_WINDOW_CHARS) return clean
    val padded = clean + "  "
    val len = padded.length
    val start = marqueeOffset % len
    val sb = StringBuilder(CHIP_WINDOW_CHARS)
    for (i in 0 until CHIP_WINDOW_CHARS) {
      sb.append(padded[(start + i) % len])
    }
    return sb.toString()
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
          description = "用于在一加流体云 / Android 实况灵动岛展示实时目的地与线条小狗小白"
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
   * Crisp white silhouette of Line Puppy ("线条小狗 小白") for the COLLAPSED
   * Dynamic Island / Fluid Cloud capsule (setSmallIcon), waving its arms each frame!
   */
  private fun dpPx(dp: Float): Int {
    val d = reactContext.resources.displayMetrics.density.coerceIn(1.5f, 4.5f)
    return (dp * d + 0.5f).toInt()
  }

  private fun buildSmallLinePuppyIcon(weatherMood: String, walkFrame: Int): Icon {
    val size = dpPx(24f).coerceIn(64, 128)
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val p = Paint(Paint.ANTI_ALIAS_FLAG)
    val s = size / 24f

    val phase = (walkFrame % TOTAL_ANIM_FRAMES) * (2.0 * Math.PI / TOTAL_ANIM_FRAMES)
    val tiltDeg = (sin(phase) * 8.5).toFloat()
    val bobY = (-kotlin.math.abs(sin(phase)) * 1.1 * s).toFloat()

    c.save()
    c.rotate(tiltDeg, 12f * s, 14f * s)

    p.color = Color.WHITE
    p.style = Paint.Style.FILL

    if (weatherMood == "rain") {
      // Cute umbrella dome above Line Puppy in collapsed capsule
      c.drawArc(RectF(4f * s, 1.2f * s + bobY, 20f * s, 10.5f * s + bobY), 180f, 180f, true, p)
      p.strokeWidth = 1.5f * s
      c.drawLine(12f * s, 5.5f * s + bobY, 12f * s, 11.5f * s + bobY, p)
    }

    val topY = (if (weatherMood == "rain") 10.5f else 6.0f) * s + bobY
    // Two upright rounded Line Puppy ears (tilting outward like Xiaobai!)
    c.save()
    c.rotate(-22f, 7.2f * s, topY + 2f * s)
    c.drawRoundRect(RectF(5.0f * s, topY - 2.2f * s, 9.2f * s, topY + 4.0f * s), 2.1f * s, 2.1f * s, p)
    c.restore()
    c.save()
    c.rotate(22f, 16.8f * s, topY + 2f * s)
    c.drawRoundRect(RectF(14.8f * s, topY - 2.2f * s, 19.0f * s, topY + 4.0f * s), 2.1f * s, 2.1f * s, p)
    c.restore()

    // Chubby upright marshmallow puppy body
    c.drawRoundRect(RectF(5.8f * s, topY + 1.2f * s, 18.2f * s, topY + 14.2f * s), 5.2f * s, 5.2f * s, p)

    // Raised stubby waving arms
    val armL = (sin(phase) * 1.5 * s).toFloat()
    val armR = -armL
    c.drawOval(RectF(3.2f * s, topY + 5.8f * s + armL, 7.6f * s, topY + 9.6f * s + armL), p)
    c.drawOval(RectF(16.4f * s, topY + 5.8f * s + armR, 20.8f * s, topY + 9.6f * s + armR), p)

    // Cut out cute Xiaobai dot eyes + nose using CLEAR so face is crystal clear in status bar!
    val clearPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR)
    }
    val faceY = topY + 6.4f * s
    if (weatherMood == "hot_sun") {
      c.drawRoundRect(RectF(7.6f * s, faceY - 1.2f * s, 11.4f * s, faceY + 1.4f * s), 0.7f * s, 0.7f * s, clearPaint)
      c.drawRoundRect(RectF(12.6f * s, faceY - 1.2f * s, 16.4f * s, faceY + 1.4f * s), 0.7f * s, 0.7f * s, clearPaint)
    } else {
      c.drawCircle(9.3f * s, faceY, 1.15f * s, clearPaint)
      c.drawCircle(14.7f * s, faceY, 1.15f * s, clearPaint)
      c.drawCircle(12.0f * s, faceY + 0.9f * s, 0.95f * s, clearPaint)
    }

    c.restore()
    return Icon.createWithBitmap(bmp)
  }

  /**
   * Faithful hand-drawn thick-black-outline Line Puppy ("线条小狗 小白")
   * on a clean pastel/cream backdrop with 4 lively weather-adaptive animations!
   */
  private fun buildLinePuppyXiaobaiBitmap(
    sizePx: Int,
    weatherMood: String,
    walkFrame: Int
  ): Bitmap {
    val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val s = sizePx / 100f

    val fillP = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    val inkP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      color = Color.parseColor("#18181B")
      strokeWidth = 4.2f * s
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }

    // Smooth 16-frame sinusoidal dance/walk kinematics
    val phase = (walkFrame % TOTAL_ANIM_FRAMES) * (2.0 * Math.PI / TOTAL_ANIM_FRAMES)
    val sinP = sin(phase).toFloat()
    val cosP = cos(phase).toFloat()
    val tiltDeg = sinP * 9.5f
    val bobY = (-kotlin.math.abs(sinP) * 4.5f + 1.5f) * s
    val armSwingDeg = sinP * 20f
    val earTilt = (sin(phase + 0.6) * 7.5).toFloat()
    val progressFrac = (walkFrame % TOTAL_ANIM_FRAMES).toFloat() / TOTAL_ANIM_FRAMES.toFloat()

    // 1. Bright clean pastel backdrop matching weather (lets black-outlined white Xiaobai pop!)
    val bgColor = when (weatherMood) {
      "rain" -> Color.parseColor("#E0F2FE")       // soft rainy sky tint
      "hot_sun" -> Color.parseColor("#FEF3C7")    // warm sunny lemon cream
      "cold" -> Color.parseColor("#EFF6FF")       // crisp icy blue-white
      else -> Color.parseColor("#FFFDF7")         // pure warm cream (like codex-pets!)
    }
    val borderColor = when (weatherMood) {
      "rain" -> Color.parseColor("#38BDF8")
      "hot_sun" -> Color.parseColor("#F59E0B")
      "cold" -> Color.parseColor("#60A5FA")
      else -> Color.parseColor("#E5E7EB")
    }
    fillP.color = bgColor
    c.drawCircle(50f * s, 50f * s, 48f * s, fillP)
    val ringP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      color = borderColor
      strokeWidth = 3.0f * s
    }
    c.drawCircle(50f * s, 50f * s, 46.5f * s, ringP)

    // 2. Ambient Animated Weather Props (falling raindrops / sunbeams / snow / music notes & sakura!)
    when (weatherMood) {
      "rain" -> {
        val dropP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.parseColor("#0284C7")
          strokeWidth = 3.2f * s
          strokeCap = Paint.Cap.ROUND
        }
        val shift = progressFrac * 74f * s
        val drops = arrayOf(
          floatArrayOf(16f, 16f), floatArrayOf(82f, 18f),
          floatArrayOf(14f, 46f), floatArrayOf(84f, 44f),
          floatArrayOf(22f, 70f), floatArrayOf(78f, 68f)
        )
        for (d in drops) {
          val rx = d[0] * s
          val ry = ((d[1] * s + shift) % (74f * s)) + 10f * s
          c.drawLine(rx, ry, rx - 3.2f * s, ry + 8.5f * s, dropP)
        }
      }
      "hot_sun" -> {
        val sunX = 79f * s
        val sunY = 21f * s
        fillP.color = Color.parseColor("#F59E0B")
        c.drawCircle(sunX, sunY, 8.2f * s, fillP)
        val rayP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.parseColor("#F59E0B")
          strokeWidth = 2.8f * s
          strokeCap = Paint.Cap.ROUND
        }
        val aOff = progressFrac * (Math.PI / 2.0)
        for (k in 0 until 8) {
          val a = k * (Math.PI / 4.0) + aOff
          c.drawLine(
            sunX + (cos(a) * 10.8f * s).toFloat(),
            sunY + (sin(a) * 10.8f * s).toFloat(),
            sunX + (cos(a) * 15.2f * s).toFloat(),
            sunY + (sin(a) * 15.2f * s).toFloat(),
            rayP
          )
        }
      }
      "cold" -> {
        fillP.color = Color.parseColor("#60A5FA")
        val shift = progressFrac * 24f * s
        c.drawCircle(18f * s, 22f * s + shift, 3.0f * s, fillP)
        c.drawCircle(81f * s, 20f * s + shift, 3.4f * s, fillP)
        c.drawCircle(16f * s, 56f * s + shift, 2.6f * s, fillP)
        c.drawCircle(83f * s, 54f * s + shift, 2.8f * s, fillP)
      }
      else -> {
        // Signature Xiaobai floating yellow double music note + green note + pink sakura petals!
        val noteYShift = cosP * 4.2f * s
        // Green eighth note on top-right
        val greenP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.parseColor("#22C55E")
          strokeWidth = 3.0f * s
          strokeCap = Paint.Cap.ROUND
        }
        val gx = 80f * s
        val gy = 30f * s + noteYShift
        c.drawCircle(gx - 2.5f * s, gy + 5f * s, 3.2f * s, greenP)
        c.drawLine(gx, gy + 4f * s, gx, gy - 7f * s, greenP)
        c.drawLine(gx, gy - 7f * s, gx + 5.5f * s, gy - 4f * s, greenP)

        // Yellow note on bottom-left
        val yelP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
          color = Color.parseColor("#F59E0B")
          strokeWidth = 2.8f * s
          strokeCap = Paint.Cap.ROUND
        }
        val yx = 18f * s
        val yy = 66f * s - noteYShift
        c.drawCircle(yx - 2f * s, yy + 4f * s, 2.6f * s, yelP)
        c.drawCircle(yx + 5f * s, yy + 3f * s, 2.6f * s, yelP)
        c.drawLine(yx, yy + 3f * s, yx, yy - 6f * s, yelP)
        c.drawLine(yx + 7f * s, yy + 2f * s, yx + 7f * s, yy - 7f * s, yelP)
        c.drawLine(yx, yy - 6f * s, yx + 7f * s, yy - 7f * s, yelP)

        // Pink sakura petals
        fillP.color = Color.parseColor("#F472B6")
        c.drawOval(RectF(17f * s, 24f * s + noteYShift, 24f * s, 29f * s + noteYShift), fillP)
        c.drawOval(RectF(76f * s, 68f * s - noteYShift, 83f * s, 73f * s - noteYShift), fillP)
      }
    }

    // 3. Draw Hand-Drawn Line Puppy ("线条小狗 小白") centered with tilt & bounce!
    c.save()
    val cx = 50f * s
    val baseCy = (if (weatherMood == "rain") 62f else 56f) * s + bobY
    c.rotate(tiltDeg, cx, baseCy + 10f * s)

    // Body dimensions (chubby soft blob like codex-pets xiaobai!)
    val bodyRect = RectF(cx - 21f * s, baseCy - 18f * s, cx + 21f * s, baseCy + 24f * s)

    // Left & Right Upright Rounded Puppy Ears (behind head fill, then outlined!)
    // Left Ear
    c.save()
    c.rotate(-26f + earTilt, cx - 16f * s, baseCy - 16f * s)
    val leftEar = RectF(cx - 25f * s, baseCy - 30f * s, cx - 10f * s, baseCy - 8f * s)
    fillP.color = Color.WHITE
    c.drawRoundRect(leftEar, 8f * s, 8f * s, fillP)
    c.drawRoundRect(leftEar, 8f * s, 8f * s, inkP)
    c.restore()

    // Right Ear
    c.save()
    c.rotate(26f - earTilt, cx + 16f * s, baseCy - 16f * s)
    val rightEar = RectF(cx + 10f * s, baseCy - 30f * s, cx + 25f * s, baseCy - 8f * s)
    fillP.color = Color.WHITE
    c.drawRoundRect(rightEar, 8f * s, 8f * s, fillP)
    c.drawRoundRect(rightEar, 8f * s, 8f * s, inkP)
    c.restore()

    // Left & Right Stubby Raised Waving Arms
    c.save()
    c.rotate(-32f + armSwingDeg, cx - 20f * s, baseCy + 2f * s)
    val leftArm = RectF(cx - 31f * s, baseCy - 6f * s, cx - 14f * s, baseCy + 8f * s)
    fillP.color = Color.WHITE
    c.drawRoundRect(leftArm, 7f * s, 7f * s, fillP)
    c.drawRoundRect(leftArm, 7f * s, 7f * s, inkP)
    c.restore()

    c.save()
    c.rotate(32f - armSwingDeg, cx + 20f * s, baseCy + 2f * s)
    val rightArm = RectF(cx + 14f * s, baseCy - 6f * s, cx + 31f * s, baseCy + 8f * s)
    fillP.color = Color.WHITE
    c.drawRoundRect(rightArm, 7f * s, 7f * s, fillP)
    c.drawRoundRect(rightArm, 7f * s, 7f * s, inkP)
    c.restore()

    // Stubby little rounded feet bouncing at bottom
    val footL = sinP * 3.0f * s
    val footR = -footL
    fillP.color = Color.WHITE
    c.drawOval(RectF(cx - 19f * s, baseCy + 17f * s + footL, cx - 7f * s, baseCy + 27f * s + footL), fillP)
    c.drawOval(RectF(cx - 19f * s, baseCy + 17f * s + footL, cx - 7f * s, baseCy + 27f * s + footL), inkP)
    c.drawOval(RectF(cx + 7f * s, baseCy + 17f * s + footR, cx + 19f * s, baseCy + 27f * s + footR), fillP)
    c.drawOval(RectF(cx + 7f * s, baseCy + 17f * s + footR, cx + 19f * s, baseCy + 27f * s + footR), inkP)

    // Main Chubby Pure-White Marshmallow Body + Thick Hand-Drawn Black Outline
    fillP.color = Color.WHITE
    c.drawRoundRect(bodyRect, 18f * s, 18f * s, fillP)
    c.drawRoundRect(bodyRect, 18f * s, 18f * s, inkP)

    // Seamlessly cover inner ear/arm stroke junctions with pure white fill so it looks truly hand-drawn!
    fillP.color = Color.WHITE
    c.drawRoundRect(RectF(cx - 18f * s, baseCy - 15f * s, cx + 18f * s, baseCy + 21f * s), 14f * s, 14f * s, fillP)

    // Weather Clothing Accents on Xiaobai
    when (weatherMood) {
      "rain" -> {
        // Cute pastel-yellow raincoat bib with black outline
        fillP.color = Color.parseColor("#FDE047")
        val coat = RectF(cx - 19f * s, baseCy + 7f * s, cx + 19f * s, baseCy + 22f * s)
        c.drawRoundRect(coat, 8f * s, 8f * s, fillP)
        c.drawRoundRect(coat, 8f * s, 8f * s, inkP)
      }
      "cold" -> {
        // Cozy hand-drawn red scarf
        fillP.color = Color.parseColor("#EF4444")
        val scarf = RectF(cx - 20f * s, baseCy + 4f * s, cx + 20f * s, baseCy + 13f * s)
        c.drawRoundRect(scarf, 5f * s, 5f * s, fillP)
        c.drawRoundRect(scarf, 5f * s, 5f * s, inkP)
        val tail = RectF(cx + 8f * s, baseCy + 9f * s, cx + 17f * s, baseCy + 22f * s)
        c.drawRoundRect(tail, 4f * s, 4f * s, fillP)
        c.drawRoundRect(tail, 4f * s, 4f * s, inkP)
      }
    }

    // Signature Xiaobai Cute Face: wide-set black dot eyes + compact ":3" / "ω" muzzle!
    val faceY = baseCy - 3f * s

    // Soft pink blush cheeks
    fillP.color = Color.argb(135, 251, 113, 133)
    c.drawOval(RectF(cx - 16f * s, faceY + 2f * s, cx - 9f * s, faceY + 6.5f * s), fillP)
    c.drawOval(RectF(cx + 9f * s, faceY + 2f * s, cx + 16f * s, faceY + 6.5f * s), fillP)

    if (weatherMood == "hot_sun") {
      // Cool hand-drawn sunglasses for hot sunny day!
      fillP.color = Color.parseColor("#18181B")
      c.drawRoundRect(RectF(cx - 14.5f * s, faceY - 5f * s, cx - 1.5f * s, faceY + 2.5f * s), 3f * s, 3f * s, fillP)
      c.drawRoundRect(RectF(cx + 1.5f * s, faceY - 5f * s, cx + 14.5f * s, faceY + 2.5f * s), 3f * s, 3f * s, fillP)
      c.drawLine(cx - 2f * s, faceY - 1.5f * s, cx + 2f * s, faceY - 1.5f * s, inkP)
      fillP.color = Color.WHITE
      c.drawCircle(cx - 10f * s, faceY - 2f * s, 1.4f * s, fillP)
      c.drawCircle(cx + 6f * s, faceY - 2f * s, 1.4f * s, fillP)
      // Cute blue sweat drop
      fillP.color = Color.parseColor("#38BDF8")
      c.drawCircle(cx + 17.5f * s, faceY - 7f * s, 2.8f * s, fillP)
    } else {
      // Iconic Xiaobai wide-set tiny black dot eyes
      fillP.color = Color.parseColor("#18181B")
      c.drawCircle(cx - 9.5f * s, faceY - 1.2f * s, 2.6f * s, fillP)
      c.drawCircle(cx + 9.5f * s, faceY - 1.2f * s, 2.6f * s, fillP)
    }

    // Iconic compact Xiaobai nose + "ω" mouth
    fillP.color = Color.parseColor("#18181B")
    c.drawOval(RectF(cx - 2.4f * s, faceY - 1.2f * s, cx + 2.4f * s, faceY + 2.0f * s), fillP)
    val mouthP = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      color = Color.parseColor("#18181B")
      strokeWidth = 3.1f * s
      strokeCap = Paint.Cap.ROUND
    }
    c.drawArc(RectF(cx - 6.8f * s, faceY + 0.5f * s, cx, faceY + 6.8f * s), 10f, 160f, false, mouthP)
    c.drawArc(RectF(cx, faceY + 0.5f * s, cx + 6.8f * s, faceY + 6.8f * s), 10f, 160f, false, mouthP)

    // 4. Weather Headgear / Hand-Drawn Umbrella
    when (weatherMood) {
      "rain" -> {
        // Hand-drawn umbrella stick + bright coral dome with thick black outline!
        c.drawLine(cx + 22f * s, baseCy + 2f * s, cx + 2f * s, baseCy - 24f * s, inkP)
        val umbRect = RectF(cx - 29f * s, baseCy - 42f * s, cx + 31f * s, baseCy - 10f * s)
        fillP.color = Color.parseColor("#FB7185")
        c.drawArc(umbRect, 180f, 180f, true, fillP)
        c.drawArc(umbRect, 180f, 180f, true, inkP)
        // Umbrella top nub
        fillP.color = Color.parseColor("#FDE047")
        c.drawCircle(cx + 1f * s, baseCy - 43f * s, 3.0f * s, fillP)
        c.drawCircle(cx + 1f * s, baseCy - 43f * s, 3.0f * s, inkP)
      }
      "hot_sun" -> {
        // Cute hand-drawn straw sunhat on top of Xiaobai's head!
        fillP.color = Color.parseColor("#FDE047")
        val brim = RectF(cx - 24f * s, baseCy - 25f * s, cx + 24f * s, baseCy - 13f * s)
        c.drawOval(brim, fillP)
        c.drawOval(brim, inkP)
        val crown = RectF(cx - 14f * s, baseCy - 33f * s, cx + 14f * s, baseCy - 15f * s)
        c.drawArc(crown, 180f, 180f, true, fillP)
        c.drawArc(crown, 180f, 180f, true, inkP)
      }
      "cold" -> {
        // Cute knitted beanie + fluffy pom-pom
        fillP.color = Color.parseColor("#60A5FA")
        val hat = RectF(cx - 17f * s, baseCy - 31f * s, cx + 17f * s, baseCy - 10f * s)
        c.drawArc(hat, 180f, 180f, true, fillP)
        c.drawArc(hat, 180f, 180f, true, inkP)
        fillP.color = Color.WHITE
        c.drawCircle(cx, baseCy - 33f * s, 4.5f * s, fillP)
        c.drawCircle(cx, baseCy - 33f * s, 4.5f * s, inkP)
      }
    }

    c.restore()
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
        .invoke(styleObj, progressInt.coerceIn(0, 1000))

      try {
        styleClass.getMethod("setStyledByProgress", Boolean::class.javaPrimitiveType)
          .invoke(styleObj, true)
      } catch (_: Throwable) {
      }

      try {
        val trackerSize = dpPx(36f).coerceIn(96, 192)
        val trackerIcon = Icon.createWithBitmap(buildLinePuppyXiaobaiBitmap(trackerSize, weatherMood, walkFrame))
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

  private fun invokeSetShortCriticalText(builder: Notification.Builder, text: String) {
    // Android 16/17 signature is setShortCriticalText(String); try String first, then CharSequence!
    try {
      builder.javaClass.getMethod("setShortCriticalText", String::class.java)
        .invoke(builder, text)
      return
    } catch (_: Throwable) {
    }
    try {
      builder.javaClass.getMethod("setShortCriticalText", CharSequence::class.java)
        .invoke(builder, text)
    } catch (t: Throwable) {
      Log.w(TAG, "setShortCriticalText failed: \${t.message}")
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

    val largeSize = dpPx(64f).coerceIn(160, 320)
    val largeAvatarBmp = buildLinePuppyXiaobaiBitmap(largeSize, lastMood, currentWalkFrame)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      builder.setSmallIcon(buildSmallLinePuppyIcon(lastMood, currentWalkFrame))
    } else {
      builder.setSmallIcon(reactContext.applicationInfo.icon)
    }

    if (stableWhenMs == 0L) {
      stableWhenMs = System.currentTimeMillis()
    }

    builder
      .setLargeIcon(largeAvatarBmp)
      .setContentTitle(lastTitle)
      .setContentText(lastBody)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setAutoCancel(false)
      .setColorized(false)
      .setWhen(stableWhenMs)
      .setShowWhen(false)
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

      val rollingChip = currentMarqueeChip()
      invokeSetShortCriticalText(builder, rollingChip)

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
        "Posted LinePuppy Xiaobai Live Update: mood=\$lastMood, fullChip=\$lastFullChip, window=\${currentMarqueeChip()}, canPostPromoted=\$canPromoted, hasPromotable=\$hasPromotable"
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
      val nextFullChip = rawChip.trim().ifEmpty { "行程中" }
      if (nextFullChip != lastFullChip) {
        lastFullChip = nextFullChip
        marqueeOffset = 0
      }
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

      // Only run gentle marquee timer if destination text overflows the collapsed capsule
      if (lastFullChip.length > CHIP_WINDOW_CHARS) {
        if (!isAnimating) {
          isAnimating = true
          mainHandler.removeCallbacks(animRunnable)
          mainHandler.postDelayed(animRunnable, MARQUEE_INTERVAL_MS)
        }
      } else {
        isAnimating = false
        mainHandler.removeCallbacks(animRunnable)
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
    stableWhenMs = 0L
    mainHandler.removeCallbacks(animRunnable)
    try {
      getNotificationManager().cancel(NOTIFICATION_ID)
      Log.i(TAG, "Cancelled LinePuppy Xiaobai Live Update capsule")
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
