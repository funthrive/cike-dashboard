import { createAmapWeather } from './weather-amap.js';
import { createQWeather } from './weather-qweather.js';
import { createProviderBudget, createProviderChain, scheduledWeather, weatherInterval } from './weather-schedule.js';
import { weatherGrid } from './weather-lookup.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { db, getSettings } from './db.js';
import { stealthActive } from './util.js';
import { createWeatherLookup, WEATHER_FIX_MAX_AGE } from './weather-lookup.js';
import { createWeatherSnapshots } from './weather-snapshots.js';

const selectFix = db.prepare(`SELECT device_id,lat,lng,ts,acc FROM locations WHERE ts>=? AND ts<=?
  ORDER BY CASE WHEN device_id=? THEN 0 ELSE 1 END, ts DESC LIMIT 1`);
function getFix(now) {
  const settings = getSettings();
  if (settings.location_visible === false || stealthActive(settings,new Date(now))) return null;
  return selectFix.get(now-WEATHER_FIX_MAX_AGE, now+120_000, settings.location_source ?? '') ?? null;
}
function credential(name) {
  try {
    const directory=process.env.CREDENTIALS_DIRECTORY;
    return directory ? readFileSync(join(directory,name),'utf8').trim() : null;
  } catch { return null; }
}
function jsonCredential(name) {
  try { return JSON.parse(credential(name) ?? 'null'); } catch { return null; }
}
const budget = createProviderBudget(db);
const qConfig = jsonCredential('qweather');
const amapConfig = jsonCredential('amap');
const readPrimary = createQWeather({ key:qConfig?.key,host:qConfig?.host,budget });
const readAmap = createAmapWeather({key:amapConfig?.key,budget});
const readOpenWeather = createWeatherLookup({ apiKey:credential('openweather'), capacity:2 });
const chain=createProviderChain({qweather:readPrimary,amap:readAmap,
  amapUntil:amapConfig?.testUntil ?? 0,openweather:readOpenWeather});
async function providers(fix) {
  const grid=weatherGrid(fix);
  return grid ? chain(grid,fix) : {weather:null};
}

export const weatherSnapshots = createWeatherSnapshots({
  db, getFix, lookup:providers,
  ...(readPrimary ? {refreshMs:weatherInterval,attemptMs:weatherInterval,globalThrottle:true} : {}),
  onError:()=>console.warn('[weather] update deferred'),
});
// Cache-only page reads never perform upstream IO. One in-process timer
// complements collection and visits; all three share one queue and quota.
export const weatherTimer = readPrimary ? scheduledWeather(weatherSnapshots) : null;
