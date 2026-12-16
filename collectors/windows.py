# Windows desktop collector using only Python's standard library.
# Reports the foreground executable basename and input idle duration, plus optional icon PNGs.
# Window titles, executable paths, and coordinates are never uploaded.
import ctypes
from ctypes import wintypes
import json
import os
import sys
from windows_locale import arguments
from pathlib import PureWindowsPath
import time
from urllib.parse import urlsplit
from urllib.error import HTTPError
from urllib.request import Request, HTTPRedirectHandler, build_opener

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

class LastInput(ctypes.Structure):
    _fields_ = [('cbSize', wintypes.UINT), ('dwTime', wintypes.DWORD)]

def snapshot():
    user, kernel = ctypes.WinDLL('user32'), ctypes.WinDLL('kernel32')
    user.GetForegroundWindow.restype = wintypes.HWND
    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    kernel.GetTickCount.restype = wintypes.DWORD
    info = LastInput()
    info.cbSize = ctypes.sizeof(info)
    idle = (kernel.GetTickCount() - info.dwTime) & 0xffffffff if user.GetLastInputInfo(ctypes.byref(info)) else None
    window, pid = user.GetForegroundWindow(), wintypes.DWORD()
    if not window:
        return None, idle, None
    user.GetWindowThreadProcessId(window, ctypes.byref(pid))
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return None, idle, None
    try:
        buf = ctypes.create_unicode_buffer(32768)
        length = wintypes.DWORD(len(buf))
        if kernel.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(length)):
            return PureWindowsPath(buf.value).name, idle, buf.value
        return None, idle, None
    finally:
        kernel.CloseHandle(handle)

class ForegroundIcons:
    """Fail closed for optional images without stopping ordinary activity reports."""

    def __init__(self, enabled, config, extract):
        self.enabled = enabled
        self.config = config
        self.extract = extract
        self.next_config = 0
        self.permitted = False
        self.blacklist = set()
        self.cooldowns = {}

    def icon(self, app, path, now):
        if not self.enabled or not path:
            return None
        if now >= self.next_config:
            self.next_config = now + 30
            self.permitted = False
            try:
                prefs = self.config()
                if isinstance(prefs, dict):
                    blocked = prefs.get('blacklist', [])
                    if not isinstance(blocked, list):
                        return None
                    self.blacklist = {raw.casefold() for raw in blocked if isinstance(raw, str)}
                    self.permitted = prefs.get('appIconsEnabled') is True and prefs.get('stealth') is not True
                    self.next_config = now + 60
            except (OSError, RuntimeError, ValueError):
                return None
        key = app.casefold()
        if not self.permitted or key in self.blacklist or self.cooldowns.get(key, 0) > now:
            return None
        # Long-running collectors have a bounded cache, even when seeing many apps.
        if len(self.cooldowns) >= 256:
            self.cooldowns = {k:v for k,v in self.cooldowns.items() if v > now}
            if len(self.cooldowns) >= 256:
                self.cooldowns.pop(next(iter(self.cooldowns)))
        self.cooldowns[key] = now + 300
        try:
            png = self.extract(path)
        except (OSError, ValueError, OverflowError):
            return None
        return {'app':app,'png':png} if png else None

    def acknowledge(self, icon, result, now):
        if icon and result.get('icons', 0) > 0:
            self.cooldowns[icon['app'].casefold()] = now + 7 * 86400


def sample(app, path, ts, now, device_name, images, post):
    payload = {'type':'pc','name':device_name,'samples':[{'ts':ts,'app':app}]}
    icon = images.icon(app, path, now)
    if icon:
        payload['icons'] = [icon]
    images.acknowledge(icon, post('sample', payload), now)


def retry_message(text, error):
    if isinstance(error, HTTPError):
        if error.code == 401:
            return text['credentials_rejected']
        return text['retry'].format(kind=f'HTTP {error.code}')
    return text['retry'].format(kind=type(error).__name__)


def main(argv=None):
    text, help_requested = arguments(sys.argv[1:] if argv is None else argv)
    if help_requested:
        print(text['help'])
        return
    if os.name != 'nt':
        raise SystemExit(text['windows'])
    base = os.getenv('ACTIVITY_URL', '').rstrip('/')
    url = urlsplit(base)
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise SystemExit(text['origin'])
    if url.path:
        raise SystemExit(text['root'])
    id_, key = os.getenv('ACTIVITY_DEVICE_ID'), os.getenv('ACTIVITY_DEVICE_KEY')
    name = os.getenv('ACTIVITY_DEVICE_NAME', 'Windows')
    if not id_ or not key:
        raise SystemExit(text['credentials'])
    opener = build_opener(NoRedirect())
    def fetch_config():
        req = Request(base + '/api/agent/config', headers={
            'X-Device-Id': id_, 'X-Device-Key': key, 'X-Device-Type': 'pc',
        })
        with opener.open(req, timeout=2) as response:
            return json.load(response)

    def post(route, data):
        req = Request(base + '/api/ingest/' + route, json.dumps(data).encode(), {
            'Content-Type': 'application/json', 'X-Device-Id': id_, 'X-Device-Key': key,
        })
        with opener.open(req, timeout=10) as response:
            result = json.load(response)
            if not result.get('ok'):
                raise RuntimeError(text['rejected'])
            return result

    enabled = os.getenv('ACTIVITY_APP_ICONS', '1').strip().lower() not in {'0', 'false', 'off', 'no'}
    extract = None
    if enabled:
        try:
            from windows_icons import icon_for_foreground_path
            extract = icon_for_foreground_path
        except (ImportError, OSError, AttributeError):
            enabled = False
    images = ForegroundIcons(enabled, fetch_config, extract)
    while True:
        try:
            app, idle, local_path = snapshot()
            ts = int(time.time() * 1000)
            post('heartbeat', {'type':'pc','name':name,'ts':ts,'lastInputMsAgo':idle,'screenOn': app is not None})
            if app and (idle is None or idle < 180_000):
                sample(app, local_path, ts, time.monotonic(), name, images, post)
        except KeyboardInterrupt:
            return
        except (OSError, RuntimeError, ValueError) as error:
            print(retry_message(text, error), flush=True)
        time.sleep(5)

if __name__ == '__main__':
    main()
