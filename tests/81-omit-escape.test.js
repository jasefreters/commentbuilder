// v3.22.38: Review's Omit tab shows the word it is about to remove as text, never as page code (CLAUDE.md rule 8).
// Before this, the word went into the window unescaped.
const test = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
test.after(closeBrowser);

test('the Omit window shows the word as text', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="synPanel"></div>');
    const mk = document.createElement('mark'); mk.dataset.word = '<img src=x id=omitprobe>&amp;';
    _synOpenMark = mk;
    showOmitPanel();
    const strong = document.querySelector('#synPanel strong');
    return { made: !!document.getElementById('omitprobe'), shown: strong ? strong.textContent : null };
  });
  assert.strictEqual(r.made, false, 'no element is made from the word');
  assert.strictEqual(r.shown, '"<img src=x id=omitprobe>&amp;"');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});
