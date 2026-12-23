// The app page (which holds the whole comment bank) is hidden from search and AI crawlers, the landing page and demo
// ask AI tools not to train on them, and robots.txt turns AI crawlers away (v3.22.4).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const robotsMeta = html => (/<meta name="robots" content="([^"]*)">/.exec(html) || [])[1] || '';

test('app is noindex, landing and demo say noai', () => {
  const app = robotsMeta(read('report-comment-builder.html'));
  for (const w of ['noindex', 'nofollow', 'noai']) assert.ok(app.includes(w), 'app robots meta lacks ' + w);
  for (const f of ['index.html', 'privacy.html', 'demo.html']) {
    const m = robotsMeta(read(f));
    assert.ok(m.includes('noai'), f + ' lacks noai');
    assert.ok(!m.includes('noindex'), f + ' should stay findable in search');
  }
});

test('robots.txt blocks the main AI crawlers and the app page', () => {
  const t = read('robots.txt');
  for (const bot of ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'PerplexityBot', 'Applebot-Extended', 'Bytespider', 'meta-externalagent']) {
    assert.match(t, new RegExp('User-agent: ' + bot + '\\nDisallow: /\\n'), bot + ' not blocked');
  }
  assert.match(t, /User-agent: \*[\s\S]*Disallow: \/report-comment-builder\.html/);
});
