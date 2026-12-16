import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { config } from '../src/config.js';
import { db } from '../src/db.js';
import { registerAuth } from '../src/auth.js';
import { registerApi } from '../src/api.js';

test('first administrator is the exact app-scoped Feishu user_info open_id', async t => {
  const app=Fastify();
  const fetchBefore=globalThis.fetch;
  t.after(async()=>{globalThis.fetch=fetchBefore;await app.close();db.close();});
  const owner='ou_fixture_owner_for_this_app', otherApp='ou_fixture_same_user_other_app';
  const email='fixture@example.invalid';
  Object.assign(config,{baseUrl:'https://moment.example.org',admins:[owner],allowedUsers:[],
    feishu:{appId:'cli_fixture',appSecret:'unused-fixture-secret'}});
  let returnedId=otherApp;
  let requests=0;
  globalThis.fetch=async (target,options)=>{
    requests++;
    if(target==='https://open.feishu.cn/open-apis/authen/v2/oauth/token'){
      const body=JSON.parse(options.body);
      assert.equal(body.client_id,'cli_fixture');
      assert.equal(body.redirect_uri,'https://moment.example.org/auth/callback');
      return new Response(JSON.stringify({access_token:'fixture-user-token'}));
    }
    assert.equal(target,'https://open.feishu.cn/open-apis/authen/v1/user_info');
    assert.equal(options.headers.authorization,'Bearer fixture-user-token');
    return new Response(JSON.stringify({data:{open_id:returnedId,email,name:'Fixture operator'}}));
  };
  await app.register(cookie);
  await app.register(registerAuth);
  await app.register(registerApi,{weatherStore:{read:()=>({})}});
  const callback=async()=>{
    const start=await app.inject({url:'/auth/login'});
    assert.equal(start.statusCode,302);
    const redirect=new URL(start.headers.location);
    assert.equal(redirect.searchParams.get('app_id'),'cli_fixture');
    const state=start.cookies.find(c=>c.name==='ads_state').value;
    return app.inject({url:'/auth/callback?code=fixture&state='+state,cookies:{ads_state:state}});
  };
  for(const notOwner of [otherApp,email]){
    returnedId=notOwner;
    const refused=await callback();
    assert.equal(refused.statusCode,200);
    assert.equal(refused.cookies.some(c=>c.name==='ads_session'),false);
    assert.doesNotMatch(refused.body,/ou_fixture|fixture@example\.invalid|fixture-user-token/);
    assert.equal((await app.inject({url:'/api/settings'})).statusCode,401);
  }
  returnedId=owner;
  const accepted=await callback();
  assert.equal(accepted.statusCode,302);
  const session=accepted.cookies.find(c=>c.name==='ads_session').value;
  const headers={cookie:'ads_session='+session};
  assert.equal((await app.inject({url:'/auth/me',headers})).json().role,'admin');
  assert.equal((await app.inject({url:'/api/settings',headers})).statusCode,200);
  assert.equal(requests,6);
});
