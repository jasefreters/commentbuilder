// Wrong username + PIN tries count on every route that takes one, not only on loading a class (Worker 2026-12-23).
const { test } = require('node:test');
const assert = require('node:assert');
const { world, cls } = require('./worker-harness');

const pins = n => Array.from({ length: n }, (_, i) => 'ava:' + (2000 + i));
const ai = { model: 'claude-haiku-4-5', max_tokens: 50, messages: [{ role: 'user', content: 'Hello' }] };

for (const [name, guess] of [
  ['AI', (w, token) => w.call('POST', '/api/anthropic', { token, ip: '9.9.9.9', body: ai })],
  ['deleting', (w, token) => w.call('DELETE', '/session', { token, ip: '9.9.9.9' })],
  ['saving', (w, token) => w.call('PUT', '/session', { token, ip: '9.9.9.9', body: cls(1) })],
]) {
  test(name + ': after 10 wrong PINs from one address, even the right PIN is refused there', async () => {
    const w = world();
    await w.call('PUT', '/session', { token: 'ava:1234', body: cls(3) });
    for (const t of pins(10)) await guess(w, t);
    assert.strictEqual((await guess(w, 'ava:1234')).status, 429);
    // the teacher, on their own connection, still has the class and can still save and use AI
    assert.strictEqual((await w.call('GET', '/session', { token: 'ava:1234' })).json.session.students.length, 3);
    assert.strictEqual((await w.call('PUT', '/session', { token: 'ava:1234', body: cls(4) })).status, 200);
    assert.strictEqual((await w.call('POST', '/api/anthropic', { token: 'ava:1234', body: ai })).status, 200);
  });
}

test('wrong tries from many addresses never stop a signed-in teacher saving or using AI', async () => {
  const w = world();
  await w.call('PUT', '/session', { token: 'ava:1234', body: cls(3) });
  for (let i = 0; i < 70; i++) await w.call('GET', '/session', { token: 'ava:' + (3000 + i), ip: '9.9.' + i + '.1' });
  assert.strictEqual((await w.call('PUT', '/session', { token: 'ava:1234', body: cls(4) })).status, 200);
  assert.strictEqual((await w.call('POST', '/api/anthropic', { token: 'ava:1234', body: ai })).status, 200);
});
