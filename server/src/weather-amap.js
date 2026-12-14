const ORIGIN = 'https://restapi.amap.com';
const HOUR = 3_600_000;

const CODES = new Map(Object.entries({
  '晴':800, '少云':801, '晴间多云':801, '多云':802, '阴':804,
  '雾':741, '轻雾':741, '大雾':741, '浓雾':741, '强浓雾':741, '特强浓雾':741,
  '霾':721, '中度霾':721, '重度霾':721, '严重霾':721,
  '毛毛雨':300, '毛毛雨/细雨':300, '细雨':300, '小雨':500, '阵雨':520,
  '中雨':501, '小雨-中雨':501, '大雨':502, '中雨-大雨':502, '强阵雨':522,
  '暴雨':503, '大暴雨':504, '特大暴雨':504, '雷阵雨':201, '强雷阵雨':202,
  '雷阵雨并伴有冰雹':202, '冻雨':511,
  '阵雪':620, '小雪':600, '中雪':601, '小雪-中雪':601, '大雪':602, '暴雪':602,
  '中雪-大雪':602, '大雪-暴雪':602, '雨夹雪':615, '雨雪天气':615, '阵雨夹雪':615,
}));

function safeName(value) {
  return typeof value === 'string' && value.trim().length <= 40 && !/[\p{Cc}\p{Cf}]/u.test(value) ? value.trim() || null : null;
}

function windMs(value) {
  // Amap reports Beaufort levels (sometimes a range or upper bound), not m/s.
  const speeds = [0.1,0.9,2.5,4.4,6.7,9.4,12.3,15.5,18.9,22.6,26.5,30.6,34.8];
  if (typeof value !== 'string' || !/^(?:≤|≥)?(?:[0-9]|1[0-2])(?:-(?:[0-9]|1[0-2]))?$/.test(value)) return 0;
  const levels = value.match(/\d+/g).map(Number);
  return value.startsWith('≤') || levels.length > 1
    ? speeds[levels[0]] * .5 + speeds[levels[1] ?? 0] * .5 : speeds[levels[0]];
}

// NOAA solar-position approximation for a rough horizon ceremony, not
// advertised as a local sunrise observation. Compute with the same coarse grid.
function solarAt(grid, now) {
  const minute=60_000, day=24*HOUR, shift=8*HOUR;
  const time=new Date(now+shift);
  const y=time.getUTCFullYear();
  const date=Date.UTC(y,time.getUTCMonth(),time.getUTCDate());
  const start=Date.UTC(y,0,1);
  const theta=2*Math.PI*(date-start)/(Date.UTC(y+1,0,1)-start);
  const sin=Math.sin, cos=Math.cos;
  const eq=229.18*(0.000075+0.001868*cos(theta)-0.032077*sin(theta)-0.014615*cos(2*theta)-0.040849*sin(2*theta));
  const dec=.006918-.399912*cos(theta)+.070257*sin(theta)-.006758*cos(2*theta)+.000907*sin(2*theta)
    -.002697*cos(3*theta)+.00148*sin(3*theta);
  const deg=Math.PI/180, lat=Number(grid.lat)*deg;
  const argument=cos(90.833*deg)/(cos(lat)*cos(dec))-Math.tan(lat)*Math.tan(dec);
  if (Math.abs(argument)>1) return null;
  const span=4*Math.acos(argument)/deg;
  const noon=720-4*Number(grid.lon)-eq;
  const sunrise=date+Math.round(noon-span)*minute;
  const sunset=date+Math.round(noon+span)*minute;
  const within=(value)=>value>=date-shift && value<date-shift+day;
  return within(sunrise)&&within(sunset)?{sunrise,sunset}:null;
}

function normalizeLive(payload, now, grid) {
  const live = payload?.status === '1' ? payload?.lives?.[0] : null;
  const code = CODES.get(live?.weather?.trim?.());
  const localTime = live?.reporttime;
  if (code == null || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(localTime ?? '')) return null;
  const report = Date.parse(localTime.replace(' ', 'T') + '+08:00');
  if (!Number.isFinite(report) || report > now + 5*60_000 || now - report > 3*HOUR) return null;
  const clouds = code === 800 ? 0 : code === 801 ? 25 : code === 802 ? 60 : code === 804 ? 100 : code >= 700 ? 28 : 78;
  return { city: safeName(live.city) ?? safeName(live.province), code, clouds, windMs:windMs(live.windpower), solar:solarAt(grid,now), source:'amap' };
}

// No ability to enable production is bundled here. Caller supplies a key whose
// license covers that use. Only coarse grid values are accepted; never a GPS fix.
export function createAmapWeather({ key, request = fetch, now = Date.now, budget = () => true } = {}) {
  if (typeof key !== 'string' || !key.trim()) return null;
  const districtCache = new Map();
  const api = async (path, params, signal) => {
    const u = new URL(path, ORIGIN);
    for (const [k,v] of Object.entries({ ...params, key:key.trim() })) u.searchParams.set(k,v);
    if (!budget('amap')) return null;
    const r = await request(u,{ redirect:'error', signal });
    return r.ok ? r.json() : null;
  };
  return async function readAmap(grid) {
    if (!/^-?\d{1,2}\.\d$/.test(grid?.lat ?? '') || !/^-?\d{1,3}\.\d$/.test(grid?.lon ?? '')) return null;
    // Amap district/weather only covers mainland regions by adcode.
    if (+grid.lat < 17 || +grid.lat > 54 || +grid.lon < 73 || +grid.lon > 135) return null;
    const t = now();
    const signal=AbortSignal.timeout(2300);
    let candidate = districtCache.get(grid.key);
    try {
      if (!candidate || t - candidate.when > 24 * HOUR) {
        const payload = await api('/v3/geocode/regeo',{ location:grid.lon+','+grid.lat, extensions:'base', output:'JSON' },signal);
        const area = payload?.status === '1' ? payload?.regeocode?.addressComponent : null;
        if (!/^\d{6}$/.test(area?.adcode ?? '')) return null;
        candidate = { code:area.adcode, when:t };
        if (districtCache.size >= 16) districtCache.delete(districtCache.keys().next().value);
        districtCache.set(grid.key,candidate);
      }
      return normalizeLive(await api('/v3/weather/weatherInfo',{city:candidate.code,extensions:'base',output:'JSON'},signal),now(),grid);
    } catch { return null; }
  };
}
