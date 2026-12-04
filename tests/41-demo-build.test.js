// The demo is built from the app by tools/build-demo.js, using the sample sentences in tools/demo-bank.json.
// It broke once without anyone noticing, because demo-bank.json still held wording the bank had changed (fixed in v3.19.1).
// This test builds the demo in a scratch folder and fails when:
//  - the build stops (for example a demo sentence that is no longer in the bank), or
//  - the committed demo.html is not what the build makes now (the app changed and the demo wasn't rebuilt).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');

test('the demo builds from the current bank and matches the committed demo.html', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-build-'));
  try {
    fs.copyFileSync(path.join(root, 'report-comment-builder.html'), path.join(tmp, 'report-comment-builder.html'));
    fs.cpSync(path.join(root, 'tools'), path.join(tmp, 'tools'), { recursive: true });
    const r = spawnSync(process.execPath, [path.join(tmp, 'tools', 'build-demo.js')], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, 'npm run build-demo failed:\n' + (r.stderr || r.stdout).slice(0, 2000));
    const built = fs.readFileSync(path.join(tmp, 'demo.html'), 'utf8');
    const committed = fs.readFileSync(path.join(root, 'demo.html'), 'utf8');
    assert.ok(built === committed, 'demo.html is out of date: run `npm run build-demo` and commit the result');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
