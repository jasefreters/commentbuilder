// v3.22.21 (Bundle J, accessibility): every pop-up window takes the focus when it opens, keeps Tab and Shift+Tab inside it, closes with
// Escape, and gives the focus back to what opened it. Review and the Class board are marked as the main part of the page, with a heading.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, settle, closeBrowser } = require('./helpers');
after(closeBrowser);

const DIALOGS = [
  ['Settings', () => toggleSettings(), '#settingsPanel'],
  ['Grades', () => openGrades(), '#grOverlay [role="dialog"]'],
  ['History', () => openHistory(0), '#hiOverlay [role="dialog"]'],
  ['Start from', () => openStartFrom(), '#sfOverlay [role="dialog"]'],
  ['Recent changes', () => openRecentChanges(true), '#rcOverlay [role="dialog"]'],
  ['Polish', () => { document.getElementById('polishModal').style.display = 'flex'; }, '#polishModal [role="dialog"]'],
  ['Admin', () => { document.getElementById('adminOverlay').style.display = 'flex'; }, '#adminOverlay [role="dialog"]'],
];

const where = (page, sel) => page.evaluate(sel => {
  const d = document.querySelector(sel), a = document.activeElement;
  return { open: !!d && d.getClientRects().length > 0, inside: !!d && d.contains(a), named: !!d && (d.getAttribute('aria-labelledby') ? !!document.getElementById(d.getAttribute('aria-labelledby')) : !!d.getAttribute('aria-label')), modal: !!d && d.getAttribute('aria-modal') === 'true', active: a && (a.id || a.tagName) };
}, sel);

for (const [name, open, sel] of DIALOGS) {
  test(name + ': focus moves in, Tab stays inside, Escape closes, focus goes back', async () => {
    const page = await openApp();
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedClass(page);
    await page.evaluate(() => { setView('build'); render(); });
    await page.focus('#settingsBtn');   // something to come back to
    await page.evaluate(open); await settle(page, 300);
    let r = await where(page, sel);
    assert.deepStrictEqual([r.open, r.modal, r.named], [true, true, true], name + ' is a named modal dialog');
    assert.ok(r.inside, name + ': focus moved into it (was ' + r.active + ')');
    for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); assert.ok((await where(page, sel)).inside, name + ': Tab ' + (i + 1) + ' left the window'); }
    for (let i = 0; i < 5; i++) { await page.keyboard.press('Shift+Tab'); assert.ok((await where(page, sel)).inside, name + ': Shift+Tab left the window'); }
    await page.keyboard.press('Escape'); await settle(page, 300);
    r = await where(page, sel);
    assert.strictEqual(r.open, false, name + ' closes with Escape');
    assert.strictEqual(r.active, 'settingsBtn', name + ': focus went back to what opened it');
    assert.deepStrictEqual(page.errors, []);
  });
}

test('Build, Review and the Class board each have one main region, and the page one level-one heading that is not hidden', async () => {
  const page = await openApp();
  await page.setViewportSize({ width: 1366, height: 900 });
  await seedClass(page);
  for (const v of ['build', 'publish', 'stats']) {
    await page.evaluate(v => { setView(v); if (v === 'build') render(); }, v); await settle(page, 200);
    const r = await page.evaluate(() => {
      const shown = el => el.getClientRects().length > 0;
      const mains = [...document.querySelectorAll('main, [role="main"]')].filter(shown);
      const h1 = [...document.querySelectorAll('h1')]; return { mains: mains.length, h1: h1.length === 1 && getComputedStyle(h1[0].parentElement).display !== 'none' && h1[0].parentElement.getClientRects().length > 0 ? 1 : 0, confettiHidden: document.getElementById('confetti-canvas').getAttribute('aria-hidden') };
    });
    assert.deepStrictEqual(r, { mains: 1, h1: 1, confettiHidden: 'true' }, v);
  }
});
