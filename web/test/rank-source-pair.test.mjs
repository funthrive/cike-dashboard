import assert from 'node:assert/strict';
import test from 'node:test';
import { rankSourcePair } from '../src/components/rankSourcePair.ts';

const id = char => char.repeat(64);
const source = (icon, foregroundMs) => ({ icon, foregroundMs });
test('a group shows only two verified different source images, ordered by foreground contribution', () => {
  const rows = [source(id('a'), 30), source(id('b'), 40), source(id('c'), 20), source(id('b'), 10)];
  assert.deepEqual(rankSourcePair(rows), [id('b'), id('a')]);
  assert.deepEqual(rows.map(row => row.foregroundMs), [30, 40, 20, 10]);
});
test('a single image, repeated artwork or an invalid reference cannot stand for an ambiguous group', () => {
  assert.equal(rankSourcePair([source(id('a'), 30), source(null, 40)]), null);
  assert.equal(rankSourcePair([source(id('a'), 30), source(id('a'), 40)]), null);
  assert.equal(rankSourcePair([source('external.invalid', 40), source(id('a'), 30)]), null);
  assert.equal(rankSourcePair(undefined), null);
});
