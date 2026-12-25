// The editing box in Review: click a highlighted word, choose Edit, change the sentence, Apply.
// These use real clicks and typing.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { openApp, seedClass, snapshot, settle, openReview, changedKeys, closeBrowser } = require('./helpers');
after(closeBrowser);

// Opens the editing box on the first sentence that has a highlighted word, and returns that sentence.
async function openEditBox(page) {
  const idx = await page.evaluate(() => [...document.querySelectorAll('#pubContent span[data-si]')].findIndex(s => s.querySelector('mark.dup-word')));
  assert.ok(idx >= 0, 'the comment has a highlighted word to click');
  const span = page.locator('#pubContent span[data-si]').nth(idx);
  const before = (await span.textContent()).trim();
  await span.locator('mark.dup-word').first().click();
  await page.waitForSelector('#synDropdown', { state: 'visible' });
  await page.click('#synTabEdit');
  await page.waitForSelector('#synEditArea');
  // The app puts the cursor at the end of the box a moment (50 ms) after it opens. A person cannot type before that, but this test
  // could: the cursor move undid its "select all", so the new sentence was added after the old one, now and then.
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'synEditArea');
  return { idx, before };
}
async function applyEdit(page, text) { await page.fill('#synEditArea', text); await page.click('.syn-rewrite-btn.apply'); }

for (const subj of ['english', 'maths']) {
  test(`two changes typed in the editing box are both saved (${subj}), even when leaving at once`, async () => {
    const page = await openApp(); await seedClass(page);
    const start = await snapshot(page);
    await openReview(page, 'Ava', subj);
    const { before } = await openEditBox(page);
    const w = before.split(' '); w[1] = 'ALPHA'; w[w.length - 2] = 'OMEGA';
    await applyEdit(page, w.join(' '));
    await page.evaluate(() => switchStu((currentIdx + 1) % students.length));   // flick to the next student straight away
    await settle(page);
    const end = await snapshot(page);
    assert.deepEqual(changedKeys(start, end), ['Ava|' + subj]);
    assert.ok(end['Ava|' + subj].includes(w.join(' ')), 'the sentence is saved exactly as typed');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}
