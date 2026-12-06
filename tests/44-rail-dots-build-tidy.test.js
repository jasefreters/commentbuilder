// v3.22.5: the student list shows small G/E/M dots with no letters, each labelled for hover and screen readers;
// Build no longer has the sentence count or "Save student" in the ⋯ menu.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('rail dots are small, letter-free and labelled; Build drops the sentence count and Save student', async () => {
  const page = await openApp();
  await page.evaluate(() => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Jones', pronoun: 'she', year: '5' }, 1)];
    totalStudents = 2; currentIdx = 0; loadCur(); setSubject('general'); setView('build'); render(); renderClassRail();
  });
  const dots = page.locator('#classRail .rail-row .rdot');
  assert.strictEqual(await dots.count(), 6);
  const info = await dots.evaluateAll(els => els.map(e => ({ text: e.textContent, label: e.getAttribute('aria-label'), title: e.title, w: e.getBoundingClientRect().width })));
  info.forEach(d => {
    assert.strictEqual(d.text, '');
    assert.match(d.label, /^(General|English|Maths): (Done|Draft|Not started)$/);
    assert.strictEqual(d.title, d.label);
    assert.ok(d.w > 0 && d.w <= 12, 'dot is ' + d.w + 'px wide');
  });
  assert.deepStrictEqual(info.slice(0, 3).map(d => d.label.split(':')[0]), ['General', 'English', 'Maths']);

  assert.strictEqual(await page.locator('#draftMeta').count(), 0);
  const menu = await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].map(b => b.textContent.trim()));
  assert.ok(!menu.includes('Save student'), 'Save student still in the menu');
  assert.ok(menu.includes('History') || menu.some(t => /History/.test(t)), 'History should stay');
  assert.deepStrictEqual(page.errors, []);
});
