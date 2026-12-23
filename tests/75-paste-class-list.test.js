// Paste a class list (v3.22.30): one student per line, optional pronoun and year, commas or spreadsheet tabs.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
after(closeBrowser);

test('reading a list: pronouns and years in any order, tabs or commas, two-part names, blank lines', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => parseClassList('Ava, she, 5\nSam\the\tYear 4\n\n  Riley ,  they , K \nRuby Lee, f, yr6\nTom, 5, boy\nJo; Kindergarten\nMax'));
  assert.deepStrictEqual(r, [
    { name: 'Ava', pronoun: 'she', year: '5' }, { name: 'Sam', pronoun: 'he', year: '4' }, { name: 'Riley', pronoun: 'they', year: 'K' },
    { name: 'Ruby Lee', pronoun: 'she', year: '6' }, { name: 'Tom', pronoun: 'he', year: '5' }, { name: 'Jo', pronoun: null, year: 'K' },
    { name: 'Max', pronoun: null, year: null },
  ]);
  // a name that happens to be a pronoun-like word is still a name when it comes first
  assert.deepStrictEqual(await page.evaluate(() => parseClassList('Kay, she, 3')), [{ name: 'Kay', pronoun: 'she', year: '3' }]);
  await page.context().close();
});

test('pasting into a new, empty class: the starter student is filled in, everyone else added, nothing else changes', async () => {
  const page = await openApp();
  await page.evaluate(() => toggleSettings('comments'));
  await page.click('[data-swpane="comments"] >> text=Paste a list');
  await page.fill('#cpText', 'Ava, she, 5\nSam, he\nRiley, 5');
  await page.selectOption('#cpPron', 'they');
  assert.match(await page.textContent('#cpPreview'), /Sam · he · no year/);
  assert.match(await page.textContent('#cpPreview'), /Riley · they \(not given\) · Year 5/);
  assert.strictEqual(await page.textContent('#cpYes'), 'Add 3 students');
  await page.click('#cpYes');
  const r = await page.evaluate(() => ({ n: students.length, list: students.map(s => [s.name, s.pronoun, s.year]), uids: new Set(students.map(s => s.uid)).size, dialog: !!document.querySelector('.class-paste') }));
  assert.deepStrictEqual(r.list, [['Ava', 'she', '5'], ['Sam', 'he', ''], ['Riley', 'they', '5']]);
  assert.strictEqual(r.uids, 3); assert.strictEqual(r.dialog, false);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('pasting into a class with work: names already there are left out and the work is untouched', async () => {
  const page = await openApp(); await seedClass(page);
  const before = await page.evaluate(() => JSON.stringify(students));
  await page.evaluate(() => { toggleSettings(); openClassPaste(); });
  await page.fill('#cpText', 'Ava, she, 5\nava\nZoe, she, 5\nZoe');
  assert.match(await page.textContent('#cpPreview'), /Already in your class, so left out: Ava, ava, Zoe/);
  await page.click('#cpYes');
  const r = await page.evaluate(() => ({ old: JSON.stringify(students.slice(0, 6)), names: students.map(s => s.name) }));
  assert.strictEqual(r.old, before, 'existing students are exactly as they were');
  assert.deepStrictEqual(r.names.slice(6), ['Zoe']);
  await page.context().close();
});

test('Cancel and Escape add nothing; an empty paste cannot be added', async () => {
  const page = await openApp();
  await page.evaluate(() => openClassPaste());
  assert.strictEqual(await page.isDisabled('#cpYes'), true);
  await page.fill('#cpText', 'Ava');
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.evaluate(() => students.filter(s => s.name).length), 0);
  await page.evaluate(() => openClassPaste());
  await page.fill('#cpText', 'Ava');
  await page.click('#cpNo');
  assert.strictEqual(await page.evaluate(() => students.filter(s => s.name).length + ':' + !!document.querySelector('.class-paste')), '0:false');
  await page.context().close();
});
