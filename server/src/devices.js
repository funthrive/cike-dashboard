import { randomBytes } from 'node:crypto';
import { getSettings, setSetting } from './db.js';
import { config } from './config.js';

function normalize(v) {
  if (typeof v === 'string' && v) return { key: v, name: '' };
  if (v && typeof v === 'object' && v.key) return { key: String(v.key), name: String(v.name ?? '') };
  return null;
}

export function getRegistry() {
  const out = {};
  for (const [id, v] of Object.entries(config.deviceKeys ?? {})) {
    const n = normalize(v);
    if (n) out[id] = n;
  }
  const dyn = getSettings().device_keys;
  if (dyn && typeof dyn === 'object') {
    for (const [id, v] of Object.entries(dyn)) {
      const n = normalize(v);
      if (n) out[id] = n;
      else delete out[id];
    }
  }
  return out;
}

export function addDeviceKey(id, key, name = '') {
  const dyn = { ...(getSettings().device_keys ?? {}) };
  dyn[id] = { key, name };
  setSetting('device_keys', dyn);
}

export function removeDeviceKey(id) {
  const dyn = { ...(getSettings().device_keys ?? {}) };
  dyn[id] = null;
  setSetting('device_keys', dyn);
}

export function createDevice(name, type) {
  const prefix = type === 'pc' ? 'pc' : 'phone';
  let id;
  do {
    id = `${prefix}-${randomBytes(2).toString('hex')}`;
  } while (getRegistry()[id]);
  const key = randomBytes(8).toString('hex');
  addDeviceKey(id, key, name);
  return { id, key, name, type: prefix };
}
