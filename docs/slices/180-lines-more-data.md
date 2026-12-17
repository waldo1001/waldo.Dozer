---
slice: 180
title: Lines: more data per train and the whole width
parts: 180
depends: 179
owns.180: src/main/brain/lastStep.ts, tests/brainLastStep.test.ts, tests/agentLinesMore.test.ts
edits.180: src/main/brain/snapshot.ts, src/shared/contracts.ts, src/renderer/src/brain/model.ts, src/renderer/src/brain/useBrainData.ts, src/renderer/src/brain/lenses/lines/**, tests/brainSnapshot.test.ts, tests/brainModel.test.ts, tests/agentLines.test.ts, tests/agentLinesUsage.test.ts, tests/agentLinesView.test.ts, docs/user/agents.md, CHANGELOG.md
---

# Slice 180: Lines: more data per train and the whole width

`queued`. Depends on: 179 (done). Decisions: 534, 1999 (P14 of 176), the decisions of 179, and P1-P11 below (2000-2010). Follows waldo's first look at Lines in a built
copy (2026-12-15): "not blown away, the visualizations are disappointing, seems to lack data".

## Goal

On the Lines tab the platforms use the whole width, an idle train says how long it has been idle, a busy train says what it is doing now, a space name never
breaks mid-word, and Usage ahead shows the known percent instead of `Not enough data yet`. Out of scope: Planets (its own follow-up after waldo's look, P11),
the other Agents tabs, the Quota tab's projection rule, storing last activity across restarts.

## Verified against the code (2026-12-15, e8f1abb)

| Fact | Where | Consequence |
|---|---|---|
| A platform folds to 76 px when more than 5 platforms and all its sessions are idle, stopped or done; only unfolded platforms share the rest. With every platform folded the rest is unused. | `src/renderer/src/brain/lenses/lines/lines.ts:130-141` | waldo's screenshot: 8 folded platforms, an empty gap up to Usage ahead. B1 changes the rule. |
| A folded train renders no title (`q.folded ? null : ...`). | `lines/LinesLens.tsx:178` | Stays for a folded train; folding becomes rare (B1). |
| Train heights: held 90, calm (idle, stopped, done) 28, else 34. | `lines.ts:59` `heightOf` | Working and quiet become 50 (B3). |
| `.lines-sign-name` has `overflow: hidden; text-overflow: ellipsis` but no `white-space: nowrap`, so it wraps. The sign already carries `title={c.label}`. | `lines/lines.css:73-77`; `LinesLens.tsx:242` | One CSS line (B4). |
| `stateNote` gives tokens for working, minutes for quiet, the state word otherwise; Planets uses it too. | `src/renderer/src/brain/lenses/agentState.ts:22-34` | Lines gets its own note function; `agentState.ts` is not edited. |
| Stopped is `look === 'interrupted'`, not an ended session. | `agentState.ts:16` | Its time comes from the last activity (the interrupt is its last event), not from `endedAt`. |
| Main stamps `lastActivityAt` (ms) on every live event except status, notice and prompt_suggestion; memory only. | `src/main/sessions/manager.ts:3631`, getter `brainLastActivity` at `:3692` | Sent for every open session (B2); after an app restart a session has none until it does something (P2). |
| The snapshot sends `lastOutput` (last top-level assistant text, 160 chars) and `quiet`; it is built in a pure function with injected `events` and `lastActivity`. | `src/main/brain/snapshot.ts:36-72` | `lastStep` and `activity` are added there (B2). |
| A `tool_use` block is `{ type: 'tool_use'; id; name; input }` inside an `assistant_message`; the Claude, Codex, Copilot and fake translators all emit it. | `src/shared/contracts.ts:551`; `grep -l "type: 'tool_use'" src/main/sessions` (translate.ts, codex/translate.ts, copilot/translate.ts, fakeMessages.ts) | One `lastStep` rule for every runtime. |
| `toolSummary(name, input)` is the one-line text of a collapsed tool card: Bash the command (60 chars), Read/Edit/Write/MultiEdit the `file_path`, NotebookEdit the `notebook_path`, MCP `server: tool`, others their first string input. | `src/shared/toolSummary.ts:26-60` | Reused; file paths cut to the file name (P6). |
| `redact(text)` masks secrets and returns the text unchanged when there are none. | `src/main/archive/index/redact.ts:49` | `lastStep` is redacted (B2). |
| The renderer re-reads the snapshot on `brain:changed` and every 60 s; tool events do not fire `brain:changed`. | `src/renderer/src/brain/useBrainData.ts:8, 46-48`; `manager.ts:3631` | 5 s while a session works (B5). |
| Done time: `doneAt` is when this renderer saw the session turn done, null when it was done before. | `src/renderer/src/brain/model.ts:36, 242` | `done <n>` only when `doneAt` is known. |
| Usage ahead: no card and no arc gives `usage unknown`; with a percent but no projection, `Not enough data yet`. | `lines/usageAhead.ts:25, 42` | The second case becomes `<n>% used` (B6). |
| `BrainSnapshot` has `links`, `pending`, `lastOutput`, optional `quiet`; it is forwarded to a remote window (decision 1959). | `contracts.ts:291-297` | New fields are optional: an older host sends none. |

## Behaviour

**B1 Width** (`lines.ts` `layoutLines`). `L`, the right zone and `many` stay as in 179. `avail = W - L - rightZone`, `share = avail / platforms`.
1. `share >= 160`: nothing folds; every platform is `share` wide.
2. `share < 160` and at least one platform is not calm (has a session that is not idle, stopped or done): the calm platforms fold to 76 as in 179; the others
   share the rest equally, at least 160 each; `contentW = max(W, L + rightZone + 76 * folded + 160 * open)`, wider scrolls sideways.
3. `share < 160` and every platform is calm: nothing folds; every platform is `max(share, 120)` wide; `contentW = max(W, L + rightZone + 120 * platforms)`.
4. The rest of 179 B1 (trains `platform - 52`/`- 45`, `tight` under 160, parking, rows) is unchanged. Folding no longer needs `many`.

**B2 Snapshot** (main, `snapshot.ts` `buildBrainSnapshot`, `lastStep.ts`). For every open session (as `lastOutput`):
1. `activity[id]` = ISO time of `deps.lastActivity(id)` when known; absent otherwise.
2. `lastStep[id]` = `lastStepOf(events)`: walk the events from the newest; skip events with `parentToolUseId`; the first `assistant_message` with a block decides:
   its last block of type `tool_use` or `text` (in block order). A `tool_use` gives `stepPhrase(name, input)`; a `text` block gives its text, whitespace collapsed,
   cut at 160 characters plus `…` (as `lastOutputOf`). Then `redact()`. Empty gives no entry.
3. `stepPhrase(name, input)`: `s = toolSummary(name, input)`; for Read, Edit, Write, MultiEdit and NotebookEdit `s` is cut to the part after the last `/` or `\`.
   An MCP tool (`mcp__` prefix) gives `s` alone (it already reads `server: tool`). Otherwise `s === ''` gives `name`, else `${name}: ${s}`.
   Examples: `Bash: npm test`, `Edit: lines.ts`, `Read: spec.md`, `Grep: TODO`, `github: create_pull_request`, `TodoWrite`.

**B3 Trains** (`LinesLens.tsx`, `lines/notes.ts`). Heights: held 90, calm 28, working and quiet **50**, parked 28.
1. Working and quiet trains have two lines. Line one: the title, and on the right as in 179 (wagons; tokens when wider than 160; quiet minutes). Line two: muted
   12 px, one line, cut with `...` by CSS, whole text as `title`: `lastStep` when present, else `n.text`.
2. Idle, stopped and done trains stay one line: the title and on the right `calmNote(n, now)`.
3. `calmNote(n, now)` (pure, `lines/notes.ts`): the word `idle`, `stopped` or `done`, then a space and `age(ms)` when its time is known and at least 60 s old;
   else the word alone. Time: idle and stopped `now - activityAt`; done `now - doneAt`. `age`: under 60 minutes `<n>m`, under 24 hours `<n>h`, else `<n>d`,
   rounded down. Examples: `idle`, `idle 3m`, `idle 2h`, `stopped 1d`, `done 14m`.
4. The hover card (179 B4) adds `lastStep` as a line after `metaLine` when present.

**B4 Signs** (`lines.css`). `.lines-sign-name` gets `white-space: nowrap`: one line, `...`, the whole name as tooltip (already set).

**B5 Refresh** (`useBrainData.ts`). While at least one session in the snapshot's summaries has `status === 'working'` and `document.visibilityState === 'visible'`,
the snapshot is re-read every 5,000 ms; otherwise every 60,000 ms as now. `SNAPSHOT_FAST_MS = 5_000`. The timer is re-armed when that condition changes; no
other refresh trigger is added.

**B6 Usage ahead** (`usageAhead.ts`). The case "no projection" reads above `<n>% used` (`Math.round(percent)`), not bold; track and `reset HH:MM` unchanged.
`Not enough data yet` no longer appears on Lines. The Quota tab is unchanged.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface BrainSnapshot {
  // ...existing...
  /** Slice 180 (B2): the newest top-level step of an open session: a tool phrase or the last assistant text; redacted. Absent from an older host. */
  lastStep?: Record<SessionId, string>
  /** Slice 180 (B2): when an open session last did something, when main knows it (memory only). Absent from an older host. */
  activity?: Record<SessionId, IsoDate>
}

// src/main/brain/lastStep.ts
export function stepPhrase(name: string, input: Record<string, unknown>): string
export function lastStepOf(events: readonly ChatEvent[]): string | undefined   // redacted

// src/renderer/src/brain/model.ts: BrainNeuron gains
  lastStep: string | null
  activityAt: number | null

// src/renderer/src/brain/lenses/lines/notes.ts
export function age(ms: number): string
export function calmNote(n: BrainNeuron, now: number): string

// src/renderer/src/brain/useBrainData.ts
export const SNAPSHOT_FAST_MS = 5_000
export function refreshEvery(snapshotWorking: boolean, visible: boolean): number   // 5_000 or SNAPSHOT_REFRESH_MS
```

## Decisions

Follows 534 (CPU), 1959 (remote forwarding: optional fields), 1999 (waldo's check before a release). Asked of waldo on 2026-12-15:

- P1 (2000): Fold only when the platforms do not fit at 160 each; when every platform is calm nothing folds (B1).
- P2 (2001): An idle train shows the title and how long it has been idle; without a known time (after an app restart) the plain word.
- P3 (2002): Working and quiet trains get a second line; idle, stopped and done stay one line.
- P4 (2003): The second line is the newest step: a tool phrase or the last assistant text, built in main.
- P5 (2004): The snapshot is re-read every 5 s while a session works and the window is visible.
- P6 (2005): File paths in a step show as the file name (`Edit: lines.ts`).
- P7 (2006): Time reads `<n>m`, `<n>h`, `<n>d`, rounded down; under a minute the word alone; done counts from when it turned done, stopped from its last activity.
- P8 (2007): Space names stay on one line with `...` and a tooltip.
- P9 (2008): Usage ahead shows `<n>% used` when there is a percent but no projection.
- P10 (2009): One part.
- P11 (2010): Planets is not in this slice; waldo looks at it first and a separate spec follows.

## Tests (Red first)

- `brainLastStep.test.ts`: `stepPhrase('Edit', { file_path: '/a/b/lines.ts' })` is `Edit: lines.ts`; `('Bash', { command: 'npm test' })` is `Bash: npm test`; `('mcp__github__create_pull_request', {})` is `github: create_pull_request`; `('TodoWrite', {})` is `TodoWrite`.
- `brainLastStep.test.ts`: events [assistant text `hello`, assistant tool_use Bash `npm test`] give `Bash: npm test`; [tool_use, then assistant text `done now`] give `done now`; a tool_use with `parentToolUseId` set is skipped.
- `brainLastStep.test.ts`: a Bash command holding a token pattern that `redact` masks comes back masked, not as typed.
- `brainSnapshot.test.ts`: an open session with `lastActivity` 1,000 gives `activity[id]` = `new Date(1000).toISOString()`; unknown gives no key; a done session gives neither `lastStep` nor `activity`.
- `agentLinesMore.test.ts`: `calmNote` for idle with activity 30 s ago is `idle`; 3 min `idle 3m`; 150 min `idle 2h`; 50 h `idle 2d`; no activity `idle`; done with `doneAt` 14 min ago `done 14m`; stopped with activity 1 day ago `stopped 1d`.
- `agentLines.test.ts`: 8 platforms, all calm, `W` 1620: none folded, all equal width, the last platform ends at `W - 232`.
- `agentLines.test.ts`: 8 platforms at 1620, one with a working session: the calm ones are 76, the working one `W - 156 - 232 - 7 * 76` wide.
- `agentLines.test.ts`: 4 platforms at 1280, all calm: none folded, each `(1280 - 176 - 264) / 4`.
- `agentLines.test.ts`: 12 calm platforms at 1280: none folded, each 120, `contentW` `156 + 232 + 1440`.
- `agentLines.test.ts`: a working train is 50 high, a quiet one 50, idle 28, held 90.
- `agentLinesView.test.ts`: a working neuron with `lastStep: 'Bash: npm test'` renders that text in a `.lines-step` element with `title="Bash: npm test"`; without `lastStep` it renders `n.text`.
- `agentLinesView.test.ts`: an idle neuron with `activityAt` 3 minutes ago renders `>idle 3m<`.
- `agentLinesUsage.test.ts`: a card with percent 66, `projection: null`, reset in 300 min gives above `66% used`, below `reset HH:MM`.
- `brainModel.test.ts` (or `brainUseData` via `refreshEvery`): `refreshEvery(true, true)` is 5,000; `(true, false)` and `(false, true)` are 60,000.

**Mutation:** in `layoutLines`, drop the "at least one platform is not calm" condition of B1.2. The test "8 platforms, all calm, `W` 1620: none folded" must fail.

## Smoke

`scripts/build-app-copy.sh --adhoc`, then `CLAUNES_HOME=$(mktemp -d) SMOKE_KEEP=1 SMOKE_APP=<that .app> scripts/smoke.sh <port>`; fake SDK, two `Test-*` accounts
and profiles, at least 7 scratch spaces, sessions mostly idle, one working (fake prompt that runs a tool). Check on Lines at 1600 and 1000 px wide: no empty gap
between the platforms and Usage ahead; no sign wraps mid-word; idle trains read `idle` then `idle 1m` after a minute; the working train has a second line with a
tool phrase that changes within about 5 s; an account with a percent and no projection reads `<n>% used`. Stop only your own pid.

## User guide and changelog

`docs/user/agents.md`, section `### Lines`:
- In the second paragraph replace "idle and stopped sessions are grey and say `idle` or `stopped`" with "idle and stopped sessions are grey and say how long they
  have been idle, such as `idle 2h`", and after "one small wagon per running task" add ", and a second line with what it is doing now".
- In the fourth paragraph replace "With many spaces, a space where nothing works folds to a narrow platform, and a window that is too small scrolls." with "The
  spaces share the whole width; only when they do not fit does a space where nothing works fold to a narrow platform, and a window that is too small scrolls.
  An account without enough history for a forecast shows how much it has used."

`CHANGELOG.md` under `## Unreleased`:
`- The Lines tab shows what each busy session is doing and how long the others have been idle, and uses the whole width.`

## Files

Owned: `src/main/brain/lastStep.ts`, `tests/brainLastStep.test.ts`, `tests/agentLinesMore.test.ts`, new `src/renderer/src/brain/lenses/lines/notes.ts` (under
179's `lines/**`, done). Edits: `snapshot.ts` (two fields), `contracts.ts` (add-only), `model.ts` (two neuron fields), `useBrainData.ts` (timer),
`lenses/lines/**`, the named tests, the guide and the changelog. Not touched: `agentState.ts`, Planets, the Quota tab.

## Done when

README rules, `STATUS.md` row `done` with the note `Waits for waldo's check before a release` (P14 of 176), the review by `claunes-reviewer`, then land.

**Manual steps for waldo** (before a release): on a built copy with his real sessions, Lines next to the screenshot of 2026-12-15: the width is used, idle times
read right, the busy line says what a session does, and CPU stays under 5% of one core with 10 or more sessions (decision 534) now that the snapshot refreshes
every 5 s.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
