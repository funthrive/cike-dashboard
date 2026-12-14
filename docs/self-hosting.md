# 此刻 · Activity Dashboard
自托管个人活动面板。采集端上报使用情况，网页提供实时状态、历史、家人权限和每日单词/一句话。新安装是空的，不带演示数据、账户或密钥。

## 安装与配置
1. 在服务器装 Node.js 24 LTS（带 node:sqlite）和 npm。进入项目根目录：
```sh
npm --prefix server ci
npm --prefix web ci
npm --prefix web run build
```
2. 准备自己的 HTTPS 域名，使用根路径（例如 moment.example.org）。用 Caddy/Nginx 将整个域名原样反代到同机的 127.0.0.1:8787。无需开放后端端口。Caddy 配置示例：
```caddy
moment.example.org {
    reverse_proxy 127.0.0.1:8787
}
```
   若用 Nginx，请为 SSE 禁止代理缓冲，并将读取超时设为至少 75 秒。
3. 在自己的飞书开放平台创建应用、启用用户登录，授权读取当前登录用户基础信息并发布应用。把 OAuth 回调设为 https://moment.example.org/auth/callback。准备该应用自己的 App ID、App Secret 和管理员用户的 **应用内 open_id**，不是手机号/邮箱/union_id。可在开放平台用同一个应用获取该账号的 open_id；不要填其他应用的 open_id。应用需对要登录的用户可用。
4. 用以下命令生成两次不同的随机字符串，一个作 sessionSecret，另一个作设备密钥：
```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```
   创建 **server/config.json**，将所有尖括号占位符在本地替换。不要把文件提交进 Git。建议数据目录归服务用户私有；生产备份也应作为私有数据管理。
```json
{
  "port": 8787,
  "baseUrl": "https://moment.example.org",
  "sessionSecret": "<第一段随机字符串>",
  "feishu": { "appId": "<应用 ID>", "appSecret": "<应用 Secret>" },
  "admins": ["<该应用下的管理员 open_id>"],
  "dataFile": "data.db",
  "deviceKeys": {
    "home-pc": { "name": "家里电脑", "key": "<第二段随机字符串>" }
  }
}
```
5. 运行 **npm --prefix server start**。浏览器访问你的 HTTPS 域名，使用飞书登录。先看到空状态是正常的。先在飞书侧确认家人的账号能使用已发布的登录应用（企业自建应用可能受所在组织和可用范围限制），再请家人完成登录并申请加入。只有管理员在「设置 → 家人」审批且开启相应查看范围后，家人才能看到对应内容。开启前留意应用活动本身也可能属于隐私信息。「设置 → 今日分享」可发布或清空一句话，并选是否使用上下文选词。
6. Windows 用户可使用本仓库的基础采集端（Python 3、无需第三方包）。在自己的普通用户 PowerShell 里设置下列变量后运行：
```powershell
$env:ACTIVITY_URL = "https://moment.example.org"
$env:ACTIVITY_DEVICE_ID = "home-pc"
$env:ACTIVITY_DEVICE_KEY = "<第二段随机字符串>"
$env:ACTIVITY_DEVICE_NAME = "家里电脑"
py -3 collectors/windows.py
```
   直接填写最终的 HTTPS 地址，采集端不会跟随域名跳转。在交互式 Windows 桌面切换应用，几秒后查看网页。脚本只读取前台进程的文件名和距上次键鼠输入的时间，不上传路径、窗口标题、截图、坐标或按键。默认还会从当前前台程序的本机资源读取应用图标（优先用较清晰的资源），随采集只传给你配置的服务器，遵守隐身和排除名单。不需要图标可设置 `$env:ACTIVITY_APP_ICONS = "0"`，普通采集不受影响；无可读图标的程序显示首字。关闭终端即停止采集。这个基础采集端不识别媒体播放或远控来源，不含安装包/自动更新；不想把密钥留在 PowerShell 历史里，可在本地用 Read-Host -MaskInput（PowerShell 7.2+）输入。
7. Android 用户可[自行构建 Android 采集端](../collectors/android/README.md)，填写自己的最终 HTTPS 地址和设备凭据，授权使用情况访问后手动启动。图标可在 App 设置中启用。公开版本目前只采集前台和系统可观测的交互；不识别持续媒体播放、录制或远控归属，不读取通知与位置。
8. 其他平台可编写自己的采集器。POST 请求传 JSON，附带 X-Device-Id 与 X-Device-Key。/api/ingest/sample 接受 type（pc 或 android）、name 和 samples（元素含 ts、app）；/api/ingest/heartbeat 接受 type、name、ts、lastInputMsAgo、screenOn。时间用 Unix 毫秒。不要上传未经允许的数据。此公开源码版不分发已构建的 Android 安装包、第三方应用图标素材或原有的安装包更新渠道。

天气未配置时不发供应商请求。高德、和风或 OpenWeather 的集成只供有意开启的部署自行配置：由服务环境的 CREDENTIALS_DIRECTORY 指向仅服务用户可读的目录，使用同名文件 qweather（JSON：host、key）、amap（JSON：key、testUntil Unix 毫秒，用于限时备用）或 openweather（纯文本密钥）。开启真实天气前，应理解天气服务可能接收用于查询的位置信息。地图默认不请求任何瓦片；含位置的外部地图链接只有点击后才把位置交给供应商。项目不包含 AI 用量采集器或遥测快照。

## English quick start
1. Install Node.js 24 and npm. Run the two npm ci commands and the web build above.
2. Put an HTTPS reverse proxy in front of 127.0.0.1:8787. Serve this site at its own hostname root. Do not expose the upstream port.
3. Create your own Feishu login app and set its callback URL to /auth/callback on your hostname. Obtain the admin’s open_id for that same app. A family account must first be able to sign in to the published Feishu app; enterprise apps may restrict which organizations and users have access. After sign-in, the dashboard owner approves the request and grants viewing scopes separately.
4. Generate a unique session secret and device key; create your private server/config.json following the example above. Keep config, credentials, and SQLite backups private. Run npm --prefix server start and sign in.
5. To collect data, run collectors/windows.py with Python 3 on an interactive Windows desktop, using your final HTTPS origin, device ID and key. The collector does not follow redirects. App icons are extracted from the current foreground executable on the device and sent only to your instance. Set ACTIVITY_APP_ICONS=0 to disable icons without disabling activity tracking. See the JSON endpoints above for a custom collector. The dashboard has no bundled user data.
6. For Android, [build the self-hosted collector](../collectors/android/README.md), enter your final HTTPS endpoint and device credentials, and grant Usage Access before starting collection. Icon reporting is optional; activity uses observable foreground and interaction events, not continuous media playback or remote-control attribution.

Tests: **npm --prefix server test** and **npm --prefix web test**.

## Rights / 第三方声明
No project license is declared in this snapshot. Public source visibility does not itself grant reuse rights. npm dependencies are installed separately from the locked registry versions and retain the licenses, copyright notices and permissions distributed by their authors. Leaflet (BSD-2-Clause) and React (MIT) are not vendored here. Optional weather providers retain their own terms and attribution. No third-party app logos or personal imagery are bundled.
