import { beijingDay } from './weather-schedule.js';
const CACHE_DAY=24*60*60_000;
const AGE_LIMIT=75*60_000;
const KEYS=new Map([
 ['100',800],['101',801],['102',801],['103',802],['104',804],
 ['150',800],['151',801],['152',801],['153',802],
 ['300',520],['301',522],['302',201],['303',202],['304',202],
 ['305',500],['306',501],['307',502],['308',503],['309',300],
 ['310',503],['311',504],['312',504],['313',511],['314',501],['315',502],
 ['316',503],['317',504],['318',504],['350',520],['351',522],['399',501],
 ['400',600],['401',601],['402',602],['403',602],['404',615],['405',615],
 ['406',615],['407',620],['408',601],['409',602],['410',602],['456',615],
 ['457',620],['499',601],['500',701],['501',741],['502',721],
 ['509',741],['510',741],['511',721],['512',721],['513',721],['514',741],['515',741],
]);
function qCredits(value) {
  if (!Array.isArray(value) || value.length>12 ||
      value.some(x=>typeof x!=='string'||!x.trim()||x.length>500||/[\p{Cc}\p{Cf}]/u.test(x))) return null;
  return [...new Set(value)];
}
function safeCity(value) {
  return typeof value==='string'&& value.trim().length<=40&&!/[\p{Cc}\p{Cf}]/u.test(value)?value.trim()||null:null;
}
function pairFor(day, sunrise, sunset) {
  if (![sunrise,sunset].every(x=>/^\d{2}:\d{2}$/.test(x??'')))return null;
  const pair={sunrise:Date.parse(day+'T'+sunrise+':00+08:00'),sunset:Date.parse(day+'T'+sunset+':00+08:00')};
  return Number.isFinite(pair.sunrise)&&pair.sunset>pair.sunrise?pair:null;
}
export function createQWeather({ key,host,budget=()=>false,request=fetch,now=Date.now }={}) {
 if(!/^[a-f0-9]{32}$/i.test(key??'')||!/^[a-z0-9]+(?:\.[a-z0-9]+)*\.qweatherapi\.com$/i.test(host??''))return null;
 const origin='https://'+host;
 const areas=new Map();
 const get=async(path,params)=>{
   const url=new URL(path,origin);
   for(const [name,value] of Object.entries(params??{}))url.searchParams.set(name,value);
   if(!budget('qweather'))return null;
   const res=await request(url,{headers:{'X-QW-Api-Key':key},redirect:'error',signal:AbortSignal.timeout(2600)});
   return res.ok?res.json():null;
 };
 const revise=(g,cache,t)=>{
   if(!cache.geoJob && t-cache.geoAt>=CACHE_DAY && t-cache.geoTry>=15*60_000) {
     cache.geoTry=t;
     cache.geoJob=get('/geo/v2/city/lookup',{location:g.lon+','+g.lat,number:'1',lang:'zh'})
       .then(json=>{
         const loc=json?.code==='200'?json.location?.[0]:null;
         const city=safeCity(loc?.name);
         if(city&&/^\d{6,12}$/.test(loc?.id??'')) {
           cache.geoAt=now();cache.city=city;cache.cityID=loc.id;
           cache.geoCredits=qCredits([...(json.refer?.sources??[]),...(json.refer?.license??[])])??[];
         }
       })
       .catch(()=>{}).finally(()=>{cache.geoJob=null;});
   }
   const day=beijingDay(t);
   if(cache.cityID&&!cache.sunJob&&cache.sunDay!==day&&t-cache.sunTry>=15*60_000) {
     cache.sunTry=t;
     cache.sunJob=get('/v7/weather/3d',{location:cache.cityID,lang:'zh'})
       .then(json=>{
         const d=json?.code==='200'?json.daily?.find(x=>x.fxDate===day):null;
         const solar=pairFor(day,d?.sunrise,d?.sunset);
         if(solar){
           cache.sunDay=day;cache.solar=solar;
           cache.sunCredits=qCredits([...(json.refer?.sources??[]),...(json.refer?.license??[])])??[];
         }
       })
       .catch(()=>{}).finally(()=>{cache.sunJob=null;});
   }
 };
 return async(grid)=>{
   if(!/^-?\d{1,2}\.\d$/.test(grid?.lat??'')||!/^-?\d{1,3}\.\d$/.test(grid?.lon??''))return null;
   const t=now();
   let cache=areas.get(grid.key);
   if(!cache) {
     if(areas.size>=2)areas.delete(areas.keys().next().value);
     cache={geoAt:-Infinity,geoTry:-Infinity,sunTry:-Infinity,geoCredits:[],sunCredits:[]};
     areas.set(grid.key,cache);
   }
   try {
     const live=await get('/weather/v1/current/'+grid.lat+'/'+grid.lon,{lang:'zh'});
     const code=KEYS.get(live?.condition?.code);
     const cloud=live?.cloudCover;
     const wind=live?.wind?.speed;
     const observed=Date.parse(live?.validTime??'');
     const credits=qCredits(live?.metadata?.attributions);
     if(!code||typeof cloud!=='number'||cloud<0||cloud>1||!Number.isFinite(cloud)||
        !Number.isFinite(wind?.value)||wind.unit!=='m/s'||wind.value<0||wind.value>150||
        !Number.isFinite(observed)||t-observed>AGE_LIMIT||observed>t+10*60_000||!credits)return null;
     revise(grid,cache,t);
     const solar=cache.sunDay===beijingDay(t)?cache.solar:null;
     const attributions=[...new Set([...credits,...cache.geoCredits,...(solar?cache.sunCredits:[])])];
     if(!qCredits(attributions))return null;
     return {source:'qweather',city:cache.city??null,code,clouds:Math.round(cloud*100),
       windMs:wind.value,solar,attributions};
   }catch {return null;}
 };
}
