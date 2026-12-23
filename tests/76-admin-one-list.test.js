// Admin panel (v3.22.31): one Accounts screen (email and Google accounts above username + PIN) and the Payments tab.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');

after(closeBrowser);

// A pretend Worker inside the page: records every call, answers from `routes` ("METHOD /path" -> [status, json]).
async function fakeWorker(page, routes) {
  await page.evaluate((routes) => {
    window.__calls = [];
    window.__downloads = [];
    _download = (blob, name) => { window.__downloads.push(name); };
    window.appConfirm = async () => true;   /* v3.22.24 */
    window.fetch = async (url, init = {}) => {
      const path = String(url).replace(CLOUD_WORKER, '').split('?')[0];
      const method = (init.method || 'GET').toUpperCase();
      let body = init.body; try { body = JSON.parse(init.body); } catch (e) {}
      window.__calls.push({ method, path, body });
      const hit = routes[method + ' ' + path] || routes['* ' + path];
      const [status, json] = hit || [404, { error: 'Not found' }];
      return new Response(JSON.stringify(json), { status });
    };
    _adminAuthed = true; _adminKey = 'k';
    document.getElementById('adminOverlay').style.display = 'flex';
    document.getElementById('adminLoginScreen').style.display = 'none';
    document.getElementById('adminAccountsScreen').style.display = 'flex';
  }, routes);
}
const LIST = {
  total: 3, teachers: 2, aiLimitUsd: 2, worker: '2026-12-24', accounts: [
    { id: 'a'.repeat(32), acct: '1'.repeat(32), user: 'jason', year: 2026, username: 'jason', lastSaved: '2026-11-30T08:44:00Z', students: 24, aiUsd: 0.4, appVersion: 'v99.0.0', progress: { sem: 2, n: 24, g: 18, e: 10, m: 12 }, paused: false },
    { id: 'b'.repeat(32), acct: '1'.repeat(32), user: 'jason', year: 2027, username: 'jason (2027)', lastSaved: '2026-11-29T08:44:00Z', students: 1, aiUsd: 0.4, appVersion: 'v3.21.0', progress: { sem: 1, n: 1, g: 0, e: 0, m: 0 }, paused: false },
    { id: 'c'.repeat(32), acct: '2'.repeat(32), user: 'brad', year: 2026, username: 'brad', lastSaved: '2026-11-17T11:07:00Z', students: 29, aiUsd: 0, appVersion: 'v3.19.0', progress: null, paused: true },
  ]
};
const BASE = { 'GET /admin/accounts': [200, LIST], 'GET /version': [200, { worker: '2026-12-24' }], 'GET /admin/feedback': [200, { items: [] }], 'GET /admin/errors': [200, { items: [] }] };


const USERS = { worker: '2026-12-28', users: [{ id: 'd'.repeat(32), email: 'ava@gmail.com', created: 1, lastSeen: Date.now(), access: { state: 'free', plan: 'free' }, classes: [] }] };
const PAY = { attention: 1, payments: [
  { session: 'cs_1', email: 'ava@gmail.com', pass: 'year', amount: 4900, currency: 'aud', at: Date.now(), status: 'paid' },
  { session: 'cs_2', email: 'ben@gmail.com', pass: 'semester', amount: 2900, currency: 'aud', at: Date.now() - 1e6, status: 'refunded', refunded: Date.now() },
  { session: 'cs_3', email: '<b>x</b>@gmail.com', pass: 'year', amount: 4900, currency: 'aud', at: Date.now() - 2e6, status: 'attention', problem: 'no account or pass type' },
] };

test('accounts on: one Accounts screen lists email and Google accounts first, then username + PIN; no separate button', async () => {
  const page = await openApp();
  await fakeWorker(page, { ...BASE, 'GET /admin/users': [200, USERS], 'GET /admin/payments': [200, PAY] });
  const r = await page.evaluate(async () => {
    _acctCfg = { accounts: true };
    await adminRefresh(); await new Promise(res => setTimeout(res, 80));
    const top = document.getElementById('lpAdminUsers');
    return { shown: top.classList.contains('on'), text: top.textContent, pin: document.getElementById('adminAccountCount').textContent,
      rows: document.querySelectorAll('#adminTableBody tr').length, before: !!(top.compareDocumentPosition(document.getElementById('adminTableWrap')) & Node.DOCUMENT_POSITION_FOLLOWING),
      oldBtn: !!document.getElementById('adminUsersBtn'), pay: document.getElementById('adminPayBtn').textContent, payHidden: document.getElementById('adminPayBtn').hidden };
  });
  assert.ok(r.shown); assert.match(r.text, /Email and Google accounts \(1\)/); assert.match(r.text, /ava@gmail\.com/);
  assert.match(r.pin, /^Username and PIN: 2 teachers/); assert.ok(r.rows >= 2); assert.ok(r.before, 'email accounts come first');
  assert.strictEqual(r.oldBtn, false);
  assert.strictEqual(r.payHidden, false); assert.strictEqual(r.pay, 'Payments (1 to check)');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('the Payments tab: paid, refunded, and a flagged payment with what to do; names are shown as text', async () => {
  const page = await openApp();
  await fakeWorker(page, { ...BASE, 'GET /admin/users': [200, USERS], 'GET /admin/payments': [200, PAY] });
  const r = await page.evaluate(async () => {
    _acctCfg = { accounts: true };
    await adminRefresh(); adminShowLp('admPay'); await new Promise(res => setTimeout(res, 80));
    const w = document.getElementById('admPay');
    return { text: w.textContent, bold: !!w.querySelector('td b'), usersHidden: !document.getElementById('lpAdminUsers').classList.contains('on'), on: w.classList.contains('on') };
  });
  assert.ok(r.on); assert.ok(r.usersHidden);
  assert.match(r.text, /Payments \(3\)/); assert.match(r.text, /1 payment couldn’t be matched to a pass/);
  assert.match(r.text, /\$49\.00 AUD/); assert.match(r.text, /Refunded/); assert.match(r.text, /Check: no account or pass type/);
  assert.strictEqual(r.bold, false, 'escaped');
  await page.context().close();
});

test('accounts off: the Accounts screen is as before, with no Payments tab', async () => {
  const page = await openApp();
  await fakeWorker(page, BASE);
  const r = await page.evaluate(async () => {
    await adminRefresh(); await new Promise(res => setTimeout(res, 50));
    return { top: document.getElementById('lpAdminUsers').classList.contains('on'), pin: document.getElementById('adminAccountCount').textContent, pay: document.getElementById('adminPayBtn').hidden };
  });
  assert.deepStrictEqual([r.top, r.pay], [false, true]); assert.match(r.pin, /^2 teachers/);
  await page.context().close();
});
