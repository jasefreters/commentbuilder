// Report Comment Builder — Cloudflare Worker
// Handles: Anthropic API proxy + KV session storage (username:pin tokens)
// Version 2026-11-15: AI only for signed-in accounts with a monthly allowance; sign-in attempt limits.
// Version 2026-11-24 (app v3.18.0): school years. A request may send X-Class-Year (2027 and later). 2026, or no year,
// uses the original key 'session:user:pin', so every class saved before this change stays where it is.
// Later years are stored as 'session:user:pin:YEAR'.
// Version 2026-11-25 (app v3.19.2): sign-in hardening, no change to how classes are stored.
// - Wrong sign-ins are also limited per address across every username (SIGNIN_PER_ADDRESS_ALL).
// - Wrong admin keys are limited per address (ADMIN_TRIES_PER_ADDRESS), on every admin route.
// - The admin account list no longer contains PINs: each account has an id (a fingerprint of its storage key).
//   Delete by that id. The list pages past 1,000 accounts, and student counts come from save metadata.
// Version 2026-11-25c (app v3.20.0): email + password accounts (see ACCOUNTS v2 below), off until ACCOUNTS = "on".
// Version 2026-11-25b (app v3.19.3):
// - The admin list also sends, for each class, its account fingerprint, username, year and the account's AI
//   spending this month, so the app can show one row per teacher.
// - The AI route only takes requests shaped like the app's own (D8): one user message of plain text, the app's
//   own system line or none, an allowed model, and no tools, images, files or extra settings.
// - AI spending is reserved before the request and settled after, so requests sent together can't overspend.
// Version 2026-12-01 (app v3.22.0): admin tools and teacher extras. Nothing already stored changes shape.
// - GET /version says which Worker is running, so the admin panel can tell when this file needs deploying.
// - Each save records the app version and how many comments are done (read from the class itself, so older apps count too).
// - Admin: reset a username + PIN account's PIN (every year moves to the new PIN; the old PIN is told to sign in again),
//   pause and resume an account (sync and AI answer 423 while paused), download and restore a class (the replaced copy
//   is kept 30 days), a notice shown to every teacher, error reports from the app, replies to suggestions, and a log of
//   admin actions.
// Version 2026-12-23: sign-in hardening, no change to how classes are stored.
// - A wrong username + PIN now counts towards the sign-in limits on every route that takes one (AI, saving, deleting
//   and linking an account), not only on loading a class. Before this, those routes could be used to try PINs without limit.
// Version 2026-12-30 (app v3.22.33): everyone who joins during the free launch (PRICES off) is free for life, with no
// trial. A username + PIN made during the launch also gets lifetime when it moves across.
// Version 2026-12-29 (app v3.22.31): account clean-up (D9). Teachers can download everything and delete their own account.
// Unused accounts: a reminder email after 12 months, deletion at 18 (only after a reminder was sent at least 30 days
// earlier). Runs from a Cron Trigger (Cloudflare → Worker → Settings → Triggers, e.g. weekly) only when CLEANUP = "on";
// /admin/housekeeping shows what it would do. Lifetime and paid accounts are never deleted by it.
// Version 2026-12-28: a full refund in Stripe ends the pass it bought (webhook event charge.refunded).
// Version 2026-12-26 (app v3.22.28): Stripe Checkout for semester and year passes, off until every STRIPE_ setting is in.
// Version 2026-12-25 (app v3.22.27): PRICES setting. Off = free launch: no trial clock, no prices; a teacher who joins
// during it gets the 7-day trial from the first time they come back after PRICES goes on.
// Version 2026-12-24b: a username + PIN made after ACCOUNTS = "on" no longer gets lifetime access when it moves across.
// Version 2026-12-24 (app v3.22.26): Sign in with Google, off until ACCOUNTS = "on" and GOOGLE_CLIENT_ID is set.
// - POST /auth/google takes the signed note Google gives the app, checks it, and signs that teacher in or makes their account.
//   New stored key: google:<Google's id for the person> → account id. Accounts gain an optional `google` field. Nothing else changes.

const WORKER_VERSION = '2026-12-24';
const WORKER_FEATURES = ['summary', 'pin-reset', 'pause', 'backup', 'notice', 'errors', 'feedback-replies', 'audit', 'google'];
const ALLOWED_ORIGIN = 'https://jasefreters.github.io';

const CORS = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Base-Version, X-User-Token, X-Class-Year, X-Admin-Key, x-api-key, anthropic-version',
};

function cors(body, status = 200) {
  return new Response(body, {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function validateToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split(':');
  if (parts.length !== 2) return false;
  const [user, pin] = parts;
  if (!user || user.length < 2) return false;
  if (!pin || pin.length < 4) return false;
  if (!/^[a-z0-9_\-]+$/.test(user)) return false;
  return true;
}

// ── School years (added 24 Nov 2026) ───────────────────────────────
const FIRST_CLASS_YEAR = 2026;
// The class year a request asks for: null for 2026 or none (the original key), the year for 2027 and later,
// or false when the header is not a sensible year.
function classYearOf(request) {
  const y = (request.headers.get('X-Class-Year') || '').trim();
  if (!y) return null;
  if (!/^20\d\d$/.test(y)) return false;
  const n = parseInt(y, 10);
  if (n === FIRST_CLASS_YEAR) return null;
  if (n < FIRST_CLASS_YEAR || n > new Date().getUTCFullYear() + 2) return false;
  return n;
}

// ── AI allowance and sign-in limits (added Nov 2026) ───────────────
// Each signed-in account may use about this much AI per calendar month (US dollars of tokens).
const AI_MONTHLY_USD = 2;
// Price per million tokens [input, output]. Only these models are allowed through.
const AI_MODELS = {
  'claude-sonnet-4-6': [3, 15],
  'claude-haiku-4-5': [1, 5],
};
const AI_MAX_TOKENS = 1200;          // most output one request may ask for
const AI_MAX_BODY = 60 * 1024;       // largest request the AI route accepts
// The only system line the app sends (AI_JSON_SYSTEM in the app). A request may send this or no system line.
const AI_APP_SYSTEM = 'You reply with valid JSON only. The first character of your reply must be the opening bracket. Write no words before or after the JSON.';
const AI_ALLOWED_KEYS = ['model', 'max_tokens', 'system', 'messages', 'temperature'];
// What's wrong with an AI request, or '' when it is shaped like one of the app's own
function aiShapeProblem(req) {
  if (!req || typeof req !== 'object' || Array.isArray(req)) return 'Invalid request.';
  const extra = Object.keys(req).filter(k => !AI_ALLOWED_KEYS.includes(k));
  if (extra.length) return 'That request has settings the app does not use: ' + extra.join(', ') + '.';
  if (req.system !== undefined && req.system !== AI_APP_SYSTEM) return 'That system instruction is not one the app uses.';
  if (!Array.isArray(req.messages) || req.messages.length !== 1) return 'The app sends one message at a time.';
  const m = req.messages[0];
  if (!m || m.role !== 'user' || typeof m.content !== 'string' || Object.keys(m).length !== 2) return 'The app sends plain text only.';
  if (!m.content.trim()) return 'Empty request.';
  if (req.temperature !== undefined && !(typeof req.temperature === 'number' && req.temperature >= 0 && req.temperature <= 1)) return 'Invalid temperature.';
  return '';
}
const SIGNIN_PER_ADDRESS = 10;       // wrong username/PIN tries per username from one address, per 15 minutes
const SIGNIN_PER_USERNAME = 60;      // wrong tries per username from anywhere, per hour
const NEW_ACCOUNTS_PER_ADDRESS = 3;  // new accounts one address may create per day
const SIGNIN_PER_ADDRESS_ALL = 30;   // wrong tries from one address across every username, per hour
const ADMIN_TRIES_PER_ADDRESS = 5;   // wrong admin keys from one address, per hour

function aiError(type, message, status) {
  return cors(JSON.stringify({ type: 'error', error: { type, message } }), status);
}

async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

async function bump(KV, key, ttl) {
  const n = parseInt((await KV.get(key)) || '0', 10) + 1;
  await KV.put(key, String(n), { expirationTtl: ttl });
  return n;
}

// True when this username and PIN belong to an account that has saved a class.
// A small marker (named by a fingerprint, never the PIN) saves reading the whole class each time.
async function accountExists(env, token) {
  const mark = 'acct:' + await sha(token);
  if (await env.SESSIONS.get(mark)) return true;
  const val = await env.SESSIONS.get('session:' + token);
  if (!val) return false;
  await env.SESSIONS.put(mark, '1');
  return true;
}

// ── Wrong sign-ins (2026-12-23: one place, used by every route that takes a username + PIN) ──
async function signinKeys(request, token) {
  const username = token.split(':')[0], ip = await sha(request.headers.get('CF-Connecting-IP') || 'unknown');
  return { addr: 'rl:signin:' + username + ':' + ip, user: 'rl:signin:' + username, all: 'rl:signin-all:' + ip };   // all: every username from this address
}
// True when this address has had too many wrong tries. `everywhere` also counts wrong tries from other addresses: used
// when loading a class, but not for saving or AI, so a stranger's wrong tries can't stop a signed-in teacher's work.
async function signinBlocked(KV, k, everywhere) {
  const [a, all, u] = await Promise.all([KV.get(k.addr), KV.get(k.all), everywhere ? KV.get(k.user) : null]);
  return parseInt(a || '0', 10) >= SIGNIN_PER_ADDRESS || parseInt(all || '0', 10) >= SIGNIN_PER_ADDRESS_ALL ||
    parseInt(u || '0', 10) >= SIGNIN_PER_USERNAME;
}
async function wrongSignin(KV, k) { await Promise.all([bump(KV, k.addr, 900), bump(KV, k.user, 3600), bump(KV, k.all, 3600)]); }
const SIGNIN_BLOCKED_MSG = 'Too many attempts. Wait 15 minutes and try again.';

// ── Admin key check (added 25 Nov 2026) ───────────────────────────
// A wrong key counts against the address; after ADMIN_TRIES_PER_ADDRESS in an hour, even the right key is refused
// until the hour is up. Returns null when the key is right, or the Response to send.
function sameText(a, b) {   // compares in the same time whatever matches, so the key can't be guessed letter by letter
  a = String(a || ''); b = String(b || '');
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
async function adminCheck(request, KV, env, reply) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rl = 'rl:admin:' + await sha(ip);
  if (parseInt((await KV.get(rl)) || '0', 10) >= ADMIN_TRIES_PER_ADDRESS) {
    return reply({ error: 'Too many wrong admin keys. Wait an hour and try again.' }, 429);
  }
  const key = request.headers.get('X-Admin-Key');
  if (!env.ADMIN_KEY || !key || !sameText(key, env.ADMIN_KEY)) {
    await bump(KV, rl, 3600);
    return reply({ error: 'Unauthorised' }, 401);
  }
  return null;
}
// Every key with a prefix, past KV's 1,000-a-page limit
async function listAll(KV, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await KV.list({ prefix, cursor });
    keys.push(...page.keys);
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
  return keys;
}
function studentsIn(text) {
  try { return (JSON.parse(text).students || []).length; } catch { return 0; }
}
// ── What a save records about a class (2026-12-01) ──────────────────
// Read from the class itself, so every app version is counted: how many students, the app version that saved it
// (sent from v3.22.0), and how many comments are marked done in the semester that was open.
const APP_VERSION_RE = /^v\d+\.\d+\.\d+$/;
function summaryOf(text, savedAt) {
  let c = null; try { c = typeof text === 'string' ? JSON.parse(text) : text; } catch {}
  const list = (c && Array.isArray(c.students)) ? c.students : [];
  const done = k => list.filter(x => x && x[k]).length;
  const meta = { savedAt: savedAt || new Date().toISOString(), students: list.length };
  if (c && typeof c.appVersion === 'string' && APP_VERSION_RE.test(c.appVersion)) meta.appVersion = c.appVersion;
  if (list.length) meta.progress = { sem: c && c.semester === 2 ? 2 : 1, n: list.length, g: done('published'), e: done('engPublished'), m: done('mathPublished') };
  return meta;
}
// The summary for a stored class: from its metadata, or read once for saves made before 2026-12-01
async function summaryFor(KV, k) {
  const meta = k.metadata || {};
  if (meta.progress || meta.students === 0) return meta;
  const val = await KV.get(k.name);   // never written back: a teacher's save could land in between
  if (val == null) return meta;
  const s = summaryOf(val, meta.savedAt);
  return { ...meta, students: typeof meta.students === 'number' ? meta.students : s.students, progress: s.progress, appVersion: meta.appVersion || s.appVersion };
}
// One small record per username + PIN account (named by its fingerprint): { paused } and/or { pinReset }.
// Read once for each sync and AI request, so a pause or a PIN reset takes effect straight away.
async function flagsOf(KV, acct) { try { return (await KV.get('flag:' + acct, 'json')) || {}; } catch { return {}; } }
async function setFlags(KV, acct, f) {
  const keep = {}; if (f.paused) keep.paused = f.paused; if (f.pinReset) keep.pinReset = f.pinReset;
  if (!Object.keys(keep).length) return KV.delete('flag:' + acct);
  return KV.put('flag:' + acct, JSON.stringify(keep), keep.pinReset && !keep.paused ? { expirationTtl: 180 * 86400 } : {});
}
const PAUSED_MSG = 'Your account is paused by your school admin. Your work is still saved on this device.';
const PIN_RESET_MSG = 'Your PIN was changed by your school admin. Sign in with the new PIN they gave you.';
// A record of what was done in the admin panel, kept a year
async function audit(KV, action, who, detail) {
  const at = new Date().toISOString();
  await KV.put('audit:' + at + '-' + Math.random().toString(36).slice(2, 8), JSON.stringify({ at, action, who: String(who || '').slice(0, 120), detail: String(detail || '').slice(0, 300) }), { expirationTtl: 365 * 86400 });
}
// A class to restore: the stored class itself, or the app's backup file (Settings › Backup). Returns the class, or null.
function restorableClass(text) {
  let b; try { b = JSON.parse(text); } catch { return null; }
  if (!b || typeof b !== 'object' || !Array.isArray(b.students)) return null;
  const c = (b.version === 1 && b.exportedAt)   // the backup file: keep the parts a class holds
    ? { students: b.students, currentIdx: 0, totalStudents: b.students.length, semester: b.semester === 2 ? 2 : 1, styleMemory: b.styleMemory || null, myBank: b.myBank || {}, settings: b.settings || {}, appVersion: b.appVersion }
    : b;
  c.savedAt = new Date().toISOString();   // newer than any device's copy, so each device takes it in on its next sync
  c.device = 'Restored by your admin';
  return c;
}

// Replace a reservation with the real cost, reading the latest total so other requests' reservations stay counted
async function settle(KV, key, reserve, cost) {
  const now = parseInt((await KV.get(key)) || '0', 10);
  await KV.put(key, String(Math.max(0, now - reserve + cost)), { expirationTtl: 62 * 86400 });
}

function monthKey() { return new Date().toISOString().slice(0, 7); }
function nextMonthStart() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
}

// ══ ACCOUNTS v2 (added 25 Nov 2026, app v3.20.0): email + password, sessions, classes by account, access ══
// Plan: claude/account-redesign-plan.md (Reports project). Everything here is OFF until the Worker has the
// setting ACCOUNTS = "on". Until then /auth/config says so, every other route below answers 404, and the
// username + PIN routes above work exactly as before.
//
// Settings (Cloudflare → Worker → Settings → Variables):
//   ACCOUNTS        "on" to switch these routes on
//   ENFORCE_ACCESS  "on" from launch day: saving, the bank and AI need an active trial or pass
//   RESEND_API_KEY  (secret) sends sign-up codes and reset links; without it sign-up says email isn't set up
//   EMAIL_FROM      e.g. "Complete Comments <hello@completecomments.com.au>"
//   APP_URL         the app's address, for reset links
//   GOOGLE_CLIENT_ID  the app's client ID from Google Cloud (ends .apps.googleusercontent.com). Not a secret. Without it
//                   the app shows no Google button. The matching client secret is not needed anywhere.
//   LEGACY_UNTIL    last day of username + PIN sign-in, default 2027-03-31
//   PRICES          "on" when charging starts. Off = free launch: no prices, trial or pass messages, and everyone who
//                   joins (or makes a username + PIN) while it is off is free for life. Plan: claude/pricing-launch-plan.md
//   GST             "registered" to show "GST included" beside prices (only if registered for GST)
//   ABN             shown in the site footer once PRICES is on
//   CLEANUP         "on" lets the weekly Cron Trigger send unused-account reminders and delete accounts unused 18 months
//   STRIPE_SECRET_KEY      (secret) sk_test_… or sk_live_…   ┐ payments are on only when PRICES is on and all four
//   STRIPE_WEBHOOK_SECRET  (secret) whsec_… from the webhook  │ are set. Until then "Choose a pass" offers codes only.
//   STRIPE_PRICE_SEMESTER  price_… for the A$29 Semester pass │ Webhook: https://<this worker>/pay/webhook,
//   STRIPE_PRICE_YEAR      price_… for the A$49 Year pass     ┘ events checkout.session.completed and charge.refunded

// Password scrambling rounds. Kept low so sign-in fits the free plan's 10 ms of computer time a request.
// Raise this (to 100,000, the most Workers allows) once on Workers Paid: each password records its own rounds,
// and is re-scrambled with the new number the next time that teacher signs in.
const PW_ROUNDS = 2000;
const PW_MIN = 8, PW_MAX = 200;
const SESSION_DAYS = 60;
const TRIAL_DAYS = 7;
const DAY_MS = 86400000;
const TERMS_DEFAULT = { 2026: { t2: '2026-07-03', t4: '2026-12-17' }, 2027: { t2: '2027-07-02', t4: '2027-12-17' } };
// A short list of the passwords people pick most; the rest of the rule is just the length.
const COMMON_PW = new Set(('password password1 password12 password123 passw0rd 12345678 123456789 1234567890 11111111 ' +
  '00000000 87654321 qwertyui qwertyuiop qwerty123 iloveyou abc12345 abcd1234 letmein1 welcome1 welcome123 ' +
  'football baseball sunshine princess superman starwars trustno1 whatever 1q2w3e4r 1qaz2wsx zaq12wsx ' +
  'aaaaaaaa asdfghjk asdf1234 monkey123 dragon12 master12 teacher1 teacher123 school123 student1 ' +
  'reportready completecomments complete123 report123 changeme').split(' '));

const enc = new TextEncoder();
function b64(bytes) { let s = ''; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b); return btoa(s); }
function unb64(str) { return Uint8Array.from(atob(str), c => c.charCodeAt(0)); }
function randomHex(n) { return [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join(''); }
function normEmail(e) { return String(e || '').trim().toLowerCase(); }
function okEmail(e) { return e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function pwProblem(pw) {
  if (typeof pw !== 'string' || pw.length < PW_MIN) return 'Your password needs at least ' + PW_MIN + ' characters.';
  if (pw.length > PW_MAX) return 'That password is too long.';
  if (COMMON_PW.has(pw.toLowerCase())) return 'That password is too easy to guess. Choose another.';
  return '';
}
async function pwHash(pw, saltB64, rounds) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: rounds }, key, 256);
  return b64(bits);
}
async function pwMake(pw) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, rounds: PW_ROUNDS, hash: await pwHash(pw, salt, PW_ROUNDS) };
}
async function pwCheck(pw, rec) { return !!rec && sameText(await pwHash(pw, rec.salt, rec.rounds), rec.hash); }

// ── access: the same rules as the app's launch preview (lpStatus, lpGrant, lpSemesterEnd, lpRedeem) ──
function endOfDay(iso) { const d = Date.parse(iso + 'T23:59:59+10:00'); return isNaN(d) ? null : d; }   // Sydney (AEST)
function semesterEnd(now, terms) {
  const ends = [];
  Object.keys(terms).forEach(y => ['t2', 't4'].forEach(k => { const e = terms[y] && terms[y][k] && endOfDay(terms[y][k]); if (e) ends.push(e); }));
  return ends.sort((a, b) => a - b).find(e => e > now) || null;
}
function accessOf(user, now) {
  if (!user) return { state: 'none' };
  if (user.launch) return { state: 'free', plan: 'free' };   // joined during the free launch: free for life, shown as free until PRICES
  if (user.plan === 'lifetime') return { state: 'paid', plan: 'lifetime' };
  if (user.until && user.until > now) {
    return user.plan === 'trial'
      ? { state: 'trial', plan: 'trial', until: user.until, daysLeft: Math.max(1, Math.ceil((user.until - now) / DAY_MS)) }
      : { state: 'paid', plan: user.plan, until: user.until };
  }
  return { state: 'ended', plan: user.plan || 'trial', until: user.until || null };
}
function grant(user, kind, days, now, terms) {
  if (user.plan === 'lifetime') return { ok: true, user };
  if (kind === 'lifetime') return { ok: true, user: { ...user, plan: 'lifetime', until: null, launch: undefined } };
  if (user.launch) user = { ...user, launch: undefined, until: null };
  const from = Math.max(now, user.until || 0);
  let until;
  if (kind === 'semester') { until = semesterEnd(now, terms); if (!until) return { ok: false, msg: 'Term dates for that semester are not set yet.' }; }
  else if (kind === 'year') until = from + 365 * DAY_MS;
  else until = from + Math.max(1, days | 0) * DAY_MS;
  if (user.until && user.until > until) until = user.until;
  const paidNow = accessOf(user, now).state === 'paid';
  return { ok: true, user: { ...user, plan: kind === 'trial' ? (paidNow ? user.plan : 'trial') : kind, until } };
}
// ── payments (Stripe Checkout). Card details only ever go to Stripe's own page. ──
function payOn(env) { return env.PRICES === 'on' && !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRICE_SEMESTER && env.STRIPE_PRICE_YEAR); }
const appUrl = env => env.APP_URL || 'https://jasefreters.github.io/commentbuilder/report-comment-builder.html';
async function stripeSession(env, user, kind) {
  const f = new URLSearchParams({
    mode: 'payment', 'line_items[0][price]': kind === 'year' ? env.STRIPE_PRICE_YEAR : env.STRIPE_PRICE_SEMESTER, 'line_items[0][quantity]': '1',
    client_reference_id: user.id, customer_email: user.email, 'metadata[uid]': user.id, 'metadata[kind]': kind,
    'payment_intent_data[metadata][uid]': user.id, 'payment_intent_data[metadata][kind]': kind,
    success_url: appUrl(env) + '?paid=1', cancel_url: appUrl(env) + '?paid=0',
  });
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body: f.toString(),
  });
  const j = await r.json().catch(() => ({}));
  return r.ok && j.url ? j.url : null;
}
// Stripe-Signature: t=<seconds>,v1=<hex HMAC-SHA256 of "t.body">. Refuses anything over 5 minutes old.
async function stripeSigned(secret, header, raw, nowSec) {
  const parts = {}; String(header || '').split(',').forEach(p => { const i = p.indexOf('='); if (i > 0) (parts[p.slice(0, i)] = parts[p.slice(0, i)] || []).push(p.slice(i + 1)); });
  const t = parseInt((parts.t || [])[0], 10);
  if (!t || Math.abs(nowSec - t) > 300 || !parts.v1) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(t + '.' + raw)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return parts.v1.some(v => sameText(v, mac));
}
async function stripeWebhook(request, env, reply) {
  const KV = env.SESSIONS;
  if (!env.STRIPE_WEBHOOK_SECRET) return reply({ error: 'Not found' }, 404);
  const raw = await request.text();
  if (raw.length > 512 * 1024) return reply({ error: 'Too large' }, 413);
  if (!(await stripeSigned(env.STRIPE_WEBHOOK_SECRET, request.headers.get('Stripe-Signature'), raw, Math.floor(Date.now() / 1000)))) return reply({ error: 'Bad signature' }, 400);
  let ev; try { ev = JSON.parse(raw); } catch { return reply({ error: 'Invalid JSON' }, 400); }
  const o = ev && ev.data && ev.data.object;
  if (ev.type === 'charge.refunded' && o) return stripeRefund(KV, o, reply);
  if (ev.type !== 'checkout.session.completed' || !o || o.payment_status !== 'paid') return reply({ received: true });
  const doneKey = 'paid:' + o.id;
  if (await KV.get(doneKey)) return reply({ received: true, repeat: true });   // Stripe can send the same event twice
  const uid = (o.metadata && o.metadata.uid) || o.client_reference_id, kind = o.metadata && o.metadata.kind;
  const user = await getUser(KV, uid);
  const rec = { uid, kind, amount: o.amount_total, currency: o.currency, email: (o.customer_details && o.customer_details.email) || '', at: Date.now() };
  if (!user || !['semester', 'year'].includes(kind)) {
    await KV.put(doneKey, JSON.stringify({ ...rec, problem: 'no account or pass type' }));
    await audit(KV, 'payment needs attention', 'stripe', o.id + ' ' + (uid || '') + ' ' + (kind || ''));
    return reply({ received: true });
  }
  const g = grant(user, kind, 0, Date.now(), await termsOf(KV));
  if (!g.ok) {
    await KV.put(doneKey, JSON.stringify({ ...rec, problem: g.msg }));
    await audit(KV, 'payment needs attention', 'stripe', o.id + ' ' + user.email + ': ' + g.msg);
    return reply({ received: true });
  }
  await putUser(KV, g.user);
  // how much time this payment added, so a full refund can take exactly that away (even after a later purchase)
  const added = g.user.until && g.user.until > Math.max(user.until || 0, Date.now()) ? g.user.until - Math.max(user.until || 0, Date.now()) : 0;
  await KV.put(doneKey, JSON.stringify({ ...rec, until: g.user.until, added, prevPlan: user.plan || null }));
  if (o.payment_intent) await KV.put('pi:' + o.payment_intent, o.id);
  await audit(KV, 'pass paid', user.email, kind + ' ' + ((o.amount_total || 0) / 100).toFixed(2) + ' ' + String(o.currency || '').toUpperCase());
  return reply({ received: true });
}

// A full refund (Jason refunds in the Stripe dashboard) ends the pass that payment bought: the time it added is taken off.
// Partial refunds change nothing. Each payment is refunded once.
async function stripeRefund(KV, ch, reply) {
  if (!ch.refunded || !ch.payment_intent) return reply({ received: true });
  const sid = await KV.get('pi:' + ch.payment_intent);
  const rec = sid && await KV.get('paid:' + sid, 'json');
  if (!rec || rec.refunded) return reply({ received: true, repeat: !!(rec && rec.refunded) });
  const user = await getUser(KV, rec.uid);
  if (user && user.plan !== 'lifetime' && rec.added) {
    user.until = Math.max(0, (user.until || 0) - rec.added);
    // nothing bought since: back to the plan it was before (the trial's own end date, or an earlier pass)
    if (user.until <= rec.until - rec.added && rec.prevPlan && ['trial', 'semester', 'year'].includes(rec.prevPlan)) user.plan = rec.prevPlan;
    await putUser(KV, user);
  }
  await KV.put('paid:' + sid, JSON.stringify({ ...rec, refunded: Date.now() }));
  await audit(KV, 'pass refunded', user ? user.email : rec.uid, rec.kind);
  return reply({ received: true });
}

// A new account's plan: the 7-day trial, or (free launch, PRICES off) free for life
function newPlan(env, now, hadTrial) {
  if (env.PRICES !== 'on') return { plan: 'lifetime', until: null, launch: 'yes' };
  return { plan: 'trial', until: hadTrial ? now - 1 : now + TRIAL_DAYS * DAY_MS };
}
function codeNorm(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
async function termsOf(KV) { return { ...TERMS_DEFAULT, ...((await KV.get('config:terms', 'json')) || {}) }; }

// ── storage helpers ──
async function getUser(KV, id) { return id ? KV.get('user:' + id, 'json') : null; }
async function putUser(KV, u) { await KV.put('user:' + u.id, JSON.stringify(u)); }
async function newSession(KV, user, device) {
  const token = randomHex(32);
  await KV.put('sess:' + await sha(token), JSON.stringify({ uid: user.id, at: Date.now(), seen: Date.now(), device: String(device || '').slice(0, 80) }),
    { expirationTtl: SESSION_DAYS * 86400 });
  return token;
}
// The signed-in account for a request (Authorization: Bearer <token>), or null. Keeps a used session alive for
// another 60 days, writing at most once a day.
async function sessionUser(KV, request, env, at) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get('Authorization') || '');
  if (!m) return null;
  const key = 'sess:' + await sha(m[1]);
  const s = await KV.get(key, 'json');
  if (!s) return null;
  const user = await getUser(KV, s.uid);
  if (!user || (user.authEpoch && s.at < user.authEpoch)) return null;   // a password reset ends older sessions
  // Joined during the free launch: free for life. Once PRICES is on, the account simply shows as Lifetime.
  if (user.launch && env && env.PRICES === 'on') {
    Object.assign(user, { launch: undefined, plan: 'lifetime', until: null });
    await putUser(KV, user);
  }
  if (Date.now() - (s.seen || 0) > DAY_MS) {
    s.seen = Date.now();
    await KV.put(key, JSON.stringify(s), { expirationTtl: SESSION_DAYS * 86400 });
    user.lastSeen = s.seen; delete user.reminded; await putUser(KV, user);
  }
  return { user, sessKey: key };
}
const YEAR_OK = y => /^20\d\d$/.test(String(y)) && +y >= FIRST_CLASS_YEAR && +y <= new Date().getUTCFullYear() + 2;

// Copy every year's class from a username + PIN account to an email account, then switch the PIN off.
// The old copies stay 30 days as a backup that the PIN can no longer open.
async function moveLegacy(KV, legacyToken, user) {
  const keys = (await listAll(KV, 'session:' + legacyToken)).filter(k => k.name === 'session:' + legacyToken || k.name.startsWith('session:' + legacyToken + ':'));
  let moved = 0;
  for (const k of keys) {
    const rest = k.name.slice(('session:' + legacyToken).length);
    const year = rest ? parseInt(rest.slice(1), 10) : FIRST_CLASS_YEAR;
    if (!YEAR_OK(year)) continue;
    const val = await KV.get(k.name);
    if (val == null) continue;
    const dest = 'class:' + user.id + ':' + year;
    if (!(await KV.get(dest))) {   // never overwrite a class the new account already has
      await KV.put(dest, val, { metadata: { ...summaryOf(val, (k.metadata && k.metadata.savedAt) || new Date().toISOString()), version: 1 } });
    }
    if ((await KV.get(dest)) == null) throw new Error('copy failed');
    await KV.put(k.name, val, { expirationTtl: 30 * 86400, metadata: { ...(k.metadata || {}), movedTo: user.id } });
    moved++;
  }
  await KV.put('moved:' + await sha(legacyToken), user.id);
  await KV.delete('acct:' + await sha(legacyToken));
  return moved;
}

// ── Sign in with Google (2026-12-24) ──
// Google hands the app a signed note (an ID token). Checked here as Google asks: its signature against Google's public
// keys, that it was made for this app, by Google, and hasn't expired. A note older than 10 minutes is refused too.
let googleKeys = null, googleKeysAt = 0;
async function googleKey(kid) {
  const find = () => (googleKeys || []).find(k => k.kid === kid);
  // Kept for an hour. An unknown key means Google has changed them, so look again, but not more than once a minute.
  const age = Date.now() - googleKeysAt;
  if (age > 3600000 || (!find() && age > 60000)) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    if (!r.ok) throw new Error('Google keys ' + r.status);
    googleKeys = (await r.json()).keys; googleKeysAt = Date.now();
  }
  return find();
}
const unb64url = s => unb64(s.replace(/-/g, '+').replace(/_/g, '/'));
// The person in the note, or null if the note isn't good. Throws if Google's keys can't be fetched.
async function googlePerson(idToken, clientId) {
  let head, claims, sig, signed;
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3 || idToken.length > 8192) return null;
    head = JSON.parse(new TextDecoder().decode(unb64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(unb64url(parts[1])));
    sig = unb64url(parts[2]); signed = enc.encode(parts[0] + '.' + parts[1]);
  } catch { return null; }
  if (!head || !claims || head.alg !== 'RS256') return null;
  const now = Date.now() / 1000;
  if (claims.aud !== clientId || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) return null;
  if (!(claims.exp > now) || !(claims.iat > now - 600) || !(claims.iat < now + 300)) return null;
  if (typeof claims.sub !== 'string' || !/^\d{1,64}$/.test(claims.sub)) return null;
  const jwk = await googleKey(head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, signed))) return null;
  const email = normEmail(claims.email);
  // Google only vouches for who owns an address today when it runs the mailbox: Gmail, or a school or work Google account (hd)
  const owns = claims.email_verified === true && okEmail(email) && (email.endsWith('@gmail.com') || !!claims.hd);
  return { sub: claims.sub, email, owns };
}

// Delete an email or Google account and everything stored under it. Its sessions stop working because the account is gone.
// trialused stays (one trial per email, ever); payment records stay (tax records).
async function deleteAccount(KV, user, why, by) {
  for (const k of await listAll(KV, 'class:' + user.id + ':')) await KV.delete(k.name);
  for (const k of await listAll(KV, 'ai:' + user.id + ':')) await KV.delete(k.name);
  if (user.email) await KV.delete('email:' + user.email);
  if (user.google) await KV.delete('google:' + user.google);
  await KV.delete('user:' + user.id);
  await audit(KV, why, by || user.email, '');
}
// Unused accounts (decision 25 Nov): reminder at 12 months, delete at 18. Never deletes without a reminder sent at least
// 30 days before, so nothing is deleted while email isn't set up. Lifetime and paid accounts are kept (paid: until 6 months
// after the pass ends). act=false only reports.
const MONTH_MS = 30.44 * DAY_MS;
async function housekeeping(env, now, act) {
  const KV = env.SESSIONS, out = { reminded: [], deleted: [], kept: 0 };
  for (const k of await listAll(KV, 'user:')) {
    const u = await KV.get(k.name, 'json');
    if (!u) continue;
    const last = u.lastSeen || u.created || now;
    const paidUntil = ['semester', 'year'].includes(u.plan) && u.until ? u.until + 6 * MONTH_MS : 0;
    if (u.plan === 'lifetime' || paidUntil > now || now - last < 12 * MONTH_MS) { out.kept++; continue; }
    if (now - last >= 18 * MONTH_MS && u.reminded && now - u.reminded >= 30 * DAY_MS) {
      out.deleted.push(u.email);
      if (act) await deleteAccount(KV, u, 'deleted (unused 18 months)', 'housekeeping');
      continue;
    }
    if (!u.reminded) {
      out.reminded.push(u.email);
      if (act) {
        const by = new Date(Math.max(last + 18 * MONTH_MS, now + 31 * DAY_MS)).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Sydney' });
        const sent = await sendEmail(env, u.email, 'Your Complete Comments account',
          'Hi,\n\nYou haven\'t used your Complete Comments account for a year. To keep it and your saved classes, sign in before ' + by + '.\n\n'
          + 'If you don\'t need it any more, you don\'t have to do anything: the account and everything in it will be deleted after that date.\n\n'
          + (env.APP_URL || 'https://jasefreters.github.io/commentbuilder/report-comment-builder.html') + '\n\nComplete Comments');
        if (sent) { u.reminded = now; await putUser(KV, u); } else out.reminded.pop();
      }
    } else out.kept++;
  }
  return out;
}

async function sendEmail(env, to, subject, text) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
    });
    return r.ok;
  } catch { return false; }
}
async function sendReset(env, KV, user) {
  const token = randomHex(32);
  await KV.put('reset:' + await sha(token), user.id, { expirationTtl: 3600 });
  const link = (env.APP_URL || 'https://jasefreters.github.io/commentbuilder/report-comment-builder.html') + '?reset=' + token;
  return sendEmail(env, user.email, 'Reset your Complete Comments password',
    'Hi,\n\nSomeone asked to reset the password for your Complete Comments account. To choose a new one, open this link within the next hour:\n\n' +
    link + '\n\nIf you didn\'t ask for this, you can ignore this email. Your password hasn\'t changed.\n\nComplete Comments');
}

// Answers an /auth, /me, /class, /codes or /admin/(users|codes|terms) request, or returns null for other paths.
async function accountsRoute(request, env, path, reply) {
  const KV = env.SESSIONS;
  const on = env.ACCOUNTS === 'on';
  if (path === '/auth/config') return reply({ accounts: on, email: !!(env.RESEND_API_KEY && env.EMAIL_FROM), enforce: env.ENFORCE_ACCESS === 'on', trialDays: TRIAL_DAYS, prices: env.PRICES === 'on', legacyUntil: env.LEGACY_UNTIL || '2027-03-31', gst: env.PRICES === 'on' && env.GST === 'registered', abn: (env.PRICES === 'on' && env.ABN) || '', payments: payOn(env), google: (on && env.GOOGLE_CLIENT_ID) || '' });
  const mine = /^\/(auth|me|class|codes|pay|account)(\/|$)/.test(path) || /^\/admin\/(users|codes|terms|housekeeping|payments)(\/|$)/.test(path);
  if (!mine) return null;
  if (!on) return reply({ error: 'Not found' }, 404);
  if (path === '/pay/webhook' && request.method === 'POST') return stripeWebhook(request, env, reply);
  const now = Date.now();
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipKey = await sha(ip);
  const body = async () => { try { return await request.json(); } catch { return {}; } };
  const limited = async (key, max, ttl) => {
    if (parseInt((await KV.get(key)) || '0', 10) >= max) return true;
    await bump(KV, key, ttl); return false;
  };

  // ── sign-up: email + password (+ an old username + PIN to bring across) → 6-digit code by email ──
  if (path === '/auth/signup' && request.method === 'POST') {
    const b = await body();
    const email = normEmail(b.email);
    if (!okEmail(email)) return reply({ error: 'Enter your email address.' }, 400);
    const bad = pwProblem(b.password); if (bad) return reply({ error: bad }, 400);
    if (await KV.get('email:' + email)) return reply({ error: 'That email already has an account. Sign in instead.' }, 409);
    if (await limited('rl:signup:' + ipKey, 10, 3600)) return reply({ error: 'Too many sign-ups from this connection. Try again in an hour.' }, 429);
    let legacy = null;
    const lt = (request.headers.get('X-User-Token') || '').trim().toLowerCase();
    if (lt) {
      if (!validateToken(lt) || !(await accountExists(env, lt))) return reply({ error: 'That username and PIN don\'t match an account.' }, 400);
      legacy = lt;
    }
    if (!(env.RESEND_API_KEY && env.EMAIL_FROM)) return reply({ error: 'Email isn\'t set up yet, so new accounts can\'t be made. Try again soon.' }, 503);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
    await KV.put('verify:' + email, JSON.stringify({ code: await sha(email + ':' + code), tries: 0, pw: await pwMake(b.password), legacy }), { expirationTtl: 900 });
    const sent = await sendEmail(env, email, 'Your Complete Comments code: ' + code,
      'Hi,\n\nYour code to finish making your Complete Comments account is:\n\n' + code + '\n\nIt works for 15 minutes. If you didn\'t ask for this, you can ignore this email.\n\nComplete Comments');
    if (!sent) return reply({ error: 'The email couldn\'t be sent. Check the address and try again.' }, 502);
    return reply({ ok: true, sent: true });
  }

  // ── verify the 6-digit code → account made, trial started (or lifetime, for a teacher brought across) ──
  if (path === '/auth/verify' && request.method === 'POST') {
    const b = await body();
    const email = normEmail(b.email);
    const v = await KV.get('verify:' + email, 'json');
    if (!v) return reply({ error: 'That code has expired. Ask for a new one.' }, 400);
    if (v.tries >= 5) { await KV.delete('verify:' + email); return reply({ error: 'Too many wrong codes. Ask for a new one.' }, 429); }
    if (!sameText(await sha(email + ':' + String(b.code || '').trim()), v.code)) {
      v.tries++; await KV.put('verify:' + email, JSON.stringify(v), { expirationTtl: 900 });
      return reply({ error: 'That code isn\'t right.' }, 400);
    }
    if (await KV.get('email:' + email)) { await KV.delete('verify:' + email); return reply({ error: 'That email already has an account. Sign in instead.' }, 409); }
    const trialKey = 'trialused:' + await sha(email);
    const hadTrial = !!(await KV.get(trialKey));
    let user = { id: randomHex(16), email, verified: true, pw: v.pw, created: now, lastSeen: now, ...newPlan(env, now, hadTrial) };
    await KV.put('email:' + email, user.id);
    if (!hadTrial) await KV.put(trialKey, '1');
    if (v.legacy) {
      user = { ...user, legacy: v.legacy.split(':')[0] };
      if (!(await KV.get('late:' + await sha(v.legacy)))) user = { ...user, plan: 'lifetime', until: null };
      await putUser(KV, user);
      await moveLegacy(KV, v.legacy, user);
    } else await putUser(KV, user);
    await KV.delete('verify:' + email);
    return reply({ ok: true, token: await newSession(KV, user, b.device), access: accessOf(user, now), hadTrial });
  }

  // ── sign in ──
  if (path === '/auth/signin' && request.method === 'POST') {
    const b = await body();
    const email = normEmail(b.email);
    const rlE = 'rl:pw:' + await sha(email), rlA = 'rl:pw-all:' + ipKey;
    const [e, a] = await Promise.all([KV.get(rlE), KV.get(rlA)]);
    if (parseInt(e || '0', 10) >= 10 || parseInt(a || '0', 10) >= 30) return reply({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429);
    const id = await KV.get('email:' + email);
    let user = id ? await getUser(KV, id) : null;
    if (!user || !(await pwCheck(String(b.password || ''), user.pw))) {
      await Promise.all([bump(KV, rlE, 900), bump(KV, rlA, 3600)]);
      return reply({ error: 'That email and password don\'t match.' }, 401);
    }
    if (user.pw.rounds < PW_ROUNDS) user.pw = await pwMake(String(b.password));   // stronger scrambling, now it's allowed
    user.lastSeen = now; await putUser(KV, user);
    return reply({ ok: true, token: await newSession(KV, user, b.device), access: accessOf(user, now) });
  }

  // ── sign in with Google: the same account by Google id, then by email; otherwise a new account and its trial ──
  if (path === '/auth/google' && request.method === 'POST') {
    if (!env.GOOGLE_CLIENT_ID) return reply({ error: 'Sign in with Google isn\'t set up. Use your email and password.' }, 503);
    const b = await body();
    const rl = 'rl:google:' + ipKey;
    if (parseInt((await KV.get(rl)) || '0', 10) >= 30) return reply({ error: 'Too many attempts. Wait an hour and try again.' }, 429);
    let g;
    try { g = await googlePerson(b.credential, env.GOOGLE_CLIENT_ID); }
    catch { return reply({ error: 'Google couldn\'t be reached. Try again, or use your email and password.' }, 502); }
    if (!g) { await bump(KV, rl, 3600); return reply({ error: 'Google sign-in didn\'t work. Try again.' }, 401); }
    const gKey = 'google:' + g.sub;
    let user = await getUser(KV, await KV.get(gKey));
    let isNew = false, hadTrial = false;
    if (!user) {
      if (!g.owns) return reply({ error: 'Google can\'t confirm that email address is yours. Use your email and a password instead.' }, 403);
      user = await getUser(KV, await KV.get('email:' + g.email));
      // A school can give an old address to someone new. A different Google account never opens the first one's classes.
      if (user && user.google && user.google !== g.sub) return reply({ error: 'That email\'s account belongs to a different Google account. Sign in with your email and password.' }, 409);
      if (!user) {
        isNew = true;
        const trialKey = 'trialused:' + await sha(g.email);
        hadTrial = !!(await KV.get(trialKey));
        user = { id: randomHex(16), email: g.email, verified: true, pw: null, created: now, ...newPlan(env, now, hadTrial) };
        await KV.put('email:' + g.email, user.id);
        if (!hadTrial) await KV.put(trialKey, '1');
      }
      user.google = g.sub;
      await KV.put(gKey, user.id);
    }
    user.lastSeen = now; await putUser(KV, user);
    return reply({ ok: true, token: await newSession(KV, user, b.device), email: user.email, access: accessOf(user, now), isNew, hadTrial });
  }

  if (path === '/auth/forgot' && request.method === 'POST') {
    const b = await body();
    const email = normEmail(b.email);
    if (await limited('rl:forgot:' + await sha(email), 3, 3600)) return reply({ ok: true });
    const id = await KV.get('email:' + email);
    const user = id ? await getUser(KV, id) : null;
    if (user) await sendReset(env, KV, user);
    return reply({ ok: true });   // the same answer either way, so it can't be used to find out who has an account
  }

  if (path === '/auth/reset' && request.method === 'POST') {
    const b = await body();
    const key = 'reset:' + await sha(String(b.token || ''));
    const id = await KV.get(key);
    const user = id ? await getUser(KV, id) : null;
    if (!user) return reply({ error: 'That link has expired. Ask for a new one.' }, 400);
    const bad = pwProblem(b.password); if (bad) return reply({ error: bad }, 400);
    user.pw = await pwMake(b.password);
    user.authEpoch = now;   // signs out every other device
    await putUser(KV, user);
    await KV.delete(key);
    await KV.delete('rl:pw:' + await sha(user.email));
    return reply({ ok: true, token: await newSession(KV, { ...user }, b.device) });
  }

  // ── everything below needs a signed-in account ──
  if (/^\/admin\//.test(path)) {
    const denied = await adminCheck(request, KV, env, reply);
    if (denied) return denied;
    return adminAccountsRoute(request, env, path, reply, now);
  }
  const who = await sessionUser(KV, request, env, now);
  if (!who) return reply({ error: 'Sign in again.', signin: true }, 401);
  let user = who.user;

  // ── buy a pass: a Stripe Checkout page for this account ──
  if (path === '/pay/checkout' && request.method === 'POST') {
    if (!payOn(env)) return reply({ error: 'Payments open soon. For now, ask for a code and enter it under Account.' }, 503);
    const kind = (await body()).kind;
    if (!['semester', 'year'].includes(kind)) return reply({ error: 'Choose a semester or year pass.' }, 400);
    if (user.plan === 'lifetime') return reply({ error: 'You already have lifetime access.' }, 400);
    if (kind === 'semester' && !semesterEnd(now, await termsOf(KV))) return reply({ error: 'Term dates for that semester are not set yet. Choose the year pass, or try again soon.' }, 400);
    if (await limited('rl:pay:' + user.id, 10, 3600)) return reply({ error: 'Too many tries. Wait an hour.' }, 429);
    let url = null;
    try { url = await stripeSession(env, user, kind); } catch { url = null; }
    if (!url) return reply({ error: 'The payment page couldn\'t be opened. Try again in a minute.' }, 502);
    return reply({ ok: true, url });
  }

  // ── D9: download everything, or delete my account ──
  if (path === '/account/export' && request.method === 'GET') {
    const classes = {};
    for (const k of await listAll(KV, 'class:' + user.id + ':')) { const v = await KV.get(k.name, 'json'); if (v) classes[k.name.split(':')[2]] = v; }
    const payments = [];
    // payment records are kept by Stripe session id; only this account's
    for (const k of await listAll(KV, 'paid:')) { const p = await KV.get(k.name, 'json'); if (p && p.uid === user.id) payments.push({ pass: p.kind, amount: p.amount, currency: p.currency, at: p.at }); }
    const { pw, ...safe } = user;
    return reply({ exported: new Date(now).toISOString(), account: { ...safe, google: !!user.google }, access: accessOf(user, now), classes, payments });
  }
  if (path === '/account/delete' && request.method === 'POST') {
    const b = await body();
    if (String(b.email || '').trim().toLowerCase() !== String(user.email || '').toLowerCase()) return reply({ error: 'Type the email address on your account to confirm.' }, 400);
    await deleteAccount(KV, user, 'deleted by the teacher', user.email);
    return reply({ ok: true });
  }

  if (path === '/auth/signout' && request.method === 'POST') { await KV.delete(who.sessKey); return reply({ ok: true }); }

  if (path === '/me' && request.method === 'GET') {
    return reply({ email: user.email, created: user.created, legacy: user.legacy || null, access: accessOf(user, now), enforce: env.ENFORCE_ACCESS === 'on', paused: !!user.paused });
  }

  // a signed-in teacher brings an old username + PIN account across (if they made the email account first)
  if (path === '/auth/link' && request.method === 'POST') {
    const lt = (request.headers.get('X-User-Token') || '').trim().toLowerCase();
    if (!validateToken(lt)) return reply({ error: 'That username and PIN don\'t match an account.' }, 400);
    const tries = await signinKeys(request, lt);
    if (await signinBlocked(KV, tries, true)) return reply({ error: SIGNIN_BLOCKED_MSG }, 429);
    if (!(await accountExists(env, lt))) {
      await wrongSignin(KV, tries);
      return reply({ error: 'That username and PIN don\'t match an account.' }, 400);
    }
    const moved = await moveLegacy(KV, lt, user);
    user = { ...user, legacy: lt.split(':')[0] };
    if (!(await KV.get('late:' + await sha(lt)))) user = { ...user, plan: 'lifetime', until: null };
    await putUser(KV, user);
    return reply({ ok: true, moved, access: accessOf(user, now) });
  }

  if (path === '/codes/redeem' && request.method === 'POST') {
    const b = await body();
    if (await limited('rl:code:' + user.id, 10, 3600)) return reply({ error: 'Too many tries. Wait an hour.' }, 429);
    const code = codeNorm(b.code);
    const c = code && await KV.get('code:' + code, 'json');
    if (!c) return reply({ error: 'That code isn\'t right. Check it and try again.' }, 400);
    if (!c.on) return reply({ error: 'That code has been switched off.' }, 400);
    if (c.expires && endOfDay(c.expires) < now) return reply({ error: 'That code has expired.' }, 400);
    if ((c.used || []).includes(user.id)) return reply({ error: 'You\'ve already used that code.' }, 400);
    if ((c.used || []).length >= c.uses) return reply({ error: 'That code has been used up.' }, 400);
    const g = grant(user, c.type, c.days, now, await termsOf(KV));
    if (!g.ok) return reply({ error: g.msg }, 400);
    c.used = (c.used || []).concat(user.id);
    await KV.put('code:' + code, JSON.stringify(c));
    await putUser(KV, g.user);
    return reply({ ok: true, type: c.type, days: c.days || 0, access: accessOf(g.user, now) });
  }

  // ── a year's class: load, and save with a version check so another device's newer save isn't lost (D7) ──
  if (path === '/class') {
    const y = new URL(request.url).searchParams.get('year') || String(FIRST_CLASS_YEAR);
    if (!YEAR_OK(y)) return reply({ error: 'Invalid class year.' }, 400);
    const key = 'class:' + user.id + ':' + y;
    if (user.paused && request.method !== 'DELETE') return reply({ error: PAUSED_MSG, paused: true }, 423);   // 2026-12-01
    if (request.method === 'GET') {
      const { value, metadata } = await KV.getWithMetadata(key);
      if (value == null) return reply({ found: false, version: 0 });
      return reply({ found: true, session: JSON.parse(value), version: (metadata && metadata.version) || 1, savedAt: metadata && metadata.savedAt });
    }
    if (request.method === 'PUT') {
      if (env.ENFORCE_ACCESS === 'on' && accessOf(user, now).state === 'ended') return reply({ error: 'Your trial or pass has ended. Choose a pass to keep saving.', access: accessOf(user, now) }, 402);
      const text = await request.text();
      if (text.length > 10 * 1024 * 1024) return reply({ error: 'Class too large' }, 413);
      try { JSON.parse(text); } catch { return reply({ error: 'Invalid JSON' }, 400); }
      const { value, metadata } = await KV.getWithMetadata(key);
      const current = value == null ? 0 : ((metadata && metadata.version) || 1);
      const base = request.headers.get('X-Base-Version');
      if (base !== null && base !== '' && parseInt(base, 10) !== current) {
        return reply({ conflict: true, version: current, savedAt: metadata && metadata.savedAt, session: value == null ? null : JSON.parse(value) }, 409);
      }
      const savedAt = new Date().toISOString();
      await KV.put(key, text, { metadata: { ...summaryOf(text, savedAt), version: current + 1 } });
      return reply({ ok: true, version: current + 1, savedAt });
    }
    if (request.method === 'DELETE') {
      await KV.delete(key);
      return reply({ ok: true });
    }
  }
  return reply({ error: 'Not found' }, 404);
}

// ── admin: accounts made with an email, codes, term dates ──
async function adminAccountsRoute(request, env, path, reply, now) {
  const KV = env.SESSIONS;
  const body = async () => { try { return await request.json(); } catch { return {}; } };
  if (path === '/admin/users' && request.method === 'GET') {
    const users = (await Promise.all((await listAll(KV, 'user:')).map(k => KV.get(k.name, 'json')))).filter(Boolean);
    const classes = await Promise.all((await listAll(KV, 'class:')).map(async k => ({ name: k.name, meta: await summaryFor(KV, k) })));
    return reply({ worker: WORKER_VERSION, users: users.map(u => ({
      id: u.id, email: u.email, created: u.created, lastSeen: u.lastSeen, legacy: u.legacy || null, access: accessOf(u, now), paused: !!u.paused,
      classes: classes.filter(k => k.name.startsWith('class:' + u.id + ':')).map(k => ({ year: +k.name.split(':')[2], students: k.meta.students || 0, savedAt: k.meta.savedAt, appVersion: k.meta.appVersion || null, progress: k.meta.progress || null })),
    })) });
  }
  let m = /^\/admin\/users\/([0-9a-f]{32})\/reset$/.exec(path);
  if (m && request.method === 'POST') {
    const user = await getUser(KV, m[1]);
    if (!user) return reply({ error: 'Not found' }, 404);
    const sent = await sendReset(env, KV, user);
    return sent ? reply({ ok: true }) : reply({ error: 'Email isn\'t set up yet, so the reset link couldn\'t be sent.' }, 503);
  }
  // 2026-12-01: pause or resume an email account
  m = /^\/admin\/users\/([0-9a-f]{32})\/pause$/.exec(path);
  if (m && request.method === 'POST') {
    const user = await getUser(KV, m[1]);
    if (!user) return reply({ error: 'Not found' }, 404);
    const b = await body();
    if (b.paused) user.paused = now; else delete user.paused;
    await putUser(KV, user);
    await audit(KV, b.paused ? 'Paused' : 'Resumed', user.email, '');
    return reply({ ok: true, paused: !!b.paused });
  }
  // 2026-12-01: download or restore one year's class of an email account
  m = /^\/admin\/users\/([0-9a-f]{32})\/class\/(20\d\d)$/.exec(path);
  if (m) {
    const user = await getUser(KV, m[1]);
    if (!user) return reply({ error: 'Not found' }, 404);
    const key = 'class:' + user.id + ':' + m[2], who = user.email + ' (' + m[2] + ')';
    if (request.method === 'GET') {
      const { value, metadata } = await KV.getWithMetadata(key);
      if (value == null) return reply({ error: 'That class wasn\'t found.' }, 404);
      await audit(KV, 'Backup downloaded', who, '');
      return reply({ user: user.email, year: +m[2], savedAt: metadata && metadata.savedAt, session: JSON.parse(value) });
    }
    if (request.method === 'PUT') {
      const text = await request.text();
      if (text.length > 10 * 1024 * 1024) return reply({ error: 'That file is too large.' }, 413);
      const c = restorableClass(text);
      if (!c) return reply({ error: 'That file isn\'t a class or a backup from Complete Comments.' }, 400);
      const { value, metadata } = await KV.getWithMetadata(key);
      if (value != null) await KV.put('restorebak:' + user.id + ':' + m[2] + ':' + Date.now(), value, { expirationTtl: 30 * 86400, metadata: metadata || {} });
      const out = JSON.stringify(c), version = ((metadata && metadata.version) || (value == null ? 0 : 1)) + 1;   // a new version, so every device reads it again
      await KV.put(key, out, { metadata: { ...summaryOf(out, c.savedAt), version } });
      await audit(KV, 'Class restored', who, c.students.length + ' students');
      return reply({ ok: true, students: c.students.length, savedAt: c.savedAt, version });
    }
  }
  m = /^\/admin\/users\/([0-9a-f]{32})$/.exec(path);
  if (m && request.method === 'DELETE') {
    const user = await getUser(KV, m[1]);
    if (!user) return reply({ error: 'Not found' }, 404);
    await deleteAccount(KV, user, 'delete', user.email);
    return reply({ ok: true });   // their sessions stop working because the account is gone; trialused stays
  }
  // Payments (newest first): paid, refunded, or needing attention (no account, or no term dates for a semester pass)
  if (path === '/admin/payments' && request.method === 'GET') {
    const list = [];
    for (const k of await listAll(KV, 'paid:')) {
      const p = await KV.get(k.name, 'json'); if (!p) continue;
      const u = p.uid ? await getUser(KV, p.uid) : null;
      list.push({ session: k.name.slice(5), email: (u && u.email) || p.email || '', pass: p.kind || '', amount: p.amount || 0, currency: p.currency || 'aud', at: p.at || 0,
        status: p.problem ? 'attention' : p.refunded ? 'refunded' : 'paid', problem: p.problem || '', refunded: p.refunded || null });
    }
    list.sort((a, b) => b.at - a.at);
    return reply({ payments: list.slice(0, 500), attention: list.filter(p => p.status === 'attention').length });
  }
  // What the unused-account clean-up would do now (POST with {act:true} to run it, as the weekly trigger does)
  if (path === '/admin/housekeeping' && (request.method === 'GET' || request.method === 'POST')) {
    const act = request.method === 'POST' && (await body()).act === true;
    return reply({ on: env.CLEANUP === 'on', ...(await housekeeping(env, now, act)) });
  }
  if (path === '/admin/codes' && request.method === 'GET') {
    const codes = (await Promise.all((await listAll(KV, 'code:')).map(k => KV.get(k.name, 'json')))).filter(Boolean);
    return reply({ codes: codes.sort((a, b) => (b.created || 0) - (a.created || 0)) });
  }
  if (path === '/admin/codes' && request.method === 'POST') {
    const b = await body();
    const code = codeNorm(b.code);
    const type = ['lifetime', 'trial', 'semester', 'year'].includes(b.type) ? b.type : null;
    const days = parseInt(b.days, 10), uses = parseInt(b.uses, 10);
    if (code.length < 4 || code.length > 20) return reply({ error: 'Codes need 4 to 20 letters or numbers.' }, 400);
    if (!type) return reply({ error: 'Choose what the code gives.' }, 400);
    if (type === 'trial' && !(days >= 1 && days <= 365)) return reply({ error: 'Trial days must be from 1 to 365.' }, 400);
    if (!(uses >= 1 && uses <= 10000)) return reply({ error: 'Uses must be from 1 to 10,000.' }, 400);
    if (b.expires && !/^\d{4}-\d{2}-\d{2}$/.test(b.expires)) return reply({ error: 'Invalid stop date.' }, 400);
    if (await KV.get('code:' + code)) return reply({ error: 'That code already exists.' }, 409);
    const c = { code, type, days: type === 'trial' ? days : 0, uses, expires: b.expires || '', note: String(b.note || '').slice(0, 80), on: true, used: [], created: now };
    await KV.put('code:' + code, JSON.stringify(c));
    return reply({ ok: true, code: c });
  }
  m = /^\/admin\/codes\/([A-Z0-9]{4,20})$/.exec(path);
  if (m && request.method === 'PATCH') {
    const c = await KV.get('code:' + m[1], 'json');
    if (!c) return reply({ error: 'Not found' }, 404);
    const b = await body();
    if (typeof b.on === 'boolean') c.on = b.on;
    await KV.put('code:' + m[1], JSON.stringify(c));
    return reply({ ok: true, code: c });
  }
  if (path === '/admin/terms' && request.method === 'GET') return reply({ terms: await termsOf(KV) });
  if (path === '/admin/terms' && request.method === 'PUT') {
    const b = await body(), t = {};
    for (const [y, v] of Object.entries(b.terms || {})) {
      if (!/^20\d\d$/.test(y) || !v) continue;
      t[y] = {};
      for (const k of ['t2', 't4']) if (v[k] && /^\d{4}-\d{2}-\d{2}$/.test(v[k])) t[y][k] = v[k];
    }
    await KV.put('config:terms', JSON.stringify(t));
    return reply({ ok: true, terms: await termsOf(KV) });
  }
  return reply({ error: 'Not found' }, 404);
}

// ══ 2026-12-01: routes any page may call (version, notice, error reports, suggestions), and their admin pages ══
// They answer any origin, as the suggestions route always has; the admin pages need the admin key.
const PUB_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key, X-User-Token',
};
const FB_STATUS = ['new', 'planned', 'done', 'wont'];
const fbPublic = x => ({ id: x.id, at: x.at, type: x.type, message: x.message, status: x.status || 'new', reply: x.reply || '', repliedAt: x.repliedAt || null });
async function publicRoute(request, env) {
  const url = new URL(request.url);
  const p = url.pathname.replace(/\/$/, '');
  if (!/^\/(version|notice|errors|feedback)(\/|$)/.test(p) && !/^\/admin\/(feedback|errors|notice|audit)(\/|$)/.test(p)) return null;
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...PUB_CORS, 'Content-Type': 'application/json' } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: PUB_CORS });
  const KV = env.SESSIONS;
  const ipKey = await sha(request.headers.get('CF-Connecting-IP') || 'unknown');
  const body = async () => { try { return await request.json(); } catch { return null; } };
  const overLimit = async (key, max, ttl) => { if (parseInt((await KV.get(key)) || '0', 10) >= max) return true; await bump(KV, key, ttl); return false; };
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);

  if (p === '/version' && request.method === 'GET') return json({ worker: WORKER_VERSION, features: WORKER_FEATURES });

  // The notice for every teacher, until the end of its last day (Sydney)
  if (p === '/notice' && request.method === 'GET') {
    const n = await KV.get('config:notice', 'json');
    if (!n || (n.until && endOfDay(n.until) < Date.now())) return json({ notice: null });
    return json({ notice: { id: n.id, text: n.text, tone: n.tone, until: n.until || '' } });
  }

  // An error report from the app: grouped by what went wrong and where, so a repeat only adds to the count
  if (p === '/errors' && request.method === 'POST') {
    const b = await body();
    const msg = b && str(b.msg, 300).trim();
    if (!msg) return json({ error: 'empty' }, 400);
    if (await overLimit('rl:err:' + ipKey, 20, 3600)) return json({ error: 'too many' }, 429);
    const src = str(b.src, 200), line = parseInt(b.line, 10) || 0;
    const fp = await sha(msg + '|' + src + '|' + line);
    const e = (await KV.get('err:' + fp, 'json')) || { fp, msg, src, line, col: parseInt(b.col, 10) || 0, count: 0, first: new Date().toISOString(), versions: {}, views: {} };
    e.count++; e.last = new Date().toISOString();
    e.stack = str(b.stack, 1500); e.ua = str(b.ua, 200);
    const ver = str(b.version, 20), view = str(b.view, 20);
    if (ver && (e.versions[ver] || Object.keys(e.versions).length < 20)) e.versions[ver] = (e.versions[ver] || 0) + 1;
    if (view && (e.views[view] || Object.keys(e.views).length < 10)) e.views[view] = (e.views[view] || 0) + 1;
    await KV.put('err:' + fp, JSON.stringify(e), { expirationTtl: 60 * 86400 });
    return json({ ok: true });
  }

  // A suggestion. `keys` (from v3.22.0) lets the teacher see their own suggestions and any reply later.
  if (p === '/feedback' && request.method === 'POST') {
    const b = await body();
    if (!b) return json({ error: 'bad request' }, 400);
    const message = String(b.message || '').trim().slice(0, 4000);
    if (message.length < 3) return json({ error: 'empty' }, 400);
    const rl = 'fbrl:' + (request.headers.get('CF-Connecting-IP') || 'unknown'), n = parseInt((await KV.get(rl)) || '0', 10);
    if (n >= 10) return json({ error: 'too many' }, 429);
    await KV.put(rl, String(n + 1), { expirationTtl: 3600 });
    const at = new Date().toISOString();
    const id = at + '-' + Math.random().toString(36).slice(2, 8);
    const keys = (Array.isArray(b.keys) ? b.keys : []).filter(k => /^[0-9a-f]{32}$/.test(k)).slice(0, 5);
    const item = { id, at, message, type: str(b.type, 40), contact: str(b.contact, 200), user: str(b.user, 60), version: str(b.version, 20), ua: str(b.ua, 200), status: 'new' };
    if (keys.length) item.owner = await sha(keys[0]);
    await KV.put('feedback:' + id, JSON.stringify(item));
    if (item.owner) {
      const list = (await KV.get('fbmine:' + item.owner, 'json')) || [];
      await KV.put('fbmine:' + item.owner, JSON.stringify([id].concat(list.filter(x => x !== id)).slice(0, 50)));
    }
    return json({ ok: true, id });
  }
  // A teacher's own suggestions, with their status and any reply
  if (p === '/feedback/mine' && request.method === 'POST') {
    const b = await body();
    const keys = (b && Array.isArray(b.keys) ? b.keys : []).filter(k => /^[0-9a-f]{32}$/.test(k)).slice(0, 5);
    if (!keys.length) return json({ items: [] });
    if (await overLimit('rl:fbmine:' + ipKey, 60, 3600)) return json({ error: 'too many' }, 429);
    const ids = new Set();
    for (const k of keys) ((await KV.get('fbmine:' + await sha(k), 'json')) || []).forEach(id => ids.add(id));
    const items = (await Promise.all([...ids].map(id => KV.get('feedback:' + id, 'json')))).filter(Boolean).map(fbPublic)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return json({ items });
  }

  // ── admin pages: the admin key is needed from here on ──
  if (!/^\/admin\//.test(p)) return json({ error: 'not found' }, 404);
  const denied = await adminCheck(request, KV, env, json);
  if (denied) return denied;

  if (p === '/admin/feedback' && request.method === 'GET') {
    const items = (await Promise.all((await listAll(KV, 'feedback:')).map(k => KV.get(k.name, 'json')))).filter(Boolean)
      .map(x => { const o = { ...x, status: x.status || 'new', reply: x.reply || '', hasOwner: !!x.owner }; delete o.owner; return o; })
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return json({ items });
  }
  let m = /^\/admin\/feedback\/(.+)$/.exec(p);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const item = await KV.get('feedback:' + id, 'json');
    if (request.method === 'PATCH') {
      if (!item) return json({ error: 'not found' }, 404);
      const b = (await body()) || {};
      let changed = false;
      if (FB_STATUS.includes(b.status) && b.status !== (item.status || 'new')) { item.status = b.status; changed = true; }
      if (typeof b.reply === 'string' && b.reply.trim().slice(0, 1000) !== (item.reply || '')) { item.reply = b.reply.trim().slice(0, 1000); changed = true; }
      if (changed) { item.repliedAt = new Date().toISOString(); await KV.put('feedback:' + id, JSON.stringify(item)); }
      return json({ ok: true, item: fbPublic(item) });
    }
    if (request.method === 'DELETE') {
      if (item && item.owner) {
        const list = (await KV.get('fbmine:' + item.owner, 'json')) || [];
        const left = list.filter(x => x !== id);
        if (left.length) await KV.put('fbmine:' + item.owner, JSON.stringify(left)); else await KV.delete('fbmine:' + item.owner);
      }
      await KV.delete('feedback:' + id);
      return json({ ok: true });
    }
  }

  if (p === '/admin/errors' && request.method === 'GET') {
    const items = (await Promise.all((await listAll(KV, 'err:')).map(k => KV.get(k.name, 'json')))).filter(Boolean)
      .sort((a, b) => String(b.last).localeCompare(String(a.last)));
    return json({ items });
  }
  if (p === '/admin/errors' && request.method === 'DELETE') {
    for (const k of await listAll(KV, 'err:')) await KV.delete(k.name);
    return json({ ok: true });
  }
  m = /^\/admin\/errors\/([0-9a-f]{32})$/.exec(p);
  if (m && request.method === 'DELETE') { await KV.delete('err:' + m[1]); return json({ ok: true }); }

  if (p === '/admin/notice') {
    if (request.method === 'GET') return json({ notice: await KV.get('config:notice', 'json') });
    if (request.method === 'PUT') {
      const b = (await body()) || {};
      const text = String(b.text || '').trim().replace(/\s+/g, ' ').slice(0, 400);
      if (!text) return json({ error: 'Write the message first.' }, 400);
      if (b.until && !/^\d{4}-\d{2}-\d{2}$/.test(b.until)) return json({ error: 'Invalid end date.' }, 400);
      if (b.until && endOfDay(b.until) < Date.now()) return json({ error: 'That end date has already passed.' }, 400);
      const n = { id: randomHex(6), text, until: b.until || '', tone: b.tone === 'important' ? 'important' : 'info', at: new Date().toISOString() };
      await KV.put('config:notice', JSON.stringify(n));
      await audit(KV, 'Notice published', '', text.slice(0, 120));
      return json({ ok: true, notice: n });
    }
    if (request.method === 'DELETE') {
      await KV.delete('config:notice');
      await audit(KV, 'Notice removed', '', '');
      return json({ ok: true });
    }
  }

  if (p === '/admin/audit' && request.method === 'GET') {
    const keys = (await listAll(KV, 'audit:')).map(k => k.name).sort().reverse().slice(0, 100);
    return json({ items: (await Promise.all(keys.map(k => KV.get(k, 'json')))).filter(Boolean) });
  }
  return json({ error: 'not found' }, 404);
}

// ── 2026-12-01: admin tools for username + PIN accounts ──
// Every year's class of one account: session:<user>:<pin> and session:<user>:<pin>:<year>, found by the account fingerprint.
async function legacyKeysOf(KV, acct) {
  const out = [];
  for (const k of await listAll(KV, 'session:')) {
    const parts = k.name.slice('session:'.length).split(':');
    if ((parts.length === 2 || parts.length === 3) && await sha(parts[0] + ':' + parts[1]) === acct) out.push(k);
  }
  return out;
}
async function legacyKeyById(KV, id) {
  for (const k of await listAll(KV, 'session:')) if (await sha(k.name) === id) return k.name;
  return null;
}
function monthsNowAndLast() {
  const d = new Date(), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return [monthKey(), last.toISOString().slice(0, 7)];
}
async function legacyAdminRoute(request, KV, path, reply) {
  let b = {};
  const body = async () => { try { return await request.json(); } catch { return {}; } };

  // Reset a PIN: every year's class moves to the new PIN, checked before the old copies go
  if (path === '/admin/accounts/pin' && request.method === 'POST') {
    b = await body();
    const acct = String(b.acct || '');
    if (!/^[0-9a-f]{32}$/.test(acct)) return reply({ error: 'Choose a teacher first.' }, 400);
    const pin = String(b.pin || '').trim().toLowerCase();
    if (pin.length < 4 || pin.length > 20 || /[:\s]/.test(pin)) return reply({ error: 'A PIN needs 4 to 20 letters or numbers, with no spaces.' }, 400);
    const keys = await legacyKeysOf(KV, acct);
    if (!keys.length) return reply({ error: 'That account wasn\'t found. Refresh and try again.' }, 404);
    const [user, oldPin] = keys[0].name.slice('session:'.length).split(':');
    if (pin === oldPin) return reply({ error: 'That is the PIN they have now. Choose a different one.' }, 400);
    const oldTok = user + ':' + oldPin, newTok = user + ':' + pin;
    if (!validateToken(newTok)) return reply({ error: 'A PIN needs 4 to 20 letters or numbers, with no spaces.' }, 400);
    if (await KV.get('moved:' + acct)) return reply({ error: 'This teacher has moved to email sign-in. Use Send reset link under Email accounts.' }, 409);
    const newAcct = await sha(newTok);
    if (await KV.get('session:' + newTok) || await KV.get('acct:' + newAcct) || (await listAll(KV, 'session:' + newTok + ':')).length) {
      return reply({ error: 'Another account already uses that username and PIN. Choose a different PIN.' }, 409);
    }
    // copy every year, read each copy back, and only then remove the old ones
    for (const k of keys) {
      const dest = 'session:' + newTok + k.name.slice(('session:' + oldTok).length);
      const { value, metadata } = await KV.getWithMetadata(k.name);
      if (value == null) continue;
      await KV.put(dest, value, metadata ? { metadata } : {});
      if ((await KV.get(dest)) !== value) return reply({ error: 'The class couldn\'t be copied. Nothing was changed. Try again.' }, 500);
    }
    for (const k of keys) await KV.delete(k.name);
    for (const m of monthsNowAndLast()) {   // the AI allowance used so far goes with the account
      const v = await KV.get('ai:' + acct + ':' + m);
      if (v != null) { await KV.put('ai:' + newAcct + ':' + m, v, { expirationTtl: 62 * 86400 }); await KV.delete('ai:' + acct + ':' + m); }
    }
    await KV.put('acct:' + newAcct, '1');
    await KV.delete('acct:' + acct);
    const fl = await flagsOf(KV, acct);
    await setFlags(KV, newAcct, { paused: fl.paused });
    await setFlags(KV, acct, { pinReset: Date.now() });   // the old PIN now says "sign in with your new PIN"
    await KV.delete('rl:signin:' + user);
    await audit(KV, 'PIN reset', user, keys.length + ' class' + (keys.length === 1 ? '' : 'es') + ' moved to the new PIN');
    return reply({ ok: true, user, moved: keys.length });
  }

  // Pause or resume: sync and AI stop while paused; the class stays as it is
  if (path === '/admin/accounts/pause' && request.method === 'POST') {
    b = await body();
    const acct = String(b.acct || '');
    if (!/^[0-9a-f]{32}$/.test(acct)) return reply({ error: 'Choose a teacher first.' }, 400);
    const keys = await legacyKeysOf(KV, acct);
    if (!keys.length) return reply({ error: 'That account wasn\'t found. Refresh and try again.' }, 404);
    const fl = await flagsOf(KV, acct);
    await setFlags(KV, acct, { ...fl, paused: b.paused ? Date.now() : 0 });
    const user = keys[0].name.slice('session:'.length).split(':')[0];
    await audit(KV, b.paused ? 'Paused' : 'Resumed', user, '');
    return reply({ ok: true, paused: !!b.paused });
  }

  // Download or restore one year's class
  const m = /^\/admin\/accounts\/([0-9a-f]{32})\/data$/.exec(path);
  if (m) {
    const id = m[1];
    const kvKey = await legacyKeyById(KV, id);
    if (!kvKey) return reply({ error: 'That class wasn\'t found. Refresh and try again.' }, 404);
    const parts = kvKey.slice('session:'.length).split(':');
    const who = parts[0] + (parts[2] ? ' (' + parts[2] + ')' : ' (2026)');
    if (request.method === 'GET') {
      const { value, metadata } = await KV.getWithMetadata(kvKey);
      if (value == null) return reply({ error: 'That class wasn\'t found.' }, 404);
      await audit(KV, 'Backup downloaded', who, '');
      return reply({ user: parts[0], year: parts[2] ? +parts[2] : FIRST_CLASS_YEAR, savedAt: metadata && metadata.savedAt, session: JSON.parse(value) });
    }
    if (request.method === 'PUT') {
      const text = await request.text();
      if (text.length > 10 * 1024 * 1024) return reply({ error: 'That file is too large.' }, 413);
      const c = restorableClass(text);
      if (!c) return reply({ error: 'That file isn\'t a class or a backup from Complete Comments.' }, 400);
      const { value, metadata } = await KV.getWithMetadata(kvKey);
      if (value != null) await KV.put('restorebak:' + id + ':' + Date.now(), value, { expirationTtl: 30 * 86400, metadata: metadata || {} });
      const out = JSON.stringify(c);
      await KV.put(kvKey, out, { metadata: summaryOf(out, c.savedAt) });
      await audit(KV, 'Class restored', who, c.students.length + ' students');
      return reply({ ok: true, students: c.students.length, savedAt: c.savedAt });
    }
  }
  return reply({ error: 'Method not allowed' }, 405);
}

export default {
  // Cron Trigger (added by Jason in Cloudflare): unused-account reminders and deletion, only when CLEANUP = "on"
  async scheduled(event, env, ctx) {
    if (env.CLEANUP === 'on' && env.ACCOUNTS === 'on') ctx.waitUntil(housekeeping(env, Date.now(), true));
  },
  async fetch(request, env) {
    // ── Public routes and their admin pages: version, notice, error reports, suggestions (any origin) ──
    {
      const r = await publicRoute(request, env);
      if (r) return r;
    }

    // Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '');

    // ── Accounts v2 (email + password): off until the ACCOUNTS setting is "on" ──
    {
      const r = await accountsRoute(request, env, path, (o, st) => cors(JSON.stringify(o), st));
      if (r) return r;
    }

    // ── ADMIN: list all accounts ───────────────────────────────
    // GET /admin/accounts  (requires X-Admin-Key header). PINs are never sent: each account has an id instead.
    if (path === '/admin/accounts') {
      const denied = await adminCheck(request, env.SESSIONS, env, (o, st) => cors(JSON.stringify(o), st));
      if (denied) return denied;
      if (request.method !== 'GET') {
        return cors(JSON.stringify({ error: 'Method not allowed' }), 405);
      }
      const keys = await listAll(env.SESSIONS, 'session:');
      const flags = {};   // 2026-12-01: paused accounts
      await Promise.all((await listAll(env.SESSIONS, 'flag:')).map(async f => { flags[f.name.slice(5)] = await flagsOf(env.SESSIONS, f.name.slice(5)); }));
      const accounts = await Promise.all(keys.map(async (k) => {
        // Key format: session:username:pin[:year]. Show the username (and a later year), never the PIN.
        const parts = k.name.slice('session:'.length).split(':');
        // Saves since 1 Dec 2026 carry the count, app version and progress; older ones are read to work them out.
        const meta = await summaryFor(env.SESSIONS, k);
        const students = typeof meta.students === 'number' ? meta.students : 0;
        // The account fingerprint (username + PIN, hashed) groups a teacher's years without showing the PIN.
        // Two teachers who picked the same username have different fingerprints, so they stay apart.
        const acct = await sha(parts[0] + ':' + parts[1]);
        return {
          id: await sha(k.name),
          acct,
          user: parts[0],
          year: parts[2] ? parseInt(parts[2], 10) : FIRST_CLASS_YEAR,
          username: parts[0] + (parts[2] ? ' (' + parts[2] + ')' : ''),   // for app versions before v3.19.3
          lastSaved: meta.savedAt || 'unknown',
          students,
          appVersion: meta.appVersion || null,
          progress: meta.progress || null,
          paused: !!(flags[acct] && flags[acct].paused),
        };
      }));
      // AI spending this month, once per account (millionths of a dollar, shown in dollars)
      const spend = {};
      await Promise.all([...new Set(accounts.map(a => a.acct))].map(async (acct) => {
        spend[acct] = parseInt((await env.SESSIONS.get('ai:' + acct + ':' + monthKey())) || '0', 10) / 1e6;
      }));
      accounts.forEach(a => { a.aiUsd = Math.round(spend[a.acct] * 10000) / 10000; });
      accounts.sort((a, b) => new Date(b.lastSaved) - new Date(a.lastSaved));
      return cors(JSON.stringify({ total: accounts.length, teachers: new Set(accounts.map(a => a.acct)).size, aiLimitUsd: AI_MONTHLY_USD, worker: WORKER_VERSION, accounts }), 200);
    }

    // ── ADMIN (2026-12-01): reset a PIN, pause, download and restore a class (username + PIN accounts) ──
    if (path === '/admin/accounts/pin' || path === '/admin/accounts/pause' || /^\/admin\/accounts\/[0-9a-f]{32}\/data$/.test(path)) {
      const reply = (o, st) => cors(JSON.stringify(o), st);
      const KV = env.SESSIONS;
      const denied = await adminCheck(request, KV, env, reply);
      if (denied) return denied;
      return legacyAdminRoute(request, KV, path, reply);
    }

    // ── ADMIN: delete an account ───────────────────────────────
    // DELETE /admin/accounts/:id  (requires X-Admin-Key header). The id comes from the list above.
    if (path.startsWith('/admin/accounts/')) {
      const denied = await adminCheck(request, env.SESSIONS, env, (o, st) => cors(JSON.stringify(o), st));
      if (denied) return denied;
      if (request.method !== 'DELETE') {
        return cors(JSON.stringify({ error: 'Method not allowed' }), 405);
      }
      const id = decodeURIComponent(path.slice('/admin/accounts/'.length));
      let kvKey = null;
      if (/^[0-9a-f]{32}$/.test(id)) {
        for (const k of await listAll(env.SESSIONS, 'session:')) {
          if (await sha(k.name) === id) { kvKey = k.name; break; }
        }
      }
      if (!kvKey) return cors(JSON.stringify({ error: 'Not found' }), 404);
      await env.SESSIONS.delete(kvKey);
      // The whole account goes when its first (2026) class goes, as when a teacher deletes it themselves
      const parts = kvKey.slice('session:'.length).split(':');
      if (parts.length === 2) { await env.SESSIONS.delete('acct:' + await sha(parts.join(':'))); await env.SESSIONS.delete('flag:' + await sha(parts.join(':'))); }
      await audit(env.SESSIONS, 'delete', parts[0] + (parts[2] ? ' (' + parts[2] + ')' : ''), '');
      return cors(JSON.stringify({ ok: true }), 200);
    }

    // ── SESSION ROUTES ─────────────────────────────────────────
    if (path === '/session') {
      const token = (request.headers.get('X-User-Token') || '').trim().toLowerCase();

      if (!validateToken(token)) {
        return cors(JSON.stringify({ error: 'Invalid or missing credentials. Provide X-User-Token as username:pin.' }), 401);
      }

      // 2026 (or no year) keeps the original key; 2027 and later have their own.
      const year = classYearOf(request);
      if (year === false) {
        return cors(JSON.stringify({ error: 'Invalid class year.' }), 400);
      }
      const key = 'session:' + token + (year ? ':' + year : '');

      // Once accounts are on: a username + PIN that has moved to an email account no longer opens anything,
      // and after LEGACY_UNTIL no username + PIN does.
      if (env.ACCOUNTS === 'on') {
        if (await env.SESSIONS.get('moved:' + await sha(token))) {
          return cors(JSON.stringify({ error: 'This account has moved to email sign-in. Sign in with your email instead.', moved: true }), 410);
        }
        const until = endOfDay(env.LEGACY_UNTIL || '2027-03-31');
        if (until && Date.now() > until) {
          return cors(JSON.stringify({ error: 'Username and PIN sign-in has ended. Contact Complete Comments to move your account across.', ended: true }), 410);
        }
      }

      // Too many wrong tries: stop before anything that would show whether this PIN is right
      const tries = await signinKeys(request, token);
      if (await signinBlocked(env.SESSIONS, tries, request.method === 'GET')) return cors(JSON.stringify({ error: SIGNIN_BLOCKED_MSG }), 429);

      // 2026-12-01: an admin changed this account's PIN, or paused it
      {
        const fl = await flagsOf(env.SESSIONS, await sha(token));
        if (fl.pinReset) return cors(JSON.stringify({ error: PIN_RESET_MSG, pinReset: true }), 410);
        if (fl.paused && request.method !== 'DELETE') return cors(JSON.stringify({ error: PAUSED_MSG, paused: true }), 423);
      }

      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

      if (request.method === 'GET') {
        const val = await env.SESSIONS.get(key);
        if (!val) {
          // An empty new year for a real account is not a wrong sign-in, so it does not count towards the limit.
          if (!(year && await accountExists(env, token))) {
            await wrongSignin(env.SESSIONS, tries);
          }
          return cors(JSON.stringify({ found: false }), 200);
        }
        return cors(JSON.stringify({ found: true, session: JSON.parse(val) }), 200);
      }

      if (request.method === 'PUT') {
        const body = await request.text();
        if (body.length > 10 * 1024 * 1024) {
          return cors(JSON.stringify({ error: 'Session too large' }), 413);
        }
        try { JSON.parse(body); } catch {
          return cors(JSON.stringify({ error: 'Invalid JSON' }), 400);
        }
        // A first save creates the account. One address may only create a few a day.
        if (!(await accountExists(env, token))) {
          await wrongSignin(env.SESSIONS, tries);   // a new account and a wrong PIN look the same here
          const rlNew = 'rl:new:' + await sha(ip) + ':' + new Date().toISOString().slice(0, 10);
          if (parseInt((await env.SESSIONS.get(rlNew)) || '0', 10) >= NEW_ACCOUNTS_PER_ADDRESS) {
            return cors(JSON.stringify({ error: 'Too many new accounts from this connection today.' }), 429);
          }
          await bump(env.SESSIONS, rlNew, 86400);
          await env.SESSIONS.put('acct:' + await sha(token), '1');
          // Made after prices start: it works, but moving it across won't give lifetime access. One made during the
          // free launch (PRICES off) counts as an early joiner and still does.
          if (env.ACCOUNTS === 'on' && env.PRICES === 'on') await env.SESSIONS.put('late:' + await sha(token), '1');
        }
        await env.SESSIONS.put(key, body, {
          metadata: summaryOf(body)   // the count, app version and progress save the admin list a read
        });
        return cors(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }), 200);
      }

      if (request.method === 'DELETE') {
        if (!(await accountExists(env, token))) await wrongSignin(env.SESSIONS, tries);
        await env.SESSIONS.delete(key);
        // Deleting a later year's class leaves the account itself in place.
        if (!year) await env.SESSIONS.delete('acct:' + await sha(token));
        return cors(JSON.stringify({ ok: true }), 200);
      }

      return cors(JSON.stringify({ error: 'Method not allowed' }), 405);
    }

    // ── ANTHROPIC API PROXY ────────────────────────────────────
    // Only for signed-in accounts, and only up to AI_MONTHLY_USD of tokens each per month.
    if (path === '/api/anthropic') {
      if (request.method !== 'POST') {
        return cors(JSON.stringify({ error: 'Method not allowed' }), 405);
      }
      // An email account (Bearer session, when accounts are on) or a username + PIN account
      let aiWho = null;
      if (env.ACCOUNTS === 'on' && /^Bearer /.test(request.headers.get('Authorization') || '')) {
        const s = await sessionUser(env.SESSIONS, request, env);
        if (!s) return aiError('sign_in_required', 'Sign in again to use the AI features.', 401);
        if (s.user.paused) return aiError('paused', PAUSED_MSG, 423);
        if (env.ENFORCE_ACCESS === 'on' && accessOf(s.user, Date.now()).state === 'ended') return aiError('access_ended', 'Your trial or pass has ended.', 402);
        aiWho = s.user.id;
      }
      const token = (request.headers.get('X-User-Token') || '').trim().toLowerCase();
      if (!aiWho) {
        if (!validateToken(token)) return aiError('sign_in_required', 'Sign in to cloud sync to use the AI features.', 401);
        const tries = await signinKeys(request, token);
        if (await signinBlocked(env.SESSIONS, tries, false)) return aiError('too_many', SIGNIN_BLOCKED_MSG, 429);
        const fl = await flagsOf(env.SESSIONS, await sha(token));
        if (fl.pinReset) return aiError('pin_reset', PIN_RESET_MSG, 410);
        if (fl.paused) return aiError('paused', PAUSED_MSG, 423);
        if (!(await accountExists(env, token))) {
          await wrongSignin(env.SESSIONS, tries);
          return aiError('sign_in_required', 'Sign in to cloud sync to use the AI features.', 401);
        }
      }
      const body = await request.text();
      if (body.length > AI_MAX_BODY) return aiError('too_large', 'That request is too large.', 413);
      let req;
      try { req = JSON.parse(body); } catch { return aiError('bad_request', 'Invalid JSON.', 400); }
      const price = AI_MODELS[req && req.model];
      if (!price) return aiError('bad_request', 'That AI model is not available.', 400);
      if (req.stream) return aiError('bad_request', 'Streaming is not available.', 400);
      const shape = aiShapeProblem(req);
      if (shape) return aiError('bad_request', shape, 400);
      req.max_tokens = Math.min(parseInt(req.max_tokens, 10) || AI_MAX_TOKENS, AI_MAX_TOKENS);

      // Spending so far this month, kept in millionths of a dollar.
      const useKey = 'ai:' + (aiWho || await sha(token)) + ':' + monthKey();
      const used = parseInt((await env.SESSIONS.get(useKey)) || '0', 10);
      const limit = AI_MONTHLY_USD * 1e6;
      if (used >= limit) {
        return cors(JSON.stringify({ type: 'error', error: {
          type: 'usage_limit',
          message: 'This account has used its AI allowance for the month.',
          resets: nextMonthStart(),
        } }), 429);
      }

      // Reserve the most this request could cost before sending it, so requests sent together each see the others'
      // share. Input is estimated at one token per 3 characters (generous for English); output at max_tokens.
      const reserve = Math.ceil((body.length / 3) * price[0] + req.max_tokens * price[1]);
      await env.SESSIONS.put(useKey, String(used + reserve), { expirationTtl: 62 * 86400 });

      let upstream;
      try {
        upstream = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': env.ANTHROPIC_API_KEY,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(req),
        });
      } catch (e) {
        await settle(env.SESSIONS, useKey, reserve, 0);
        return aiError('upstream', 'The AI service could not be reached. Try again.', 502);
      }
      const data = await upstream.text();

      // Swap the reservation for what this request really cost (nothing, if it failed). Storage has no add-up-in-one-step,
      // so two requests finishing at the same moment can leave one counted at its reservation: a small over-count,
      // never an under-count.
      let cost = 0;
      try {
        const u = JSON.parse(data).usage;
        if (u) {
          const inTok = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
          cost = Math.ceil(inTok * price[0] + (u.output_tokens || 0) * price[1]);
        }
      } catch {}
      await settle(env.SESSIONS, useKey, reserve, cost);

      return new Response(data, {
        status: upstream.status,
        headers: { ...CORS, 'Content-Type': 'application/json' },
      });
    }

    return cors(JSON.stringify({ error: 'Not found' }), 404);
  }
};
