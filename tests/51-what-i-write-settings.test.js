// v3.22.12 (hide subjects and categories, step 1): the "What I write" setting. Subjects and categories can be turned
// off and on, at least one subject and one category per subject stay on, the choice is saved with the other settings
// (the settings blob) and the newer choice wins, and student fingerprints (_hs) never change.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('What I write: switches, guards, saving, settings blob and fingerprints', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)]; totalStudents = 1; currentIdx = 0; loadCur();
    const hs0 = students.map(_hs);
    const out = {};
    toggleSettings('comments');
    out.start = { subj: visibleSubjects(), summary: document.getElementById('wiwSummary').textContent, switches: document.querySelectorAll('[data-wiw-subjsw]').length };
    // turn English and Maths off with the switches
    document.querySelector('[data-wiw-subjsw="english"]').click();
    document.querySelector('[data-wiw-subjsw="maths"]').click();
    out.afterOff = { subj: visibleSubjects(), lastLocked: document.querySelector('[data-wiw-subjsw="general"]').disabled, refused: setSubjOn('general', false) };
    // hide General categories down to one, then try the last
    const all = _catList('general');
    all.slice(1).forEach(c => setCatOn('general', c, false));
    out.cats = { left: visibleCats('general'), refused: setCatOn('general', all[0], false), boxDisabled: document.querySelector('[data-wiw-subj="general"]:checked').disabled };
    out.summary = document.getElementById('wiwSummary').textContent;
    // saved and in the settings blob
    out.saved = lsGet('rcb_hide', null);
    out.blob = getSettingsBlob().hide;
    out.hsSame = JSON.stringify(students.map(_hs)) === JSON.stringify(hs0);
    // an older blob is ignored, a newer one wins
    applySettingsBlob({ hide: { subjects: [], cats: {}, at: 1 } });
    out.olderIgnored = visibleSubjects().length === 1;
    applySettingsBlob({ hide: { subjects: ['maths'], cats: { english: ['Vocabulary'] }, at: Date.now() + 1000 } });
    out.newer = { subj: visibleSubjects(), eng: catOn('english', 'Vocabulary'), engOther: catOn('english', 'Spelling & Grammar') };
    // bad input is cleaned: hiding every subject keeps one
    out.clean = _hideClean({ subjects: ['general', 'english', 'maths'], cats: { maths: _catList('maths') } });
    out.mathsAll = _catList('maths').length;
    return out;
  });
  assert.deepStrictEqual(r.start, { subj: ['general', 'english', 'maths'], summary: 'Everything is shown.', switches: 3 });
  assert.deepStrictEqual(r.afterOff, { subj: ['general'], lastLocked: true, refused: false });
  assert.strictEqual(r.cats.left.length, 1); assert.strictEqual(r.cats.refused, false); assert.strictEqual(r.cats.boxDisabled, true);
  assert.match(r.summary, /^Hidden: English, Maths · \d+ General categories$/);
  assert.deepStrictEqual(r.saved.subjects, ['english', 'maths']);
  assert.deepStrictEqual(r.blob.subjects, ['english', 'maths']);
  assert.strictEqual(r.hsSame, true, 'student fingerprints must not change');
  assert.strictEqual(r.olderIgnored, true);
  assert.deepStrictEqual(r.newer, { subj: ['general', 'english'], eng: false, engOther: true });
  assert.strictEqual(r.clean.subjects.length, 2);
  assert.strictEqual(r.clean.cats.maths.length, r.mathsAll - 1);   // one maths category kept on
  // survives a reload
  await page.reload();
  assert.deepStrictEqual(await page.evaluate(() => visibleSubjects()), ['general', 'english']);
  assert.deepStrictEqual(page.errors, []);
});

test('the demo has no What I write section', () => {
  const demo = fs.readFileSync(path.join(__dirname, '..', 'demo.html'), 'utf8');
  assert.ok(!demo.includes('id="whatIWrite"'));
  const app = fs.readFileSync(path.join(__dirname, '..', 'report-comment-builder.html'), 'utf8');
  assert.ok(app.includes('id="whatIWrite"'));
});
