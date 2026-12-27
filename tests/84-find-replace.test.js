// v3.22.41 · Find and replace across the class (Jason approved the mock-up, 27 Dec).
// A word in comments already built is changed for the ticked comments only, whole words, keeping a capital at the start;
// History keeps each old version first, and Undo puts back exactly what each comment held.
const test = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, snapshot, changedKeys, closeBrowser } = require('./helpers');
test.after(closeBrowser);

// A word that is in at least two students' General comments, and how many comments hold it
const pickWord = page => page.evaluate(() => {
  const words = {};
  students.forEach(s => ((commentText(s, 'general') || '').match(/\b[a-z]{6,}\b/g) || []).forEach(w => { (words[w] = words[w] || new Set()).add(s.name); }));
  const w = Object.keys(words).find(w => words[w].size >= 2 && !/^(always|student|others|during)$/.test(w));
  return w;
});
const openIt = async page => {
  await page.evaluate(() => { switchStu(0); setSubject('general'); setView('publish'); });
  await page.waitForSelector('#pubContent span[data-si]');
  await page.click('#frOpenBtn');
  await page.waitForSelector('.find-replace #frFind');
};

test('the preview lists every comment with the word, and only the ticked ones change', async () => {
  const page = await openApp(); await seedClass(page);
  const word = await pickWord(page); assert.ok(word, 'the made-up class shares a word');
  const before = await snapshot(page);
  await openIt(page);
  await page.fill('#frFind', word); await page.fill('#frTo', 'ZEBRAWORD');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#frList li')].map(li => li.innerText.replace(/\s+/g, ' ')));
  assert.ok(rows.length >= 2);
  assert.ok(rows.every(r => r.includes('ZEBRAWORD')), 'each row shows the change');
  assert.match(await page.textContent('#frYes'), new RegExp('Replace in ' + rows.length + ' comments'));
  await page.uncheck('#frList input[data-fri="0"]');   // keep the first as it is
  const kept = await page.evaluate(() => document.querySelector('#frList li .fr-who').textContent.split(' · '));
  await page.click('#frYes'); await page.waitForTimeout(400);
  const after = await snapshot(page);
  const changed = changedKeys(before, after);
  assert.strictEqual(changed.length, rows.length - 1, 'only the ticked comments changed');
  const keptKey = kept[0] + '|' + kept[1].toLowerCase();
  assert.ok(!changed.includes(keptKey), 'the unticked one is unchanged');
  changed.forEach(k => { assert.match(after[k], /ZEBRAWORD|Zebraword/); assert.doesNotMatch(after[k], new RegExp('\\b' + word + '\\b', 'i')); });
  assert.match(await page.textContent('#toast'), /Replaced “.+” in \d+ comments?\. Earlier versions are in History\./);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('Undo puts every changed comment back exactly, and History holds the old version', async () => {
  const page = await openApp(); await seedClass(page);
  const word = await pickWord(page);
  const before = await snapshot(page);
  await openIt(page);
  await page.fill('#frFind', word); await page.fill('#frTo', 'ZEBRAWORD');
  await page.click('#frYes'); await page.waitForTimeout(400);
  const hist = await page.evaluate(() => Object.values(_hist).some(list => list.some(v => /Before replacing/.test(v.why || v.reason || JSON.stringify(v)))));
  assert.ok(hist, 'History has a version from before the change');
  await page.click('#toast .toast-btn'); await page.waitForTimeout(400);
  const back = await snapshot(page);
  assert.deepStrictEqual(changedKeys(before, back), [], 'everything is as it was');
  await page.context().close();
});

test('whole words only, a capital stays a capital, and unticking a subject leaves it out', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    const t = commentText(students[0], 'general'); const first = (t.match(/^(\w+)/) || [])[1];
    return { first, hits: _frFind(first, ['general']).length, partial: _frFind(first.slice(0, 2), ['general']).length };
  });
  assert.ok(r.hits >= 1);
  assert.strictEqual(r.partial, 0, 'part of a word is not matched');
  await openIt(page);
  await page.uncheck('[data-frs="general"]');
  await page.fill('#frFind', r.first);
  const subj = await page.evaluate(() => [...document.querySelectorAll('#frList .fr-who')].map(x => x.textContent));
  assert.ok(subj.every(x => !/· General/.test(x)), 'General is left out');
  assert.strictEqual(await page.evaluate(() => _jgCase('Kind', 'gentle')), 'Gentle');
  await page.context().close();
});

test('Escape and Cancel close it with nothing changed; Replace is off until something would change', async () => {
  const page = await openApp(); await seedClass(page);
  const before = await snapshot(page);
  await openIt(page);
  assert.ok(await page.isDisabled('#frYes'));
  await page.fill('#frFind', 'kind'); await page.fill('#frTo', 'kind');
  assert.ok(await page.isDisabled('#frYes'), 'the same word is no change');
  await page.keyboard.press('Escape');
  assert.strictEqual(await page.locator('.find-replace').count(), 0);
  await openIt(page); await page.click('#frNo');
  assert.strictEqual(await page.locator('.find-replace').count(), 0);
  assert.deepStrictEqual(changedKeys(before, await snapshot(page)), []);
  await page.context().close();
});

test('text in the preview is shown as text', async () => {
  const page = await openApp(); await seedClass(page);
  await page.evaluate(() => { students[1].draftOverride = 'Ava is <b id="frprobe">kind</b> and caring.'; });
  await openIt(page);
  await page.fill('#frFind', 'caring'); await page.fill('#frTo', '<i id="frprobe2">x</i>');
  assert.strictEqual(await page.evaluate(() => !!document.getElementById('frprobe') || !!document.getElementById('frprobe2')), false);
  await page.context().close();
});
