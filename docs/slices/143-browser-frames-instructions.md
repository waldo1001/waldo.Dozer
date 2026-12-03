---
slice: 143
title: Browser instructions for element numbers and wait_for
parts: 143
depends: 139, 140, 141
owns.143: tests/browserFramesFlow.test.ts
edits.143: src/main/browser/server.ts, tests/browserServer.test.ts, docs/slices/STATUS.md, README.md
---

# Slice 143: Browser instructions for element numbers and wait_for

`queued`, released by waldo 2026-12-03. Depends on: 139, 140 and 141 (all parts done). Decisions: P10 and P18 of `138-browser-toolset-foundation.md` (decisions 1591-1611). One part. Not in
parallel with anything that edits `src/main/browser/server.ts`. It closes GitHub issue #20
(https://github.com/waldo1001/waldo.Claunes.Agents/issues/20).

## Goal

Every session and chat is told, in the browser's server instructions, to use element numbers and `wait_for`. One test and one smoke prove the whole case of
issue #20 end to end on the fixture: open a page whose app lives in a frame, wait for it, read it, untick a checkbox in a column that is scrolled out of view.

Out of scope, by name: any change to a tool; `read_table` and action results (142, not needed for the instructions); frames of another site (P13).

## Verified against the code (2026-12-03, dd2ae2c, and the specs of 138 to 141)

| Fact | Where | Consequence |
|---|---|---|
| `SESSION_TEXT` ends with `call read_page or screenshot before you click.`; `CHAT_TEXT` has the same sentence followed by ` Downloads are not available in a chat.`; `CHROME_TEXT` is appended last | `src/main/browser/server.ts:21-30` | B1 inserts one sentence right after `before you click.` in both. Slice 138 leaves these lines alone (138 B3). |
| The instructions are tested word for word | `tests/browserServer.test.ts:8-22` (T29) | The two constants in the test get the same sentence. |
| The texts are fixed by decision 1288 and were revised once for the page size (1378) | `DECISIONS.md` rows 1288, 1378 | P10 revises the wording again. |
| `read_page` numbers elements and stores the registry; `wait_for` exists; `click { element }` brings the element into view | `139-browser-read-frames.md` B1, B3; `140-browser-wait-and-scripts.md` B2; `141-browser-act-on-elements.md` B1, B2 | Step 0: `node scripts/slice-queue.mjs next --json` shows 139, 140a, 140b and 141 as done; `grep -n "wait_for" src/main/browser/toolset/waitFor.ts` and `grep -n "element" src/main/browser/toolset/click.ts` both hit. Otherwise stop: `blocked (139/140/141 not landed)`. |

## Behaviour

### B1. The sentence (`src/main/browser/server.ts`)

`FRAMES_TEXT` = ` read_page numbers the elements of the page and of its frames: click, type and scroll take such a number and bring the element into view
themselves. After an action that redraws the page, use wait_for instead of repeated screenshots.` (one line, one leading space, no line break).

`SESSION_TEXT` becomes its present text plus `FRAMES_TEXT`. `CHAT_TEXT` becomes its present text up to and including `before you click.`, then `FRAMES_TEXT`,
then ` Downloads are not available in a chat.` `browserInstructions` is unchanged, so `CHROME_TEXT` still comes last.

### B2. The landing

The PR that lands this slice has `Closes #20` on its own line in the body (P18). Nothing is posted on the issue by hand.

## Interfaces

None new. `browserInstructions(opts: { chat: boolean; chrome: boolean }): string` keeps its signature.

## Decisions

P10 and P18 in `138-browser-toolset-foundation.md`. Nothing new was left open.

## Tests (Red first)

- `tests/browserServer.test.ts` (edit, T29): the constants `SESSION` and `CHAT` of the test hold the new texts of B1 written out in full; the four existing assertions stay.
- T1 (new, same file): `browserInstructions({ chat: true, chrome: true })` contains, in this order, `before you click.`, ` read_page numbers the elements`, ` Downloads are not available in a chat.`, ` The mcp__claude-in-chrome__*`.
- `tests/browserFramesFlow.test.ts` T2: on the fake host, with scripted answers (a `ReadValue` holding element 12 `checkbox "Register Time"` in row `USER.J`, `state: 'checked'`, frame 1, `off: true`; the wait evaluate true; locate `{ kind: 'ok', x: 436, y: 342, label: 'checkbox "Register Time" in row "USER.J"' }`), the four calls `navigate { url: 'example.com', waitFor: 'USER.J' }`, `read_page {}`, `click { element: 12 }`, `wait_for { gone: 'Saving' }` answer in turn: a text ending `Found "USER.J" after 0 s.`; a text holding `12. checkbox "Register Time" in row "USER.J" [checked] at (` and `(frame 1) (off screen)`; `Clicked checkbox "Register Time" in row "USER.J" at (436, 342).` (when 142b has landed: that line first, more lines may follow, so assert `startsWith`); `"Saving" is gone after 0 s.`
- T3 (same file): `registeredBrowserTools('read')` holds `read_page` and `wait_for`; `registeredBrowserTools('action')` holds `click`, `type`, `scroll`, `navigate`, `run_javascript`.

**Mutation (named `M-chat-order`):** in `CHAT_TEXT`, put `FRAMES_TEXT` after the downloads sentence. T1 must fail.

## Smoke

The build, server and launch lines of slice 138's Smoke (fixture folder `scripts/fixtures/browser-frames`, port 8765, test copy on 9333, profile
`Test-Browser`). Results with `node scripts/read-window.mjs 9333`, the page with `node scripts/eval-window.mjs 9333 '<expression>' 8765`. No seeding: the
numbers come from `read_page`.

1. `browser call navigate {"url":"http://127.0.0.1:8765/","waitFor":"USER.J"}`: the result ends with a line starting `Found "USER.J" after`.
2. `browser call read_page {}`: find the line `<N>. checkbox "Register Time" in row "USER.J" [checked] at (...) (frame 1) (off screen)` and note `<N>`.
3. `browser call click {"element":<N>}`: starts with `Clicked checkbox "Register Time" in row "USER.J" at (`; the page expression `document.getElementById("app").contentDocument.querySelectorAll("tbody input")[9].checked` is `false`.
4. `browser call read_page {}`: the same line now reads `[unchecked]` and has no `(off screen)`.
5. `browser call scroll {"dy":0,"dx":-5000,"element":<N>}`: starts with `Scrolled region "grid scroller" (frame 1) to (0, ` and ends with `At the left end.`

That is the acceptance case of issue #20 in three tool calls after the load.

### Manual steps for waldo

- M1: in the installed app, ask a session to open Business Central page 119 in a sandbox (sign in in the Browser tab when the result says `Sign-in:`), untick `Register Time` for your own user, check it, and tick it again. Expect no `run_javascript` call and at most 6 browser tool calls after the sign-in.
- M2: tell Stéphane Delbaere which version holds the fix once it is released; the issue closes by itself with the landing PR.

## Files

Owned and edited: the frontmatter. `README.md`: one line in the browser paragraph ("apps in frames: element numbers, wait_for, console-mode scripts; issue
#20").

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke passed; `M-chat-order` made T1 fail and was reverted; README and the STATUS row updated;
`claunes-reviewer` returned LAND; landed with `Slice 143:` in the title and `Closes #20` in the PR body.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
