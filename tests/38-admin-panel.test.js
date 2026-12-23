// Admin panel (v3.22.0) against a pretend Worker: version and progress on each teacher, the More row (backup, restore,
// PIN reset, pause), replies to suggestions, error reports, the notice, the log, and the "Worker needs updating" line.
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

test('each teacher shows the app version, progress and a paused pill; an old version is marked', async () => {
  const page = await openApp();
  await fakeWorker(page, BASE);
  const r = await page.evaluate(async () => {
    await adminRefresh(); await new Promise(res => setTimeout(res, 50));
    const rows = [...document.querySelectorAll('#adminTableBody tr')];
    return {
      n: rows.length,
      jason: rows[0].innerText.replace(/\s+/g, ' '),
      brad: rows[1].innerText.replace(/\s+/g, ' '),
      bradOld: !!rows[1].querySelector('.adm-ver.old'),
      jasonOld: !!rows[0].querySelector('.adm-ver.old'),
      note: document.getElementById('adminWorkerNote').hidden,
    };
  });
  assert.strictEqual(r.n, 2);
  assert.match(r.jason, /v99\.0\.0/);
  assert.match(r.jason, /Sem 1: General 0, English 0, Maths 0 of 1 done/, 'progress of the newest year');
  assert.match(r.brad, /paused/i);
  assert.ok(r.bradOld && !r.jasonOld);
  assert.strictEqual(r.note, true, 'the Worker is up to date, so no note');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('More: download a backup, restore from a file, reset a PIN, pause', async () => {
  const page = await openApp();
  await fakeWorker(page, { ...BASE,
    ['GET /admin/accounts/' + 'a'.repeat(32) + '/data']: [200, { user: 'jason', year: 2026, session: { students: [{ name: 'A' }, { name: 'B' }] } }],
    ['PUT /admin/accounts/' + 'a'.repeat(32) + '/data']: [200, { ok: true, students: 3 }],
    'POST /admin/accounts/pin': [200, { ok: true, user: 'jason', moved: 2 }],
    'POST /admin/accounts/pause': [200, { ok: true, paused: true }],
  });
  const r = await page.evaluate(async () => {
    await adminRefresh(); await new Promise(res => setTimeout(res, 50));
    const row = document.querySelector('#adminTableBody tr');
    row.querySelector('[data-admin-more]').click();
    const det = row.nextElementSibling;
    const detText = det.innerText.replace(/\s+/g, ' ');
    det.querySelector('[data-adm-dl="0"]').click();
    await new Promise(res => setTimeout(res, 50));
    const msgDl = document.getElementById('adminMsg').innerText;
    // restore: the file picker is replaced by handing the file in directly
    const realCreate = document.createElement.bind(document);
    document.createElement = (tag) => {
      const el = realCreate(tag);
      if (tag === 'input') el.click = () => {
        const file = new File([JSON.stringify({ version: 1, exportedAt: '2026-11-20T00:00:00Z', students: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] })], 'b.json', { type: 'application/json' });
        Object.defineProperty(el, 'files', { value: [file] }); el.onchange();
      };
      return el;
    };
    det.querySelector('[data-adm-rs="0"]').click();
    await new Promise(res => setTimeout(res, 150));
    document.createElement = realCreate;
    const msgRs = document.getElementById('adminMsg').innerText;
    // reset PIN
    document.querySelector('#adminTableBody tr [data-admin-more]').click();
    const det2 = document.querySelector('#adminTableBody .adm-detail');
    det2.querySelector('[data-adm-pin]').click();
    det2.querySelector('#admPin').value = '482913';
    det2.querySelector('#admPinGo').click();
    await new Promise(res => setTimeout(res, 100));
    const msgPin = document.getElementById('adminMsg').innerText;
    // pause
    document.querySelector('#adminTableBody tr [data-admin-more]').click();
    document.querySelector('#adminTableBody .adm-detail [data-adm-pause]').click();
    await new Promise(res => setTimeout(res, 100));
    return { detText, msgDl, msgRs, msgPin, calls: window.__calls.filter(c => !/^\/(version|admin\/(accounts|feedback|errors))$/.test(c.path)), downloads: window.__downloads };
  });
  assert.match(r.detText, /2026 · 24 students · Sem 2: General 18, English 10, Maths 12 of 24 done/);
  assert.match(r.detText, /2027 · 1 student/);
  assert.deepStrictEqual(r.downloads.length, 1);
  assert.match(r.downloads[0], /^jason-2026-cloud-\d{4}-\d{2}-\d{2}\.json$/);
  assert.match(r.msgDl, /keep it safe/);
  assert.match(r.msgRs, /Restored jason’s 2026 class \(3 students\)/);
  assert.match(r.msgPin, /PIN for jason is now 482913/);
  const pin = r.calls.find(c => c.path === '/admin/accounts/pin');
  assert.deepStrictEqual(pin.body, { acct: '1'.repeat(32), pin: '482913' });
  const put = r.calls.find(c => c.method === 'PUT');
  assert.strictEqual(put.body.students.length, 3);
  const pause = r.calls.find(c => c.path === '/admin/accounts/pause');
  assert.deepStrictEqual(pause.body, { acct: '1'.repeat(32), paused: true });
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('an old Worker: the panel says it needs updating, and the new buttons explain instead of failing', async () => {
  const page = await openApp();
  const old = { ...BASE }; delete old['GET /version']; delete old['GET /admin/errors'];
  await fakeWorker(page, old);   // no /version, no new routes
  const r = await page.evaluate(async () => {
    await adminRefresh(); await new Promise(res => setTimeout(res, 50));
    const note = document.getElementById('adminWorkerNote');
    document.querySelector('#adminTableBody tr [data-admin-more]').click();
    document.querySelector('#adminTableBody .adm-detail [data-adm-pause]').click();
    await new Promise(res => setTimeout(res, 100));
    const msg = document.getElementById('adminMsg').innerText;
    adminShowLp('admErrors'); await new Promise(res => setTimeout(res, 50));
    return { hidden: note.hidden, text: note.innerText, msg, errors: document.getElementById('admErrors').innerText };
  });
  assert.strictEqual(r.hidden, false);
  assert.match(r.text, /Worker needs updating/);
  assert.match(r.msg, /Worker needs updating first/);
  assert.match(r.errors, /once the new Worker is deployed/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('suggestions get a status and reply; errors, the notice and the log show and act', async () => {
  const page = await openApp();
  await fakeWorker(page, { ...BASE,
    'GET /admin/feedback': [200, { items: [{ id: '2026-11-30T01:00:00.000Z-abc', at: '2026-11-30T01:00:00.000Z', type: 'New feature', message: 'Dark mode please', status: 'new', reply: '', hasOwner: true }] }],
    'PATCH /admin/feedback/2026-11-30T01%3A00%3A00.000Z-abc': [200, { ok: true }],
    'GET /admin/errors': [200, { items: [{ fp: 'f'.repeat(32), msg: 'TypeError: x is undefined', src: 'app', line: 12, count: 4, first: '2026-11-29T00:00:00Z', last: '2099-01-01T00:00:00Z', versions: { 'v3.22.0': 4 }, views: { build: 4 }, stack: 'at f' }] }],
    ['DELETE /admin/errors/' + 'f'.repeat(32)]: [200, { ok: true }],
    'GET /admin/notice': [200, { notice: null }],
    'PUT /admin/notice': [200, { ok: true }],
    'GET /admin/audit': [200, { items: [{ at: '2026-11-30T02:00:00Z', action: 'PIN reset', who: 'jason', detail: '2 classes moved to the new PIN' }] }],
  });
  const r = await page.evaluate(async () => {
    await adminRefresh(); await new Promise(res => setTimeout(res, 50));
    const errBadge = document.getElementById('adminErrBtn').innerText;
    await adminShowSuggestions();
    const box = document.querySelector('.fb-replybox');
    box.querySelector('[data-fb-status]').value = 'planned';
    box.querySelector('[data-fb-reply]').value = 'Coming soon.';
    box.querySelector('[data-fb-save]').click();
    await new Promise(res => setTimeout(res, 50));
    const saved = box.querySelector('[data-fb-msg]').innerText;
    adminShowLp('admErrors'); await new Promise(res => setTimeout(res, 50));
    const errText = document.getElementById('admErrors').innerText.replace(/\s+/g, ' ');
    document.querySelector('#admErrors [data-err-del]').click(); await new Promise(res => setTimeout(res, 50));
    adminShowLp('admNotice'); await new Promise(res => setTimeout(res, 50));
    document.getElementById('ntText').value = 'Reports due Friday.';
    document.getElementById('ntTone').value = 'important';
    document.querySelector('[data-nt-go]').click(); await new Promise(res => setTimeout(res, 80));
    adminShowLp('admLog'); await new Promise(res => setTimeout(res, 50));
    const log = document.getElementById('admLog').innerText.replace(/\s+/g, ' ');
    return { errBadge, saved, errText, log, calls: window.__calls };
  });
  assert.match(r.errBadge, /1 new/);
  assert.strictEqual(r.saved, 'Saved.');
  const patch = r.calls.find(c => c.method === 'PATCH');
  assert.deepStrictEqual(patch.body, { status: 'planned', reply: 'Coming soon.' });
  assert.match(r.errText, /4 times/);
  assert.match(r.errText, /TypeError: x is undefined/);
  assert.ok(r.calls.some(c => c.method === 'DELETE' && c.path === '/admin/errors/' + 'f'.repeat(32)));
  const put = r.calls.find(c => c.method === 'PUT' && c.path === '/admin/notice');
  assert.deepStrictEqual(put.body, { text: 'Reports due Friday.', until: '', tone: 'important' });
  assert.match(r.log, /PIN reset jason 2 classes moved/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});
