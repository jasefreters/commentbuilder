// v3.22.8: "Year for new students" skips the year question when set, and can fill in students with no year.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

test('default year: new students start in it; fill sets only students with no year', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '' }, 0), _normStudent({ name: 'Ava Jones', pronoun: 'she', year: '3' }, 1)];
    totalStudents = 2; currentIdx = 0; loadCur(); render();
    const out = {};
    // none set: the question appears
    addStu(); out.askedWhenNone = !!document.getElementById('yearPicker');
    document.querySelector('#yearPicker .yp-cancel').click();
    setDefaultYear('5');
    out.saved = getDefaultYear();
    const before = students.length; addStu(); out.added = students.length - before;
    out.newYear = students[students.length - 1].year; out.askedWhenSet = !!document.getElementById('yearPicker');
    toggleSettings('comments'); out.fillShown = document.getElementById('defaultYearFillRow').style.display !== 'none';
    out.sel = document.getElementById('defaultYearSel').value;
    fillMissingYears();
    out.years = students.map(s => s.year);
    out.fillHidden = document.getElementById('defaultYearFillRow').style.display === 'none';
    setDefaultYear(''); out.cleared = getDefaultYear();
    return out;
  });
  assert.deepStrictEqual(r, { askedWhenNone: true, saved: '5', added: 1, newYear: '5', askedWhenSet: false, fillShown: true, sel: '5', years: ['5', '3', '5'], fillHidden: true, cleared: '' });
  assert.deepStrictEqual(page.errors, []);
});
