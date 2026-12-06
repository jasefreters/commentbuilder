// v3.22.10: no student name leaves the device in an AI request, and the answer comes back with the real names.
// The own-key and own-Worker options are gone, so every AI request goes to the app's Worker.
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { openApp, closeBrowser } = require('./helpers');
after(closeBrowser);

const NAMES = ['Sam', 'Smith', 'Ruby-Lee', 'Ruby', 'Lee', 'Nguyen', 'Ava', "O'Brien", 'Jordan'];

test('AI requests carry stand-in names only, and answers come back with the real names', async () => {
  const page = await openApp();
  const r = await page.evaluate(async () => {
    students = [_normStudent({ name: 'Sam Smith', pronoun: 'he', year: '5' }, 0), _normStudent({ name: 'Ruby-Lee Nguyen', pronoun: 'she', year: '5' }, 1),
      _normStudent({ name: "Ava O'Brien", pronoun: 'she', year: '5' }, 2), _normStudent({ name: 'Jordan Lee', pronoun: 'they', year: '5' }, 3)];
    totalStudents = 4; currentIdx = 0; loadCur();
    setCloudUser('sam'); setCloudPin('1234');
    const sent = [];
    window.fetch = async (url, init) => {
      sent.push({ url: String(url), body: init.body });
      const b = JSON.parse(init.body);
      const prompt = b.messages.map(m => typeof m.content === 'string' ? m.content : m.content.map(c => c.text).join(' ')).join(' ');
      return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Echo: ' + prompt }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const prompt = "Sam Smith works well. Sam's maths is strong. Ruby-Lee Nguyen helps Ruby and Lee. Ava O'Brien and Jordan Lee read. Samuel and Avalon are not in the class.";
    const res = await anthropicFetch({ model: 'claude-sonnet-4-6', max_tokens: 50, system: 'Comment for Sam.', messages: [{ role: 'user', content: prompt }] });
    const data = await res.json();
    return { url: sent[0].url, body: sent[0].body, answer: data.content[0].text, prompt, worker: CLOUD_WORKER, key: getApiKey(), builtIn: aiBuiltIn() };
  });
  assert.strictEqual(r.url, r.worker + '/api/anthropic');
  for (const n of NAMES) assert.ok(!new RegExp("(?<![A-Za-z])" + n.replace("'", "\\\\?'") + "(?![A-Za-z])").test(r.body), n + ' was sent: ' + r.body.slice(0, 300));
  assert.match(r.body, /Samuel/); assert.match(r.body, /Avalon/);   // longer words that contain a name are left alone
  assert.match(r.body, /claude-sonnet-4-6/);   // the model name is never touched
  assert.strictEqual(r.answer, 'Echo: ' + r.prompt);
  assert.strictEqual(r.key, ''); assert.strictEqual(r.builtIn, true);
  assert.deepStrictEqual(page.errors, []);
});

test('the own-key and own-Worker setup is gone from the app', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'report-comment-builder.html'), 'utf8');
  for (const gone of ['id="apiKeyModal"', 'id="proxyModal"', 'id="localServerModal"', 'Your own API key', 'Your own Worker URL', 'api.anthropic.com/v1/messages', 'anthropic-dangerous']) {
    assert.ok(!s.includes(gone), gone + ' is still in the app');
  }
});
