// v3.22.46 (Custom comment, Phase 3b): typing in the Custom draft, its own future directions, the Below Expectations
// year and Start from another student. None of it writes General, English or Maths.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Lee', pronoun: 'she', year: '5' }, 1)];
  totalStudents = 2; currentIdx = 0; loadCur();
  students.forEach(s => { s.engGrades = { 'Reading Comprehension': ['C'], 'Below Expectations': ['E'] }; });
  setCustSettings({ on: true, name: 'PD', topics: ['general:Personality', 'english:Reading Comprehension', 'english:Below Expectations'] });
  setSubject('custom');
};
const keep = (stu) => JSON.stringify([stu.selected, stu.ordered, stu.draftOverride, stu.engSelected, stu.engOrdered, stu.engDraft, stu.engDraftEdited, stu.engFD, stu.mathSelected, stu.mathDraft, stu.mathFD, stu.published]);

test('typing in the Custom draft keeps the words; new picks go at the end; future direction lines go to its own list', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur(), before = keep(stu);
    document.querySelector('#optsGrid .opt').click();   // one Personality sentence
    const el = document.getElementById('outEditable');
    const out = { editable: el.getAttribute('contenteditable') };
    el.focus(); el.innerText = 'My own words about Sam.\n\n* Practise reading aloud.'; onDraftInput();
    out.draft = stu.custDraft; out.edited = stu.custDraftEdited; out.fd = stu.custFD;
    el.blur();
    document.querySelector('#sidebar [data-cust-tab="english:Reading Comprehension"]').click();
    document.querySelector('#optsGrid .opt').click();
    out.afterAdd = stu.custDraft;
    out.text = getSubjectPublishText(stu, 'custom');
    document.querySelector('#optsGrid .opt.sel').click();
    out.afterRemove = stu.custDraft;
    out.same = keep(stu) === before;
    out.pane = document.getElementById('outEditable').innerText;
    const gBefore = JSON.stringify([stu.selected, stu.ordered, stu.engFD, stu.mathFD]);
    _swapShowBuild(0, { top: 10, right: 10, height: 10 });
    out.noSwapBtn = !document.getElementById('swapBtn') || document.getElementById('swapBtn').style.display !== 'block';
    swapBuildSentence(0);
    out.swapNoop = JSON.stringify([stu.selected, stu.ordered, stu.engFD, stu.mathFD]) === gBefore;
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.strictEqual(r.editable, 'true');
  assert.strictEqual(r.draft, 'My own words about Sam.');
  assert.strictEqual(r.edited, true);
  assert.deepStrictEqual(r.fd, ['Practise reading aloud.']);
  assert.match(r.afterAdd, /^My own words about Sam\. \S/, 'the new pick goes in after the typed words');
  assert.ok(r.afterAdd.length > 'My own words about Sam.'.length + 10);
  assert.match(r.text, /\n\n\* Practise reading aloud\.$/);
  assert.strictEqual(r.afterRemove, 'My own words about Sam.');
  assert.strictEqual(r.same, true, 'General, English and Maths must not change');
  assert.match(r.pane, /My own words about Sam\./);
  assert.strictEqual(r.noSwapBtn, true, 'no Swap button on the Custom draft yet');
  assert.strictEqual(r.swapNoop, true);
  assert.deepStrictEqual(page.errors, []);
});

test('future directions come from the ticked English and Maths topics, plus your own', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur(), before = keep(stu);
    const out = { chips: [...document.querySelectorAll('#sidebar [data-cust-tab]')].map(b => b.dataset.custTab) };
    document.querySelector('#sidebar [data-cust-tab="custom:Future Directions"]').click();
    out.heads = [...document.querySelectorAll('#optsGrid .grade-divider-label')].map(x => x.textContent);
    const first = document.querySelector('#optsGrid .opt'); out.firstText = first.textContent; first.click();
    const inp = document.getElementById('custFDInput'); inp.value = '  Keep a reading log. '; document.querySelector('#optsGrid .custom-add-btn').click();
    out.fd = stu.custFD.slice();
    out.text = getSubjectPublishText(stu, 'custom');
    out.final = commentText(stu, 'custom');
    out.count = document.querySelector('#sidebar [data-cust-tab="custom:Future Directions"] .cat-count').textContent;
    out.same = keep(stu) === before;
    setCustSettings({ topics: ['general:Personality'] });
    currentTab = 'custom:Future Directions'; render();
    out.generalOnly = { note: !!document.querySelector('#optsGrid .cust-note'), opts: [...document.querySelectorAll('#optsGrid .opt')].map(b => b.textContent), box: !!document.getElementById('custFDInput') };
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.deepStrictEqual(r.chips, ['general:Personality', 'english:Reading Comprehension', 'english:Below Expectations', 'custom:Future Directions']);
  assert.deepStrictEqual(r.heads, ['English: Reading Comprehension']);
  assert.deepStrictEqual(r.fd, [r.firstText, 'Keep a reading log.']);
  assert.strictEqual(r.text, '* ' + r.firstText + '\n* Keep a reading log.');
  assert.strictEqual(r.final, r.text);
  assert.strictEqual(r.count, '2');
  assert.strictEqual(r.same, true);
  assert.strictEqual(r.generalOnly.note, true);
  assert.strictEqual(r.generalOnly.box, true);
  assert.deepStrictEqual(r.generalOnly.opts, [r.firstText, 'Keep a reading log.'], 'picked ones stay listed so they can be taken out');
  assert.deepStrictEqual(page.errors, []);
});

test('Below Expectations: the same year the English tab uses', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    document.querySelector('#sidebar [data-cust-tab="english:Below Expectations"]').click();
    const out = { strip: !!document.getElementById('alignStrip') };
    document.querySelector('#alignStrip [data-al="3"]').click();
    out.english = alignOf(cur(), 'english'); out.subj = currentSubject; out.tab = currentTab;
    out.on = document.querySelector('#alignStrip [data-al="3"]').classList.contains('on');
    document.querySelector('#optsGrid .opt').click();
    out.text = getSubjectPublishText(cur(), 'custom');
    return out;
  }, setup.toString());
  assert.strictEqual(r.strip, true);
  assert.strictEqual(r.english, '3');
  assert.strictEqual(r.subj, 'custom');
  assert.strictEqual(r.tab, 'english:Below Expectations');
  assert.strictEqual(r.on, true);
  assert.doesNotMatch(r.text, /Year \[Y\]/);
  assert.deepStrictEqual(page.errors, []);
});

test('Start from another student copies only the Custom comment, with the name changed', async () => {
  const page = await openApp();
  const r = await page.evaluate(async ([s, k]) => {
    eval(s)(); const keep = eval(k);
    document.querySelector('#optsGrid .opt').click();
    switchStu(1);
    const ava = cur(), before = keep(ava);
    openStartFrom();
    const title = document.getElementById('sfTitle').textContent;
    document.querySelector('#sfOverlay [data-sf="0"]').click();
    await new Promise(res => setTimeout(res, 50));
    return { title, text: commentText(ava, 'custom'), picks: ava.custSelected, same: keep(ava) === before, sam: students[0].custSelected };
  }, [setup.toString(), keep.toString()]);
  assert.strictEqual(r.title, 'Start from another student · PD');
  assert.match(r.text, /^Ava /);
  assert.doesNotMatch(r.text, /Sam/);
  assert.deepStrictEqual(r.picks, r.sam);
  assert.strictEqual(r.same, true);
  assert.deepStrictEqual(page.errors, []);
});
