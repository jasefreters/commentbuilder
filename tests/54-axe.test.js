// v3.22.15: an automatic accessibility check (axe-core, WCAG 2.0, 2.1 and 2.2 A and AA) on every main screen of the app,
// in light, dark and high contrast, at desktop and phone width, every Settings tab, Final check, the landing page and the
// demo. It catches missing labels, low contrast, bad roles and the like as soon as they are added.
const { test, after } = require('node:test');
const assert = require('node:assert');
const path = require('path'), fs = require('fs');
const { openApp, seedClass, closeBrowser, browser } = require('./helpers');
after(closeBrowser);

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function axeProblems(page) {
  await page.waitForTimeout(250);
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(AXE);   // v3.22.54: not as a <script> tag, which the page's security policy blocks
  return page.evaluate(async tags => (await axe.run(document, { runOnly: tags })).violations.map(v =>
    v.id + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')), TAGS);
}
async function screens(page, list) {
  const found = {};
  for (const [label, fn, arg] of list) { await page.evaluate(fn, arg); const p = await axeProblems(page); if (p.length) found[label] = p; }
  return found;
}

test('the app: Build, Review and the Class board in light, dark and high contrast', async () => {
  const page = await openApp();
  await page.setViewportSize({ width: 1366, height: 900 });
  await seedClass(page);
  const found = await screens(page, [
    ['Build General', () => { setView('build'); setSubject('general'); render(); }],
    ['Build English', () => { setSubject('english'); render(); }],
    ['Build Maths', () => { setSubject('maths'); render(); }],
    ['Review', () => setView('publish')],
    ['Final check', () => runFinalCheck()],
    ['Class board', () => setView('stats')],
    ['dark Build', () => { document.documentElement.classList.add('dark'); setView('build'); render(); }],
    ['dark Review', () => setView('publish')],
    ['dark Class board', () => setView('stats')],
    ['high contrast Build', () => { document.documentElement.classList.remove('dark'); setHighContrast(true); setView('build'); render(); }],
    ['high contrast Review', () => setView('publish')],
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  Object.assign(found, await screens(page, [['phone Build', () => { setHighContrast(false); setView('build'); render(); }], ['phone Review', () => setView('publish')]]));
  assert.deepStrictEqual(found, {});
  assert.deepStrictEqual(page.errors, []);
});

test('every Settings tab', async () => {
  const page = await openApp();
  await seedClass(page);
  await page.evaluate(() => toggleSettings());
  const found = await screens(page, ['appearance', 'comments', 'mine', 'account', 'data', 'ai', 'suggest']
    .map(t => ['Settings ' + t, tab => setSettingsTab(tab), t]));
  assert.deepStrictEqual(found, {});
});

test('the landing page and the demo', async () => {
  const b = await browser(), found = {};
  for (const f of ['index.html', 'privacy.html', 'demo.html']) {
    for (const dark of [false, true]) {
      const ctx = await b.newContext({ colorScheme: dark ? 'dark' : 'light' });
      await ctx.route(/^https?:\/\//, r => r.abort());
      const p = await ctx.newPage();
      await p.goto('file://' + path.resolve(__dirname, '..', f));
      const probs = await axeProblems(p); if (probs.length) found[f + (dark ? ' dark' : '')] = probs;
      await ctx.close();
    }
  }
  assert.deepStrictEqual(found, {});
});
