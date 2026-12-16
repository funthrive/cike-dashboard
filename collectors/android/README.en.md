# Cike Android collector (public self-hosted edition)

[中文](README.md) · [Project home](../../README.en.md) · [Connect a device](../../docs/self-hosting.en.md#connect-a-device)

Requires Android 8.0 or later. For a build, install JDK 17 and Android SDK Platform 35. Accept the Android SDK licenses yourself. In a complete repository checkout, enter `collectors/android/`, set `ANDROID_HOME` or choose an SDK in Android Studio, then run:

| Shell | Check Gradle only | Build a local debug APK |
| --- | --- | --- |
| Windows PowerShell | `.\gradlew.bat --version` | `.\gradlew.bat :app:assembleDebug` |
| macOS/Linux | `./gradlew --version` | `./gradlew :app:assembleDebug` |

No system Gradle installation is needed. The Wrapper pins Gradle 8.9 and checks the official binary ZIP's SHA-256 on download. The first run needs network access if Gradle or build dependencies are not already cached. To check the bootstrap JAR before running it, compare its SHA-256 against the **Wrapper JAR** for version **8.9** on [Gradle's official checksums page](https://gradle.org/release-checksums/). On Windows use `(Get-FileHash .\gradle\wrapper\gradle-wrapper.jar).Hash`; on macOS/Linux use `shasum -a 256 gradle/wrapper/gradle-wrapper.jar` (or `sha256sum`). This checks the Gradle bootstrap, not your app signing key or an APK.

The result is `app/build/outputs/apk/debug/app-debug.apk`. Debug uses your local debugging key. Manage your own release signatures and keep the key out of Git. The package ID is `io.github.cike.collector`. It is not an in-place upgrade for the private collector and does not include a package distribution or automatic update channel.

1. Follow the [self-hosting guide](../../docs/self-hosting.en.md). In Settings → Devices → Add device (设置 → 设备 → ＋ 添加设备), register a phone or tablet. The key is shown once; do not reuse a computer's credentials. Enter your own HTTPS URL, device ID, and key in the collector. Do not include the key in logs, screenshots, or issues. The app stores it privately and disables backup.
2. Open Android's Usage Access settings from the collector and grant access to it. Return, save, and start collection. Allowing its status notification lets you see that collection is running and stop it from the notification. Cike does not read notification contents.
3. Switch to a foreground app and wait about 30 seconds. Check the latest upload in the collector and on your own site. Icon uploads are off by default. If enabled and permitted by your server, it attaches a small PNG only for an observed, allowed app in the same batch. It skips unavailable icons and does not read or upload the entire installed app list.
4. Stop collection before changing configuration. It does not start automatically at boot. Background behavior and event availability depend on the Android version, apps, and device settings.

The app follows Android’s preferred language: Chinese uses Simplified Chinese, and other languages use English. Choose Language at the bottom to override it or follow the system again. This updates the screen and the running status notification only, without changing reports, permission grants, or unsaved device settings.

Foreground apps come from Android UsageEvents. If Android does not provide a readable app label, the collector uses that foreground app's package name. Interaction requires an OS-reported `USER_INTERACTION` for the foreground app with the screen on and unlocked. It does not read touch coordinates, entered text, the clipboard, or accessibility events. Opening an app does not prove input. Some devices or apps provide little interaction evidence; missing evidence is not a device-wide idle timer. The public build does not match the private service's media or remote-control attribution and does not collect location, steps, notifications, or remote diagnostics.

Reports use the existing authenticated `/api/agent/config`, `/api/ingest/heartbeat`, and `/api/ingest/sample` routes. Server-side exclusions and stealth still apply; if policies cannot be fetched, the collector does not assume reporting is allowed. Use an HTTPS root origin. Debug additionally permits HTTP localhost or 127.0.0.1 for isolated development fixtures such as `adb reverse` on an emulator.

## Tests

With an isolated emulator, `./gradlew :app:connectedDebugAndroidTest` tests actual Android icon resources, PNG bounds and encoding, merge/retry handling, foreground/lock/input transitions, and origin validation. Google Play Services are not required.
