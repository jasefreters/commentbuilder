// v3.22.19 (Bundle K, one-store "PR D"): old comment-storage code and other never-called functions are gone; the whole-class safety
// copy from the one-store upgrade is no longer made, and an old one is removed on load to free browser space.
const { test, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { openApp, browser, closeBrowser } = require('./helpers');
after(closeBrowser);

test('the removed functions are gone; the ones still in use are not', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => ({
    gone: ['copyDraft', 'copyComment', 'reviewAndCheck', 'reviewAndPolish', 'saveStudent', 'storeApiKey', 'getProxyUrl'].filter(n => typeof window[n] !== 'undefined'),
    kept: ['copyPublished', 'commentText', 'getFinalCommentText', '_upgradeAll', '_upgradeStudent', 'fdRepeats'].filter(n => typeof window[n] !== 'function'),
  }));
  assert.deepStrictEqual(r, { gone: [], kept: [] });
  assert.deepStrictEqual(page.errors, []);
});

test('an old whole-class safety copy is removed when the app opens; other saved data is left alone', async () => {
  const ctx = await (await browser()).newContext();
  await ctx.route(/^https?:\/\//, r => r.abort());
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('rcb_pre_upgrade_v3', JSON.stringify({ at: 1, why: 'load', students: [{ name: 'Sam' }] }));
    localStorage.setItem('rcb_keep_me', '"yes"');
  });
  const page = await openApp({ context: ctx });
  const r = await page.evaluate(() => ({ safety: localStorage.getItem('rcb_pre_upgrade_v3'), other: localStorage.getItem('rcb_keep_me') }));
  assert.deepStrictEqual(r, { safety: null, other: '"yes"' });
  await ctx.close();
});
