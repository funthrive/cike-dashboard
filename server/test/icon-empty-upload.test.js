import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { db } from '../src/db.js';
import { iconFor, resetIcons, storeIcons } from '../src/app-icons.js';
import { isFullyTransparentPng } from '../src/icon-visible-alpha.js';

function chunk(type, bytes) {
  const out = Buffer.alloc(12 + bytes.length);
  out.writeUInt32BE(bytes.length);
  out.write(type, 4);
  bytes.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + bytes.length)), 8 + bytes.length);
  return out;
}
function icon(size, { visible = 0, channels = 4, extra = 0 } = {}) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size);
  head.writeUInt32BE(size, 4);
  head[8] = 8;
  head[9] = channels === 4 ? 6 : channels === 2 ? 4 : 2;
  const stride = 1 + size * channels;
  const pixels = Buffer.alloc(size * stride + extra);
  for (let j = 0; j < size; j++) pixels[j * stride] = j % 5;
  for (let y = 0; y < visible; y++) for (let x = 0; x < visible; x++)
    pixels[y * stride + (1 + x) * channels] = 255;
  const data = deflateSync(pixels);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'), chunk('IHDR', head),
    chunk('IDAT', data.subarray(0, 2)), chunk('IDAT', data.subarray(2)), chunk('IEND', Buffer.alloc(0))]);
}
const hash = png => createHash('sha256').update(png).digest('hex');

test('detects a zero alpha plane on common bounded PNGs without classifying valid tiny marks as blank', () => {
  assert.equal(isFullyTransparentPng(icon(96)), true);
  assert.equal(isFullyTransparentPng(icon(96,{channels:2})), true);
  assert.equal(isFullyTransparentPng(icon(96,{channels:3})), false);
  assert.equal(isFullyTransparentPng(icon(96,{visible:1})), false);
  assert.equal(isFullyTransparentPng(icon(16,{visible:1,channels:2})), false);
  assert.equal(isFullyTransparentPng(icon(96,{extra:1})), false);
});

test('a blank upload cannot erase a usable icon and an old blank can recover on a smaller upload', () => {
  const app = 'SyntheticSource';
  const old = icon(64,{visible:40});
  const newer = icon(96,{visible:48});
  const blank = icon(96);
  const put = (id,png) => storeIcons(id,[{app,png:png.toString('base64')}],new Set([app]));
  assert.equal(put('first',old),1);
  assert.equal(put('first',blank),0);
  assert.equal(iconFor(app,'first'),hash(old));
  assert.equal(put('first',newer),1);
  assert.equal(put('first',old),0);
  assert.equal(iconFor(app,'first'),hash(newer));
  assert.equal(put('new',blank),0);
  assert.equal(iconFor(app,'new'),null);
  db.prepare('INSERT INTO app_icons(device_id,app_key,raw_app,hash,png,updated_at) VALUES(?,?,?,?,?,?)')
    .run('legacy','raw-v1:syntheticsource',app,hash(blank),blank,1);
  resetIcons();
  assert.equal(iconFor(app,'legacy'),hash(blank));
  assert.equal(put('legacy',old),1);
  assert.equal(iconFor(app,'legacy'),hash(old));
  assert.equal(iconFor(app,'first'),hash(newer));
});
