package io.github.cike.collector

import android.test.AndroidTestCase
import java.util.Locale

@Suppress("DEPRECATION")
class CollectorUiTest : AndroidTestCase() {
    fun testExplicitChoiceDoesNotMutateSystemLocale() {
        val before = Locale.getDefault()
        assertEquals(Locale.ENGLISH, CollectorUi.language("en", Locale.SIMPLIFIED_CHINESE))
        assertEquals(Locale.SIMPLIFIED_CHINESE, CollectorUi.language("zh-CN", Locale.US))
        assertEquals(before, Locale.getDefault())
    }

    fun testSystemChoiceUsesChineseOrEnglishFallback() {
        assertEquals(Locale.SIMPLIFIED_CHINESE, CollectorUi.language("system", Locale.TRADITIONAL_CHINESE))
        assertEquals(Locale.ENGLISH, CollectorUi.language("system", Locale.JAPANESE))
        assertEquals(Locale.ENGLISH, CollectorUi.language("invalid", Locale.UK))
    }
}
