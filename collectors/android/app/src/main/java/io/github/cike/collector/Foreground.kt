package io.github.cike.collector

import android.app.AppOpsManager
import android.app.usage.UsageEvents.Event
import android.content.Context
import android.os.Process

@Suppress("DEPRECATION")
internal fun hasUsageAccess(ctx: Context): Boolean =
    ctx.getSystemService(AppOpsManager::class.java)
        ?.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName) == AppOpsManager.MODE_ALLOWED

/** No inference of touch from launches, window changes or the display waking. */
internal class Foreground {
    private var pkg: String? = null
    private var activity: String? = null
    private var resumed = false
    private var lastInput: Long? = null
    private var screenOn = false

    fun screen(on: Boolean) {
        if (!on) lastInput = null
        screenOn = on
    }

    fun event(type: Int, name: String?, cls: String?, ts: Long, now: Long) {
        if (ts <= 0 || ts > now) return
        when (type) {
            Event.ACTIVITY_RESUMED -> {
                if (pkg != name) lastInput = null
                pkg = name
                activity = cls
                resumed = name != null
            }
            Event.ACTIVITY_PAUSED, Event.ACTIVITY_STOPPED -> if (pkg == name && activity == cls) {
                resumed = false
                lastInput = null
            }
            Event.SCREEN_INTERACTIVE -> screen(true)
            Event.SCREEN_NON_INTERACTIVE, Event.KEYGUARD_SHOWN -> screen(false)
            Event.USER_INTERACTION -> if (name != null && name == current()) {
                lastInput = maxOf(lastInput ?: 0L, ts)
            }
        }
    }
    fun current(): String? = pkg.takeIf { resumed && screenOn }
    fun inputAge(now: Long): Long? = lastInput?.let { now - it }?.takeIf { it >= 0 && current() != null }
}
