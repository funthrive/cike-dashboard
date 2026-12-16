"""Feed native Windows resource extraction with generated, unexecuted PE fixtures."""
import base64
import os
from pathlib import Path
import shutil
import struct
import sys
import tempfile
import unittest
import zlib


@unittest.skipUnless(os.name == 'nt', 'Requires native read-only Windows icon extraction')
class WindowsResourceFixtureTests(unittest.TestCase):
    def test_prefer_high_resolution_resource_but_never_invent_small_art(self):
        import ctypes as c
        from ctypes import wintypes as w
        from windows_icons import chunk, icon_for_foreground_path

        kernel=c.WinDLL('kernel32',use_last_error=True)
        begin=kernel.BeginUpdateResourceW
        begin.argtypes,begin.restype=[w.LPCWSTR,w.BOOL],w.HANDLE
        update=kernel.UpdateResourceW
        update.argtypes=[w.HANDLE,c.c_void_p,c.c_void_p,w.WORD,c.c_void_p,w.DWORD]
        update.restype=w.BOOL
        finish=kernel.EndUpdateResourceW
        finish.argtypes,finish.restype=[w.HANDLE,w.BOOL],w.BOOL

        with tempfile.TemporaryDirectory(prefix='cike-icon-resource-') as directory:
            for name,resources,expected in [
                ('high',[(16, (198,41,33)),(48,(201,83,78)),(128,(41,94,150))],(96,(41,94,150))),
                ('small',[(16,(40,155,110))],(16,(40,155,110))),
                ('none',[],None),
            ]:
                with self.subTest(name=name):
                    target=Path(directory)/f'{name}.fixture.exe'
                    shutil.copyfile(sys.executable,target)
                    handle=begin(str(target),True)
                    self.assertTrue(handle,c.get_last_error())
                    keep=False
                    try:
                        group=struct.pack('<HHH',0,1,len(resources))
                        def put(kind, ordinal, content):
                            raw=c.create_string_buffer(content)
                            self.assertTrue(update(handle,kind,ordinal,0,raw,len(content)),c.get_last_error())
                        for ordinal,(side,rgb) in enumerate(resources,1):
                            rgba=bytes((*rgb,255))
                            rows=(b'\x00'+rgba*side)*side
                            image=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',side,side,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(rows))+chunk(b'IEND',b'')
                            put(3,ordinal,image)
                            group+=struct.pack('<BBBBHHIH',side,side,0,0,1,32,len(image),ordinal)
                        if resources:
                            put(14,1,group)
                        keep=True
                    finally:
                        self.assertTrue(finish(handle,not keep),c.get_last_error())
                    encoded=icon_for_foreground_path(str(target))
                    if expected is None:
                        self.assertIsNone(encoded)
                        continue
                    self.assertIsNotNone(encoded)
                    side,rgb=expected
                    self.assertLessEqual(len(encoded),48*1024)
                    png=base64.b64decode(encoded,validate=True)
                    self.assertEqual(struct.unpack_from('>II',png,16),(side,side))
                    compressed=bytearray()
                    offset=8
                    while offset<len(png):
                        length,tag=struct.unpack_from('>I4s',png,offset)
                        if tag==b'IDAT':
                            compressed.extend(png[offset+8:offset+8+length])
                        offset+=length+12
                    decoded=zlib.decompress(compressed)
                    middle=(side//2)*(side*4+1)+1+(side//2)*4
                    self.assertEqual(tuple(decoded[middle:middle+4]),(*rgb,255))


if __name__=='__main__':
    unittest.main()
