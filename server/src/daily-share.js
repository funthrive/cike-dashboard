import { getSettings, setSetting } from './db.js';
import { memberSees, getIdentity } from './members.js';
import { stealthActive } from './util.js';

const offset = 8 * 3600000;
export const dailyDate = (now = Date.now()) => new Date(now + offset).toISOString().slice(0, 10);
const words = {
  rain:['drizzle','细雨','A light drizzle fell.'], snow:['snowflake','雪花','A snowflake landed on my sleeve.'],
  cloud:['overcast','阴天的','The sky is overcast.'], sun:['sunshine','阳光','The room is full of sunshine.'],
  fog:['mist','薄雾','Mist covered the hills.'], haze:['haze','霾','A haze hung over the city.'],
  storm:['thunder','雷声','We heard thunder.'], study:['focus','专注','Take a moment to focus.'],
  reading:['chapter','章节','I read one chapter today.'], meals:['savor','细细品味','Take time to savor your meal.'],
  outdoors:['stroll','散步','We went for a short stroll.'], quiet:['pause','停一停','Take a short pause.'],
  city:['neighborhood','街区','I took a walk around the neighborhood.'],
};
const bounded = (s, n) => typeof s === 'string' && [...s].length <= n && !/[\p{Cc}\p{Cf}]/u.test(s);
const classify = (s = '') => {
  if (/读书|阅读|图书馆|书页|reading|\bbook\b/i.test(s)) return 'reading';
  if (/实验|复习|学习|上课|专注|\b(?:study|focus)\b/i.test(s)) return 'study';
  if (/晚饭|早餐|午饭|做饭|咖啡|\b(?:meal|coffee)\b/i.test(s)) return 'meals';
  if (/散步|公园|骑行|\b(?:walk|stroll)\b/i.test(s)) return 'outdoors';
  if (/细雨|下雨|雨声|\brain\b/i.test(s)) return 'rain';
  if (/雪花|下雪|\bsnow\b/i.test(s)) return 'snow';
  if (/阳光|晴天|\bsunshine\b/i.test(s)) return 'sun';
  if (/休息|慢一点|停一停|\b(?:rest|pause)\b/i.test(s)) return 'quiet';
  return null;
};
function weatherCategory(code) {
  if (code === 800) return 'sun';
  if (code >= 801 && code <= 804) return 'cloud';
  if (code >= 200 && code < 300) return 'storm';
  if (code >= 300 && code < 600) return 'rain';
  if (code >= 600 && code < 700) return 'snow';
  if (code === 721) return 'haze';
  if ([701,741].includes(code)) return 'fog';
  return null;
}
export function dailyWord(draft, weather, showLocation) {
  if (!draft.wordEnabled) return null;
  const key = (draft.kind === 'sentence' ? classify(draft.text) : null) || classify(draft.event) ||
    (draft.useWeather ? weatherCategory(weather?.code) : null) ||
    (draft.useCity && showLocation && weather?.city ? 'city' : null);
  if (!key) return null;
  const [word, gloss, example] = words[key];
  return { word, gloss, example };
}
export function readDaily(settings, now = Date.now()) {
  if (stealthActive(settings, new Date(now))) return null;
  const entry = settings.daily_share;
  if (!entry || entry.date !== dailyDate(now) || !['mood','sentence','word'].includes(entry.kind)) return null;
  const word = entry.wordLocationDerived && (settings.location_visible === false ||
      (settings.location_source ?? '') !== (entry.locationSource ?? '')) ? null : (entry.word ?? null);
  if (entry.kind === 'word' && !word) return null;
  return { date: entry.date, kind: entry.kind, text: entry.text, word };
}
const neutralWords = [
  ['steady','平稳的','Keep a steady pace.'], ['spark','火花；灵感','A small idea can spark curiosity.'],
  ['gentle','轻柔的','A gentle breeze came through the window.'], ['unfold','展开','Let the day unfold.'],
  ['glimpse','一瞥','I caught a glimpse of the sky.'], ['bright','明亮的','The room is bright.'],
  ['wander','闲逛','We wandered down a quiet street.'], ['balance','平衡','Find a balance that works for you.'],
  ['bloom','开花','The flowers bloom in spring.'], ['rhythm','节奏','I like the rhythm of this song.'],
  ['gather','收集；聚集','We gathered a few ideas.'], ['linger','逗留','We lingered for a few minutes.'],
  ['stride','大步走','She strode across the room.'], ['simple','简单的','Keep the plan simple.'],
  ['wonder','好奇；想知道','I wonder what we will see.'], ['begin','开始','Every day is a chance to begin.'],
  ['soft','柔软的；柔和的','The light was soft.'], ['trace','痕迹','There was a trace of light.'],
  ['settle','安顿；平静下来','It took a moment to settle.'], ['float','漂浮','Leaves float on the water.'],
  ['stretch','伸展','I like to stretch in the morning.'], ['shimmer','闪烁','The water seemed to shimmer.'],
  ['breathe','呼吸','Take a moment to breathe.'], ['tender','柔和的','She gave him a tender smile.'],
  ['fresh','清新的','The air felt fresh.'], ['patient','耐心的','Try to be patient.'],
  ['path','小路','A narrow path led to the garden.'], ['rest','休息','Take a short rest.'],
];
const asWord = ([word,gloss,example]) => ({word,gloss,example});
const NO_WORD_PREFS = Object.freeze({});
let wordMemo;
export function projectDailyShare(status, settings, weatherStore, now = Date.now()) {
  if (status.stealth || stealthActive(settings,new Date(now))) return {...status,dailyShare:null,dailyWord:null};
  const date=dailyDate(now), prior=readDaily(settings,now);
  const share=prior && prior.kind!=='word' ? {date,kind:prior.kind,text:prior.text} : null;
  const prefs=settings.daily_word_preferences ?? NO_WORD_PREFS;
  const locationKey=settings.location_visible!==false ? (settings.location_source??'') : null;
  if (!wordMemo || wordMemo.date!==date || wordMemo.prefs!==prefs ||
      wordMemo.entry!==settings.daily_share || wordMemo.locationKey!==locationKey) {
    const weather=locationKey!==null && (prefs.weather || prefs.city) ? weatherStore?.read()?.weather : null;
    const event=prefs.eventDate===date ? prefs.eventKind : null;
    const topic=(prefs.sentence && share?.kind==='sentence' ? classify(share.text) : null) || event ||
      (prefs.weather ? weatherCategory(weather?.code) : null) || (prefs.city && weather?.city ? 'city' : null);
    const neutral=neutralWords[Math.floor(Date.parse(date)/86400000)%neutralWords.length];
    wordMemo={date,prefs,entry:settings.daily_share,locationKey,word:{date,...(topic ? asWord(words[topic]) : (prefs===NO_WORD_PREFS ? prior?.word : null) ?? asWord(neutral))}};
  }
  return {...status,dailyShare:share,dailyWord:wordMemo.word};
}

export function registerDailyShare(api, weatherStore) {
  const owner = req => getIdentity(req)?.role === 'admin';
  api.post('/api/daily-share', {bodyLimit:4096}, async (req, reply) => {
    if (!owner(req)) return reply.code(403).send({error:'仅本人可编辑'});
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
      return reply.code(400).send({error:'请求无效'});
    const b = req.body, day = dailyDate(), settings = getSettings();
    if (b?.action === 'word-settings') {
      if (!bounded(b.event ?? '',60) || !['weather','city','sentence'].every(k=>typeof b[k]==='boolean'))
        return reply.code(400).send({error:'单词设置无效'});
      const prior=settings.daily_word_preferences;
      const eventKind=b.event ? classify(b.event) : b.keepEvent===true && prior?.eventDate===day ? prior.eventKind : null;
      setSetting('daily_word_preferences',{weather:b.weather,city:b.city,sentence:b.sentence,eventKind,eventDate:day});
      return {saved:true};
    }
    if (b?.action === 'clear') {
      setSetting('daily_share', null);
      return {card:null};
    }
    if (!['publish','preview'].includes(b?.action) || !['mood','sentence'].includes(b.kind) ||
        !bounded(b.text,160) || !b.text.trim())
      return reply.code(400).send({error:'请填写今天的内容（最多 160 字）'});
    const entry = {date:day, kind:b.kind, text:b.text.trim()};
    if (b.action === 'publish') setSetting('daily_share', entry);
    return {card:readDaily({...settings,daily_share:entry}), familyVisible:!!settings.member_see_live &&
      !stealthActive(settings, new Date())};
  });
  api.get('/api/daily-share/settings', async (req, reply) => {
    if (!owner(req)) return reply.code(403).send({error:'仅本人可编辑'});
    const s = getSettings();
    const entry = s.daily_share?.date === dailyDate() && ['mood','sentence'].includes(s.daily_share.kind) ? s.daily_share : null;
    return {draft:entry ? {kind:entry.kind,text:entry.text,wordEnabled:!!entry.word} : null,
      wordPrefs:{weather:!!s.daily_word_preferences?.weather,city:!!s.daily_word_preferences?.city,sentence:!!s.daily_word_preferences?.sentence},
      card:entry ? readDaily(s) : null, familyVisible:!!s.member_see_live && !stealthActive(s,new Date())};
  });
}
