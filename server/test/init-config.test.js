import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

test('first run writes a private config next to the script without printing or replacing the secret', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cike-init-'));
  const script = join(dir, 'init-config.mjs');
  const file = join(dir, 'config.json');
  const src = join(dir, 'src');
  const reader = join(src, 'config.mjs');
  t.after(() => {
    for (const path of [file, script, reader]) {
      try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    rmdirSync(src);
    rmdirSync(dir);
  });
  copyFileSync(new URL('../init-config.mjs', import.meta.url), script);
  const run = () => spawnSync(process.execPath, [script], { encoding: 'utf8' });
  mkdirSync(src);
  copyFileSync(new URL('../src/config.js', import.meta.url), reader);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const load = () => spawnSync(process.execPath, [reader], { env, encoding: 'utf8' });
  assert.match(load().stderr, /init-config/);
  const first = run();
  assert.equal(first.status, 0);
  const original = readFileSync(file, 'utf8');
  const config = JSON.parse(original);
  assert.match(config.sessionSecret, /^[0-9a-f]{64}$/);
  assert.equal(config.baseUrl, '');
  assert.deepEqual(config.admins, []);
  assert.deepEqual(config.deviceKeys, {});
  assert.deepEqual(config.feishu, { appId: '', appSecret: '' });
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o077, 0);
  const second = run();
  assert.equal(second.status, 1);
  assert.equal(readFileSync(file, 'utf8'), original);
  assert.match(load().stderr, /HTTPS baseUrl/);
  writeFileSync(file, original.slice(0, -2));
  const invalid = load();
  assert.match(invalid.stderr, /JSON/);
  writeFileSync(file, JSON.stringify({
    ...config, baseUrl: 'https://moment.example.org', admins: ['owner'],
    feishu: { appId: 'test', appSecret: 'test' },
  }));
  assert.equal(load().status, 0);
  for (const { stdout, stderr } of [first, second, invalid]) {
    assert.ok(!(stdout + stderr).includes(config.sessionSecret));
  }
});
