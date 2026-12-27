// v3.22.40 · Grade and comment check (Jason, 27 Dec: flag at two grades apart; skip a strand with no grade).
// English and Maths only. A sentence the bank offers only for grades two or more from the student's grade, at the student's year,
// is pointed out in Review's Checks column and in Final check. Nothing is saved with the comment.
const test = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
test.after(closeBrowser);

// Gives Ava (Year 5) a grade for one English strand and a sentence offered only for grades `dist` away from it.
const setUp = (page, { grade = 'A', dist = 4, noGrade = false } = {}) => page.evaluate(([grade, dist, noGrade]) => {
  switchStu(students.findIndex(s => s.name === 'Ava')); setSubject('english'); setView('build');
  const gi = GRADE_ORDER.indexOf(grade);
  for (const cat of ENGLISH_CATS) {
    if (cat === 'Introduction' || _GC_SKIP.has(cat) || !ENGLISH_BANK[cat]) continue;
    const key = (ENGLISH_BANK[cat].U || []).find(k => { const o = _gcOffered(cat, k); return o.length && Math.min(...o.map(x => Math.abs(GRADE_ORDER.indexOf(x) - gi))) === dist; });
    if (!key) continue;
    (cur().engSelected[cat] || []).slice().forEach(k => toggleSubjOpt(cat, k));   // only this sentence in the strand
    currentTab = cat; toggleSubjOpt(cat, key);
    cur().engGrades[cat] = noGrade ? [] : [grade];
    render(); setView('publish');
    return { cat, key, usual: _gcOffered(cat, key) };
  }
  return null;
}, [grade, dist, noGrade]);
const cards = page => page.evaluate(() => [...document.querySelectorAll('#gradeCheck .gc-card')].map(c => c.innerText.replace(/\s+/g, ' ')));
const settle = page => page.waitForTimeout(300);

test('a sentence four grades from the strand grade is pointed out, named in plain words', async () => {
  const page = await openApp(); await seedClass(page);
  const s = await setUp(page, { grade: 'A', dist: 4 }); assert.ok(s, 'the bank has such a sentence');
  await settle(page);
  const c = await cards(page);
  assert.strictEqual(c.length, 1);
  assert.match(c[0], new RegExp("Ava’s " + s.cat + " grade is A, but this sentence is usually used for an E at this year level\\."));
  assert.match(c[0], /Show me/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('two grades apart is flagged; one grade apart and a strand with no grade are not', async () => {
  const page = await openApp(); await seedClass(page);
  assert.ok(await setUp(page, { grade: 'A', dist: 2 })); await settle(page);
  assert.strictEqual((await cards(page)).length, 1, 'two apart');
  assert.ok(await setUp(page, { grade: 'D', dist: 1 })); await settle(page);
  assert.strictEqual((await cards(page)).length, 0, 'one apart is normal');
  assert.ok(await setUp(page, { grade: 'A', dist: 4, noGrade: true })); await settle(page);
  assert.strictEqual((await cards(page)).length, 0, 'no grade entered');
  await page.context().close();
});

test('Show me marks the sentence (never saved) and offers sentences for the right grade; choosing one swaps it', async () => {
  const page = await openApp(); await seedClass(page);
  const s = await setUp(page, { grade: 'A', dist: 4 }); await settle(page);
  await page.click('#gradeCheck .gc-show'); await settle(page);
  const r = await page.evaluate(() => ({
    marked: [...document.querySelectorAll('#pubContent span[data-gc]')].map(x => x.textContent),
    alts: [...document.querySelectorAll('#gradeCheck .gc-alt')].map(b => b.textContent),
    buttons: [...document.querySelectorAll('#gradeCheck .gc-acts button')].map(b => b.textContent)
  }));
  assert.strictEqual(r.marked.length, 1);
  assert.deepStrictEqual(r.buttons, ['Change the grade', 'It’s right, leave it']);
  const saved = await page.evaluate(() => { savePublishEdits(); return JSON.stringify(cur()); });
  assert.doesNotMatch(saved, /data-gc/, 'the mark is never saved');
  if (r.alts.length) {
    await page.click('#gradeCheck .gc-alt'); await settle(page);
    const after = await page.evaluate(([cat, key]) => ({ still: (cur().engSelected[cat] || []).includes(key), text: commentText(cur(), 'english'), cards: document.querySelectorAll('#gradeCheck .gc-card').length }), [s.cat, s.key]);
    assert.ok(!after.still, 'the old sentence is no longer picked');
    assert.ok(after.text.includes(r.alts[0]), 'the new sentence is in the comment');
    assert.strictEqual(after.cards, 0, 'the check is now clear');
  }
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('"It’s right, leave it" hides it on this device and it stays hidden', async () => {
  const page = await openApp(); await seedClass(page);
  await setUp(page, { grade: 'A', dist: 4 }); await settle(page);
  await page.click('#gradeCheck .gc-show'); await settle(page);
  await page.click('#gradeCheck .gc-acts button:has-text("leave it")'); await settle(page);
  assert.strictEqual((await cards(page)).length, 0);
  const again = await page.evaluate(() => { setView('build'); setView('publish'); return new Promise(r => setTimeout(() => r(document.querySelectorAll('#gradeCheck .gc-card').length), 300)); });
  assert.strictEqual(again, 0);
  await page.context().close();
});

test('Final check lists it for the class, under Grade', async () => {
  const page = await openApp(); await seedClass(page);
  const s = await setUp(page, { grade: 'A', dist: 4 });
  const r = await page.evaluate(() => { switchStu(0); runFinalCheck(); return _fc.items.filter(x => x.kinds.includes('grade')).map(x => ({ who: students[x.stuIdx].name, subj: x.subj, note: x.note })); });
  assert.ok(r.some(x => x.who === 'Ava' && x.subj === 'english' && x.note.startsWith(s.cat + ' grade is A')), JSON.stringify(r));
  assert.strictEqual(await page.evaluate(() => currentIdx), 0, 'the current student is unchanged');
  await page.context().close();
});

test('General comments are never checked', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => { setSubject('general'); setView('publish'); return gradeMismatches(cur(), 'general').length; });
  assert.strictEqual(r, 0);
  await page.context().close();
});
