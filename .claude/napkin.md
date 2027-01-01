# Napkin: Complete Comments

Curated runbook, not a log. Top items first, at most 10 per section.

## Rules that bite
1. Never merge without Jason saying "merge" (he may say it ahead for a set of PRs). One branch and PR per job; bump `APP_VERSION`, add a teacher-readable `RECENT_CHANGES` line (skip if nothing changes for a teacher).
2. Every fix: a test that fails before and passes after. Prove it: run the new test against the base branch in a `git worktree` (symlink `node_modules`).
3. Run `npm run build-demo` after any app change, or test 41 fails.
4. Don't edit the app while a full `npm test` runs from the same checkout (tests load the file live). Run the suite in a worktree instead.
5. Anything shown on screen from the bank or typing: `escHtml` or `textContent`. Build new UI with `createElement` + `addEventListener`, no new inline `onclick` (helps a later CSP).

## Storage and sync
1. A key with value `undefined` still counts in `_canon` (becomes `null`), so it changes a student's sync fingerprint. New optional fields must be ABSENT when empty, not `undefined` (Custom: `semLoad`/`semStash` delete them).
2. `_hsV2` lists the Review-edit fields (`pubEdit*`) it drops when they equal the built text; a new subject's `pubEdit*` field must be added there.
3. `stu.custom` is General's own-sentences store. The Custom comment's fields are `cust[A-Z]*` so they never clash; `_isSubjKey` tells them apart.
4. `SEM_FIELDS` rows: [live, S1 copy, S2 copy, blank()].

## Tooling
1. PRs: `gh api repos/jasefreters/commentbuilder/pulls --input pr.json` (GraphQL blocked). Merge after the `test` check: `/tmp/mergeit.sh N` polls `check-runs` then `PUT .../merge`. Stacked PRs: `PATCH base=main` after the lower one merges.
2. Full suite ~10 min: run it in the background, don't wait in the foreground (600 s cap).
3. Screenshots: `tests/helpers.js` `openApp` + `seedClass` (made-up class: Sam, Ava, Jordan, Mia, Tom, Ruby-Lee); hide `.badge-pop` before shooting.

## Custom comment job (plan: Reports project `claude/custom-comment-plan.md`)
1. 13 decisions agreed 1 Jan 2027; 102 subject choices listed in `claude/custom-comment-branches.md`.
2. Subject key `custom`; many `subj === 'english' ? … : …` fall back to General, so an unhandled branch makes Custom act as General.
