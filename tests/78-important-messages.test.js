// v3.22.35: an important account message (paused, PIN changed, signed out) must not be lost behind a short message.
// Before this, "🎉 All reports done!" wiped out the paused message for good, and an earlier short message's timer could
// hide it after a second.
const test = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');
test.after(closeBrowser);

// Runs in the page: what the toast shows now, and a paused reply from the cloud.
const setUp = page => page.evaluate(() => {
  window.toastNow = () => { const t = document.getElementById('toast'); return t.classList.contains('show') ? t.innerText : ''; };
  window.pause = () => { _cloudPaused = false; return _cloudPausedNow(new Response('{}', { status: 423 })); };
  window.wait = ms => new Promise(r => setTimeout(r, ms));
});

test('the paused message comes back after a short message, and OK closes it for good', async () => {
  const page = await openApp(); await setUp(page);
  const r = await page.evaluate(async () => {
    await pause();
    showToast('🎉 All reports done!');
    const during = toastNow();
    await wait(2500);
    const after = toastNow();
    document.querySelector('#toast .toast-btn').click();
    const closed = toastNow();
    showToast('Copied!');
    await wait(2500);
    return { during, after, closed, later: toastNow() };
  });
  assert.match(r.during, /All reports done/, 'the short message still shows');
  assert.match(r.after, /paused by your school admin/);
  assert.strictEqual(r.closed, '');
  assert.strictEqual(r.later, '', 'a closed message stays closed');
  assert.deepStrictEqual(page.errors, []);
  await page.context().close();
});

test('an earlier short message does not hide the paused message early', async () => {
  const page = await openApp(); await setUp(page);
  const r = await page.evaluate(async () => {
    showToast('Copied!');
    await wait(1200);
    await pause();
    await wait(1500);   // past the end of "Copied!"
    return toastNow();
  });
  assert.match(r, /paused by your school admin/);
  await page.context().close();
});

test('a signed-out message does not come back once the teacher has signed in again; ordinary Undo messages do not come back', async () => {
  const page = await openApp(); await setUp(page);
  const r = await page.evaluate(async () => {
    acctSessionEnded();
    const first = toastNow();
    setCloudUser('sam'); setCloudPin('1234');
    showToast('Signed in.');
    await wait(2500);
    const signedIn = toastNow();
    showToastAction('Changed.', 'Undo', () => {});
    showToast('Copied!');
    await wait(2500);
    return { first, signedIn, undo: toastNow() };
  });
  assert.match(r.first, /signed out/);
  assert.strictEqual(r.signedIn, '');
  assert.strictEqual(r.undo, '');
  await page.context().close();
});
