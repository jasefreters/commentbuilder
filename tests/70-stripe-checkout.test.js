// Paying for a pass with Stripe Checkout (26 Dec 2026). Off until PRICES is on and every STRIPE_ setting is in.
// Stripe itself is stood in for: the checkout call is caught, and webhook events are signed here with the test secret.
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { world, googleNote, GOOGLE_ID } = require('./worker-harness');

const PAY = { ACCOUNTS: 'on', PRICES: 'on', GOOGLE_CLIENT_ID: GOOGLE_ID, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_test',
  STRIPE_PRICE_SEMESTER: 'price_sem', STRIPE_PRICE_YEAR: 'price_year', APP_URL: 'https://app.example/app.html' };
const DAY = 86400000;

function withStripe(w) {
  w.stripe = [];
  const was = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://api.stripe.com/')) {
      w.stripe.push({ url: String(url), auth: init.headers.Authorization, form: new URLSearchParams(init.body) });
      return new Response(JSON.stringify({ id: 'cs_test_' + w.stripe.length, url: 'https://checkout.stripe.com/c/pay/cs_test_' + w.stripe.length }), { status: 200 });
    }
    return was(url, init);
  };
  return w;
}
const signed = (body, secret = 'whsec_test', t = Math.floor(Date.now() / 1000)) =>
  't=' + t + ',v1=' + crypto.createHmac('sha256', secret).update(t + '.' + body).digest('hex');
const paidEvent = (uid, kind, id = 'cs_test_1') => JSON.stringify({ id: 'evt_' + id, type: 'checkout.session.completed',
  data: { object: { id, payment_status: 'paid', client_reference_id: uid, metadata: { uid, kind }, amount_total: kind === 'year' ? 4900 : 2900, currency: 'aud', customer_details: { email: 'ava@gmail.com' } } } });
const hook = (w, body, sig) => w.call('POST', '/pay/webhook', { body, headers: { 'Stripe-Signature': sig === undefined ? signed(body) : sig } });
async function teacher(w) {
  const g = await w.call('POST', '/auth/google', { body: { credential: googleNote(), device: 'Mac' } });
  return { token: g.json.token, id: [...w.env.SESSIONS.m.keys()].find(k => k.startsWith('user:')).slice(5) };
}

test('payments are off until PRICES is on and every Stripe setting is in', async () => {
  for (const env of [{ ...PAY, PRICES: undefined }, { ...PAY, STRIPE_PRICE_YEAR: undefined }, { ...PAY, STRIPE_WEBHOOK_SECRET: undefined }]) {
    const w = withStripe(world(env));
    assert.strictEqual((await w.call('GET', '/auth/config')).json.payments, false);
    const t = await teacher(w);
    const r = await w.call('POST', '/pay/checkout', { bearer: t.token, body: { kind: 'year' } });
    assert.strictEqual(r.status, 503); assert.match(r.json.error, /ask for a code/);
    assert.strictEqual(w.stripe.length, 0);
  }
  assert.strictEqual((await world(PAY).call('GET', '/auth/config')).json.payments, true);
});

test('checkout: a signed-in teacher gets a Stripe page for the right price, tied to their account', async () => {
  const w = withStripe(world(PAY)), t = await teacher(w);
  assert.strictEqual((await w.call('POST', '/pay/checkout', { body: { kind: 'year' } })).status, 401);
  assert.strictEqual((await w.call('POST', '/pay/checkout', { bearer: t.token, body: { kind: 'forever' } })).status, 400);
  const r = await w.call('POST', '/pay/checkout', { bearer: t.token, body: { kind: 'year' } });
  assert.strictEqual(r.status, 200);
  assert.match(r.json.url, /^https:\/\/checkout\.stripe\.com\//);
  const s = w.stripe[0];
  assert.strictEqual(s.auth, 'Bearer sk_test_x');
  assert.strictEqual(s.form.get('mode'), 'payment');
  assert.strictEqual(s.form.get('line_items[0][price]'), 'price_year');
  assert.strictEqual(s.form.get('metadata[uid]'), t.id);
  assert.strictEqual(s.form.get('metadata[kind]'), 'year');
  assert.strictEqual(s.form.get('success_url'), 'https://app.example/app.html?paid=1');
  await w.call('POST', '/pay/checkout', { bearer: t.token, body: { kind: 'semester' } });
  assert.strictEqual(w.stripe[1].form.get('line_items[0][price]'), 'price_sem');
});

test('webhook: a paid checkout gives the pass once; a bad, old or replayed signature does nothing', async () => {
  const w = withStripe(world(PAY)), t = await teacher(w);
  const body = paidEvent(t.id, 'year');
  assert.strictEqual((await hook(w, body, '')).status, 400);
  assert.strictEqual((await hook(w, body, signed(body, 'whsec_wrong'))).status, 400);
  assert.strictEqual((await hook(w, body, signed(body, 'whsec_test', Math.floor(Date.now() / 1000) - 600))).status, 400);
  assert.strictEqual((await hook(w, body.replace('4900', '1'), signed(body))).status, 400, 'a changed body fails');
  assert.strictEqual((await w.call('GET', '/me', { bearer: t.token })).json.access.state, 'trial');
  assert.strictEqual((await hook(w, body)).status, 200);
  const me = (await w.call('GET', '/me', { bearer: t.token })).json.access;
  assert.deepStrictEqual([me.state, me.plan], ['paid', 'year']);
  assert.ok(me.until > Date.now() + 364 * DAY);
  const again = await hook(w, body);
  assert.strictEqual(again.json.repeat, true);
  assert.strictEqual((await w.call('GET', '/me', { bearer: t.token })).json.access.until, me.until, 'Stripe sending it twice adds nothing');
});

test('webhook: other events and unpaid checkouts are ignored; a semester pass runs to the end of the term', async () => {
  const w = withStripe(world(PAY)), t = await teacher(w);
  const other = JSON.stringify({ type: 'payment_intent.created', data: { object: { id: 'pi_1' } } });
  assert.strictEqual((await hook(w, other)).status, 200);
  const unpaid = paidEvent(t.id, 'semester', 'cs_2').replace('"paid"', '"unpaid"');
  await hook(w, unpaid);
  assert.strictEqual((await w.call('GET', '/me', { bearer: t.token })).json.access.state, 'trial');
  await w.call('PUT', '/admin/terms', { admin: w.env.ADMIN_KEY, body: { [new Date().getFullYear()]: { t2: '2099-06-30', t4: '2099-12-18' }, [new Date().getFullYear() + 1]: {} } });
  await hook(w, paidEvent(t.id, 'semester', 'cs_3'));
  const a = (await w.call('GET', '/me', { bearer: t.token })).json.access;
  assert.strictEqual(a.plan, 'semester');
});
