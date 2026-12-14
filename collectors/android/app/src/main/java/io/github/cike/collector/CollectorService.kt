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
        @Volatile var status = "采集已停止"
            private set
    }
    @Volatile private var alive = true
    private var worker: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "stop") { stopSelf(); return START_NOT_STICKY }
        if (worker != null) return START_NOT_STICKY
        val n = getSystemService(NotificationManager::class.java)
        n.createNotificationChannel(NotificationChannel("cike", getString(R.string.app_name), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, CollectorService::class.java).setAction("stop"), PendingIntent.FLAG_IMMUTABLE)
        val note = Notification.Builder(this, "cike").setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.collector_notice)).setSmallIcon(R.drawable.ic_status).setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "停止采集", stop).build()).setOngoing(true).build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        else startForeground(1, note)
        running = true
        status = "正在连接自托管服务"
        worker = Thread({
            try { collect() }
            catch (_: InterruptedException) { }
            catch (_: Exception) { status = "采集停止：系统或连接不可用" }
            finally { running = false; stopSelf() }
        }, "cike-collector").also { it.start() }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        alive = false
        worker?.interrupt()
        running = false
        if (!status.startsWith("采集停止：")) status = "采集已停止"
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
            if (!hasUsageAccess(this)) { status = "采集停止：需要使用情况访问权限"; return }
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
                if (!policyAllowed) status = if (config?.opt("stealth") == true) "已暂停：服务端隐身" else "配置或鉴权不可用，未上报"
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
                status = if (delivered) "已连接 · 最近上传成功" else "请求未确认，请检查地址、设备凭据与网络"
            }
            Thread.sleep(2_000)
        }
    }
}
