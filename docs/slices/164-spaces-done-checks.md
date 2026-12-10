---
slice: 164
title: Done check marks on Spaces sessions
depends: 160
notWith:
owns.164: src/renderer/src/spaces/sessionDone.ts, tests/spacesSessionDone.test.ts
edits.164: src/renderer/src/nested/NestedRows.tsx, src/renderer/src/nested/nested.css, src/renderer/src/spaces/SpacesSection.tsx, docs/user/spaces.md, CHANGELOG.md
---

# Slice 164: Done check marks on Spaces sessions

`queued`, released by waldo 2026-12-10 (P1-P7 = decisions 1861-1867). Depends on: 156a, 160 (done). Decisions: 78, 1781-1792 (slice 156), 1845-1848 (slice 160) stand; P1 amends decision 1782 (156 P2:
"Scheduled runs only"); P1-P7 below add to them. Owns: see the frontmatter. One part, renderer only.

## Goal

waldo can mark a session Done straight from its row under a space in the sidebar, with the same check mark, tooltips, hover rule and failure
note as a run in the Scheduled section (slice 156a, 160).

Out of scope (P2, P4): a "mark all finished sessions done" check on the space header; check marks in the Chats section; checks on rows of
another Mac (remote rows) and on a Done parent row that stays for its open child; any main-process, IPC or contract change.

## Verified against the code (2026-12-10, commit b55c684)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The open session rows of a space are rendered by `NestedRows`, one `<button className="sp-session ...">` per local row, hook-free | `src/renderer/src/nested/NestedRows.tsx:37-68` | The check is added here; no button in a button, so a local row becomes a `div` wrapper with two buttons, as `ScheduledSection` did |
| A remote row is its own `RemoteRowButton` | `NestedRows.tsx:20-31` | Untouched; no check (P2) |
| A Done parent kept for its open child is a row with `status === 'done'` and class `done-parent`, its click opens history | `NestedRows.tsx:49-55` | No check on it (P2) |
| `SpacesSection.tsx` is the only caller of `NestedRows` in `src`; five tests render it without new props | `grep -rn NestedRows src tests`: `SpacesSection.tsx:172`; `tests/{nestedTreeView,runningBadge,spacesRemoteRows,unreadBadge}.test.ts`, `sessionLinksMenu.test.ts:94` (comment) | The check renders only when `onMarkDone` is passed, so these tests keep their markup |
| The Scheduled run check: `div.sch-run-row{ selected}` holding the run button and `button.sch-done-btn` with `<UiIcon name="done" />`; title/aria-label `Mark done`, else `Only a session that is not working can be marked done`, or `BUSY_LABEL` while busy; disabled when `!canMarkDone(status) \|\| busy` | `src/renderer/src/schedules/ScheduledSection.tsx:87-101` | Same markup shape, strings and rule here (P3) |
| `canMarkDone`, `BUSY_LABEL` (`Marking done…`), `createDoneRunner`, `markRunsDone`, `DoneResult` are exported from the schedules model; the runner refuses a second run for the same key while one runs and skips/forgives a session that is Done already | `src/renderer/src/schedules/doneChecks.ts:4-8, 19-37, 40, 50-69` | Reused by import, not copied; the runner key is the session id (P5) |
| The Scheduled container wires the runner with `api.sessions.markDone`, `isDone` from a ref of the latest statuses, busy in a `Set` state | `ScheduledSection.tsx:141-170` | `SpacesSection` does the same, see rule 4 |
| `markDone` in main throws while working or waiting | `src/main/sessions/manager.ts:849-851` | A throw becomes the failure note (P6) |
| The check visibility CSS lives in `schedules.css` under `.sch-*` selectors | `src/renderer/src/schedules/schedules.css:120-157` | Spaces gets its own `.sp-session-row` / `.sp-done-btn` rules in `nested.css`, same values |
| `.sp-session` is `display: flex; width: 100%` | `src/renderer/src/spaces/spaces.css:180-192` | Inside the flex wrapper the row button gets `flex: 1; min-width: 0` |
| `SpaceBlock` renders `NestedRows` then the expanded `Done (n)` group; the block state that must survive a refresh lives in `SpacesSection` (`startOn`, slice 135b comment) | `src/renderer/src/spaces/SpacesSection.tsx:172-197, 225-226` | Notes and busy live in `SpacesSection` and go to `SpaceBlock` as props; the note renders right after `NestedRows` |
| Guide step 2 of `docs/user/spaces.md` | `docs/user/spaces.md:14` | The guide sentence goes after it (P7) |

## Behaviour

1. **Model**, new `src/renderer/src/spaces/sessionDone.ts` (pure, no React):
   - `export function sessionDoneNote(result: DoneResult): string | null`: `null` when `result.failed === 0`, else
     `` `Could not mark 1 session done: ${result.error ?? 'unknown error'}` `` (always one session: a click marks one row).
2. **Row**, `NestedRows.tsx`. `NestedRowsProps` gains two optional props (Interfaces). When `onMarkDone` is **not** given, the markup is exactly
   as today. When it is given, every local row whose `status !== 'done'` (so not a done-parent), child rows included (P2), renders as:
   `<div className="sp-session-row{ selected}">` (`selected` when `s.id === activeId`) holding (a) the existing row button, unchanged
   (classes, click, right-click menu, badge, child mark, title), and (b) `<button className="sp-done-btn" title={label} aria-label={label}
   disabled={!canMarkDone(s.status) || busy} onClick={() => onMarkDone(s.id)}><UiIcon name="done" /></button>`, where
   `busy = busyIds?.has(s.id) ?? false` and `label = busy ? BUSY_LABEL : canMarkDone(s.status) ? 'Mark done' : 'Only a session that is not
   working can be marked done'`. The done-parent row and remote rows stay a bare button, no wrapper, no check.
3. **Visibility**, appended to `nested.css`, same values as `schedules.css` (P3): `.sp-session-row { display: flex; align-items: center }`,
   `.sp-session-row > .sp-session { flex: 1; min-width: 0 }`; `.sp-done-btn` 20x20 px, no border, transparent background, `color:
   var(--muted)`, `visibility: hidden`, `flex: none`; visible under `.sp-session-row:hover .sp-done-btn`, `.sp-session-row:focus-within
   .sp-done-btn`, `.sp-session-row.selected .sp-done-btn`; `.sp-done-btn:hover:not(:disabled)` gives `color: var(--text)` and `background:
   var(--hover)`; `.sp-done-btn:disabled` gives `opacity: 0.35` and `cursor: default`. Copy the remaining declarations (padding, radius,
   display, centering) from `.sch-done-btn` in `schedules.css` so the two look the same.
4. **Container**, `SpacesSection` (the exported component, not `SpaceBlock`):
   - state `doneNotes: ReadonlyMap<string /* space path */, string>` and `doneBusy: ReadonlySet<string /* session id */>`;
   - a `statusRef` of the latest status per session id built from every `space.active` of `spaces` (as `ScheduledSection.tsx:144-145`);
   - a `createDoneRunner` in a ref, `markDone: (id) => api.sessions.markDone(id)`, `isDone: (id) => statusRef.current.get(id) === 'done'`,
     `onBusy` adds/removes the session id in `doneBusy`, `onResult` does nothing;
   - `markSessionDone(spacePath, sessionId)`: `const p = runner.run(sessionId, [sessionId])`; when `p !== null`, on resolve set
     `doneNotes[spacePath] = sessionDoneNote(result)` when that is a string, else delete `doneNotes[spacePath]` (P6).
   - `SpaceBlock` gets `doneNote: string | undefined`, `doneBusy: ReadonlySet<string>`, `onMarkDone(sessionId: string): void` (bound to its
     space path) and passes `onMarkDone` and `busyIds={doneBusy}` to `NestedRows`.
5. **Failure note** (P6): in `SpaceBlock`, directly after `<NestedRows …/>` and before the `Done (n)` group, when `doneNote !== undefined`:
   `<p className="sidebar-note sp-done-error" role="alert">{doneNote}</p>`. Not remembered: a reload clears it; the next successful check click
   in that space clears it.
6. Clicking a check does not select the row and does not change the selected session (it is a sibling button, not inside the row button). A
   Done session leaves the live rows and shows in the space's `Done (n)` list when it is expanded, as with the header **Done** button.

## Interfaces

```ts
// src/renderer/src/spaces/sessionDone.ts
import type { DoneResult } from '../schedules/doneChecks'
export function sessionDoneNote(result: DoneResult): string | null

// src/renderer/src/nested/NestedRows.tsx, added to NestedRowsProps
  /** Slice 164: when given, each local row that is not a Done parent gets a Done check mark. */
  onMarkDone?(sessionId: string): void
  /** Slice 164 (P5): sessions whose Done call runs; their check is disabled with `Marking done…`. */
  busyIds?: ReadonlySet<string>
```

## Decisions

Follows 78 (Spaces), 1781-1792 (slice 156: icon, strings, hover rule, failure note), 1845-1848 (slice 160: busy state, no false failure).
Asked of waldo 2026-12-10:

- **P1** (decision 1861) Spaces session rows get the Done check mark, same behaviour as a Scheduled run (amends 156 P2 for Spaces only).
- **P2** (decision 1862) Row scope: every local open row, child (↳) rows included. No check on a Done parent row, on rows of another Mac, or in Chats.
- **P3** (decision 1863) Same icon, tooltips, disabled rule and hover/focus/selected visibility as the Scheduled run check.
- **P4** (decision 1864) No "mark all" check on the space header.
- **P5** (decision 1865) While a row's Done call runs, that row's check is disabled with `Marking done…`; a double click sends one call; a session Done by the
  time a call fails is not a failure.
- **P6** (decision 1866) A failed Done shows a muted note under that space's rows: `Could not mark 1 session done: <error>`, cleared by the next successful
  click in that space or a reload.
- **P7** (decision 1867) Guide sentence and changelog line as in "User guide and changelog" below.

## Tests (Red first)

All in `tests/spacesSessionDone.test.ts`, rendering `NestedRows` with `renderToStaticMarkup` and walking the element tree like
`tests/nestedTreeView.test.ts:8-20`, summaries from `summary()` of `tests/overviewHelpers`:

- Rows `A` idle, `B` working, `C` idle child of `A`, plus a remote row, with `onMarkDone`: the markup holds exactly 3 `sp-done-btn` (A, B, C) and 3 `sp-session-row` wrappers; the remote row has none.
- A Done parent `P` (`status: 'done'`) with an idle child `C`, with `onMarkDone`: exactly 1 `sp-done-btn` (C); `P`'s row has class `done-parent` and no `sp-session-row` wrapper.
- With `onMarkDone`: `A`'s check has `title="Mark done"` and is not disabled; `B`'s (working) has `title="Only a session that is not working can be marked done"` and `disabled`; a `waiting` row is disabled too.
- With `onMarkDone` and `busyIds = new Set(['A'])`: `A`'s check is disabled with `title="Marking done…"`; `C`'s is not.
- With `onMarkDone = vi.fn()` and `onSelectSession = vi.fn()`: calling `onClick` of `A`'s check calls `onMarkDone('A')` once and `onSelectSession` not at all.
- With `activeId: 'A'` and `onMarkDone`: the markup contains `class="sp-session-row selected"` and `class="sp-session selected"`.
- Without `onMarkDone`: no `sp-done-btn` and no `sp-session-row` in the markup, and a single row renders `class="sp-session selected"` as its outer element (old markup).
- `sessionDoneNote({ failed: 1, error: 'busy' })` is `Could not mark 1 session done: busy`; `sessionDoneNote({ failed: 1, error: null })` is `Could not mark 1 session done: unknown error`; `sessionDoneNote({ failed: 0, error: null })` is `null`.
- `nested.css` (read as text) contains `visibility: hidden` within the `.sp-done-btn` rule and the selectors `.sp-session-row:hover .sp-done-btn`, `.sp-session-row:focus-within .sp-done-btn`, `.sp-session-row.selected .sp-done-btn`.
- The existing `tests/nestedTreeView.test.ts`, `runningBadge`, `spacesRemoteRows`, `unreadBadge` tests pass unchanged.

**Mutation:** in `NestedRows.tsx`, drop `!canMarkDone(s.status) ||` from the check's `disabled`. The test "`B`'s (working) check ... `disabled`" must fail.

## Smoke

`scripts/smoke.sh` with a scratch `CLAUNES_HOME` and scratch `--user-data-dir` (it sets both and `CLAUNES_TEST_COPY=1`), a `Test-Spaces` profile on
the fake SDK, a scratch git folder `$CLAUNES_HOME/work/demo` as space.

1. Start three sessions in `demo`; let two finish (idle), keep one working (fake SDK slow reply). Start a nested child from one idle session.
2. No check marks show until the mouse is over a row. Hover an idle row: a check in a circle at its right, tooltip `Mark done`. Click it: that
   row leaves the live rows; the selected session did not change; unfold the caret: it is in **Done (n)**.
3. Hover the working row: its check is dimmed, tooltip `Only a session that is not working can be marked done`; clicking does nothing.
4. Hover the child (↳) row: its check works the same.
5. Tab with the keyboard to a row: its check shows while the row has focus. The selected row always shows its check.
6. The Scheduled section's checks still behave as before (one run marked done from there).

**Manual steps for waldo:** none required.

## User guide and changelog

- `docs/user/spaces.md`, a new sentence at the end of step 2 (line 14), exactly: `Hover a session to see a check mark at its right: click it to
  mark that session **Done**. A session that is still working cannot be marked done. It moves to the space's **Done (n)** list.`
- `CHANGELOG.md` under `## Unreleased`, exactly: `- New: in the Spaces section, hover a session and click its check mark to mark it Done, as in the Scheduled section.`

## Files

- Owns `src/renderer/src/spaces/sessionDone.ts`, `tests/spacesSessionDone.test.ts`.
- Edits `src/renderer/src/nested/NestedRows.tsx` (two props, the wrapper and check), `src/renderer/src/nested/nested.css` (append),
  `src/renderer/src/spaces/SpacesSection.tsx` (container state, runner, `SpaceBlock` props, the note), `docs/user/spaces.md` (one sentence),
  `CHANGELOG.md` (one line).
- `src/renderer/src/schedules/doneChecks.ts` is imported, not edited.

## Done when

The README rules hold, `npm test`, `npm run typecheck` and `npm run build` pass, the mutation was seen to fail its test, the smoke steps were
seen, the `STATUS.md` row says done, `claunes-reviewer` returned LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
