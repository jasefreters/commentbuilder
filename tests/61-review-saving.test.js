// v3.22.23 (Bundle J, review of how Review saves edits): every Review tool's change reaches the stored comment, and words that come
// from the AI or a suggestion box are shown and saved as text, never as markup (CLAUDE.md rule 8).
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, openReview, settle, closeBrowser } = require('./helpers');
after(closeBrowser);

const HOSTILE = 'Ava is <b>kind</b> & <img src=x onerror="window.__pwned=1"> brave.';

for (const subj of ['general', 'english', 'maths']) {
  test('Polish (accept the whole comment) saves plain text and survives leaving at once (' + subj + ')', async () => {
    const page = await openApp(); await seedClass(page);
    await openReview(page, 'Ava', subj);
    const r = await page.evaluate(async ([subj, h]) => {
      document.getElementById('polishSuggestion').value = h + ' Polished ending here.';
      acceptPolish();
      const i = currentIdx; switchStu((i + 1) % students.length);   // leave straight away
      await new Promise(r => setTimeout(r, 400));
      switchStu(i);
      const t = commentText(cur(), subj);
      return { markup: !!document.querySelector('#pubContent b, #pubContent img'), pwned: !!window.__pwned, saved: t.includes('<b>kind</b>') && t.includes('Polished ending here.') };
    }, [subj, HOSTILE]);
    assert.deepStrictEqual(r, { markup: false, pwned: false, saved: true });
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  });
}

test('Polish (merge two sentences) changes the words as text, even when it has to search for them', async () => {
  const page = await openApp(); await seedClass(page);
  await openReview(page, 'Ava', 'general');
  const r = await page.evaluate(async h => {
    const spans = [...document.querySelectorAll('#pubContent span[data-si]')];
    const a = spans[0].textContent.trim(), b = spans[1].textContent.trim();
    // a suggestion whose sentences only partly match the spans, so the text search path is used
    window._polishSuggestions = [{ original1: a.slice(5), original2: b.slice(5) }];
    const box = document.createElement('textarea'); box.id = 'polishSugEdit_0'; box.value = h; document.body.appendChild(box);
    acceptPolishSuggestion(0);
    await new Promise(r => setTimeout(r, 400));
    const text = document.getElementById('pubContent').textContent;
    return { markup: !!document.querySelector('#pubContent b, #pubContent img'), pwned: !!window.__pwned, has: text.includes('<b>kind</b>'), goneB: !text.includes(b.slice(5)) };
  }, HOSTILE);
  assert.deepStrictEqual(r, { markup: false, pwned: false, has: true, goneB: true });
  await page.context().close();
});

test('a merge suggestion is added as text', async () => {
  const page = await openApp(); await seedClass(page);
  await openReview(page, 'Ava', 'general');
  const r = await page.evaluate(async h => {
    window.getActiveMergeRules = () => [{ strands: ['x', 'y'] }];
    const box = document.createElement('textarea'); box.id = 'mergeSugEdit_0'; box.value = h; document.body.appendChild(box);
    acceptMergeSuggestion(0);
    await new Promise(r => setTimeout(r, 400));
    return { markup: !!document.querySelector('#pubContent b, #pubContent img'), pwned: !!window.__pwned, has: document.getElementById('pubContent').textContent.includes('<b>kind</b>') };
  }, HOSTILE);
  assert.deepStrictEqual(r, { markup: false, pwned: false, has: true });
  await page.context().close();
});
