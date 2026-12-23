// Audit fixes (Dec 2026): the demo and home page describe themselves to search and link previews, and the demo's
// phone header keeps every control on screen.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { browser, closeBrowser } = require('./helpers');
after(closeBrowser);
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('demo: a description, sharing tags and software structured data with no price', () => {
  const d = read('demo.html');
  assert.match(d, /<meta name="description" content="Try Complete Comments[^"]+">/);
  for (const p of ['title', 'description', 'url', 'image']) assert.match(d, new RegExp('<meta property="og:' + p + '" content="[^"]+">'));
  for (const f of ['demo.html', 'index.html']) {
    const ld = JSON.parse(/<script type="application\/ld\+json">([^<]+)<\/script>/.exec(read(f))[1]);
    assert.strictEqual(ld['@type'], 'SoftwareApplication'); assert.strictEqual(ld.name, 'Complete Comments');
    assert.ok(!ld.offers, f + ': no price while it is free');
  }
});

test('demo on a phone: the header fits, with Settings on screen', async () => {
  const ctx = await (await browser()).newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(/^https?:\/\//, r => r.abort());
  const page = await ctx.newPage();
  await page.goto('file://' + path.join(__dirname, '..', 'demo.html'));
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => [...document.querySelectorAll('header button, header a')].filter(e => e.getClientRects().length)
    .map(e => ({ t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20), right: e.getBoundingClientRect().right })));
  assert.ok(r.length > 3);
  for (const e of r) assert.ok(e.right <= 390, e.t + ' runs off the right edge at ' + e.right);
  await ctx.close();
});
