package io.github.cike.collector

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import org.json.JSONArray
import org.json.JSONObject

class CollectorService : Service() {
    companion object {
        @Volatile var running = false
            private set
        @Volatile var status = R.string.collector_stopped
            private set
    }
    @Volatile private var alive = true
    private var worker: Thread? = null
    private val languageListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
        if (key == CollectorUi.KEY && running && alive) runCatching {
            getSystemService(NotificationManager::class.java).notify(1, notification())
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun notification(): Notification {
        val display = CollectorUi.strings(this)
        val n = getSystemService(NotificationManager::class.java)
        n.createNotificationChannel(NotificationChannel("cike", display.getString(R.string.app_name), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, CollectorService::class.java).setAction("stop"), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "cike").setContentTitle(display.getString(R.string.app_name))
            .setContentText(display.getString(R.string.collector_notice)).setSmallIcon(R.drawable.ic_status).setContentIntent(open)
            .addAction(Notification.Action.Builder(null, display.getString(R.string.stop_collector), stop).build()).setOngoing(true).build()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "stop") { stopSelf(); return START_NOT_STICKY }
        if (worker != null) return START_NOT_STICKY
        val note = notification()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(1, note)
        running = true
        CollectorUi.prefs(this).registerOnSharedPreferenceChangeListener(languageListener)
        status = R.string.collector_connecting
        worker = Thread({
            try { collect() }
            catch (_: InterruptedException) { }
            catch (_: Exception) { status = R.string.collector_system_unavailable }
            finally { running = false; stopSelf() }
        }, "cike-collector").also { it.start() }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        CollectorUi.prefs(this).unregisterOnSharedPreferenceChangeListener(languageListener)
        alive = false
        worker?.interrupt()
        running = false
        if (status != R.string.collector_system_unavailable && status != R.string.collector_usage_access_required) {
            status = R.string.collector_stopped
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    private fun label(pkg: String): String = runCatching {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    }.getOrDefault(pkg).take(160)

    private fun collect() {
        val prefs = Settings.load(this) ?: return
        val api = Transport(prefs)
        val us = getSystemService(UsageStatsManager::class.java)
        val power = getSystemService(PowerManager::class.java)
        val keyguard = getSystemService(KeyguardManager::class.java)
        var tracker = Foreground()
        val icons = AppIconQueue()
        val sampleRows = ArrayDeque<Pair<String, JSONObject>>()
        var lastScan = System.currentTimeMillis() - 120_000
        var lastSampleAt = 0L
        var lastPkg: String? = null
        var nextHeartbeat = 0L
        var nextConfig = 0L
        var policyAllowed = false
        var hidden: Set<String> = emptySet()
        fun permitted(pkg: String, name: String) = hidden.none { it.equals(pkg, true) || it.equals(name, true) }
        while (alive && !Thread.currentThread().isInterrupted) {
            if (!hasUsageAccess(this)) { status = R.string.collector_usage_access_required; return }
            val now = System.currentTimeMillis()
            val tick = SystemClock.elapsedRealtime()
            if (tick >= nextConfig) {
                nextConfig = tick + 30_000
                val config = api.request("/api/agent/config")
                // A temporary failure must not bypass a server privacy setting.
                val blocked = config?.optJSONArray("blacklist")
                policyAllowed = config?.opt("stealth") == false && blocked != null &&
                    (0 until blocked.length()).all { blocked.opt(it) is String }
                val newHidden = if (blocked != null) (0 until blocked.length()).mapNotNull { blocked.opt(it) as? String }.toSet() else emptySet()
                if (!policyAllowed || newHidden != hidden) {
                    sampleRows.clear()
                    lastPkg = null
                    icons.configure("", false)
                }
                hidden = newHidden
                icons.configure(prefs.device, policyAllowed && prefs.icons && config?.opt("appIconsEnabled") == true)
                if (!policyAllowed) status = if (config?.opt("stealth") == true) R.string.collector_private else R.string.collector_policy_unavailable
            }
            if (!policyAllowed) {
                // Do not keep interaction history from periods the server did not authorize.
                tracker = Foreground()
                lastScan = now
                Thread.sleep(2_000)
                continue
            }
            if (now < lastScan) {
                tracker.screen(false)
                lastScan = now - 1
                sampleRows.clear()
                lastPkg = null
            }
            val events = us.queryEvents(lastScan, now)
            if (events != null) {
                val event = UsageEvents.Event()
                while (events.hasNextEvent()) {
                    events.getNextEvent(event)
                    val observed = event.packageName
                    if (event.eventType != UsageEvents.Event.USER_INTERACTION ||
                        (observed != null && permitted(observed, label(observed)))) {
                        tracker.event(event.eventType, observed, event.className, event.timeStamp, now)
                    }
                }
            }
            lastScan = now
            val screen = power.isInteractive && !keyguard.isKeyguardLocked
            tracker.screen(screen)
            val pkg = tracker.current().takeIf { events != null }
            if (policyAllowed && pkg != null && (pkg != lastPkg || now - lastSampleAt >= 90_000)) {
                val name = label(pkg)
                if (name.isNotBlank() && permitted(pkg, name)) {
                    if (sampleRows.size >= 120) sampleRows.removeFirst()
                    sampleRows.addLast(pkg to JSONObject().put("ts", now).put("app", name))
                    icons.observe(pkg, name)
                    lastPkg = pkg
                    lastSampleAt = now
                }
            }
            if (pkg == null) lastPkg = null
            if (alive && policyAllowed && tick >= nextHeartbeat) {
                nextHeartbeat = tick + 30_000
                val beat = prefs.json(now).put("screenOn", screen)
                tracker.inputAge(now)?.takeIf { pkg != null && permitted(pkg, label(pkg)) }?.let { beat.put("lastInputMsAgo", it) }
                var delivered = api.request("/api/ingest/heartbeat", beat)?.optBoolean("ok") == true
                if (alive && delivered && sampleRows.isNotEmpty()) {
                    val rows = JSONArray(sampleRows.map { it.second })
                    val batch = icons.batch(packageManager, prefs.device, rows, hidden, now)
                    val sample = prefs.json(now).put("samples", rows)
                    if (batch.length() > 0) sample.put("icons", batch)
                    val response = api.request("/api/ingest/sample", sample)
                    delivered = response?.optBoolean("ok") == true && response.optInt("received", -1) == rows.length()
                    if (delivered) {
                        if (response?.has("icons") == true) icons.acknowledge(prefs.device, batch, now)
                        sampleRows.clear()
                    }
                }
                status = if (delivered) R.string.collector_reported else R.string.collector_unconfirmed
            }
            Thread.sleep(2_000)
        }
    }
}
