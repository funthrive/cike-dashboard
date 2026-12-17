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

test('near-white placeholder cannot displace a real capture, and smaller real artwork repairs only its own source', () => {
  const app='FixtureWhite';
  const useful=icon(64,{visible:35});
  const pale=flat(96,254);
  const put=(device,png)=>storeIcons(device,[{app,png:png.toString('base64')}],new Set([app]));
  assert.equal(put('white-own',useful),1);
  assert.equal(put('white-own',pale),0);
  assert.equal(put('white-new',pale),0);
  assert.equal(put('white-rgb',flat(96,253,false,false)),0);
  const insert=db.prepare('INSERT INTO app_icons(device_id,app_key,raw_app,hash,png,updated_at) VALUES(?,?,?,?,?,?)');
  for(const device of ['white-old','white-other']) insert.run(device,'raw-v1:fixturewhite',app,hash(pale),pale,1);
  resetIcons();
  assert.equal(put('white-old',useful),1);
  assert.equal(iconFor(app,'white-old'),hash(useful));
  assert.equal(iconFor(app,'white-other'),hash(pale));
  assert.equal(put('white-glyph',flat(64,255,true)),1);
  assert.equal(put('white-legit-color',flat(96,252)),1);
});

function flat(size, tone, glyph = false, alphaChannel = true) {
  const sizeBytes=Buffer.alloc(13);
  sizeBytes.writeUInt32BE(size);
  sizeBytes.writeUInt32BE(size,4);
  sizeBytes[8]=8; sizeBytes[9]=alphaChannel?6:2;
  const channels=alphaChannel?4:3, row=1+size*channels;
  const pixels=Buffer.alloc(size*row);
  for(let y=0;y<size;y++){
    pixels[y*row]=1; // Sub
    for(let x=0;x<size;x++){
      const at=y*row+1+x*channels;
      const a=n=> !glyph || (y>=10 && y<30 && n>=10 && n<30) ? 255 : 0;
      if(x===0)pixels.fill(tone,at,at+3);
      if(alphaChannel)pixels[at+3]=(a(x)-(x===0?0:a(x-1)))&255;
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',sizeBytes),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}

