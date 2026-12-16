import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitIconAlpha, fitRenderableIcon, nominalIconFit } from '../src/components/appIconFit.ts';

const side = 48;
function picture(x1, y1, x2, y2, stray = false) {
  const pixels = new Uint8ClampedArray(side * side * 4);
  for (let y = y1; y < y2; y++) {
    for (let x = x1; x < x2; x++) pixels[(y * side + x) * 4 + 3] = 255;
  }
  if (stray) pixels[3] = 255;
  return pixels;
}

test('opaque and padded square marks get the same visible width and balanced position', () => {
  assert.deepEqual(fitIconAlpha(picture(0, 0, 48, 48), side), nominalIconFit);
  const fit = fitIconAlpha(picture(0, 12, 24, 36, true), side);
  assert.equal((24 / side) * fit.scale, nominalIconFit.scale);
  assert.equal(fit.x, 39);
  assert.equal(fit.y, 0);
});

test('non-square marks retain one common scale on both axes', () => {
  const fit = fitIconAlpha(picture(4, 16, 44, 32), side);
  assert.equal((40 / side) * fit.scale, nominalIconFit.scale);
  assert.equal(fit.x, 0);
  assert.equal(fit.y, 0);
});

test('empty artwork uses the safe default and very tiny artwork is never enlarged excessively', () => {
  assert.deepEqual(fitIconAlpha(picture(0, 0, 0, 0, true), side), nominalIconFit);
  assert.equal(fitIconAlpha(picture(23, 23, 25, 25), side).scale, 1.6);
});

test('conservative white padding fit matches transparent padding only for a distinct inset mark', () => {
  const clear = picture(12, 16, 36, 32);
  const matte = clear.map((c, i) => clear[i - i % 4 + 3] ? c : 255);
  const white = new Uint8ClampedArray(side * side * 4).fill(255);
  const nearEdge = picture(2, 16, 24, 32);
  const opaqueNearEdge = nearEdge.map((c, i) => nearEdge[i - i % 4 + 3] ? c : 255);
  assert.deepEqual(fitIconAlpha(matte, side), fitIconAlpha(clear, side));
  assert.deepEqual(fitIconAlpha(white, side), nominalIconFit);
  assert.deepEqual(fitIconAlpha(opaqueNearEdge, side), nominalIconFit);
});

test('blank captures fall back without rejecting a white glyph or low-resolution valid mark', () => {
  const blank=new Uint8ClampedArray(side * side * 4);
  assert.equal(fitRenderableIcon(blank,side),null);
  const white=blank.map(()=>255);
  assert.equal(fitRenderableIcon(white,side),null);
  white[0] = 180;
  assert.ok(fitRenderableIcon(white,side),'do not misclassify an unusually small opaque mark');
  const glyph=picture(12,12,36,36).map((c,i)=> i%4===3?c:255);
  assert.ok(fitRenderableIcon(glyph,side));
  assert.ok(fitRenderableIcon(picture(23,23,25,25),side));
  assert.deepEqual(fitRenderableIcon(picture(0,0,48,48),side),nominalIconFit);
});

test('transparent pale glyphs gain contrast without recoloring darker or opaque art', () => {
  const pale = picture(12,12,36,36).map((c,i)=>i%4===3?c:238);
  assert.equal(fitRenderableIcon(pale,side).darkBackdrop,true);
  const saturated = picture(12,12,36,36).map((c,i)=>i%4===0?255:c);
  assert.equal(fitRenderableIcon(saturated,side).darkBackdrop,undefined);
  const opaque = pale.map((c,i)=>i%4===3?255:c);
  opaque[0] = 0;
  assert.equal(fitRenderableIcon(opaque,side).darkBackdrop,undefined);
});
