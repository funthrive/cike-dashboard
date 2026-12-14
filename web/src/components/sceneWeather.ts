export type SceneWeather = Readonly<{
  cloud: number;
  rain: number;
  snow: number;
  mist: number;
  haze: number;
  waveSpeed: number;
  label: string | null;
  city: string | null;
}>;

// Only paint controls, never a city name, coordinates, or the original provider payload.
export const CALM_WEATHER: SceneWeather = Object.freeze({
  cloud: 0, rain: 0, snow: 0, mist: 0, haze: 0, waveSpeed: 1, label: null, city: null,
});

const fog = new Set([45, 48]);
const lightRain = new Set([51, 53, 56, 61, 66, 80]);
const heavyRain = new Set([55, 57, 63, 65, 67, 81, 82, 95, 96, 99]);
const snow = new Set([71, 73, 75, 77, 85, 86]);

// WMO codes from the provider; intentionally no lightning or strobes.
export function weatherScene(current: unknown): SceneWeather {
  if (current == null || typeof current !== 'object') return CALM_WEATHER;
  const { weather_code: code, cloud_cover: clouds, wind_speed_10m: wind } =
    current as Record<string, unknown>;
  if (typeof code !== 'number' || !Number.isInteger(code) ||
      typeof clouds !== 'number' || !Number.isFinite(clouds) || clouds < 0 || clouds > 100 ||
      typeof wind !== 'number' || !Number.isFinite(wind) || wind < 0) return CALM_WEATHER;
  if (![0, 1, 2, 3].includes(code) && !fog.has(code) &&
      !lightRain.has(code) && !heavyRain.has(code) && !snow.has(code)) return CALM_WEATHER;
  const rain = heavyRain.has(code) ? 0.72 : lightRain.has(code) ? 0.32 : 0;
  const flakes = snow.has(code) ? (code === 75 || code === 86 ? 0.7 : 0.35) : 0;
  return {
    cloud: Math.round(Math.max(clouds / 100, rain, flakes) * 100) / 100,
    rain,
    snow: flakes,
    mist: fog.has(code) ? 0.5 : 0,
    haze: 0,
    label: null,
    city: null,
    waveSpeed: Math.round((1 + 0.5 * Math.min(wind, 40) / 40) * 100) / 100,
  };
}


// OpenWeather's codes are not WMO codes. 701/741 = mist/fog, 721 = haze
// (not an air-quality measurement). Smoke/dust and sand are not haze.
export type SceneTone = 'sunlit' | 'muted' | 'precipitation';

export function sceneTone(weather: SceneWeather): SceneTone {
  if (weather.rain > 0 || weather.snow > 0) return 'precipitation';
  if (weather.mist > 0 || weather.haze > 0 || weather.label === '阴' ||
      weather.label === '多云' || (weather.label !== '晴' && weather.cloud >= .45)) return 'muted';
  return 'sunlit';
}

const openFog = new Set([701, 741]);
const openLightRain = new Set([200,230,300,301,310,311,313,321,500,511,520]);
const openRain = new Set([201,202,231,232,302,312,314,501,502,503,504,521,522,531]);
const openLightSnow = new Set([600,611,612,615,620]);
const openSnow = new Set([601,602,613,616,621,622]);

export function weatherSceneFromLookup(value: unknown): SceneWeather {
  if (value == null || typeof value !== 'object') return CALM_WEATHER;
  const { weather } = value as Record<string, unknown>;
  if (weather == null || typeof weather !== 'object') return CALM_WEATHER;
  const { city, code, clouds, windMs } = weather as Record<string, unknown>;
  if (typeof code !== 'number' || !Number.isSafeInteger(code) ||
      typeof clouds !== 'number' || !Number.isFinite(clouds) || clouds < 0 || clouds > 100 ||
      typeof windMs !== 'number' || !Number.isFinite(windMs) || windMs < 0 || windMs > 150)
    return CALM_WEATHER;
  const namedCity = typeof city === 'string' && city.trim().length <= 40 && city.trim()
    ? city.trim() : null;
  const data = { cloud: clouds / 100, rain: 0, snow: 0, mist: 0, haze: 0,
    waveSpeed: Math.round((1 + 0.5 * Math.min(windMs * 3.6, 40) / 40) * 100) / 100,
    label: null as string | null, city: namedCity };
  if (openFog.has(code)) Object.assign(data, { mist: .50, label: '雾' });
  else if (code === 721) Object.assign(data, { haze: .42, label: '霾' });
  else if (openLightRain.has(code)) Object.assign(data, { rain: .32, label: code === 511 ? '冻雨' : '小雨' });
  else if (code === 501) Object.assign(data, { rain: .52, label: '中雨' });
  else if (openRain.has(code)) Object.assign(data, { rain: .72, label: '大雨' });
  else if (openLightSnow.has(code)) Object.assign(data, { snow: .35, label: '小雪' });
  else if (code === 601) Object.assign(data, { snow: .52, label: '中雪' });
  else if (openSnow.has(code)) Object.assign(data, { snow: .70, label: '大雪' });
  else if (code === 800) data.label = '晴';
  else if (code >= 801 && code <= 804) data.label = code === 804 ? '阴' : '多云';
  else return CALM_WEATHER;
  data.cloud = Math.max(data.cloud, data.rain, data.snow);
  return data;
}

export function weatherSceneFromOneCall(value: unknown): SceneWeather {
  const current = (value as { current?: { weather?: { id?: unknown }[]; clouds?: unknown; wind_speed?: unknown } })?.current;
  return weatherSceneFromLookup({ weather: {
    code:current?.weather?.[0]?.id, clouds:current?.clouds, windMs:current?.wind_speed,
  } });
}
