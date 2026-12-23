// Username + PIN accounts made before prices start (before ACCOUNTS went on, or during the free launch) get lifetime
// access when they move across. One made after prices start still works, but moving it across gives the ordinary
// new account (handover, Dec 2026; free launch joiners, 24 Dec 2026).
const { test } = require('node:test');
const assert = require('node:assert');
const { world, cls } = require('./worker-harness');

const ON = { ACCOUNTS: 'on', PRICES: 'on', RESEND_API_KEY: 're_test', EMAIL_FROM: 'Complete Comments <hello@example.com>' };

async function signup(w, email, password, token) {
  await w.call('POST', '/auth/signup', { token, body: { email, password } });
  return (await w.call('POST', '/auth/verify', { body: { email, code: w.codeFor(email) } })).json;
}

test('a PIN account made before the switch still gets lifetime (link and sign-up)', async () => {
  const w = world({ ...ON, ACCOUNTS: 'off' });
  await w.call('PUT', '/session', { token: 'old:1111', body: cls(3) });
  await w.call('PUT', '/session', { token: 'older:2222', body: cls(4) });
  w.env.ACCOUNTS = 'on';
  const a = await signup(w, 'a@school.edu.au', 'long-enough-1');
  assert.strictEqual((await w.call('POST', '/auth/link', { bearer: a.token, token: 'old:1111' })).json.access.plan, 'lifetime');
  const b = await signup(w, 'b@school.edu.au', 'long-enough-2', 'older:2222');
  assert.strictEqual(b.access.plan, 'lifetime');
});

test('a PIN account made after the switch works, but moving it across does not give lifetime', async () => {
  const w = world(ON);
  assert.strictEqual((await w.call('PUT', '/session', { token: 'new:3333', body: cls(2) })).status, 200);
  assert.strictEqual((await w.call('GET', '/session', { token: 'new:3333' })).json.session.students.length, 2);
  const a = await signup(w, 'c@school.edu.au', 'long-enough-3');
  const l = await w.call('POST', '/auth/link', { bearer: a.token, token: 'new:3333' });
  assert.strictEqual(l.status, 200);
  assert.strictEqual(l.json.moved, 1, 'the class still moves');
  assert.strictEqual(l.json.access.plan, 'trial');
  await w.call('PUT', '/session', { token: 'new:4444', body: cls(2) });
  const b = await signup(w, 'd@school.edu.au', 'long-enough-4', 'new:4444');
  assert.strictEqual(b.access.plan, 'trial');
  assert.strictEqual((await w.call('GET', '/class', { bearer: b.token })).json.session.students.length, 2);
});

test('an older teacher saving a new year after the switch keeps lifetime', async () => {
  const w = world({ ...ON, ACCOUNTS: 'off' });
  await w.call('PUT', '/session', { token: 'kim:5555', body: cls(3) });
  w.env.ACCOUNTS = 'on';
  await w.call('PUT', '/session', { token: 'kim:5555', year: 2027, body: cls(1) });
  const a = await signup(w, 'kim@school.edu.au', 'long-enough-5');
  assert.strictEqual((await w.call('POST', '/auth/link', { bearer: a.token, token: 'kim:5555' })).json.access.plan, 'lifetime');
});

test('a PIN account made during the free launch (prices off) counts as an early joiner and gets lifetime', async () => {
  const w = world({ ...ON, PRICES: 'off' });
  await w.call('PUT', '/session', { token: 'launch:6666', body: cls(3) });
  w.env.PRICES = 'on';   // prices start before this teacher moves across
  const a = await signup(w, 'e@school.edu.au', 'long-enough-6', 'launch:6666');
  assert.strictEqual(a.access.plan, 'lifetime');
  assert.strictEqual((await w.call('GET', '/class', { bearer: a.token })).json.session.students.length, 3);
});
