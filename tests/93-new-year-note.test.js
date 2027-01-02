// v3.22.51: the first time the app opens on a new year by itself, a note says last year's class is still there,
// with a button back to it. It doesn't show for a new teacher, and goes once chosen or once a student is named.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { APP, browser, seedClass, closeBrowser } = require('./helpers');
after(closeBrowser);

async function reopen(ctx, at) {
  const page = await ctx.newPage();
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message));
  if (at) await page.clock.setFixedTime(new Date(at));
  await page.goto(APP);
  await page.waitForFunction(() => typeof _stateLoaded !== 'undefined' && _stateLoaded, null, { timeout: 15000 });
  await page.evaluate(() => { _rcShownThisLoad = true; const o = document.getElementById('rcOverlay'); if (o) o.style.display = 'none'; });
  await page.waitForTimeout(700);
  return page;
}
async function freshCtx() { const ctx = await (await browser()).newContext(); await ctx.route(/^https?:\/\//, r => r.abort()); return ctx; }
const note = page => page.evaluate(() => { const n = document.getElementById('yearNote'); return n ? n.textContent : null; });

test('a new year: the note says where last year\'s class is; "Start" hides it for good', async () => {
  const ctx = await freshCtx();
  let page = await reopen(ctx, '2026-11-24T09:00:00+11:00');
  await seedClass(page); await page.waitForTimeout(400);
  assert.strictEqual(await note(page), null, 'no note in the same year');
  await page.close();
  page = await reopen(ctx, '2027-01-01T08:00:00+11:00');
  const t = await note(page);
  assert.ok(t, 'the note shows');
  assert.match(t, /This is your new 2027 class\./);
  assert.match(t, /Your 2026 students are still here/);
  assert.match(t, /Open my 2026 class/);
  await page.click('#yearNoteStay');
  assert.strictEqual(await note(page), null);
  await page.close();
  page = await reopen(ctx, '2027-01-02T08:00:00+11:00');
  assert.strictEqual(await note(page), null, 'not shown again');
  assert.deepStrictEqual(page.errors, []);
  await ctx.close();
});

test('"Open my 2026 class" goes back to last year\'s students', async () => {
  const ctx = await freshCtx();
  let page = await reopen(ctx, '2026-11-24T09:00:00+11:00');
  await seedClass(page); await page.waitForTimeout(400); await page.close();
  page = await reopen(ctx, '2027-01-01T08:00:00+11:00');
  await page.evaluate(() => { window.location.reload = () => {}; });
  await Promise.all([page.waitForEvent('load').catch(() => {}), page.click('#yearNoteBack')]);
  await page.waitForFunction(() => typeof _stateLoaded !== 'undefined' && _stateLoaded, null, { timeout: 15000 }).catch(() => {});
  await page.close();
  page = await reopen(ctx, '2027-01-01T08:05:00+11:00');
  const r = await page.evaluate(() => ({ year: classYear, names: students.map(s => s.name).filter(Boolean).length }));
  assert.strictEqual(r.year, 2026);
  assert.ok(r.names >= 5);
  assert.strictEqual(await note(page), null);
  await ctx.close();
});

test('no note for a teacher starting fresh, or once the new class has a student named', async () => {
  const ctx = await freshCtx();
  let page = await reopen(ctx, '2027-01-05T08:00:00+11:00');
  assert.strictEqual(await note(page), null, 'a new teacher');
  await page.close();
  const ctx2 = await freshCtx();
  page = await reopen(ctx2, '2026-11-24T09:00:00+11:00');
  await seedClass(page); await page.waitForTimeout(400); await page.close();
  page = await reopen(ctx2, '2027-01-01T08:00:00+11:00');
  assert.ok(await note(page));
  await page.evaluate(() => { students[0].name = 'Noah Kim'; paintYearNote(); });
  assert.strictEqual(await note(page), null);
  await ctx.close(); await ctx2.close();
});
