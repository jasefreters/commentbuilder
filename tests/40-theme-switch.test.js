// The light/dark switch in Settings > Appearance is a real button: reachable by Tab, works with Space and Enter,
// and tells screen readers whether dark is on (audit A4, v3.22.2).
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, closeBrowser } = require('./helpers');

after(closeBrowser);

test('theme switch is a keyboard-reachable switch that reports its state', async () => {
  const page = await openApp();
  await page.evaluate(() => { lsSet('rcb_theme', 'light'); loadTheme(); toggleSettings('appearance'); });
  const sw = page.locator('#themeSwitch');
  assert.strictEqual(await sw.evaluate(el => el.tagName), 'BUTTON');
  assert.strictEqual(await sw.getAttribute('role'), 'switch');
  assert.strictEqual(await sw.getAttribute('aria-checked'), 'false');

  await sw.focus();
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'themeSwitch');
  await page.keyboard.press('Space');
  assert.strictEqual(await page.evaluate(() => document.documentElement.classList.contains('dark')), true);
  assert.strictEqual(await sw.getAttribute('aria-checked'), 'true');
  assert.strictEqual(await page.evaluate(() => lsGet('rcb_theme', null)), 'dark');

  await page.keyboard.press('Enter');
  assert.strictEqual(await page.evaluate(() => document.documentElement.classList.contains('dark')), false);
  assert.strictEqual(await sw.getAttribute('aria-checked'), 'false');
  assert.strictEqual(await page.locator('#themeLabel').textContent(), 'Light');

  // a saved choice shows correctly on load
  await page.evaluate(() => { lsSet('rcb_theme', 'dark'); loadTheme(); });
  assert.strictEqual(await sw.getAttribute('aria-checked'), 'true');
  assert.deepStrictEqual(page.errors, []);
});
