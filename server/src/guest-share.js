import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { currentStatus } from './merge.js';
import { requestLanguage } from './ui-language.js';

const derive = promisify(scrypt);
const cookie = '__Secure-cike_share';
const ttlSeconds = 2 * 60 * 60;
const pagePolicy = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
// no-store does not invalidate an open page or every frozen browser snapshot.
// Conceal on blur/hide, then recheck once on return. No timers or polling.
const returnGuard = "let paused=false,checking=false;const pause=()=>{paused=true;const s=document.querySelector('.state');if(s)s.hidden=true};const resume=()=>{if(!paused||checking||document.visibilityState!=='visible')return;checking=true;location.reload()};addEventListener('blur',pause);addEventListener('focus',resume);document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else if(document.hasFocus())resume()});addEventListener('pagehide',e=>{if(e.persisted)pause()});addEventListener('pageshow',e=>{if(e.persisted){pause();resume()}});if(document.hidden)pause();";
const returnGuardSha = createHash('sha256').update(returnGuard).digest('base64');
const words = {
  'zh-CN': {title:'此刻 · 访客状态', summary:'只展示当前活动状态，不包含身份、应用或历史。', secret:'访客密码', enter:'查看状态',
    deny:'无法进入，请检查访客密码。', wait:'尝试过多，请稍后再试。', refresh:'刷新状态', exit:'退出访客查看',
    active:'正在使用', idle:'暂时空闲', away:'当前不在', hidden:'当前未分享状态', owner:'飞书登录'},
  en: {title:'Cike · Guest status', summary:'Shows current activity status only. No identities, apps, or history.',
    secret:'Guest password', enter:'View status', deny:'Could not enter. Check the guest password.', wait:'Too many attempts. Try again later.',
    refresh:'Refresh status', exit:'Leave guest view', active:'Active', idle:'Idle', away:'Away', hidden:'Status is not shared', owner:'Sign in with Feishu'}
};

function page(req, reply, { state, locked=false, alert, canLeave=false }={}) {
  const lang=requestLanguage(req), w=words[lang];
  // Only fixed translations and the allowlisted enum reach HTML. No device fields.
  const body=locked
    ? `<form action="/share/password" method="post"><label for="share-password">${w.secret}</label>
       <input id="share-password" name="password" type="password" autocomplete="current-password" required maxlength="256">
       <button type="submit">${w.enter}</button></form>`
    : `<p class="state">${w[state]}</p><a href="/share">${w.refresh}</a>
       ${canLeave?`<form action="/share/logout" method="post"><button type="submit">${w.exit}</button></form>`:''}`;
  if (!locked) reply.header('Content-Security-Policy', pagePolicy + "; script-src 'sha256-" + returnGuardSha + "'");
  return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="${lang}"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${w.title}</title>
    <style>:root{color-scheme:light dark;--sky:#edf3fa;--card:#f9fcff;--text:#152d49;--muted:#40566c;--line:#b9ccdf;--link:#145183}
    *{box-sizing:border-box}body{font:16px system-ui;margin:0;padding:20px;display:grid;min-height:100vh;place-items:center;background:var(--sky);color:var(--text)}
    main{max-width:31rem;width:100%;padding:clamp(18px,6vw,32px);line-height:1.55;background:var(--card);border:1px solid var(--line);border-radius:24px}
    h1{font-size:1.5rem;margin:0 0 .5rem}p{color:var(--muted)}.state{font-size:1.35rem;font-weight:650;color:var(--text);border-block-start:1px solid var(--line);padding-top:1rem}
    form{display:grid;gap:8px;margin:16px 0}input,button,a{padding:9px 12px;font:inherit;border-radius:10px}
    a{display:inline-block;margin:4px 8px 0 0;color:var(--link)}button{border:1px solid var(--line);background:var(--sky);color:var(--text)}
    :focus-visible{outline:3px solid var(--link);outline-offset:2px}
    @media(prefers-color-scheme:dark){:root{--sky:#132031;--card:#192a40;--text:#f0f5fc;--muted:#c1d4ea;--line:#4d6b8b;--link:#a9d9ff}}</style>
    <main><h1>${w.title}</h1><p>${w.summary}</p>${alert?`<p role="alert">${w[alert]}</p>`:''}${body}<a href="/auth/login">${w.owner}</a></main>${locked?"":`<script>${returnGuard}</script>`}</html>`);
}

export async function registerGuestShare(app, { readStatus=currentStatus, settings=()=>config.guestShare,
  clock=()=>Date.now(), origin=()=>config.baseUrl }={}) {
  // This signing key is guest-only and process-local. Restarting after any setting
  // change revokes all old guest cookies; they cannot log into the main dashboard.
  const signKey=randomBytes(32);
  const sign=value=>createHmac('sha256',signKey).update(value).digest('hex');
  const opts={path:'/share',httpOnly:true,secure:true,sameSite:'strict'};
  function authorized(req, policy) {
    const token=req.cookies[cookie];
    if (!/^[0-9]{10,15}\.[a-f0-9]{64}$/.test(token??'')) return false;
    const [expires, mac]=token.split('.');
    const expiry=Number(expires), now=clock();
    return expiry>now && expiry<=now+ttlSeconds*1000 &&
      timingSafeEqual(Buffer.from(mac,'hex'),Buffer.from(sign(expires+'\0'+policy.passwordHash),'hex'));
  }
  // Bounded distinct-peer state, fixed global KDF work. Don't key rate limits
  // on an arbitrary X-Forwarded-For. Behind an untrusted proxy peers share a budget.
  const windowMs=60_000;
  let windowStart=0, globalAttempts=0, inflight=0;
  const attempts=new Map();
  function canAttempt(req) {
    const now=clock();
    if (now<windowStart || now-windowStart>=windowMs) {windowStart=now;globalAttempts=0;attempts.clear();}
    const peer=req.raw.socket.remoteAddress??'unknown', used=attempts.get(peer)??0;
    if (used>=8||globalAttempts>=48||inflight>=2) return false;
    attempts.set(peer,used+1);globalAttempts++;
    return true;
  }
  function sameOrigin(req) {
    const from=req.headers.origin, site=req.headers['sec-fetch-site'];
    return from===origin() && (site===undefined || site==='same-origin');
  }

  app.addHook('onRequest', async (_req,reply)=>{
    reply.header('Cache-Control','private, no-store').header('Referrer-Policy','same-origin')
      .header('X-Robots-Tag','noindex, nofollow, noarchive').header('X-Content-Type-Options','nosniff')
      .header('Content-Security-Policy',pagePolicy);
  });
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_req,body,done)=>done(null,new URLSearchParams(body)));
  app.get('/share',async(req,reply)=>{
    const policy=settings()??{mode:'off'};
    if (policy.mode==='off') return reply.code(404).send();
    const locked=policy.mode==='password'&&!authorized(req,policy);
    if (locked) return page(req,reply,{locked});
    const data=readStatus();
    const state=data.stealth?'hidden':data.status==='active'?'active':data.status==='idle'?'idle':'away';
    return page(req,reply,{state,canLeave:policy.mode==='password'});
  });
  app.post('/share/password',{bodyLimit:1024},async(req,reply)=>{
    const policy=settings();
    if (policy?.mode!=='password') return reply.code(404).send();
    if (!sameOrigin(req)) return reply.code(403).send();
    const submitted=req.body;
    const password=submitted instanceof URLSearchParams && submitted.getAll('password').length===1?submitted.get('password'):null;
    if (password===null || Buffer.byteLength(password,'utf8')>256) return reply.code(400).send();
    if (!canAttempt(req)) return page(req,reply.code(429).header('Retry-After','60'),{locked:true,alert:'wait'});
    let ok=false;
    const [,salt,digest]=policy.passwordHash.split(':');
    inflight++;
    try {ok=timingSafeEqual(await derive(password,Buffer.from(salt,'hex'),32),Buffer.from(digest,'hex'));}
    finally {inflight--;}
    if (!ok) return page(req,reply.code(401),{locked:true,alert:'deny'});
    if(settings()?.passwordHash!==policy.passwordHash || settings()?.mode!=='password') return reply.code(403).send();
    const expires=String(clock()+ttlSeconds*1000);
    return reply.setCookie(cookie,expires+'.'+sign(expires+'\0'+policy.passwordHash),{...opts,maxAge:ttlSeconds}).code(303).redirect('/share');
  });
  app.post('/share/logout',{bodyLimit:1024},async(req,reply)=>{
    if (settings()?.mode!=='password') return reply.code(404).send();
    if (!sameOrigin(req)) return reply.code(403).send();
    return reply.clearCookie(cookie,opts).code(303).redirect('/share');
  });
}
