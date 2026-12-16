import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('English presentation preserves every interpolation slot in translated product copy', () => {
  const code = readFileSync(new URL('../src/translations.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const dict = JSON.parse(code.slice(code.indexOf(' = {') + 3, code.indexOf(';\n\nexport function')));
  const slots = s => Array.from(s.matchAll(/\{\d+\}/g), ([slot]) => slot).sort();
  assert.ok(Object.keys(dict).length > 200);
  for (const [zh, en] of Object.entries(dict)) {
    assert.ok(en.trim(), zh);
    assert.deepEqual(slots(en), slots(zh), zh);
  }
});
