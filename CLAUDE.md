# Complete Comments (formerly Report Ready / Report Comment Builder)

A report comment builder for Australian primary teachers, made and run by Jason (a NSW teacher).
The app is one file, `report-comment-builder.html`. The landing page is `index.html`; `demo.html` is built from the app.
The cloud side is a Cloudflare Worker, `worker/worker.js`. Plans and progress notes live in the claude.ai "Reports" project
(`claude/*.md`); the to-do list is `claude/report-ready-todo.md`.

## Rules for every change
1. **Never merge a pull request.** Open it, explain it in plain English, and wait for Jason to say "merge".
2. One branch and one pull request per job. Bump `APP_VERSION` and add one `RECENT_CHANGES` line a teacher can read
   (skip the line when nothing changes for a teacher).
3. Keep the app one HTML file. Never open it in full (about 20,000 lines): use `grep -n` and small `sed -n` reads, and
   patch with scripts that assert each anchor matches exactly once.
4. **Do not touch** cloud sync, `_hs`, `_mergeSessions`, `SEM_FIELDS`, saved student fields or how classes are stored
   unless the job is about them and Jason has approved a written design.
5. **Comment bank text:** never add, remove or reword a bank sentence without Jason's written or tick-box approval.
   Rewording keeps old picks working through `SUBJ_ALIASES` / `FD_REWORDS`. Comments already built are never rewritten.
6. Every fix arrives with a test that fails before it and passes after. `npm test` must pass (it is a required check on `main`).
   A changed golden record must be explained in the pull request.
7. After any app change, run `npm run build-demo` and commit `demo.html` (test 41 fails if it is out of date).
8. Anything shown on screen from the bank or from typing goes through `escHtml` or `textContent`.
9. **Made-up names only.** The repo is public: no real student names, backups or class data anywhere.
10. Australian spelling, plain words, no Oxford comma, in anything a teacher reads.
11. If the code doesn't match the plan you were given, stop and report. Don't guess.

## Working notes
- Tests: `npm ci`, `npx playwright install chromium`, then `npm test` (several minutes). One file: `node --test tests/NN-name.test.js`.
- `tests/helpers.js` opens the app with web requests blocked; `tests/worker-harness.js` runs the Worker in Node.
- `gh pr create` may be blocked in cloud sessions: open pull requests with `gh api repos/jasefreters/commentbuilder/pulls`.
- Worker changes are deployed by Jason. Say clearly in the pull request when a Worker deploy is needed.
