---
slice: 198
title: Guide checked against the code
owns.198: docs/user/**, CHANGELOG.md, tests/guideLinks.test.ts
edits.198: tests/userGuide.test.ts, tests/helpGuide.test.ts
---

# Slice 198: Guide checked against the code

`queued`, released by waldo 2026-12-19 (P<n> = decision 2218+n). Depends on: nothing. May run beside 196 and 197. Decisions: 2159; 2219-2222 (P1-P4 below). Owns: see the frontmatter.

One of the three go-public slices (196 scan, 197 README, 198 guide); the go-live checklist is in `196-go-public-scan.md`.

## Goal

Every statement in the user guide (`docs/user/`, 26 pages, 1412 lines) and in `CHANGELOG.md` is true of the app: what a button is called, what a message says, what happens when. Wrong statements are corrected in place; the PR lists every change with its evidence, and every statement that could not be checked.

Out of scope: changing app code (a mismatch that looks like a bug in the code is listed, not fixed); new pages or new features in the guide; the README (197); the scan (196).

## Verified against the code (2026-12-19, commit ecd70c6)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The guide has 26 pages, 1412 lines; `CHANGELOG.md` 140 lines | `wc -l docs/user/*.md CHANGELOG.md` | The size of the read |
| Both ship in the app and are written for users | CLAUDE.md ("`docs/user` is the user guide and `CHANGELOG.md` what is new for the user: both ship in the app"); `.github/workflows/ci.yml:14` | Corrections are user-visible: one changelog line (P4) |
| Tests pin the guide's shape: exactly 26 pages, a title and four headings in order, size range, no developer words | `tests/userGuide.test.ts:17,24,31` | Corrections keep that shape |
| Tests pin the changelog shape: title, Unreleased first, version headings descending, short lines without slice or decision numbers | `tests/changelog.test.ts:33,39,45,51` | The new line follows those rules |
| The help panel loads the guide by sections split at `## ` | `tests/helpGuide.test.ts:30` | Headings stay `## `; renaming one may change a pinned title there |
| Releases are tagged `vX.Y.Z` | `git tag -l 'v*'` | P1: a past note is checked at its tag |

## Behaviour

1. **Pages.** Read every page of `docs/user/` against the code at HEAD. A statement is wrong when the code shows otherwise: a label, button, menu, message text, path, limit, number, order or behaviour. Literal UI texts are checked by searching the exact string in `src/` (`git grep -nF`). Correct the sentence in place, in the page's existing style (short sentences, no developer words, no em or en dash).
2. **CHANGELOG (P1).** `## Unreleased` is checked against HEAD. A past version's line is corrected only if it was already untrue at that version's tag (`git show vX.Y.Z:<file>`, `git grep -nF <text> vX.Y.Z -- src`); a line that was true then and changed later stays as it is.
3. **Unverifiable (P2).** A statement that cannot be checked from the code on a Mac (Windows-only behaviour, what the real `claude`, `codex` or `copilot` CLI does, timings, network results) stays unchanged and goes into the PR's list "Could not check".
4. **Code that looks wrong.** When the code contradicts the guide and also contradicts a numbered decision in `DECISIONS.md`, the guide stays and the item goes into the PR's list "Code or guide?" with the decision number; never change code in this slice.
5. **PR body (P3).** Three tables: "Corrected" (page, old claim quoted, what the code does, `file:line`), "Could not check" (page, claim, why), "Code or guide?" (page, claim, code `file:line`, decision). The reviewer checks every "Corrected" row against the code.
6. **Links.** Every relative link in `docs/user/*.md` points to an existing page, and every `#anchor` to an existing heading of that page (GitHub slug: lowercase, spaces to `-`, punctuation other than `-` removed). Broken links are fixed.
7. **Changelog line (P4).** Under `## Unreleased` add exactly: `- The guide was checked against the app and corrected where it was wrong.`

## Interfaces

None.

## Decisions

Follows 2159.

- P1. A past changelog line is corrected only if it was untrue when that version shipped; Unreleased is checked against today. (waldo, 2026-12-19)
- P2. Statements that cannot be checked from the code stay as they are and are listed in the PR. (waldo)
- P3. The coder fixes wrong statements directly and lists each change with its evidence in the PR; the reviewer checks them. (waldo)
- P4. One changelog line (rule 7). (waldo)

## Tests (Red first)

`tests/guideLinks.test.ts`:
- For every `docs/user/*.md`, every link `](x.md)` or `](x.md#a)` (no `http`) resolves to an existing file in `docs/user/`.
- Every `#anchor` in such a link matches the GitHub slug of a `#`-heading in the target page (same page for `](#a)`).
- `CHANGELOG.md`, between `## Unreleased` and the next `## `, contains the line `- The guide was checked against the app and corrected where it was wrong.` (Red until rule 7 is done.)

The existing `tests/userGuide.test.ts`, `tests/helpGuide.test.ts` and `tests/changelog.test.ts` stay green; edit a pinned text in the first two only where a corrected heading or sentence is pinned, one line each.

Mutation: change one anchor in a `docs/user` link to a heading that does not exist; the anchor test must fail.

## Smoke

`DOZER_HOME=$(mktemp -d) scripts/smoke.sh` on a fresh build, open Help in the test copy and read two corrected pages there (the help panel renders the bundled guide). Only a scratch home, the fake SDK if a session is needed.

## User guide and changelog

The pages of `docs/user/` that had a wrong statement (listed in the PR). `CHANGELOG.md`, `## Unreleased`: `- The guide was checked against the app and corrected where it was wrong.`

## Files

Owned and edited: see the frontmatter. Shared one-line edits: `docs/slices/STATUS.md` row; the dev log (`README.md`, or `docs/DEVELOPMENT.md` if 197 landed first): one line "The guide was checked against the code (slice 198)".

## Done when

The README rules of `docs/slices/README.md`, the `STATUS.md` row `done`, a LAND from `dozer-reviewer` (who checks every "Corrected" row against the code), then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
