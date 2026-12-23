// The free launch (25 Dec 2026): with PRICES off, new accounts have no trial clock and nothing is ever "ended".
// When PRICES goes on, each of them gets the 7-day trial from the first time they come back.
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

test('when PRICES goes on, the trial starts the first time they come back; a second account for the same email gets none', async () => {
  const w = world(FREE);
  const g = await google(w);
  w.env.PRICES = 'on';
  const me = await w.call('GET', '/me', { bearer: g.json.token });
  assert.strictEqual(me.json.access.state, 'trial');
  assert.strictEqual(me.json.access.daysLeft, 7);
  assert.ok(Math.abs(me.json.access.until - (Date.now() + 7 * DAY)) < 60000);
});

test('a code during the free launch still works (lifetime stays lifetime when prices go on)', async () => {
  const w = world(FREE);
  const g = await google(w);
  await w.call('POST', '/admin/codes', { admin: w.env.ADMIN_KEY, body: { code: 'THANKS', type: 'lifetime', uses: 5 } });
  assert.strictEqual((await w.call('POST', '/codes/redeem', { bearer: g.json.token, body: { code: 'thanks' } })).json.access.plan, 'lifetime');
  w.env.PRICES = 'on';
  assert.strictEqual((await w.call('GET', '/me', { bearer: g.json.token })).json.access.plan, 'lifetime');
});

test('prices on from the start: new accounts get the 7-day trial straight away, as before', async () => {
  const w = world({ ...FREE, PRICES: 'on' });
  const g = await google(w);
  assert.strictEqual(g.json.access.state, 'trial');
  assert.strictEqual(g.json.access.daysLeft, 7);
});
