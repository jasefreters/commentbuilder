// Audit A1 and A5 (v3.22.3): grade words on the mark buttons are 11 px at full strength, and the student name box
// shows an outline when reached with the keyboard.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('grade words are readable and the name box shows keyboard focus', async () => {
  const page = await openApp();
  await page.evaluate(() => { students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)]; totalStudents = 1; currentIdx = 0; loadCur(); setSubject('english'); setView('build'); currentTab = Object.keys(getBank()).find(k => k !== 'Introduction' && k !== 'Below Expectations'); render(); });
  const lbl = page.locator('.grade-btn .grade-btn-lbl').first();
  await lbl.waitFor();
  const st = await lbl.evaluate(el => { const c = getComputedStyle(el); return { size: parseFloat(c.fontSize), op: parseFloat(c.opacity) }; });
  assert.ok(st.size >= 11, 'grade word is ' + st.size + 'px');
  assert.strictEqual(st.op, 1);
  assert.strictEqual(await page.locator('.grade-btn span[style*="opacity"]').count(), 0);

  await page.locator('#studentName').focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');   // keyboard focus, so :focus-visible applies
  const ol = await page.locator('#studentName').evaluate(el => document.activeElement === el ? getComputedStyle(el).outlineStyle : 'not focused');
  assert.strictEqual(ol, 'solid');
  assert.deepStrictEqual(page.errors, []);
});
