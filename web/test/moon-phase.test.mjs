import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moonPhaseAt, moonLightPath, sceneAt } from '../src/components/sceneTime.ts';

// U.S. Naval Observatory: https://aa.usno.navy.mil/calculated/moon/phases?date=2026-12-01&format=p&nump=6
test('visible fraction agrees with the four primary lunar phases from USNO', () => {
  for (const [utc, expected, waxing] of [
    ['2026-12-01T06:08Z', .5, false],
    ['2026-12-09T00:52Z', 0, null],
    ['2026-12-17T05:42Z', .5, true],
    ['2026-12-24T01:28Z', 1, null],
    ['2026-12-30T18:59Z', .5, false],
    ['2027-01-07T20:24Z', 0, null],
  ]) {
    const actual = moonPhaseAt(Date.parse(utc));
    assert.ok(Math.abs(actual.illuminated - expected) < .015, utc);
    if (waxing != null) assert.equal(actual.waxing, waxing, utc);
  }
});

test('waxing and waning are mirrored, using a straight edge at quarter', () => {
  assert.equal(moonLightPath(20, 0, true), '');
  assert.equal(moonLightPath(20, .5, true), 'M0 -20A20 20 0 0 1 0 20L0 -20Z');
  assert.equal(moonLightPath(20, .5, false), 'M0 -20A20 20 0 0 0 0 20L0 -20Z');
  assert.match(moonLightPath(20, .2, true), /A12 20 0 0 0 0 -20Z$/);
  assert.match(moonLightPath(20, .8, true), /A12 20 0 0 1 0 -20Z$/);
});

test('phase stays continuous across Beijing midnight, and full moon is brighter', () => {
  const before = sceneAt(Date.parse('2026-12-13T23:59:59+08:00')).moon;
  const after = sceneAt(Date.parse('2026-12-14T00:00:00+08:00')).moon;
  assert.ok(before.waxing);
  assert.ok(Math.abs(before.illuminated - after.illuminated) < .00001);
  assert.equal(after.waxing, before.waxing);
  const newMoon = sceneAt(Date.parse('2026-12-09T00:52Z')).moon;
  const fullMoon = sceneAt(Date.parse('2026-12-24T01:28Z')).moon;
  assert.ok(fullMoon.glow > .99);
  assert.ok(newMoon.glow < .01);
});
