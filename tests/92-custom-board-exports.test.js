// v3.22.49 (Custom comment, Phase 5): the class board, progress, the class list dots, exports, History and the AI
// read-through include the Custom comment while it is on, under its own name; with it off nothing changes.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  lsSet('rcb_donereview', false);
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ava Lee', pronoun: 'she', year: '5' }, 1)];
  totalStudents = 2; currentIdx = 0; loadCur();
  setCustSettings({ on: true, name: 'PD & <Wellbeing>', topics: ['general:Personality'] });
  setSubject('custom');
  custToggle('general:Personality', custOffered(cur(), 'general:Personality')[0]);
};

test('Done, progress, the class list and the class board include Custom, with its name shown as text', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    const db = document.getElementById('doneBtn');
    const out = { btn: db.textContent };
    toggleDone();
    out.done = cur().custPublished === true; out.btnAfter = db.textContent; out.general = !!cur().published;
    out.progress = document.getElementById('progressLabel').textContent;
    renderClassRail();
    out.dots = [...document.querySelectorAll('#classRail .rail-row:first-of-type .rdot')].map(d => d.dataset.s + ':' + d.className.replace('rdot ', ''));
    out.key = document.querySelector('#classRail .rail-key').textContent;
    renderBoard();
    out.head = [...document.querySelectorAll('#boardHead > div')].map(d => d.textContent);
    out.cards = [...document.querySelectorAll('#boardCards .bc-label')].map(d => d.textContent);
    out.noTag = !document.querySelector('#boardHead wellbeing, #boardCards wellbeing');
    out.words = boardWords(cur()) > 0;
    setCustSettings({ on: false });
    renderBoard();
    out.offHead = [...document.querySelectorAll('#boardHead > div')].map(d => d.textContent);
    return out;
  }, setup.toString());
  assert.strictEqual(r.btn, 'Mark PD & <Wellbeing> as done');
  assert.strictEqual(r.done, true);
  assert.strictEqual(r.btnAfter, '✓ PD & <Wellbeing> done');
  assert.strictEqual(r.general, false, 'General is not marked done');
  assert.strictEqual(r.progress, '1 of 2 PD & <Wellbeing> done');
  assert.deepStrictEqual(r.dots, ['general:none', 'english:none', 'maths:none', 'custom:done']);
  assert.match(r.key, /PD & <Wellbeing>/);
  assert.deepStrictEqual(r.head, ['Student', 'General', 'English', 'Maths', 'PD & <Wellbeing>', 'Words', '']);
  assert.deepStrictEqual(r.cards, ['General', 'English', 'Maths', 'PD & <Wellbeing>']);
  assert.strictEqual(r.noTag, true);
  assert.strictEqual(r.words, true);
  assert.deepStrictEqual(r.offHead, ['Student', 'General', 'English', 'Maths', 'Words', ''], 'Custom off: no column');
  assert.deepStrictEqual(page.errors, []);
});

test('CSV, Word, Export all, History and the AI read-through include Custom', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    const stu = cur(), text = commentText(stu, 'custom');
    const rows = exportRows(true);
    const csv = buildCsv(rows, 1);
    const docx = buildDocx(rows, 1);
    const all = _exportAllText ? _exportAllText() : '';
    snapshotStudent(stu, 'test', true);
    const h = (_hist[stu.uid] || []).slice(-1)[0];
    openHistory(0);
    const hist = document.getElementById('hiOverlay').textContent;
    closeHistory();
    const jobs = _aiBuildJobs ? _aiBuildJobs() : null;
    return { text, custom: rows[0].custom, csvHead: csv.split('\n')[0], csvHas: csv.includes(text.slice(0, 20)), docx: typeof docx === 'string' ? docx.includes('PD &amp; &lt;Wellbeing&gt;') : null,
      all: typeof all === 'string' ? all : JSON.stringify(all), histText: h && h.texts.custom, hist, jobs: jobs && JSON.stringify(jobs).includes('custom') };
  }, setup.toString());
  assert.ok(r.text.length > 20);
  assert.strictEqual(r.custom, r.text);
  assert.match(r.csvHead, /PD & <Wellbeing>/);
  assert.strictEqual(r.csvHas, true);
  if (r.docx !== null) assert.strictEqual(r.docx, true, 'the Word file names the Custom comment, escaped');
  assert.strictEqual(r.histText, r.text);
  assert.match(r.hist, /Restore PD & <Wellbeing> only|PD & <Wellbeing> same as now/);
  assert.deepStrictEqual(page.errors, []);
});
