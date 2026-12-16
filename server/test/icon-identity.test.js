import test from 'node:test';
import assert from 'node:assert/strict';
import { appKey } from '../src/apps.js';
import { db } from '../src/db.js';
import { storeIcons, iconFor,resetIcons } from '../src/app-icons.js';

// Structurally valid fixture as accepted by ingest; no real images or application names
// beyond well-known executable IDs needed to prove the shared-label collision.
function png(width,marker) {
 const bytes=Buffer.alloc(56);
 bytes.set(Buffer.from('89504e470d0a1a0a','hex'));
 bytes.writeUInt32BE(13,8);bytes.write('IHDR',12);bytes.writeUInt32BE(width,16);
 bytes.writeUInt32BE(width,20);bytes[25]=marker;bytes.write('IEND',bytes.length-8);
 return bytes.toString('base64');
}
const ids=['cmd.exe','powershell.exe','windowsterminal.exe'];
const capture=(device,app,width,marker)=>storeIcons(device,[{app,png:png(width,marker)}],new Set([app]));
test('same-device raw executables do not share the icon of a grouped label',()=>{
 assert.equal(new Set(ids.map(appKey)).size,1);
 assert.equal(capture('pc',ids[0],96,1),1);
 const cmd=iconFor(ids[0],'pc');assert.ok(cmd);
 assert.equal(capture('pc',ids[1],96,2),1);
 const shell=iconFor(ids[1],'pc');assert.ok(shell);assert.notEqual(shell,cmd);
 assert.equal(iconFor(ids[0],'pc'),cmd);
 assert.equal(iconFor(ids[2],'pc'),null);
 assert.equal(capture('pc',ids[2],96,3),1);
 const terminal=iconFor(ids[2],'pc');assert.ok(terminal);assert.notEqual(terminal,shell);
 assert.equal(iconFor(ids[1],'pc'),shell);
 assert.equal(capture('pc',ids[0],16,4),0);
 assert.equal(iconFor(ids[0],'pc'),cmd);
 assert.equal(capture('pc',ids[0],96,5),1);
 assert.notEqual(iconFor(ids[0],'pc'),cmd);
 assert.equal(iconFor(ids[2],'other'),null);
 assert.equal(iconFor('终端','pc'),null);
 resetIcons();
 assert.equal(iconFor(ids[2],'pc'),terminal);

});

import { summarize } from '../src/activity.js';
import { decorateSummary } from '../src/app-icons.js';
import { createHash } from 'node:crypto';
import { crc32,deflateSync } from 'node:zlib';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { config } from '../src/config.js';
import { registerApi } from '../src/api.js';
import { signSession } from '../src/util.js';

function realPng(width,marker) {
 const parts=[Buffer.from('89504e470d0a1a0a','hex')];
 function chunk(type,body){
  const head=Buffer.alloc(8), crc=Buffer.alloc(4);
  head.writeUInt32BE(body.length);head.write(type,4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4),body])));
  parts.push(head,body,crc);
 }
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(width);hdr.writeUInt32BE(width,4);hdr[8]=8;hdr[9]=2;
 const scan=Buffer.alloc(width*(width*3+1));
 for(let y=0;y<width;y++)scan.fill(marker,1+y*(width*3+1),(y+1)*(width*3+1));
 chunk('IHDR',hdr);chunk('IDAT',deflateSync(scan));chunk('IEND',Buffer.alloc(0));
 return Buffer.concat(parts);
}

test('legacy known source remains exact; grouped summary stays grouped and suppresses mixed icons',async t=>{
 const bytes=realPng(96,70);
 const legacy=createHash('sha256').update(bytes).digest('hex');
 db.prepare('INSERT INTO app_icons(device_id,app_key,raw_app,hash,png,updated_at) VALUES(?,?,?,?,?,?)')
   .run('old-pc',appKey('cmd.exe'),'cmd.exe',legacy,bytes,Date.now()-10000);
 resetIcons();
 assert.equal(iconFor('cmd.exe','old-pc'),legacy);
 assert.equal(iconFor('powershell.exe','old-pc'),null);
 assert.equal(iconFor('cmd.exe','other-pc'),null);
 const upload=realPng(16,100);
 assert.equal(storeIcons('old-pc',[{app:'cmd.exe',png:upload.toString('base64')}],new Set(['cmd.exe'])),1);
 assert.equal(iconFor('cmd.exe','old-pc'),legacy);
 const segments=[
  {kind:'activity',device:'old-pc',app:'cmd.exe',start:0,end:30000,role:'primary'},
  {kind:'activity',device:'old-pc',app:'powershell.exe',start:30000,end:60000,role:'primary'},
  {kind:'activity',device:'old-pc',app:'windowsterminal.exe',start:60000,end:90000,role:'primary'},
 ];
 const group=summarize(segments,0,90000);
 decorateSummary(group);
 assert.equal(group.apps.length,1);
 assert.equal(group.apps[0].foregroundMs,90000);assert.equal(group.apps[0].ms,90000);
 assert.equal(group.apps[0].icon,null);assert.equal(group.apps[0].devices[0].icon,null);
 assert.doesNotMatch(JSON.stringify(group),/iconSourceRaw/);
 const single=summarize(segments.slice(0,1),0,90000);decorateSummary(single);
 assert.equal(single.apps[0].icon,legacy);
 const app=Fastify();
 t.after(()=>app.close());
 Object.assign(config,{authDisabled:false,admins:['fixture-admin']});
 await app.register(cookie);
 await app.register(registerApi,{weatherStore:{read:()=>({})}});
 const get=(hash,cookies,tag)=>app.inject({url:'/api/icons/'+hash,cookies,headers:tag?{'if-none-match':tag}:{}});
 assert.equal((await get(legacy,{})).statusCode,401);
 const auth={ads_session:signSession({role:'admin',user:{openId:'fixture-admin'},exp:Date.now()+60000})};
 const first=await get(legacy,auth);
 assert.equal(first.statusCode,200);assert.deepEqual(first.rawPayload,bytes);
 assert.equal((await get(legacy,auth,first.headers.etag)).statusCode,304);
 const updated=realPng(96,106);
 assert.equal(storeIcons('old-pc',[{app:'cmd.exe',png:updated.toString('base64')}],new Set(['cmd.exe'])),1);
 const newHash=iconFor('cmd.exe','old-pc');
 assert.notEqual(newHash,legacy);
 const second=await get(newHash,auth,first.headers.etag);
 assert.equal(second.statusCode,200);assert.deepEqual(second.rawPayload,updated);
});
test.after(()=>db.close());
