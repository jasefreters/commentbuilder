// v3.22.52: the tone check and future direction Swap on the Custom comment. Tone reads Custom's General sentences and
// its English and Maths strand grades; Swap gives another future direction from the same strand, in Custom only.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  lsSet('rcb_donereview', false);
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)];
  totalStudents = 1; currentIdx = 0; loadCur();
  students[0].engGrades = { 'Reading Comprehension': ['A'] };
  setCustSettings({ on: true, name: 'PD', topics: ['general:Personality', 'english:Reading Comprehension'] });
  setSubject('custom');
};
const keep = (stu) => JSON.stringify([stu.engFD, stu.mathFD, stu.engSelected, stu.selected, stu.pubEditEnglish, stu.pubEditMaths, stu.pubEditGeneral]);

test('the tone check reads the Custom comment and names it', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)(); const stu = cur();
    custToggle('english:Reading Comprehension', custOffered(stu, 'english:Reading Comprehension')[0]);
    const out = { strong: structuralBand(stu, 'custom'), inReport: 'custom' in toneReport(stu).bands };
    stu.engGrades = { 'Reading Comprehension': ['E'] };
    const b = TIER_BOUNDARIES['Personality'], dev = RAW['Personality'].slice(b.developing).filter(k => inSemester(k)).slice(0, 2);
    dev.forEach(k => custToggle('general:Personality', k));
    out.dev = structuralBand(stu, 'custom');
    stu.selected = { Personality: [RAW['Personality'][0]] }; stu.ordered = [RAW['Personality'][0]];   // a General comment too, so the line shows
    setView('publish'); renderReviewInfo();
    out.line = (document.querySelector('.rv-tone') || {}).textContent || '';
    return out;
  }, setup.toString());
  assert.strictEqual(r.strong, 'strong');
  assert.strictEqual(r.inReport, true);
  assert.strictEqual(r.dev, 'developing');
  assert.match(r.line, /PD /);
  assert.deepStrictEqual(page.errors, []);
});

test('future direction Swap on Custom, in Build and in Review, changes Custom only', async () => {
  const page = await openApp();
  const r = await page.evaluate(([s, k]) => {
    eval(s)(); const keep = eval(k), stu = cur();
    custToggle('general:Personality', custOffered(stu, 'general:Personality')[0]);
    const strand = custFDStrands()[0].strand, items = ENGLISH_FD[strand][getFDStage()];
    stu.custFD = [items[0]]; render();
    const before = keep(stu);
    const el = document.getElementById('outEditable');
    _swapShowBuild('f0', { top: 10, right: 10, height: 10 });
    const out = { btn: document.getElementById('swapBtn') && document.getElementById('swapBtn').style.display === 'block', n: items.length };
    _swapHide();
    swapBuildFD(0);
    out.build = stu.custFD[0]; out.sameStrand = items.includes(stu.custFD[0]) && stu.custFD[0] !== items[0];
    setView('publish');
    const line = document.querySelector('#pubContent p.fd-para .fd-line');
    out.on = _fdSwapOn(line);
    const was = line.textContent; swapFDLine(line);
    out.review = document.querySelector('#pubContent p.fd-para .fd-line').textContent !== was;
    out.same = keep(stu) === before;
    return out;
  }, [setup.toString(), keep.toString()]);
  assert.ok(r.n >= 2);
  assert.strictEqual(r.btn, true);
  assert.strictEqual(r.sameStrand, true);
  assert.strictEqual(r.on, true);
  assert.strictEqual(r.review, true);
  assert.strictEqual(r.same, true, 'English and Maths future directions and Review copies must not change');
  assert.deepStrictEqual(page.errors, []);
});
