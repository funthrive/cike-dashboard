import json
import os
import unittest
from pathlib import Path
import base64
import struct

from windows import ForegroundIcons, sample


class ForegroundPolicyTests(unittest.TestCase):
    def capture(self, prefs, *, enabled=True, source=lambda path: 'sample-png-contents'):
        def config():
            if prefs is None:
                raise OSError('Network offline')
            return prefs
        policy = ForegroundIcons(enabled, config, source)
        sent = []

        def post(route, data):
            sent.append((route, data))
            return {'ok': True, 'icons': len(data.get('icons', []))}

        return policy, sent, post

    def test_only_the_observed_app_and_png_leave_the_collector(self):
        calls = []
        local_path = r'C:\Private folder\App.exe'
        policy, sent, post = self.capture(
            {'appIconsEnabled': True},
            source=lambda path: calls.append(path) or 'example',
        )
        sample('App.exe', local_path, 2000, 5, 'test', policy, post)
        sample('App.exe', local_path, 2050, 8, 'test', policy, post)
        self.assertEqual(calls, [local_path])
        self.assertEqual(sent[0][0], 'sample')
        self.assertEqual(sent[0][1]['icons'], [{'app': 'App.exe', 'png': 'example'}])
        self.assertEqual(sent[1][1]['samples'], [{'app': 'App.exe', 'ts': 2050}])
        self.assertNotIn('icons', sent[1][1])
        self.assertNotIn('Private folder', json.dumps(sent))

    def test_disabled_stealth_blacklist_and_config_failure_do_not_stop_samples(self):
        options = [
            ({'appIconsEnabled': True}, False),
            ({'appIconsEnabled': True, 'stealth': True}, True),
            ({'appIconsEnabled': True, 'blacklist': ['app.EXE']}, True),
            ({'appIconsEnabled': True, 'blacklist': True}, True),
            (None, True),
        ]
        for prefs, enabled in options:
            with self.subTest(prefs=prefs, enabled=enabled):
                policy, sent, post = self.capture(prefs, enabled=enabled, source=self.fail)
                sample('App.exe', r'C:\App.exe', 1000, 10, 'test', policy, post)
                self.assertEqual(sent[0][1]['samples'], [{'app': 'App.exe', 'ts': 1000}])
                self.assertNotIn('icons', sent[0][1])

    def test_recheck_policy_after_cache_expires(self):
        state = {'appIconsEnabled': True}
        policy, sent, post = self.capture(state)
        sample('App.exe', r'C:\App.exe', 50, 1, 'test', policy, post)
        state['stealth'] = True
        sample('New.exe', r'C:\New.exe', 100, 62, 'test', policy, post)
        self.assertIn('icons', sent[0][1])
        self.assertNotIn('icons', sent[1][1])

    def test_extraction_error_never_drops_the_sample(self):
        def faulty(_):
            raise ValueError('Invalid icon')
        policy, sent, post = self.capture({'appIconsEnabled': True}, source=faulty)
        sample('App.exe', r'C:\App.exe', 7000, 3, 'test', policy, post)
        self.assertEqual(sent[0][1]['samples'][0]['ts'], 7000)

    @unittest.skipUnless(os.name == 'nt', 'Native resource test only runs on Windows')
    def test_mapped_network_drive_does_not_open_the_executable(self):
        import windows_icons
        from unittest.mock import patch
        with patch.object(windows_icons, 'drive_type', return_value=4), patch.object(windows_icons, 'load') as opener:
            self.assertIsNone(windows_icons.icon_for_foreground_path(r'Z:\some.exe'))
            opener.assert_not_called()

    @unittest.skipUnless(os.name == 'nt', 'Native resource test only runs on Windows')
    def test_native_explorer_resource_produces_a_png_without_running_it(self):
        from windows_icons import icon_for_foreground_path
        fixture = Path(os.environ['WINDIR']) / 'explorer.exe'
        icon = icon_for_foreground_path(fixture)
        self.assertIsNotNone(icon)
        content = base64.b64decode(icon, validate=True)
        self.assertTrue(content.startswith(b'\x89PNG\r\n\x1a\n'))
        self.assertLessEqual(len(icon), 48 * 1024)
        width, height = struct.unpack_from('>II', content, 16)
        self.assertEqual(width, height)
        self.assertTrue(16 <= width <= 96)


if __name__ == '__main__':
    unittest.main()
