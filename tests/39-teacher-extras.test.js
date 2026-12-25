// Teacher extras (v3.22.0): the admin's notice, replies to suggestions, error reports, the name and pronoun check while
// writing, Start from another student, sharing saved sentences, and what a paused account or a reset PIN does.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');

after(closeBrowser);

async function fakeFetch(page, routes) {
  await page.evaluate((routes) => {
    window.__calls = [];
    window.fetch = async (url, init = {}) => {
      const path = String(url).replace(CLOUD_WORKER, '').split('?')[0];
      const method = (init.method || 'GET').toUpperCase();
      let body = init.body; try { body = JSON.parse(init.body); } catch (e) {}
      window.__calls.push({ method, path, body });
      const hit = window.__routes[method + ' ' + path];
      if (!hit) return new Response('{"error":"Not found"}', { status: 404 });
      return new Response(JSON.stringify(hit[1]), { status: hit[0] });
    };
    window.__routes = routes;
  }, routes);
}
const toastText = page => page.evaluate(() => document.getElementById('toast').innerText);

test('the notice shows under the top bar, stays closed once dismissed, and nothing shows without one', async () => {
  const page = await openApp();
  await fakeFetch(page, { 'GET /notice': [200, { notice: { id: 'abc123abc123', text: 'Reports due Friday 5 December.', tone: 'important', until: '' } }] });
  const r = await page.evaluate(async () => {
    await noticeCheck();
    const bar = document.getElementById('noticeBar');
    const shown = { hidden: bar.hidden, text: bar.innerText, important: bar.classList.contains('important') };
    bar.querySelector('.nb-x').click();
    await noticeCheck();
    const afterDismiss = bar.hidden;
    window.__routes['GET /notice'] = [200, { notice: { id: 'def456def456', text: 'New one', tone: 'info' } }];
    await noticeCheck();
    const newOne = !bar.hidden && /New one/.test(bar.innerText);
    window.__routes['GET /notice'] = [200, { notice: null }];
    await noticeCheck();
    const none = bar.hidden;
    delete window.__routes['GET /notice'];   // an older Worker
    await noticeCheck();
    return { shown, afterDismiss, newOne, none, old: bar.hidden };
  });
  assert.strictEqual(r.shown.hidden, false);
  assert.match(r.shown.text, /Important: Reports due Friday 5 December\./);
  assert.ok(r.shown.important);
  assert.strictEqual(r.afterDismiss, true);
  assert.ok(r.newOne, 'a different notice shows again');
  assert.ok(r.none && r.old);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('a suggestion carries the teacher\'s key; their suggestions and replies show; an update gives a toast once', async () => {
  const page = await openApp();
  await fakeFetch(page, { 'POST /feedback': [200, { ok: true }], 'POST /feedback/mine': [200, { items: [] }] });
  const r = await page.evaluate(async () => {
    toggleSettings('suggest');
    document.getElementById('fbMessage').value = 'Please add a dark mode for the class board.';
    await sendSuggestion();
    const sent = window.__calls.find(c => c.path === '/feedback').body;
    const key = fbKeys(false)[0];
    const inBlob = getSettingsBlob().fbKeys;
    window.__routes['POST /feedback/mine'] = [200, { items: [{ id: 'x', at: '2026-11-30T01:00:00Z', type: 'New feature', message: 'Please add a dark mode for the class board.', status: 'planned', reply: 'On the list for next week.', repliedAt: '2026-11-30T02:00:00Z' }] }];
    lsSet('rcb_fb_replyseen', '');
    await fbReplyCheck();
    const toast1 = document.getElementById('toast').innerText;
    document.getElementById('toast').classList.remove('show', 'act'); document.getElementById('toast').innerText = '';
    await renderFbMine();
    const mine = document.getElementById('fbMine').innerText;
    await fbReplyCheck();
    const toast2 = document.getElementById('toast').innerText;
    // keys from another device are merged, not replaced
    applySettingsBlob({ fbKeys: ['b'.repeat(32)] });
    return { sent, key, inBlob, toast1, mine, toast2, merged: fbKeys(false) };
  });
  assert.match(r.key, /^[0-9a-f]{32}$/);
  assert.deepStrictEqual(r.sent.keys, [r.key]);
  assert.deepStrictEqual(r.inBlob, [r.key]);
  assert.match(r.toast1, /Your suggestion has an update/);
  assert.match(r.mine, /Your suggestions/i);
  assert.match(r.mine, /Planned/);
  assert.match(r.mine, /Reply: On the list for next week\./);
  assert.strictEqual(r.toast2, '', 'no second toast for the same reply');
  assert.deepStrictEqual(r.merged, [r.key, 'b'.repeat(32)]);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('error reports: names and quoted text removed, sent once, connection errors and add-ons skipped, can be switched off', async () => {
  const page = await openApp();
  await seedClass(page);
  await fakeFetch(page, { 'POST /errors': [200, { ok: true }] });
  const r = await page.evaluate(async () => {
    const here = location.href;
    reportError('TypeError: cannot read "Sam is a kind student who helps" of undefined (Mia)', here, 120, 4, 'at render (' + here + ':120:4)\n  Ruby-Lee');
    reportError('TypeError: cannot read "Sam is a kind student who helps" of undefined (Mia)', here, 120, 4, '');   // the same again
    reportError('TypeError: Failed to fetch', here, 1, 1, '');
    reportError('Something in an add-on', 'chrome-extension://abc/x.js', 3, 1, '');
    reportError('From another page', 'https://example.com/x.js', 3, 1, '');
    window.dispatchEvent(new ErrorEvent('error', { message: 'ReferenceError: foo is not defined', filename: here, lineno: 77, colno: 2, error: new Error('foo') }));
    await new Promise(res => setTimeout(res, 30));
    const calls = window.__calls.filter(c => c.path === '/errors').map(c => c.body);
    setErrReports(false);
    reportError('After switching off', here, 5, 5, '');
    await new Promise(res => setTimeout(res, 30));
    return { calls, after: window.__calls.filter(c => c.path === '/errors').length };
  });
  assert.strictEqual(r.calls.length, 2);
  const a = r.calls[0];
  assert.ok(!/Sam|Mia|Ruby|Lee|kind student/.test(JSON.stringify(a)), 'no names or comment words: ' + JSON.stringify(a));
  assert.match(a.msg, /\[name\]/);
  assert.strictEqual(a.version, await page.evaluate(() => APP_VERSION));
  assert.strictEqual(a.line, 120);
  assert.strictEqual(r.calls[1].msg, 'ReferenceError: foo is not defined');
  assert.strictEqual(r.after, 2, 'nothing sent once switched off');
  await page.context().close();
});

test('the draft and Review flag another student\'s name or a wrong pronoun; marking done reminds, never blocks', async () => {
  const page = await openApp();
  await seedClass(page);
  const r = await page.evaluate(async () => {
    switchStu(0); setSubject('general'); setView('build');   // Sam, he
    const s = cur();
    s.draftOverride = 'Sam is a kind student. Mia helps him with reading. She is focused in class.';
    s.published = false;
    loadCur(); render();
    updateSentChip();
    const chip = document.getElementById('nameBadge');
    const chipText = chip.style.display === 'none' ? '' : chip.textContent;
    setView('publish'); await new Promise(res => setTimeout(res, 100));
    const flags = [...document.querySelectorAll('#pubChecks .rv-name')].map(x => x.innerText.replace(/\s+/g, ' '));
    // Fix the pronoun from Review
    const fixBtn = document.querySelector('#pubChecks .rv-name button');
    if (fixBtn) fixBtn.click();
    await new Promise(res => setTimeout(res, 100));
    const fixed = commentText(cur(), 'general');
    setView('build');
    cur().published = false;   // opening Review marks it done; take that off to test the tick
    toggleDone();
    await new Promise(res => setTimeout(res, 600));
    return { chipText, flags, fixed, toast: document.getElementById('toast').innerText, done: !!cur().published };
  });
  assert.match(r.chipText, /Check: mentions Mia, a pronoun doesn’t match/);
  assert.strictEqual(r.flags.length, 2);
  assert.ok(r.flags.some(f => /Mentions Mia/.test(f)));
  assert.match(r.fixed, /He is focused in class\./);
  assert.ok(r.done, 'still marked done');
  assert.match(r.toast, /Check this comment: it mentions Mia/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('Start from another student: name and pronouns change, picks come too, grades fill only empty ones, Undo puts it back', async () => {
  const page = await openApp();
  await seedClass(page);
  const r = await page.evaluate(async () => {
    window.appConfirm = async () => true;   /* v3.22.24 */
    switchStu(0); setSubject('general');   // Sam (he) starts from Ava (she)
    const avaBefore = commentText(students[1], 'general');
    const samBefore = commentText(students[0], 'general');
    const histBefore = (_hist[students[0].uid] || []).length;
    openStartFrom();
    const listed = [...document.querySelectorAll('#sfOverlay .sf-row b')].map(x => x.textContent);
    document.querySelector('#sfOverlay [data-sf="1"]').click();
    await new Promise(r => setTimeout(r, 50));   // v3.22.24: the "Are you sure?" answer is now awaited
    const samAfter = commentText(students[0], 'general');
    const marks = [...document.querySelectorAll('#outEditable .her-ask')].map(m => m.textContent);
    const histAfter = (_hist[students[0].uid] || []).length;
    const sameKeys = JSON.stringify(students[0].ordered) === JSON.stringify(students[1].ordered);
    document.querySelector('#toast .toast-btn').click();   // Undo
    const samUndone = commentText(students[0], 'general');
    // English: Sam starts from Mia; Sam's own grade on one strand stays, the empty ones fill
    setSubject('english');
    students[0].engGrades = { 'Reading Comprehension': ['A'] };
    students[3].engGrades = { 'Reading Comprehension': ['C'], 'Vocabulary': ['C'] };
    await startFromStudent(3);
    return { listed, avaBefore, avaAfter: commentText(students[1], 'general'), samBefore, samAfter, marks, histBefore, histAfter, sameKeys, samUndone,
      eng: commentText(students[0], 'english'), grades: students[0].engGrades, pub: !!students[0].engPublished };
  });
  assert.ok(!r.listed.includes('Sam') && r.listed.includes('Ava'));
  assert.strictEqual(r.avaAfter, r.avaBefore, 'the classmate\'s comment is untouched');
  assert.ok(!/\bAva\b|\bShe\b|\bherself\b/.test(r.samAfter), 'no trace of Ava: ' + r.samAfter);
  // "reach her full potential": the converter can't tell "her" here, so it is underlined for the teacher to choose
  assert.strictEqual((r.samAfter.match(/\bher\b/g) || []).length, r.marks.length);
  assert.match(r.samAfter, /^Sam /);
  assert.match(r.samAfter, /\bHe\b/);
  assert.ok(r.histAfter > r.histBefore, 'kept in History first');
  assert.ok(r.sameKeys);
  assert.strictEqual(r.samUndone, r.samBefore);
  assert.match(r.eng, /^Sam /);
  assert.ok(!/\bMia\b/.test(r.eng));
  assert.deepStrictEqual(r.grades['Reading Comprehension'], ['A']);
  assert.deepStrictEqual(r.grades['Vocabulary'], ['C']);
  assert.strictEqual(r.pub, false);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('sharing saved sentences: export, then import adds only new ones; a wrong file is refused', async () => {
  const page = await openApp();
  const r = await page.evaluate(async () => {
    let saved = null;
    _download = (blob, name) => { saved = { blob, name }; };
    myBank = { 'Personality': [{ id: 'a1', text: '{{N}} brings a smile to class.', tier: 'strong' }], 'english::Reading Comprehension': [{ id: 'a2', text: '{{S}} reads every night.', tier: 'average' }] };
    lsSet('rcb_customFD_english', JSON.stringify({ 'Reading': { 'Stage 3': ['Read a wider range of books.'] } }));
    exportMySentences();
    const text = await saved.blob.text();
    // a colleague who already has one of the two sentences
    myBank = { 'Personality': [{ id: 'z9', text: '{{N}} brings a smile to class.', tier: 'strong' }] };
    lsSet('rcb_customFD_english', JSON.stringify({}));
    const plan = planSentenceImport(text);
    const n = applySentenceImport(plan);
    const again = planSentenceImport(text);
    return { name: saved.name, type: JSON.parse(text).type, add: plan.add, dup: plan.dup, fdAdd: plan.fdAdd, n, bank: myBank, fd: JSON.parse(lsGet('rcb_customFD_english', '{}')), again: again.add + again.fdAdd,
      bad: planSentenceImport('{"students":[]}').error, notJson: planSentenceImport('nope').error };
  });
  assert.match(r.name, /^my-sentences-\d{4}-\d{2}-\d{2}\.json$/);
  assert.strictEqual(r.type, 'complete-comments-sentences');
  assert.strictEqual(r.add, 1);
  assert.strictEqual(r.dup, 1);
  assert.strictEqual(r.fdAdd, 1);
  assert.strictEqual(r.n, 2);
  assert.strictEqual(r.bank['Personality'].length, 1, 'no duplicate');
  assert.strictEqual(r.bank['english::Reading Comprehension'][0].text, '{{S}} reads every night.');
  assert.strictEqual(r.bank['english::Reading Comprehension'][0].tier, 'average');
  assert.notStrictEqual(r.bank['english::Reading Comprehension'][0].id, 'a2', 'a new id');
  assert.deepStrictEqual(r.fd['Reading']['Stage 3'], ['Read a wider range of books.']);
  assert.strictEqual(r.again, 0, 'importing the same file twice adds nothing');
  assert.match(r.bad, /isn’t a sentences file/);
  assert.match(r.notJson, /isn’t a sentences file/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('a paused account: one message, the work stays, no repeated saves; a reset PIN signs this device out of sync', async () => {
  const page = await openApp();
  await seedClass(page);
  await fakeFetch(page, { 'GET /session': [423, { error: 'Your account is paused by your school admin. Your work is still saved on this device.', paused: true }], 'PUT /session': [423, { paused: true }] });
  const r = await page.evaluate(async () => {
    setCloudUser('sam'); setCloudPin('1234');
    _cloudUnverified = false; _syncBase = null;
    await new Promise(res => setTimeout(res, 1500));   // let the class's own toasts finish
    // Count only calls to /session made from here on. A background check (the notice, a timed save) can land
    // during the wait above, which made this test fail now and then on GitHub (2 calls instead of 1).
    window.__calls = [];
    const sessionCalls = () => window.__calls.filter(c => c.path === '/session').length;
    // Keep every message the toast shows: a class celebration ("All reports done!") can replace the paused message
    // before it is read, which also made this test fail now and then.
    let seen = [];
    const toastEl = document.getElementById('toast');
    new MutationObserver(() => { const t = toastEl.innerText; if (t && seen[seen.length - 1] !== t) seen.push(t); }).observe(toastEl, { childList: true, characterData: true, subtree: true });
    // The message arrives a moment after the save ends, and later still on a slow computer: wait for it, not for a set time.
    const until = async re => { for (let i = 0; i < 100 && !seen.some(t => re.test(t)); i++) await new Promise(res => setTimeout(res, 50)); };
    await cloudSave(true);
    await until(/paused by your school admin/);
    const t1 = seen.join(' | ') || toastEl.innerText;
    const n1 = sessionCalls();
    await cloudSave(false); await cloudSave(false);
    const n2 = sessionCalls();
    const kept = students.length;
    // a PIN reset: the Worker answers 410 with pinReset
    _cloudPaused = false;
    seen = [];
    window.__routes['PUT /session'] = [410, { error: 'Your PIN was changed by your school admin. Sign in with the new PIN they gave you.', pinReset: true }];
    await cloudSave(true);
    await until(/Your PIN was changed/);
    return { t1, n1, n2, kept, t2: seen.join(' | ') || toastEl.innerText, token: getCloudToken() };
  });
  assert.match(r.t1, /paused by your school admin/);
  assert.strictEqual(r.n1, 1);
  assert.strictEqual(r.n2, r.n1, 'no more cloud calls while paused');
  assert.strictEqual(r.kept, 6);
  assert.match(r.t2, /Your PIN was changed by your school admin/);
  assert.ok(!r.token, 'signed out of sync on this device');
  await page.context().close();
});
