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
    copy: document.querySelectorAll('[onclick^="copyComment"]').length,
    check: document.querySelectorAll('[onclick^="reviewAndCheck"],[onclick^="reviewAndPolish"]').length,
    label: document.querySelectorAll('.draft-edit-label').length,
    done: document.querySelector('.draft-done-btn').textContent.trim(),
    copyLabel: !!document.getElementById('copyBtnLabel'),
  }));
  assert.deepStrictEqual(build, { copy: 0, check: 0, label: 0, done: 'Finish editing', copyLabel: false });
  assert.strictEqual(await page.locator('[onclick^="copyPublished"]').count(), 1, 'Review still has Copy');
  await page.evaluate(() => { setView('publish'); render(); });
  assert.deepStrictEqual(page.errors, []);
});
