const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const KOTLIN_MODULE_SOURCE = `package com.wanderstep.app

import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.Display
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/**
 * True Native Android Top Dynamic Island / Fluid Cloud Capsule Overlay:
 * - Renders directly at the top status-bar / front camera cutout using WindowManager
 *   (TYPE_APPLICATION_OVERLAY + LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES).
 * - Works on ALL Android / OnePlus ColorOS 14/15/16 devices with ZERO notification-bar clutter!
 * - Smoothly animates our Cyber Tech Traveler ("科技小人") walking along the segmented neon track.
 * - Tap capsule to expand/collapse; tap expanded card to jump straight back into WanderStep.
 */
class WanderStepLiveCapsuleModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private val mainHandler = Handler(Looper.getMainLooper())
  private var overlayContext: Context? = null
  private var windowManager: WindowManager? = null
  private var capsuleView: DynamicIslandCapsuleView? = null
  private var layoutParams: WindowManager.LayoutParams? = null

  private var isActive = false
  private var isExpanded = false
  private var animTick = 0f
  private var promptedOverlayOnce = false

  private var titleText = "步履寻味 · 行程中"
  private var bodyText = ""
  private var chipText = "行程中"
  private var subText = "0/1"
  private var completedCount = 0
  private var totalCount = 1
  private var progressRatio = 0.0

  private val animRunnable = object : Runnable {
    override fun run() {
      if (!isActive || capsuleView == null) return
      animTick += 0.22f
      capsuleView?.invalidate()
      mainHandler.postDelayed(this, 60L) // Smooth ~16fps animation with negligible battery usage
    }
  }

  override fun getName(): String = "WanderStepLiveCapsule"

  private fun dp(v: Float): Int {
    val density = reactContext.resources.displayMetrics.density
    return (v * density + 0.5f).toInt()
  }

  private fun canDrawOverlay(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      Settings.canDrawOverlays(reactContext)
    } else {
      true
    }
  }

  private fun openOverlayPermissionSettings() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        val intent = Intent(
          Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
          Uri.parse("package:" + reactContext.packageName)
        ).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
      } catch (_: Throwable) {
      }
    }
  }

  private fun launchMainApp() {
    try {
      val launch = reactContext.packageManager.getLaunchIntentForPackage(reactContext.packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
      }
      if (launch != null) {
        reactContext.startActivity(launch)
      }
    } catch (_: Throwable) {
    }
  }

  private fun buildLayoutParams(expanded: Boolean): WindowManager.LayoutParams {
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }

    val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
      WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
      WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS

    val screenWidth = reactContext.resources.displayMetrics.widthPixels
    val widthPx = if (expanded) {
      min(dp(344f), (screenWidth * 0.92f).toInt())
    } else {
      min(dp(236f), (screenWidth * 0.64f).toInt())
    }
    val heightPx = if (expanded) dp(126f) else dp(38f)

    val params = WindowManager.LayoutParams(
      widthPx,
      heightPx,
      type,
      flags,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
      x = 0
      y = dp(7f)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      params.fitInsetsTypes = 0
      params.layoutInDisplayCutoutMode =
        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      params.layoutInDisplayCutoutMode =
        WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
    }
    return params
  }

  private fun getOrCreateOverlayContext(): Context {
    overlayContext?.let { return it }
    val appCtx = reactContext.applicationContext
    val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      try {
        val dm = appCtx.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val display = dm.getDisplay(Display.DEFAULT_DISPLAY)
        if (display != null) {
          appCtx.createWindowContext(display, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null)
        } else {
          appCtx
        }
      } catch (t: Throwable) {
        Log.w("WanderStepCapsule", "createWindowContext fallback: \${t.message}")
        appCtx
      }
    } else {
      appCtx
    }
    overlayContext = resolved
    return resolved
  }

  private fun ensureOverlayAttached() {
    val ctx = getOrCreateOverlayContext()
    val wm = windowManager ?: (ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager).also {
      windowManager = it
    }
    if (capsuleView == null) {
      val view = DynamicIslandCapsuleView(ctx)
      val params = buildLayoutParams(isExpanded)
      wm.addView(view, params)
      capsuleView = view
      layoutParams = params
      Log.i("WanderStepCapsule", "Dynamic Island overlay attached successfully (w=\${params.width}, h=\${params.height}, y=\${params.y})")
    } else {
      val params = buildLayoutParams(isExpanded)
      layoutParams = params
      try {
        wm.updateViewLayout(capsuleView, params)
      } catch (t: Throwable) {
        Log.e("WanderStepCapsule", "updateViewLayout failed: \${t.message}", t)
      }
      capsuleView?.invalidate()
    }
  }

  private fun removeOverlay() {
    val wm = windowManager
    val view = capsuleView
    if (wm != null && view != null) {
      try {
        wm.removeView(view)
      } catch (_: Throwable) {
      }
    }
    capsuleView = null
    layoutParams = null
  }

  @ReactMethod
  fun canDrawCapsule(promise: Promise) {
    promise.resolve(canDrawOverlay())
  }

  @ReactMethod
  fun requestCapsulePermission(promise: Promise) {
    openOverlayPermissionSettings()
    promise.resolve(true)
  }

  @ReactMethod
  fun startOrUpdateCapsule(payload: ReadableMap, promise: Promise) {
    try {
      titleText = if (payload.hasKey("title")) payload.getString("title") ?: "步履寻味 · 行程中" else "步履寻味 · 行程中"
      bodyText = if (payload.hasKey("body")) payload.getString("body") ?: "" else ""
      chipText = if (payload.hasKey("chipText")) payload.getString("chipText") ?: titleText else titleText
      subText = if (payload.hasKey("subText")) payload.getString("subText") ?: "" else ""
      completedCount = if (payload.hasKey("completedCount")) payload.getInt("completedCount") else 0
      totalCount = max(1, if (payload.hasKey("totalCount")) payload.getInt("totalCount") else 1)
      progressRatio = if (payload.hasKey("progressRatio")) {
        payload.getDouble("progressRatio").coerceIn(0.0, 1.0)
      } else {
        completedCount.toDouble() / totalCount.toDouble()
      }

      if (!canDrawOverlay()) {
        if (!promptedOverlayOnce) {
          promptedOverlayOnce = true
          openOverlayPermissionSettings()
        }
        promise.resolve(false)
        return
      }

      mainHandler.post {
        try {
          ensureOverlayAttached()
          if (!isActive) {
            isActive = true
            mainHandler.removeCallbacks(animRunnable)
            mainHandler.post(animRunnable)
          }
        } catch (t: Throwable) {
          Log.e("WanderStepCapsule", "Failed to attach Dynamic Island overlay: \${t.message}", t)
        }
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CAPSULE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stopCapsule(promise: Promise) {
    isActive = false
    isExpanded = false
    mainHandler.removeCallbacks(animRunnable)
    mainHandler.post {
      removeOverlay()
    }
    promise.resolve(true)
  }

  override fun invalidate() {
    isActive = false
    mainHandler.removeCallbacks(animRunnable)
    mainHandler.post {
      removeOverlay()
    }
    super.invalidate()
  }

  private inner class DynamicIslandCapsuleView(ctx: Context) : View(ctx) {
    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val charPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var downX = 0f
    private var downY = 0f

    override fun onTouchEvent(event: MotionEvent): Boolean {
      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          downX = event.x
          downY = event.y
          return true
        }
        MotionEvent.ACTION_UP -> {
          val moved = abs(event.x - downX) + abs(event.y - downY)
          if (moved < dp(14f)) {
            if (!isExpanded) {
              isExpanded = true
              ensureOverlayAttached()
            } else {
              // Tap top-right close area to collapse; tap main body to open WanderStep app
              if (event.x > width - dp(56f) && event.y < dp(40f)) {
                isExpanded = false
                ensureOverlayAttached()
              } else {
                isExpanded = false
                ensureOverlayAttached()
                launchMainApp()
              }
            }
          }
          return true
        }
      }
      return super.onTouchEvent(event)
    }

    private fun drawTechCharacter(canvas: Canvas, cx: Float, cy: Float, size: Float) {
      val s = size / 32f
      val bob = sin(animTick.toDouble()).toFloat() * 1.8f * s
      val stride = sin(animTick.toDouble()).toFloat() * 2.4f * s

      // Glowing cyan halo
      charPaint.color = Color.argb(46, 56, 189, 248)
      canvas.drawCircle(cx, cy + bob, 14f * s, charPaint)

      // Antenna
      charPaint.color = Color.parseColor("#38BDF8")
      canvas.drawCircle(cx, cy - 11.5f * s + bob, 1.8f * s, charPaint)

      // Helmet
      charPaint.color = Color.parseColor("#F1F5F9")
      canvas.drawRoundRect(
        RectF(cx - 7.5f * s, cy - 9.5f * s + bob, cx + 7.5f * s, cy + 0.5f * s + bob),
        5f * s, 5f * s, charPaint
      )

      // Dark visor + glowing neon eyes
      charPaint.color = Color.parseColor("#0F172A")
      canvas.drawRoundRect(
        RectF(cx - 5.8f * s, cy - 7.5f * s + bob, cx + 5.8f * s, cy - 1.5f * s + bob),
        3f * s, 3f * s, charPaint
      )
      charPaint.color = Color.parseColor("#38BDF8")
      canvas.drawCircle(cx - 2.3f * s, cy - 4.5f * s + bob, 1.3f * s, charPaint)
      canvas.drawCircle(cx + 2.3f * s, cy - 4.5f * s + bob, 1.3f * s, charPaint)

      // Explorer terracotta jacket + golden compass core
      charPaint.color = Color.parseColor("#C85A32")
      canvas.drawRoundRect(
        RectF(cx - 6f * s, cy + 1f * s + bob, cx + 6f * s, cy + 9f * s + bob),
        3f * s, 3f * s, charPaint
      )
      charPaint.color = Color.parseColor("#FDE68A")
      canvas.drawCircle(cx, cy + 5f * s + bob, 1.8f * s, charPaint)

      // Animated stepping legs
      charPaint.color = Color.parseColor("#38BDF8")
      canvas.drawRoundRect(
        RectF(cx - 4.8f * s + stride * 0.5f, cy + 8.5f * s, cx - 1.4f * s + stride * 0.5f, cy + 14.5f * s - stride * 0.35f),
        1.6f * s, 1.6f * s, charPaint
      )
      canvas.drawRoundRect(
        RectF(cx + 1.4f * s - stride * 0.5f, cy + 8.5f * s, cx + 4.8f * s - stride * 0.5f, cy + 14.5f * s + stride * 0.35f),
        1.6f * s, 1.6f * s, charPaint
      )
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val w = width.toFloat()
      val h = height.toFloat()
      val d = resources.displayMetrics.density
      val radius = if (isExpanded) 24f * d else h / 2f

      // Pitch-black Dynamic Island pill background
      val rect = RectF(1.5f * d, 1.5f * d, w - 1.5f * d, h - 1.5f * d)
      bgPaint.color = Color.parseColor("#090D16")
      canvas.drawRoundRect(rect, radius, radius, bgPaint)

      // Subtle glowing cyber border
      borderPaint.strokeWidth = 1.2f * d
      borderPaint.shader = LinearGradient(
        0f, 0f, w, h,
        intArrayOf(Color.argb(170, 56, 189, 248), Color.argb(140, 200, 90, 50)),
        null, Shader.TileMode.CLAMP
      )
      canvas.drawRoundRect(rect, radius, radius, borderPaint)

      if (!isExpanded) {
        // COMPACT TOP PILL MODE: Animated 科技小人 on left + live chip text on right + slim neon progress bar
        drawTechCharacter(canvas, 22f * d, h * 0.48f, 24f * d)

        textPaint.color = Color.WHITE
        textPaint.textSize = 11.5f * d
        textPaint.typeface = Typeface.DEFAULT_BOLD
        val displayChip = if (chipText.length > 14) chipText.take(13) + "…" else chipText
        canvas.drawText(displayChip, 42f * d, h * 0.54f, textPaint)

        // Progress badge on far right
        val pctTxt = "$completedCount/$totalCount"
        textPaint.color = Color.parseColor("#38BDF8")
        textPaint.textSize = 10.5f * d
        val pctW = textPaint.measureText(pctTxt)
        canvas.drawText(pctTxt, w - pctW - 14f * d, h * 0.54f, textPaint)

        // Bottom neon progress rail
        val barL = 42f * d
        val barR = w - 14f * d
        val barY = h - 7f * d
        trackPaint.color = Color.argb(70, 148, 163, 184)
        canvas.drawRoundRect(RectF(barL, barY, barR, barY + 2.5f * d), 2f * d, 2f * d, trackPaint)
        val fillR = barL + (barR - barL) * progressRatio.toFloat().coerceIn(0.05f, 1f)
        trackPaint.color = Color.parseColor("#38BDF8")
        canvas.drawRoundRect(RectF(barL, barY, fillR, barY + 2.5f * d), 2f * d, 2f * d, trackPaint)
      } else {
        // EXPANDED DYNAMIC ISLAND CARD: Title + Subway/Walk Info + Full N-Segment Cyber Track with Walking 科技小人
        textPaint.color = Color.WHITE
        textPaint.textSize = 13.5f * d
        textPaint.typeface = Typeface.DEFAULT_BOLD
        val titleTrim = if (titleText.length > 20) titleText.take(19) + "…" else titleText
        canvas.drawText(titleTrim, 16f * d, 26f * d, textPaint)

        // Collapse button "收起"
        textPaint.color = Color.parseColor("#94A3B8")
        textPaint.textSize = 11f * d
        textPaint.typeface = Typeface.DEFAULT
        canvas.drawText("收起 ✕", w - 50f * d, 25f * d, textPaint)

        // Subway / walking summary line
        textPaint.color = Color.parseColor("#CBD5E1")
        textPaint.textSize = 11.5f * d
        val bodyTrim = if (bodyText.length > 28) bodyText.take(27) + "…" else bodyText
        canvas.drawText(bodyTrim, 16f * d, 46f * d, textPaint)

        // Full segmented cyber track (N segments for N destinations)
        val trackL = 22f * d
        val trackR = w - 22f * d
        val trackY = 92f * d
        val gap = 4f * d
        val segCount = max(1, totalCount)
        val segW = (trackR - trackL - gap * (segCount - 1)) / segCount

        for (i in 0 until segCount) {
          val sx = trackL + i * (segW + gap)
          trackPaint.color = when {
            i < completedCount -> Color.parseColor("#22C55E")
            i == completedCount -> Color.parseColor("#38BDF8")
            else -> Color.parseColor("#334155")
          }
          canvas.drawRoundRect(RectF(sx, trackY, sx + segW, trackY + 5f * d), 3f * d, 3f * d, trackPaint)
        }

        // Animated 科技小人 walking right above the progress track!
        val charX = trackL + (trackR - trackL) * progressRatio.toFloat().coerceIn(0.05f, 0.95f)
        drawTechCharacter(canvas, charX, trackY - 16f * d, 28f * d)

        // Bottom hint
        textPaint.color = Color.parseColor("#38BDF8")
        textPaint.textSize = 10.5f * d
        textPaint.typeface = Typeface.DEFAULT_BOLD
        canvas.drawText("已打卡 $completedCount/$totalCount · 点击卡片返回步履寻味", 16f * d, h - 10f * d, textPaint)
      }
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
  // 1. Add SYSTEM_ALERT_WINDOW (true top Dynamic Island overlay over camera cutout) + POST_PROMOTED_NOTIFICATIONS
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    if (!manifest['uses-permission']) manifest['uses-permission'] = [];
    const perms = [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.POST_PROMOTED_NOTIFICATIONS',
    ];
    for (const perm of perms) {
      const exists = manifest['uses-permission'].some((p) => p.$ && p.$['android:name'] === perm);
      if (!exists) {
        manifest['uses-permission'].push({ $: { 'android:name': perm } });
      }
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
