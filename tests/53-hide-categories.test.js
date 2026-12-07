// v3.22.14 (hide subjects and categories, step 3): a category switched off in What I write leaves the category list,
// Quick mode, Search, S2 ranking, the grade screens and future direction suggestions. Sentences already picked stay in
// the comment. Any category can be hidden (Introduction, Closing Statement, Below Expectations, Future Directions),
// but the last one shown in a subject can't be.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser, seedClass, snapshot } = require('./helpers');
after(closeBrowser);

const sideNames = () => [...document.querySelectorAll('#sidebar .cat-btn .cat-name')].map(x => x.textContent);

test('General: a hidden category with picks leaves the list, Quick mode, Search and S2 ranking; the comment stays', async () => {
  const page = await openApp();
  await seedClass(page);
  const before = await snapshot(page);
  const r = await page.evaluate((sideSrc) => {
    const side = eval(sideSrc);
    setSubject('general');
    const stu = cur(), sel = getSubjSelected();
    const cat = CATS.find(c => GEN_TRAITS[c] && genCatPicks(sel, c).length && c !== CATS[0]);
    const text = commentText(stu, 'general');
    currentTab = cat; render();
    const out = { cat, before: side().includes(cat) };
    setCatOn('general', cat, false);
    out.after = side().includes(cat);
    out.tabMoved = currentTab !== cat;
    out.quick = _quickCatList().includes(cat);
    out.search = _searchCollect(['the', 'student'].slice(0, 1)).groups.some(g => g.cat === cat);
    out.textSame = commentText(stu, 'general') === text;
    out.closing = setCatOn('general', 'Closing Statement', false) && !side().includes('Closing Statement');
    // S2 ranking skips the hidden category
    stu.s1Comment = stu.s1Comment || text;
    currentSemester = 2; try { rankForS2(); } catch (e) {}
    out.ranked = !!(stu.s2RankOrder && stu.s2RankOrder[cat]);
    currentSemester = 1;
    setCatOn('general', cat, true); setCatOn('general', 'Closing Statement', true);
    out.back = side().includes(cat);
    return out;
  }, `(${sideNames})`);
  assert.ok(r.cat, 'found a category with picks');
  assert.deepStrictEqual([r.before, r.after, r.back], [true, false, true], 'sidebar shows, hides, shows: ' + r.cat);
  assert.strictEqual(r.tabMoved, true, 'the open category moves off a hidden one');
  assert.strictEqual(r.quick, false, 'Quick mode skips it');
  assert.strictEqual(r.search, false, 'Search skips it');
  assert.strictEqual(r.textSame, true, 'sentences already picked stay in the comment');
  assert.strictEqual(r.closing, true, 'Closing Statement can be hidden');
  assert.strictEqual(r.ranked, false, 'S2 ranking skips it');
  assert.deepStrictEqual(await snapshot(page), before, 'nothing saved changes');
  assert.deepStrictEqual(page.errors, []);
});

test('English and Maths: Introduction, Below Expectations, a strand and Future Directions can be hidden', async () => {
  const page = await openApp();
  await seedClass(page);
  const before = await snapshot(page);
  const r = await page.evaluate((sideSrc) => {
    const side = eval(sideSrc), out = {};
    for (const subj of ['english', 'maths']) {
      setSubject(subj);
      const strand = subj === 'english' ? 'Vocabulary' : 'Data';
      const fdBefore = getCurFD().slice();
      ['Introduction', 'Below Expectations', strand, 'Future Directions'].forEach(c => setCatOn(subj, c, false));
      const names = side();
      out[subj] = {
        gone: ['Introduction', 'Below Expectations', strand, 'Future Directions'].filter(c => names.includes(c)),
        tab: currentTab, quick: _quickCatList().filter(c => [strand, 'Introduction'].includes(c)),
        search: _searchCollect(['a']).groups.map(g => g.cat).filter(c => ['Future Directions', strand, 'Below Expectations'].includes(c)),
        fdSuggest: autoSuggestFD().length,
      };
      applyFDSuggestions();
      out[subj].fdKept = JSON.stringify(getCurFD()) === JSON.stringify(fdBefore);
      // grade screens skip the hidden strand
      out[subj].grades = _grStrands(subj).includes(strand);
      // an E grade still saves, but Below Expectations offers nothing because it is hidden
      currentTab = 'Introduction'; render();
      out[subj].tabAfterRender = currentTab;
    }
    // the last category can't be unticked
    const subj = 'maths', left = visibleCats(subj);
    left.slice(0, -1).forEach(c => setCatOn(subj, c, false));
    out.lastOff = setCatOn(subj, left[left.length - 1], false);
    out.lastLeft = visibleCats(subj).length;
    MATHS_CATS.forEach(c => setCatOn('maths', c, true)); ENGLISH_CATS.forEach(c => setCatOn('english', c, true));
    return out;
  }, `(${sideNames})`);
  for (const subj of ['english', 'maths']) {
    const o = r[subj];
    assert.deepStrictEqual(o.gone, [], subj + ' sidebar still shows ' + o.gone);
    assert.ok(!['Introduction', 'Below Expectations', 'Future Directions'].includes(o.tab), subj + ' opens a shown category, got ' + o.tab);
    assert.deepStrictEqual(o.quick, [], subj + ' Quick mode');
    assert.deepStrictEqual(o.search, [], subj + ' Search');
    assert.strictEqual(o.fdSuggest, 0, subj + ' no future direction suggestions');
    assert.strictEqual(o.fdKept, true, subj + ' picked future directions stay');
    assert.strictEqual(o.grades, false, subj + ' grade screen skips the strand');
    assert.notStrictEqual(o.tabAfterRender, 'Introduction', subj + ' a hidden category cannot be opened');
  }
  assert.strictEqual(r.lastOff, false, 'the last category stays on');
  assert.strictEqual(r.lastLeft, 1);
  assert.deepStrictEqual(await snapshot(page), before, 'nothing saved changes');
  assert.deepStrictEqual(page.errors, []);
});

test('future directions skip a strand whose sections are all hidden', async () => {
  const page = await openApp();
  await seedClass(page);
  const r = await page.evaluate(() => {
    setSubject('english');
    const all = autoSuggestFD().map(s => s.strand);
    const map = FD_SECTION_STRAND.english, target = all[0];
    Object.keys(map).filter(sec => map[sec] === target).forEach(sec => setCatOn('english', sec, false));
    const after = autoSuggestFD().map(s => s.strand);
    ENGLISH_CATS.forEach(c => setCatOn('english', c, true));
    return { target, after };
  });
  assert.ok(r.target);
  assert.ok(!r.after.includes(r.target), r.target + ' still suggested');
});
