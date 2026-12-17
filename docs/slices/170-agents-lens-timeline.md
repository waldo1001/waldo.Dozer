---
slice: 170
title: Agents lens: Timeline
parts: 170
depends: 169
owns.170: src/renderer/src/brain/lenses/timeline/**, tests/brainTimeline.test.ts, tests/brainTimelineView.test.ts
---

# Slice 170: Agents lens: Timeline

`queued`. Depends on: 169 (history, `timelineSpan`, the tab frame, helpers). Decisions: P3, P5, P6, P9, P13, P18, P23, P24, P25, P27 of
`169-agents-lenses.md` (P<n> = decision 1929 + n). Owns: `src/renderer/src/brain/lenses/timeline/**` and its two tests. May run in parallel with
171, 172 and 173 (no shared files).

## Goal

The **Timeline** tab of the Agents screen shows one row per session over the last 2, 8 or 24 hours, coloured by state, so waldo sees what
happened while he was away and how long agents waited on him. Out of scope: history older than 24 hours, zooming or scrolling the time axis,
editing anything, other lenses.

Design reference: the `#timeline` tab of `docs/slices/169-agents-lenses/mockup.html`.

## Verified against the code (2026-12-14, 689a7e7; plus the interfaces slice 169 adds)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `api.brain.history(since)` returns changes since `since` plus the state at `since`; `brain:state` pushes each new change | `169-agents-lenses.md` A1.2, A1.6 | One call per span, then events. |
| `SessionStateKind` = the six statuses plus `limit` | `169-agents-lenses.md` Interfaces | Seven states to draw. |
| `AppSettings.timelineSpan: 2 \| 8 \| 24`, default 8, read in `useBrainData` | `169-agents-lenses.md` A3.2, B3.1 | The picker reads and saves it. |
| `LensProps` (model, summaries, accounts, profiles, spaces, chatFolder, light, now ticking every 15 s, onOpen) | `169-agents-lenses.md` Interfaces; `BrainScreen.tsx` `setNow` every 15 s (`src/renderer/src/brain/BrainScreen.tsx:197`) | Re-render on the tick. |
| `groupOf`, `orderGroups`, `foldGroup`, `STATE_COLOR`, `accountIndex`, `accountColor`, `clock`, `duration`, `LensTooltip` | `169-agents-lenses.md` B5, B6 | No own grouping, colours or formatting. |
| `accountOfSummary(summary, profiles, accounts)` finds the account of a summary | `src/renderer/src/accounts/labels.ts:68` | Account label and colour of a row. |
| `SessionSummary` has `startedAt`, `endedAt`, `parentSessionId`, `origin`, `trashedAt` | `src/shared/contracts.ts` `SessionSummary` | Row selection and nesting. |
| `lenses/timeline/ready.ts` exists with `READY = false`; `TimelineLens.tsx` is a stub taking `LensProps` | `169-agents-lenses.md` B1.2, B3.6 | This slice sets `READY = true` and fills the stub. |

## Behaviour

1. `timeline/useHistory.ts` `useHistory(spanHours: 2 | 8 | 24, now: number): SessionStateChange[]`: on mount and when `spanHours` changes,
   `api.brain.history(new Date(now - spanHours * 3_600_000).toISOString())`; then appends every `brain:state` event; a rejection leaves `[]`.
2. `timeline/timeline.ts` `toTimeline(input: { changes, summaries, accounts, profiles, spaces, chatFolder, since: number, now: number }): TimelineModel`
   (pure):
   - Rows: summaries with `origin === 'claunes'`, no `trashedAt`, that are not Done, or that have a `done` change at or after `since`
     (P6). Group with `groupOf` and `foldGroup`/`orderGroups` (cap 8, `Other spaces`, `Chats` last, P13, P14). Inside a group: top-level sessions
     by `startedAt` oldest first, each followed by its children (`parentSessionId`) by `startedAt`; a child title is prefixed `↳ ` (P27).
   - Segments of one row, from its changes sorted by `at`: change i runs from `max(at_i, since)` to `at_(i+1)` or `now`; a segment that ends
     before `since` is dropped. A `done` change ends the row: no segment after it, a `doneAt` marker at its time.
   - Unknown part (P23): from `max(startedAt, since)` to the first change's `at` (or to `now`, or the done time, when the session has no change)
     when that is later: one `unknown` piece.
   - Waits: every `waiting` segment (not `limit`) clipped to the span. `totalWait` = sum, `longest` = the longest with its session title.
3. `timeline/TimelineLens.tsx` draws one SVG filling the lens body width (`ResizeObserver`), height = rows:
   - Left label column 230 px: group header rows 20 px (`font-weight 600`), session rows 26 px: an 8 px dot in `accountColor` and the title
     (cut with an ellipsis at the column edge).
   - Time axis from `since` to `now`; ticks every 30 min (2h), 1 hour (8h), 3 hours (24h), labelled with `clock`; faint vertical grid lines.
   - Bars 14 px high, `rx 3`, 1 px gap at each end, fill `STATE_COLOR[state][light ? 'light' : 'dark']`; `limit` gets a 45° hatch pattern of 6 px
     stripes over its fill; `unknown` is a 1 px dashed line (`4 3`) in `STATE_COLOR.unknown` at bar centre; a `done` marker is a 2 px vertical
     line, bar height, in the text colour.
   - A dashed vertical `now` line at the right edge with the label `now` under it.
   - Hover on a bar: `LensTooltip` with `<title>`, `<state words> · <duration>`, `<clock(from)> - <clock(to)> · <account label>`; on an unknown
     piece: `<title>`, `No history recorded`. State words: `working`, `waiting for you`, `out of usage`, `idle`, `error`, `interrupted`, `done`.
   - A click on a row (label or any bar) calls `onOpen(id)` (P9).
4. Top of the lens body, left: the headline (P25): with waits
   `Since <clock(since)> agents waited on you <duration(totalWait)> in total; longest single wait <duration(longest)> (<title>).`, without
   `No agent waited on you since <clock(since)>.` Right: the span picker, `role="radiogroup" aria-label="Span"`, radios `2h` `8h` `24h`; a click
   sets the span at once and saves `api.settings.update({ timelineSpan })` (a rejection is ignored) (P5).
5. Empty (no rows): only the picker and the text `Nothing happened in the last <span>.` with `<span>` = `2 hours`, `8 hours` or `24 hours`
   (P24). No headline.
6. Legend under the chart: swatches `working`, `waiting for you`, `out of usage` (hatched), `idle`, `error`, `interrupted`, a line swatch
   `done`, a dashed swatch `no history recorded`, then `Account` and one dot plus label per account with a row.
7. `timeline/ready.ts`: `export const READY = true`.
8. `timeline/timeline.css`: styles under `.brain-timeline`; colours of text and grid from the app's CSS variables.

## Interfaces

```ts
// src/renderer/src/brain/lenses/timeline/timeline.ts
export interface TimelineSegment { from: number; to: number; state: SessionStateKind | 'unknown' }
export interface TimelineRow { id: SessionId; title: string; accountId: AccountId | null; segments: TimelineSegment[]; doneAt: number | null }
export interface TimelineGroup { id: string; label: string; rows: TimelineRow[] }
export interface TimelineModel { groups: TimelineGroup[]; totalWait: number; longest: { ms: number; title: string } | null }
export function toTimeline(input: {
  changes: SessionStateChange[]; summaries: SessionSummary[]; accounts: Account[]; profiles: Profile[]
  spaces: Space[]; chatFolder: string; since: number; now: number
}): TimelineModel
// src/renderer/src/brain/lenses/timeline/useHistory.ts
export function useHistory(spanHours: 2 | 8 | 24, now: number): SessionStateChange[]
```

## Decisions

All from waldo on 2026-12-14, recorded in `169-agents-lenses.md`: P3 (24 h history), P5 (span picker), P6 (grouped by space, open plus recent),
P9 (click opens the chat panel), P13 (`Chats`), P18 (`limit` state), P23 (dashed unknown part), P24 (empty text), P25 (headline), P27 (row order).

## Tests (Red first)

- `tests/brainTimeline.test.ts`: since 10:00, now 12:00, changes `s1` working 09:30, waiting 10:30, idle 11:00: segments working 10:00-10:30, waiting 10:30-11:00, idle 11:00-12:00.
- same file: a session started 10:20 whose first change is 10:50: an `unknown` piece 10:20-10:50 before it.
- same file: a session with no change, started 11:00: one `unknown` piece 11:00-12:00.
- same file: `done` at 11:15: no segment after 11:15, `doneAt` 11:15; a Done session whose `done` change is at 09:00 (before since): no row.
- same file: waits 10 min and 25 min in two sessions: `totalWait` 35 min, `longest` 25 min with that title; a `limit` segment is not a wait.
- same file: parent `p` started 10:10, child `c` (`parentSessionId: 'p'`) started 10:05, sibling `q` started 10:00: row order `q`, `p`, `↳ c`.
- same file: a chat (`projectPath` inside `chatFolder`) and a session in no space: groups end with `other` then `chats`.
- `tests/brainTimelineView.test.ts`: `renderToStaticMarkup(TimelineLens)` (api mocked) with the model above: the headline `Since 10:00 agents waited on you 35m in total; longest single wait 25m (Test-s2).`; a radiogroup `aria-label="Span"` with `8h` checked.
- same file: no rows, span 2: the text `Nothing happened in the last 2 hours.` and no headline.
- same file: no waits: `No agent waited on you since 10:00.`

Mutation: in `toTimeline`, start segments at `at_i` instead of `max(at_i, since)`. `tests/brainTimeline.test.ts` "segments" must fail (working
starts 09:30).

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

Test copy (yellow banner), `Test-smoke` profile, fake SDK, two sessions in two scratch folders; send a message in each, mark one Done.
Cmd+Shift+B, press `3`: tab `Timeline` is there and selected; two groups, each row starts with a short dashed piece or a green bar, the Done
row ends in a marker; hover a bar: title, state and times. Click `2h`, leave and come back: still `2h`. Click a row: the chat panel opens.
Stop only the test copy's own pid.

Manual steps for waldo: none.

## User guide and changelog

Nothing to write: `docs/user/agents.md` (section Timeline) and the changelog line come with 169b. If the behaviour above differs from what
169b wrote in the Timeline section, correct that section in this slice (add `docs/user/agents.md` to the edits and say so in the report).

## Files

Owns `src/renderer/src/brain/lenses/timeline/**` (`ready.ts`, `TimelineLens.tsx`, `timeline.ts`, `useHistory.ts`, `timeline.css`),
`tests/brainTimeline.test.ts`, `tests/brainTimelineView.test.ts`. No edits outside.

## Done when

README rules met, `STATUS.md` row 170 `done`, reviewed by `claunes-reviewer` (LAND), landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
