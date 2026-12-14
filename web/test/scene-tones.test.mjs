import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneAt } from '../src/components/sceneTime.ts';
import { sceneTone, weatherSceneFromLookup } from '../src/components/sceneWeather.ts';
const c=(code, clouds=0)=>sceneTone(weatherSceneFromLookup({weather:{code,clouds,windMs:3}}));
const time=(h,m=0)=>Date.UTC(2026,11,13,h-8,m);
const bounds={sunrise:6.5,sunset:17.5};
test('clear, overcast/fog/haze, and rain/snow select the three palettes',()=>{
  for(const code of [800,999]) assert.equal(c(code),'sunlit');
  for(const code of [801,802,804,701,741,721]) assert.equal(c(code),'muted');
  for(const code of [501,511,601,622]) assert.equal(c(code),'precipitation');
});
test('three distinct blue palettes keep sunset warmth, night and astronomical geometry',()=>{
  const tones=['sunlit','muted','precipitation'];
  const day=tones.map(t=>sceneAt(time(12),bounds,t));
  const night=tones.map(t=>sceneAt(time(23),bounds,t));
  assert.equal(new Set(day.map(s=>s.palette.sky)).size,3);
  assert.equal(new Set(night.map(s=>s.palette.sky)).size,3);
  const bytes=(color)=>color.slice(1).match(/../g).map(c=>parseInt(c,16));
  for(const [i,t] of tones.entries()){
    const d=day[i], n=night[i];
    for(const col of [d.palette.sky,d.palette.cape,d.palette.depths,d.nearLand,d.shore]){
      const [r,g,b]=bytes(col); assert.ok(b>g && b>r,col);
    }
    assert.ok(bytes(n.palette.sky).reduce((a,b)=>a+b)<bytes(d.palette.sky).reduce((a,b)=>a+b));
    assert.deepEqual(d.sun,day[0].sun);
    assert.deepEqual(n.moon,night[0].moon);
    for(const pair of [[6,30],[17,30]]){
      const [r,g,b]=bytes(sceneAt(time(...pair),bounds,t).palette.horizon);
      assert.ok(r>g && r>b);
    }
  }
});
