---
slice: 107
title: Open count on the Chats and Scheduled headers
parts: 107
depends: 88, 103
owns.107: tests/sidebarOpenCount.test.ts
edits.107: src/renderer/src/shell/Sidebar.tsx, src/renderer/src/styles.css, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/schedules/model.ts
---

# Slice 107: Open count on the Chats and Scheduled headers

`queued`, released by waldo 2026-11-25. Depends on: 88 (Scheduled section), 103 (last edit of the Chats and Scheduled sections, 103b), both done. Decisions: 20, 1028,
1029; 1235-1241 (P1-P7 below, in order). Owns: `tests/sidebarOpenCount.test.ts`. Renderer only, one part.

## Goal

The `Chats` and `Scheduled` section headers in the sidebar show one muted number: how many of their sessions are not Done (open or unread).
At 0 there is no number. Waldo sees at a glance, also with a section collapsed, whether something there is still open.

Out of scope: the `Spaces` header (P3), schedule attention (`!`) and `Paused` (P4), any change to the rows, to Needs me, to the Agents or
Settings pills, or to main.

## Verified against the code (2026-11-25, 82ae267)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A session that becomes Done always gets `unread = false` | `src/main/sessions/manager.ts:780-785` (`mark_done` then `unread = false`), `:2104-2108` (quiet run: `unread = false`, `mark_done`) | "Unread or open" equals "not Done": one count (P1) |
| `chatsOf()` returns `live` = chats with `origin === 'claunes' && status !== 'done'`, the rows shown above `Done (n)` | `src/renderer/src/chats/model.ts:24-30` | The Chats count is `live.length`; no new rule |
| `ChatsSection` computes `{ live, done, doneCount }` with `useMemo` and renders `<SectionToggle id="chats" label="Chats" />` | `src/renderer/src/chats/ChatsSection.tsx:28`, `:44` | Pass `count={live.length}` there |
| `scheduledOf()` gives per schedule `openRuns` = runs with `status !== 'done'`; deleted schedules with an open run stay listed | `src/renderer/src/schedules/model.ts:27-37` | The Scheduled count is the sum of `openRuns.length` over the entries, the runs shown under the schedules |
| `ScheduledSectionView` returns `null` with no entries and renders `<SectionToggle id="scheduled" label="Scheduled" />` | `src/renderer/src/schedules/ScheduledSection.tsx:31-38` | Pass `count={openRunCount(entries)}`; no section, no count |
| `SectionToggle({ id, label })` is the header button of all three sections; label is a bare text child after the caret | `src/renderer/src/shell/Sidebar.tsx:25-36`; used by `SpacesSection.tsx:243` | Add an optional `count`; Spaces passes none and stays unchanged |
| `.section-head` is uppercase, 11.5px, 600, `color: var(--muted)`; `.section-toggle` is `display: flex; gap: 4px` | `src/renderer/src/styles.css:140-150`, `:167-183` | The number sits in the flex row after the label, in the header's own muted color |
| The only count pill today is the amber `.brain-pill` on Agents and Settings | `src/renderer/src/shell/Sidebar.tsx:58-75`, `src/renderer/src/brain/brain.css:326-334` | Not reused (P2): amber keeps meaning "needs you" |
| `ScheduledSectionView` tests render with `renderToStaticMarkup`, mocking `lib/api` and `ShellProvider` | `tests/schedulesSection.test.ts:1-14` | T4-T6 use the same setup |
| No test renders `ChatsSection` today (`tests/sidebarActionsView.test.ts:34-35` reads its source) | `grep -rln ChatsSection tests` | T7-T8 mock `OverviewProvider`, `ShellProvider`, `sessionLinks/useSessionRowMenu` and `lib/api` |

## Behaviour

B1. `SectionToggle` (`src/renderer/src/shell/Sidebar.tsx`) takes an optional `count?: number`. When `count` is a finite number above 0 it
renders, inside the button right after the label text:
`<span className="section-count" title="<n> open" aria-label="<n> open">{n}</span>`, with `<n>` the number as-is (no cap, P6), e.g.
`title="1 open"`. With `count` undefined, 0, negative or not finite: no span at all (P5). The caret, `aria-expanded`, `aria-controls` and
the click stay as they are.

B2. The number shows whether the section is expanded or collapsed (P5); it does not depend on `collapsedSections`.

B3. Chats (`src/renderer/src/chats/ChatsSection.tsx`, `ChatsSection`): `<SectionToggle id="chats" label="Chats" count={live.length} />`,
with `live` from the existing `chatsOf()` call. Done chats, history-origin chats and the `Done (n)` group never count.

B4. Scheduled (`src/renderer/src/schedules/model.ts`): new pure `openRunCount(entries)` = the sum of `entry.openRuns.length`.
`ScheduledSectionView` passes `count={openRunCount(entries)}`. A deleted schedule's open run counts (it is shown, decision 1028 rules
unchanged); `doneRuns`, `schedule.attention` and `schedule.paused` never count (P4).

B5. Look (`src/renderer/src/styles.css`, after `.section-caret`): a muted plain number, no pill, no background (P2):

```css
.section-count {
  margin-left: 4px;
  font-weight: 600;
  letter-spacing: 0;
  color: inherit;
}
```

The header is already uppercase, 11.5px and `var(--muted)` (`styles.css:140-150`), so `inherit` gives the muted color and follows
`.section-toggle:hover` to `--text` together with the label. No other CSS.

B6. Spaces passes no `count`; its header renders byte-identical to today (P3).

## Interfaces

```ts
// src/renderer/src/shell/Sidebar.tsx
export function SectionToggle({ id, label, count }: { id: SidebarSectionId; label: string; count?: number }): React.JSX.Element

// src/renderer/src/schedules/model.ts
/** Slice 107 (B4): the open runs shown in the Scheduled section, for its header count. */
export function openRunCount(entries: readonly ScheduledEntry[]): number
```

No change to `src/shared/contracts.ts`, IPC, preload or main.

## Decisions

Follows decision 20 (unread is a finished turn not opened yet), 1028 (Scheduled section, deleted schedules with open runs), 1029 (closed runs
under a schedule).

Choices asked of waldo (2026-11-25), released as decisions 1235-1241 in this order:

- P1. What counts: one count of sessions that are not Done ("anything unread or open"). Unread sessions are always not Done, so they are not
  counted twice. waldo: "One count, anything unread or open."
- P2. Look: a muted plain number right after the label, e.g. `SCHEDULED 1`, in the header's own color; not the amber pill (amber stays "needs
  you"), not brackets. waldo: Muted number.
- P3. Sections: only Chats and Scheduled; Spaces unchanged. waldo: Only Chats + Scheduled.
- P4. Scheduled counts only open runs; `!` attention and `Paused` do not add. waldo: Only open runs.
- P5. Shown always, expanded or collapsed; hidden at 0. waldo: Always.
- P6. No cap: the exact number. waldo: No cap.
- P7. Tooltip and screen-reader text `<n> open` (e.g. `1 open`) on the number, the same for both sections. waldo: '1 open'.

## Tests (Red first)

All in `tests/sidebarOpenCount.test.ts`, `renderToStaticMarkup`, mocks as in `tests/schedulesSection.test.ts:5-6` plus, for T7-T8,
`vi.mock('../src/renderer/src/overview/OverviewProvider', ...)` returning `{ summaries, selectedId: null, selectSession, openNewChat,
chatFolder, accounts: [] }` and `vi.mock('../src/renderer/src/sessionLinks/useSessionRowMenu', () => ({ useSessionRowMenu: () => ({ open:
() => undefined, element: null }) }))`. Summaries from `summary()` in `tests/overviewHelpers.ts`, schedules from `tests/schedulesHelpers.ts`.

- T1. `SectionToggle` `{ id: 'chats', label: 'Chats', count: 3 }` -> markup contains `<span class="section-count" title="3 open" aria-label="3 open">3</span>` after `Chats`.
- T2. `SectionToggle` with `count` 0, with `count` undefined, with `count: -1` and with `count: NaN` -> markup has no `section-count`.
- T3. `SectionToggle` `{ count: 123 }` -> the span text is `123` and `title="123 open"` (no cap).
- T4. `openRunCount(scheduledOf([a, b], runs))` with schedule a: 2 open runs + 1 done, schedule b: 1 open run -> `3`; with no runs -> `0`.
- T5. `openRunCount` with a deleted schedule that has 1 open run -> `1`; a paused schedule with attention set and no open run -> `0`.
- T6. `ScheduledSectionView` with one schedule and one open run -> markup contains `aria-label="1 open"`; with one schedule and only a done run -> no `section-count`.
- T7. `ChatsSection` with chatFolder `/chats`, two claunes chats there (one `working`, one `idle` with `unread: true`) and three `done` chats -> `title="2 open"`.
- T8. `ChatsSection` with only `done` chats and one `origin: 'external'` chat with `status: 'idle'` (`SessionOrigin`, `src/shared/contracts.ts:185`) -> no `section-count`.
- T9. `SectionToggle` `{ id: 'scheduled', label: 'Scheduled', count: 1 }` and `ScheduledSectionView` with one open run, both with `collapsedSections` containing `scheduled` (mock `useShell` per test) -> the count still renders (B2).
- T10. `SpacesSection` source unchanged: `SectionToggle id="spaces"` gets no `count` (read `src/renderer/src/spaces/SpacesSection.tsx`, assert the line `<SectionToggle id="spaces" label="Spaces" />`).

Mutation M1: in `SectionToggle` change the guard `count > 0` to `count >= 0` -> T2 fails (a `0` would render).

## Smoke

```
npm run build
CLAUNES_HOME=$(mktemp -d) CLAUNES_TEST_COPY=1 scripts/smoke.sh
```

In the test copy (yellow banner `Test copy`), with the dev fake SDK and a `Test-Smoke` profile: start a chat; the `CHATS` header shows `1`;
collapse it, the `1` stays; mark the chat Done, the number disappears. Add a schedule and `Run now`; the `SCHEDULED` header shows `1` while
the run is open. Print the window text and look for `CHATS1` / `SCHEDULED1` style header text. Stop only the smoke pid.

Manual steps for waldo: none beyond looking at the real app after the next release.

## Files

- Owned: `tests/sidebarOpenCount.test.ts`.
- Edits, one concern each: `src/renderer/src/shell/Sidebar.tsx` (`SectionToggle` count prop), `src/renderer/src/styles.css` (`.section-count`
  rule), `src/renderer/src/chats/ChatsSection.tsx` (one prop on the toggle), `src/renderer/src/schedules/model.ts` (`openRunCount`),
  `src/renderer/src/schedules/ScheduledSection.tsx` (one prop on the toggle).
- Shared: `docs/slices/STATUS.md` (row 107), `DECISIONS.md` (P1-P7 on release), `docs/slices/README.md` (row 107).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; M1 shown failing T2; smoke passed; STATUS row 107 `done`; `claunes-reviewer` returns
LAND; committed on main as `Slice 107: open count on the Chats and Scheduled headers`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
