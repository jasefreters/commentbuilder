// v3.22.53: no inline event handlers, so a strict Content Security Policy can be added. Elements name their handler
// in data-on-* and one reader runs it. This checks the page as it really is after moving round the app, and that
// handlers still behave as inline ones did: arguments, `this`, key tests, and stopPropagation keeping a menu open.
const { test, after } = require('node:test');
const assert = require('node:assert');
const { openApp, seedClass, closeBrowser } = require('./helpers');
after(closeBrowser);

const TYPES = ['click', 'change', 'input', 'keydown', 'paste', 'beforeinput', 'mousedown', 'blur', 'mouseenter', 'mouseleave'];

test('after moving round the app, no inline handler is on the page and every data-on-* handler can be read', async () => {
  const page = await openApp(); await seedClass(page);
  const r = await page.evaluate(async (TYPES) => {
    const wait = ms => new Promise(res => setTimeout(res, ms)), seen = new Set(), wrong = [], inline = new Set();
    const look = () => document.querySelectorAll('*').forEach(el => TYPES.forEach(t => {
      if (el.hasAttribute('on' + t)) inline.add(el.tagName + ' on' + t);
      const v = el.getAttribute('data-on-' + t); if (v === null || seen.has(v)) return; seen.add(v);
      try { _onParse(v).stmts.forEach(st => { if (st.k === 'call' && typeof window[st.fn] !== 'function') wrong.push('no ' + st.fn); }); } catch (e) { wrong.push(e.message); }
    }));
    const steps = [() => { setView('build'); setSubject('general'); }, () => setSubject('english'), () => setSubject('maths'), () => { currentTab = 'Future Directions'; render(); },
      () => setView('publish'), () => { setSubject('english'); setView('publish'); }, () => setView('stats'), () => { setView('build'); toggleSettings('comments'); },
      () => toggleSettings('appearance'), () => toggleSettings(), () => runFinalCheck(), () => openHistory(0), () => closeHistory(), () => openStartFrom(),
      () => { const o = document.getElementById('sfOverlay'); if (o) o.remove(); }, () => toggleMoreMenu(), () => closeMoreMenu()];
    for (const f of steps) { try { f(); } catch (e) { wrong.push('step: ' + e.message); } await wait(80); look(); }
    return { seen: seen.size, wrong, inline: [...inline] };
  }, TYPES);
  assert.deepStrictEqual(r.inline, []);
  assert.deepStrictEqual(r.wrong, []);
  assert.ok(r.seen > 60, 'many handlers were checked: ' + r.seen);
  assert.deepStrictEqual(page.errors, []);
});

test('handlers behave as inline ones did', async () => {
  const page = await openApp(); await seedClass(page);
  await page.evaluate(() => { setView('build'); setSubject('general'); });
  await page.click('#tabEnglish');                                             // a plain call with a text argument
  const subj = await page.evaluate(() => currentSubject);
  await page.click('button[data-on-click^="toggleMoreMenu"]');                  // stopPropagation: the menu opens and stays open
  const menuOpen = await page.evaluate(() => document.getElementById('moreMenu').classList.contains('open'));
  await page.click('h1, body', { position: { x: 5, y: 5 } }).catch(() => {});
  const menuShut = await page.evaluate(() => !document.getElementById('moreMenu').classList.contains('open'));
  const r = await page.evaluate(() => {
    const out = {};
    // this.value and a key test
    const b = document.createElement('div'); b.innerHTML = '<input id="tk" data-on-keydown="if(event.key===\'Enter\'){event.preventDefault();setBoardFilter(\'done\')}"><select id="ts" data-on-change="_tSel(this.value, +this.value, !this.value)"><option value="7">7</option></select><button id="tq" data-on-click="_tSel(\'it\\\'s \\u2019 &quot;q&quot;\', currentIdx, null)"></button>';
    document.body.appendChild(b);
    window._tSel = (...a) => { out.args = a; };
    _boardFilter = 'all';
    document.getElementById('tk').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); out.afterA = _boardFilter;
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); document.getElementById('tk').dispatchEvent(ev);
    out.afterEnter = _boardFilter; out.prevented = ev.defaultPrevented;
    document.getElementById('ts').dispatchEvent(new Event('change', { bubbles: true })); out.sel = out.args;
    document.getElementById('tq').click(); out.quoted = out.args;
    out.str = _onParse("f(" + _onStr("it's a \\ \"test\"") + ")");
    b.remove();
    return out;
  });
  assert.strictEqual(subj, 'english');
  assert.strictEqual(menuOpen, true, 'event.stopPropagation() still keeps the menu open');
  assert.strictEqual(menuShut, true, 'a click elsewhere still closes it');
  assert.strictEqual(r.afterA, 'all', 'other keys do nothing');
  assert.strictEqual(r.afterEnter, 'done');
  assert.strictEqual(r.prevented, true);
  assert.deepStrictEqual(r.sel, ['7', 7, false]);
  assert.deepStrictEqual(r.quoted, ['it\'s \u2019 "q"', 0, null]);
  assert.deepStrictEqual(page.errors, []);
});

test('the reader never runs code it is given', async () => {
  const page = await openApp();
  const r = await page.evaluate(() => ['alert(1)', "f(1);window.x=1", 'f(this.constructor.constructor("return 1")())', 'f(1)+f(2)', 'new f()', 'f(`x`)', 'f(a)']
    .map(s => { try { _onParse(s); return s + ': read'; } catch (e) { return 'refused'; } }));
  assert.deepStrictEqual(r, ['alert(1): read', 'refused', 'refused', 'refused', 'refused', 'refused', 'refused']);
  const ran = await page.evaluate(() => { window.__ran = 0; const b = document.createElement('button'); b.setAttribute('data-on-click', "eval('window.__ran = 1')"); document.body.appendChild(b);
    let err = null; try { _onRun(b, new MouseEvent('click'), b.getAttribute('data-on-click')); } catch (e) { err = e.message; } b.remove(); return { ran: window.__ran, err }; });
  assert.strictEqual(ran.ran, 0, 'eval is never called');
  assert.match(ran.err, /No handler called eval/);
});
