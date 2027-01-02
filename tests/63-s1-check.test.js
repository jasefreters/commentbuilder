// v3.22.25 (plan claude/s1-check-plan.md): in Semester 2 Review, the Semester 1 comment sits beside the Semester 2 one. Sentences that repeat
// Semester 1, are close in wording, or go backwards (same skill, lower level) are marked on both sides and listed in Final check.
// Read only: viewing never changes the comment, the saved Review HTML never holds the marks, nothing is added to the student.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { openApp, seedClass, settle, closeBrowser } = require('./helpers');
after(closeBrowser);

const RANK = { strong: 3, average: 2, developing: 1 };
async function generalS2(page) {
  // Sam: Semester 2 repeats his first Semester 1 sentence and adds a lower-level one from the same group as one of his Semester 1 sentences
  return page.evaluate(RANK => {
    switchStu(0); setSubject('general');
    const s1keys = cur().ordered.slice();
    setSemester(2);
    const gt = _genSentTrait(), catOf = k => Object.keys(RAW).find(c => RAW[c].includes(k));
    let back = null;
    for (const k of s1keys) { const g = gt[k]; if (!g) continue; const lower = GEN_TRAITS[g.cat].find(t => t.id === g.id).sentences.find(x => RANK[_tierOfRaw(g.cat, x)] < RANK[_tierOfRaw(g.cat, k)]); if (lower) { back = { cat: g.cat, k: lower }; break; } }
    genAddKey(catOf(s1keys[0]), s1keys[0]); genAddKey(back.cat, back.k);
    render(); setView('publish');
    return { before: JSON.stringify(cur()), text: commentText(cur(), 'general') };
  }, RANK);
}

test('General: repeated and goes-backwards sentences are marked on both sides, with partners; nothing is saved or changed', async () => {
  const page = await openApp(); await page.setViewportSize({ width: 1366, height: 900 }); await seedClass(page);
  const start = await generalS2(page); await settle(page, 300);
  const r = await page.evaluate(() => ({
    side: !document.getElementById('s1Side').hidden, head: document.querySelector('#s1Side h2 span').textContent,
    s2: [...document.querySelectorAll('#pubContent [data-s1]')].map(x => x.getAttribute('data-s1')),
    s1: [...document.querySelectorAll('#s1Side [data-s1]')].map(x => x.getAttribute('data-s1')),
    key: document.querySelector('#s1Side .s1-key').textContent,
    partner: (() => { const b = document.querySelector('#pubContent [data-s1="back"]'); return b && !!document.querySelector('#s1Side [data-s1i="' + b.dataset.s1j + '"]'); })(),
  }));
  assert.strictEqual(r.side, true);
  assert.strictEqual(r.head, 'Semester 1 · General');
  assert.deepStrictEqual(r.s2, ['same', 'back']);
  assert.ok(r.s1.includes('same'));
  assert.match(r.key, /Repeated 1.*Close in wording 0.*Goes backwards 1/);
  assert.strictEqual(r.partner, true, 'the goes-backwards sentence points at its Semester 1 sentence');
  // read only
  await page.evaluate(() => savePublishEdits());
  const after = await page.evaluate(() => ({ saved: cur().pubEditGeneral || '', text: commentText(cur(), 'general'), stu: JSON.stringify(cur()) }));
  assert.doesNotMatch(after.saved, /data-s1|Semester 1: /, 'marks never saved');
  assert.strictEqual(after.text, start.text, 'the comment is unchanged');
  assert.deepStrictEqual(Object.keys(JSON.parse(after.stu)).filter(k => !(k in JSON.parse(start.before))), [], 'no new keys on the student');
  assert.deepStrictEqual(page.errors, []);
});

for (const subj of ['english', 'maths']) {
  test(subj + ': a repeated pick, a close rewording and names evened out', async () => {
    const page = await openApp(); await page.setViewportSize({ width: 1366, height: 900 }); await seedClass(page);
    const r = await page.evaluate(async subj => {
      switchStu(1); setSubject(subj);
      const s1t = commentText(cur(), subj), body = stripFDFromDraftText(s1t) || s1t, sents = splitSentences(body);
      setSemester(2); setSubject(subj);
      // Semester 2 typed: sentence 1 as is; sentence 2 with one word changed; sentence 3 unrelated
      const changed = sents[1].replace(/\b(\w{5,})\b/, 'wonderfully');
      const dk = subj === 'english' ? 'engDraft' : 'mathDraft', ek = subj === 'english' ? 'engDraftEdited' : 'mathDraftEdited';
      cur()[dk] = [sents[0], changed, 'Ava enjoys building model bridges with friends.'].join(' '); cur()[ek] = true;
      render(); setView('publish');
      await new Promise(r => setTimeout(r, 300));
      const m = s1Matches(cur(), subj);
      return { kinds: m.marks.map(x => x.kind + ':' + x.i), dom: [...document.querySelectorAll('#pubContent [data-s1]')].map(x => x.getAttribute('data-s1')), n: sents.length };
    }, subj);
    assert.ok(r.n >= 2, 'Semester 1 has sentences');
    assert.deepStrictEqual(r.kinds.slice(0, 2), ['same:0', 'close:1']);
    assert.ok(!r.kinds.some(k => k.endsWith(':2')), 'an unrelated sentence is not marked');
    assert.deepStrictEqual(r.dom.slice(0, 2), ['same', 'close']);
    await page.context().close();
  });
}

test('names and pronouns are evened out: "She" in one semester and the name in the other still match', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    const stu = students.find(s => s.pronoun === 'she') || students[1];
    return { a: _s1Norm(cn(stu) + ' listens carefully and asks questions.', stu), b: _s1Norm('She listens carefully and asks questions.', stu) };
  });
  assert.strictEqual(r.a, r.b);
});

test('Semester 1: no column. Semester 2 with no Semester 1 comment: says so', async () => {
  const page = await openApp(); await seedClass(page);
  let r = await page.evaluate(() => { switchStu(0); setSubject('general'); setView('publish'); paintS1(); return { hidden: document.getElementById('s1Side').hidden, marks: document.querySelectorAll('[data-s1]').length }; });
  assert.deepStrictEqual(r, { hidden: true, marks: 0 });
  r = await page.evaluate(() => {
    _addStuNow('5'); const i = students.length - 1; students[i].name = 'Zed New'; switchStu(i);
    setSemester(2); setSubject('general'); setView('publish'); paintS1();
    return { hidden: document.getElementById('s1Side').hidden, msg: (document.querySelector('#s1Side .s1-none') || {}).textContent };
  });
  assert.deepStrictEqual(r, { hidden: false, msg: 'No Semester 1 comment for General.' });
});

test('Final check lists the matches, flag only; Hide puts the column away and Show brings it back', async () => {
  const page = await openApp(); await page.setViewportSize({ width: 1366, height: 900 }); await seedClass(page);
  await generalS2(page); await settle(page, 300);
  const fc = await page.evaluate(() => { runFinalCheck(); return _fc.items.filter(x => x.kinds.includes('s1')).map(x => ({ who: students[x.stuIdx].name, note: x.note, fixed: x.fixed })); });
  const sam = fc.find(x => /^Sam/.test(x.who));
  assert.ok(sam, 'Sam has a Semester 1 line');
  assert.match(sam.note, /^1 sentence repeats Semester 1 · 1 goes backwards\./);
  assert.strictEqual(sam.fixed, null, 'no Fix button');
  await page.evaluate(() => { setView('publish'); }); await settle(page, 200);
  await page.click('#s1Side .s1-hide'); await settle(page, 150);
  let r = await page.evaluate(() => ({ hidden: document.getElementById('s1Side').hidden, show: (document.getElementById('s1ShowBtn') || {}).textContent, marks: document.querySelectorAll('#pubContent [data-s1]').length }));
  assert.deepStrictEqual(r, { hidden: true, show: 'Show Semester 1 (2 to check)', marks: 2 });
  await page.click('#s1ShowBtn'); await settle(page, 150);
  assert.strictEqual(await page.evaluate(() => document.getElementById('s1Side').hidden), false);
});

test('Semester 1 text is shown as text, and the column passes the accessibility check in light and dark', async () => {
  const page = await openApp(); await page.setViewportSize({ width: 1366, height: 900 }); await seedClass(page);
  await generalS2(page); await settle(page, 300);
  const hostile = await page.evaluate(() => {
    const keep = window.s1TextFor; window.s1TextFor = () => 'Sam is <b>bold</b><img src=x onerror="window.__pwned=1"> today.';
    paintS1(); const out = { markup: !!document.querySelector('#s1Side b, #s1Side img'), pwned: !!window.__pwned, text: document.querySelector('#s1Side .s1-text').textContent };
    window.s1TextFor = keep; paintS1(); return out;
  });
  assert.strictEqual(hostile.markup, false); assert.strictEqual(hostile.pwned, false); assert.match(hostile.text, /<b>bold<\/b>/);
  await page.evaluate(fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));   // v3.22.54: not as a <script> tag, which the page's security policy blocks
  for (const dark of [false, true]) {
    const v = await page.evaluate(async dark => { document.documentElement.classList.toggle('dark', dark); paintS1(); await new Promise(r => setTimeout(r, 100)); return (await axe.run({ include: [['#s1Side'], ['#pubContent']] }, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })).violations.map(x => x.id + ':' + x.nodes.map(n => n.target.join(' ')).slice(0, 2).join(',')); }, dark);
    assert.deepStrictEqual(v, [], dark ? 'dark' : 'light');
  }
});
