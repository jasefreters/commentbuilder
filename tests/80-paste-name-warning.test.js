// v3.22.37 · Paste guard (Jason, 27 Dec): text pasted into a draft that names another student in the class gets a warning
// straight away. Before this, only the small "Check:" chip above the draft showed it.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
after(closeBrowser);

// Pastes the way a browser does, then reads the message that pops up.
async function paste(page, who, text, opts = {}) {
  return page.evaluate(async ([who, text, opts]) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    lsSet('rcb_pasteconvert', !opts.convertOff);
    switchStu(students.findIndex(s => s.name === who)); setSubject('general'); setView('build'); render();
    const el = document.getElementById('outEditable'); el.innerText = '';
    const t = document.getElementById('toast'); t.textContent = ''; t.classList.remove('show', 'act');
    el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
    if (!ev.defaultPrevented) document.execCommand('insertText', false, text);
    onDraftInput();
    await wait(400);
    const toast = t.classList.contains('show') ? t.textContent : '';
    const btn = t.querySelector('.toast-btn');
    return { toast, button: btn ? btn.textContent : '', draft: el.innerText.trim() };
  }, [who, text, opts]);
}

test('a paste naming another student warns at once, names them and leaves the text alone', async () => {
  const page = await openApp(); await seedClass(page);
  const text = 'Ava works well with Tom in group tasks.';
  const r = await paste(page, 'Ava', text);
  assert.match(r.toast, /Check this paste: it mentions Tom, another student in your class\./);
  assert.strictEqual(r.button, 'Review');
  assert.strictEqual(r.draft, text, 'the pasted text is never changed');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('two other students are both named', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await paste(page, 'Ava', 'Ava enjoys reading with Sam and Mia at lunch.');
  assert.match(r.toast, /it mentions (Sam and Mia|Mia and Sam), other students in your class\./);
  await page.context().close();
});

test('Review on the message opens Review', async () => {
  const page = await openApp(); await seedClass(page);
  await paste(page, 'Ava', 'Ava works well with Tom in group tasks.');
  const view = await page.evaluate(() => { document.querySelector('#toast .toast-btn').click(); return currentView; });
  assert.strictEqual(view, 'publish');
  await page.context().close();
});

test('another student\'s whole comment pasted with "change pasted comments" off is flagged', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await paste(page, 'Ava', 'Mia is a kind and caring student. She shares her ideas with others.', { convertOff: true });
  assert.match(r.toast, /it mentions Mia/);
  await page.context().close();
});

test('no warning when the converter has already changed the name, or the paste names nobody else', async () => {
  const page = await openApp(); await seedClass(page);
  const converted = await paste(page, 'Ava', 'Mia is a kind and caring student. She shares her ideas and others respect her because she listens. Mia always helps.');
  assert.doesNotMatch(converted.toast, /Check this paste/, 'the converter already made it Ava\'s');
  assert.doesNotMatch(converted.draft, /Mia/);
  const plain = await paste(page, 'Ava', 'Ava is a kind and caring student.');
  assert.strictEqual(plain.toast, '');
  const own = await paste(page, 'Ruby-Lee', 'Ruby-Lee works hard every day.');
  assert.strictEqual(own.toast, '', 'her own name is not another student');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});
