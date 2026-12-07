// v3.22.17: future direction lines can be swapped (Review and the Build draft). The next future direction for the same strand and
// stage that is not already in the comment and does not repeat a praised skill; again and again round to the first; only that line changes.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, settle, openReview, closeBrowser } = require('./helpers');
after(closeBrowser);

async function ready() { const page = await openApp(); await seedClass(page); await page.setViewportSize({ width: 1300, height: 900 }); return page; }
// clear student 0's picks in a subject, then pick the first sentence of two different groups
async function setup(page, subj) {
  await page.evaluate(subj => {
    switchStu(0); setSubject(subj); const s = cur();
    if (subj === 'general') CATS.forEach(c => (s.selected[c] || []).slice().forEach(k => genRemoveKey(c, k)));
    else { const sel = getSubjSelected(); Object.keys(sel).forEach(c => (sel[c] || []).slice().forEach(k => toggleSubjOpt(c, k))); s[subj === 'english' ? 'engFD' : 'mathFD'] = []; s[subj === 'english' ? 'engDraft' : 'mathDraft'] = null; s[subj === 'english' ? 'engDraftEdited' : 'mathDraftEdited'] = false; }
    s.draftOverride = null;
    if (subj === 'general') {
      [['Personality', 'kind-and-caring'], ['Effort & Work Habits', null]].forEach(([cat, id]) => { const t = GEN_TRAITS[cat].find(x => (id ? x.id === id : quickCandidates(cur(), cat, x, true).length >= 3)); genAddKey(cat, quickCandidates(cur(), cat, t, false)[0]); });
    } else {
      const g = subj === 'english' ? (s.engGrades = s.engGrades || {}) : (s.mathGrades = s.mathGrades || {}); Object.keys(g).forEach(k => delete g[k]);
      let n = 0;
      for (const cat of Object.keys(SUBJ_TRAITS[subj])) { if (cat === 'Introduction' || n >= 2) continue; g[cat] = ['B']; const t = SUBJ_TRAITS[subj][cat].find(x => quickSubjCandidates(cur(), cat, x, true).length >= 2); if (t) { toggleSubjOpt(cat, quickSubjCandidates(cur(), cat, t, false)[0]); n++; } }
    }
    render();
  }, subj);
  return page.evaluate(() => students[0].name);
}
// give student 0 two future directions: the first two of a Stage 3 strand with at least three
async function withFD(page, subj) {
  return page.evaluate(subj => {
    const bank = subj === 'english' ? ENGLISH_FD : MATHS_FD, fk = subj === 'english' ? 'engFD' : 'mathFD';
    cur().fdStage = 'Stage 3';
    const praised = _skPraised(cur(), subj);   // a strand where nothing repeats a praised skill, so the full cycle is open
    const strand = Object.keys(bank).find(st => (bank[st]['Stage 3'] || []).length >= 4 && bank[st]['Stage 3'].every(t => !_skClash(praised, st, 'Stage 3', t)));
    const list = bank[strand]['Stage 3']; cur()[fk] = [list[0], list[1]]; autoSave(); render();
    return { strand, list, fk };
  }, subj);
}
const fdOf = (page, fk) => page.evaluate(fk => cur()[fk].slice(), fk);

for (const subj of ['english', 'maths']) {
  test('Review: swap a future direction, cycle round, only that line changes (' + subj + ')', async () => {
    const page = await ready(); const name = await setup(page, subj); const { strand, list, fk } = await withFD(page, subj);
    const bodyBefore = await page.evaluate(subj => commentText(cur(), subj).split('\n* ')[0], subj);
    await openReview(page, name, subj);
    await page.hover('#pubContent .fd-line'); await page.waitForSelector('#swapBtn', { state: 'visible' });
    assert.match(await page.getAttribute('#swapBtn', 'aria-label'), /future direction/);
    await page.click('#swapBtn'); await settle(page, 200);
    let fd = await fdOf(page, fk);
    assert.strictEqual(fd[1], list[1], 'the other line is untouched');
    assert.ok(list.includes(fd[0]) && fd[0] !== list[0] && fd[0] !== list[1], 'same strand and stage, not already in the comment: ' + fd[0]);
    assert.match(await page.evaluate(() => document.getElementById('toast').textContent), new RegExp('Swapped \\(' + strand.replace(/[()]/g, '.') + '\\)'));
    // cycle: the first line comes back, and no swap ever gives a line already in the comment
    const seen = [fd[0]];
    for (let k = 0; k < list.length + 1 && fd[0] !== list[0]; k++) {
      await page.evaluate(() => swapFDLine(document.querySelector('#pubContent .fd-line'))); await settle(page, 150);
      fd = await fdOf(page, fk); seen.push(fd[0]);
      assert.notStrictEqual(fd[0], fd[1]);
    }
    assert.strictEqual(fd[0], list[0], 'pressing again comes back round to the first: ' + JSON.stringify({ seen, fd, list }));
    const bodyAfter = await page.evaluate(subj => commentText(cur(), subj).split('\n* ')[0], subj);
    assert.strictEqual(bodyAfter.replace(/\s+/g, ' ').trim(), bodyBefore.replace(/\s+/g, ' ').trim(), 'the comment body is unchanged');
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  });

  test('Build: the same swap, and a typed-over draft keeps every other word (' + subj + ')', async () => {
    const page = await ready(); await setup(page, subj); const { list, fk } = await withFD(page, subj);
    await page.evaluate(subj => {
      setView('build');
      const s = cur(), dk = subj === 'english' ? 'engDraft' : 'mathDraft', ek = subj === 'english' ? 'engDraftEdited' : 'mathDraftEdited';
      s[dk] = 'My own typed words stay exactly so.'; s[ek] = true; render();
    }, subj); await settle(page, 200);
    const idx = await page.evaluate(() => { const el = document.getElementById('outEditable'); return _buildCore(el).fdSpans.length; });
    assert.strictEqual(idx, 2, 'two future direction lines found in the box');
    const hit = await page.evaluate(() => { const el = document.getElementById('outEditable'), c = _buildCore(el); return _buildHit(el, c.fdSpans[1][0] + 3); });
    assert.strictEqual(hit, 'f1');
    await page.evaluate(() => swapBuildFD(1)); await settle(page, 200);
    const fd = await fdOf(page, fk);
    assert.strictEqual(fd[0], list[0]);
    assert.ok(list.includes(fd[1]) && fd[1] !== list[0] && fd[1] !== list[1]);
    const r = await page.evaluate(subj => ({ text: commentText(cur(), subj), html: document.getElementById('outEditable').innerHTML }), subj);
    assert.ok(r.text.startsWith('My own typed words stay exactly so.'), r.text);
    assert.doesNotMatch(r.html, /<(span|b\b|mark|button)/i, 'no markup in the box');
    await page.context().close();
  });
}

test('no option left: says so and changes nothing; edited and hidden lines', async () => {
  const page = await ready(); await setup(page, 'english');
  const r = await page.evaluate(() => {
    const out = {}, s = cur(), bank = ENGLISH_FD;
    s.fdStage = 'Stage 3';
    // a strand whose Stage 3 list is all in the comment already
    const strand = Object.keys(bank).find(st => (bank[st]['Stage 3'] || []).length >= 2);
    s.engFD = bank[strand]['Stage 3'].slice();
    out.none = _fdSwapChoose(s, 'english', s.engFD[0]).msg;
    out.edited = _fdSwapChoose(s, 'english', 'Something I typed myself.').msg;
    // old wording of a reworded Maths future direction can still be swapped
    const old = Object.keys(FD_REWORDS)[0]; s.mathFD = [old];
    out.old = !!_fdSwapChoose(s, 'maths', old).pick;
    // a praised skill is never offered
    return out;
  });
  assert.strictEqual(r.none, 'No other future direction for this strand.');
  assert.strictEqual(r.edited, 'This future direction has been edited, so it cannot be swapped.');
  assert.strictEqual(r.old, true, 'old wording still swaps');
  await page.context().close();
});

test('a future direction that repeats a praised skill is never offered', async () => {
  const page = await ready(); await setup(page, 'english');
  const r = await page.evaluate(() => {
    const s = cur(); s.fdStage = 'Stage 3';
    let found = null;
    for (const strand of Object.keys(ENGLISH_FD)) {
      const list = ENGLISH_FD[strand]['Stage 3'] || []; if (list.length < 3) continue;
      // fake a praised sentence carrying the skill tag of the 2nd future direction
      const tag = _skTag(strand, list[1]); if (!tag) continue;
      found = { strand, list, tag }; break;
    }
    if (!found) return null;
    const real = _skPraised; window._skPraised = () => ({ [found.strand]: [{ text: 'x', tag: found.tag, rank: 99, support: false }] });
    s.engFD = [found.list[0]];
    const pick = _fdSwapChoose(s, 'english', found.list[0]).pick;
    window._skPraised = real;
    const clashes = _skClash({ [found.strand]: [{ text: 'x', tag: found.tag, rank: 99, support: false }] }, found.strand, 'Stage 3', pick);
    return { pick, second: found.list[1], clashes: !!clashes };
  });
  assert.ok(r, 'a tagged future direction exists');
  assert.notStrictEqual(r.pick, r.second, 'the clashing one is skipped');
  assert.strictEqual(r.clashes, false);
  await page.context().close();
});

test('no button when Future Directions is hidden or Swap is off; a typed future direction is shown as text', async () => {
  const page = await ready(); const name = await setup(page, 'english'); await withFD(page, 'english');
  await page.evaluate(() => { cur().engFD = cur().engFD.concat(['<b>bold</b> idea']); render(); });
  await openReview(page, name, 'english');
  const shown = await page.evaluate(() => { const l = [...document.querySelectorAll('#pubContent .fd-line')].pop(); return { text: l.textContent, b: !!l.querySelector('b') }; });
  assert.strictEqual(shown.b, false, 'not read as HTML');
  assert.match(shown.text, /<b>bold<\/b> idea/);
  await page.evaluate(() => setCatOn('english', 'Future Directions', false));
  const off1 = await page.evaluate(() => { const l = document.querySelector('#pubContent .fd-line'); return l ? _fdSwapOn(l) : false; });
  assert.strictEqual(off1, false, 'hidden: no swap');
  await page.evaluate(() => setCatOn('english', 'Future Directions', true));
  await page.evaluate(() => { lsSet('rcb_swapbtn', false); });
  await page.evaluate(() => _swapShow(document.querySelector('#pubContent .fd-line')));
  assert.strictEqual(await page.evaluate(() => { const b = document.getElementById('swapBtn'); return b ? b.style.display : 'none'; }), 'none', 'Swap off: no button');
  await page.context().close();
});

// v3.22.17 (asked 7 Dec): when a strand has run out, or from the ▾ beside Swap, choose a future direction from any strand. Each strand
// shows the student's mark, lowest first. Ones already in the comment are left out; ones that repeat a praised skill carry a note.
for (const where of ['review', 'build']) {
  test('choose from another strand (' + where + '): marks lowest first, picks replace only that line', async () => {
    const page = await ready(); const name = await setup(page, 'english');
    const info = await page.evaluate(() => {
      const s = cur(), bank = ENGLISH_FD; s.fdStage = 'Stage 3';
      // every Stage 3 option of one strand in the comment, so that strand has none left
      const full = Object.keys(bank).find(st => (bank[st]['Stage 3'] || []).length >= 2 && (bank[st]['Stage 3'] || []).length <= 8);
      s.engFD = bank[full]['Stage 3'].slice();
      // marks: Spelling & Grammar E, Reading Comprehension A
      s.engGrades = Object.assign(s.engGrades || {}, { 'Spelling & Grammar': ['E'], 'Reading Comprehension': ['A'] });
      autoSave(); render();
      return { full, n: s.engFD.length };
    });
    if (where === 'review') {
      await openReview(page, name, 'english');
      await page.evaluate(() => swapFDLine(document.querySelector('#pubContent .fd-line')));
    } else {
      await page.evaluate(() => setView('build')); await settle(page, 200);
      await page.evaluate(() => swapBuildFD(0));
    }
    await settle(page, 150);
    assert.match(await page.evaluate(() => document.getElementById('toast').textContent), /No other future direction for this strand\./);
    await page.click('#toast .toast-btn'); await settle(page, 200);
    const menu = await page.evaluate(() => {
      const m = document.getElementById('fdPickMenu');
      return { shown: m.classList.contains('show'), strands: [...m.querySelectorAll('.fdp-strand')].map(b => [b.querySelector('.fdp-grade').textContent, b.querySelector('.fdp-name').textContent]) };
    });
    assert.ok(menu.shown, 'the menu opens');
    assert.deepStrictEqual(menu.strands[0], ['E', 'Spelling'], 'the lowest mark is first');
    const aAt = menu.strands.findIndex(x => x[1] === 'Reading Comprehension'), lastMarked = menu.strands.map(x => x[0]).lastIndexOf('A');
    assert.ok(aAt <= lastMarked && menu.strands.slice(aAt + 1).every(x => x[0] === '–' || x[0] === 'A'), 'unmarked strands come last');
    // open Spelling and pick its first option
    await page.click('#fdPickMenu .fdp-strand'); 
    const pick = await page.evaluate(() => document.querySelector('#fdPickMenu .fdp-list:not([hidden]) .fdp-opt').firstChild.textContent);
    await page.click('#fdPickMenu .fdp-list:not([hidden]) .fdp-opt'); await settle(page, 200);
    const after = await page.evaluate(() => ({ fd: cur().engFD.slice(), open: document.getElementById('fdPickMenu').classList.contains('show') }));
    assert.strictEqual(after.fd[0], pick, 'the first line is replaced');
    assert.strictEqual(after.fd.length, info.n, 'no line added or lost');
    assert.strictEqual(after.open, false, 'the menu closes');
    assert.deepStrictEqual(page.errors, []);
    await page.context().close();
  });
}

test('the menu leaves out lines already in the comment, notes praised skills, skips hidden strands; Escape closes it', async () => {
  const page = await ready(); await setup(page, 'english'); await withFD(page, 'english');
  const r = await page.evaluate(() => {
    const s = cur(), rows = fdPickerStrands(s, 'english');
    const inComment = rows.some(row => row.opts.some(o => s.engFD.includes(o.text)));
    const anyNote = rows.some(row => row.opts.some(o => o.repeats));
    setCatOn('english', 'Spelling & Grammar', false);
    const hidden = fdPickerStrands(s, 'english').some(row => row.strand === 'Spelling');
    setCatOn('english', 'Spelling & Grammar', true);
    openFDPicker({ where: 'build', j: 0 }, { left: 10, top: 10, bottom: 30, right: 50 });
    const opened = document.getElementById('fdPickMenu').classList.contains('show');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return { inComment, anyNote, hidden, opened, closed: !document.getElementById('fdPickMenu').classList.contains('show'), fd: s.engFD.slice() };
  });
  assert.strictEqual(r.inComment, false, 'nothing already in the comment is offered');
  assert.strictEqual(r.anyNote, true, 'a praised skill is offered with a note');
  assert.strictEqual(r.hidden, false, 'a hidden strand is not listed');
  assert.deepStrictEqual([r.opened, r.closed], [true, true]);
});

test('the ▾ beside Swap opens the menu from a future direction line', async () => {
  const page = await ready(); const name = await setup(page, 'english'); await withFD(page, 'english');
  await openReview(page, name, 'english');
  await page.hover('#pubContent .fd-line'); await page.waitForSelector('#swapMore', { state: 'visible' });
  await page.click('#swapMore'); await settle(page, 200);
  assert.ok(await page.evaluate(() => document.getElementById('fdPickMenu').classList.contains('show')));
  await page.hover('#pubContent p.pub-para:not(.fd-para) span[data-si]'); await settle(page, 400);
  await page.mouse.click(5, 5); await settle(page, 200);
  assert.strictEqual(await page.evaluate(() => document.getElementById('fdPickMenu').classList.contains('show')), false, 'a click outside closes it');
  await page.hover('#pubContent p.pub-para:not(.fd-para) span[data-si]'); await page.waitForSelector('#swapBtn', { state: 'visible' });
  assert.strictEqual(await page.isVisible('#swapMore'), false, 'no ▾ on an ordinary sentence');
});
