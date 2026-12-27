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
