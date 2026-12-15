import test from 'node:test';
import assert from 'node:assert/strict';
import { bilingual, languageFor } from '../src/locale.ts';
import { dateKey, midnight, fmtDur, fmtDay, fmtClock, ago } from '../src/api.ts';

test('explicit preference wins and browser language is used only for system', () => {
  assert.equal(languageFor('en', 'zh-Hans-CN'), 'en');
  assert.equal(languageFor('zh-CN', 'en-US'), 'zh-CN');
  assert.equal(languageFor('system', 'zh-TW'), 'zh-CN');
  assert.equal(languageFor('system', 'zh_Hant_HK'), 'zh-CN');
  assert.equal(languageFor('system', 'ms-MY'), 'en');
  assert.equal(languageFor('invalid-cookie', 'en-GB'), 'en');
  assert.equal(languageFor(null, null), 'en');
});
test('authored data is not translated and switching locale does not change physical time', () => {
  assert.equal(bilingual('设备离线','Device offline','en'),'Device offline');
  assert.equal(bilingual('设备离线','Device offline','zh-CN'),'设备离线');
  const t=Date.parse('2026-12-15T16:04:00Z');
  assert.equal(dateKey(t),'2026-12-16');
  assert.equal(midnight('2026-12-16'),t-240000);
  assert.equal(fmtClock(t,'en'),'00:04');
  assert.equal(fmtClock(t,'zh-CN'),'00:04');
  assert.match(fmtDay(t,'en'),/Dec/);
  assert.match(fmtDay(t,'zh-CN'),/12月/);
  assert.equal(fmtDur(900,'en'),'< 1 min');
  assert.equal(fmtDur(900,'zh-CN'),'不足 1 分');
  assert.equal(fmtDur(65*60000,'en'),'1 hr 5 min');
  assert.equal(fmtDur(65*60000,'zh-CN'),'1 小时 5 分');
  assert.equal(ago(125000,'en'),'2 min ago');
});
