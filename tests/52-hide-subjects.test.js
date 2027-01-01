// v3.22.13 (hide subjects and categories, step 2): a subject switched off in What I write leaves Build, Review, the
// student list, the Class board, Copy all, the exports, Final check and the AI read-through. Nothing is deleted:
// switching it back on brings every comment back exactly as it was. Badges count the first subject shown.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { openApp, closeBrowser, seedClass, snapshot } = require('./helpers');
after(closeBrowser);

test('English and Maths hidden: gone from every screen, list and export; back on, all comments unchanged', async () => {
  const page = await openApp();
  await page.setViewportSize({ width: 1366, height: 900 });
  await seedClass(page);
  const before = await snapshot(page);
  const r = await page.evaluate(async () => {
    setSubject('english');
    setSubjOn('english', false); setSubjOn('maths', false);
    const out = { current: currentSubject };
    const gone = el => getComputedStyle(el).display === 'none' || !el.getClientRects().length;   // what is on screen, not just the flag
    render();
    out.tabs = ['tabGeneral', 'tabEnglish', 'tabMaths'].map(id => gone(document.getElementById(id)));
    out.tabRow = gone(document.getElementById('stuSubjTabs'));
    setView('publish');
    out.pub = [...document.querySelectorAll('[data-pubsubj]')].map(b => getComputedStyle(b).display === 'none');
    setView('build');
    setSubject('maths'); out.afterAsk = currentSubject;
    renderClassRail();
    out.dots = [...document.querySelectorAll('#classRail .rail-row')][0].querySelectorAll('.rdot').length;
    out.key = document.querySelector('#classRail .rail-key').textContent.replace(/\s+/g, ' ').trim();
    setView('stats'); renderBoard();
    out.cards = [...document.querySelectorAll('#boardCards .bc-label')].map(x => x.textContent);
    out.head = [...document.querySelectorAll('#boardHead > div')].map(x => x.textContent);
    out.cells = document.querySelector('#boardRows .board-grid.row').querySelectorAll('.pill').length;
    out.seg = [...document.querySelectorAll('#boardSeg button')].map(b => b.textContent);
    out.rows = exportRows(true).map(r => [r.english, r.maths]).flat().filter(Boolean).length;
    out.text = _exportAllText();
    runFinalCheck(); out.fcSubjects = [...new Set(_fc.items.map(x => x.subj))];
    out.aiSubjects = [...new Set(_aiBuildJobs().flatMap(j => j.parts.map(p => p.subj)))];
    out.words = boardWords(students[0]) === countWords(commentText(students[0], 'general'));
    out.badges = BADGE_DEFS.filter(badgeInUse).map(b => b.id).filter(id => /^(eng|math|triple)/.test(id));
    setView('build');
    return out;
  });
  assert.strictEqual(r.current, 'general', 'leaving the open subject moves to General');
  assert.deepStrictEqual(r.tabs, [true, true, true], 'with one subject left the whole tab row is gone');
  assert.strictEqual(r.tabRow, true, 'one subject left: the tab row is hidden');
  assert.deepStrictEqual(r.pub, [false, true, true, true]);   // v3.22.48: the fourth is Custom, hidden while it's off
  assert.strictEqual(r.afterAsk, 'general', 'a hidden subject cannot be opened');
  assert.strictEqual(r.dots, 1);
  assert.strictEqual(r.key, 'General Draft');
  assert.deepStrictEqual(r.cards, ['General']);
  assert.deepStrictEqual(r.head, ['Student', 'General', 'Words', '']);
  assert.strictEqual(r.cells, 1);
  assert.match(r.seg[1], /^General to do/);
  assert.strictEqual(r.rows, 0, 'no English or Maths in the Word or CSV export');
  assert.ok(r.fcSubjects.every(s => s === 'general'), 'Final check: ' + r.fcSubjects);
  assert.deepStrictEqual(r.aiSubjects, ['general'], 'AI read-through');
  assert.strictEqual(r.words, true);
  assert.deepStrictEqual(r.badges, [], 'English, Maths and Triple Threat badges are left out');

  // back on: every comment is exactly as it was
  await page.evaluate(() => { setSubjOn('english', true); setSubjOn('maths', true); });
  assert.deepStrictEqual(await snapshot(page), before);
  const back = await page.evaluate(() => { render(); return { tabs: ['tabGeneral', 'tabEnglish', 'tabMaths'].map(id => getComputedStyle(document.getElementById(id)).display === 'none'), row: getComputedStyle(document.getElementById('stuSubjTabs')).display === 'none' }; });
  assert.deepStrictEqual(back, { tabs: [false, false, false], row: false });
  assert.deepStrictEqual(page.errors, []);
});

test('General hidden: English is first, the board filter, badges and the text export follow it', async () => {
  const page = await openApp();
  await seedClass(page);
  const r = await page.evaluate(() => {
    setSubjOn('general', false);
    const out = { current: currentSubject };
    render(); out.tabsShown = ['tabGeneral', 'tabEnglish', 'tabMaths'].map(id => getComputedStyle(document.getElementById(id)).display !== 'none');
    setView('stats'); renderBoard();
    out.seg = [...document.querySelectorAll('#boardSeg button')].map(b => b.textContent)[1];
    out.cards = [...document.querySelectorAll('#boardCards .bc-label')].map(x => x.textContent);
    out.text = _exportAllText().split('\n').slice(0, 4).join('|');
    let badgeArg = null; const orig = window.checkBadges; window.checkBadges = (d) => { badgeArg = d; }; updateProgress(); window.checkBadges = orig;
    out.badge = badgeArg; out.engDone = students.filter(s => subjState(s, 'english') === 'done').length;
    setView('build');
    return out;
  });
  assert.strictEqual(r.current, 'english');
  assert.deepStrictEqual(r.tabsShown, [false, true, true]);
  assert.match(r.seg, /^English to do/);
  assert.deepStrictEqual(r.cards, ['English', 'Maths']);
  assert.match(r.text, /^Sam\|─+\|English\|/);
  assert.strictEqual(r.badge, r.engDone);
  assert.deepStrictEqual(page.errors, []);
});

test('no new hard-coded subject lists outside the allowed places', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'report-comment-builder.html'), 'utf8');
  const lines = s.split('\n');
  // functions that must keep all three subjects: data upgrade, history, the settings blob, the comment reader, the What I write list itself
  const allowed = ['_upgradeLive', '_histTexts', 'openHistory', 'commentText', 'WIW_SUBJECTS', '_CMT_SUBJ'];
  const bad = [];
  let fn = '';
  lines.forEach((l, i) => {
    const m = /^(?:async )?function ([A-Za-z_0-9]+)/.exec(l); if (m) fn = m[1];
    if (/\['general', *'english', *'maths'\]|\[\['general', *'General'\], *\['english'/.test(l) && !/subjOn|visibleSubjects/.test(l) && !allowed.some(a => fn === a || l.includes(a))) bad.push((i + 1) + ' ' + fn);
  });
  assert.deepStrictEqual(bad, [], 'use visibleSubjects() instead');
});
