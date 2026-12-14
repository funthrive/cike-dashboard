import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM_WEATHER, weatherScene, weatherSceneFromOneCall, weatherSceneFromLookup } from '../src/components/sceneWeather.ts';

test('only bounded paint controls from provider weather; drops identity and location', () => {
  assert.deepEqual(weatherScene({ weather_code: 2, cloud_cover: 50, wind_speed_10m: 20, city: 'fixture',
    latitude: 51, longitude: 1 }), { cloud: 0.5, rain: 0, snow: 0, mist: 0, haze: 0, waveSpeed: 1.25, label: null, city: null });
});

test('rain, fog, and snow differ; heavy conditions never flash or overwhelm the scene', () => {
  assert.equal(weatherScene({ weather_code: 95, cloud_cover: 10, wind_speed_10m: 140 }).rain, .72);
  assert.equal(weatherScene({ weather_code: 45, cloud_cover: 5, wind_speed_10m: 0 }).mist, .5);
  assert.equal(weatherScene({ weather_code: 75, cloud_cover: 75, wind_speed_10m: 0 }).snow, .7);
  assert.equal(weatherScene({ weather_code: 65, cloud_cover: 100, wind_speed_10m: 300 }).waveSpeed, 1.5);
});

test('absent or invalid data yields the existing calm offline scene', () => {
  for (const input of [null, {}, { weather_code: 999, cloud_cover: 5, wind_speed_10m: 0 },
    { weather_code: 0, cloud_cover: NaN, wind_speed_10m: 0 }, { weather_code: 0, cloud_cover: 50, wind_speed_10m: -1 }])
    assert.equal(weatherScene(input), CALM_WEATHER);
});

test('reused Weather AI payload takes only OpenWeather current fields, not location, alerts or history', () => {
  assert.deepEqual(weatherSceneFromOneCall({ lat: 20, lon: 40, record_id: 10, alerts: ['fixture'],
    current: { weather: [{ id: 500 }], clouds: 60, wind_speed: 10 } }),
    { cloud: 0.6, rain: 0.32, snow: 0, mist: 0, haze: 0, waveSpeed: 1.45, label: '小雨', city: null });
  assert.equal(weatherSceneFromOneCall({ current: { weather: [{ id: 602 }], clouds: 80, wind_speed: 0 } }).snow, .7);
  assert.equal(weatherSceneFromOneCall({ current: { weather: [{ id: 999 }], clouds: 80, wind_speed: 0 } }), CALM_WEATHER);
});

test('one fog state and separate haze, no confusion with smoke or dust', () => {
  const get = (code) => weatherSceneFromLookup({weather:{ city:'测试市', code, clouds:45, windMs:3 }});
  assert.deepEqual([get(701).label,get(741).label,get(721).label], ['雾','雾','霾']);
  assert.equal(get(701).mist, get(741).mist);
  assert.equal(get(721).mist, 0);
  assert.ok(get(721).haze > 0);
  assert.equal(get(721).city, '测试市');
  assert.equal(get(711), CALM_WEATHER);
  assert.equal(get(761), CALM_WEATHER);
  assert.ok(get(500).rain < get(502).rain);
  assert.ok(get(600).snow < get(602).snow);
});
