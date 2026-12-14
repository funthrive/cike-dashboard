package io.github.cike.collector

import android.Manifest
import android.app.Activity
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
    private lateinit var start: Button
    private lateinit var stop: Button
    private lateinit var grant: Button
    private val tick = object : Runnable {
        override fun run() {
            status.text = CollectorService.status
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
        fun text(value: String, size: Float, margin: Int = 0) = TextView(this).apply {
            text = value
            textSize = size
            setTextColor(Color.rgb(28, 44, 75))
            form.addView(this, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(margin) })
        }
        fun button(value: String, action: () -> Unit) = Button(this).apply {
            text = value
            isAllCaps = false
            minHeight = dp(48)
            setOnClickListener { action() }
            form.addView(this)
        }
        fun field(label: String, hintValue: String, key: String, type: Int): EditText {
            val labelView = text(label, 14f, 12)
            return EditText(this).apply {
                id = android.view.View.generateViewId()
                labelView.labelFor = id
                setSingleLine()
                inputType = type
                if (key == "key") transformationMethod = PasswordTransformationMethod.getInstance()
                hint = hintValue
                setText(p.getString(key, ""))
                form.addView(this)
            }
        }
        text(getString(R.string.app_name), 24f).apply {
            setCompoundDrawablesWithIntrinsicBounds(R.drawable.collector_brand, 0, 0, 0)
            compoundDrawablePadding = dp(8)
        }
        status = text("采集已停止", 16f, 12).apply { accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE }
        stop = button("停止采集") { stopService(Intent(this, CollectorService::class.java)) }
        text("只上报前台应用名称、亮屏状态与可用的交互证据。不会上传安装列表、输入内容或位置。", 14f, 8)
        val origin = field("服务器地址", "https://dashboard.example.com", "origin", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
        val device = field("设备标识", "在服务端创建的设备标识", "device", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS)
        val name = field("设备显示名", "可选，例如手机", "name", InputType.TYPE_CLASS_TEXT)
        val key = field("设备密钥", "仅保存在本机", "key", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val icons = CheckBox(this).apply {
            text = "允许上报已观察到的前台应用图标"
            isChecked = p.getBoolean("icons", false)
            form.addView(this)
        }
        text("开始时保存以上设置；修改采集设置前请先停止。", 13f, 6)
        grant = button("授权使用情况访问") { startActivity(Intent(AndroidSettings.ACTION_USAGE_ACCESS_SETTINGS)) }
        start = button("保存并开始采集") {
            val s = Settings.normalizeOrigin(origin.text.toString())
            val id = device.text.toString().trim()
            val secret = key.text.toString().trim()
            if (s == null || !Settings.validHeader(id,120) || !Settings.validHeader(secret,256)) {
                android.widget.Toast.makeText(this, "请填写有效的 HTTPS 地址、设备标识与设备密钥", android.widget.Toast.LENGTH_LONG).show()
                return@button
            }
            p.edit().putString("origin", s).putString("device", id).putString("name", name.text.toString().trim().take(80))
                .putString("key", secret).putBoolean("icons", icons.isChecked).apply()
            startForegroundService(Intent(this, CollectorService::class.java))
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        form.requestFocus()
    }
    override fun onResume() { super.onResume(); handler.post(tick) }
    override fun onPause() { handler.removeCallbacks(tick); super.onPause() }
}
