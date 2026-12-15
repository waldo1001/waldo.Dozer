---
slice: 179
title: Agents redesign: the Lines tab
parts: 179
depends: 176
owns.179: src/renderer/src/brain/lenses/lines/**, tests/agentLines.test.ts, tests/agentLinesUsage.test.ts, tests/agentLinesView.test.ts
---

# Slice 179: Agents redesign: the Lines tab

`queued`. Depends on: 176. Decisions: 1129, 1131, 1135, 1137, 1138, 1141, 1937, 1938, 1942-1944, 1957 and P1-P14 (1986-1999) of `176-agents-redesign-base.md`. May run in
parallel with 178.

## Goal

The **Lines** tab shows in one picture which session runs on which account and in which space, what waits for you, and how long the usage lasts: an account
is a railway line, a space a platform, a session a train, the usage the track ahead. Out of scope: Planets (178), changes to main, dragging, zooming.

Design reference: `176-agents-redesign/mockup.dc.html`, functions `net`, `homeVals`, `paintHome` and `mark`, and its CSS `.train .plat .sign .cap .wag .g .act`;
`176-agents-redesign/spec-sheet.dc.html`. Where the mockup and this text differ, this text wins.

## Verified against the code (2026-12-15, ebf0668, plus what 176 adds)

| Fact | Where | Consequence |
|---|---|---|
| Sessions, accounts, links and order come from `toBrainModel`; neurons sort by start time, then id | `src/renderer/src/brain/model.ts` (`toBrainModel`) | The same sessions as the other tabs. |
| `groupOf`, `orderGroups`, `foldGroup` give the spaces, at most 8, then `Other spaces`, `Chats` | `lenses/groups.ts:8-41` | The platforms. |
| `toQuota` gives `percent`, `hitAt`, `resetsAt`, `projection`, `status` per account that has samples | `lenses/quota/quota.ts:38-106` | The usage ahead; no second projection. |
| `useSamples` reads samples and never fetches usage | `lenses/quota/useSamples.ts:6-9` | Decision 1141 holds. |
| `accountIndex` gives the account order and colour slot | `lenses/colors.ts:29-33` | The rows. |
| `BrainPanel` opens for any tab that calls `onOpen` | `BrainScreen.tsx` (`brain-lens-area`) | A click opens the chat. |
| `LensTooltip` stays inside `#brain-lens-body` | `lenses/Tooltip.tsx:22-30` | Hover box. |
| `agentState`, `stateNote`, `createFrameLoop`, `heldButtons`, `fitsLine`, `useHeld`, `HeaderTools`, the tokens | `176-agents-redesign-base.md` B1, B6 | Used as they are. |

## Behaviour

**B1 Layout** (`lines/lines.ts` `layoutLines`, pure, px). `W`, `H` = the stage.
1. Platforms = the groups with a session shown, in `orderGroups` order. `many` = more than 5. Left zone `L` 176, or 156 when many; right zone 264, or
   232 when many; `R` = contentW - right zone.
2. Folded platform: only when many and every session in it is idle, stopped or done: 76 wide, glyphs only, trains 32 wide. The others share the rest
   equally, at least 160 each. `contentW = max(W, L + right zone + the minimum widths)`; wider than `W` scrolls sideways.
3. Rows = accounts with a session shown, `accountIndex` order, an unknown account last (rail `--muted`, name `Unknown account`). Cell = row and platform.
4. In a cell: model order, a nested session right below its parent and indented 22 (not when folded). Heights: held (waiting, error, limit) 90, idle,
   stopped and done 28, else 34; 8 between. A train is `platform - 52` wide (`- 45` when many), starts 26 (19) from the platform's left. Under 160 wide: `tight`.
5. Row height = its highest cell, at least 44. Cells centre on the row's middle, the main rail.
6. When the rows do not fit (`66 + sum + 12 per row > H`): two or more idle, stopped or done sessions of one unfolded cell become one 28 px train `<n> parked`,
   aria `Show <titles>`; a click unfolds that cell until the screen closes. Still too high: the stage scrolls down.
7. Space between rows: `(H - 66 - sum) / rows`, at least 12, at most 60; half of it above the first row.

**B2 Head** (sticky, 66 high, background `--bg`). Captions at 5: `Accounts`, `Spaces`, `Usage ahead`, 13 semibold with a hairline to the zone's end. Signs from 28, 36
high, 16 semibold (folded 12); a held platform adds the diamond glyph and the number that waits for an answer. Hour labels `now` and `HH:MM` at 60, 120 and 180
minutes, with 1 px lines down the stage. Platform fill `--platform`, edge `--platform-line`, corner as `.brain-card`.

**B3 Account.** Percent 26/30 (`<n>%`, `n/a` without figures), name 14 bold with a 16 by 6 swatch, runtime 12 muted.

**B4 Trains** (real buttons, DOM order row, platform, train).

| State | Look | Right side |
|---|---|---|
| working | solid edge `--st-working`, solid dot | 5 by 9 wagons, one per running task, at most 5; tokens when wider than 160 |
| quiet | 2 px dashed edge, broken ring | minutes |
| idle | muted text, small dot | `idle` |
| stopped | as idle, a 6 px square | `stopped` |
| done | dashed edge, hollow ring; glyph and edge fade 100% to 35% over 10 minutes | `done` |
| waiting | block `--st-needs-fill`, text `--st-needs-ink`, diamond | title, wait time, command or text, buttons |
| error | 3 px `--st-error` edge, tilted -1.6 degrees, cross; not tilted on high contrast | the same |
| limit | striped grey | the same |

- Line two of a held train, mono 12, one line, cut with `...` by CSS, whole text as `title`: `whole` when set, else `n.text`. `fits` = `fitsLine(whole, innerWidth,
  measureText in the mono font)`; buttons from `heldButtons` (P1). Wait time `<n>m`, from 60 minutes `<n>h`, rounded down. An `act` failure replaces line two, in `--st-error`
  on error and limit trains and in the train's ink on a waiting one.
- The title button of a held train and every other train call `onOpen`. Unread: a 9 px `--accent` dot, top right, 5 outside.
- Hover on a train, 300 ms: `LensTooltip` with the title, `metaLine(n)`, `n.text`.
- **Needs me only**: the other trains and their rails at 22%; they stay clickable.
- No session: rails of every live account, no platforms, and `No open sessions. Start one with Cmd+N.`

**B5 Rails** (`lines/paint.ts`, canvas, under the trains). Main rail 7 px in the account colour; a 5 px siding leaves it in a 20 px curve for each train off the
middle; a 16 px station ring at the account. Beside a working train gaps of 7 in 16 run over 14 px on both sides, 14 px per second. A held train has a mast 13
right of it, 3 wide, with the state's glyph 14 across; waiting adds a halo of 34 across, 30%, 6% to 30% in 2.1 s with motion. An error lamp shifts 2 px, under half a
second, 5 times a minute. Parent and nested session in one cell: 5 px coupling, `--text` 60%. A `links` entry, or a parent in another cell: 2 px dots (2, 6),
`--text` 70%, on the right sides; not drawn when an end is folded or parked. One canvas loop from `createFrameLoop`; the still frame is `t = 1.3`.

**B6 Usage ahead** (`lines/usageAhead.ts` `usageAhead`, pure). 180 minutes from now over the right zone, 22 in, 40 from the end.

| Case, first match | Track | Text above | Text below |
|---|---|---|---|
| no card, no arcs | 40% strength to the edge | `usage unknown` | |
| percent >= 100 | none; buffer stop at now, sleepers to the reset | `used up` | `reset HH:MM` |
| `hitAt` before the reset and within 180 min | to `hitAt`, buffer stop 26 high, sleepers every 9 to the reset | bold `full HH:MM` | `reset HH:MM` |
| `hitAt` before the reset, later | to the edge | bold `full HH:MM` | `reset HH:MM` |
| no projection | to the reset or the edge | `Not enough data yet` | `reset HH:MM` |
| else | to the reset or the edge | `enough usage` | `reset HH:MM` |

A reset within 180 minutes is a 16 px ring in the account colour; later, or past the edge, no ring and the text stands at the right. `resetsAt` null: no text below. A
session without figures in the samples but with `arcs` uses `arcs[0]` for the percent and the case `no projection`.

**B7** `ready.ts` becomes `READY = true`. Text meets 4.5:1 on every theme; nothing is said by colour alone.

## Interfaces

```ts
export interface LineTrain { id: string; kind: 'session' | 'parked'; neuron: BrainNeuron | null; parkedIds: SessionId[]; state: AgentState; row: number; col: number; x: number; y: number; w: number; h: number; cy: number; folded: boolean; tight: boolean }
export interface LineLayout { contentW: number; contentH: number; L: number; R: number; cols: { id: string; label: string; x: number; w: number; folded: boolean; waiting: number }[]; rows: { accountId: AccountId; mid: number; h: number }[]; trains: LineTrain[] }
export function layoutLines(input: { neurons: readonly BrainNeuron[]; groupOfId: ReadonlyMap<SessionId, string>; groups: readonly { id: string; label: string }[]; accountIds: readonly AccountId[]; width: number; height: number; unfolded: ReadonlySet<string> }): LineLayout
export interface UsageAhead { percent: number | null; trackTo: number | null; stopAt: number | null; resetAt: number | null; faint: boolean; above: string; strong: boolean; below: string }
export function usageAhead(card: QuotaCard | undefined, arc: number | undefined, now: number): UsageAhead
export function paintLines(c: CanvasRenderingContext2D, layout: LineLayout, view: { t: number; moving: boolean; palette: Palette; railOf(id: AccountId): string; ahead: ReadonlyMap<AccountId, UsageAhead>; links: readonly BrainLinkModel[]; needsOnly: boolean }): void
export function LinesLens(props: LensProps & { width?: number; height?: number }): React.JSX.Element
```

Minutes in `UsageAhead` count from now. `width` and `height` are for tests, as `MapLens` has them.

## Decisions

As 176: P1-P14. No new ones.

## Tests (Red first)

- `agentLines.test.ts`: 2 accounts, 3 spaces, 1280 x 700: 3 platforms `(1280 - 176 - 264) / 3` wide, 2 rows, no overlap between two trains.
- `agentLines.test.ts`: 6 spaces, one with only idle sessions: that one is 76 wide, `L` 156; with 5 spaces nothing folds.
- `agentLines.test.ts`: a held train 90 high, idle 28, working 34; a nested session right below its parent, 22 further.
- `agentLines.test.ts`: height 300, 4 idle in one cell: one train `4 parked`; with that cell in `unfolded`: 4 trains.
- `agentLines.test.ts`: 12 rows in 400 px: `contentH > 400`; 8 spaces in 900 px: `contentW > 900`.
- `agentLines.test.ts`: a ninth space is in `other`; a plain chat in `chats`; an unknown account in the last row.
- `agentLinesUsage.test.ts`: one case per row of B6, with the exact texts; a reset 200 minutes ahead gives no ring.
- `agentLinesView.test.ts` (static markup, 1280 x 700): a permission with `whole: 'npm test'` shows `Allow` and `Deny`; with 300 characters `Review` and `Deny`.
- `agentLinesView.test.ts`: an error shows `Open chat`, a limit `Hand over…`, a question `Answer`; a stopped session the word `stopped`.
- `agentLinesView.test.ts`: the captions `Accounts`, `Spaces`, `Usage ahead`; without sessions the empty text.
- `agentLinesView.test.ts`: every train is a `<button>` or holds one with the neuron's `aria` text.

**Mutation:** in `layoutLines`, use `>= 5` for `many`. The test "with 5 spaces nothing folds" must fail.

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

In the test copy (yellow banner), two `Test-*` profiles, three scratch spaces, one plain chat, six sessions on the fake SDK, one of them waiting for a permission. Agents opens
on **Lines**. Check: names of spaces on top and accounts left; the waiting train is the brightest thing; `Allow` on a short command lets it go on; `Review` opens the chat;
the gaps run only beside working trains and stop when the window loses focus. Repeat in Light, Dark, Claude, The Matrix and High contrast, at 1440 and 1000 px wide.
Restart with `SMOKE_RESTART=<pid>`: still Lines. Stop only its own pid.

Steps that need waldo's real sessions: see "Before release: waldo's check".

## Before release: waldo's check

Decision 1999 (P14 of 176). Landing on main does not wait for this; a version with the Lines tab does. The coder lists these steps in its report under "Manual steps for
waldo" and never ticks them. waldo does them in a copy built with `scripts/build-app-copy.sh`, on his own sessions, after quitting the running app and opening the copy.

1. Lines next to `176-agents-redesign/mockup.dc.html`, in waldo's own theme. The look is approved or the differences are listed.
2. A permission with a short command: the whole command shows, `Allow` lets the session go on. A long command: `Review`, and it opens the chat.
3. A session that works but did nothing for 10 minutes shows as quiet. If none occurs during the check, this step is skipped: the tests of 176 cover the rule.
4. With 10 or more real sessions the app stays under 5% of one core on this tab (decision 534).

Approved: the `STATUS.md` note `Waits for waldo's check before a release` becomes `Checked by waldo <YYYY-MM-DD>`. Not approved: no release with this tab; each point becomes a fix first.

## User guide and changelog

- `docs/user/agents.md`: a section `### Lines` first among the tabs: accounts left, spaces on top, the state looks, Allow only for a command that shows completely, the track on the right
  with the buffer stop and the reset ring, parked trains. Steps 1-3, the first lines and the keys name Lines as the first tab. `docs/user/shortcuts.md`: `1` to `7`.
- `CHANGELOG.md`: `- New: the Lines tab shows every session by account and space, with the usage that is left.`

178 edits the same guide pages: whoever lands second rebases and corrects the list of tabs and the key range.

## Files

Owned: the frontmatter. Shared, own lines only: `docs/user/agents.md`, `docs/user/shortcuts.md`, `CHANGELOG.md`, `STATUS.md`, `README.md`.

## Done when

README rules, the `STATUS.md` row (its note keeps `Waits for waldo's check before a release`), the review by `claunes-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs SDK, CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
