// v3.22.39 · Review redesign, screen 1 (Jason approved the mock-up, 27 Dec): the checks sit in a column beside the comment,
// Previous and Next name the student, and Copy has a menu with "Copy all subjects".
const test = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
test.after(closeBrowser);

const open = async (width = 1280) => {
  const page = await openApp(); await page.setViewportSize({ width, height: 800 }); await seedClass(page);
  await page.evaluate(() => {
    window._copied = [];
    navigator.clipboard.writeText = t => { window._copied.push(t); return Promise.resolve(); };
    switchStu(1); setSubject('english'); setView('publish');
  });
  await page.waitForSelector('#pubContent span[data-si]');
  await page.waitForTimeout(300);
  return page;
};
const box = (page, sel) => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);

test('the checks are in a column beside the comment on a computer', async () => {
  const page = await open();
  const side = await box(page, '#pubSide'), text = await box(page, '#pubContent');
  assert.ok(side.x >= text.x + text.w, 'the column is to the right of the comment');
  assert.ok(await page.evaluate(() => !!document.querySelector('#pubSide #pubChecks') && !!document.querySelector('#pubSide #checkBtn')));
  assert.match(await page.textContent('#pubSide #pubChecks'), /words/);
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('on a phone the checks go under the comment', async () => {
  const page = await open(390);
  const side = await box(page, '#pubSide'), text = await box(page, '#pubContent');
  assert.ok(side.y >= text.y + text.h - 1, 'the column is below the comment');
  await page.context().close();
});

test('Previous and Next name the student they go to; Back and New student are gone from Review', async () => {
  const page = await open();
  const r = await page.evaluate(() => ({
    prev: document.querySelector('#pubPrevBtn .pn-name').textContent, next: document.querySelector('#pubNextBtn .pn-name').textContent,
    bar: document.querySelector('.pub-bar').innerText
  }));
  assert.strictEqual(r.prev, 'Sam');
  assert.strictEqual(r.next, 'Jordan');
  assert.doesNotMatch(r.bar, /\bBack\b|New student/);
  const first = await page.evaluate(() => { pubNavStudent(-1); return { prev: document.querySelector('#pubPrevBtn .pn-name').textContent, off: document.getElementById('pubPrevBtn').disabled, next: document.querySelector('#pubNextBtn .pn-name').textContent }; });
  assert.deepStrictEqual(first, { prev: 'Prev', off: true, next: 'Ava' });
  await page.context().close();
});

test('the Copy menu opens, works by keyboard, and copies all subjects with their names', async () => {
  const page = await open();
  await page.click('#copyMoreBtn');
  assert.strictEqual(await page.getAttribute('#copyMoreBtn', 'aria-expanded'), 'true');
  assert.ok(await page.isVisible('#copyMenu'));
  assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.copy), 'one', 'focus goes into the menu');
  await page.keyboard.press('ArrowDown');
  assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.copy), 'sb', 'v3.22.42: Copy for School Bytes comes next');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  assert.strictEqual(await page.evaluate(() => document.activeElement.dataset.copy), 'all', 'the arrows wrap round to the last item');
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('#copyMenu')));
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'copyMoreBtn', 'focus comes back to the arrow');
  await page.click('#copyMoreBtn');
  await page.click('#copyMenu [data-copy="all"]');
  await page.waitForTimeout(100);
  const r = await page.evaluate(() => ({ copied: _copied[0], want: ['general', 'english', 'maths'].map(s => commentText(cur(), s).trim()) }));
  assert.ok(r.copied.startsWith('General\n' + r.want[0]));
  assert.ok(r.copied.includes('\n\nEnglish\n' + r.want[1]));
  assert.ok(r.copied.includes('\n\nMaths\n' + r.want[2]));
  assert.ok(!(await page.isVisible('#copyMenu')), 'the menu closes after a choice');
  await page.click('#copyMoreBtn'); await page.mouse.click(20, 300);
  assert.ok(!(await page.isVisible('#copyMenu')), 'a click elsewhere closes it');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('with the Semester 1 comment showing, the checks go under the comment and Semester 1 sits beside it', async () => {
  const page = await open(1366);
  const r = await page.evaluate(async () => {
    switchStu(0); setSubject('general'); setSemester(2); render(); setView('publish');
    await new Promise(r => setTimeout(r, 400));
    const s1 = document.getElementById('s1Side'), side = document.getElementById('pubSide'), text = document.getElementById('pubContent');
    return { s1on: document.querySelector('.pub-wrap').classList.contains('s1on'), shown: !s1.hidden, s1x: s1.getBoundingClientRect().x, textR: text.getBoundingClientRect().right, sideY: side.getBoundingClientRect().y, textB: text.getBoundingClientRect().bottom };
  });
  assert.ok(r.s1on && r.shown, 'the Semester 1 comment shows');
  assert.ok(r.s1x >= r.textR, 'Semester 1 is beside the comment');
  assert.ok(r.sideY >= r.textB - 1, 'the checks are under the comment');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('on a phone the Copy menu stays on screen', async () => {
  const page = await open(390);
  await page.click('#copyMoreBtn');
  const m = await box(page, '#copyMenu');
  assert.ok(m.x >= 0 && m.x + m.w <= 390, 'the menu fits the screen width');
  await page.context().close();
});
