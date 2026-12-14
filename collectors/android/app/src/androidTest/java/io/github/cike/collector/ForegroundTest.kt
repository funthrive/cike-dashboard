@file:Suppress("DEPRECATION")
package io.github.cike.collector

import android.app.usage.UsageEvents.Event
import android.test.InstrumentationTestCase

class ForegroundTest : InstrumentationTestCase() {
    private val t = 1_900_000_000_000L
    fun testResumeDoesNotInventInputAndOtherPackageEventDoesNotCount() {
        val f = Foreground()
        f.screen(true)
        f.event(Event.ACTIVITY_RESUMED, "fixture.app", "A", t, t)
        assertEquals("fixture.app",f.current())
        assertNull(f.inputAge(t))
        f.event(Event.USER_INTERACTION,"other",null,t+1,t+1)
        assertNull(f.inputAge(t+1))
        f.event(Event.USER_INTERACTION,"fixture.app",null,t+2,t+2)
        assertEquals(30L,f.inputAge(t+32))
        assertEquals(180_000L,f.inputAge(t+180_002))
        f.event(Event.ACTIVITY_RESUMED,"fixture.app","B",t+180_002,t+180_002)
        assertEquals(180_001L,f.inputAge(t+180_003))
    }
    fun testLockPauseAndWakeWithoutInputAreConservative() {
        val f = Foreground()
        f.screen(true)
        f.event(Event.ACTIVITY_RESUMED,"fixture.app","A",t,t)
        f.event(Event.USER_INTERACTION,"fixture.app",null,t+1,t+1)
        f.event(Event.KEYGUARD_SHOWN,null,null,t+2,t+2)
        assertNull(f.current())
        assertNull(f.inputAge(t+3))
        f.screen(true)
        assertNull(f.inputAge(t+4))
        f.event(Event.ACTIVITY_PAUSED,"fixture.app","A",t+5,t+5)
        assertNull(f.current())
    }
    fun testServerUrlRejectsCredentialsAndPlaintextExceptLoopback() {
        assertNull(Settings.normalizeOrigin("https://user:secret@example.test"))
        assertNull(Settings.normalizeOrigin("https://example.test/?key=secret"))
        assertNull(Settings.normalizeOrigin("http://example.test"))
        assertEquals("http://127.0.0.1:8000", Settings.normalizeOrigin("http://127.0.0.1:8000/"))
        assertNull(Settings.normalizeOrigin("https://example.test/base/"))
        assertNull(Settings.normalizeOrigin("https://example.test:65536"))
        assertEquals("https://example.test", Settings.normalizeOrigin("https://example.test/"))
    }
}
