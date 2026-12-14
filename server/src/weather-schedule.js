const MINUTE=60_000;
const HOUR=60*MINUTE;
export const CHINA_OFFSET=8*HOUR;
export function beijingDay(t) {return new Date(t+CHINA_OFFSET).toISOString().slice(0,10);}
export function weatherInterval(t) {
  const hour=new Date(t+CHINA_OFFSET).getUTCHours();
  return hour>=2&&hour<6 ? 5*MINUTE : 90_000;
}
export function createProviderBudget(db, now=Date.now) {
  db.exec(`CREATE TABLE IF NOT EXISTS weather_provider_budget(
    provider TEXT PRIMARY KEY CHECK(provider IN ('qweather','amap')),
    day TEXT NOT NULL, attempts INTEGER NOT NULL CHECK(attempts>=0)
  ) WITHOUT ROWID`);
  const limits={qweather:950,amap:12};
  const advance=db.prepare(`INSERT INTO weather_provider_budget(provider,day,attempts) VALUES(?,?,1)
    ON CONFLICT(provider) DO UPDATE SET day=excluded.day,
    attempts=CASE WHEN weather_provider_budget.day=excluded.day THEN weather_provider_budget.attempts+1 ELSE 1 END
    WHERE weather_provider_budget.day < excluded.day OR
      (weather_provider_budget.day=excluded.day AND weather_provider_budget.attempts<?)`);
  return provider => Object.hasOwn(limits,provider)&&advance.run(provider,beijingDay(now()),limits[provider]).changes===1;
}
export function scheduledWeather(weather, { interval=weatherInterval, now=Date.now }={}) {
  let firedAt=-Infinity;
  const tick=()=>{
    const at=now();
    if(at-firedAt<interval(at)) return false;
    if(!weather.request('timer')) return false;
    firedAt=at;
    return true;
  };
  const timer=setInterval(tick,5000);
  timer.unref();
  return {tick, close:()=>clearInterval(timer)};
}

export function createProviderChain({qweather,amap,openweather,amapUntil=0,now=Date.now}) {
  return async (grid,fix)=>{
    const q=qweather ? await qweather(grid) : null;
    if(q)return {weather:q};
    const a=amap && now()<amapUntil ? await amap(grid) : null;
    if(a)return {weather:a};
    const o=await openweather(fix,{freshOnly:true});
    return o?.weather ? {weather:{...o.weather,source:'openweather'}} : {weather:null};
  };
}
