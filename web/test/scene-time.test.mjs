import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daylightWindowAt, sceneAt, SCENE_HORIZON } from '../src/components/sceneTime.ts';

const at = (h, m = 0, s = 0, month = 11, day = 13) => Date.UTC(2026, month, day, h - 8, m, s);
const boundaries = { sunrise: 6.5, sunset: 17.5 };

test('the sun is steady during daytime and meets the horizon at both given boundaries', () => {
  const dawn = sceneAt(at(6, 30), boundaries);
  const noon = sceneAt(at(12), boundaries);
  const afternoon = sceneAt(at(14), boundaries);
  const dusk = sceneAt(at(17, 30), boundaries);
  assert.equal(dawn.sun.y, SCENE_HORIZON);
  assert.equal(dusk.sun.y, SCENE_HORIZON);
  assert.equal(dawn.sun.opacity, 1);
  assert.equal(dusk.sun.opacity, 1);
  assert.equal(noon.daylight, 1);
  assert.ok(noon.sun.y < SCENE_HORIZON - 65);
  assert.deepEqual(noon.sun, afternoon.sun);
  assert.equal(noon.moon.opacity, 0);
  assert.equal(sceneAt(at(0), boundaries).sun.opacity, 0);
  assert.ok(sceneAt(at(6, 15), boundaries).sun.y > SCENE_HORIZON);
  assert.ok(sceneAt(at(6, 45), boundaries).sun.y < SCENE_HORIZON);
  assert.ok(sceneAt(at(17, 15), boundaries).sun.y < SCENE_HORIZON);
  assert.ok(sceneAt(at(17, 45), boundaries).sun.y > SCENE_HORIZON);
});

test('sunrise is peach and sunset golden, with small changes over each horizon crossing', () => {
  const dawn = sceneAt(at(6, 30), boundaries);
  const dusk = sceneAt(at(17, 30), boundaries);
  assert.equal(dawn.palette.horizon, '#ffd6bd');
  assert.equal(dusk.palette.horizon, '#ffb46d');
  assert.notEqual(dawn.palette.sky, dusk.palette.sky);
  for (const [h,m] of [[6,30],[17,30]]) {
    const before = sceneAt(at(h, m, -1), boundaries);
    const after = sceneAt(at(h, m, 1), boundaries);
    assert.ok(Math.abs(before.sun.y - after.sun.y) < .1);
    assert.ok(Math.abs(before.sun.opacity - after.sun.opacity) < .01);
    assert.equal(before.palette.horizon, after.palette.horizon);
  }
});

test('the moon stays at one readable position through the night, including midnight', () => {
  const times = [at(19, 35), at(23, 59, 59), at(0, 0, 0, 11, 14), at(5, 40, 0, 11, 14)];
  const scenes = times.map((timestamp) => sceneAt(timestamp));
  for (const scene of scenes) {
    assert.equal(scene.sun.opacity, 0);
    assert.ok(scene.moon.opacity > .7 && scene.night > .95);
    assert.equal(scene.moon.x, scenes[0].moon.x);
    assert.equal(scene.moon.y, scenes[0].moon.y);
  }
  assert.deepEqual(scenes[1].palette, scenes[2].palette);
});

test('the optional window is bounded and the seasonally estimated fallback is stable for the whole date', () => {
  const summer = sceneAt(at(12, 0, 0, 5, 21));
  const winter = sceneAt(at(12, 0, 0, 11, 21));
  assert.ok(summer.sunrise < winter.sunrise && summer.sunset > winter.sunset);
  assert.equal(sceneAt(at(1, 0, 0, 11, 21)).sunrise, winter.sunrise);
  assert.equal(sceneAt(at(23, 0, 0, 11, 21)).sunset, winter.sunset);
  const base = at(0, 0, 0, 11, 21);
  for (const hour of [winter.sunrise, winter.sunset]) {
    const boundary = sceneAt(base + Math.round(hour * 3600_000));
    assert.ok(Math.abs(boundary.sun.y - SCENE_HORIZON) < .000001);
  }
  for (const invalid of [{sunrise: NaN,sunset:18},{sunrise:18,sunset:6},{sunrise:6,sunset:24}]) {
    assert.equal(sceneAt(at(12,0,0,11,21), invalid).sunset,winter.sunset);
  }
});


test('provider timestamps supply only a valid daylight pair for today in Beijing', () => {
  const now = at(10);
  const solar = { sunrise: at(7, 20), sunset: at(17, 44) };
  const hours = daylightWindowAt(now, solar);
  assert.equal(sceneAt(solar.sunrise, hours).sun.y, SCENE_HORIZON);
  assert.equal(sceneAt(solar.sunset, hours).sun.y, SCENE_HORIZON);
  assert.equal(daylightWindowAt(at(0,0,0,11,14), solar), undefined);
  assert.equal(daylightWindowAt(now, { sunrise: solar.sunset, sunset: solar.sunrise }), undefined);
  assert.equal(daylightWindowAt(now, { sunrise: at(7,0,0,11,12), sunset: solar.sunset }), undefined);
  assert.equal(daylightWindowAt(now, { sunrise: 0, sunset: Infinity }), undefined);
});
