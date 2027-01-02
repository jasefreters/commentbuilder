// v3.22.16 (Bundle G, make failures visible): the save light no longer says "Saved" when the browser stored nothing; a
// short message (with Reload) says when something goes wrong; the "not reached the cloud" banner has Try again.
const { test, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { openApp, seedClass, settle, fakeCloud, closeBrowser, browser } = require('./helpers');
after(closeBrowser);

const label = page => page.evaluate(() => ({
  text: document.getElementById('saveLabel').textContent, error: document.getElementById('saveDot').classList.contains('error'),
  banner: (b => b && b.classList.contains('show') ? { mode: b.dataset.mode, msg: b.querySelector('.sb-msg').textContent,
    buttons: [...b.querySelectorAll('button')].filter(x => !x.hidden).map(x => x.textContent) } : null)(document.getElementById('syncBanner')),
  toast: document.getElementById('toast').textContent }));
const blockStorage = page => page.evaluate(() => {
  window.__put = IDBObjectStore.prototype.put; window.__set = Storage.prototype.setItem;
  const no = () => { throw new DOMException('full', 'QuotaExceededError'); };
  IDBObjectStore.prototype.put = no; Storage.prototype.setItem = no;
});
const unblockStorage = page => page.evaluate(() => { IDBObjectStore.prototype.put = window.__put; Storage.prototype.setItem = window.__set; });

test('storage refused: "Not saved on this device" and the backup banner once; storage back: Saved again', async () => {
  const page = await openApp();
  await seedClass(page);
  await page.evaluate(() => autoSave()); await settle(page, 300);
  let r = await label(page);
  assert.match(r.text, /^Saved/, 'a normal save still says Saved');
  assert.strictEqual(r.banner, null);

  await blockStorage(page);
  await page.evaluate(() => { cur().name = cur().name; autoSave(); }); await settle(page, 300);
  r = await label(page);
  assert.strictEqual(r.text, 'Not saved on this device');
  assert.strictEqual(r.error, true, 'red dot');
  assert.strictEqual(r.banner.mode, 'device');
  assert.match(r.banner.msg, /isn’t letting the app save/);
  assert.deepStrictEqual(r.banner.buttons, ['Download backup', 'Dismiss']);
  await page.click('#syncBanner .sb-no');
  await page.evaluate(() => autoSave()); await settle(page, 300);
  r = await label(page);
  assert.strictEqual(r.banner, null, 'the banner shows once a session');
  assert.strictEqual(r.text, 'Not saved on this device');

  await unblockStorage(page);
  await page.evaluate(() => autoSave()); await settle(page, 300);
  r = await label(page);
  assert.match(r.text, /^Saved/);
  assert.strictEqual(r.error, false);
  assert.strictEqual(r.toast, 'Saving on this device again.');
  const same = await page.evaluate(async () => JSON.stringify((await idbGet(_yk('rcb_session'))).students) === JSON.stringify(buildSession().students));
  assert.strictEqual(same, true, 'the class is in IndexedDB again');
  assert.deepStrictEqual(page.errors, []);
});

test('something goes wrong: one message with Reload, at most once a minute', async () => {
  const page = await openApp();
  await seedClass(page);
  await page.evaluate(() => {
    const b = document.createElement('button'); b.id = 'boom'; b.textContent = 'boom';
    window._testBoom = () => { throw new Error('test boom'); };   // v3.22.54: inline handlers are blocked by the page's security policy
    b.setAttribute('data-on-click', '_testBoom()'); document.body.appendChild(b);
  });
  await page.click('#boom'); await settle(page, 200);
  let r = await page.evaluate(() => ({ text: document.getElementById('toast').textContent, btn: (document.querySelector('#toast .toast-btn') || {}).textContent }));
  assert.match(r.text, /^Something went wrong with that\. Your work is saved\./);
  assert.strictEqual(r.btn, 'Reload');
  await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
  await page.click('#boom'); await settle(page, 200);
  r = await page.evaluate(() => document.getElementById('toast').textContent);
  assert.strictEqual(r, '', 'no second message within a minute');
  assert.strictEqual(page.errors.length, 2);
});

test('no message for a dropped connection, a browser add-on or another page', async () => {
  const page = await openApp();
  await seedClass(page);
  const r = await page.evaluate(() => {
    document.getElementById('toast').textContent = '';
    dispatchEvent(new ErrorEvent('error', { message: 'TypeError: Failed to fetch', filename: location.href }));
    dispatchEvent(new ErrorEvent('error', { message: 'boom', filename: 'chrome-extension://abc/content.js' }));
    dispatchEvent(new ErrorEvent('error', { message: 'boom', filename: 'https://example.com/x.js' }));
    return document.getElementById('toast').textContent;
  });
  assert.strictEqual(r, '');
});

test('no message in the demo', async () => {
  const b = await browser(), ctx = await b.newContext();
  await ctx.route(/^https?:\/\//, r => r.abort());
  const p = await ctx.newPage();
  await p.goto('file://' + path.resolve(__dirname, '..', 'demo.html'));
  await p.evaluate(() => { const b = document.createElement('button'); b.id = 'boom'; window._testBoom = () => { throw new Error('demo boom'); }; b.setAttribute('data-on-click', '_testBoom()'); document.body.appendChild(b); });
  await p.click('#boom', { force: true }); await p.waitForTimeout(200);
  assert.doesNotMatch(await p.evaluate(() => document.getElementById('toast').textContent), /Something went wrong/);
  await ctx.close();
});

test('cloud banner: shows after 2 minutes; Try again offline keeps it; Try again online clears it', async () => {
  const cloud = fakeCloud();
  const page = await openApp({ cloud });
  await seedClass(page);
  await page.evaluate(() => { setCloudUser('tester'); setCloudPin('abcd12'); });
  await page.evaluate(() => autoSave()); await settle(page, 300);
  cloud.offline = true;
  await page.evaluate(() => { cur().name = cur().name; autoSave(); _dirtySince = Date.now() - 180000; _lastBannerAt = 0; _lastCloudTry = Date.now(); syncWatch(); });
  let r = await label(page);
  assert.strictEqual(r.banner.mode, 'cloud');
  assert.deepStrictEqual(r.banner.buttons, ['Try again', 'Download backup', 'Dismiss']);

  await page.click('#syncBanner .sb-try'); await settle(page, 600);
  r = await label(page);
  assert.ok(r.banner, 'still offline: the banner stays');
  assert.match(r.toast, /Cloud sync failed/);
  assert.strictEqual(await page.evaluate(() => document.querySelector('#syncBanner .sb-try').textContent), 'Try again');

  cloud.offline = false;
  const savesBefore = cloud.saves;
  await page.click('#syncBanner .sb-try'); await settle(page, 600);
  r = await label(page);
  assert.ok(cloud.saves > savesBefore, 'Try again saved to the cloud');
  assert.strictEqual(r.banner, null, 'back online: the banner is gone');
  assert.strictEqual(await page.evaluate(() => _dirtySince), null);
  assert.match(r.toast, /Synced to cloud|Back in sync/);
});

test('the device warning wins: a cloud success does not hide it', async () => {
  const cloud = fakeCloud();
  const page = await openApp({ cloud });
  await seedClass(page);
  await page.evaluate(() => { setCloudUser('tester'); setCloudPin('abcd12'); });
  // v3.22.18: a good save still in flight when storage fails must not hide the warning when it finishes
  await page.evaluate(() => autoSave());
  await blockStorage(page);
  await page.evaluate(() => autoSave()); await settle(page, 300);
  let r = await label(page);
  assert.ok(r.banner, 'the warning stays even when an older, good save finishes late');
  assert.strictEqual(r.banner.mode, 'device');
  assert.match(r.banner.msg, /still saving to the cloud/);
  await page.evaluate(async () => { await cloudSave(false); showSyncBanner(); });
  r = await label(page);
  assert.strictEqual(r.banner.mode, 'device');
  await unblockStorage(page);
});
