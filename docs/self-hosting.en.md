# Self-hosting Cike

[中文](self-hosting.md) · [Project home](../README.en.md) · [Devices](#connect-a-device) · [Updates and backups](#updates-and-backups) · [Troubleshooting](#troubleshooting)

Start by getting the sign-in page to load. Then connect one device before setting up family sharing. A new instance contains no sample activity, accounts, or devices. Replace every occurrence of `moment.example.org` below with your own domain.

**Language.** The dashboard starts with the browser language (Chinese → Simplified Chinese, other languages → English). Choose Language on the sign-in page or in Account and appearance to save an override on this browser. This will not alter who can view data, upload anything, or change the dashboard’s current UTC+8 day boundary. To select the shell setup language independently, set `CIKE_LANGUAGE=en`, `CIKE_LANGUAGE=zh-CN`, or leave it unset to follow the system.

**Status note.** The owner can publish or remove a short note in Settings → Status. It stays visible until replaced or removed, subject to live-status access and private mode. Old entries are never assigned an invented publication time. The word of the day still changes at the dashboard day boundary and does not reuse an earlier note as a new cue.

## Install and configure

### 1. Clone and build

You need Git, Node.js 24 with `node:sqlite`, and npm. If you already have the source, run the three npm commands from the repository root.

```sh
git clone https://github.com/funthrive/cike-dashboard.git
cd cike-dashboard
npm --prefix server ci
npm --prefix web ci
npm --prefix web run build
```

The build should produce `web/dist/index.html`. The Node service serves both the website and API; you do not run a second web server for the frontend.

### 2. Set up HTTPS and Feishu sign-in

Reverse-proxy the **whole site at the root of a dedicated HTTPS origin** to `127.0.0.1:8787` on the same server. Do not expose the backend port. For example, with Caddy:

```caddy
moment.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

With Nginx, disable proxy buffering for server-sent events (SSE) and use a read timeout of at least 75 seconds.

Enable user sign-in in your own Feishu Open Platform app, authorize access to basic profile information for the signing-in user, then publish the app. Register `https://moment.example.org/auth/callback` as the callback. Check that the administrator and invited family members can access your app. An internal Feishu app may be restricted to members of an organization.

**The public source currently implements Feishu sign-in, not a generic identity-provider plug-in.** If people cannot use your Feishu app, do not expose an unauthenticated instance as a workaround. Weather is optional and independent of sign-in.

### 3. Generate configuration only on the first install

```sh
npm --prefix server run init-config
```

This creates `server/config.json` locally and generates a random session secret without printing it. If the file exists, the command stops without overwriting it. Edit these four settings and leave the generated settings in place:

| Setting | Value |
| --- | --- |
| `baseUrl` | `"https://moment.example.org"`, with no extra path, query, or callback suffix |
| `feishu.appId` | The ID of your Feishu app |
| `feishu.appSecret` | The secret of the same app. Keep it on the server. |
| `admins` | An array such as `["your-open-id"]`. Use the administrator's `open_id` from **that same app**, not their email, phone number, or `union_id`. |

`sessionSecret` signs browser sessions and is not a collector key. Leave `deviceKeys` empty if you intend to register devices from the website. Save valid UTF-8 JSON (no comments or trailing commas). Restrict reading of configuration, databases, and backups to the service account. Do not put them in Git, screenshots, or issues.

#### Find the first administrator's Open ID

1. In Feishu Open Platform, open [Get User Information](https://open.feishu.cn/document/server-docs/authentication-management/login-state-management/get). Use Feishu's [API Explorer](https://open.feishu.cn/document/tools-and-sdks/api-explorer-guide) with **the exact app you configured above**, not an example app or another tenant's app. Select `user_access_token` and authorize as the intended administrator. Call `GET /open-apis/authen/v1/user_info` to read your own sign-in identity. This does not require looking up other people or granting directory-wide access. If Explorer is unavailable for your app, use the [official website sign-in guide](https://open.feishu.cn/document/ukTMukTMukTM/uETOwYjLxkDM24SM5AjN?lang=zh-CN) to obtain a user token for that same app from its OAuth flow and call the same endpoint on your own server.
2. From the successful response, copy only `data.open_id` to `admins` in your local `server/config.json`. Do not copy a different app's ID, the browser's temporary authorization code, the token, or the full response. Do not print or share credentials.
3. Start the server and sign in again using that Feishu account. Confirm **Settings** opens. Try a signed-out window and confirm it cannot see settings or activity. If the sign-in shows a request to join, verify the app and account used to obtain the ID instead of opening access.


### 4. Start and verify the site

```sh
npm --prefix server start
```

Leave it running and open your HTTPS domain. A signed-out visitor should see the Feishu sign-in control, not device activity. After the administrator signs in, an empty dashboard is expected on a new installation. Use a service manager for persistent hosting.

## Optional guest status page

The public source edition defaults to private. The separate `/share` page is disabled unless the self-hosting operator explicitly sets `guestShare` in `server/config.json` and restarts the server:

- `"guestShare": { "mode": "off" }`: disabled (the same as omitting it).
- `"guestShare": { "mode": "public" }`: anyone with your domain can see the current coarse status at `https://moment.example.org/share`. Do not enable this if that status itself is private.
- Password mode: run `node server/guest-password.mjs` from the repository root in an interactive local terminal. Enter a unique passphrase of at least 12 UTF-8 bytes twice; it is not shown on screen. Under `guestShare`, paste the **generated JSON object** (mode and hash), not the password. Send the `/share` URL and passphrase separately, through channels you trust.

Guests only see Active, Idle, Away, or Status is not shared when stealth is on. They cannot see app or device names, original icons or attachments, posts, location, AI information, history, settings, or the Feishu dashboard. Feishu remains the separate sign-in path for administrators and approved family members; the guest view is not a replacement. Password submission is a same-origin HTTPS form, and the guest cookie is scoped to `/share` for up to two hours. Do not place a password in a URL. Reload the page to refresh the status. With JavaScript enabled, returning to a previously unfocused or hidden tab, or to a snapshot from browser history, checks the sharing policy once before revealing status. A tab left open in the foreground does not poll.

To revoke access, switch to `off` and restart. To rotate a password, generate a new hash, replace the whole `guestShare` object and restart; previous guest sessions are invalidated by restarting. Do not configure a reverse proxy or CDN to cache `/share` responses. The server limits password attempts; behind an untrusted reverse proxy visitors may share the same attempt limit. This cannot recall anything a visitor already saw or copied.


## Connect a device

Under Settings → Devices → My devices (设置 → 设备 → 我的设备), expand the Add device control, choose computer or phone/tablet, name it, and register it. **Use a different registration for each device. The key is shown once.** Transfer the server address, ID, and device key to that collector privately, then confirm you have saved them. A Feishu App Secret never goes into a collector.

### Windows

On a Windows computer with an interactive desktop, clone or download and extract the **entire repository** and install Python 3. The collector uses sibling modules in the `collectors` directory, so downloading only `windows.py` is not sufficient. The public repository provides source, not a prebuilt Windows installer or a Windows update channel. In PowerShell, from the repository root:

```powershell
$env:ACTIVITY_URL = Read-Host "Final HTTPS origin"
$env:ACTIVITY_DEVICE_ID = Read-Host "Device ID"
$secret = Read-Host "Device key" -AsSecureString
$env:ACTIVITY_DEVICE_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
$env:ACTIVITY_DEVICE_NAME = "My computer"
try { py -3 collectors/windows.py } finally {
    Remove-Item Env:ACTIVITY_DEVICE_KEY -ErrorAction SilentlyContinue
    $secret.Dispose()
}
```

If the `py` launcher is unavailable, use `python collectors/windows.py`. The prompt does not echo the key. Use the final HTTPS URL: this collector does not follow redirects. Switch apps and use the computer for a few seconds, then check the website. Press Ctrl+C to stop.

The script follows the Windows display language by default. Use `py -3 collectors/windows.py --language en` or `--language zh-CN` for one run, or put `ACTIVITY_LANGUAGE` into the launch environment to keep that preference. Set it to `system` to follow Windows again. This only changes the local messages, not the reports. `--help` does not require device credentials or a connection.

The [Windows collector](../collectors/windows.py) reports the foreground executable's **basename** and time since last input. It does not send full paths, window titles, screenshots, pointer coordinates, or keys pressed. By default it tries to read the current foreground application's icon from the local executable and sends it only to your instance. Set `$env:ACTIVITY_APP_ICONS = "0"` before starting to disable that. The dashboard falls back to an initial when an icon is unavailable.

### Android

Requires Android 8.0 or later. [Build the collector](../collectors/android/README.en.md), enter the device credentials, grant Usage Access, then save and start collection. Switch to another app and check the collector status and dashboard after about 30 seconds. Icons are off by default and can be enabled in the collector.

Neither built-in collector attributes background playback or remote control, and neither provides an automatic update channel. The Android collector exposes only foreground and some OS-reported interaction evidence; it does not collect location or notification content.

## Share with family

Family members sign in with their own Feishu accounts. The administrator reviews the request under Settings → Family → Family management (设置 → 家人 → 家人管理). Choose live and/or history access separately, save it, then preview the member's perspective. Approval alone does not turn on sharing. AI usage is granted per person; neither an AI usage collector nor real readings is included here.

Use Settings → Status → Share for today (设置 → 状态 → 今日分享) to post or withdraw a short message. Leaving it blank does not affect the daily word.

## Updates and backups

1. Stop the service. Privately back up `server/config.json` and the database configured by `dataFile` (default `server/data.db`), including any SQLite sidecars that remain. Keep the original session secret. Website-created device registrations live in the database.
2. With no local source modifications, run `git pull --ff-only`. Repeat the two `ci` commands and the web build. **Do not re-run the configuration initializer when updating.**
3. Restart and verify browser sign-in, fresh reports, and viewing scopes. Update collectors separately. An in-place Android update must use the original signing key.

## Troubleshooting

| Symptom | What to check first |
| --- | --- |
| The domain opens, but the homepage is a 404 | Confirm `web/dist/index.html` exists, then restart. Proxy the whole site, not only `/api/`. |
| The administrator does not see Settings after signing in | Check app availability, the callback address, and whether their `open_id` is from this exact app. |
| Windows says it will retry (`URLError`) | This does not necessarily mean the device key is wrong. Open the configured HTTPS address on the same computer. If you get a certificate warning, check the exact hostname, certificate expiry, and trusted chain. If the site opens normally, check connectivity and whether the Python runtime trusts the same certificate chain. Do not bypass verification. |
| Windows reports HTTP 30x | The collector does not follow redirects. Use the final HTTPS origin you control as `ACTIVITY_URL`. If it is already correct, configure the reverse proxy to pass `/api/ingest/` directly instead of redirecting to a login page or other host. |
| Status says “Awaiting data” | No device report has reached this instance yet. In Settings → Devices, check whether the device has ever connected. If the collector receives HTTP 401, check the final HTTPS address, device ID, and device key instead of waiting. If the key is lost, disable the old registration and create a new one for that device. |
| “Connected”, or activity appears with a letter instead of an icon | If the page is waiting for app data, switch to another app and wait for the collector’s next sample. If the app name already appears, the first report worked: a letter means the icon is unavailable or not enabled. |
| Activity appears but there is no weather | Neither bundled collector sends location. Weather needs a separate, approved location source and your own provider credentials. There is no default city. |

## Optional integrations

**Custom collectors.** Use JSON POSTs to your own instance with `X-Device-Id` and `X-Device-Key`. `/api/ingest/sample` accepts `type` (`pc` or `phone` for the supplied clients), `name`, and `samples` (entries contain `ts` and `app`). `/api/ingest/heartbeat` accepts `type`, `name`, `ts`, `lastInputMsAgo`, and `screenOn`. Timestamps are Unix milliseconds. Only collect data you are authorized to use, and consult the [ingest implementation](../server/src/ingest.js) for exact validation.

**Weather.** Providers are not contacted by default. With an approved location source, set the service's `CREDENTIALS_DIRECTORY` to its private credentials directory. Configure only the providers you need: `qweather` (JSON `host`, `key`), `amap` (JSON `key`, `testUntil` in Unix milliseconds; a time-limited fallback), or `openweather` (plain text key). A weather provider may receive the query location. Map tiles are not fetched by default; opening an external map link passes the location to that provider.

The current history cutoff uses **UTC+8**. Changing a label's language does not change timestamp storage, daily boundaries, or duration calculation.

## Tests and notices

Run `npm --prefix server test` and `npm --prefix web test`. On Windows, `py -3 -m unittest discover -s collectors` checks the collector helpers.

This snapshot declares no project license. Public source visibility does not itself grant reuse rights. Dependencies installed from the lockfiles retain their upstream licenses and notices. Leaflet (BSD-2-Clause) and React (MIT) are not vendored here. Optional provider terms and attribution still apply. This source includes no third-party app logos or personal imagery.
