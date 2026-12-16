package io.github.cike.collector

import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.graphics.drawable.BitmapDrawable
import android.util.Base64
import android.util.LruCache
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/**
 * Only foreground samples already queued for the same account/device are icon candidates.
 * Never inventories installed apps or sends identifiers besides the existing sample label.
 * Access is serialized on the collector thread.
 */
internal class AppIconQueue(
    private val resolveIcon: (PackageManager, String) -> String? = ::resolveAppIcon,
) {
    private data class Observation(val pkg: String?)
    private val observed = LruCache<String, Observation>(256)
    private val encodings = LruCache<String, String>(24)
    private val nextTry = LruCache<String, Long>(256)
    private var activeScope = ""

    fun configure(scope: String, enabled: Boolean) {
        val next = if (enabled) scope else ""
        if (next != activeScope) {
            observed.evictAll()
            encodings.evictAll()
            nextTry.evictAll()
            activeScope = next
        }
    }

    fun observe(pkg: String, label: String) {
        if (activeScope.isEmpty() || pkg.isBlank() || label.isBlank()) return
        val previous = observed.get(label)
        // A shared display name is ambiguous; don't assign one package's art to another.
        observed.put(label, if (previous == null || previous.pkg == pkg) Observation(pkg) else Observation(null))
    }

    fun batch(pm: PackageManager, scope: String, samples: JSONArray, hidden: Set<String>, now: Long): JSONArray {
        val rows = JSONArray()
        if (scope != activeScope || activeScope.isEmpty()) return rows
        val handled = mutableSetOf<String>()
        var lookups = 0
        for (i in samples.length() - 1 downTo 0) {
            val name = samples.optJSONObject(i)?.optString("app") ?: continue
            if (!handled.add(name)) continue
            val pkg = observed.get(name)?.pkg ?: continue
            if (hidden.any { it.equals(name, ignoreCase = true) || it.equals(pkg, ignoreCase = true) }) continue
            if ((nextTry.get(pkg) ?: 0L) > now) continue
            var png = encodings.get(pkg)
            if (png == null) {
                if (lookups >= 16) continue
                lookups++
                png = runCatching { resolveIcon(pm, pkg) }.getOrNull()
                if (png == null) {
                    nextTry.put(pkg, now + 3_600_000L)
                    continue
                }
                encodings.put(pkg, png)
            }
            rows.put(JSONObject().put("app", name).put("png", png))
            if (rows.length() >= 8) break
        }
        return rows
    }

    fun acknowledge(scope: String, batch: JSONArray, now: Long) {
        if (scope != activeScope || activeScope.isEmpty()) return
        for (i in 0 until batch.length()) {
            val name = batch.optJSONObject(i)?.optString("app") ?: continue
            val pkg = observed.get(name)?.pkg ?: continue
            encodings.remove(pkg)
            nextTry.put(pkg, now + 7 * 86_400_000L)
        }
    }
}

/** Read explicit resources only; PackageManager's default Android icon isn't brand art. */
@Suppress("DEPRECATION")
internal fun resolveAppIcon(pm: PackageManager, pkg: String): String? {
    val app = runCatching { pm.getApplicationInfo(pkg, 0) }.getOrNull()
    fun drawable(id: Int, info: android.content.pm.ApplicationInfo?): Drawable? =
        if (id == 0) null else runCatching { pm.getDrawable(pkg, id, info) }.getOrNull()

    drawable(app?.icon ?: 0, app)?.let { tryEncodeAppIcon(it)?.let { png -> return png } }

    // A launcher activity/alias may define the brand art instead of <application>.
    // Query the already observed package only, never all launcher activities.
    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(pkg)
    val candidates = runCatching { pm.queryIntentActivities(launcher, 0) }.getOrNull().orEmpty()
    for (candidate in candidates) {
        val activity = candidate.activityInfo ?: continue
        if (activity.packageName != pkg) continue
        val icon = drawable(candidate.icon.takeIf { it != 0 } ?: activity.icon, activity.applicationInfo)
        icon?.let { tryEncodeAppIcon(it)?.let { png -> return png } }
    }
    return null
}

// A single unusable drawable must not prevent trying the already-observed
// package's own launcher art. In particular some dynamic drawables throw
// during rendering; never replace them with unscoped package lookups.
internal fun tryEncodeAppIcon(icon: Drawable): String? =
    try {
        encodeAppIcon(icon)
    } catch (_: RuntimeException) {
        null
    }

/** Preserve the resource's aspect ratio and transparency on the server's square PNG canvas. */
internal fun encodeAppIcon(source: Drawable): String? {
    val icon = source.mutate()
    val iw = icon.intrinsicWidth
    val ih = icon.intrinsicHeight
    // BitmapDrawable's logical size can be scaled by density. The backing
    // raster is the size we actually have, unlike a vector or adaptive icon.
    val nativeSide = (icon as? BitmapDrawable)?.bitmap?.let { maxOf(it.width, it.height) } ?: 96
    val limit = nativeSide.coerceIn(16, 96)
    val pixels = IntArray(limit * limit)
    for (size in listOf(limit, minOf(limit, 72), minOf(limit, 48)).distinct()) {
        val art = minOf(size, nativeSide.coerceAtLeast(1))
        val w = if (iw > 0 && ih > 0) (art.toDouble() * iw / maxOf(iw, ih)).roundToInt().coerceAtLeast(1) else art
        val h = if (iw > 0 && ih > 0) (art.toDouble() * ih / maxOf(iw, ih)).roundToInt().coerceAtLeast(1) else art
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        try {
            val x = (size - w) / 2
            val y = (size - h) / 2
            icon.setBounds(x, y, x + w, y + h)
            icon.draw(Canvas(bitmap))
            // A PNG encoder accepts fully transparent canvases, but uploading
            // one would mask launcher art and acknowledge an unusable icon.
            bitmap.getPixels(pixels, 0, size, 0, 0, size, size)
            if ((0 until size * size).none { pixels[it] ushr 24 != 0 }) continue
            val output = ByteArrayOutputStream()
            if (bitmap.compress(Bitmap.CompressFormat.PNG, 100, output) && output.size() <= 36 * 1024) {
                return Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
            }
        } finally {
            bitmap.recycle()
        }
    }
    return null
}
