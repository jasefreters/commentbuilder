// v3.22.48 (Custom comment, Phase 4): Review and its checks on the Custom comment. Everything reads and writes the
// Custom comment's own fields; General, English and Maths stay exactly as they were.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  window._copied = []; navigator.clipboard.writeText = t => { window._copied.push(t); return Promise.resolve(); };
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Lee', pronoun: 'she', year: '5' }, 1)];
  totalStudents = 2; currentIdx = 0; loadCur();
  students.forEach(s => { s.engGrades = { 'Reading Comprehension': ['B'] }; });
  setCustSettings({ on: true, name: 'PD', topics: ['general:Personality', 'english:Reading Comprehension'] });
  setSubject('custom');
  const stu = students[0];
  custToggle('general:Personality', custOffered(stu, 'general:Personality')[0]);
  custToggle('english:Reading Comprehension', custOffered(stu, 'english:Reading Comprehension')[0]);
  stu.custFD = ['Keep a reading log.'];
};
const keep = (stu) => JSON.stringify([stu.selected, stu.ordered, stu.draftOverride, stu.published, stu.pubEditGeneral, stu.engSelected, stu.engOrdered, stu.engDraft, stu.engDraftEdited, stu.engFD, stu.engPublished, stu.pubEditEnglish, stu.mathSelected, stu.mathOrdered, stu.mathDraft, stu.mathDraftEdited, stu.mathFD, stu.mathPublished, stu.pubEditMaths]);

test('Review opens on the Custom comment, saves its edits to Custom and brings them back to Build', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur(), before = keep(stu);
    setView('publish');
    const btn = document.querySelector('#pubSubj [data-pubsubj="custom"]');
    const out = { view: currentView, btn: !btn.hidden && btn.textContent, on: btn.classList.contains('on'), name: document.getElementById('pubName').textContent,
      paras: document.querySelectorAll('#pubContent p.pub-para:not(.fd-para)').length, fd: document.querySelector('#pubContent p.fd-para').textContent, done: stu.custPublished === true };
    const sp = document.querySelector('#pubContent p.pub-para span[data-si]'); sp.textContent = sp.textContent.replace(/\.$/, ', every day.');
    savePublishEdits();
    out.saved = typeof stu.pubEditCustom === 'string' && stu.pubEditCustom_subject === 'custom';
    out.text = commentText(stu, 'custom');
    setView('build');
    out.draft = stu.custDraft; out.edited = stu.custDraftEdited; out.fdKept = stu.custFD;
    out.same = keep(stu) === before;
    setView('publish'); saveCur(); setView('build');
    out.sameAfterSave = keep(stu) === before;
    switchStu(1); out.tabAfterSwitch = currentTab; out.subjAfterSwitch = currentSubject;
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.strictEqual(r.view, 'publish');
  assert.strictEqual(r.btn, 'PD');
  assert.strictEqual(r.on, true);
  assert.match(r.name, /— PD$/);
  assert.strictEqual(r.paras, 2);
  assert.strictEqual(r.fd, '* Keep a reading log.');
  assert.strictEqual(r.done, true, 'opening Review marks Custom done, as it does English and Maths');
  assert.strictEqual(r.saved, true);
  assert.match(r.text, /, every day\./);
  assert.match(r.draft, /, every day\./);
  assert.match(r.draft, /\n\n/, 'paragraphs are kept');
  assert.strictEqual(r.edited, true);
  assert.deepStrictEqual(r.fdKept, ['Keep a reading log.']);
  assert.strictEqual(r.same, true, 'General, English and Maths must not change');
  assert.strictEqual(r.sameAfterSave, true, 'saving Review on Custom never writes the General Review copy');
  assert.strictEqual(r.tabAfterSwitch, 'general:Personality', 'moving to another student keeps a Custom topic open');
  assert.strictEqual(r.subjAfterSwitch, 'custom');
  assert.deepStrictEqual(page.errors, []);
});

test('Find and replace, Copy all subjects and Copy for School Bytes include the Custom comment', async () => {
  const page = await openApp();
  const r = await page.evaluate(async ([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur(), before = keep(stu);
    const word = custBuiltText(stu).split(/\s+/).find(w => /^[a-z]{6,}$/.test(w));
    openFindReplace();
    const out = { boxes: [...document.querySelectorAll('[data-frs]')].map(b => b.dataset.frs + ':' + b.parentElement.textContent.trim()) };
    document.querySelector('.find-replace') && document.querySelector('.find-replace').remove();
    out.hits = _frFind(word, ['custom']).length;
    out.changed = replaceInStudent(stu, 'custom', word, 'ZZZZ');
    out.text = commentText(stu, 'custom').includes('ZZZZ');
    out.same = keep(stu) === before;
    setView('publish');
    copyAllSubjects(); await new Promise(res => setTimeout(res, 20));
    out.all = window._copied.pop();
    copyForSchoolBytes(); await new Promise(res => setTimeout(res, 20));
    out.sb = window._copied.pop();
    _copyMenu(true); out.fdItem = [...document.querySelectorAll('#copyMenu [data-fd-only]')].every(x => !x.hidden);
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.ok(r.boxes.includes('custom:PD'), 'Find and replace offers the Custom comment by its name');
  assert.strictEqual(r.hits, 1);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.text, true);
  assert.strictEqual(r.same, true);
  assert.match(r.all, /(^|\n\n)PD\n/);
  assert.doesNotMatch(r.sb, /Keep a reading log/);
  assert.strictEqual(r.fdItem, true, 'Copy future directions is offered on Custom');
  assert.deepStrictEqual(page.errors, []);
});

test('Final check, the grade check and Swap work on the Custom comment', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur();
    // an A-level Reading Comprehension sentence with the student's grade set to E
    const t = 'english:Reading Comprehension', aKey = custAsSubj('english', 'Reading Comprehension', () => bankSentsForGrade(ENGLISH_BANK['Reading Comprehension'], 'A'))[0];
    custToggle(t, custPicks(stu, t)[0]); custToggle(t, aKey);
    stu.engGrades = { 'Reading Comprehension': ['E'] };
    const before = keep(stu);
    const out = { mism: gradeMismatches(stu, 'custom').map(x => x.cat + ':' + x.grade + '>' + x.usual) };
    setView('publish'); paintGradeCheck();
    out.card = !document.getElementById('gradeCheck').hidden;
    document.querySelector('#gradeCheck .gc-show').click();
    out.alts = document.querySelectorAll('#gradeCheck .gc-alt').length;
    out.marked = !!document.querySelector('#pubContent span[data-gc]');
    runFinalCheck();
    out.fc = _fc.items.filter(x => x.subj === 'custom').map(x => x.kinds.join(','));
    out.fcLabel = [...document.querySelectorAll('#fcPanel .fc-meta')].some(m => / · PD · /.test(m.textContent));
    // Swap the Personality sentence in Review
    const p0 = custPicks(stu, 'general:Personality')[0];
    const sp = document.querySelector('#pubContent p.pub-para span[data-si]');
    out.found = _swapFind(stu, sp) === p0;
    swapSentence(sp);
    out.swapped = custPicks(stu, 'general:Personality')[0] !== p0;
    out.same = keep(stu) === before;
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.ok(r.mism.some(x => x.startsWith('Reading Comprehension:E>')), JSON.stringify(r.mism));
  assert.strictEqual(r.card, true);
  assert.strictEqual(r.marked, true, 'Show me finds the sentence in the Custom comment');
  assert.ok(r.alts >= 1, 'E sentences for the same skill are offered');
  assert.ok(r.fc.includes('grade'), JSON.stringify(r.fc));
  assert.strictEqual(r.fcLabel, true);
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.swapped, true);
  assert.strictEqual(r.same, true);
  assert.deepStrictEqual(page.errors, []);
});

test('Semester 1 check on the Custom comment, no Polish there, and future direction Swap is on (v3.22.52)', async () => {
  const page = await openApp();
  const r = await page.evaluate(async (s) => {
    eval(s)(); const stu = cur();
    stu.custS1Selected = JSON.parse(JSON.stringify(stu.custSelected)); stu.custS1Ordered = stu.custOrdered.slice();
    const sem = currentSemester; currentSemester = 2;
    const m = s1Matches(stu, 'custom');
    currentSemester = sem;
    const fdSpan = document.createElement('span'); fdSpan.className = 'fd-line';
    await runPolish();
    setView('publish');
    return { same: m.counts.same, fdSwap: _fdSwapOn(fdSpan), polish: getComputedStyle(document.getElementById('polishBtn')).display };
  }, setup.toString());
  assert.strictEqual(r.same, 2, 'both sentences repeat Semester 1');
  assert.strictEqual(r.fdSwap, true);
  assert.strictEqual(r.polish, 'none', 'Polish is for English and Maths only');
  assert.deepStrictEqual(page.errors, []);
});
