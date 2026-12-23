// Below Expectations (v3.22.34, Jason 24 Dec 2026): sentences talk about years only. "Below stage expectations" and
// "grade expectations" became "year-level expectations". Comments built with the older wording still count as picked.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');

after(closeBrowser);

test('no Below Expectations sentence says "stage" or "grade" expectations', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    const all = [ENGLISH_BANK, MATHS_BANK].flatMap(b => b['Below Expectations'].U || []);
    return { bad: all.filter(s => /(stage|grade) expectations/.test(s)), yl: all.filter(s => /year-level expectations/.test(s)).length };
  });
  assert.deepStrictEqual(r.bad, []);
  assert.strictEqual(r.yl, 17);
  await page.context().close();
});

test('comments built with the "stage" or "grade" wording still show as picked', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    const pairs = [
      ['{{S}} is working significantly below stage expectations in English and requires ongoing support to complete learning activities successfully.', ENGLISH_BANK],
      ['{{S}} is building {{pos}} confidence in Mathematics and needs assistance to meet grade expectations.', MATHS_BANK],
      // three steps back: the v3.18.2 wording before the "beginning of Year [Y]" change
      ['{{S}} is working significantly below stage expectations and is developing {{pos}} Mathematics skills at a Year [X] level.', MATHS_BANK]
    ];
    return pairs.map(([old, bank]) => {
      const nw = bank['Below Expectations'].U.find(x => x === old.replace(/(stage|grade) expectations/, 'year-level expectations'))
        || bank['Below Expectations'].U.find(x => /year-level expectations and is developing \{\{pos\}\} Mathematics skills in line with the beginning/.test(x));
      return !!nw && subjHas([old], nw);
    });
  });
  assert.deepStrictEqual(r, [true, true, true]);
  await page.context().close();
});
