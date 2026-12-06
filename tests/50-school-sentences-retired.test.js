// v3.22.11: the three General sentences that named Ambarvale are retired. They are not offered in the bank, Quick mode,
// Search or Swap, but a comment that already uses one keeps it.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('Ambarvale sentences are not offered, and built comments keep them', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    const gone = [...RETIRED].filter(s => /Ambarvale/.test(s));
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Jones', pronoun: 'she', year: '5' }, 1)];
    totalStudents = 2; currentIdx = 0; loadCur(); setSubject('general'); setView('build');
    const cat = CATS.find(c => (RAW[c] || []).includes(gone[0]));
    // Ava's comment already uses one
    const offered = [];
    CATS.forEach(c => { currentTab = c; render(); document.querySelectorAll('.opt').forEach(o => offered.push(o.textContent)); });
    const quick = CATS.flatMap(c => { try { return (GEN_TRAITS[c] || []).flatMap(t => quickCandidates(students[0], c, t, false) || []); } catch (e) { return []; } });
    return { n: gone.length, inRaw: gone.every(s => CATS.some(c => RAW[c].includes(s))), offered: offered.filter(t => /Ambarvale/.test(t)).length,
      quick: quick.filter(s => /Ambarvale/.test(typeof s === 'string' ? s : JSON.stringify(s))).length,
      inSem: gone.map(s => inSemester(s, 1) || inSemester(s, 2)), cat, first: gone[0] };
  });
  assert.strictEqual(r.n, 3);
  assert.strictEqual(r.inRaw, true, 'they stay in RAW so built comments keep working');
  assert.strictEqual(r.offered, 0);
  assert.strictEqual(r.quick, 0);
  assert.deepStrictEqual(r.inSem, [false, false, false]);
  // a student whose comment already uses one still sees it ticked and keeps it in the comment
  const after = await page.evaluate(({ cat, first }) => {
    students[1].selected[cat] = [first]; students[1].ordered = [first]; switchStu(0); switchStu(1); currentTab = cat; render();
    return { shown: [...document.querySelectorAll('.opt')].some(o => /Ambarvale/.test(o.textContent)), text: commentText(students[1], 'general') };
  }, r);
  assert.strictEqual(after.shown, true, 'a picked retired sentence stays in the list');
  assert.match(after.text, /Ambarvale/);
  assert.deepStrictEqual(page.errors, []);
});
