# 此刻 Android 采集器（公开自托管版）

[**English**](README.en.md) · **中文**

[返回首页](../../README.md) · [登记设备](../../docs/self-hosting.md#接入设备)

支持 Android 8.0+。构建需要 JDK 17 和 Android SDK Platform 35（SDK 许可证由开发者自行接受）。在完整检出的源码仓库中进入 `collectors/android/`，配置 `ANDROID_HOME` 或用 Android Studio 选择你的 SDK，然后运行：

| 终端 | 只核验 Gradle | 构建本机调试 APK |
| --- | --- | --- |
| Windows PowerShell | `.\gradlew.bat --version` | `.\gradlew.bat :app:assembleDebug` |
| macOS/Linux | `./gradlew --version` | `./gradlew :app:assembleDebug` |

无需另外安装 Gradle。Wrapper 固定使用 Gradle 8.9，下载时会按 SHA-256 校验官方二进制 ZIP。如果本机还没有 Gradle 或构建依赖缓存，首次运行需要联网。若要先核验 Wrapper JAR，请与 [Gradle 官方校验值](https://gradle.org/release-checksums/)中 **8.9 的 Wrapper JAR** 对照。Windows 可用 `(Get-FileHash .\gradle\wrapper\gradle-wrapper.jar).Hash`；macOS/Linux 可用 `shasum -a 256 gradle/wrapper/gradle-wrapper.jar`（或 `sha256sum`）。这是构建引导文件的校验，不是 APK 或应用签名。

生成 `app/build/outputs/apk/debug/app-debug.apk`。Debug 由你的本机调试密钥签署；发布构建由你自行管理签名，不要把密钥放入仓库。应用包名为 `io.github.cike.collector`，不是私人采集器的覆盖更新，也不包含 APK 分发或自动更新功能。

1. 按[自托管文档](../../docs/self-hosting.md)配置服务端，在「设置 → 设备 → ＋ 添加设备」选择「手机 / 平板」并登记。密钥仅显示一次，不要复用电脑的设备凭据。把自己的 HTTPS 地址、设备标识和密钥填入应用。不要把密钥贴入日志、截图或 issue。密钥保存在应用私有存储且禁用备份。
2. 点「授权使用情况访问」，在 Android 系统设置允许该应用；然后返回点「保存并开始采集」。推荐允许通知，这样能看到采集正在运行并可从通知停止。应用不会读取通知内容。
3. 切换一个前台应用，等待约 30 秒。确认采集端显示最近上传成功，并在你自己的此刻网页验证。默认不发图标；若开启选项且服务器允许，只为已观察到、同批上报且未被排除的前台应用附带小 PNG。取不到真实图标时不发送，不读取或上传完整安装列表。
4. 点「停止采集」可停止；修改配置前请先停止。不会开机自动启动；后台运行和事件可见性取决于系统和设备设置。

应用默认跟随 Android 系统显示语言：中文系统用简体中文，其他系统用英语。底部「语言」可固定中英或恢复跟随系统；不会更改正在编辑的设备资料、上报方式或权限。正在采集的状态通知也会换成所选语言。

前台应用来自 Android UsageEvents。系统没有提供可读的应用名时，使用该前台应用的包名。活动推断只用可见前台应用的真实系统 `USER_INTERACTION` 事件与亮屏/解锁状态，不读取触摸坐标、文字、剪贴板或无障碍事件。切到某个 App 不等于输入；部分 Android 版本/应用不会提供足够的交互事件，缺失时不发送交互时间，不能当作系统全局空闲计时器。播放器持续播放、录制、远控归因尚不等同私人部署；也不含位置、步数、通知采集、远程诊断或私人更新。

上报经已有的鉴权 `/api/agent/config`、`/api/ingest/heartbeat` 和 `/api/ingest/sample` 接口；服务端隐身/排除策略生效，配置获取失败时不默认允许上报。服务器地址必须是根路径的 HTTPS origin；仅 Debug 构建为本机隔离夹具保留 HTTP localhost/127.0.0.1（例如模拟器 `adb reverse`）。

## 测试

在隔离模拟器运行 `./gradlew :app:connectedDebugAndroidTest`，可验证已安装应用的真实图标资源、PNG 编码与尺寸、合并重试、前台/锁屏/交互状态及服务器地址合法性。无需 Google Play 服务。
