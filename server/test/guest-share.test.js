import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { config } from '../src/config.js';
import { db, setSetting } from '../src/db.js';
import { registerApi } from '../src/api.js';
import { registerAuth } from '../src/auth.js';
import { registerGuestShare } from '../src/guest-share.js';
import { hashGuestPassword,readGuestShare } from '../src/guest-share-policy.js';
import { signSession } from '../src/util.js';

test('opt-in guest flows are isolated, non-cacheable, expiring and revocable',async t=>{
 const app=Fastify();t.after(async()=>{await app.close();db.close();});
 const origin='https://cike.example.invalid';
 Object.assign(config,{baseUrl:origin,admins:['fixture-owner'],allowedUsers:['fixture-member'],authDisabled:false});
 setSetting('member_see_live',true);
 let policy=readGuestShare(undefined);
 let stealth=false, checks=0, now=1800000000000;
 const sample={status:'active',primary:{name:'SECRET DEVICE',app:'SECRET APP',title:'SECRET TITLE'},
  devices:[{id:'SECRET ID',icon:'a'.repeat(64)}],loc:{lat:112.345},ai:{status:'SECRET AI'},
  dailyShare:{text:'SECRET POST'}};
 await app.register(cookie);
 await app.register(registerAuth);
 await app.register(registerGuestShare,{settings:()=>policy,origin:()=>origin,clock:()=>now,
  readStatus:()=>{checks++;return {...sample,stealth};}});
 await app.register(registerApi,{weatherStore:{read:()=>({})}});
 const view=(cookies={},headers={})=>app.inject({url:'/share',cookies,headers});
 const post=(password,headers={origin},cookies={})=>app.inject({method:'POST',url:'/share/password',cookies,
  headers:{'content-type':'application/x-www-form-urlencoded',...headers},payload:new URLSearchParams({password}).toString()});
 const assertClean=r=>{
  assert.equal(r.headers['cache-control'],'private, no-store');
  assert.equal(r.headers['referrer-policy'],'same-origin');
  assert.match(r.headers['content-security-policy'],/frame-ancestors 'none'/);
  assert.doesNotMatch(r.body,/SECRET|112\.345|[a]{64}|fixture-passphrase/);
 };
 const session=(role,openId)=>({ads_session:signSession({role,user:{openId},exp:Date.now()+60000})});
 const owner=session('admin','fixture-owner'), member=session('member','fixture-member');
 const preview={...owner,ads_as_member:'1'};
 assert.throws(()=>readGuestShare({mode:'password',password:'fixture-passphrase'}));
 assert.throws(()=>readGuestShare({mode:'unknown'}));
 assert.equal((await view()).statusCode,404);
 assert.equal((await post('fixture-passphrase')).statusCode,404);
 assert.equal(checks,0);
 policy=readGuestShare({mode:'public'});
 const anon=await view();
 assert.equal(anon.statusCode,200);assert.match(anon.body,/Active/);assertClean(anon);
 const script=anon.body.match(/<script>(.*?)<\/script>/)?.[1];
 assert.ok(script);
 const scriptHash=createHash('sha256').update(script).digest('base64');
 assert.ok(anon.headers['content-security-policy'].includes("script-src 'sha256-"+scriptHash+"'"));
 assert.match(script,/pagehide.*persisted.*pageshow.*persisted/);
 assert.match(script,/checking.*location\.reload/);
 assert.match(script,/blur.+focus.+visibilitychange/);
 assert.doesNotMatch(script,/setTimeout|setInterval|fetch\(/);
 function guard(startHidden=false) {
  const handlers=new Map(),state={hidden:false};
  let count=0,focus=true;
  const doc={hidden:startHidden,visibilityState:startHidden?'hidden':'visible',hasFocus:()=>focus,
    querySelector:()=>state,addEventListener:(id,fn)=>handlers.set(id,fn)};
  runInNewContext(script,{document:doc,location:{reload:()=>count++},addEventListener:(id,fn)=>handlers.set(id,fn)});
  return {state,count:()=>count,fire:(id,e={})=>handlers.get(id)(e),setVisibility:(hidden,f)=>{doc.hidden=hidden;doc.visibilityState=hidden?'hidden':'visible';focus=f;}};
 }
 const focused=guard();focused.fire('focus');assert.equal(focused.count(),0);
 focused.fire('blur');assert.equal(focused.state.hidden,true);
 focused.setVisibility(true,false);focused.fire('visibilitychange');
 assert.equal(focused.count(),0);
 focused.setVisibility(false,true);focused.fire('visibilitychange');focused.fire('focus');focused.fire('pageshow',{persisted:true});
 assert.equal(focused.count(),1);
 const background=guard(true);
 assert.equal(background.state.hidden,true);assert.equal(background.count(),0);
 background.setVisibility(false,false);background.fire('visibilitychange');assert.equal(background.count(),0);
 background.setVisibility(false,true);background.fire('focus');assert.equal(background.count(),1);
 assert.match((await view({cike_locale:'zh-CN'})).body,/正在使用/);
 assert.equal((await post('fixture-passphrase')).statusCode,404);
 stealth=true; assert.match((await view()).body,/Status is not shared/);stealth=false;
 policy=readGuestShare({mode:'password',passwordHash:await hashGuestPassword('fixture-passphrase')});
 const locked=await view();
 assert.match(locked.body,/type="password"/);assertClean(locked);
 assert.doesNotMatch(locked.body,/<script>/);
 assert.equal((await post('fixture-passphrase',{origin:'https://other.example.invalid'})).statusCode,403);
 assert.equal((await post('fixture-passphrase',{})).statusCode,403);
 const wrong=await post('wrong-password');assert.equal(wrong.statusCode,401);assertClean(wrong);
 const good=await post('fixture-passphrase');assert.equal(good.statusCode,303);assert.equal(good.headers.location,'/share');
 const token=good.cookies[0];
 assert.equal(token.name,'__Secure-cike_share');
 assert.equal(token.path,'/share');assert.ok(token.secure&&token.httpOnly);assert.equal(token.sameSite,'Strict');
 const guest={[token.name]:token.value};
 const granted=await view(guest);assert.match(granted.body,/Active/);assertClean(granted);
 for(const path of ['/api/current','/api/settings','/api/weather','/api/ai/overview','/api/track','/api/icons/'+'a'.repeat(64)]){
  assert.equal((await app.inject({url:path,cookies:guest})).statusCode,401,path);
 }
 assert.equal((await app.inject({url:'/auth/me',cookies:guest})).json().user,null);
 assert.equal((await app.inject({url:'/api/settings',cookies:owner})).statusCode,200);
 assert.equal((await app.inject({url:'/api/current',cookies:member})).statusCode,200);
 assert.equal((await app.inject({url:'/api/current',cookies:preview})).statusCode,200);
 for(const cookies of [member,preview])assert.equal((await app.inject({url:'/api/settings',cookies})).statusCode,403);
 assert.match((await view({[token.name]:token.value.slice(0,-1)+(token.value.endsWith('a')?'b':'a')})).body,/type="password"/);
 const exit=await app.inject({method:'POST',url:'/share/logout',headers:{origin},cookies:guest});
 assert.equal(exit.statusCode,303);assert.equal(exit.cookies[0].maxAge,0);
 const oldPolicy=policy;
 policy=readGuestShare({mode:'password',passwordHash:await hashGuestPassword('another-fixture-passphrase')});
 assert.match((await view(guest)).body,/type="password"/);
 policy=oldPolicy;now+=2*60*60*1000;
 assert.match((await view(guest)).body,/type="password"/);
 for(let i=0;i<8;i++)assert.equal((await post('wrong-password')).statusCode,401);
 const limited=await post('fixture-passphrase');assert.equal(limited.statusCode,429);assertClean(limited);
 policy=readGuestShare({mode:'off'});assert.equal((await view(guest)).statusCode,404);
 assert.equal((await app.inject({url:'/share/attachments/synthetic',cookies:guest})).statusCode,404);
});

test('initial guest password verification cannot grant a session after rotation',async t=>{
 const app=Fastify();t.after(()=>app.close());
 const origin='https://cike.example.invalid';
 const previous=readGuestShare({mode:'password',passwordHash:await hashGuestPassword('fixture-before')});
 const rotated=readGuestShare({mode:'password',passwordHash:await hashGuestPassword('fixture-after')});
 let policy=previous,rotateOnRead=false,statusReads=0;
 await app.register(cookie);
 await app.register(registerGuestShare,{origin:()=>origin,settings:()=>{
  const snapshot=policy;
  // Rotate right after the first policy snapshot, before asynchronous scrypt completes.
  if(rotateOnRead){rotateOnRead=false;policy=rotated;}
  return snapshot;
 },readStatus:()=>{statusReads++;return {status:'active'};}});
 const post=password=>app.inject({method:'POST',url:'/share/password',headers:{origin,
  'content-type':'application/x-www-form-urlencoded'},payload:new URLSearchParams({password}).toString()});
 const get=(cookies={})=>app.inject({url:'/share',cookies});
 const first=await get();assert.match(first.body,/type="password"/);
 rotateOnRead=true;
 const stale=await post('fixture-before');
 assert.equal(stale.statusCode,403);assert.equal(stale.headers['set-cookie'],undefined);
 assert.equal(stale.headers.location,undefined);assert.equal(statusReads,0);
 assert.match((await get()).body,/type="password"/);
 const fresh=await post('fixture-after');
 assert.equal(fresh.statusCode,303);assert.equal(fresh.headers.location,'/share');
 const [session]=fresh.cookies;
 const authorized=await get({[session.name]:session.value});
 assert.match(authorized.body,/Active/);assert.equal(statusReads,1);
});
