// v3.22.47 (Custom comment, Phase 3c): Quick mode, Search and Swap on the Custom tab. All of them pick from what each
// topic's full list offers, and none of them writes General, English or Maths.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  localStorage.removeItem('rcb_quickmode');
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)];
  totalStudents = 1; currentIdx = 0; loadCur();
  students[0].engGrades = { 'Reading Comprehension': ['B'] };
  setCustSettings({ on: true, name: 'PD', topics: ['general:Personality', 'english:Reading Comprehension'] });
  setSubject('custom');
};
const keep = (stu) => JSON.stringify([stu.selected, stu.ordered, stu.draftOverride, stu.engSelected, stu.engOrdered, stu.engDraft, stu.engFD, stu.mathSelected, stu.mathFD, stu.published, stu.engGrades]);

test('Quick mode on the Custom tab: tap what fits, topic by topic', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur();
    setQuick(true);
    const out = { panel: !!document.getElementById('quickPanel'), head: document.querySelector('#quickPanel .quick-prog').textContent };
    const chip = document.querySelector('#quickPanel [data-trait]'); out.trait = chip.dataset.trait; chip.click();
    out.genPick = custPicks(stu, 'general:Personality').slice();
    out.inTrait = custTraitOf('general:Personality', out.genPick[0]) && custTraitOf('general:Personality', out.genPick[0]).id;
    out.chipOn = document.querySelector('#quickPanel [data-trait="' + out.trait + '"]').classList.contains('on');
    document.querySelector('#quickPanel [data-trait="' + out.trait + '"]').click();   // tap again: taken out
    out.afterUntap = custPicks(stu, 'general:Personality').length;
    document.querySelector('#quickPanel [data-trait]').click();
    const before = keep(stu);
    [...document.querySelectorAll('#quickPanel .quick-go')].pop().click();   // Next
    out.tab = currentTab;
    out.head2 = document.querySelector('#quickPanel .quick-prog').textContent;
    out.mark = [...document.querySelectorAll('#quickPanel .quick-mk.on')].map(b => b.dataset.grade);
    document.querySelector('#quickPanel [data-trait]').click();
    const rc = custPicks(stu, 'english:Reading Comprehension')[0];
    out.offered = custOffered(stu, 'english:Reading Comprehension').includes(rc);
    out.same = keep(stu) === before;
    document.querySelector('#quickPanel .quick-mk[data-grade="A"]').click();
    out.markA = cur().engGrades['Reading Comprehension'];
    [...document.querySelectorAll('#quickPanel .quick-go')].pop().click();
    out.end = document.querySelector('#quickPanel .quick-prog').textContent;
    [...document.querySelectorAll('#quickPanel .quick-link')].find(b => b.textContent === 'Back').click();
    document.querySelector('#quickPanel .quick-link[title]').click();   // Full list
    out.full = document.querySelectorAll('#optsGrid .opt').length > 0 && !!document.querySelector('#optsGrid .quick-link');
    setQuick(false);
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.strictEqual(r.panel, true);
  assert.strictEqual(r.head, '1 of 2 · Personality');
  assert.strictEqual(r.genPick.length, 1);
  assert.strictEqual(r.inTrait, r.trait);
  assert.strictEqual(r.chipOn, true);
  assert.strictEqual(r.afterUntap, 0);
  assert.strictEqual(r.tab, 'english:Reading Comprehension');
  assert.strictEqual(r.head2, '2 of 2 · Reading Comprehension');
  assert.deepStrictEqual(r.mark, ['B']);
  assert.strictEqual(r.offered, true, 'only what the topic offers at this year and mark');
  assert.strictEqual(r.same, true, 'General, English and Maths must not change');
  assert.deepStrictEqual(r.markA, ['A'], 'the mark is the student\'s own, as in the English tab');
  assert.strictEqual(r.end, 'All 2 topics done');
  assert.strictEqual(r.full, true);
  assert.deepStrictEqual(page.errors, []);
});

test('Search finds sentences across every Custom topic and adds them to Custom only', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur(), before = keep(stu);
    document.querySelector('#sidebar .search-btn').click();
    const inp = document.getElementById('searchInput');
    inp.value = 'the'; _searchQuery = 'the'; custSearchPaint(document.getElementById('searchResults'));
    const out = { heads: [...document.querySelectorAll('#searchResults .search-head span')].map(x => x.textContent) };
    const row = document.querySelector('#searchResults .search-row'); out.sk = row.dataset.sk;
    out.oneBlock = row.children.length >= 1 && row.children[0].classList.contains('search-txt') && !Array.from(row.childNodes).some(n => n.nodeType === 3 && n.nodeValue.trim());
    row.click();
    out.picked = stu.custSelected;
    out.same = keep(stu) === before;
    _searchQuery = '<img src=x onerror=alert(1)>'; custSearchPaint(document.getElementById('searchResults'));
    out.none = !!document.getElementById('searchNone') && !document.querySelector('#searchResults img');
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.deepStrictEqual(r.heads, ['Personality', 'Reading Comprehension']);
  const [t, key] = [r.sk.slice(0, r.sk.indexOf('|')), r.sk.slice(r.sk.indexOf('|') + 1)];
  assert.deepStrictEqual(r.picked, { [t]: [key] });
  assert.strictEqual(r.same, true);
  assert.strictEqual(r.none, true);
  assert.strictEqual(r.oneBlock, true, 'the marked text sits in one block');
  assert.deepStrictEqual(page.errors, []);
});

test('Swap in the Custom draft changes one sentence for another in its group, in Custom only', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur();
    // a Personality sentence from a group with at least two offered sentences
    const t = 'general:Personality', trait = custTraits(t).find(x => custCandidates(stu, t, x).length >= 2);
    custToggle(t, custCandidates(stu, t, trait)[0]);
    const before = keep(stu), old = custPicks(stu, t)[0];
    _swapShowBuild(0, { top: 10, right: 10, height: 10 });
    const out = { btn: document.getElementById('swapBtn') && document.getElementById('swapBtn').style.display === 'block' };
    swapBuildSentence(0);
    const now = custPicks(stu, t)[0];
    out.changed = now !== old; out.sameGroup = custTraitOf(t, now).id === trait.id; out.ord = stu.custOrdered.includes(now) && !stu.custOrdered.includes(old);
    out.same = keep(stu) === before;
    _swapHide();
    stu.custDraft = 'Typed.'; stu.custDraftEdited = true; render();
    _swapShowBuild(0, { top: 10, right: 10, height: 10 });
    out.noBtnTyped = !document.getElementById('swapBtn') || document.getElementById('swapBtn').style.display !== 'block';
    _swapShowBuild('f0', { top: 10, right: 10, height: 10 });
    out.noFdSwap = !document.getElementById('swapBtn') || document.getElementById('swapBtn').style.display !== 'block';
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.strictEqual(r.btn, true);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.sameGroup, true);
  assert.strictEqual(r.ord, true);
  assert.strictEqual(r.same, true);
  assert.strictEqual(r.noBtnTyped, true);
  assert.strictEqual(r.noFdSwap, true);
  assert.deepStrictEqual(page.errors, []);
});

test('search results in the other tabs are one block of text too', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)]; totalStudents = 1; currentIdx = 0; loadCur();
    setSubject('english'); _searchOpen = true; _searchQuery = 'reading'; render();
    const row = document.querySelector('#searchResults .search-row');
    return !!row && row.firstElementChild.classList.contains('search-txt') && !Array.from(row.childNodes).some(n => n.nodeType === 3 && n.nodeValue.trim());
  });
  assert.strictEqual(r, true);
  assert.deepStrictEqual(page.errors, []);
});
