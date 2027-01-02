// v3.22.54: writes each page's Content-Security-Policy <meta> tag. Inline scripts are allowed only by their SHA-256 hash,
// so the hashes change whenever a script does: `npm run build-demo` runs this for every page, and tests/58 fails if a
// page's tag is out of date. Run on its own with `node tools/csp.js`.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..');
const WORKER = 'https://black-sea-3013.freters.workers.dev';
const GSI = 'https://accounts.google.com/gsi/';

const PAGES = {
  'report-comment-builder.html': { google: true, worker: true },
  'demo.html': { google: false, worker: false },
  'index.html': { google: false, worker: true },
  'privacy.html': {},
  'terms.html': {},
};

function scriptHashes(html) {
  const out = [], re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) {
    if (m[1] && /\bsrc=|type="application\/ld\+json"/.test(m[1])) continue;   // not run as script
    out.push("'sha256-" + crypto.createHash('sha256').update(m[2], 'utf8').digest('base64') + "'");
  }
  return out;
}
function policy(html, o) {
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...scriptHashes(html), o.google && GSI + 'client'].filter(Boolean).join(' '),
    ['style-src', "'self'", "'unsafe-inline'", o.google && GSI + 'style'].filter(Boolean).join(' '),   // style="" attributes are used throughout
    "img-src 'self' data: blob:",
    "font-src 'self'",
    ['connect-src', "'self'", o.worker && WORKER, o.google && GSI].filter(Boolean).join(' '),
    o.google ? 'frame-src ' + GSI : "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}
const TAG = /<meta http-equiv="Content-Security-Policy" content="[^"]*">\n/;
function withPolicy(html, o) {
  const bare = html.replace(TAG, '');
  const tag = '<meta http-equiv="Content-Security-Policy" content="' + policy(bare, o) + '">\n';
  const at = bare.indexOf('<meta charset="UTF-8">\n');
  if (at < 0) throw new Error('no <meta charset="UTF-8"> to put the policy after');
  const end = at + '<meta charset="UTF-8">\n'.length;
  return bare.slice(0, end) + tag + bare.slice(end);
}
function run(files) {
  (files || Object.keys(PAGES)).forEach(f => {
    const p = path.join(root, f); if (!fs.existsSync(p)) return;   // a copy of just the app (tests/41) has no other pages
    const html = fs.readFileSync(p, 'utf8'), next = withPolicy(html, PAGES[f]);
    if (next !== html) fs.writeFileSync(p, next);
  });
}
module.exports = { PAGES, policy, withPolicy, run, TAG };
if (require.main === module) { run(); console.log('Content-Security-Policy written for', Object.keys(PAGES).join(', ')); }
