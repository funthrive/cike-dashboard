import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { appKey } from './apps.js';
import { iconIdentity } from './icon-identity.js';
import { isFullyTransparentPng } from './icon-visible-alpha.js';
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
  if (isFullyTransparentPng(bytes)) return;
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
  // Catalog alias equivalence must be explicitly listed by that artwork.
  for (const raw of aliases) {
    const key = iconIdentity(raw);
    if (key) catalogByKey.set(key, catalogByKey.has(key) && catalogByKey.get(key)?.hash !== hash ? null : item);
  }
  catalogByHash.set(hash, item);
}
function catalogAllowed(settings, item) {
  return item && !(settings.blacklist ?? []).some((raw) => item.keys.has(appKey(raw)));
}

// As each exact source reports again, a confirmed empty legacy row can
// recover even if the first usable replacement is smaller. No DB migration.
db.function('stored_icon_is_empty', { deterministic: true }, (png) => Number(isFullyTransparentPng(png)));
const upsert = db.prepare(`INSERT INTO app_icons(device_id,app_key,raw_app,hash,png,updated_at)
  VALUES(?,?,?,?,?,?) ON CONFLICT(device_id,app_key) DO UPDATE SET raw_app=excluded.raw_app,
  hash=excluded.hash,png=excluded.png,updated_at=excluded.updated_at WHERE app_icons.hash<>excluded.hash
  AND CASE WHEN substr(excluded.png,17,4)>=substr(app_icons.png,17,4) THEN 1
           ELSE stored_icon_is_empty(app_icons.png) END`);
const find = db.prepare('SELECT png,raw_app FROM app_icons WHERE hash=?');
const index = db.prepare(
  'SELECT device_id,hash,raw_app,substr(png,17,4) AS png_width FROM app_icons ORDER BY updated_at DESC'
);
let registry;
function loadRegistry() {
  if (registry) return registry;
  const exact = new Map();
  const settings = getSettings();
  for (const row of index.iterate()) {
    const raw = iconIdentity(row.raw_app);
    if (!raw || isBlacklisted(settings, row.raw_app)) continue;
    const width = row.png_width.length === 4 ? Buffer.from(row.png_width).readUInt32BE() : 0;
    const key = row.device_id + '\0' + raw;
    const previous = exact.get(key);
    // Legacy records are usable only when their stored raw source actually
    // matches; read them in place without migrating or guessing their siblings.
    if (!previous || width > previous.width) exact.set(key,{hash:row.hash,width});
  }
  registry = exact;
  return registry;
}
export function resetIcons() {
  registry = null;
}

export function iconFor(raw, device) {
  const key = iconIdentity(raw);
  const settings=getSettings();
  if (!key || isBlacklisted(settings,raw)) return null;
  const observed = loadRegistry().get(device + '\0' + key);
  const item = catalogByKey.get(key);
  // Visibly sharper, same-product artwork can beat a legacy tiny capture. Keep
  // modern device-specific images and never replace a capture with a function glyph.
  if (observed && (observed.width >= 64 || !item?.clear)) return observed.hash;
  if (item && catalogAllowed(settings, item)) return item.hash;
  return observed?.hash ?? null;
}

export function decorateSummary(summary) {
  for (const a of summary.apps) {
    const best = a.devices.slice().sort((x, y) => y.foregroundMs - x.foregroundMs)[0];
    a.icon = iconFor(a.iconSourceRaw, best?.id);
    delete a.iconSourceRaw;
    for (const d of a.devices) {
      d.icon=iconFor(d.iconSourceRaw,d.id);
      delete d.iconSourceRaw;
    }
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
    const raw = iconIdentity(item.app);
    if (!raw) continue;
    const bytes = decode(item.png);
    if (!bytes) continue;
    const hash = createHash('sha256').update(bytes).digest('hex');
    const n = upsert.run(device, 'raw-v1:' + raw, item.app, hash, bytes, Date.now()).changes;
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
