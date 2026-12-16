import unittest

from urllib.error import HTTPError, URLError

from windows import retry_message
from windows_locale import arguments, language_for


class WindowsLocaleTests(unittest.TestCase):
    def test_explicit_flag_overrides_saved_and_system_preferences(self):
        table, help_requested = arguments(['--language', 'en', '--help'], {'ACTIVITY_LANGUAGE': 'zh-CN'}, lambda: 'zh-CN')
        self.assertTrue(help_requested)
        self.assertIn('Usage:', table['help'])
        self.assertEqual(language_for('system', lambda: 'zh-CN'), 'zh-CN')

    def test_environment_selection_and_follow_system(self):
        self.assertIn('用法', arguments([], {'ACTIVITY_LANGUAGE': 'zh-CN'}, lambda: 'en')[0]['help'])
        self.assertIn('Usage', arguments([], {}, lambda: 'en')[0]['help'])
        self.assertIn('用法', arguments(['--language=system'], {'ACTIVITY_LANGUAGE': 'en'}, lambda: 'zh-CN')[0]['help'])

    def test_invalid_locale_does_not_echo_user_arguments(self):
        with self.assertRaisesRegex(SystemExit, '请将 --language') as result:
            arguments(['--language=private-value'], {}, lambda: 'zh-CN')
        self.assertNotIn('private-value', str(result.exception))

    def test_http_retry_distinguishes_credentials_without_echoing_response_details(self):
        for language, id_text in [('en', 'device ID'), ('zh-CN', '设备标识')]:
            messages, _ = arguments(['--language', language], {})
            for status in [401, 503, 308]:
                with self.subTest(language=language, status=status):
                    error = HTTPError('https://private.example', status, 'private body', {}, None)
                    result = retry_message(messages, error)
                    error.close()
                    self.assertIn(f'HTTP {status}', result)
                    self.assertEqual(id_text in result, status == 401)
                    self.assertNotIn('private', result)
            self.assertIn('URLError', retry_message(messages, URLError('private address')))
            self.assertNotIn('private', retry_message(messages, URLError('private address')))
