// v3.22.45 (Custom comment, Phase 3a): the Custom tab on Build. Shows only while Custom is on with topics, lists the
// ticked topics with their home subject's sentences, uses the student's own strand grade, builds its own comment
// (a new paragraph at each subject change) and never writes General, English or Maths.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Lee', pronoun: 'she', year: '5' }, 1)];
  totalStudents = 2; currentIdx = 0; loadCur();
  students[0].engGrades = { 'Oral Language & Communication': ['B'] };
  setCustSettings({ on: true, name: 'Personal Development', topics: ['general:Personality', 'english:Oral Language & Communication', 'english:Introduction', 'maths:Introduction'] });
  setSubject('general');
};
const others = (stu) => JSON.stringify(Object.keys(stu).filter(k => !_isSubjKey('custom', k)).sort().map(k => [k, stu[k]]));

test('the tab shows only while Custom is on with topics, with its name and topics', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    const out = { hiddenAtStart: getComputedStyle(document.getElementById('tabCustom')).display === 'none' };
    eval(s)();
    const tab = document.getElementById('tabCustom');
    out.shown = !tab.hidden; out.label = tab.firstChild.textContent;
    tab.click();
    out.subj = currentSubject; out.tab = currentTab; out.body = document.body.dataset.subject;
    out.chips = [...document.querySelectorAll('#sidebar [data-cust-tab]')].map(b => b.querySelector('.cat-name').textContent);
    out.title = document.getElementById('cTitle').textContent;
    out.draftTitle = document.querySelector('#draftTitle .p-sub').textContent;
    setCustSettings({ topics: [] });   // no topics: the tab goes and General opens
    out.afterEmpty = { hidden: tab.hidden, subj: currentSubject };
    return out;
  }, setup.toString());
  assert.strictEqual(r.hiddenAtStart, true);
  assert.strictEqual(r.shown, true);
  assert.strictEqual(r.label, 'Personal Development');
  assert.strictEqual(r.subj, 'custom');
  assert.strictEqual(r.tab, 'general:Personality');
  assert.strictEqual(r.body, 'custom');
  assert.deepStrictEqual(r.chips, ['Personality', 'Oral Language & Communication', 'English: Introduction', 'Maths: Introduction', 'Future Directions']);
  assert.strictEqual(r.title, 'Personality');
  assert.strictEqual(r.draftTitle, 'Personal Development draft');
  assert.deepStrictEqual(r.afterEmpty, { hidden: true, subj: 'general' });
  assert.deepStrictEqual(page.errors, []);
});

test('picks build the Custom comment only: paragraphs by subject, names take turns, other comments untouched', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    const stu = students[0], before = JSON.stringify(Object.keys(stu).filter(k => !_isSubjKey('custom', k)).sort().map(k => [k, stu[k]]));
    setSubject('custom');
    document.querySelector('#optsGrid .opt').click();   // Personality
    document.querySelector('#sidebar [data-cust-tab="english:Oral Language & Communication"]').click();
    document.querySelector('#optsGrid .opt').click(); document.querySelector('#optsGrid .opt:not(.sel)').click();
    const out = {
      sel: stu.custSelected, ord: stu.custOrdered,
      text: document.getElementById('outEditable').innerText,
      built: getSubjectPublishText(stu, 'custom'),
      sameOthers: JSON.stringify(Object.keys(stu).filter(k => !_isSubjKey('custom', k)).sort().map(k => [k, stu[k]])) === before,
      chipCount: document.querySelector('#sidebar [data-cust-tab="english:Oral Language & Communication"] .cat-count').textContent,
      state: subjState(stu, 'custom'), general: subjState(stu, 'general'),
      selBtn: document.querySelectorAll('#optsGrid .opt.sel').length
    };
    document.querySelectorAll('#optsGrid .opt.sel')[0].click();   // take one out again
    out.afterOut = stu.custSelected['english:Oral Language & Communication'].length;
    out.ava = Object.keys(students[1]).filter(k => _isSubjKey('custom', k));
    const gBefore = JSON.stringify([stu.selected, stu.ordered, stu.engSelected, stu.mathSelected]);
    clearCurrent();
    out.cleared = Object.keys(stu).filter(k => _isSubjKey('custom', k));
    out.othersKept = JSON.stringify([stu.selected, stu.ordered, stu.engSelected, stu.mathSelected]) === gBefore;
    return out;
  }, setup.toString());
  assert.strictEqual(r.sel['general:Personality'].length, 1);
  assert.strictEqual(r.sel['english:Oral Language & Communication'].length, 2);
  assert.strictEqual(r.ord.length, 3);
  const paras = r.built.split('\n\n');
  assert.strictEqual(paras.length, 2, 'a new paragraph where General changes to English');
  assert.match(paras[0], /^Sam /);
  assert.match(paras[1], /^(He|His) /, 'the turn carries on across the paragraph change');
  assert.strictEqual(r.text.replace(/\s+/g, ' ').trim(), r.built.replace(/\s+/g, ' ').trim());
  assert.strictEqual(r.sameOthers, true, 'General, English and Maths must not change');
  assert.strictEqual(r.chipCount, '2');
  assert.strictEqual(r.state, 'draft');
  assert.strictEqual(r.general, 'none');
  assert.strictEqual(r.selBtn, 2);
  assert.strictEqual(r.afterOut, 1);
  assert.deepStrictEqual(r.ava, [], 'another student is untouched');
  assert.deepStrictEqual(r.cleared, [], 'Clear this comment on the Custom tab clears only Custom');
  assert.strictEqual(r.othersKept, true);
  assert.deepStrictEqual(page.errors, []);
});

test('English and Maths topics use the student\'s own strand grade', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    setSubject('custom');
    const t = 'english:Oral Language & Communication', cat = 'Oral Language & Communication';
    document.querySelector('#sidebar [data-cust-tab="' + t + '"]').click();
    const shown = () => [...document.querySelectorAll('#optsGrid .opt')].map(b => b.textContent.replace(/\s+/g, ' ').trim());
    const out = { active: [...document.querySelectorAll('#gradeSelWrap .grade-btn[class*="active-"]')].map(b => b.dataset.custGrade) };
    const want = (g) => custAsSubj('english', cat, () => bankSentsForGrade(ENGLISH_BANK[cat], g)).map(k => applyRaw(k, cn(cur()), PR[cur().pronoun], yrA(cur(), 'english')).replace(/\s+/g, ' ').trim());
    out.matchB = shown().every((x, i) => x.startsWith(want('B')[i]));
    out.countB = shown().length; out.wantB = want('B').length;
    document.querySelector('#gradeSelWrap [data-cust-grade="B"]').click();   // take B off
    document.querySelector('#gradeSelWrap [data-cust-grade="A"]').click();   // set A
    out.stored = cur().engGrades[cat];
    out.subjAfter = currentSubject; out.tabAfter = currentTab;
    out.countA = shown().length; out.wantA = want('A').length;
    out.dots = document.querySelector('#sidebar [data-cust-tab="' + t + '"] .grade-indicator.A') !== null;
    return out;
  }, setup.toString());
  assert.deepStrictEqual(r.active, ['B']);
  assert.ok(r.wantB > 0); assert.strictEqual(r.countB, r.wantB);
  assert.ok(r.matchB);
  assert.deepStrictEqual(r.stored, ['A'], 'the same stored grade the English tab uses');
  assert.strictEqual(r.subjAfter, 'custom');
  assert.strictEqual(r.tabAfter, 'english:Oral Language & Communication');
  assert.ok(r.wantA > 0); assert.strictEqual(r.countA, r.wantA);
  assert.strictEqual(r.dots, true);
  assert.deepStrictEqual(page.errors, []);
});

test('an unticked topic keeps its picks and brings them back when ticked again', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    setSubject('custom');
    document.querySelector('#optsGrid .opt').click();
    const out = { with: getSubjectPublishText(cur(), 'custom').length > 0 };
    setCustTopic('general:Personality', false);
    out.kept = custPicks(cur(), 'general:Personality').length;
    out.without = getSubjectPublishText(cur(), 'custom');
    out.tab = currentTab;
    setCustTopic('general:Personality', true);
    out.back = getSubjectPublishText(cur(), 'custom').length > 0;
    return out;
  }, setup.toString());
  assert.strictEqual(r.with, true);
  assert.strictEqual(r.kept, 1);
  assert.strictEqual(r.without, '');
  assert.strictEqual(r.tab, 'english:Oral Language & Communication', 'moves to the first topic still ticked');
  assert.strictEqual(r.back, true);
  assert.deepStrictEqual(page.errors, []);
});

test('on Custom: the draft can be typed in (v3.22.46); Quick mode (v3.22.47), Review (v3.22.48) and its own Done tick (v3.22.49)', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    setSubject('custom');
    const el = document.getElementById('outEditable');
    const gone = (id) => { const e = document.getElementById(id); return !e || getComputedStyle(e).display === 'none'; };
    const out = { editable: el.getAttribute('contenteditable'), doneHidden: gone('doneBtn'), quickHidden: gone('quickBtn'), toolsHidden: gone('cTools') };
    const gc = JSON.stringify(cur().custom || null); toggleComposer(); out.noComposer = !document.getElementById('customInput') && JSON.stringify(cur().custom || null) === gc;
    const pub = cur().published;
    document.querySelector('#optsGrid .opt').click(); lsSet('rcb_donereview', false); toggleDone(); out.custDone = cur().custPublished === true; out.generalDone = cur().published === pub; toggleDone();
    setView('publish'); out.view = currentView;
    setView('build'); setSubject('general');
    out.editableAgain = el.getAttribute('contenteditable');
    out.doneBack = !gone('doneBtn') && !gone('cTools');
    setSubject('custom'); setCustSettings({ on: false });
    out.offGoesToGeneral = currentSubject;
    return out;
  }, setup.toString());
  assert.strictEqual(r.editable, 'true');
  assert.strictEqual(r.doneHidden, false, 'Custom has its own Done tick');
  assert.strictEqual(r.quickHidden, false);
  assert.strictEqual(r.toolsHidden, true, 'no Write your own sentence or level filter on Custom yet');
  assert.strictEqual(r.noComposer, true);
  assert.strictEqual(r.generalDone, true, 'never marks General done from the Custom tab');
  assert.strictEqual(r.custDone, true);
  assert.strictEqual(r.view, 'publish');
  assert.strictEqual(r.editableAgain, 'true');
  assert.strictEqual(r.doneBack, true);
  assert.strictEqual(r.offGoesToGeneral, 'general');
  assert.deepStrictEqual(page.errors, []);
});
