import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appKey } from './apps.js';
import { db, getSettings } from './db.js';
import { isBlacklisted, stealthActive } from './util.js';

// Icons are optional. Never accept executable paths or enumerate installed apps.
// Device uploads are tied to a known foreground sample, not a device inventory.
const signature = Buffer.from('89504e470d0a1a0a', 'hex');
function decode(png) {
  if (typeof png !== 'string' || png.length > 48 * 1024 || !/^[A-Za-z0-9+/]+=*$/.test(png)) return;
  const bytes = Buffer.from(png, 'base64');
  if (
    bytes.length < 50 ||
    !bytes.subarray(0, 8).equals(signature) ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.toString('ascii', bytes.length - 8, bytes.length - 4) !== 'IEND'
  )
    return;
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (width < 16 || width > 96 || height !== width) return;
  return bytes;
}

const catalogByKey = new Map(),
  catalogByHash = new Map();
const catalogDir = new URL('./icon-catalog/', import.meta.url);
// The catalog contains public product art only, not observed apps, devices, or data.
// Images are still served through the authenticated, hash-addressed icon route.
function readCatalogFile(name, encoding) {
  try {
    return readFileSync(new URL(name, catalogDir), encoding);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    // An omitted optional icon must not prevent collection or serving the dashboard.
    return null;
  }
}
const manifest = JSON.parse(readCatalogFile('index.json', 'utf8') ?? '{}');
for (const [name, { aliases, nativeSize }] of Object.entries(manifest)) {
  const bytes = readCatalogFile(name + '.png');
  if (!bytes) continue;
  const hash = createHash('sha256').update(bytes).digest('hex');
  const keys = new Set(aliases.map(appKey));
  const item = { hash, png: bytes, keys, clear: nativeSize >= 128 && bytes.readUInt32BE(16) >= 128 };
  for (const key of keys) catalogByKey.set(key, item);
  catalogByHash.set(hash, item);
}
function catalogAllowed(settings, item) {
  return item && !(settings.blacklist ?? []).some((raw) => item.keys.has(appKey(raw)));
}

const upsert = db.prepare(`INSERT INTO app_icons(device_id,app_key,raw_app,hash,png,updated_at)
  VALUES(?,?,?,?,?,?) ON CONFLICT(device_id,app_key) DO UPDATE SET raw_app=excluded.raw_app,
  hash=excluded.hash,png=excluded.png,updated_at=excluded.updated_at WHERE app_icons.hash<>excluded.hash`);
const find = db.prepare('SELECT png,raw_app FROM app_icons WHERE hash=?');
const index = db.prepare(
  'SELECT app_key,device_id,hash,raw_app,substr(png,17,4) AS png_width FROM app_icons ORDER BY updated_at DESC'
);
let registry;
function loadRegistry() {
  if (registry) return registry;
  const exact = new Map(),
    any = new Map();
  const settings = getSettings();
  for (const row of index.iterate()) {
    if (isBlacklisted(settings, row.raw_app)) continue;
    const width = row.png_width.length === 4 ? Buffer.from(row.png_width).readUInt32BE() : 0;
    const icon = { hash: row.hash, width };
    exact.set(row.device_id + '\0' + row.app_key, icon);
    if (!any.has(row.app_key)) any.set(row.app_key, icon);
  }
  registry = { exact, any };
  return registry;
}
export function resetIcons() {
  registry = null;
}

export function iconFor(raw, device) {
  if (!raw) return null;
  const key = appKey(raw);
  const { exact, any } = loadRegistry();
  const observed = exact.get(device + '\0' + key) ?? any.get(key);
  const item = catalogByKey.get(key);
  // Visibly sharper, same-product artwork can beat a legacy tiny capture. Keep
  // modern device-specific images and never replace a capture with a function glyph.
  if (observed && (observed.width >= 64 || !item?.clear)) return observed.hash;
  if (item && catalogAllowed(getSettings(), item)) return item.hash;
  return observed?.hash ?? null;
}

export function decorateSummary(summary) {
  for (const a of summary.apps) {
    const best = a.devices.slice().sort((x, y) => y.foregroundMs - x.foregroundMs)[0];
    a.icon = iconFor(a.app, best?.id);
    for (const d of a.devices) d.icon = iconFor(a.app, d.id);
  }
  return summary;
}

export function storeIcons(device, icons, allowed) {
  if (!Array.isArray(icons) || !icons.length) return 0;
  const settings = getSettings();
  if (stealthActive(settings)) return 0;
  let saved = 0;
  for (const item of icons.slice(0, 8)) {
    if (typeof item?.app !== 'string' || !allowed.has(item.app) || isBlacklisted(settings, item.app)) continue;
    const bytes = decode(item.png);
    if (!bytes) continue;
    const hash = createHash('sha256').update(bytes).digest('hex');
    const n = upsert.run(device, appKey(item.app), item.app, hash, bytes, Date.now()).changes;
    if (n) resetIcons();
    saved += Number(n);
  }
  return saved;
}

export function sendIcon(hash, req, reply) {
  if (!/^[a-f0-9]{64}$/.test(hash)) return reply.code(404).send();
  const rows = find.iterate(hash);
  const item = catalogByHash.get(hash);
  const settings = getSettings();
  // Two device apps can share the exact same image bytes. A hidden row must
  // not break the icon for another permitted app with that same content hash.
  let bytes;
  let hadUpload = false;
  for (const row of rows) {
    hadUpload = true;
    if (!isBlacklisted(settings, row.raw_app)) {
      bytes = Buffer.from(row.png);
      break;
    }
  }
  if (!hadUpload && catalogAllowed(settings, item)) bytes = item.png;
  if (!bytes) return reply.code(404).send();
  const etag = '"' + hash + '"';
  reply
    .header('Cache-Control', 'private, no-cache')
    .header('ETag', etag)
    .header('X-Content-Type-Options', 'nosniff')
    .header('Content-Security-Policy', "default-src 'none'");
  if (req.headers['if-none-match'] === etag) return reply.code(304).send();
  return reply.type('image/png').send(bytes);
}
