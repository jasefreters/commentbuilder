// v3.22.37 · Paste guard (Jason, 27 Dec): text pasted into a draft that names another student in the class gets a bar above
// the draft straight away, with the name marked and four choices: Change to [this student], Undo paste, Review, Keep (✕).
// Before this, only the small "Check:" chip above the draft showed it.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
after(closeBrowser);

// Pastes the way a browser does, then reads the bar.
async function paste(page, who, text, opts = {}) {
  return page.evaluate(async ([who, text, opts]) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    lsSet('rcb_pasteconvert', !opts.convertOff);
    switchStu(students.findIndex(s => s.name === who)); setSubject('general'); setView('build'); render();
    const el = document.getElementById('outEditable'); el.innerText = opts.before || ''; onDraftInput();
    el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    if (opts.before) document.execCommand('insertText', false, ' ');
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    if (!ev.defaultPrevented) document.execCommand('insertText', false, text);
    onDraftInput();
    await wait(400);
    return window.readBar();
  }, [who, text, opts]);
}
const setUp = page => page.evaluate(() => {
  window.readBar = () => {
    const bar = document.getElementById('pasteWarn'), el = document.getElementById('outEditable');
    return { shown: !bar.hidden, msg: bar.hidden ? '' : bar.querySelector('.pw-msg').textContent,
      buttons: bar.hidden ? [] : [...bar.querySelectorAll('button')].map(b => b.textContent),
      marked: [...el.querySelectorAll('mark.paste-name')].map(m => m.textContent), draft: el.innerText.trim() };
  };
  window.press = async label => {
    [...document.querySelectorAll('#pasteWarn button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label).click();
    await new Promise(r => setTimeout(r, 300));
    return Object.assign(window.readBar(), { saved: commentText(cur(), 'general'), view: currentView });
  };
});
const open = async () => { const page = await openApp(); await seedClass(page); await setUp(page); return page; };

test('a paste naming another student shows the bar at once, marks the name and leaves the text alone', async () => {
  const page = await open();
  const text = 'Ava works well with Tom in group tasks.';
  const r = await paste(page, 'Ava', text);
  assert.ok(r.shown);
  assert.strictEqual(r.msg, 'Check this paste: it mentions Tom, another student in your class.');
  assert.deepStrictEqual(r.buttons, ['Change to Ava', 'Undo paste', 'Review', '✕']);
  assert.deepStrictEqual(r.marked, ['Tom']);
  assert.strictEqual(r.draft, text, 'the pasted text is never changed by the warning');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('Change to Ava swaps the name and the other student\'s pronouns, and the mark is not saved', async () => {
  const page = await open();
  const r0 = await paste(page, 'Ava', 'Sam is a kind and caring student. He shares his ideas with others.', { convertOff: true });
  assert.match(r0.msg, /mentions Sam/);
  const r = await page.evaluate(() => press('Change to Ava'));
  assert.ok(!r.shown, 'the bar closes');
  assert.strictEqual(r.draft, 'Ava is a kind and caring student. She shares her ideas with others.');
  assert.deepStrictEqual(r.marked, []);
  assert.ok(!/<mark|paste-name/.test(r.saved), 'no mark is saved');
  assert.match(r.saved, /Ava is a kind and caring student\. She shares her ideas/);
  await page.context().close();
});

test('Undo paste takes only the paste out and keeps what was there before', async () => {
  const page = await open();
  await paste(page, 'Ava', 'She works well with Tom.', { before: 'Ava is a kind student.' });
  const r = await page.evaluate(() => press('Undo paste'));
  assert.ok(!r.shown);
  assert.strictEqual(r.draft, 'Ava is a kind student.');
  assert.doesNotMatch(r.saved, /Tom/);
  await page.context().close();
});

test('Keep (✕) closes the bar and removes the mark, and the text stays', async () => {
  const page = await open();
  await paste(page, 'Ava', 'Ava works well with Tom in group tasks.');
  const r = await page.evaluate(() => press('Keep the paste as it is'));
  assert.ok(!r.shown);
  assert.deepStrictEqual(r.marked, []);
  assert.strictEqual(r.draft, 'Ava works well with Tom in group tasks.');
  await page.context().close();
});

test('Review opens Review', async () => {
  const page = await open();
  await paste(page, 'Ava', 'Ava works well with Tom in group tasks.');
  const r = await page.evaluate(() => press('Review'));
  assert.strictEqual(r.view, 'publish');
  await page.context().close();
});

test('two other students: both named and marked, and no Change button (which one would it be?)', async () => {
  const page = await open();
  const r = await paste(page, 'Ava', 'Ava enjoys reading with Sam and Mia at lunch.');
  assert.match(r.msg, /it mentions (Sam and Mia|Mia and Sam), other students in your class\./);
  assert.deepStrictEqual(r.buttons, ['Undo paste', 'Review', '✕']);
  assert.deepStrictEqual(r.marked.sort(), ['Mia', 'Sam']);
  await page.context().close();
});

test('the bar goes when you move to another student', async () => {
  const page = await open();
  await paste(page, 'Ava', 'Ava works well with Tom in group tasks.');
  const r = await page.evaluate(() => { switchStu(0); render(); return readBar(); });
  assert.ok(!r.shown);
  await page.context().close();
});

test('no bar when the converter has already changed the name, or the paste names nobody else', async () => {
  const page = await open();
  const converted = await paste(page, 'Ava', 'Mia is a kind and caring student. She shares her ideas and others respect her because she listens. Mia always helps.');
  assert.ok(!converted.shown, 'the converter already made it Ava\'s');
  assert.doesNotMatch(converted.draft, /Mia/);
  const plain = await paste(page, 'Ava', 'Ava is a kind and caring student.');
  assert.ok(!plain.shown);
  const own = await paste(page, 'Ruby-Lee', 'Ruby-Lee works hard every day.');
  assert.ok(!own.shown, 'her own name is not another student');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

// ── Review's editing box (Edit tab) ──
async function openEditBox(page, subj) {
  await page.evaluate(s => { switchStu(students.findIndex(x => x.name === 'Ava')); setSubject(s); setView('publish'); }, subj);
  await page.waitForSelector('#pubContent span[data-pi][data-si]');
  await page.waitForTimeout(250);
  const idx = await page.evaluate(() => [...document.querySelectorAll('#pubContent span[data-si]')].findIndex(s => s.querySelector('mark.dup-word')));
  assert.ok(idx >= 0, 'the comment has a highlighted word to click');
  await page.locator('#pubContent span[data-si]').nth(idx).locator('mark.dup-word').first().click();
  await page.waitForSelector('#synDropdown', { state: 'visible' });
  await page.click('#synTabEdit');
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'synEditArea');
}
// Replaces the box's text with a paste, as a person selecting all and pasting would.
const pasteInBox = (page, text) => page.evaluate(async text => {
  const ta = document.getElementById('synEditArea'); ta.focus(); ta.select();
  const dt = new DataTransfer(); dt.setData('text/plain', text);
  const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  ta.dispatchEvent(ev);
  if (!ev.defaultPrevented) document.execCommand('insertText', false, text);
  await new Promise(r => setTimeout(r, 100));
  const bar = document.getElementById('synPasteWarn');
  return { shown: !bar.hidden, msg: bar.hidden ? '' : bar.querySelector('.pw-msg').textContent, buttons: bar.hidden ? [] : [...bar.querySelectorAll('button')].map(b => b.textContent), value: ta.value };
}, text);
const pressBox = (page, label) => page.evaluate(label => {
  [...document.querySelectorAll('#synPasteWarn button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label).click();
  const bar = document.getElementById('synPasteWarn');
  return { shown: !bar.hidden, value: document.getElementById('synEditArea').value };
}, label);

test('Review: a paste in the editing box that names another student shows the bar, and Change to Ava fixes it', async () => {
  const page = await open();
  await openEditBox(page, 'english');
  const r = await pasteInBox(page, 'Sam reads fluently and he explains his thinking clearly.');
  assert.ok(r.shown);
  assert.strictEqual(r.msg, 'Check this paste: it mentions Sam, another student in your class.');
  assert.deepStrictEqual(r.buttons, ['Change to Ava', 'Undo paste', '✕']);
  const c = await pressBox(page, 'Change to Ava');
  assert.ok(!c.shown);
  assert.strictEqual(c.value, 'Ava reads fluently and she explains her thinking clearly.');
  await page.click('.syn-rewrite-btn.apply');
  await page.waitForTimeout(300);
  const saved = await page.evaluate(() => commentText(cur(), 'english'));
  assert.match(saved, /Ava reads fluently and she explains her thinking clearly\./);
  assert.doesNotMatch(saved, /Sam/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('Review: Undo paste puts the sentence back, ✕ keeps the paste, and a paste naming nobody else shows nothing', async () => {
  const page = await open();
  await openEditBox(page, 'maths');
  const start = await page.evaluate(() => document.getElementById('synEditArea').value);
  await pasteInBox(page, 'Ava works with Tom to solve problems.');
  const u = await pressBox(page, 'Undo paste');
  assert.ok(!u.shown);
  assert.strictEqual(u.value, start);
  await pasteInBox(page, 'Ava works with Tom to solve problems.');
  const k = await pressBox(page, 'Keep the paste as it is');
  assert.ok(!k.shown);
  assert.strictEqual(k.value, 'Ava works with Tom to solve problems.');
  const none = await pasteInBox(page, 'Ava solves problems with care.');
  assert.ok(!none.shown);
  await page.context().close();
});

test('Undo paste keeps the paragraph break when the paste sat between two paragraphs', async () => {
  const page = await open();
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    switchStu(students.findIndex(s => s.name === 'Ava')); setSubject('general'); setView('build'); render();
    const el = document.getElementById('outEditable'); el.innerText = 'Ava is a kind student.\n\nAva always tries her best.'; onDraftInput();
    el.focus();
    const tn = [...el.childNodes].find(n => n.nodeType === 3 && /kind student/.test(n.nodeValue)) || el.firstChild;
    const rg = document.createRange(); rg.setStart(tn, tn.nodeValue.length); rg.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(rg);
    const text = '\n\nShe works well with Tom.';
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); el.dispatchEvent(ev);
    if (!ev.defaultPrevented) document.execCommand('insertText', false, text);
    onDraftInput(); await wait(400);
    const mid = el.innerText;
    return { mid, after: await press('Undo paste') };
  });
  assert.match(r.mid, /She works well with Tom/);
  assert.strictEqual(r.after.draft, 'Ava is a kind student.\n\nAva always tries her best.');
  await page.context().close();
});

test('Review: Undo paste puts back what the paste replaced and keeps words typed after it', async () => {
  const page = await open();
  await openEditBox(page, 'english');
  const start = await page.evaluate(() => document.getElementById('synEditArea').value);
  await pasteInBox(page, 'Ava works with Tom on reading tasks.');
  const r = await page.evaluate(() => {
    const ta = document.getElementById('synEditArea'); ta.value = ta.value + ' She reads every night.';
    [...document.querySelectorAll('#synPasteWarn button')].find(b => b.textContent === 'Undo paste').click();
    return ta.value;
  });
  assert.strictEqual(r, start + ' She reads every night.');
  await page.context().close();
});

test('Undo paste in the draft puts back the words the paste replaced', async () => {
  const page = await open();
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    switchStu(students.findIndex(s => s.name === 'Ava')); setSubject('general'); setView('build'); render();
    const el = document.getElementById('outEditable'); el.innerText = 'Ava is a kind student. Ava always tries her best.'; onDraftInput();
    el.focus();
    const tn = el.firstChild, at = tn.nodeValue.indexOf('Ava always');
    const rg = document.createRange(); rg.setStart(tn, at); rg.setEnd(tn, tn.nodeValue.length); getSelection().removeAllRanges(); getSelection().addRange(rg);
    const text = 'She works well with Tom.';
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); el.dispatchEvent(ev);
    if (!ev.defaultPrevented) document.execCommand('insertText', false, text);
    onDraftInput(); await wait(400);
    return { mid: el.innerText, after: await press('Undo paste') };
  });
  assert.strictEqual(r.mid.trim(), 'Ava is a kind student. She works well with Tom.');
  assert.strictEqual(r.after.draft, 'Ava is a kind student. Ava always tries her best.');
  await page.context().close();
});
