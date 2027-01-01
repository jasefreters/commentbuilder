// Sign in with Google (v3.22.26, Worker 2026-12-24): the Worker checks Google's signed note itself, a Google address opens the
// same account as the email did, and nobody gets into someone else's account. The app shows Google's button only when it's set up.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { browser, closeBrowser, APP } = require('./helpers');
const { world, loadWorker, cls, googleNote, GOOGLE_ID } = require('./worker-harness');
after(closeBrowser);

const ON = { ACCOUNTS: 'on', PRICES: 'on', RESEND_API_KEY: 're_test', EMAIL_FROM: 'Complete Comments <hello@example.com>', GOOGLE_CLIENT_ID: GOOGLE_ID };
const google = (w, claims, opts, more) => w.call('POST', '/auth/google', { body: { credential: googleNote(claims, opts), device: 'iPad' }, ...more });
const users = w => [...w.env.SESSIONS.m.entries()].filter(([k]) => k.startsWith('user:')).map(([, e]) => JSON.parse(e.v));
async function signup(w, email, password) {
  await w.call('POST', '/auth/signup', { body: { email, password } });
  return (await w.call('POST', '/auth/verify', { body: { email, code: w.codeFor(email) } })).json;
}

test('off until accounts are on and the client ID is set', async () => {
  assert.strictEqual((await google(world({ GOOGLE_CLIENT_ID: GOOGLE_ID }))).status, 404);
  assert.strictEqual((await world({ GOOGLE_CLIENT_ID: GOOGLE_ID }).call('GET', '/auth/config')).json.google, '');
  const noId = world({ ...ON, GOOGLE_CLIENT_ID: '' });
  assert.strictEqual((await noId.call('GET', '/auth/config')).json.google, '');
  assert.strictEqual((await google(noId)).status, 503);
  assert.strictEqual((await world(ON).call('GET', '/auth/config')).json.google, GOOGLE_ID);
});

test('a new teacher gets an account and the 7-day trial; next time it is the same account', async () => {
  const w = world(ON);
  const a = await google(w);
  assert.strictEqual(a.status, 200, JSON.stringify(a.json));
  assert.deepStrictEqual([a.json.isNew, a.json.hadTrial, a.json.email, a.json.access.daysLeft], [true, false, 'ava@gmail.com', 7]);
  await w.call('PUT', '/class?year=2026', { bearer: a.json.token, body: cls(3) });
  const b = await google(w, { email: 'ava.new@gmail.com' });   // the address on the Google account changed; the person didn't
  assert.strictEqual(b.json.isNew, false);
  assert.strictEqual((await w.call('GET', '/class?year=2026', { bearer: b.json.token })).json.session.students.length, 3);
  assert.strictEqual(users(w).length, 1);
});

test('it opens the account already made with that email, and the password still works', async () => {
  const w = world(ON);
  const v = await signup(w, 'ava@school.edu.au', 'blue-kangaroo-7');
  await w.call('PUT', '/class?year=2026', { bearer: v.token, body: cls(5) });
  const g = await google(w, { email: 'Ava@School.edu.au', hd: 'school.edu.au' });
  assert.strictEqual(g.json.isNew, false);
  assert.strictEqual((await w.call('GET', '/class?year=2026', { bearer: g.json.token })).json.session.students.length, 5);
  assert.strictEqual((await w.call('POST', '/auth/signin', { body: { email: 'ava@school.edu.au', password: 'blue-kangaroo-7' } })).status, 200);
});

test('nobody gets into someone else\'s account', async () => {
  const w = world(ON);
  await signup(w, 'ava@school.edu.au', 'blue-kangaroo-7');
  // Google doesn't run this mailbox, so it can't vouch for who has it now
  assert.strictEqual((await google(w, { email: 'ava@school.edu.au' })).status, 403);
  assert.strictEqual((await google(w, { email: 'ava@school.edu.au', hd: 'school.edu.au', email_verified: false })).status, 403);
  assert.strictEqual((await google(w, { email: 'ava@school.edu.au', hd: 'school.edu.au', sub: '1' })).status, 200);
  // the school gives the address to a new teacher, with a new Google account
  assert.strictEqual((await google(w, { email: 'ava@school.edu.au', hd: 'school.edu.au', sub: '2' })).status, 409);
  assert.strictEqual(users(w).length, 1);
});

test('forged, borrowed, old or broken notes are refused, and wrong tries are limited', async () => {
  const w = world(ON), t = Math.floor(Date.now() / 1000);
  const bad = [[{}, { forged: true }], [{}, { alg: 'none' }], [{}, { alg: 'HS256' }], [{}, { kid: 'nope' }], [{ aud: 'another-app.apps.googleusercontent.com' }], [{ iss: 'https://evil.example' }],
    [{ exp: t - 1 }], [{ iat: t - 700 }], [{ iat: t + 900 }], [{ sub: '../x' }], [{ sub: undefined }]];
  for (const [c, o] of bad) assert.strictEqual((await google(w, c, o)).status, 401, JSON.stringify([c, o]));
  const good = googleNote().split('.');
  const swapped = [good[0], googleNote({ email: 'someone@gmail.com', sub: '9' }).split('.')[1], good[2]].join('.');
  for (const credential of [swapped, '', 'a.b.c', 'a.b', null, 7, { a: 1 }, 'x'.repeat(9000)]) assert.strictEqual((await w.call('POST', '/auth/google', { body: { credential } })).status, 401, String(credential).slice(0, 20));
  assert.strictEqual(users(w).length, 0);
  for (let i = 0; i < 30; i++) await google(w, {}, { forged: true }, { ip: '9.9.9.9' });
  assert.strictEqual((await google(w, {}, {}, { ip: '9.9.9.9' })).status, 429);
  assert.strictEqual((await google(w, {}, {}, { ip: '8.8.4.4' })).status, 200);
});

test('no second trial, no guessing at the empty password, and a reset link can add one', async () => {
  const w = world(ON), A = { admin: w.env.ADMIN_KEY };
  await google(w);
  for (const password of ['', 'null', 'undefined']) assert.strictEqual((await w.call('POST', '/auth/signin', { body: { email: 'ava@gmail.com', password } })).status, 401);
  await w.call('POST', '/auth/forgot', { body: { email: 'ava@gmail.com' } });
  assert.strictEqual((await w.call('POST', '/auth/reset', { body: { token: w.resetFor('ava@gmail.com'), password: 'green-wombat-42' } })).status, 200);
  assert.strictEqual((await w.call('POST', '/auth/signin', { body: { email: 'ava@gmail.com', password: 'green-wombat-42' } })).status, 200);
  assert.strictEqual((await w.call('DELETE', '/admin/users/' + users(w)[0].id, A)).status, 200);
  assert.ok(![...w.env.SESSIONS.m.keys()].some(k => /^(google|email|user):/.test(k)), 'nothing of the account is left behind');
  const again = await google(w);
  assert.deepStrictEqual([again.json.isNew, again.json.hadTrial, again.json.access.state], [true, true, 'ended']);
});

// ── the app ──
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
// Google's own script, stood in for: it draws a button that hands back `note`
const gsi = note => `window.google = { accounts: { id: { initialize(o) { this.o = o; }, renderButton(el) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Continue with Google'; b.onclick = () => this.o.callback({ credential: ${JSON.stringify(note)} }); el.appendChild(b); } } } };`;
async function open(w, { note, blocked, init, query = '' } = {}) {
  const wk = await loadWorker(), ctx = await (await browser()).newContext(), asked = [];
  await ctx.route(/^https?:\/\//, async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'accounts.google.com') { asked.push(url.href); return blocked ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: gsi(note) }); }
    if (!/workers\.dev$/.test(url.hostname)) return route.fulfill({ status: 200, contentType: 'text/html', body: '' });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const res = await wk.fetch(new Request(url.href, { method: req.method(), headers: { ...req.headers(), 'cf-connecting-ip': '1.1.1.1' }, body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() }), w.env);
    return route.fulfill({ status: res.status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: await res.text() });
  });
  // These tests were written for the 2026 class, which keeps the original storage key. From 1 Jan 2027 the app opens on the
  // new calendar year, so pin the class year to 2026 (only on the first load: later loads keep what the test changed).
  await ctx.addInitScript(() => { if (!localStorage.getItem('rcb_year_seen')) { localStorage.setItem('rcb_class_year', '2026'); localStorage.setItem('rcb_year_seen', String(new Date().getFullYear())); } });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.asked = asked; page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(APP + query);
  await page.waitForFunction(() => typeof _stateLoaded !== 'undefined' && _stateLoaded && acctLive(), null, { timeout: 15000 });
  await page.evaluate(() => { _rcShownThisLoad = true; const o = document.getElementById('rcOverlay'); if (o) o.style.display = 'none'; window.appConfirm = async () => true; });
  return page;
}
const until = (page, fn) => page.waitForFunction(fn, null, { timeout: 8000 });

test('the app: Google\'s script loads only when the sign-in form is opened, and the button signs a teacher in', async () => {
  const w = world(ON), page = await open(w, { note: googleNote() });
  await page.evaluate(() => { students = [_normStudent({ name: 'Sam', pronoun: 'he', year: '5' }, 0)]; currentIdx = 0; totalStudents = 1; loadCur(); render(); autoSave(); });
  assert.deepStrictEqual(page.asked, []);
  await page.evaluate(() => toggleSettings('account'));
  await page.click('#lpGoogle >> text=Continue with Google');
  await until(page, () => /Free trial · 7 days left/.test(document.getElementById('lpAccount').textContent) && /trial has started/.test(document.getElementById('lpAccount').textContent));
  assert.match(await page.textContent('#lpAccount'), /ava@gmail\.com/);
  const id = users(w)[0].id;
  await new Promise(r => setTimeout(r, 300));
  assert.deepStrictEqual(JSON.parse(w.env.SESSIONS.m.get('class:' + id + ':2026').v).students.map(s => s.name), ['Sam']);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('the app: a username + PIN teacher who uses Google keeps every class and gets lifetime access', async () => {
  const w = world({ ...ON, ACCOUNTS: 'off' });   // the PIN account was made before accounts went on
  await w.call('PUT', '/session', { token: 'jason:4821', body: { ...cls(3), savedAt: '2026-11-20T00:00:00.000Z' } });
  w.env.ACCOUNTS = 'on';
  const page = await open(w, { note: googleNote(), init: () => { if (!localStorage.getItem('rcb_acct_token')) { localStorage.setItem('rcb_cloud_user', JSON.stringify('jason')); localStorage.setItem('rcb_cloud_pin', JSON.stringify('4821')); } } });
  await until(page, () => students.length === 3);
  await page.evaluate(() => toggleSettings('account'));
  await page.click('#lpGoogle >> text=Continue with Google');
  await until(page, () => /Lifetime access/.test(document.getElementById('lpAccount').textContent) && /sign in with Google; your PIN no longer works/.test(document.getElementById('lpAccount').textContent));
  assert.strictEqual(await page.evaluate(() => students.length), 3);
  assert.strictEqual((await w.call('GET', '/session', { token: 'jason:4821' })).status, 410);
  await page.context().close();
});

test('the app: no button when it isn\'t set up or a school blocks Google, and email + password is still there', async () => {
  for (const [settings, opts] of [[{ ...ON, GOOGLE_CLIENT_ID: '' }, {}], [ON, { blocked: true }]]) {
    const page = await open(world(settings), opts);
    await page.evaluate(() => toggleSettings('account'));
    await new Promise(r => setTimeout(r, 300));
    const r = await page.evaluate(() => ({ text: document.getElementById('lpAccount').innerText, email: _kbVisible(document.getElementById('lpEmail')) }));
    assert.ok(!/Google|\bor\b/.test(r.text), r.text);
    assert.ok(r.email);
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  }
});

test('the app: ?account=1 opens the sign-in form (the home page\'s sign-up button uses it)', async () => {
  const page = await open(world(ON), { note: googleNote(), query: '?account=1' });
  await until(page, () => _kbVisible(document.getElementById('lpEmail')));
  await page.context().close();
});

// ── the free launch (v3.22.27): PRICES off, email not set up ──
const FREE = { ACCOUNTS: 'on', GOOGLE_CLIENT_ID: GOOGLE_ID, LEGACY_UNTIL: '2027-06-30' };
test('free launch: only Google is offered, and no trial, price or pass words appear before or after signing in', async () => {
  const w = world(FREE), page = await open(w, { note: googleNote() });
  await page.evaluate(() => toggleSettings('account'));
  await until(page, () => !!document.querySelector('#lpGoogle button'));
  let t = await page.textContent('#lpAccount');
  assert.ok(!(await page.$('#lpEmail')), 'no email form until email is set up');
  assert.match(t, /free while we launch\. Sign up now and it stays free for you, for life/);
  assert.ok(!/trial|pass\b|A\$/i.test(t), t);
  await page.click('#lpGoogle >> text=Continue with Google');
  await until(page, () => /Free to use/.test(document.getElementById('lpAccount').textContent) && /Your account is ready/.test(document.getElementById('lpAccount').textContent));
  t = await page.textContent('#lpAccount');
  assert.ok(!/trial|Choose a pass|A\$/i.test(t), t);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('free launch: a PIN teacher is told their PIN still works, with the PIN end date from the Worker, and gets one note a week', async () => {
  const w = world({ ...FREE, ACCOUNTS: 'off' });
  await w.call('PUT', '/session', { token: 'jason:4821', body: { ...cls(3), savedAt: '2026-11-20T00:00:00.000Z' } });
  w.env.ACCOUNTS = 'on';
  const pin = () => { localStorage.setItem('rcb_cloud_user', JSON.stringify('jason')); localStorage.setItem('rcb_cloud_pin', JSON.stringify('4821')); };
  const page = await open(w, { note: googleNote(), init: pin });
  await until(page, () => students.length === 3);
  await until(page, () => /sign in with Google\. Your PIN still works/.test(document.getElementById('toast').textContent));   // the note itself, not the Account panel
  await page.evaluate(() => { _lpView = 'signin'; toggleSettings('account'); });
  const t = await page.textContent('#lpAccount');
  assert.match(t, /Your PIN still works/); assert.match(t, /30 June 2027/);
  assert.ok(!/Add your email and a password/.test(t));
  // The app checks again (as on the next visit; a reload isn't used because file:// pages may lose saved settings)
  await page.evaluate(async () => { document.getElementById('toast').textContent = ''; await acctLoadConfig(); });
  await new Promise(r => setTimeout(r, 300));
  assert.strictEqual(await page.evaluate(() => document.getElementById('toast').textContent), '', 'not again the same week');
  await page.evaluate(async () => { localStorage.setItem('rcb_google_note', String(Date.now() - 8 * 86400000)); await acctLoadConfig(); });
  await until(page, () => /sign in with Google\. Your PIN still works/.test(document.getElementById('toast').textContent));   // a week later it comes back
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});
