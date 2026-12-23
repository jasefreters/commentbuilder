// Worker 2026-12-01 (app v3.22.0): admin tools and teacher extras, run against a stand-in for Cloudflare's storage.
// Covers: /version; what a save records (app version, progress); resetting a PIN; pausing; downloading and restoring a
// class (username + PIN and email accounts); the notice; error reports; suggestions with replies; the admin log.
const { test } = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { world } = require('./worker-harness');

const ADMIN = 'correct-horse-battery';
const sha = t => crypto.createHash('sha256').update(t).digest('hex').slice(0, 32);
const cls = (n, extra = {}) => ({ appVersion: 'v3.22.0', semester: 2, students: Array.from({ length: n }, (_, i) => ({ name: 'S' + i, published: i < 2, engPublished: i < 1, mathPublished: false })), ...extra });
const auditOf = w => [...w.env.SESSIONS.m.keys()].filter(k => k.startsWith('audit:')).map(k => JSON.parse(w.env.SESSIONS.m.get(k).v));

test('GET /version says which Worker is running', async () => {
  const w = world();
  const r = await w.call('GET', '/version');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.worker, '2026-12-24');
  assert.ok(r.json.features.includes('pin-reset'));
});

test('a save records the app version and how many comments are done; the admin list shows them', async () => {
  const w = world();
  await w.call('PUT', '/session', { token: 'ava:1234', body: cls(5) });
  const meta = w.env.SESSIONS.m.get('session:ava:1234').meta;
  assert.strictEqual(meta.appVersion, 'v3.22.0');
  assert.deepStrictEqual(meta.progress, { sem: 2, n: 5, g: 2, e: 1, m: 0 });
  // a class saved by an older Worker (no progress in its metadata) is read to work it out
  await w.env.SESSIONS.put('session:old:1234', JSON.stringify({ semester: 1, students: [{ name: 'A', published: true }] }), { metadata: { savedAt: '2026-11-01T00:00:00Z', students: 1 } });
  const list = await w.call('GET', '/admin/accounts', { admin: ADMIN });
  const ava = list.json.accounts.find(a => a.user === 'ava'), old = list.json.accounts.find(a => a.user === 'old');
  assert.strictEqual(ava.appVersion, 'v3.22.0');
  assert.deepStrictEqual(ava.progress, { sem: 2, n: 5, g: 2, e: 1, m: 0 });
  assert.strictEqual(old.appVersion, null);
  assert.deepStrictEqual(old.progress, { sem: 1, n: 1, g: 1, e: 0, m: 0 });
  assert.strictEqual(list.json.worker, '2026-12-24');
  // an app version that isn't one is not recorded
  await w.call('PUT', '/session', { token: 'bad:1234', body: cls(1, { appVersion: '<b>x</b>' }) });
  assert.strictEqual(w.env.SESSIONS.m.get('session:bad:1234').meta.appVersion, undefined);
});

test('resetting a PIN moves every year, the AI used and the account; the old PIN is told to sign in again', async () => {
  const w = world();
  await w.call('PUT', '/session', { token: 'jason:1111', body: cls(24) });
  await w.call('PUT', '/session', { token: 'jason:1111', year: 2027, body: cls(3) });
  await w.call('POST', '/api/anthropic', { token: 'jason:1111', body: { model: 'claude-haiku-4-5', max_tokens: 100, messages: [{ role: 'user', content: 'hi' }] } });
  const acct = sha('jason:1111');
  const month = new Date().toISOString().slice(0, 7);
  const usedBefore = w.env.SESSIONS.m.get('ai:' + acct + ':' + month).v;
  // wrong inputs
  assert.strictEqual((await w.call('POST', '/admin/accounts/pin', { admin: ADMIN, body: { acct, pin: '12' } })).status, 400);
  assert.strictEqual((await w.call('POST', '/admin/accounts/pin', { admin: ADMIN, body: { acct, pin: '1111' } })).status, 400);
  assert.strictEqual((await w.call('POST', '/admin/accounts/pin', { admin: ADMIN, body: { acct: 'f'.repeat(32), pin: '2222' } })).status, 404);
  assert.strictEqual((await w.call('POST', '/admin/accounts/pin', { body: { acct, pin: '2222' } })).status, 401);
  // another teacher already has jason:9999
  await w.call('PUT', '/session', { token: 'jason:9999', body: cls(1) });
  assert.strictEqual((await w.call('POST', '/admin/accounts/pin', { admin: ADMIN, body: { acct, pin: '9999' } })).status, 409);

  const r = await w.call('POST', '/admin/accounts/pin', { admin: ADMIN, body: { acct, pin: '2468' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.moved, 2);
  const m = w.env.SESSIONS.m;
  assert.ok(!m.has('session:jason:1111') && !m.has('session:jason:1111:2027'));
  assert.strictEqual(JSON.parse(m.get('session:jason:2468').v).students.length, 24);
  assert.strictEqual(JSON.parse(m.get('session:jason:2468:2027').v).students.length, 3);
  assert.strictEqual(m.get('session:jason:2468').meta.students, 24);   // metadata comes too
  assert.strictEqual(m.get('ai:' + sha('jason:2468') + ':' + month).v, usedBefore);
  assert.ok(!m.has('ai:' + acct + ':' + month));
  assert.ok(m.has('acct:' + sha('jason:2468')) && !m.has('acct:' + acct));
  // the new PIN works; the old one gets 410 with a reason, on loading, saving and AI
  assert.strictEqual((await w.call('GET', '/session', { token: 'jason:2468' })).json.session.students.length, 24);
  const old = await w.call('GET', '/session', { token: 'jason:1111' });
  assert.strictEqual(old.status, 410);
  assert.strictEqual(old.json.pinReset, true);
  assert.strictEqual((await w.call('PUT', '/session', { token: 'jason:1111', body: cls(1) })).status, 410);
  assert.ok(!m.has('session:jason:1111'), 'an old device cannot start a second copy under the old PIN');
  assert.strictEqual((await w.call('POST', '/api/anthropic', { token: 'jason:1111', body: { model: 'claude-haiku-4-5', messages: [{ role: 'user', content: 'hi' }] } })).status, 410);
  assert.ok(auditOf(w).some(a => a.action === 'PIN reset' && a.who === 'jason'));
  // the admin list has one teacher "jason" with the new fingerprint and no PIN anywhere
  const list = await w.call('GET', '/admin/accounts', { admin: ADMIN });
  assert.ok(!JSON.stringify(list.json).includes('2468'));
});

test('pausing an account stops sync and AI (423) until it is resumed; the list says paused', async () => {
  const w = world();
  await w.call('PUT', '/session', { token: 'mia:4321', body: cls(2) });
  const acct = sha('mia:4321');
  assert.strictEqual((await w.call('POST', '/admin/accounts/pause', { admin: ADMIN, body: { acct, paused: true } })).status, 200);
  const g = await w.call('GET', '/session', { token: 'mia:4321' });
  assert.strictEqual(g.status, 423);
  assert.strictEqual(g.json.paused, true);
  assert.strictEqual((await w.call('PUT', '/session', { token: 'mia:4321', body: cls(9) })).status, 423);
  assert.strictEqual(JSON.parse(w.env.SESSIONS.m.get('session:mia:4321').v).students.length, 2, 'nothing was saved while paused');
  assert.strictEqual((await w.call('POST', '/api/anthropic', { token: 'mia:4321', body: { model: 'claude-haiku-4-5', messages: [{ role: 'user', content: 'hi' }] } })).status, 423);
  assert.strictEqual(w.ai.length, 0);
  assert.strictEqual((await w.call('GET', '/admin/accounts', { admin: ADMIN })).json.accounts[0].paused, true);
  // a paused account keeps its pause through a PIN reset
  await w.call('POST', '/admin/accounts/pin', { admin: ADMIN, body: { acct, pin: '5555' } });
  assert.strictEqual((await w.call('GET', '/session', { token: 'mia:5555' })).status, 423);
  assert.strictEqual((await w.call('POST', '/admin/accounts/pause', { admin: ADMIN, body: { acct: sha('mia:5555'), paused: false } })).status, 200);
  assert.strictEqual((await w.call('GET', '/session', { token: 'mia:5555' })).status, 200);
  assert.strictEqual((await w.call('GET', '/admin/accounts', { admin: ADMIN })).json.accounts[0].paused, false);
  assert.strictEqual((await w.call('POST', '/admin/accounts/pause', { admin: ADMIN, body: { acct: 'e'.repeat(32), paused: true } })).status, 404);
});

test('a class can be downloaded and restored; the replaced copy is kept 30 days; a backup file works too', async () => {
  const w = world();
  await w.call('PUT', '/session', { token: 'tom:2020', body: cls(4) });
  const id = sha('session:tom:2020');
  const d = await w.call('GET', '/admin/accounts/' + id + '/data', { admin: ADMIN });
  assert.strictEqual(d.status, 200);
  assert.strictEqual(d.json.session.students.length, 4);
  assert.strictEqual(d.json.user, 'tom');
  assert.strictEqual(d.json.year, 2026);
  assert.strictEqual((await w.call('GET', '/admin/accounts/' + id + '/data')).status, 401);
  // restore the app's backup file (Settings › Backup) with 6 students
  const backup = { version: 1, appVersion: 'v3.21.0', exportedAt: '2026-11-20T00:00:00Z', classYear: 2026, students: Array.from({ length: 6 }, (_, i) => ({ name: 'B' + i })), semester: 2, myBank: { x: [] }, streak: {}, badges: [] };
  const r = await w.call('PUT', '/admin/accounts/' + id + '/data', { admin: ADMIN, body: backup });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.students, 6);
  const now = JSON.parse(w.env.SESSIONS.m.get('session:tom:2020').v);
  assert.strictEqual(now.students.length, 6);
  assert.strictEqual(now.semester, 2);
  assert.ok(Date.parse(now.savedAt) > Date.now() - 5000, 'given a new save time so devices take it in');
  assert.strictEqual(now.streak, undefined, 'only the parts a class holds');
  const kept = [...w.env.SESSIONS.m.entries()].find(([k]) => k.startsWith('restorebak:' + id));
  assert.ok(kept && JSON.parse(kept[1].v).students.length === 4);
  assert.ok(kept[1].exp > Date.now() + 29 * 86400000);
  assert.strictEqual(w.env.SESSIONS.m.get('session:tom:2020').meta.students, 6);
  // something that isn't a class is refused and changes nothing
  assert.strictEqual((await w.call('PUT', '/admin/accounts/' + id + '/data', { admin: ADMIN, body: { hello: 1 } })).status, 400);
  assert.strictEqual((await w.call('PUT', '/admin/accounts/' + id + '/data', { admin: ADMIN, body: 'not json' })).status, 400);
  assert.strictEqual(JSON.parse(w.env.SESSIONS.m.get('session:tom:2020').v).students.length, 6);
  assert.strictEqual((await w.call('GET', '/admin/accounts/' + 'a'.repeat(32) + '/data', { admin: ADMIN })).status, 404);
  const log = auditOf(w).map(a => a.action);
  assert.ok(log.includes('Backup downloaded') && log.includes('Class restored'));
  // the teacher loads the restored class
  assert.strictEqual((await w.call('GET', '/session', { token: 'tom:2020' })).json.session.students.length, 6);
});

test('email accounts: pause stops /class, restore gives a new version, the list has version and progress', async () => {
  const w = world({ ACCOUNTS: 'on', PRICES: 'on', RESEND_API_KEY: 're_test', EMAIL_FROM: 'CC <a@b.c>' });
  await w.call('POST', '/auth/signup', { body: { email: 'kim@school.nsw.edu.au', password: 'a long pass phrase' } });
  const v = await w.call('POST', '/auth/verify', { body: { email: 'kim@school.nsw.edu.au', code: w.codeFor('kim@school.nsw.edu.au') } });
  const tok = v.json.token;
  assert.strictEqual((await w.call('PUT', '/class?year=2026', { bearer: tok, body: cls(3) })).status, 200);
  const users = await w.call('GET', '/admin/users', { admin: ADMIN });
  const u = users.json.users[0];
  assert.strictEqual(u.classes[0].appVersion, 'v3.22.0');
  assert.deepStrictEqual(u.classes[0].progress, { sem: 2, n: 3, g: 2, e: 1, m: 0 });
  assert.strictEqual((await w.call('POST', '/admin/users/' + u.id + '/pause', { admin: ADMIN, body: { paused: true } })).status, 200);
  assert.strictEqual((await w.call('GET', '/class?year=2026', { bearer: tok })).status, 423);
  assert.strictEqual((await w.call('GET', '/me', { bearer: tok })).json.paused, true);
  await w.call('POST', '/admin/users/' + u.id + '/pause', { admin: ADMIN, body: { paused: false } });
  const before = await w.call('GET', '/class?year=2026', { bearer: tok });
  assert.strictEqual(before.status, 200);
  const d = await w.call('GET', '/admin/users/' + u.id + '/class/2026', { admin: ADMIN });
  assert.strictEqual(d.json.session.students.length, 3);
  const r = await w.call('PUT', '/admin/users/' + u.id + '/class/2026', { admin: ADMIN, body: cls(7) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.version, before.json.version + 1);
  const after = await w.call('GET', '/class?year=2026', { bearer: tok });
  assert.strictEqual(after.json.session.students.length, 7);
  // a device still on the old version is told to merge, not allowed to overwrite
  const stale = await w.call('PUT', '/class?year=2026', { bearer: tok, body: cls(1), headers: { 'X-Base-Version': String(before.json.version) } });
  assert.strictEqual(stale.status, 409);
});

test('the notice: admin publishes, every teacher reads it, it ends after its last day, admin removes it', async () => {
  const w = world();
  assert.deepStrictEqual((await w.call('GET', '/notice')).json, { notice: null });
  assert.strictEqual((await w.call('PUT', '/admin/notice', { body: { text: 'hi' } })).status, 401);
  assert.strictEqual((await w.call('PUT', '/admin/notice', { admin: ADMIN, body: { text: '   ' } })).status, 400);
  assert.strictEqual((await w.call('PUT', '/admin/notice', { admin: ADMIN, body: { text: 'x', until: '2020-01-01' } })).status, 400);
  const r = await w.call('PUT', '/admin/notice', { admin: ADMIN, body: { text: 'Reports due Friday 5 June.', until: '2099-06-05', tone: 'important' } });
  assert.strictEqual(r.status, 200);
  const n = (await w.call('GET', '/notice')).json.notice;
  assert.strictEqual(n.text, 'Reports due Friday 5 June.');
  assert.strictEqual(n.tone, 'important');
  assert.match(n.id, /^[0-9a-f]{12}$/);
  // past its last day it is no longer sent
  const stored = JSON.parse(w.env.SESSIONS.m.get('config:notice').v);
  stored.until = '2020-01-01';
  await w.env.SESSIONS.put('config:notice', JSON.stringify(stored));
  assert.strictEqual((await w.call('GET', '/notice')).json.notice, null);
  assert.strictEqual((await w.call('GET', '/admin/notice', { admin: ADMIN })).json.notice.text, 'Reports due Friday 5 June.');
  await w.call('DELETE', '/admin/notice', { admin: ADMIN });
  assert.strictEqual((await w.call('GET', '/admin/notice', { admin: ADMIN })).json.notice, null);
  assert.ok(auditOf(w).some(a => a.action === 'Notice published'));
});

test('error reports are grouped, counted by version, limited per address, listed and cleared by the admin', async () => {
  const w = world();
  const rep = (ver, ip) => w.call('POST', '/errors', { ip, body: { msg: 'TypeError: x is undefined', src: 'report-comment-builder.html', line: 120, col: 4, stack: 'at f', version: ver, view: 'build', ua: 'UA' } });
  assert.strictEqual((await rep('v3.22.0')).status, 200);
  await rep('v3.22.0'); await rep('v3.21.0');
  await w.call('POST', '/errors', { body: { msg: 'Other', src: 'x', line: 1 } });
  assert.strictEqual((await w.call('POST', '/errors', { body: { msg: '' } })).status, 400);
  const list = await w.call('GET', '/admin/errors', { admin: ADMIN });
  assert.strictEqual(list.json.items.length, 2);
  const e = list.json.items.find(x => x.msg.startsWith('TypeError'));
  assert.strictEqual(e.count, 3);
  assert.deepStrictEqual(e.versions, { 'v3.22.0': 2, 'v3.21.0': 1 });
  assert.strictEqual(e.views.build, 3);
  for (let i = 0; i < 20; i++) await rep('v3.22.0', '9.9.9.9');
  assert.strictEqual((await rep('v3.22.0', '9.9.9.9')).status, 429);
  assert.strictEqual((await w.call('GET', '/admin/errors')).status, 401);
  await w.call('DELETE', '/admin/errors/' + e.fp, { admin: ADMIN });
  assert.strictEqual((await w.call('GET', '/admin/errors', { admin: ADMIN })).json.items.length, 1);
  await w.call('DELETE', '/admin/errors', { admin: ADMIN });
  assert.strictEqual((await w.call('GET', '/admin/errors', { admin: ADMIN })).json.items.length, 0);
});

test('suggestions: a teacher sees their own, with the status and reply the admin gives; old-style ones still work', async () => {
  const w = world();
  const key = 'a1'.repeat(16), other = 'b2'.repeat(16);
  await w.call('POST', '/feedback', { body: { type: 'New feature', message: 'Please add a dark mode', keys: [key] } });
  await w.call('POST', '/feedback', { body: { message: 'Someone else', keys: [other] } });
  await w.call('POST', '/feedback', { body: { message: 'No key at all' } });
  const mine = await w.call('POST', '/feedback/mine', { body: { keys: [key] } });
  assert.strictEqual(mine.json.items.length, 1);
  assert.strictEqual(mine.json.items[0].status, 'new');
  assert.strictEqual(mine.json.items[0].owner, undefined);
  const all = await w.call('GET', '/admin/feedback', { admin: ADMIN });
  assert.strictEqual(all.json.items.length, 3);
  assert.ok(all.json.items.every(x => x.owner === undefined), 'the owner fingerprint is not sent');
  const id = mine.json.items[0].id;
  const p = await w.call('PATCH', '/admin/feedback/' + encodeURIComponent(id), { admin: ADMIN, body: { status: 'planned', reply: 'Coming next week.' } });
  assert.strictEqual(p.status, 200);
  const again = (await w.call('POST', '/feedback/mine', { body: { keys: [key, other] } })).json.items;
  assert.strictEqual(again.length, 2);
  const mineNow = again.find(x => x.id === id);
  assert.strictEqual(mineNow.status, 'planned');
  assert.strictEqual(mineNow.reply, 'Coming next week.');
  assert.ok(mineNow.repliedAt);
  assert.strictEqual((await w.call('PATCH', '/admin/feedback/' + encodeURIComponent(id), { body: { status: 'done' } })).status, 401);
  // deleting takes it out of the teacher's list too
  await w.call('DELETE', '/admin/feedback/' + encodeURIComponent(id), { admin: ADMIN });
  assert.strictEqual((await w.call('POST', '/feedback/mine', { body: { keys: [key] } })).json.items.length, 0);
  assert.ok(!w.env.SESSIONS.m.has('fbmine:' + sha(key)));
  assert.deepStrictEqual((await w.call('POST', '/feedback/mine', { body: { keys: ['not-a-key'] } })).json, { items: [] });
});

test('the admin log lists the newest actions first; deleting a teacher is logged', async () => {
  const w = world();
  await w.call('PUT', '/session', { token: 'zoe:1234', body: cls(1) });
  await w.call('POST', '/admin/accounts/pause', { admin: ADMIN, body: { acct: sha('zoe:1234'), paused: true } });
  await new Promise(r => setTimeout(r, 5));
  await w.call('DELETE', '/admin/accounts/' + sha('session:zoe:1234'), { admin: ADMIN });
  const log = await w.call('GET', '/admin/audit', { admin: ADMIN });
  assert.deepStrictEqual(log.json.items.map(x => x.action), ['delete', 'Paused']);
  assert.ok(!w.env.SESSIONS.m.has('flag:' + sha('zoe:1234')), 'the pause goes with the account');
  assert.strictEqual((await w.call('GET', '/admin/audit')).status, 401);
});
