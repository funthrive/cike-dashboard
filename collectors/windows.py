# Windows desktop collector using only Python's standard library.
# Reports the foreground executable basename and input idle duration (no titles, paths or coordinates).
import ctypes
from ctypes import wintypes
import json
import os
from pathlib import PureWindowsPath
import time
from urllib.parse import urlsplit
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
        return None, idle
    user.GetWindowThreadProcessId(window, ctypes.byref(pid))
    handle = kernel.OpenProcess(0x1000, False, pid)
    if not handle:
        return None, idle
    try:
        buf = ctypes.create_unicode_buffer(32768)
        length = wintypes.DWORD(len(buf))
        if kernel.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(length)):
            return PureWindowsPath(buf.value).name, idle
        return None, idle
    finally:
        kernel.CloseHandle(handle)

def main():
    if os.name != 'nt':
        raise SystemExit('This collector requires an interactive Windows desktop.')
    base = os.environ['ACTIVITY_URL'].rstrip('/')
    url = urlsplit(base)
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.query or url.fragment:
        raise SystemExit('ACTIVITY_URL must be the HTTPS dashboard origin.')
    if url.path:
        raise SystemExit('Use the domain root, without a URL path.')
    id_, key = os.environ['ACTIVITY_DEVICE_ID'], os.environ['ACTIVITY_DEVICE_KEY']
    name = os.getenv('ACTIVITY_DEVICE_NAME', 'Windows')
    if not id_ or not key:
        raise SystemExit('Set the device ID and key before starting.')
    opener = build_opener(NoRedirect())
    def post(route, data):
        req = Request(base + '/api/ingest/' + route, json.dumps(data).encode(), {
            'Content-Type': 'application/json', 'X-Device-Id': id_, 'X-Device-Key': key,
        })
        with opener.open(req, timeout=10) as response:
            if not json.load(response).get('ok'):
                raise RuntimeError('The server did not accept the report.')
    while True:
        try:
            app, idle = snapshot()
            ts = int(time.time() * 1000)
            post('heartbeat', {'type':'pc','name':name,'ts':ts,'lastInputMsAgo':idle,'screenOn': app is not None})
            if app and (idle is None or idle < 180_000):
                post('sample', {'type':'pc','name':name,'samples':[{'ts':ts,'app':app}]})
        except KeyboardInterrupt:
            return
        except (OSError, RuntimeError, ValueError) as error:
            print(f'Collector will retry ({type(error).__name__}).', flush=True)
        time.sleep(5)

if __name__ == '__main__':
    main()
