package io.github.cike.collector

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/** Changes only text shown by this collector. Never used to label another app or to prepare a report. */
internal object CollectorUi {
    const val KEY = "language"
    val options = listOf("system", "en", "zh-CN")
    fun prefs(context: Context) = context.getSharedPreferences("collector-ui", Context.MODE_PRIVATE)
    fun choice(context: Context): String = prefs(context).getString(KEY, "system")
        ?.takeIf { it in options } ?: "system"

    fun language(choice: String, primary: Locale): Locale = when (choice) {
        "en" -> Locale.ENGLISH
        "zh-CN" -> Locale.SIMPLIFIED_CHINESE
        else -> if (primary.language == "zh") Locale.SIMPLIFIED_CHINESE else Locale.ENGLISH
    }

    fun strings(context: Context): Context {
        val config = Configuration(context.resources.configuration)
        config.setLocale(language(choice(context), config.locales[0]))
        return context.createConfigurationContext(config)
    }
}
