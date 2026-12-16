"""Select the collector's local display language; never put it in reports."""
import ctypes
import locale
import os

MESSAGES = {
    'en': {
        'help': 'Usage: python collectors/windows.py [--language system|en|zh-CN] [--help]\n'
                'Set ACTIVITY_URL, ACTIVITY_DEVICE_ID and ACTIVITY_DEVICE_KEY before starting.\n'
                'Set ACTIVITY_LANGUAGE in your launcher to keep a language preference.',
        'options': 'Use --language system, en or zh-CN. See --help.',
        'windows': 'This collector requires an interactive Windows desktop.',
        'origin': 'ACTIVITY_URL must be the HTTPS dashboard origin.',
        'root': 'Use the domain root, without a URL path.',
        'credentials': 'Set the device ID and key before starting.',
        'rejected': 'The server did not accept the report.',
        'credentials_rejected': 'HTTP 401: Check the dashboard address, device ID, and key. Retrying.',
        'retry': 'Collector will retry ({kind}).',
    },
    'zh-CN': {
        'help': '用法：python collectors/windows.py [--language system|en|zh-CN] [--help]\n'
                '运行前请设置 ACTIVITY_URL、ACTIVITY_DEVICE_ID 和 ACTIVITY_DEVICE_KEY。\n'
                '如需保留语言偏好，请在启动脚本或计划任务中设置 ACTIVITY_LANGUAGE。',
        'options': '请将 --language 设为 system、en 或 zh-CN；详情见 --help。',
        'windows': '采集端需要可交互的 Windows 桌面会话。',
        'origin': 'ACTIVITY_URL 必须是 HTTPS 仪表盘站点地址。',
        'root': '请填写域名根地址，不要包含路径。',
        'credentials': '启动前请设置设备标识与设备密钥。',
        'rejected': '服务端没有确认这次上报。',
        'credentials_rejected': 'HTTP 401：请核对仪表盘地址、设备标识与密钥。采集端将重试。',
        'retry': '采集端将重试（{kind}）。',
    },
}


def system_language():
    # Match Windows display language, not the collector or viewer's time zone.
    if os.name == 'nt':
        try:
            language_id = ctypes.windll.kernel32.GetUserDefaultUILanguage()
            return 'zh-CN' if language_id & 0x03ff == 0x04 else 'en'
        except (AttributeError, OSError):
            pass
    tag = (locale.getlocale()[0] or '').lower().replace('_', '-')
    return 'zh-CN' if tag == 'zh' or tag.startswith('zh-') else 'en'


def language_for(preference, system=system_language):
    return preference if preference in MESSAGES else system()


def arguments(argv, environment=os.environ, system=system_language):
    chosen = environment.get('ACTIVITY_LANGUAGE', 'system')
    rest, help_requested, bad = list(argv), False, False
    while rest:
        arg = rest.pop(0)
        if arg in ('-h', '--help'):
            help_requested = True
        elif arg == '--language' and rest:
            chosen = rest.pop(0)
        elif arg.startswith('--language='):
            chosen = arg.partition('=')[2]
        else:
            bad = True
    table = MESSAGES[language_for(chosen, system)]
    if bad or chosen not in ('en', 'zh-CN', 'system'):
        raise SystemExit(table['options'])
    return table, help_requested
