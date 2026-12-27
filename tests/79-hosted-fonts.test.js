// v3.22.36: the fonts come from the site itself, so Google never sees a visit.
// Before this, every page loaded its fonts from fonts.googleapis.com (and the easy-read font on demand).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { browser, closeBrowser } = require('./helpers');
test.after(closeBrowser);

const ROOT = path.join(__dirname, '..');
const PAGES = ['report-comment-builder.html', 'demo.html', 'index.html', 'privacy.html', 'terms.html'];

test('no page names Google\'s font servers', () => {
  for (const f of PAGES) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(s), f + ' still loads fonts from Google');
    assert.match(s, /href="fonts\/fonts\.css"/, f + ' links the hosted fonts');
  }
});

test('every font file named in fonts.css is in the repo, with its licence', () => {
  const css = fs.readFileSync(path.join(ROOT, 'fonts', 'fonts.css'), 'utf8');
  const files = [...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]);
  assert.ok(files.length >= 9);
  for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, 'fonts', f)), 'missing ' + f);
  for (const fam of ['Public Sans', 'Newsreader', 'DM Mono', 'Atkinson Hyperlegible']) assert.ok(css.includes(`'${fam}'`), fam);
  for (const l of ['public-sans', 'newsreader', 'dm-mono', 'atkinson-hyperlegible']) assert.ok(fs.existsSync(path.join(ROOT, 'fonts', `LICENSE-${l}.txt`)));
});

for (const f of PAGES) {
  test(f + ' draws its text in the hosted fonts and asks nothing of Google', async () => {
    const b = await browser();
    const ctx = await b.newContext();
    const asked = [];
    await ctx.route(/^https?:\/\//, route => { asked.push(route.request().url()); route.abort(); });
    const page = await ctx.newPage();
    await page.goto('file://' + path.join(ROOT, f));
    if (f !== 'index.html' && f !== 'privacy.html' && f !== 'terms.html') {
      // the easy-read font, switched on in Settings
      await page.evaluate(() => { localStorage.setItem('rcb_font', '"easy"'); loadDisplay(); });
    }
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate(async () => {
      const want = ['400 16px "Public Sans"', '700 16px "Public Sans"', '400 16px "Newsreader"'];
      if (typeof loadDisplay === 'function') want.push('400 16px "DM Mono"', '400 16px "Atkinson Hyperlegible"');
      const out = {};
      for (const w of want) {
        const faces = await document.fonts.load(w, 'Aa');
        // a face that really loaded from a file, not a system fallback
        out[w] = faces.length > 0 && faces.every(x => x.status === 'loaded');
      }
      return out;
    });
    for (const [w, ok] of Object.entries(loaded)) assert.ok(ok, f + ': ' + w + ' did not load');
    assert.deepStrictEqual(asked.filter(u => /fonts\.(googleapis|gstatic)\.com/.test(u)), []);
    await ctx.close();
  });
}

test('names with Vietnamese and other accented letters are drawn in the hosted fonts too', async () => {
  const b = await browser();
  const ctx = await b.newContext();
  await ctx.route(/^https?:\/\//, route => route.abort());
  const page = await ctx.newPage();
  await page.goto('file://' + path.join(ROOT, 'report-comment-builder.html'));
  const r = await page.evaluate(async () => {
    const out = {};
    for (const [fam, text] of [['Public Sans', 'Nguyễn Łucja'], ['Newsreader', 'Nguyễn Łucja']]) {
      const faces = await document.fonts.load('400 16px "' + fam + '"', text);
      // the Vietnamese and Latin Extended faces must be among those loaded for these letters
      out[fam] = faces.length >= 2 && faces.every(x => x.status === 'loaded');
    }
    return out;
  });
  assert.deepStrictEqual(r, { 'Public Sans': true, 'Newsreader': true });
  await ctx.close();
});
