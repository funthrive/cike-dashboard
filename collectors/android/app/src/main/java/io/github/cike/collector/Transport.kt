package io.github.cike.collector

import android.content.Context
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URI

internal data class Settings(val origin: String, val device: String, val name: String, val key: String, val icons: Boolean) {
    companion object {
        fun normalizeOrigin(raw: String): String? = runCatching {
            if (raw.length > 512 || raw.any(Char::isISOControl)) return null
            val u = URI(raw.trim())
            val host = u.host?.lowercase() ?: return null
            val debugLoopback = BuildConfig.DEBUG && u.scheme == "http" && host in setOf("localhost", "127.0.0.1")
            if (u.userInfo != null || u.query != null || u.fragment != null || u.rawPath !in setOf("", "/") ||
                (u.port != -1 && u.port !in 1..65535) || (u.scheme != "https" && !debugLoopback)) return null
            u.toASCIIString().trimEnd('/')
        }.getOrNull()
        fun load(ctx: Context): Settings? {
            val p = ctx.getSharedPreferences("collector", Context.MODE_PRIVATE)
            val origin = normalizeOrigin(p.getString("origin", "").orEmpty()) ?: return null
            val device = p.getString("device", "").orEmpty()
            val key = p.getString("key", "").orEmpty()
            if (!validHeader(device, 120) || !validHeader(key, 256)) return null
            return Settings(origin, device, p.getString("name", "").orEmpty().take(80), key, p.getBoolean("icons", false))
        }
        fun validHeader(value: String, max: Int) = value.length in 1..max && value.all { it in '!'..'~' }
    }
    fun json(now: Long): JSONObject = JSONObject().put("type", "phone").put("name", name).put("ts", now)
}

internal class Transport(private val s: Settings) {
    fun request(path: String, body: JSONObject? = null): JSONObject? = runCatching {
        // Fixed relative endpoints only, and never forward a device key across redirects.
        val conn = URI.create(s.origin + path).toURL().openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = 4_000
            conn.readTimeout = 4_000
            conn.setRequestProperty("x-device-id", s.device)
            conn.setRequestProperty("x-device-key", s.key)
            if (body != null) {
                conn.requestMethod = "POST"
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.doOutput = true
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            if (conn.responseCode !in 200..299) return null
            conn.inputStream.use { input ->
                val b = ByteArray(1024)
                val result = ByteArrayOutputStream()
                while (true) {
                    val n = input.read(b)
                    if (n < 0) break
                    if (result.size() + n > 65_536) return null
                    result.write(b, 0, n)
                }
                JSONObject(result.toString("UTF-8"))
            }
        } finally { conn.disconnect() }
    }.getOrNull()
}
