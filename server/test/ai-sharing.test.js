import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, existsSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
delete process.env.CREDENTIALS_DIRECTORY;
const { config } = await import('../src/config.js');
const { signSession } = await import('../src/util.js');

const dir = mkdtempSync(path.join(tmpdir(), 'activity-ai-sharing-'));
Object.assign(config, {
  dataFile: path.join(dir, 'fixture.db'), authDisabled: false, sessionSecret: 'fixture',
  admins: ['owner'], allowedUsers: ['second', 'legacy@example.test'], deviceKeys: {},
});
const { db, setSetting, getSettings } = await import('../src/db.js');
const { registerAuth } = await import('../src/auth.js');
const { registerApi } = await import('../src/api.js');
const { registerAiPlatforms } = await import('../src/ai-platforms.js');

test('AI sharing is per member, default-off and independent of live/history, and exposes safe totals only', async (t) => {
  const app = Fastify();
  await app.register(cookie);
  await app.register(registerAuth);
  await app.register(registerApi);
  await app.register(registerAiPlatforms);
  t.after(async () => {
    await app.close();
    db.close();
    for (const name of ['fixture.db', 'fixture.db-wal', 'fixture.db-shm', 'ai-models.json']) {
      const file = path.join(dir, name);
      if (existsSync(file)) unlinkSync(file);
    }
    rmdirSync(dir);
  });
  const since = Date.now() - 10000;
  setSetting('member_access', { first: { name: 'Family', since } });
  setSetting('member_see_live', false);
  setSetting('member_see_history', false);
  const modelFile = path.join(dir, 'ai-models.json');
  writeFileSync(modelFile, JSON.stringify({
    version: 1, generatedAt: '2026-12-13T05:34:12+08:00', total: 40,
    rows: [
      { date: '2026-12-13', model: 'private-model-a', total: 11, account: 'account-secret', raw: 'request-secret' },
      { date: '2026-12-12', model: 'private-model-b', total: 20, input: 10, output: 3, cached: 1 },
      { date: '2026-12-13', model: 'private-model-a', total: 9, recovered: 5 },
    ],
    reference: { total: 999, apiKey: 'secret-reference' },
    platform: { username: 'owner-secret' },
  }));
  const session = (openId, role, email) => ({
    ads_session: signSession({ role, user: { openId, email }, iat: Date.now(), exp: Date.now() + 60_000 }),
  });
  const owner = session('owner', 'admin');
  const preview = { ...owner, ads_as_member: '1' };
  const first = session('first', 'member');
  const second = session('second', 'member');
  const legacy = session('legacy-id', 'member', 'legacy@example.test');
  const get = (url, cookies) => app.inject({ url, cookies });
  const shared = (cookies) => get('/api/ai/shared', cookies);
  const grant = (payload, cookies = owner, headers = {}) =>
    app.inject({ url: '/api/members/ai-usage', method: 'PUT', payload, cookies, headers });
  const identity = async (cookies) => (await get('/auth/me', cookies)).json();

  assert.equal((await shared()).statusCode, 401);
  assert.equal((await shared(first)).statusCode, 403);
  assert.equal((await shared(preview)).statusCode, 403);
  assert.equal((await identity(first)).canAiUsage, false);
  assert.equal((await identity(preview)).canAiUsage, false);
  assert.equal((await grant({ id: 'first', enabled: true }, first)).statusCode, 403);
  assert.equal((await grant({ id: 'first', enabled: true }, preview)).statusCode, 403);
  assert.equal((await grant({ id: 'first', enabled: true }, owner, { 'sec-fetch-site': 'cross-site' })).statusCode, 400);
  assert.equal((await grant({ id: 'first', enabled: 'true' })).statusCode, 400);
  assert.equal((await grant({ id: 'owner', enabled: true })).statusCode, 409);
  const changed = await grant({ id: 'first', enabled: true });
  assert.equal(changed.statusCode, 200);
  assert.equal(changed.json().members.find((m) => m.openId === 'first').aiUsage, true);
  assert.equal(getSettings().member_access.first.since, since);
  const granted = await identity(first);
  assert.equal(granted.canAiUsage, true);
  assert.equal(granted.canLive, false);
  assert.equal(granted.canHistory, false);
  assert.equal((await shared(second)).statusCode, 403);
  assert.equal((await shared(preview)).statusCode, 403);
  assert.equal((await identity(second)).canAiUsage, false);

  const result = await shared(first);
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.deepEqual(result.json(), {
    asOf: '2026-12-13', total: 40, rows: [{ date: '2026-12-12', total: 20 }, { date: '2026-12-13', total: 20 }],
  });
  for (const url of ['/api/ai/models', '/api/ai/platforms', '/api/ai/overview', '/api/settings', '/api/members']) {
    assert.equal((await get(url, first)).statusCode, 403, url);
  }
  assert.equal((await get('/api/ai/models', owner)).json().reference.apiKey, 'secret-reference');

  assert.equal((await grant({ id: 'first', enabled: false })).statusCode, 200);
  assert.equal((await shared(first)).statusCode, 403);
  assert.equal((await identity(first)).canAiUsage, false);
  assert.equal((await grant({ id: 'legacy@example.test', enabled: true })).statusCode, 200);
  assert.equal((await shared(legacy)).statusCode, 200);
  const revoke = await app.inject({
    url: '/api/members', method: 'POST', cookies: owner, payload: { id: 'legacy@example.test', action: 'revoke' },
  });
  assert.equal(revoke.statusCode, 200);
  assert.equal((await shared(legacy)).statusCode, 401);
  assert.equal((await grant({ id: 'legacy@example.test', enabled: true })).statusCode, 409);

  writeFileSync(modelFile, JSON.stringify({
    version: 1, generatedAt: '2026-12-13T05:34:12+08:00', total: 8,
    rows: [{ date: '2026-12-99', total: 8 }],
  }));
  assert.equal((await shared(owner)).statusCode, 503);
});
