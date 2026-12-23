// The app's side of paying for a pass (v3.22.28): Choose a pass opens Stripe's page, and coming back shows the pass.
const { test, after } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { browser, closeBrowser, APP } = require('./helpers');
const { world, loadWorker, googleNote, GOOGLE_ID } = require('./worker-harness');
after(closeBrowser);

const PAY = { ACCOUNTS: 'on', PRICES: 'on', GOOGLE_CLIENT_ID: GOOGLE_ID, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test',
  STRIPE_PRICE_SEMESTER: 'price_sem', STRIPE_PRICE_YEAR: 'price_year' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const gsi = note => `window.google = { accounts: { id: { initialize(o) { this.o = o; }, renderButton(el) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Continue with Google'; b.onclick = () => this.o.callback({ credential: ${JSON.stringify(note)} }); el.appendChild(b); } } } };`;

async function open(w, ctx, query = '') {
  const wk = await loadWorker();
  ctx.went = ctx.went || [];
  await ctx.route(/^https?:\/\//, async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'accounts.google.com') return route.fulfill({ contentType: 'text/javascript', body: gsi(googleNote()) });
    if (url.hostname === 'checkout.stripe.com') { ctx.went.push(url.href); return route.fulfill({ contentType: 'text/html', body: '<p>Stripe</p>' }); }
    if (!/workers\.dev$/.test(url.hostname)) return route.fulfill({ status: 200, contentType: 'text/html', body: '' });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const res = await wk.fetch(new Request(url.href, { method: req.method(), headers: { ...req.headers(), 'cf-connecting-ip': '1.1.1.1' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() }), w.env);
    return route.fulfill({ status: res.status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: await res.text() });
  });
  const page = await ctx.newPage();
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(APP + query);
  await page.waitForFunction(() => typeof _stateLoaded !== 'undefined' && _stateLoaded && acctLive(), null, { timeout: 15000 });
  await page.evaluate(() => { _rcShownThisLoad = true; const o = document.getElementById('rcOverlay'); if (o) o.style.display = 'none'; window.appConfirm = async () => true; });
  return page;
}
const until = (page, fn) => page.waitForFunction(fn, null, { timeout: 10000 });
function stripeStandIn(w) {
  const was = globalThis.fetch;
  globalThis.fetch = async (url, init) => String(url).startsWith('https://api.stripe.com/')
    ? new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' }), { status: 200 }) : was(url, init);
}
async function signInWithGoogle(page) {
  await page.evaluate(() => toggleSettings('account'));
  await page.click('#lpGoogle >> text=Continue with Google');
  await until(page, () => /Free trial/.test(document.getElementById('lpAccount').textContent));
}

test('Choose year opens Stripe; coming back after paying shows the Year pass', async () => {
  const w = world(PAY); stripeStandIn(w);
  const ctx = await (await browser()).newContext();
  let page = await open(w, ctx);
  await signInWithGoogle(page);
  await page.click('#lpAccount >> text=Choose a pass');
  assert.match(await page.textContent('#lpPlansBox'), /Stripe’s secure page/);
  assert.ok(!/GST/.test(await page.textContent('#lpPlansBox')), 'no GST wording unless registered');
  await Promise.all([page.waitForURL(/checkout\.stripe\.com/), page.click('#lpPlansBox >> text=Choose year')]);
  // Stripe tells the Worker it was paid, then sends the teacher back
  const uid = [...w.env.SESSIONS.m.keys()].find(k => k.startsWith('user:')).slice(5), t = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', payment_status: 'paid', metadata: { uid, kind: 'year' }, amount_total: 4900, currency: 'aud' } } });
  assert.strictEqual((await w.call('POST', '/pay/webhook', { body, headers: { 'Stripe-Signature': 't=' + t + ',v1=' + crypto.createHmac('sha256', 'whsec_test').update(t + '.' + body).digest('hex') } })).status, 200);
  await page.goto(APP + '?paid=1');
  await until(page, () => /Thank you! Year pass/.test(document.getElementById('toast').textContent));
  assert.ok(!/paid=/.test(page.url()), 'the address is tidied');
  assert.deepStrictEqual(page.errors, []);
  await ctx.close();
});

test('cancelled at Stripe: says nothing was charged; payments off: offers codes, never opens Stripe', async () => {
  const w = world({ ...PAY, STRIPE_SECRET_KEY: undefined }); stripeStandIn(w);
  const ctx = await (await browser()).newContext();
  const page = await open(w, ctx);
  await signInWithGoogle(page);
  await page.click('#lpAccount >> text=Choose a pass');
  await page.click('#lpPlansBox >> text=Choose year');
  await until(page, () => /Payments are coming soon/.test(document.getElementById('lpBuyMsg').textContent));
  assert.deepStrictEqual(ctx.went, []);
  await page.goto(APP + '?paid=0');   // back from Stripe without paying (signed in)
  await until(page, () => /Payment cancelled\. Nothing was charged/.test(document.getElementById('toast').textContent));
  assert.deepStrictEqual(page.errors, []);
  await ctx.close();
});
