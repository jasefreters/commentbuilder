// Settings › Account › Your data (v3.22.29, D9): download everything and delete my account, against the real Worker code.
const { test, after } = require('node:test');
const assert = require('node:assert');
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


test('Download everything saves a file with the class; Delete my account needs the email, then the account and this computer are cleared', async () => {
  const w = world({ ACCOUNTS: 'on', PRICES: 'on', GOOGLE_CLIENT_ID: GOOGLE_ID });
  const ctx = await (await browser()).newContext({ acceptDownloads: true });
  const page = await open(w, ctx);
  await page.evaluate(() => { students = [_normStudent({ name: 'Mia', pronoun: 'she', year: '5' }, 0)]; currentIdx = 0; totalStudents = 1; loadCur(); render(); autoSave(); });
  await signInWithGoogle(page);
  await page.evaluate(() => cloudSave(false));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#lpAccount >> text=Download everything')]);
  assert.match(dl.suggestedFilename(), /^complete-comments-my-data-\d{4}-\d\d-\d\d\.json$/);
  const data = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
  assert.strictEqual(data.account.email, 'ava@gmail.com');
  assert.ok(JSON.stringify(data.classes).includes('Mia'));
  await page.click('#lpAccount >> text=Delete my account…');
  await page.fill('#lpDelEmail', 'wrong@gmail.com');
  await page.click('#lpAccount .lp-btn.danger');
  await until(page, () => /Type the email address/.test(document.getElementById('lpAccount').textContent));
  assert.ok([...w.env.SESSIONS.m.keys()].some(k => k.startsWith('user:')), 'nothing deleted yet');
  await page.fill('#lpDelEmail', 'Ava@gmail.com');
  await Promise.all([page.waitForURL(/index\.html\?deleted=1/), page.click('#lpAccount .lp-btn.danger')]);
  assert.ok(![...w.env.SESSIONS.m.keys()].some(k => k.startsWith('user:') || k.startsWith('class:')), 'account and classes gone');
  assert.deepStrictEqual(page.errors, []);
  await ctx.close();
});

test('the home page confirms a deleted account, then tidies the address', async () => {
  const ctx = await (await browser()).newContext();
  await ctx.route(/^https?:\/\//, r => r.abort());
  const page = await ctx.newPage();
  await page.goto('file://' + require('path').join(__dirname, '..', 'index.html') + '?deleted=1');
  assert.ok(await page.isVisible('text=Your account and everything saved to it have been deleted.'));
  assert.ok(!/deleted=1/.test(page.url()));
  await page.goto('file://' + require('path').join(__dirname, '..', 'index.html'));
  assert.ok(!(await page.isVisible('#deletedNote')));
  await ctx.close();
});
