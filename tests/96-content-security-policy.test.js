// v3.22.54: every page has a Content-Security-Policy. Inline scripts run only by their hash and inline handlers don't
// run at all, so script injected through a name, a backup or a bank sentence can't run even if it got past escaping.
// This checks the policy blocks what it should and nothing the app needs, on every page and round the app.
const { test, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { browser, seedClass, closeBrowser } = require('./helpers');
after(closeBrowser);

const open = async (file) => {
  const ctx = await (await browser()).newContext(); await ctx.route(/^https?:\/\//, r => r.abort());
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + (e.blockedURI || '') + ' ' + (e.sample || '').slice(0, 40))); });
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  await page.goto('file://' + path.resolve(__dirname, '..', file));
  await page.waitForTimeout(900);
  return { ctx, page };
};

for (const f of ['report-comment-builder.html', 'demo.html', 'index.html', 'privacy.html', 'terms.html']) {
  test(f + ': loads with nothing blocked; injected script and inline handlers are blocked', async () => {
    const { ctx, page } = await open(f);
    const loadViolations = await page.evaluate(() => window.__csp.slice());
    const r = await page.evaluate(async () => {
      window.__ran = 0;
      const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.body.appendChild(s);
      const d = document.createElement('div'); d.innerHTML = '<img src="x" onerror="window.__ran = 2"><button id="cspB" onclick="window.__ran = 3">x</button>'; document.body.appendChild(d);
      document.getElementById('cspB').click();
      await new Promise(res => setTimeout(res, 300));
      return { ran: window.__ran, blocked: window.__csp.length, policy: !!document.querySelector('meta[http-equiv="Content-Security-Policy"]') };
    });
    assert.deepStrictEqual(loadViolations, []);
    assert.strictEqual(r.policy, true);
    assert.strictEqual(r.ran, 0, 'injected script must not run');
    assert.ok(r.blocked >= 2, 'the policy reported what it blocked');
    assert.deepStrictEqual(page.errors, []);
    await ctx.close();
  });
}

test('the app: nothing it needs is blocked while moving round it', async () => {
  const { ctx, page } = await open('report-comment-builder.html');
  await seedClass(page);
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(res => setTimeout(res, ms)), errs = [];
    const steps = [() => { setView('build'); setSubject('general'); }, () => document.querySelector('#optsGrid .opt').click(), () => setSubject('english'),
      () => setView('publish'), () => setView('stats'), () => { setView('build'); toggleSettings('comments'); }, () => toggleSettings('appearance'), () => toggleSettings(),
      () => runFinalCheck(), () => openHistory(0), () => closeHistory(), () => toggleMoreMenu(), () => closeMoreMenu(),
      () => { setCustSettings({ on: true, name: 'PD', topics: ['general:Personality'] }); setSubject('custom'); }, () => setView('publish'), () => setView('build')];
    for (const f of steps) { try { f(); } catch (e) { errs.push(e.message); } await wait(100); }
    return { csp: window.__csp.slice(), errs };
  });
  assert.deepStrictEqual(r.csp, []);
  assert.deepStrictEqual(r.errs, []);
  assert.deepStrictEqual(page.errors, []);
  await ctx.close();
});

test('the policy allows only this site, the Worker and Google sign-in', async () => {
  const { PAGES, policy } = require('../tools/csp');
  const p = policy('', PAGES['report-comment-builder.html']);
  assert.match(p, /script-src 'self' https:\/\/accounts\.google\.com\/gsi\/client/);
  assert.match(p, /connect-src 'self' https:\/\/black-sea-3013\.freters\.workers\.dev https:\/\/accounts\.google\.com\/gsi\//);
  assert.match(p, /object-src 'none'; base-uri 'none'/);
  assert.doesNotMatch(p, /unsafe-eval|script-src[^;]*unsafe-inline|\*/);
  assert.doesNotMatch(policy('', PAGES['demo.html']), /workers\.dev|google/, 'the demo talks to nobody');
});
