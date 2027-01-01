// v3.22.43 · Custom comment, Phase 1: storage only, switched off (plan: claude/custom-comment-plan.md).
// The new fields keep their own copy per semester, an empty Custom leaves no key behind (so sync fingerprints of every
// existing student stay the same), and the sync fingerprint treats Custom's Review edits like the other subjects'.
const test = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
test.after(closeBrowser);

test('students without a Custom comment get no Custom keys, whatever semester changes happen', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    setSemester(2); setSemester(1); saveCur(); autoSave();
    return { keys: students.flatMap(s => Object.keys(s)).filter(k => /^cust[A-Z]|PubEditCustom/.test(k)) };
  });
  // No key means _canon (and so the sync fingerprint) sees nothing new: a key holding undefined would count as null.
  assert.deepStrictEqual(r.keys, [], 'no Custom key is added to anyone');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('each semester keeps its own Custom comment', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    const s = cur();
    s.custDraft = 'Semester 1 words.'; s.custDraftEdited = true; s.custSelected = { 'general:Social Skills': ['x'] }; s.custPublished = true;
    setSemester(2);
    const LIVE = SEM_FIELDS.map(f => f[0]).filter(k => /^cust[A-Z]|^pubEditCustom/.test(k));
    const inS2 = { draft: s.custDraft, sel: s.custSelected, done: s.custPublished, has: Object.keys(s).filter(k => LIVE.includes(k)) };
    s.custDraft = 'Semester 2 words.'; s.custDraftEdited = true;
    setSemester(1);
    const backS1 = { draft: s.custDraft, sel: s.custSelected, done: s.custPublished };
    setSemester(2);
    return { inS2, backS1, s2: s.custDraft };
  });
  assert.deepStrictEqual(r.inS2, { draft: undefined, sel: undefined, done: undefined, has: [] }, 'Semester 2 starts empty, with no live Custom keys');
  assert.deepStrictEqual(r.backS1, { draft: 'Semester 1 words.', sel: { 'general:Social Skills': ['x'] }, done: true });
  assert.strictEqual(r.s2, 'Semester 2 words.');
  await page.context().close();
});

test('the Custom comment reads its text, Done state and fields the same way the other subjects do', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    const s = cur(), out = {};
    out.none = subjState(s, 'custom');
    s.custDraft = cn(s) + ' is kind.'; s.custDraftEdited = true;
    out.draft = subjState(s, 'custom'); out.text = commentText(s, 'custom');
    s.custPublished = true; out.done = subjState(s, 'custom');
    out.general = commentText(s, 'general') === getBuiltCommentText(s, 'general');
    out.keys = { custom: _isSubjKey('custom', 'custom'), customTiers: _isSubjKey('custom', 'customTiers'), custDraft: _isSubjKey('custom', 'custDraft'), s1: _isSubjKey('custom', 'pubEditCustom_fdHash'), genCust: _isSubjKey('general', 'custDraft'), genOwn: _isSubjKey('general', 'custom') };
    return out;
  });
  assert.strictEqual(r.none, 'none');
  assert.strictEqual(r.draft, 'draft');
  assert.match(r.text, /^Sam is kind\.$/);
  assert.strictEqual(r.done, 'done');
  assert.ok(r.general, 'General is untouched');
  assert.deepStrictEqual(r.keys, { custom: false, customTiers: false, custDraft: true, s1: true, genCust: false, genOwn: true }, 'General\u2019s own-sentence store is never taken for Custom');
  await page.context().close();
});

test('a Custom Review edit that matches the built text does not change the sync fingerprint', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(() => {
    const s = JSON.parse(JSON.stringify(cur()));
    s.custDraft = cn(s) + ' is kind.'; s.custDraftEdited = true;
    const plain = _hsV2(s);
    s.pubEditCustom = '<p>' + cn(s) + ' is kind.</p>'; s.pubEditCustom_fdHash = 'custom|[]'; s.pubEditCustom_subject = 'custom';
    const same = _hsV2(s);
    s.pubEditCustom = '<p>' + cn(s) + ' is very kind.</p>';
    const changed = _hsV2(s);
    return { plain, same, changed, text: commentText(s, 'custom') };
  });
  assert.strictEqual(r.same, r.plain, 'an unchanged Review copy is ignored');
  assert.notStrictEqual(r.changed, r.plain, 'a real Review edit counts');
  assert.match(r.text, /is very kind/);
  await page.context().close();
});
