import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { config } from '../src/config.js';
import { signSession } from '../src/util.js';

Object.assign(config, {dataFile: ':memory:', authDisabled: false, sessionSecret: 'fixture-key', deviceKeys: {fixture:'test-key'}, admins:['owner'],allowedUsers:['member']});
const { db, setSetting } = await import('../src/db.js');
const { registerIngest } = await import('../src/ingest.js');
const { registerApi } = await import('../src/api.js');

test('Beijing stealth schedule gates ingest, realtime, and family sharing at the same instant', async t => {
  const app = Fastify();
  const SystemDate = globalThis.Date;
  let now = SystemDate.parse('2026-12-15T00:00:00Z');
  globalThis.Date = class extends SystemDate {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  t.after(async () => { globalThis.Date = SystemDate; await app.close(); db.close(); });
  await app.register(cookie);
  const weatherStore = { read: () => ({}) };
  await app.register(registerIngest, {weatherStore});
  await app.register(registerApi, {weatherStore});
  const credentials = (openId,role) => ({ads_session:signSession({role,user:{openId},exp:now+60000})});
  setSetting('member_see_live',true);
  setSetting('status_share',{date:'2026-12-15',kind:'sentence',text:'Synthetic note',publishedAt:null});
  const run = async (time, schedule, manual, hidden) => {
    now = SystemDate.parse(time);
    setSetting('stealth',manual);
    setSetting('stealth_schedule',schedule);
    const before = db.prepare('SELECT count(*) AS n FROM events').get().n;
    const ingest = await app.inject({method:'POST',url:'/api/ingest/sample',
      headers:{'x-device-id':'fixture','x-device-key':'test-key'},
      payload:{samples:[{ts:now,app:'fixture-player'}]}});
    assert.equal(ingest.statusCode,200,ingest.body);
    assert.equal(ingest.json().private,Number(hidden),time+' ingest');
    assert.equal(db.prepare('SELECT count(*) AS n FROM events').get().n,before+Number(!hidden),time+' database');
    for (const cookies of [credentials('owner','admin'),credentials('member','member'),
      {...credentials('owner','admin'),ads_as_member:'1'}]) {
      const response=await app.inject({url:'/api/current',cookies});
      assert.equal(response.statusCode,200,response.body);
      const current=response.json();
      assert.equal(current.stealth,hidden,time+' realtime');
      assert.equal(current.dailyShare?.text,hidden?undefined:'Synthetic note',time+' shared note');
    }
  };
  const night={start:'23:00',end:'07:00'};
  const day={start:'08:30',end:'09:30'};
  await run('2026-12-15T14:59:59Z',night,false,false);
  await run('2026-12-15T15:00:00Z',night,false,true);
  await run('2026-12-15T15:59:59Z',night,false,true);
  await run('2026-12-15T16:00:00Z',night,false,true);
  await run('2026-12-15T22:59:59Z',night,false,true);
  await run('2026-12-15T23:00:00Z',night,false,false);
  await run('2026-12-16T00:29:59Z',day,false,false);
  await run('2026-12-16T00:30:00Z',day,false,true);
  await run('2026-12-16T01:29:59Z',day,false,true);
  await run('2026-12-16T01:30:00Z',day,false,false);
  await run('2026-12-16T02:00:00Z',null,true,true);
  await run('2026-12-16T02:01:00Z',null,false,false);
});
