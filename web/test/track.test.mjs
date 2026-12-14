import test from 'node:test';
import assert from 'node:assert/strict';
import { trustedRuns } from '../src/track.ts';
import { cleanTrack } from '../../server/src/track.js';

test('长停留经过抽稀后仍沿用原始断点，不人为增加断档', () => {
  const raw = Array.from({ length: 14_401 }, (_, i) => ({ lat: 24, lng: 118, acc: 10, ts: i * 1000 }));
  const track = cleanTrack(raw, 20);
  assert.ok(track.points[1].ts - track.points[0].ts > 180_000);
  assert.equal(trustedRuns(track.points).length, track.segments);
  assert.equal(track.stays[0].durationMs, 4 * 3_600_000);
});

test('明确断点保持断开，旧接口缺少标记时仍按时间和速度兜底', () => {
  const point = { lat: 24, lng: 118, acc: 10, ts: 0 };
  assert.equal(trustedRuns([point, { ...point, ts: 1000, breakBefore: true }]).length, 2);
  assert.equal(trustedRuns([point, { ...point, ts: 400_000 }]).length, 2);
  assert.equal(trustedRuns([point, { ...point, lat: 24.01, ts: 1000 }]).length, 2);
});
