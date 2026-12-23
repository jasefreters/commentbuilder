// The privacy page (24 Dec 2026) makes promises about the code. If one of these fails, the page needs changing too.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the landing page links to it from the footer and the sign-up box', () => {
  const s = read('index.html');
  assert.match(s.slice(s.indexOf('<footer>')), /<a href="privacy\.html">Privacy<\/a>/);
  assert.match(s.slice(s.indexOf('id="signupModal"'), s.indexOf('id="loginModal"')), /href="privacy\.html"/);
});

test('the outside companies and the times it gives match the Worker', () => {
  const page = read('privacy.html'), w = read('worker/worker.js');
  const called = [...new Set([...w.matchAll(/fetch\('https:\/\/([^/']+)/g)].map(m => m[1]))];
  const named = { 'api.anthropic.com': 'Anthropic', 'api.resend.com': 'Resend', 'www.googleapis.com': 'Google', 'api.stripe.com': 'Stripe' };
  for (const host of called) assert.ok(named[host] && page.includes(named[host]), host + ' is not on the privacy page');
  assert.match(w, /'restorebak:'[^;]*30 \* 86400/); assert.match(w, /movedTo/);
  assert.match(w, /'err:' \+ fp[^;]*60 \* 86400/);
  assert.match(page, /deleted after 30 days\. Error reports are deleted after 60 days/);
});

test('unused-account clean-up: the page states what the Worker does (12-month reminder, 18-month deletion, a month after the reminder)', () => {
  const page = read('privacy.html'), w = read('worker/worker.js');
  assert.match(w, /now - last >= 18 \* MONTH_MS && u\.reminded && now - u\.reminded >= 30 \* DAY_MS/);
  assert.match(w, /now - last < 12 \* MONTH_MS/);
  assert.match(page, /isn’t used for 12 months gets an email reminder; if it still isn’t used, it’s deleted at 18 months, and never sooner than a month after the reminder/);
  assert.match(page, /Settings, then Account, then Delete my account/);
});
