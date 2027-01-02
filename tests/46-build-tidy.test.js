// v3.22.7: Build has no Copy, Check for issues or Polish (they live in Review); the draft's edit bar shows
// Reset and "Finish editing" with no "Editing draft…" label.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('Build is for building; Review keeps Copy and the checks', async () => {
  const page = await openApp();
  await page.evaluate(() => { students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)]; totalStudents = 1; currentIdx = 0; loadCur(); setSubject('general'); setView('build'); render(); });
  const build = await page.evaluate(() => ({
    copy: document.querySelectorAll('[data-on-click^="copyComment"]').length,
    check: document.querySelectorAll('[data-on-click^="reviewAndCheck"],[data-on-click^="reviewAndPolish"]').length,
    label: document.querySelectorAll('.draft-edit-label').length,
    done: document.querySelector('.draft-done-btn').textContent.trim(),
    copyLabel: !!document.getElementById('copyBtnLabel'),
  }));
  assert.deepStrictEqual(build, { copy: 0, check: 0, label: 0, done: 'Finish editing', copyLabel: false });
  assert.strictEqual(await page.locator('[data-on-click^="copyPublished"]').count(), 1, 'Review still has Copy');
  await page.evaluate(() => { setView('publish'); render(); });
  assert.deepStrictEqual(page.errors, []);
});

// v3.22.18 (asked 8 Dec): no "Next student" button under the draft in Build; the arrows beside the name still move on
test('Build has no Next student button; the arrow beside the name still moves to the next student', async () => {
  const page = await openApp();
  await page.evaluate(() => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Jones', pronoun: 'she', year: '5' }, 1)];
    totalStudents = 2; currentIdx = 0; loadCur(); setSubject('general'); setView('build'); render();
  });
  const r = await page.evaluate(() => ({
    btn: !!document.getElementById('nextStuBtn'),
    words: [...document.querySelectorAll('.p-actions button')].map(b => b.textContent.trim()).filter(t => /Next student/.test(t)),
    done: !!document.getElementById('doneBtn'), more: !!document.getElementById('moreBtn'),
  }));
  assert.deepStrictEqual(r, { btn: false, words: [], done: true, more: true });
  await page.click('#stuNextBtn');
  assert.strictEqual(await page.evaluate(() => currentIdx), 1);
  assert.deepStrictEqual(page.errors, []);
});
