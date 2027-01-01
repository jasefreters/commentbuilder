// v3.22.44 (Custom comment, Phase 2): the Custom comment's setup in Settings › Comments › What I write.
// Off by default and hidden from teachers until Phase 3; topics keep their usual order and move with ↑↓; the setup is
// cleaned, saved with the subject settings (newest wins) and lets General, English and Maths all be switched off
// only while Custom is on with a topic.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const setup = () => {
  students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0)]; totalStudents = 1; currentIdx = 0; loadCur();
};

test('off by default, and hidden from teachers until the Custom tab arrives', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    toggleSettings('comments');
    const box = document.getElementById('custSettings');
    return { c: custSettings(), on: custOn(), exists: !!box, hidden: box.hidden, stored: 'custom' in hideSettings() };
  }, setup.toString());
  assert.deepStrictEqual(r.c, { on: false, name: 'Custom', topics: [], words: 125 });
  assert.strictEqual(r.on, false);
  assert.strictEqual(r.exists, true);
  assert.strictEqual(r.hidden, true);
  assert.strictEqual(r.stored, false, 'older settings stay byte-for-byte the same');
  assert.deepStrictEqual(page.errors, []);
});

test('ticking, ordering, the name box and the word limit', async () => {
  const page = await openApp();
  await page.evaluate(() => localStorage.setItem('rcb_custpreview', '1'));
  const r = await page.evaluate((s) => {
    eval(s)();
    toggleSettings('comments');
    const out = {};
    document.getElementById('custOnSw').click();
    out.hint = document.querySelector('#custSettings .wiw-cust-hint').textContent;
    const tick = (t) => { const i = document.querySelector('[data-cust-topic="' + t + '"]'); i.checked = !i.checked; i.dispatchEvent(new Event('change')); };
    tick('english:Reading Comprehension'); tick('general:Social Skills'); tick('general:Personality'); tick('maths:Introduction'); tick('english:Introduction');
    out.usual = custSettings().topics.slice();
    document.querySelector('#custOrder li:nth-child(4) [data-cust-move="up"]').click();   // Reading Comprehension above English: Introduction
    out.moved = custSettings().topics.slice();
    out.focus = document.activeElement.getAttribute('aria-label');
    out.firstUpDisabled = document.querySelector('#custOrder li:first-child [data-cust-move="up"]').disabled;
    out.lastDownDisabled = document.querySelector('#custOrder li:last-child [data-cust-move="down"]').disabled;
    tick('general:Social Skills'); tick('general:Social Skills');   // untick and re-tick: back in its usual place
    out.reticked = custSettings().topics.slice();
    const n = document.getElementById('custName'); n.value = '  Personal   Development  '; n.dispatchEvent(new Event('change'));
    const w = document.getElementById('custWords'); w.value = '5'; w.dispatchEvent(new Event('change'));
    out.afterBadWords = { words: custSettings().words, box: document.getElementById('custWords').value };
    const w2 = document.getElementById('custWords'); w2.value = '150'; w2.dispatchEvent(new Event('change'));
    out.final = custSettings();
    out.heading = document.querySelector('.wiw-cust-h').textContent;
    out.summary = [...document.querySelectorAll('#custSettings summary')].map(x => x.textContent);
    out.noFD = !document.querySelector('[data-cust-topic$=":Future Directions"]');
    return out;
  }, setup.toString());
  assert.strictEqual(r.hint, 'Tick the topics your Custom comment covers.');
  assert.deepStrictEqual(r.usual, ['general:Personality', 'general:Social Skills', 'english:Introduction', 'english:Reading Comprehension', 'maths:Introduction']);
  assert.deepStrictEqual(r.moved, ['general:Personality', 'general:Social Skills', 'english:Reading Comprehension', 'english:Introduction', 'maths:Introduction']);
  assert.strictEqual(r.focus, 'Move English: Reading Comprehension up');
  assert.strictEqual(r.firstUpDisabled, true);
  assert.strictEqual(r.lastDownDisabled, true);
  assert.deepStrictEqual(r.reticked, ['general:Personality', 'general:Social Skills', 'english:Reading Comprehension', 'english:Introduction', 'maths:Introduction']);
  assert.deepStrictEqual(r.afterBadWords, { words: 125, box: '125' });
  assert.strictEqual(r.final.name, 'Personal Development');
  assert.strictEqual(r.final.words, 150);
  assert.strictEqual(r.heading, 'Your Personal Development comment, in this order');
  assert.deepStrictEqual(r.summary.slice(-3), ['General topics (2 of 15 ticked)', 'English topics (2 of 9 ticked)', 'Maths topics (1 of 12 ticked)']);
  assert.strictEqual(r.noFD, true);
  assert.deepStrictEqual(page.errors, []);
});

test('cleaning bad settings', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => ({
    empty: _custClean({ on: true, name: '   ' }),
    long: _custClean({ name: 'x'.repeat(40) }).name.length,
    topics: _custClean({ topics: ['general:Personality', 'general:Personality', 'english:Future Directions', 'maths:Nope', 'english:Vocabulary', 7] }).topics,
    words: [_custClean({ words: 5 }).words, _custClean({ words: 2001 }).words, _custClean({ words: 300 }).words, _custClean({ words: '9.5' }).words],
    onlyTrue: _custClean({ on: 'yes' }).on
  }));
  assert.deepStrictEqual(r.empty, { on: true, name: 'Custom', topics: [], words: 125 });
  assert.strictEqual(r.long, 30);
  assert.deepStrictEqual(r.topics, ['general:Personality', 'english:Vocabulary']);
  assert.deepStrictEqual(r.words, [125, 125, 300, 125]);
  assert.strictEqual(r.onlyTrue, false);
});

test('at least one comment stays on, and Custom can be that one', async () => {
  const page = await openApp();
  await page.evaluate(() => localStorage.setItem('rcb_custpreview', '1'));
  const r = await page.evaluate((s) => {
    eval(s)();
    toggleSettings('comments');
    const out = {};
    setSubjOn('english', false); setSubjOn('maths', false);
    out.refusedWithoutCustom = setSubjOn('general', false);
    setCustSettings({ on: true });
    out.refusedNoTopics = setSubjOn('general', false);
    setCustTopic('general:Personality', true);
    out.generalLockLifted = !document.querySelector('[data-wiw-subjsw="general"]').disabled;
    out.allowed = setSubjOn('general', false);
    out.visible = visibleSubjects();
    out.custLocked = document.getElementById('custOnSw').disabled;
    out.refusedCustOff = setCustSettings({ on: false });
    out.stillOn = custOn();
    setCustTopic('general:Personality', false);   // last topic unticked: General comes back
    out.afterUntick = visibleSubjects();
    out.clean = _hideClean({ subjects: ['general', 'english', 'maths'], custom: { on: true, topics: ['maths:Data'] } }).subjects;
    out.cleanNoTopics = _hideClean({ subjects: ['general', 'english', 'maths'], custom: { on: true, topics: [] } }).subjects;
    return out;
  }, setup.toString());
  assert.strictEqual(r.refusedWithoutCustom, false);
  assert.strictEqual(r.refusedNoTopics, false);
  assert.strictEqual(r.generalLockLifted, true);
  assert.strictEqual(r.allowed, true);
  assert.deepStrictEqual(r.visible, []);
  assert.strictEqual(r.custLocked, true);
  assert.strictEqual(r.refusedCustOff, false);
  assert.strictEqual(r.stillOn, true);
  assert.deepStrictEqual(r.afterUntick, ['general']);
  assert.deepStrictEqual(r.clean, ['general', 'english', 'maths']);
  assert.deepStrictEqual(r.cleanNoTopics, ['english', 'maths']);
  assert.deepStrictEqual(page.errors, []);
});

test('the setup goes with the account settings, and the newest wins', async () => {
  const page = await openApp();
  const r = await page.evaluate((s) => {
    eval(s)();
    setCustSettings({ on: true, name: 'PD', topics: ['general:Leadership'], words: 90 });
    const out = { blob: getSettingsBlob().hide.custom };
    applySettingsBlob({ hide: { subjects: [], cats: {}, custom: { on: true, name: 'Old', topics: [] }, at: 1 } });
    out.olderIgnored = custSettings().name;
    applySettingsBlob({ hide: { subjects: [], cats: {}, custom: { on: true, name: 'New', topics: ['maths:Chance'], words: 200 }, at: Date.now() + 1000 } });
    out.newer = custSettings();
    out.keptOnSubjChange = (setSubjOn('maths', false), custSettings().name);
    return out;
  }, setup.toString());
  assert.deepStrictEqual(r.blob, { on: true, name: 'PD', topics: ['general:Leadership'], words: 90 });
  assert.strictEqual(r.olderIgnored, 'PD');
  assert.deepStrictEqual(r.newer, { on: true, name: 'New', topics: ['maths:Chance'], words: 200 });
  assert.strictEqual(r.keptOnSubjChange, 'New', 'switching a subject must not drop the Custom setup');
  await page.reload();
  assert.strictEqual(await page.evaluate(() => custSettings().name), 'New');
  assert.deepStrictEqual(page.errors, []);
});

test('a typed name is shown as text', async () => {
  const page = await openApp();
  await page.evaluate(() => localStorage.setItem('rcb_custpreview', '1'));
  const r = await page.evaluate((s) => {
    eval(s)();
    setCustSettings({ on: true, name: '<b>PD</b>', topics: ['general:Personality'] });
    toggleSettings('comments');
    const h = document.querySelector('.wiw-cust-h');
    return { text: h.textContent, bold: !!h.querySelector('b'), value: document.getElementById('custName').value };
  }, setup.toString());
  assert.strictEqual(r.text, 'Your <b>PD</b> comment, in this order');
  assert.strictEqual(r.bold, false);
  assert.strictEqual(r.value, '<b>PD</b>');
  assert.deepStrictEqual(page.errors, []);
});
