// v3.22.22 (Bundle I review of the English/Maths Quick pick rules):
// - across every year, mark and strand, a chip that shows always picks something, and only a sentence the usual list offers
// - every English and Maths sentence in a grouped strand has a group (the five "none" sentences were grouped, Jason 15 Dec)
// - Quick mode now starts with the Introduction (overall mark, one "Opening sentence" chip); Below Expectations follows for D or E
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, settle, closeBrowser } = require('./helpers');
after(closeBrowser);

async function ready() { const page = await openApp(); await seedClass(page); return page; }
async function prep(page, subj) {
  await page.evaluate(subj => {
    switchStu(0); setSubject(subj); setView('build');
    const s = cur(), sel = getSubjSelected(); Object.keys(sel).forEach(c => (sel[c] || []).slice().forEach(k => toggleSubjOpt(c, k)));
    const g = subj === 'english' ? (s.engGrades = s.engGrades || {}) : (s.mathGrades = s.mathGrades || {}); Object.keys(g).forEach(k => delete g[k]);
    s.year = '5'; setQuick(true); _quickEnd = false; _quickFull = false; _quickMarkAsked = {}; currentTab = 'Introduction'; render();
  }, subj);
  await settle(page, 150);
}

test('every year, mark and strand: a chip that shows picks something, and only what the usual list offers', async () => {
  const page = await ready();
  const r = await page.evaluate(() => {
    switchStu(0);
    const out = { cases: 0, dead: [], notOffered: [] };
    for (const subj of ['english', 'maths']) {
      setSubject(subj);
      const cats = (subj === 'english' ? ENGLISH_CATS : MATHS_CATS).filter(c => c !== 'Future Directions');
      for (const yr of ['K', '1', '2', '3', '4', '5', '6']) {
        cur().year = yr;
        for (const g of ['A', 'B', 'C', 'D', 'E', null]) for (const cat of cats) {
          const o = subj === 'english' ? (cur().engGrades = cur().engGrades || {}) : (cur().mathGrades = cur().mathGrades || {});
          if (g) o[cat] = [g]; else delete o[cat];
          const elig = _quickSubjElig(cat);
          for (const t of _quickSubjTraits(cat)) {
            if (!quickSubjCandidates(cur(), cat, t, false).length) continue;
            out.cases++;
            const pick = quickSubjPick(cur(), cat, t);
            if (!pick) out.dead.push([subj, yr, g, cat, t.label].join('|'));
            else if (!elig.includes(pick)) out.notOffered.push([subj, yr, g, cat, t.label].join('|'));
          }
        }
      }
    }
    return out;
  });
  assert.ok(r.cases > 2000, 'checked ' + r.cases + ' chips');
  assert.deepStrictEqual(r.dead, []);
  assert.deepStrictEqual(r.notOffered, []);
});

test('every English and Maths sentence in a grouped strand has a group', async () => {
  const page = await ready();
  const miss = await page.evaluate(() => {
    const out = [];
    for (const [subj, bank] of [['english', ENGLISH_BANK], ['maths', MATHS_BANK]]) for (const cat of Object.keys(SUBJ_TRAITS[subj])) {
      const g = new Set(SUBJ_TRAITS[subj][cat].flatMap(t => t.sentences));
      Object.values(bank[cat] || {}).flat().forEach(x => { if (typeof x === 'string' && !g.has(x)) out.push(subj + '|' + cat + '|' + x.slice(0, 60)); });
    }
    return out;
  });
  assert.deepStrictEqual(miss, []);
});

for (const subj of ['english', 'maths']) {
  test('Quick mode starts with the Introduction: overall mark, then one Opening sentence chip (' + subj + ')', async () => {
    const page = await ready(); await prep(page, subj);
    const first = await page.evaluate(() => ({ list: _quickCatList().slice(0, 2), head: document.querySelector('#quickPanel .quick-prog').textContent, q: document.querySelector('#quickPanel .quick-q').textContent }));
    assert.strictEqual(first.list[0], 'Introduction');
    assert.notStrictEqual(first.list[1], 'Below Expectations', 'no Below Expectations screen without a D or E');
    assert.match(first.head, /^1 of \d+ · Introduction$/);
    assert.match(first.q, /^Which overall mark for /);
    await page.click('#quickPanel .quick-chip[data-grade="B"]'); await settle(page, 150);
    const chips = await page.$$eval('#quickPanel .quick-chip', els => els.map(e => e.textContent));
    assert.deepStrictEqual(chips, ['Opening sentence']);
    await page.click('#quickPanel .quick-chip'); await settle(page, 150);
    const r = await page.evaluate(() => ({ picks: (getSubjSelected()['Introduction'] || []).slice(), offeredB: yearSents(getBank()['Introduction'], 'B').list, on: document.querySelector('#quickPanel .quick-chip').classList.contains('on') }));
    assert.strictEqual(r.picks.length, 1);
    assert.ok(r.offeredB.includes(r.picks[0]), 'a B Introduction sentence');
    assert.strictEqual(r.on, true);
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  });

  test('a D or E overall mark adds the Below expectations screen, with the year the work aligns with (' + subj + ')', async () => {
    const page = await ready(); await prep(page, subj);
    await page.click('#quickPanel .quick-chip[data-grade="E"]'); await settle(page, 150);
    assert.strictEqual(await page.evaluate(() => _quickCatList()[1]), 'Below Expectations');
    await page.evaluate(() => quickGo(1)); await settle(page, 150);
    const r = await page.evaluate(() => ({ head: document.querySelector('#quickPanel .quick-prog').textContent, align: !!document.querySelector('#quickPanel #alignStrip'), chips: [...document.querySelectorAll('#quickPanel .quick-chip')].map(e => e.textContent) }));
    assert.match(r.head, /· Below Expectations$/);
    assert.strictEqual(r.align, true);
    assert.deepStrictEqual(r.chips, ['Below expectations sentence']);
    await page.click('#quickPanel #alignStrip button[data-al="3"]'); await settle(page, 150);
    await page.click('#quickPanel .quick-chip'); await settle(page, 150);
    const t = await page.evaluate(subj => commentText(cur(), subj), subj);
    assert.match(t, /beginning of Year 3/);
    // Below Expectations hidden in What I write: no screen
    await page.evaluate(subj => { setCatOn(subj, 'Below Expectations', false); }, subj);
    assert.strictEqual(await page.evaluate(() => _quickCatList().includes('Below Expectations')), false);
    await page.evaluate(subj => setCatOn(subj, 'Below Expectations', true), subj);
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  });
}
