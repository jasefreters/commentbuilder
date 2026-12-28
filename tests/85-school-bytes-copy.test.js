// v3.22.42 · Copy for School Bytes (Jason, 28 Dec): School Bytes takes the comment and the future directions in separate
// boxes, keeps line breaks and needs no clean-up. A character limit is optional and differs between schools.
const test = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
test.after(closeBrowser);

const open = async subj => {
  const page = await openApp(); await seedClass(page);
  await page.evaluate(s => {
    window._copied = []; navigator.clipboard.writeText = t => { window._copied.push(t); return Promise.resolve(); };
    switchStu(1); setSubject(s); setView('publish');
  }, subj);
  await page.waitForSelector('#pubContent span[data-si]'); await page.waitForTimeout(250);
  return page;
};
const choose = async (page, what) => { await page.click('#copyMoreBtn'); await page.click(`#copyMenu [data-copy="${what}"]`); await page.waitForTimeout(150);
  return page.evaluate(() => ({ copied: _copied[_copied.length - 1], toast: document.getElementById('toast').textContent })); };

test('the comment goes without its future directions, line breaks kept; the future directions go on their own', async () => {
  const page = await open('english');
  const full = await page.evaluate(() => getPublishedPaneText());
  assert.match(full, /\n\* /, 'the made-up comment has future directions');
  const c = await choose(page, 'sb');
  assert.doesNotMatch(c.copied, /^\s*\* /m, 'no future direction lines');
  assert.strictEqual(c.copied, full.split('\n').filter(l => !l.trim().startsWith('* ')).join('\n').trim());
  assert.match(c.toast, new RegExp('^Copied for School Bytes: ' + c.copied.length.toLocaleString('en-AU') + ' characters\\.$'));
  const f = await choose(page, 'fd');
  assert.strictEqual(f.copied, full.split('\n').filter(l => l.trim().startsWith('* ')).map(l => l.trim()).join('\n'));
  assert.match(f.copied, /^\* /, 'set out as they are now');
  assert.match(f.toast, /^Future directions copied: /);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('General has no "Copy future directions"', async () => {
  const page = await open('general');
  await page.click('#copyMoreBtn');
  assert.ok(!(await page.isVisible('#copyMenu [data-copy="fd"]')));
  assert.ok(await page.isVisible('#copyMenu [data-copy="sb"]'));
  await page.context().close();
});

test('with a character limit set, the message says how far over the comment is; with none, it says nothing about a limit', async () => {
  const page = await open('english');
  const none = await choose(page, 'sb');
  assert.doesNotMatch(none.toast, /limit/);
  await page.evaluate(() => setSbLimit('50'));
  const over = await choose(page, 'sb');
  assert.match(over.toast, new RegExp('That is ' + (over.copied.length - 50).toLocaleString('en-AU') + ' over your limit of 50\\.'));
  await page.evaluate(() => setSbLimit('20000'));
  assert.doesNotMatch((await choose(page, 'sb')).toast, /over your limit/);
  await page.evaluate(() => setSbLimit(''));
  assert.strictEqual(await page.evaluate(() => getSbLimit()), 0, 'empty means no limit');
  await page.context().close();
});

test('Settings has the optional limit, and a number out of range is refused', async () => {
  const page = await open('english');
  await page.evaluate(() => { renderToolSettings(); });
  assert.strictEqual(await page.getAttribute('#sbLimitInput', 'placeholder'), 'None');
  await page.evaluate(() => setSbLimit('5'));
  assert.strictEqual(await page.evaluate(() => getSbLimit()), 0);
  assert.match(await page.textContent('#toast'), /between 50 and 20,000/);
  await page.context().close();
});
