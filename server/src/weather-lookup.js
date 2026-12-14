const FRESH_MS = 15 * 60_000;
const STALE_MS = 60 * 60_000;
const RETRY_MS = 20_000;
export const WEATHER_FIX_MAX_AGE = 24 * 3_600_000;
const CITY_MS = 24 * 3_600_000;
const OPENWEATHER = new URL('https://api.openweathermap.org');
const GRID_CAPACITY = 16;
const NONE = Object.freeze({ weather: null });

function finiteIn(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

// Coarsen the authorized existing device fix server-side. Coordinates have one
// decimal (~11 km latitude cell), are never echoed, and are never written to DB.
export function weatherGrid(fix, now = Date.now()) {
  if (!fix || !finiteIn(fix.lat, -90, 90) || !finiteIn(fix.lng, -180, 180) ||
      !finiteIn(fix.ts, now - WEATHER_FIX_MAX_AGE, now + 120_000) ||
      (fix.acc != null && !finiteIn(fix.acc, 0, 20_000))) return null;
  const lat = (Math.round(fix.lat * 10) / 10).toFixed(1);
  const lon = (Math.round(fix.lng * 10) / 10).toFixed(1);
  return { lat, lon, key: lat + ',' + lon };
}

function decodeCurrent(value) {
  const current = value?.current;
  const code = current?.weather?.[0]?.id;
  if (!Number.isInteger(code) || !finiteIn(code, 200, 804) ||
      !finiteIn(current?.clouds, 0, 100) || !finiteIn(current?.wind_speed, 0, 150)) return null;
  const sunrise = Number.isSafeInteger(current.sunrise) ? current.sunrise * 1000 : null;
  const sunset = Number.isSafeInteger(current.sunset) ? current.sunset * 1000 : null;
  const solar = sunrise > 0 && sunset > sunrise && sunset - sunrise < 86_400_000 ? { sunrise, sunset } : null;
  return { code, clouds: current.clouds, windMs: current.wind_speed, solar };
}

function cityName(result) {
  const city = result?.[0];
  const name = city?.local_names?.zh || city?.local_names?.['zh-CN'] || city?.name;
  return typeof name === 'string' && name.trim().length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(name)
    ? name.trim() || null : null;
}

export function createWeatherLookup({ apiKey, request = fetch, now = Date.now, capacity = GRID_CAPACITY } = {}) {
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  const entries = new Map();
  const requestJson = async (path, params) => {
    const url = new URL(path, OPENWEATHER);
    for (const [k,v] of Object.entries({ ...params, appid:key })) url.searchParams.set(k,v);
    const response = await request(url, { redirect: 'error', signal: AbortSignal.timeout(8300) });
    if (!response.ok) throw new Error('weather unavailable');
    return response.json();
  };
  return async function readWeather(fix, { freshOnly = false } = {}) {
    const t = now();
    const grid = key && weatherGrid(fix, t);
    if (!grid) return NONE;
    let entry = entries.get(grid.key);
    if (!entry) {
      if (entries.size >= capacity) {
        const drop = [...entries].find(([, e]) => !e.inflight);
        if (!drop) return NONE;
        entries.delete(drop[0]);
      }
      entry = { weather: null, city: null, cityAt: -Infinity, cityTry: -Infinity, weatherAt: -Infinity, retryAfter: -Infinity, fails: 0, inflight: null, cityInflight: null };
      entries.set(grid.key, entry);
    }
    if (!entry.cityInflight && t - entry.cityAt >= CITY_MS && t - entry.cityTry >= 60_000) {
      entry.cityTry = t;
      const { lat, lon } = grid;
      entry.cityInflight = requestJson('/geo/1.0/reverse', { lat, lon, limit: '1' })
        .then(result => {
          const name = cityName(result);
          if (name) {
            entry.city = name;
            entry.cityAt = now();
          }
        })
        .catch(() => {})
        .finally(() => { entry.cityInflight = null; });
    }
    const out = () => now() - entry.weatherAt < (freshOnly ? FRESH_MS : STALE_MS) && entry.weather
      ? { weather: { city: entry.city, ...entry.weather } } : NONE;
    if (t - entry.weatherAt < FRESH_MS || t < entry.retryAfter) return out();
    if (entry.inflight) return entry.inflight;
    entry.inflight = Promise.resolve().then(async () => {
      const { lat, lon } = grid;
      try {
        // Reverse lookup is optional; it never makes live weather wait.
        const current = await requestJson('/data/3.0/onecall', { lat, lon, units: 'metric', exclude: 'minutely,hourly,daily,alerts' });
        const decoded = decodeCurrent(current);
        if (!decoded) throw new Error('weather unavailable');
        entry.weather = decoded;
        entry.weatherAt = now();
        entry.fails = 0;
      } catch {
        entry.fails = Math.min(entry.fails + 1, 5);
        entry.retryAfter = now() + RETRY_MS * 2 ** (entry.fails - 1);
      } finally {
        entry.inflight = null;
      }
      return out();
    });
    return entry.inflight;
  };
}
