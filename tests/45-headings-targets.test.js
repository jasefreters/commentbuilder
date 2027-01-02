// v3.22.6 (audit A2, A6, A7): the app and the demo have one h1 on every screen (the Class board title is an h2),
// (inline underlined text links inside a sentence are exempt under WCAG 2.5.8) and the mark buttons, Quick mode switch, year edit, All strands and progress controls are at least 24 px high.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('demo.html has one h1', () => {
  const demo = fs.readFileSync(path.join(__dirname, '..', 'demo.html'), 'utf8');
  assert.strictEqual((demo.match(/<h1[\s>]/g) || []).length, 1);
});

test('one h1 on Build, Review and the Class board; small controls are 24 px or more', async () => {
  const page = await openApp();
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.evaluate(() => { students = ['Sam', 'Ava'].map((n, i) => _normStudent({ name: n + ' Smith', pronoun: i ? 'she' : 'he', year: '5' }, i)); totalStudents = 2; currentIdx = 0; loadCur(); });
  for (const [s, v] of [['general', 'build'], ['english', 'build'], ['general', 'publish'], ['general', 'stats']]) {
    await page.evaluate(([s, v]) => { setSubject(s); setView(v); render(); }, [s, v]);
    const n = await page.evaluate(() => document.querySelectorAll('h1').length);
    assert.strictEqual(n, 1, s + ' ' + v + ' has ' + n + ' h1');
    const small = await page.evaluate(() => [...document.querySelectorAll('.grade-btn, .quick-switch, .year-edit, #progressWrap, button[data-on-click="openGradeEntry()"]')]
      .filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !getComputedStyle(e).textDecorationLine.includes('underline') && (b.height < 24 || b.width < 24); })
      .map(e => e.className + ' ' + e.innerText.slice(0, 20) + ' ' + Math.round(e.getBoundingClientRect().height)));
    assert.deepStrictEqual(small, [], s + ' ' + v);
  }
  assert.deepStrictEqual(page.errors, []);
});
