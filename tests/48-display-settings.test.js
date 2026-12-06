// v3.22.9: Text size, Easy to read font and High contrast (Settings > Appearance). This device only; they never
// change comment text, and they survive a reload.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('display settings apply, show as chosen, change no comment text and are applied before the page draws', async () => {
  const page = await openApp();
  await page.setViewportSize({ width: 1366, height: 800 });
  const r = await page.evaluate(() => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)]; totalStudents = 1; currentIdx = 0;
    students[0].draftOverride = 'Sam is a kind and helpful student.'; loadCur(); setSubject('general'); setView('build'); render();
    const before = commentText(students[0], 'general');
    const fs0 = parseFloat(getComputedStyle(document.querySelector('#buildView .centre')).zoom || '1');
    toggleSettings('appearance');
    setTextSize('xl'); setEasyFont(true); setHighContrast(true);
    const d = document.documentElement, cs = getComputedStyle(d);
    return {
      before, after: commentText(students[0], 'general'),
      ts: d.getAttribute('data-textsize'), font: d.getAttribute('data-font'), hc: d.getAttribute('data-contrast'),
      zoom: parseFloat(getComputedStyle(document.querySelector('#buildView .centre')).zoom), fs0,
      fontVar: cs.getPropertyValue('--font'), t0: cs.getPropertyValue('--t0').trim(), bg: cs.getPropertyValue('--bg-1').trim(),
      checked: [...document.querySelectorAll('#settingsPanel [role=radio][aria-checked=true]')].map(b => b.textContent.trim()),
      themeDisabled: document.getElementById('themeSwitch').disabled,
      railZoom: parseFloat(getComputedStyle(document.getElementById('classRail')).zoom || '1'),
    };
  });
  assert.strictEqual(r.after, r.before);
  assert.strictEqual(r.ts, 'xl'); assert.strictEqual(r.font, 'easy'); assert.strictEqual(r.hc, 'high');
  assert.ok(Math.abs(r.zoom - 1.3) < 0.01, 'zoom ' + r.zoom);
  assert.strictEqual(r.railZoom, 1, 'the student list stays the same size');
  assert.match(r.fontVar, /Atkinson Hyperlegible/);
  assert.strictEqual(r.t0.toUpperCase(), '#000000'); assert.strictEqual(r.bg.toUpperCase(), '#FFFFFF');
  for (const t of ['Extra large', 'Easy to read', 'On']) assert.ok(r.checked.includes(t), t + ' not shown as chosen');
  assert.strictEqual(r.themeDisabled, true);

  // reload: the head script applies them before the app runs
  await page.reload();
  const after = await page.evaluate(() => ({ ts: document.documentElement.getAttribute('data-textsize'), font: document.documentElement.getAttribute('data-font'), hc: document.documentElement.getAttribute('data-contrast') }));
  assert.deepStrictEqual(after, { ts: 'xl', font: 'easy', hc: 'high' });
  await page.evaluate(() => { setTextSize(''); setEasyFont(false); setHighContrast(false); });
  const off = await page.evaluate(() => ['data-textsize', 'data-font', 'data-contrast'].map(a => document.documentElement.hasAttribute(a)));
  assert.deepStrictEqual(off, [false, false, false]);
  assert.deepStrictEqual(page.errors.filter(e => !/fonts\.googleapis/.test(e)), []);
});
