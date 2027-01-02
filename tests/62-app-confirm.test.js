// v3.22.24 (Bundle J, audit B5): the browser's confirm() pop-ups are replaced by the app's own window. It names the action on its button,
// puts the focus on Cancel for anything destructive, keeps Tab inside, says no on Escape, Cancel or a click outside, and shows the text as text.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { openApp, seedClass, settle, closeBrowser } = require('./helpers');
after(closeBrowser);

test('the app never calls the browser confirm()', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'report-comment-builder.html'), 'utf8')
    .split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.deepStrictEqual(src.match(/(?<![\w.])confirm\(/g) || [], []);
});

const state = page => page.evaluate(() => {
  const ov = document.querySelector('.app-confirm'), a = document.activeElement;
  return ov ? { open: true, msg: ov.querySelector('.ac-msg').textContent, buttons: [...ov.querySelectorAll('button')].map(b => b.textContent), focus: a && a.textContent, inside: ov.contains(a), role: ov.querySelector('[role]').getAttribute('role') } : { open: false };
});

test('deleting a student: "Delete" button, Cancel focused, Escape and Cancel keep the student, Delete removes them', async () => {
  const page = await openApp(); await seedClass(page);
  let browserDialogs = 0; page.on('dialog', d => { browserDialogs++; d.dismiss(); });
  const n0 = await page.evaluate(() => students.length);
  await page.evaluate(() => { removeStu(students.length - 1); }); await settle(page, 200);
  let s = await state(page);
  assert.strictEqual(s.open, true);
  assert.strictEqual(s.role, 'alertdialog');
  assert.match(s.msg, /^Delete .+\? This cannot be undone\.$/);
  assert.deepStrictEqual(s.buttons, ['Cancel', 'Delete']);
  assert.strictEqual(s.focus, 'Cancel', 'the safe button has the focus');
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); assert.ok((await state(page)).inside, 'Tab stays inside'); }
  await page.keyboard.press('Escape'); await settle(page, 200);
  assert.strictEqual((await state(page)).open, false);
  assert.strictEqual(await page.evaluate(() => students.length), n0, 'Escape says no');
  await page.evaluate(() => { removeStu(students.length - 1); }); await settle(page, 200);
  await page.click('.app-confirm .ac-btn:not(.ac-yes)'); await settle(page, 200);
  assert.strictEqual(await page.evaluate(() => students.length), n0, 'Cancel says no');
  await page.evaluate(() => { removeStu(students.length - 1); }); await settle(page, 200);
  await page.mouse.click(5, 5); await settle(page, 200);
  assert.strictEqual(await page.evaluate(() => students.length), n0, 'a click outside says no');
  await page.evaluate(() => { removeStu(students.length - 1); }); await settle(page, 200);
  await page.click('.app-confirm .ac-yes'); await settle(page, 300);
  assert.strictEqual(await page.evaluate(() => students.length), n0 - 1, 'Delete deletes');
  assert.strictEqual(browserDialogs, 0, 'no browser pop-up');
  assert.deepStrictEqual(page.errors, []);
});

test('a non-destructive question names its action and focuses it; the text is shown as text', async () => {
  const page = await openApp(); await seedClass(page);
  await page.evaluate(() => { appConfirm('Fix all the spacing listed?').then(v => { window.__ans = v; }); }); await settle(page, 200);
  let s = await state(page);
  assert.deepStrictEqual(s.buttons, ['Cancel', 'Fix']);
  assert.strictEqual(s.focus, 'Fix');
  await page.keyboard.press('Enter'); await settle(page, 200);
  assert.strictEqual(await page.evaluate(() => window.__ans), true);
  await page.evaluate(() => { appConfirm('Delete <b>x</b><img src=x onerror="window.__pwned=1">?'); }); await settle(page, 200);
  s = await state(page);
  assert.match(s.msg, /<b>x<\/b><img/);
  assert.strictEqual(await page.evaluate(() => !!document.querySelector('.app-confirm b, .app-confirm img') || !!window.__pwned), false);
});

test('the window passes the accessibility check in light, dark and high contrast', async () => {
  const page = await openApp(); await seedClass(page);
  await page.evaluate(fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));   // v3.22.54: not as a <script> tag, which the page's security policy blocks
  const found = {};
  for (const [name, set] of [['light', () => {}], ['dark', () => document.documentElement.classList.add('dark')], ['dark + high contrast', () => setHighContrast(true)]]) {
    for (const msg of ['Delete Sam? This cannot be undone.', 'Sign out? Your class is saved.']) {
      await page.evaluate(([set, msg]) => { document.querySelectorAll('.app-confirm').forEach(o => o.remove()); (new Function('return ' + set))()(); appConfirm(msg); }, [set.toString(), msg]);
      await settle(page, 250);
      const v = await page.evaluate(async () => (await axe.run('.app-confirm', { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })).violations.map(x => x.id));
      if (v.length) found[name + ': ' + msg.slice(0, 8)] = v;
    }
  }
  assert.deepStrictEqual(found, {});
});
