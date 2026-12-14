import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

delete process.env.CREDENTIALS_DIRECTORY;
const { config } = await import('../src/config.js');
Object.assign(config, {
  dataFile: ':memory:', authDisabled: false, admins: ['fixture-owner'],
  deviceKeys: { phone: { name: 'Fixture phone', key: 'test-device-one' },
                other: { name: 'Second fixture', key: 'test-device-two' } },
});
const { db, setSetting } = await import('../src/db.js');
const { signSession } = await import('../src/util.js');
const { registerIngest } = await import('../src/ingest.js');
const { registerApi } = await import('../src/api.js');

function png() {
  const chunk = (name, data) => {
    const a = Buffer.from(name);
    const payload = Buffer.concat([a, data]);
    const prefix = Buffer.alloc(4), sum = Buffer.alloc(4);
    prefix.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(payload));
    return Buffer.concat([prefix, payload, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(24); header.writeUInt32BE(24, 4); header[8] = 8; header[9] = 6;
  const pixels = Buffer.alloc(24 * 97);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
    const i = y * 97 + x * 4 + 1;
    pixels.set([40, 99, 190, 255], i);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

test('a clean Android collector can send foreground icons without disclosing unobserved apps or inaccessible icons', async (t) => {
  const app = Fastify();
  await app.register(cookie);
  await app.register(registerIngest, { weatherStore: { request() {} } });
  await app.register(registerApi);
  t.after(async () => { await app.close(); db.close(); });
  const now = Date.now();
  const owner = { ads_session: signSession({ user: { openId: 'fixture-owner' }, role: 'admin', iat: now, exp: now + 60000 }) };
  const viewer = { ads_session: signSession({ user: { openId: 'fixture-viewer' }, role: 'member', iat: now, exp: now + 60000 }) };
  setSetting('member_access', { 'fixture-viewer': { name: 'Fixture viewer', since: now - 1 } });
  setSetting('member_see_live', false);
  setSetting('member_see_history', false);
  const h1 = { 'x-device-id': 'phone', 'x-device-key': 'test-device-one' };
  const h2 = { 'x-device-id': 'other', 'x-device-key': 'test-device-two' };
  const ingest = (route, payload, headers) => app.inject({ method: 'POST', url: '/api/ingest/' + route, payload, headers });
  const raw = png();
  const pngText = raw.toString('base64');
  const target = 'com.example.cike.fixture';
  const unseen = 'com.example.cike.never.foreground';
  const name = 'Fixture phone';
  const beat = { type: 'android', name, ts: now, screenOn: true, lastInputMsAgo: 0 };
  assert.equal((await ingest('heartbeat', beat, {})).statusCode, 401);
  assert.equal((await ingest('heartbeat', beat, h1)).statusCode, 200);
  const configRes = await app.inject({ url: '/api/agent/config', headers: h1 });
  assert.equal(configRes.json().appIconsEnabled, true);
  const res = await ingest('sample', { type: 'android', name, samples: [{ ts: now, app: target }],
    icons: [{ app: target, png: pngText }, { app: unseen, png: pngText }] }, h1);
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().saved, 1);
  assert.equal(res.json().icons, 1);
  assert.equal((await ingest('icons', { icons: [{ app: target, png: pngText }] }, h2)).json().icons, 0);
  const digest = createHash('sha256').update(raw).digest('hex');
  const icon = (cookies) => app.inject({ url: '/api/icons/' + digest, cookies });
  assert.equal((await icon()).statusCode, 401);
  assert.equal((await icon(viewer)).statusCode, 403);
  const owned = await icon(owner);
  assert.equal(owned.statusCode, 200);
  assert.deepEqual(owned.rawPayload, raw);
  setSetting('stealth', true);
  assert.equal((await app.inject({ url: '/api/agent/config', headers: h1 })).json().appIconsEnabled, false);
  const hidden = await ingest('sample', { type: 'android', name, samples: [{ ts: now + 1, app: unseen }],
    icons: [{ app: unseen, png: pngText }] }, h1);
  assert.equal(hidden.json().private, 1);
  assert.equal(hidden.json().icons, 0);
});
