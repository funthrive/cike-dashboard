# 此刻 · 自托管指南

[**English full guide**](self-hosting.en.md) · **中文**

[项目首页](../README.md) · [接入设备](#接入设备) · [更新和备份](#更新和备份) · [常见问题](#常见问题) · [English](#english-quick-start)

先让网页显示「使用飞书登录」，再接入一台设备，最后决定向谁分享。新安装没有演示活动、账号或设备。下面的 `moment.example.org` 都要换成你自己的域名。

**语言。** 网页默认跟随浏览器首选语言，中文显示简体，其他语言显示英语。可在登录页或「账户与外观」保存偏好，只作用于当前浏览器，不会改变查看范围、触发上报或改动现有 UTC+8 统计日。终端安装输出可单独设置 `CIKE_LANGUAGE=en` 或 `CIKE_LANGUAGE=zh-CN`；不设时跟随系统。

**状态分享。** 主人在「设置 → 状态」发布或撤下自己的短文。短文在替换或撤下前一直显示，同时受实时权限和隐身控制；已有的旧记录不补造发布时间。每日单词仍按统计日更新，不重复使用过去的短文作为新线索。

## 安装与配置

### 1. 下载并构建

需要 Git、Node.js 24（含 `node:sqlite`）和 npm。已下载源码的读者直接从仓库根目录运行后三条命令。

```sh
git clone https://github.com/funthrive/cike-dashboard.git
cd cike-dashboard
npm --prefix server ci
npm --prefix web ci
npm --prefix web run build
```

构建完成后应有 `web/dist/index.html`。网页由同一个 Node 服务提供，不需要再启动另一个网页服务器。

### 2. 准备域名和飞书登录

把独立 HTTPS 域名的**整个根路径**反向代理到同机的 `127.0.0.1:8787`，不要把后端端口开放到公网。Caddy 示例：

```caddy
moment.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

用 Nginx 时，请为实时推送（SSE）关闭代理缓冲，读取超时至少 75 秒。

在自己的飞书开放平台应用中启用用户登录，授权读取当前登录用户的基础信息并发布应用。回调地址填 `https://moment.example.org/auth/callback`。确认管理员能使用这个应用；家人也要在应用可用范围内，企业自建应用可能受组织限制。

### 3. 只在首次安装时生成配置

```sh
npm --prefix server run init-config
```

这会在本机创建 `server/config.json`，随机生成会话密钥，不把密钥打印到终端。文件已存在时会停止，**不会覆盖**。用文本编辑器填写以下四项，保留其他字段：

| 字段 | 怎么填 |
| --- | --- |
| `baseUrl` | `"https://moment.example.org"`，不加路径、参数或回调后缀 |
| `feishu.appId` | 自己的飞书应用 ID |
| `feishu.appSecret` | 同一应用的 App Secret，只保存在服务器上 |
| `admins` | 把 `[]` 改成 `["你的 open_id"]`。必须是管理员在**同一应用**里的 open_id，不能用手机号、邮箱或 union_id |

`sessionSecret` 用于登录会话，不是设备密钥。`deviceKeys` 可以保持 `{}`，后面在网页上登记设备。配置用 UTF-8 保存为合法 JSON，不要加注释或尾逗号。把配置、数据库和备份限制为仅服务账号可读，不要贴到截图、issue 或 Git 里。

#### 获取首位管理员的 Open ID

1. 打开飞书开放平台的[获取登录用户信息](https://open.feishu.cn/document/server-docs/authentication-management/login-state-management/get)，按[API 调试台指南](https://open.feishu.cn/document/tools-and-sdks/api-explorer-guide)绑定**上面配置的同一个应用**，不要用示例应用或其他租户的应用。选择 `user_access_token`，由将担任管理员的飞书账号本人授权，调用 `GET /open-apis/authen/v1/user_info` 读取自己的登录身份。无需查其他人或开通全员通讯录。若这个应用不能用调试台，按[飞书官方网页免登指南](https://open.feishu.cn/document/ukTMukTMukTM/uETOwYjLxkDM24SM5AjN?lang=zh-CN)走同一应用的 OAuth 流程，在自己的服务端获取用户凭证并调用同一接口。
2. 从成功响应中只复制 `data.open_id` 到本机 `server/config.json` 的 `admins`。不要填别的应用里的 ID、浏览器中的临时授权码、访问凭证或整个响应，也不要打印或转发凭证。
3. 启动服务后用该飞书账号重新登录，确认能打开「设置」。再用未登录窗口确认看不到设置和活动。若看到申请加入提示，核对取 ID 时用的应用和账号，不要为了跳过这一步而开放访问。


### 4. 启动并确认网页

```sh
npm --prefix server start
```

保持服务运行，打开你的 HTTPS 域名。未登录时应看到「使用飞书登录」，不应看到设备活动。管理员登录后还没有设备记录是正常的。长期运行时请由自己的服务管理器托管这个进程。

## 可选的访客状态页

公开源码版默认私有。部署者须主动在本机 `server/config.json` 中配置 `guestShare` 并重启，才会开启独立的 `/share` 页面：

- `"guestShare": { "mode": "off" }`：关闭，与不配置一样。
- `"guestShare": { "mode": "public" }`：任何知道域名的人都能在 `https://moment.example.org/share` 看见粗粒度的当前状态。状态本身不宜公开时不要开启。
- 密码模式：在仓库根目录的本机交互终端运行 `node server/guest-password.mjs`。输入两次独立的访客密码，至少 12 个 UTF-8 字节，终端不会回显。把输出的 **JSON 对象**（模式和哈希）填到 `guestShare`，不要把明文密码填入配置。通过可信渠道分开传递 `/share` 链接和密码。

访客只会看到「正在使用」「暂时空闲」「当前不在」，或者隐身时的「当前未分享状态」。访客不能查看应用名、设备名、原始图标或附件、分享文字、定位、AI 信息、历史、设置或飞书登录后的页面。管理员和获批家人继续从独立的飞书入口登录。密码通过同源 HTTPS 表单提交；Cookie 仅用于 `/share`，最长两小时。不要把密码加到链接里。刷新页面可查看最新状态。启用 JavaScript 时，返回先前失去焦点或隐藏的标签页，或从历史快照恢复时，会先隐藏旧状态，再让服务器核对一次分享策略。一直停留在前台时不会轮询。

要撤销访问，改为 `off` 后重启；要换密码，生成新哈希、替换整个 `guestShare` 对象再重启。重启会让之前的访客会话失效。不要让反向代理或 CDN 缓存 `/share`。密码尝试次数受限；反向代理未配置为可信入口时，其访客可能共享次数限制。已经被人看到或复制的信息无法撤回。


## 接入设备

在「设置 → 设备 → 我的设备」展开「＋ 添加设备」，选择「电脑」或「手机 / 平板」，填写名称并点击「登记设备」。**每台设备单独登记，密钥仅显示这一次。** 将服务器地址、设备标识、设备密钥填入对应采集端，再点「我已保存」。不要把飞书 App Secret 填入采集端。

### Windows

在有交互式桌面的 Windows 电脑上克隆或下载并解压**整个源码仓库**，安装 Python 3，无需第三方包。采集脚本依赖 `collectors` 目录下的同级模块，单独下载 `windows.py` 无法运行。公开仓库提供的是源码，不提供预构建 Windows 安装包或 Windows 自动更新渠道。打开 PowerShell，进入仓库根目录，运行：

```powershell
$env:ACTIVITY_URL = Read-Host "最终 HTTPS 地址"
$env:ACTIVITY_DEVICE_ID = Read-Host "设备标识"
$secret = Read-Host "设备密钥" -AsSecureString
$env:ACTIVITY_DEVICE_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
$env:ACTIVITY_DEVICE_NAME = "我的电脑"
try { py -3 collectors/windows.py } finally {
    Remove-Item Env:ACTIVITY_DEVICE_KEY -ErrorAction SilentlyContinue
    $secret.Dispose()
}
```

如果没有 `py` 启动器，用 `python collectors/windows.py` 替换上面的运行命令。输入密钥时不会显示明文。使用最终地址，脚本不跟随重定向。切换一个应用并操作几秒，再查看网页；按 Ctrl+C 停止。

脚本默认跟随 Windows 显示语言。单次指定可用 `py -3 collectors/windows.py --language zh-CN` 或 `--language en`；写入启动脚本或计划任务环境的 `ACTIVITY_LANGUAGE` 可保留偏好。设为 `system` 恢复跟随系统，这不改变设备上报。用 `--help` 查看本地帮助，无需设备凭据或连接。

[Windows 脚本](../collectors/windows.py)上报前台程序文件名和距上次输入的时长，不上传路径、标题、截图、坐标或按键。默认从当前前台程序的本机资源提取图标，只发给你的服务器；可以在启动前设置 `$env:ACTIVITY_APP_ICONS = "0"` 关闭图标上报。无可读图标时网页显示首字。

### Android

需要 Android 8.0+。按 [Android 构建与安装说明](../collectors/android/README.md)自行构建采集器。填写设备凭据，授权使用情况访问，返回点「保存并开始采集」。切换一个应用，约 30 秒后检查上传状态和网页。默认不发图标，可在 App 内开启。

两种采集端都不识别持续媒体播放或远控归属，不提供自动更新。Android 版只使用系统可观测的前台与交互信息，不采集位置或通知内容。

## 给家人开放

家人用自己的飞书账号登录后，管理员到「设置 → 家人 → 家人管理」审批申请。在「家人查看范围」检查实时状态和历史，保存后可用「预览视角」确认对方实际能看什么。审批和可见范围是两件事。AI 用量按人授权；仓库不附 AI 用量采集器或真实数据。

「设置 → 状态 → 今日分享」可以发布或撤下一句话。留空不会影响每日单词。

## 更新和备份

1. 停止服务，私下备份 `server/config.json` 和 `dataFile` 指向的数据库（默认 `server/data.db`），包括仍存在的 SQLite 伴随文件。保留原会话密钥；网页登记的设备信息在数据库中。
2. 在无本地源码改动的 Git 检出中运行 `git pull --ff-only`，重新执行上面的两条 `ci` 和一条 `build`。**更新不需要运行 `init-config`。**
3. 重启服务，再检查登录、设备上报和家人实际可见范围。采集器独立更新；Android 覆盖安装需要原签名。

## 常见问题

| 现象 | 先检查 |
| --- | --- |
| 域名能打开但首页 404 | 确认 `web/dist/index.html` 已生成，再重启服务。代理应转发整站，不只是 `/api/`。 |
| 登录后没有管理员设置 | 核对应用的可用范围、回调地址，以及 `admins` 中的 open_id 是不是来自同一应用。 |
| Windows 采集端显示将重试（`URLError`） | 这不一定是设备密钥错误。先在同一台电脑打开所填的 HTTPS 地址。如果有证书警告，核对实际域名、证书有效期和信任链；如果网页正常，再查连接是否可达，以及该 Python 环境是否也信任此证书链。不要关闭证书校验。 |
| Windows 采集端显示 HTTP 30x | 采集端不会跟随跳转。将 `ACTIVITY_URL` 设为你控制的最终 HTTPS 站点根地址。若已经正确，请让反向代理直接转发 `/api/ingest/`，不要跳到登录页或其他域名。 |
| 首页显示「等待设备上报」 | 还没有收到设备的数据。先在「设置 → 设备」查看设备有没有连接过。采集端收到 HTTP 401 时，核对最终 HTTPS 地址、设备标识和设备密钥，不用继续等。丢失密钥时停用旧登记，再为这台设备重新登记。 |
| 首页显示「设备已连接」，或应用只显示首字 | 如果页面正在等应用上报，请切换到另一应用，等采集端发下一条记录。已经看到应用名就说明首条记录已到达；只显示首字表示图标暂不可用或未开启。 |
| 已有活动但没有天气 | 两个内置采集端都不提供位置。天气需要独立的位置来源和供应商凭据，不会自动选一个默认城市。 |

## 可选集成

**自定义采集端。** 向自己的服务发送 JSON POST，附上 `X-Device-Id` 和 `X-Device-Key`。`/api/ingest/sample` 接受 `type`（内置采集端使用 `pc` 或 `phone`）、`name`、`samples`（元素含 `ts` 和 `app`）；`/api/ingest/heartbeat` 接受 `type`、`name`、`ts`、`lastInputMsAgo`、`screenOn`。时间戳用 Unix 毫秒。仅采集已授权的数据，参考[服务端接收逻辑](../server/src/ingest.js)。

**天气。** 默认不请求供应商。若有获准使用的位置来源，把服务环境变量 `CREDENTIALS_DIRECTORY` 指向服务账号的私有目录。按需配置文件 `qweather`（JSON：`host`、`key`）、`amap`（JSON：`key`、`testUntil`，Unix 毫秒，限时备用）或 `openweather`（纯文本密钥）。天气服务可能接收查询位置。地图默认不加载外部瓦片，点击外部地图链接时才把位置交给地图供应商。

## English quick start

1. Install Git, Node.js 24 and npm. Clone the project and run the [install and build commands](#1-下载并构建). Serve a dedicated HTTPS origin through a reverse proxy to `127.0.0.1:8787`. Forward the whole site; disable buffering for SSE.
2. Publish your own Feishu login app with a callback at `https://your-host/auth/callback`. Ensure everyone who needs to sign in has access to that app.
3. From the repository root run `npm --prefix server run init-config` **once**. In the generated private `server/config.json` set `baseUrl`, `feishu.appId`, `feishu.appSecret` and `admins` (an array of admin open_ids from this exact app). Keep the generated session secret; do not use it on devices. Existing config is never overwritten.
4. Run `npm --prefix server start`. Open your domain and sign in. No activity is bundled. Under Settings → Devices (设置 → 设备) create one registration per device. Save its ID and one-time key privately.
5. Run the [Windows PowerShell commands](#windows) with Python 3, or [build the Android collector](../collectors/android/README.md) and grant Usage Access. Use the final HTTPS origin. Windows icons are on by default; Android icons are optional. Neither collector attributes media playback or remote control.
6. Approve family requests and grant viewing scopes separately. Before updating, stop the service and privately back up config and SQLite files. Pull the changes, reinstall, rebuild and restart without reinitializing.

Tests: `npm --prefix server test` and `npm --prefix web test`. On Windows, run `py -3 -m unittest discover -s collectors` for collector checks.

## Rights / 第三方声明

No project license is declared in this snapshot. Public source visibility does not itself grant reuse rights. npm dependencies are installed separately from the locked registry versions and retain the licenses, copyright notices and permissions distributed by their authors. Leaflet (BSD-2-Clause) and React (MIT) are not vendored here. Optional weather providers retain their own terms and attribution. No third-party app logos or personal imagery are bundled.
