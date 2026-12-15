import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authMessage, requestLanguage } from '../src/ui-language.js';
const req = (language, choice) => ({ headers: { 'accept-language': language }, cookies: { cike_locale: choice } });
test('auth display language respects explicit choice and quality ordering only', () => {
  assert.equal(requestLanguage(req('zh-TW,en;q=.8', 'en')), 'en');
  assert.equal(requestLanguage(req('en,zh;q=.4', 'zh-CN')), 'zh-CN');
  assert.equal(requestLanguage(req('en;q=.5,zh-Hant;q=.9')), 'zh-CN');
  assert.equal(requestLanguage(req('ja,zh;q=.6')), 'en');
  assert.equal(requestLanguage(req('zh;q=0,*;q=1','<zh>')), 'en');
  assert.equal(requestLanguage(req(undefined)), 'en');
});
test('auth error text is fixed except escaped request id', () => {
  const original = '"><script>sentinel</script>';
  const localized = authMessage(req('en'), 'pending', original);
  assert.match(localized.detail, /&lt;script&gt;sentinel/);
  assert.ok(!localized.detail.includes(original));
  assert.equal(authMessage(req('zh'), 'previewAdmin').retry, '重新登录');
});
