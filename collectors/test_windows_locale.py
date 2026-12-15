import unittest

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
