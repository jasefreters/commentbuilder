// Account clean-up (D9, v3.22.29): download everything, delete my account, and unused accounts (reminder at 12 months,
// deletion at 18, never without a reminder 30 days before; lifetime and paid accounts kept).
const { test } = require('node:test');
const assert = require('node:assert');
const { world, googleNote, GOOGLE_ID } = require('./worker-harness');
const ON = { ACCOUNTS: 'on', PRICES: 'on', GOOGLE_CLIENT_ID: GOOGLE_ID, RESEND_API_KEY: 're_test', EMAIL_FROM: 'CC <a@b.c>' };
const DAY = 86400000, MONTH = 30.44 * DAY;

let ipN = 1;
async function teacher(w, claims) {
  const g = await w.call('POST', '/auth/google', { ip: '10.0.0.' + (ipN++), body: { credential: googleNote(claims), device: 'Mac' } });
  const id = [...w.env.SESSIONS.m.keys()].filter(k => k.startsWith('user:')).map(k => JSON.parse(w.env.SESSIONS.m.get(k).v)).find(u => u.email === (claims && claims.email || 'ava@gmail.com')).id;
  return { token: g.json.token, id };
}
const setUser = (w, id, patch) => { const k = 'user:' + id, u = JSON.parse(w.env.SESSIONS.m.get(k).v); w.env.SESSIONS.m.get(k).v = JSON.stringify({ ...u, ...patch }); };
const has = (w, k) => w.env.SESSIONS.m.has(k);

test('download everything: the account (no password), every class, and nothing of anyone else', async () => {
  const w = world(ON), a = await teacher(w), b = await teacher(w, { email: 'ben@gmail.com', sub: '999' });
  await w.call('PUT', '/class?year=2026', { bearer: a.token, body: { students: [{ name: 'S1' }] } });
  await w.call('PUT', '/class?year=2027', { bearer: a.token, body: { students: [{ name: 'S2' }] } });
  await w.call('PUT', '/class?year=2026', { bearer: b.token, body: { students: [{ name: 'Other' }] } });
  assert.strictEqual((await w.call('GET', '/account/export')).status, 401);
  const r = (await w.call('GET', '/account/export', { bearer: a.token })).json;
  assert.strictEqual(r.account.email, 'ava@gmail.com');
  assert.ok(!('pw' in r.account)); assert.strictEqual(r.account.google, true);
  assert.deepStrictEqual(Object.keys(r.classes).sort(), ['2026', '2027']);
  assert.ok(!JSON.stringify(r).includes('Other'));
});

test('delete my account: needs the email typed; then the classes, sign-in and sessions are gone, the trial record stays', async () => {
  const w = world(ON), a = await teacher(w);
  await w.call('PUT', '/class?year=2026', { bearer: a.token, body: { students: [{ name: 'S1' }] } });
  assert.strictEqual((await w.call('POST', '/account/delete', { bearer: a.token, body: { email: 'someone@else.com' } })).status, 400);
  assert.strictEqual((await w.call('POST', '/account/delete', { bearer: a.token, body: { email: ' Ava@Gmail.com ' } })).status, 200);
  assert.ok(!has(w, 'user:' + a.id)); assert.ok(!has(w, 'class:' + a.id + ':2026')); assert.ok(!has(w, 'email:ava@gmail.com'));
  assert.strictEqual((await w.call('GET', '/me', { bearer: a.token })).status, 401);
  assert.ok([...w.env.SESSIONS.m.keys()].some(k => k.startsWith('trialused:')), 'one trial per email, even after deleting');
  const again = await w.call('POST', '/auth/google', { body: { credential: googleNote(), device: 'Mac' } });
  assert.notStrictEqual(again.json.access.state, 'trial', 'signing up again does not give a second trial');
});

test('unused accounts: reminder at 12 months, deletion at 18 only after a reminder 30+ days earlier; lifetime and paid kept', async () => {
  const w = world(ON), now = Date.now();
  const a = await teacher(w), life = await teacher(w, { email: 'life@gmail.com', sub: '2' }), paid = await teacher(w, { email: 'paid@gmail.com', sub: '3' }), fresh = await teacher(w, { email: 'new@gmail.com', sub: '4' });
  await w.call('PUT', '/class?year=2026', { bearer: a.token, body: { students: [{ name: 'S1' }] } });
  setUser(w, a.id, { lastSeen: now - 13 * MONTH });
  setUser(w, life.id, { lastSeen: now - 30 * MONTH, plan: 'lifetime', until: null });
  setUser(w, paid.id, { lastSeen: now - 20 * MONTH, plan: 'year', until: now - 3 * MONTH });
  const admin = w.env.ADMIN_KEY;
  let r = (await w.call('GET', '/admin/housekeeping', { admin })).json;
  assert.deepStrictEqual([r.reminded, r.deleted], [['ava@gmail.com'], []]);
  assert.strictEqual(w.emails.filter(e => /hasn't used/.test(e.text) || /haven't used/.test(e.text)).length, 0, 'looking sends nothing');
  r = (await w.call('POST', '/admin/housekeeping', { admin, body: { act: true } })).json;
  assert.deepStrictEqual(r.reminded, ['ava@gmail.com']);
  assert.strictEqual(w.emails.filter(e => e.to[0] === 'ava@gmail.com' && /haven't used your Complete Comments account for a year/.test(e.text)).length, 1);
  // 18 months unused but the reminder was only 10 days ago: kept
  setUser(w, a.id, { lastSeen: now - 19 * MONTH, reminded: now - 10 * DAY });
  r = (await w.call('POST', '/admin/housekeeping', { admin, body: { act: true } })).json;
  assert.deepStrictEqual(r.deleted, []); assert.ok(has(w, 'user:' + a.id));
  setUser(w, a.id, { reminded: now - 40 * DAY });
  r = (await w.call('POST', '/admin/housekeeping', { admin, body: { act: true } })).json;
  assert.deepStrictEqual(r.deleted, ['ava@gmail.com']);
  assert.ok(!has(w, 'user:' + a.id)); assert.ok(!has(w, 'class:' + a.id + ':2026'));
  for (const t of [life, paid, fresh]) assert.ok(has(w, 'user:' + t.id));
});

test('no email set up: nobody is reminded, so nobody is ever deleted; signing in again clears a reminder', async () => {
  const w = world({ ...ON, RESEND_API_KEY: undefined }), now = Date.now(), a = await teacher(w);
  setUser(w, a.id, { lastSeen: now - 24 * MONTH });
  const r = (await w.call('POST', '/admin/housekeeping', { admin: w.env.ADMIN_KEY, body: { act: true } })).json;
  assert.deepStrictEqual([r.reminded, r.deleted], [[], []]);
  assert.ok(has(w, 'user:' + a.id));
  const w2 = world(ON), b = await teacher(w2);
  setUser(w2, b.id, { reminded: now - 40 * DAY, lastSeen: now - 2 * DAY });
  // the session's last-seen is over a day old, so this request records the visit and clears the reminder
  const sk = [...w2.env.SESSIONS.m.keys()].find(k => k.startsWith('sess:')); const s = JSON.parse(w2.env.SESSIONS.m.get(sk).v); s.seen = now - 2 * DAY; w2.env.SESSIONS.m.get(sk).v = JSON.stringify(s);
  await w2.call('GET', '/me', { bearer: b.token });
  assert.ok(!('reminded' in JSON.parse(w2.env.SESSIONS.m.get('user:' + b.id).v)));
});

test('the weekly trigger only acts when CLEANUP and ACCOUNTS are on', async () => {
  const { loadWorker } = require('./worker-harness');
  const wk = await loadWorker(), now = Date.now();
  for (const [env, expect] of [[{ ...ON }, 0], [{ ...ON, CLEANUP: 'on' }, 1]]) {
    const w = world(env), a = await teacher(w);
    setUser(w, a.id, { lastSeen: now - 13 * MONTH });
    const jobs = [];
    await wk.scheduled({}, w.env, { waitUntil: p => jobs.push(p) });
    await Promise.all(jobs);
    assert.strictEqual(w.emails.filter(e => /for a year/.test(e.text)).length, expect);
  }
});
