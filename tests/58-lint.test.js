// v3.22.20 (Bundle H): a quick code check (no browser) that runs first in CI, so broken code fails in seconds, not after the full run.
// - every inline script in the app, the demo and the landing page, and the Worker, parses
// - no function is defined twice (the later one would silently replace the earlier)
// - no `debugger` or `console.log` left behind
// - every onclick/oninput/... handler calls a function that exists; the app has none inline, and its data-on-* handlers parse (v3.22.53)
// - no element id is used twice in the page's own HTML
// - file sizes stay under a budget, so runaway growth (a pasted bank, an image as text) is caught before merge
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const acorn = require('acorn'), walk = require('acorn-walk');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGES = ['report-comment-builder.html', 'demo.html', 'index.html', 'privacy.html', 'terms.html'];

// Size budgets in bytes. Raising one is fine when the growth is meant (say so in the pull request).
const BUDGET = {
  'report-comment-builder.html': 1650000,   // 1.47 MB on 8 Dec 2026; 1.60 MB on 2 Jan 2027 with the Custom comment (Phases 1-3)
  'demo.html': 1450000,                     // 1.28 MB; 1.40 MB on 2 Jan 2027
  'index.html': 80000,                      // 53 KB
  'worker/worker.js': 100000,               // 71 KB
};

function scripts(html) {
  const out = [], re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) { if (m[1] && /\bsrc=|ld\+json/.test(m[1])) continue; out.push({ code: m[2], line: html.slice(0, m.index).split('\n').length }); }
  return out;
}
function parse(code, sourceType, where) {
  try { return acorn.parse(code, { ecmaVersion: 'latest', sourceType, locations: true }); }
  catch (e) { assert.fail(where + ': ' + e.message); }
}
const lineOf = (s, n) => s.line + n.loc.start.line - 1;

for (const f of PAGES) {
  test(f + ': scripts parse; no repeated function, debugger or console.log; every handler exists; no repeated id', () => {
    const html = read(f), blocks = scripts(html), defs = {}, names = new Set(), found = [];
    assert.ok(blocks.length > 0, 'has scripts');
    for (const b of blocks) {
      const ast = parse(b.code, 'script', f + ' script at line ' + b.line);
      ast.body.forEach(n => {
        if (n.type === 'FunctionDeclaration') { (defs[n.id.name] = defs[n.id.name] || []).push(lineOf(b, n)); names.add(n.id.name); }
        if (n.type === 'VariableDeclaration') n.declarations.forEach(d => d.id && d.id.name && names.add(d.id.name));
        if (n.type === 'ClassDeclaration') names.add(n.id.name);
      });
      walk.simple(ast, {
        DebuggerStatement(n) { found.push('debugger at line ' + lineOf(b, n)); },
        CallExpression(n) { const c = n.callee; if (c.type === 'MemberExpression' && c.object.name === 'console' && c.property.name === 'log') found.push('console.log at line ' + lineOf(b, n)); },
      });
      walk.simple(ast, { AssignmentExpression(n) { if (n.left.type === 'MemberExpression' && n.left.object.name === 'window' && n.left.property.name) names.add(n.left.property.name); } });
    }
    const twice = Object.keys(defs).filter(k => defs[k].length > 1).map(k => k + ' (lines ' + defs[k].join(', ') + ')');
    assert.deepStrictEqual(twice, [], 'functions defined twice');
    assert.deepStrictEqual(found, [], 'left-over debugging');
    // handlers in the HTML and in HTML built by scripts: onclick="name(...)"
    const known = n => names.has(n) || n in globalThis || ['if', 'return', 'event', 'this', 'confirm', 'alert', 'location', 'history', 'document', 'window', 'navigator'].includes(n);
    const missing = new Set();
    (html.match(/\son[a-z]+="[^"]*"/g) || []).forEach(h => {
      if (h.includes('${')) h = h.replace(/\$\{[^}]*\}/g, '');
      (h.match(/(?:^|[^.\w$])([A-Za-z_$][\w$]*)\s*\(/g) || []).forEach(c => { const n = c.replace(/^[^A-Za-z_$]/, '').replace(/\s*\($/, ''); if (!known(n)) missing.add(n); });
    });
    assert.deepStrictEqual([...missing], [], 'handlers that call a function that does not exist');
    // v3.22.53: the app has no inline handlers (so a strict Content Security Policy can be added): every
    // data-on-*="..." must be one the app's own reader understands, calling a function declared at the top level
    if (f === 'report-comment-builder.html' || f === 'demo.html' || f === 'index.html') {
      assert.deepStrictEqual(html.match(/\son[a-z]+="[^"]*"/g) || [], [], 'inline event handlers');
      const src = html.slice(html.indexOf('const _ON_VARS'), html.indexOf('function _onRun('));
      const _onParse = new Function(src + '; return _onParse;')();
      const fns = new Set(Object.keys(defs)), wrong = [];
      (html.match(/\sdata-on-[a-z]+="[^"]*"/g) || []).forEach(h => {
        let v = h.slice(h.indexOf('"') + 1, -1);
        if (/^\$\{[^}]*\}$/.test(v)) return;   // the whole handler is chosen by the script; checked in the browser test
        v = v.replace(/\$\{_onStr\([^)]*\)\}/g, "'x'").replace(/' \+ _onStr\([^)]*\) \+ '/g, "'x'").replace(/\$\{[^}]*\}/g, '0').replace(/' \+ \(!on\) \+ '/g, 'true');
        let p; try { p = _onParse(v); } catch (e) { wrong.push(e.message); return; }
        p.stmts.forEach(st => { if (st.k === 'call' && !fns.has(st.fn)) wrong.push('no function ' + st.fn + ' for ' + v); });
      });
      assert.deepStrictEqual(wrong, [], 'handlers the reader does not understand');
    }
    // v3.22.54: the page's Content-Security-Policy is there and up to date (its script hashes match its scripts)
    const csp = require('../tools/csp');
    if (csp.PAGES[f]) {
      assert.ok(csp.TAG.test(html), 'has a Content-Security-Policy tag');
      assert.ok(html === csp.withPolicy(html, csp.PAGES[f]), 'the Content-Security-Policy is out of date: run npm run build-demo');
    }
    // ids in the page's own HTML (not in HTML that scripts build)
    const ids = {}; (html.replace(/<script[\s\S]*?<\/script>/g, '').match(/\sid="([^"$]+)"/g) || []).forEach(x => { const k = x.slice(5, -1); ids[k] = (ids[k] || 0) + 1; });
    assert.deepStrictEqual(Object.keys(ids).filter(k => ids[k] > 1), [], 'ids used twice');
  });
}

test('the Worker parses, with no repeated function, debugger or console.log', () => {
  const src = read('worker/worker.js'), ast = parse(src, 'module', 'worker/worker.js'), defs = {}, found = [];
  ast.body.forEach(n => { const d = n.type === 'ExportNamedDeclaration' ? n.declaration : n; if (d && d.type === 'FunctionDeclaration') (defs[d.id.name] = defs[d.id.name] || []).push(d.loc.start.line); });
  walk.simple(ast, { DebuggerStatement(n) { found.push('debugger at line ' + n.loc.start.line); }, CallExpression(n) { const c = n.callee; if (c.type === 'MemberExpression' && c.object.name === 'console' && c.property.name === 'log') found.push('console.log at line ' + n.loc.start.line); } });
  assert.deepStrictEqual(Object.keys(defs).filter(k => defs[k].length > 1), []);
  assert.deepStrictEqual(found, []);
});

test('file sizes stay under budget', () => {
  const over = Object.entries(BUDGET).map(([f, max]) => [f, fs.statSync(path.join(ROOT, f)).size, max]).filter(([, size, max]) => size > max);
  assert.deepStrictEqual(over.map(([f, size, max]) => f + ' is ' + size + ' bytes (budget ' + max + '): raise the budget in tests/58-lint.test.js only if the growth is meant'), []);
});

// The checker itself: each rule catches what it is for
test('the checks catch what they are for', () => {
  assert.throws(() => parse('function a( {', 'script', 'x'), /x:/);
  const dupe = acorn.parse('function a(){} function a(){}', { ecmaVersion: 'latest' }).body.filter(n => n.type === 'FunctionDeclaration').length;
  assert.strictEqual(dupe, 2);
  let dbg = 0; walk.simple(acorn.parse('if (x) { debugger; }', { ecmaVersion: 'latest' }), { DebuggerStatement() { dbg++; } });
  assert.strictEqual(dbg, 1);
});

test('the home page has the same handler reader as the app', () => {
  const cut = h => { const a = h.indexOf('const _ON_VARS'), b = h.indexOf("}, true));", a); return h.slice(a, b); };
  assert.ok(cut(read('index.html')).length > 2000);
  assert.strictEqual(cut(read('index.html')), cut(read('report-comment-builder.html')));
});
