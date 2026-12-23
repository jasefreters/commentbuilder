// The landing page's prices (24 Dec 2026): hidden until the Worker says accounts are on, then every "Free to use" goes at once.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { browser, closeBrowser } = require('./helpers');
after(closeBrowser);
const FILE = path.join(__dirname, '..', 'index.html');

async function open(config, hash = '') {
  const ctx = await (await browser()).newContext(), went = [];
  await ctx.route(/^https?:\/\//, r => {
    const u = r.request().url();
    if (/\/auth\/config$/.test(u)) return config ? r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: JSON.stringify(config) }) : r.abort();
    if (r.request().isNavigationRequest()) { went.push(u); return r.fulfill({ contentType: 'text/html', body: 'app' }); }
    return r.abort();
  });
  const page = await ctx.newPage();
  page.went = went; page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  await page.goto('file://' + FILE + hash);
  await page.waitForTimeout(300);
  return page;
}
const seen = page => page.evaluate(() => ({ text: document.body.innerText, desc: document.querySelector('meta[name="description"]').content, prices: document.getElementById('pricing').getClientRects().length > 0 }));

test('accounts off, or the Worker out of reach: nothing changes', async () => {
  for (const c of [{ accounts: false }, null]) {
    const page = await open(c), r = await seen(page);
    assert.strictEqual(r.prices, false);
    assert.match(r.text, /Free to use/); assert.match(r.text, /Create free account/); assert.ok(!/A\$/.test(r.text));
    assert.match(r.desc, /Free to use\.$/);
    await page.click('.hero-cta .btn-primary');
    assert.ok(await page.isVisible('#signupUser'));
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  }
});

test('accounts and prices on: prices and the trial show, no "Free to use" or "Free forever", and sign-up opens the app', async () => {
  const page = await open({ accounts: true, prices: true }), r = await seen(page);
  assert.ok(r.prices);
  assert.match(r.text, /A\$29/); assert.match(r.text, /A\$49/); assert.match(r.text, /Start free trial/);
  assert.ok(!/Free to use|Free forever|Create (a )?free account/i.test(r.text));
  assert.ok(!/Free to use/.test(r.desc)); assert.match(r.desc, /Mathematics\.$/);
  await page.evaluate(() => openLogin());
  assert.ok(await page.isVisible('#loginModal >> text=Sign in here'));
  assert.ok(!/free account/i.test(await page.innerText('#loginModal')));
  await page.click('#loginModal >> text=Start free trial');
  await page.waitForURL(/report-comment-builder\.html\?account=1$/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
  const demo = await open({ accounts: true, prices: true }, '#signup');   // the demo's sign-up link
  await demo.waitForURL(/\?account=1$/);
  await demo.context().close();
});

test('free launch (accounts on, prices off): "Free to use" stays, no prices or GST, sign-up and sign-in go to the app', async () => {
  const page = await open({ accounts: true, prices: false, gst: true, abn: '12 345 678 901' }), r = await seen(page);
  assert.strictEqual(r.prices, false);
  assert.match(r.text, /Free to use/); assert.match(r.text, /Create free account/);
  assert.ok(!/A\$|GST|ABN|trial/i.test(r.text));
  assert.ok(!(await page.isVisible('footer >> text=Terms of sale')), 'no terms of sale while it is free');
  assert.match(r.desc, /Free to use\.$/);
  await page.evaluate(() => openLogin());
  assert.ok(await page.isVisible('#loginModal >> text=Sign in here'));
  await page.evaluate(() => closeModal('loginModal'));
  await page.click('.hero-cta .btn-primary');
  await page.waitForURL(/\?account=1$/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('prices on: GST wording and the ABN follow the Worker settings', async () => {
  let page = await open({ accounts: true, prices: true, gst: false, abn: '' });
  let t = await page.evaluate(() => document.body.innerText);
  assert.ok(!/GST|ABN/.test(t)); assert.match(t, /Prices in Australian dollars\./);
  await page.context().close();
  page = await open({ accounts: true, prices: true, gst: true, abn: '12 345 678 901' });
  t = await page.evaluate(() => document.body.innerText);
  assert.match(t, /Australian dollars, GST included\./); assert.match(t, /ABN 12 345 678 901/);
  assert.ok(await page.isVisible('footer >> text=Terms of sale'));
  await page.context().close();
});

test('a shared link shows the name, a line about it and the picture', () => {
  const s = fs.readFileSync(FILE, 'utf8'), og = p => (new RegExp('<meta property="og:' + p + '" content="([^"]+)">').exec(s) || [])[1];
  for (const p of ['title', 'description', 'url', 'image']) assert.ok(og(p), 'og:' + p);
  assert.ok(!/free/i.test(og('title') + og('description')));
  const png = fs.readFileSync(path.join(__dirname, '..', og('image').split('/commentbuilder/')[1]));
  assert.deepStrictEqual([String(png.readUInt32BE(16)), String(png.readUInt32BE(20))], [og('image:width'), og('image:height')]);
});

test('the draft terms of sale: not indexed, keeps consumer law rights, no card stored, no change-of-mind refunds', () => {
  const t = fs.readFileSync(path.join(__dirname, '..', 'terms.html'), 'utf8');
  assert.match(t, /<meta name="robots" content="noindex/);
  assert.match(t, /Australian Consumer Law/); assert.match(t, /never store your card/); assert.match(t, /don’t give refunds for a change of mind/); assert.ok(!/14 days/.test(t));
  assert.match(t, /A\$29/); assert.match(t, /A\$49/);
});
