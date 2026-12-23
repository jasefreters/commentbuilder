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
