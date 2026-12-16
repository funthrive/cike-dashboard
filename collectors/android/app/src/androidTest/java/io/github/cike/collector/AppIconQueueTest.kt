@file:Suppress("DEPRECATION")

package io.github.cike.collector

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Canvas
import android.graphics.drawable.AdaptiveIconDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.test.InstrumentationTestCase
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject

class AppIconQueueTest : InstrumentationTestCase() {
    private val scope = "phone"
    private val now = 1_900_000_000_000L
    private val pm get() = instrumentation.targetContext.packageManager

    private fun samples(vararg labels: String) = JSONArray().also { rows ->
        for (label in labels) rows.put(JSONObject().put("app", label))
    }

    fun testLookupIsRestrictedToCurrentObservedAllowedSamples() {
        val lookedUp = mutableListOf<String>()
        val q = AppIconQueue { _, pkg -> lookedUp.add(pkg); "icon" }
        q.configure(scope, true)
        q.observe("com.allowed", "Allowed")
        q.observe("com.hidden", "Hidden")
        q.observe("com.quiet", "Not in batch")
        q.observe("com.one", "Shared")
        q.observe("com.two", "Shared")
        assertEquals(0, q.batch(pm, "other", samples("Allowed"), emptySet(), now).length())
        assertTrue(lookedUp.isEmpty())

        val rows = q.batch(pm, scope, samples("Unknown", "Allowed", "Hidden", "Shared", "Allowed"), setOf("COM.HIDDEN"), now)
        assertEquals(listOf("com.allowed"), lookedUp)
        assertEquals(1, rows.length())
        assertEquals("Allowed", rows.getJSONObject(0).getString("app"))
        assertFalse(rows.getJSONObject(0).has("package"))
        q.configure(scope, false)
        q.configure(scope, true)
        assertEquals(0, q.batch(pm, scope, samples("Allowed"), emptySet(), now).length())
    }

    fun testRenderIsCachedOnRetryAndAcknowledgementSetsCooldown() {
        var calls = 0
        val q = AppIconQueue { _, _ -> calls++; "icon" }
        q.configure(scope, true)
        q.observe("com.example", "App")
        val rows = q.batch(pm, scope, samples("App"), emptySet(), now)
        assertEquals(1, rows.length())
        assertEquals(1, q.batch(pm, scope, samples("App"), emptySet(), now + 30_000).length())
        assertEquals(1, calls)
        q.acknowledge(scope, rows, now)
        assertEquals(0, q.batch(pm, scope, samples("App"), emptySet(), now + 30_000).length())
        assertEquals(1, q.batch(pm, scope, samples("App"), emptySet(), now + 7 * 86_400_000L).length())
        assertEquals(2, calls)
    }

    fun testMissingArtDoesNotBlockNewObservationsOrExceedPayloadCap() {
        var calls = 0
        val q = AppIconQueue { _, pkg -> calls++; if (pkg.startsWith("com.missing")) null else "icon" }
        q.configure(scope, true)
        for (i in 1..80) q.observe("com.missing$i", "Missing $i")
        val missing = (1..80).map { "Missing $it" }.toTypedArray()
        assertEquals(0, q.batch(pm, scope, samples(*missing), emptySet(), now).length())
        assertEquals(16, calls)
        for (i in 1..10) q.observe("com.ready$i", "Ready $i")
        val ready = (1..10).map { "Ready $it" }.toTypedArray()
        val rows = q.batch(pm, scope, samples(*missing, *ready), emptySet(), now)
        assertEquals(8, rows.length())
        assertEquals("Ready 10", rows.getJSONObject(0).getString("app"))
        assertEquals(24, calls)
    }

    fun testBlankAndBrokenDrawablesDoNotCountAsAnIcon() {
        val blank = GradientDrawable().apply {
            setColor(Color.TRANSPARENT)
            setSize(16, 16)
        }
        assertNull(encodeAppIcon(blank))
        val broken = object : GradientDrawable() {
            override fun draw(canvas: Canvas) {
                throw IllegalStateException("synthetic")
            }
        }
        assertNull(tryEncodeAppIcon(broken))

        val adaptive = AdaptiveIconDrawable(
            ColorDrawable(Color.TRANSPARENT),
            ColorDrawable(Color.RED),
        )
        val encoded = Base64.decode(checkNotNull(tryEncodeAppIcon(adaptive)), Base64.DEFAULT)
        val rendered = BitmapFactory.decodeByteArray(encoded, 0, encoded.size)
        try {
            assertEquals(Color.RED, rendered.getPixel(rendered.width / 2, rendered.height / 2))
        } finally {
            rendered.recycle()
        }
    }

    fun testBitmapIconsDoNotClaimUpscaledPixels() {
        val resources = instrumentation.targetContext.resources
        for ((nativeSide, expectedCanvas) in listOf(12 to 16, 16 to 16, 128 to 96)) {
            val source = Bitmap.createBitmap(nativeSide, nativeSide, Bitmap.Config.ARGB_8888)
            try {
                source.eraseColor(Color.BLUE)
                val drawable = BitmapDrawable(resources, source).apply { setTargetDensity(640) }
                val bytes = Base64.decode(checkNotNull(encodeAppIcon(drawable)), Base64.DEFAULT)
                val rendered = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                try {
                    assertEquals(expectedCanvas, rendered.width)
                    assertEquals(expectedCanvas, rendered.height)
                    assertEquals(Color.BLUE, rendered.getPixel(rendered.width / 2, rendered.height / 2))
                    if (nativeSide == 12) assertEquals(0, Color.alpha(rendered.getPixel(0, 0)))
                } finally {
                    rendered.recycle()
                }
            } finally {
                source.recycle()
            }
        }
    }

    fun testRealInstalledIconAndAspectRatio() {
        val pkg = instrumentation.targetContext.packageName
        val bytes = Base64.decode(checkNotNull(resolveAppIcon(pm, pkg)), Base64.DEFAULT)
        val icon = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        try {
            assertTrue(icon.width in 48..96)
            assertEquals(icon.width, icon.height)
        } finally {
            icon.recycle()
        }

        val shape = GradientDrawable().apply {
            setColor(Color.RED)
            setSize(40, 20)
        }
        val rectangularPng = Base64.decode(checkNotNull(encodeAppIcon(shape)), Base64.DEFAULT)
        val rectangular = BitmapFactory.decodeByteArray(rectangularPng, 0, rectangularPng.size)
        try {
            assertEquals(96, rectangular.width)
            assertEquals(0, Color.alpha(rectangular.getPixel(48, 10)))
            assertEquals(Color.RED, rectangular.getPixel(48, 48))
        } finally {
            rectangular.recycle()
        }
        assertNull(resolveAppIcon(pm, "invalid.no.installed.package"))
    }
}
