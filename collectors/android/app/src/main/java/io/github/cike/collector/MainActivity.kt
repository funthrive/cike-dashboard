package io.github.cike.collector

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings as AndroidSettings
import android.text.InputType
import android.text.method.PasswordTransformationMethod
import android.view.WindowInsets
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

class MainActivity : Activity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var status: TextView
    private lateinit var display: Context
    private val localize = mutableListOf<() -> Unit>()
    private fun tr(id: Int): String = display.getString(id)
    private lateinit var start: Button
    private lateinit var stop: Button
    private lateinit var grant: Button
    private val tick = object : Runnable {
        override fun run() {
            status.text = tr(CollectorService.status)
            val hasAccess = hasUsageAccess(this@MainActivity)
            start.isEnabled = !CollectorService.running && hasAccess
            grant.isEnabled = !hasAccess
            stop.isEnabled = CollectorService.running
            handler.postDelayed(this, 1000)
        }
    }
    private fun dp(px: Int) = (px * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        display = CollectorUi.strings(this)
        val p = getSharedPreferences("collector", Context.MODE_PRIVATE)
        val scroller = ScrollView(this).apply { clipToPadding = false; setBackgroundColor(Color.rgb(243,246,252)) }
        val form = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(18), dp(20), dp(20))
            isFocusableInTouchMode = true
        }
        scroller.addView(form)
        setContentView(scroller)
        if (Build.VERSION.SDK_INT >= 35) scroller.setOnApplyWindowInsetsListener { v, insets ->
            val safe = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(WindowInsets.Type.ime())
            v.setPadding(safe.left, safe.top, safe.right, maxOf(safe.bottom, ime.bottom))
            insets
        }
        fun text(id: Int, size: Float, margin: Int = 0) = TextView(this).apply {
            text = tr(id)
            localize += { text = tr(id) }
            textSize = size
            setTextColor(Color.rgb(28, 44, 75))
            form.addView(this, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(margin) })
        }
        fun button(id: Int, action: () -> Unit) = Button(this).apply {
            text = tr(id)
            localize += { text = tr(id) }
            isAllCaps = false
            minHeight = dp(48)
            setOnClickListener { action() }
            form.addView(this)
        }
        fun field(label: Int, hintValue: Int, key: String, type: Int): EditText {
            val labelView = text(label, 14f, 12)
            return EditText(this).apply {
                id = android.view.View.generateViewId()
                labelView.labelFor = id
                setSingleLine()
                inputType = type
                if (key == "key") transformationMethod = PasswordTransformationMethod.getInstance()
                hint = tr(hintValue)
                localize += { hint = tr(hintValue) }
                setText(p.getString(key, ""))
                form.addView(this)
            }
        }
        text(R.string.app_name, 24f).apply {
            setCompoundDrawablesWithIntrinsicBounds(R.drawable.collector_brand, 0, 0, 0)
            compoundDrawablePadding = dp(8)
        }
        status = text(R.string.collector_stopped, 16f, 12).apply { accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE }
        stop = button(R.string.stop_collector) { stopService(Intent(this, CollectorService::class.java)) }
        text(R.string.collector_scope, 14f, 8)
        val origin = field(R.string.dashboard_origin, R.string.dashboard_example, "origin", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        val device = field(R.string.device_id, R.string.device_id_hint, "device", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
        val name = field(R.string.device_name, R.string.device_name_hint, "name", InputType.TYPE_CLASS_TEXT)
        val key = field(R.string.device_key, R.string.device_key_hint, "key", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val icons = CheckBox(this).apply {
            text = tr(R.string.report_icons)
            localize += { text = tr(R.string.report_icons) }
            isChecked = p.getBoolean("icons", false)
            form.addView(this)
        }
        text(R.string.settings_scope, 13f, 6)
        grant = button(R.string.usage_access) { startActivity(Intent(AndroidSettings.ACTION_USAGE_ACCESS_SETTINGS)) }
        start = button(R.string.save_and_start) {
            val s = Settings.normalizeOrigin(origin.text.toString())
            val id = device.text.toString().trim()
            val secret = key.text.toString().trim()
            if (s == null || !Settings.validHeader(id,120) || !Settings.validHeader(secret,256)) {
                android.widget.Toast.makeText(this, tr(R.string.invalid_settings), android.widget.Toast.LENGTH_LONG).show()
                return@button
            }
            p.edit().putString("origin", s).putString("device", id).putString("name", name.text.toString().trim().take(80))
                .putString("key", secret).putBoolean("icons", icons.isChecked).apply()
            startForegroundService(Intent(this, CollectorService::class.java))
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        val languageIds = intArrayOf(R.string.language_system, R.string.language_english, R.string.language_chinese)
        lateinit var language: Button
        val updateLanguage = {
            val current = CollectorUi.options.indexOf(CollectorUi.choice(this))
            language.text = display.getString(R.string.language_details, tr(languageIds[current]))
        }
        language = button(R.string.language) {
            val current = CollectorUi.options.indexOf(CollectorUi.choice(this))
            AlertDialog.Builder(this).setTitle(tr(R.string.language))
                .setSingleChoiceItems(languageIds.map { tr(it) }.toTypedArray(), current) { dialog, which ->
                    CollectorUi.prefs(this).edit().putString(CollectorUi.KEY, CollectorUi.options[which]).apply()
                    display = CollectorUi.strings(this)
                    localize.forEach { it() }
                    updateLanguage()
                    status.text = tr(CollectorService.status)
                    dialog.dismiss()
                }.setNegativeButton(tr(R.string.cancel), null).show()
        }
        // Re-label in place; never save or re-create unsaved key fields to switch language.
        updateLanguage()
        form.requestFocus()
    }
    override fun onResume() { super.onResume(); handler.post(tick) }
    override fun onPause() { handler.removeCallbacks(tick); super.onPause() }
}
