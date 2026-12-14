"""Read a Windows foreground executable's icon as resource data, never run it."""
import base64
import ctypes as c
from ctypes import wintypes as w
from pathlib import Path
import struct
import zlib

H, P, U, I = w.HANDLE, c.c_void_p, w.UINT, c.c_int
kernel, gdi, user = c.WinDLL('kernel32'), c.WinDLL('gdi32'), c.WinDLL('user32')
callback_type = c.WINFUNCTYPE(w.BOOL, H, P, P, c.c_ssize_t)


def bind(lib, name, result, *args):
    f = getattr(lib, name)
    f.restype, f.argtypes = result, args
    return f


load = bind(kernel, 'LoadLibraryExW', H, w.LPCWSTR, H, w.DWORD)
drive_type = bind(kernel, 'GetDriveTypeW', w.UINT, w.LPCWSTR)
unload = bind(kernel, 'FreeLibrary', w.BOOL, H)
enumerate_resources = bind(kernel, 'EnumResourceNamesW', w.BOOL, H, P, callback_type, c.c_ssize_t)
find = bind(kernel, 'FindResourceW', H, H, P, P)
resource_size = bind(kernel, 'SizeofResource', w.DWORD, H, H)
load_resource = bind(kernel, 'LoadResource', H, H, H)
lock_resource = bind(kernel, 'LockResource', P, H)
make_icon = bind(user, 'CreateIconFromResourceEx', H, P, w.DWORD, w.BOOL, w.DWORD, I, I, U)
destroy = bind(user, 'DestroyIcon', w.BOOL, H)
create_dc = bind(gdi, 'CreateCompatibleDC', H, H)
create_bitmap = bind(gdi, 'CreateDIBSection', H, H, P, U, c.POINTER(P), H, w.DWORD)
select = bind(gdi, 'SelectObject', H, H, H)
draw = bind(user, 'DrawIconEx', w.BOOL, H, I, I, H, I, I, U, H, U)
delete_dc = bind(gdi, 'DeleteDC', w.BOOL, H)
delete_object = bind(gdi, 'DeleteObject', w.BOOL, H)
flush = bind(gdi, 'GdiFlush', w.BOOL)


def chunk(tag, data):
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))


def encode(bgra, size, white=None):
    has_alpha = any(bgra[3::4])
    rows = bytearray()
    visible = False
    for y in range(size):
        rows.append(0)
        for x in range(size):
            i = 4 * (y * size + x)
            b, g, r, a = bgra[i:i + 4]
            if not has_alpha:
                # Classic mask-based icons may be entirely black and still visible.
                a = 255 - max(0, *(white[i + j] - bgra[i + j] for j in range(3)))
            if 0 < a < 255:
                r, g, b = (min(255, (v * 255 + a // 2) // a) for v in (r, g, b))
            visible |= a > 0
            rows.extend((r, g, b, a))
    if not visible:
        return None
    payload = base64.b64encode(
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
        + chunk(b'IDAT', zlib.compress(rows, 6))
        + chunk(b'IEND', b'')
    )
    return payload.decode('ascii') if len(payload) <= 48 * 1024 else None


def render(icon, size):
    dc = bitmap = old = None
    try:
        header = struct.pack('<IiiHHIIiiII', 40, size, -size, 1, 32, 0, 0, 0, 0, 0, 0)
        bits = P()
        dc = create_dc(None)
        if not dc:
            return None
        bitmap = create_bitmap(dc, header, 0, c.byref(bits), None, 0)
        if not bitmap or not bits:
            return None
        old = select(dc, bitmap)
        if not old or old == P(-1).value:
            old = None
            return None
        count = size * size * 4
        c.memset(bits, 0, count)
        if not draw(dc, 0, 0, icon, size, size, 0, None, 3):
            return None
        flush()
        bgra = c.string_at(bits, count)
        if any(bgra[3::4]):
            return encode(bgra, size)
        c.memmove(bits, b'\xff\xff\xff\x00' * (size * size), count)
        if not draw(dc, 0, 0, icon, size, size, 0, None, 3):
            return None
        flush()
        return encode(bgra, size, c.string_at(bits, count))
    finally:
        if old and dc:
            select(dc, old)
        if bitmap:
            delete_object(bitmap)
        if dc:
            delete_dc(dc)


def resource(module, name, kind, cap):
    ref = find(module, name, kind)
    if not ref:
        return None
    size = resource_size(module, ref)
    if not 0 < size <= cap:
        return None
    value = load_resource(module, ref)
    pointer = lock_resource(value) if value else None
    return c.string_at(pointer, size) if pointer else None


def group_entries(blob):
    if not blob or len(blob) < 6:
        return []
    reserved, kind, count = struct.unpack_from('<HHH', blob)
    if reserved or kind != 1 or not 0 < count <= 128 or len(blob) < 6 + count * 14:
        return []
    entries = []
    for i in range(count):
        width, height, _, _, _, bpp, _, ordinal = struct.unpack_from('<BBBBHHIH', blob, 6 + i * 14)
        side = width or 256
        if side == (height or 256) and side >= 16 and ordinal:
            entries.append((side, bpp, ordinal))
    # Prefer a genuine 96px or nearest larger source; use a smaller native
    # image only when the application has no larger resource.
    return sorted(entries, key=lambda row: (row[0] < 96, abs(row[0] - 96), -row[1]))


def icon_for_foreground_path(path):
    file = Path(path)
    if not file.is_absolute() or file.drive.startswith('\\\\') or file.suffix.lower() != '.exe':
        return None
    if drive_type(file.anchor) != 3:  # DRIVE_FIXED; skip mapped network and removable drives.
        return None
    # Resource data only; do not map the executable as runnable or resolve its imports.
    module = load(str(file), None, 0x00000002 | 0x00000020)
    if not module:
        return None
    try:
        groups = []

        @callback_type
        def collect(handle, kind, name, parameter):
            group = group_entries(resource(handle, name, 14, 4096))
            if group:
                groups.append(group)
            return not groups

        enumerate_resources(module, 14, collect, 0)
        for native, _, ordinal in (groups[0] if groups else []):
            encoded = resource(module, ordinal, 3, 1024 * 1024)
            if not encoded:
                continue
            pixels = c.create_string_buffer(encoded)
            icon = make_icon(pixels, len(encoded), True, 0x00030000, native, native, 0)
            if not icon:
                continue
            try:
                base = min(native, 96)
                for target in dict.fromkeys((base, min(base, 72), min(base, 48))):
                    result = render(icon, target)
                    if result:
                        return result
            finally:
                destroy(icon)
    finally:
        unload(module)
    return None
