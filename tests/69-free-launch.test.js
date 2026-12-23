// The free launch (25 Dec 2026): with PRICES off, new accounts have no trial clock and nothing is ever "ended".
// 24 Dec 2026 (Jason): everyone who joins during the launch is free for life, with no trial. When PRICES goes on,
// their account shows as Lifetime, and a username + PIN made during the launch also gets lifetime when it moves across.
const { test } = require('node:test');
const assert = require('node:assert');
const { world, googleNote, GOOGLE_ID } = require('./worker-harness');

const FREE = { ACCOUNTS: 'on', GOOGLE_CLIENT_ID: GOOGLE_ID, ENFORCE_ACCESS: 'on' };
const DAY = 86400000;
const google = (w, claims) => w.call('POST', '/auth/google', { body: { credential: googleNote(claims), device: 'iPad' } });

test('/auth/config says whether prices are on, and only shows GST and the ABN once they are', async () => {
  const off = (await world({ ...FREE, GST: 'registered', ABN: '12 345 678 901' }).call('GET', '/auth/config')).json;
  assert.deepStrictEqual([off.prices, off.gst, off.abn], [false, false, '']);
  const on = (await world({ ...FREE, PRICES: 'on', GST: 'registered', ABN: '12 345 678 901' }).call('GET', '/auth/config')).json;
  assert.deepStrictEqual([on.prices, on.gst, on.abn], [true, true, '12 345 678 901']);
  assert.strictEqual((await world({ ...FREE, PRICES: 'on' }).call('GET', '/auth/config')).json.gst, false);
});

test('free launch: a Google teacher is free, never ended, and can save even with access enforced', async () => {
  const w = world(FREE);
  const g = await google(w);
  assert.strictEqual(g.status, 200);
  assert.deepStrictEqual(g.json.access, { state: 'free', plan: 'free' });
  const me = await w.call('GET', '/me', { bearer: g.json.token });
  assert.strictEqual(me.json.access.state, 'free');
  assert.strictEqual((await w.call('PUT', '/class?year=2026', { bearer: g.json.token, body: { students: [{ name: 'S1' }] } })).status, 200);
});

test('when PRICES goes on, a launch joiner is Lifetime with no trial, and can never be charged', async () => {
  const w = world(FREE);
  const g = await google(w);
  w.env.PRICES = 'on';
  const me = await w.call('GET', '/me', { bearer: g.json.token });
  assert.deepStrictEqual(me.json.access, { state: 'paid', plan: 'lifetime' });
  Object.assign(w.env, { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_PRICE_SEMESTER: 'price_s', STRIPE_PRICE_YEAR: 'price_y', APP_URL: 'https://example.com' });
  const pay = await w.call('POST', '/pay/checkout', { bearer: g.json.token, body: { kind: 'year' } });
  assert.strictEqual(pay.status, 400);
  assert.match(pay.json.error, /already have lifetime/);
});

test('someone who joins after PRICES goes on gets the normal 7-day trial', async () => {
  const w = world(FREE);
  w.env.PRICES = 'on';
  const g = await google(w, { email: 'late.teacher@gmail.com', sub: '2002' });
  assert.strictEqual(g.json.access.state, 'trial');
  assert.ok(Math.abs(g.json.access.until - (Date.now() + 7 * DAY)) < 60000);
});

test('a code during the free launch still works (lifetime stays lifetime when prices go on)', async () => {
  const w = world(FREE);
  const g = await google(w);
  await w.call('POST', '/admin/codes', { admin: w.env.ADMIN_KEY, body: { code: 'THANKS', type: 'lifetime', uses: 5 } });
  assert.strictEqual((await w.call('POST', '/codes/redeem', { bearer: g.json.token, body: { code: 'thanks' } })).status, 200);
  w.env.PRICES = 'on';
  assert.strictEqual((await w.call('GET', '/me', { bearer: g.json.token })).json.access.plan, 'lifetime');
});

test('prices on from the start: new accounts get the 7-day trial straight away, as before', async () => {
  const w = world({ ...FREE, PRICES: 'on' });
  const g = await google(w);
  assert.strictEqual(g.json.access.state, 'trial');
  assert.strictEqual(g.json.access.daysLeft, 7);
});
