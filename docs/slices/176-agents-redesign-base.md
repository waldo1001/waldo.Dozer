---
slice: 176
title: Agents redesign: theme colours, Quiet and the tab frame
parts: 176
depends: 169, 170, 171, 172, 173
owns.176: src/renderer/src/brain/lenses/agentState.ts, src/renderer/src/brain/lenses/frames.ts, src/renderer/src/brain/lenses/HeaderTools.tsx, src/renderer/src/brain/lenses/held/**, src/renderer/src/brain/lenses/lines/**, src/renderer/src/brain/lenses/planets/**, src/main/brain/wholeRequest.ts, tests/agentColors.test.ts, tests/agentState.test.ts, tests/agentFrames.test.ts, tests/agentHeld.test.ts, tests/brainWholeRequest.test.ts
edits.176: src/shared/themes.ts, src/shared/themeContrast.ts, src/shared/contracts.ts, src/main/brain/snapshot.ts, src/main/ipc/brain.ts, src/main/sessions/manager.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/brain.css, src/renderer/src/brain/model.ts, src/renderer/src/brain/useBrainData.ts, src/renderer/src/brain/lenses/lens.ts, src/renderer/src/brain/lenses/LensTabs.tsx, src/renderer/src/brain/lenses/LensBody.tsx, src/renderer/src/brain/lenses/colors.ts, src/renderer/src/brain/lenses/needs/NeedsLens.tsx, src/renderer/src/brain/lenses/quota/QuotaLens.tsx, src/renderer/src/brain/lenses/map/MapLens.tsx, src/renderer/src/brain/lenses/timeline/TimelineLens.tsx, tests/appSettings.test.ts, tests/brain*.test.ts, tests/themeRegistry.test.ts
---

# Slice 176: Agents redesign: theme colours, Quiet and the tab frame

`queued`. Depends on: 169-173 (done). Decisions: 534, 1129, 1132, 1138, 1141, 1931, 1936, 1939, 1941, 1950, 1958, and P1-P14 below (1986-1999). First of three:
179 (Lines) and 178 (Planets) depend on this one and may then run in parallel.

## Goal

Account and state colours on the Timeline, Needs me, Quota and Map tabs come from the theme, and everything Lines and Planets share is ready: the
tokens, the states with Quiet, the whole command of a request, the held-session buttons, the 15 fps loop and two hidden tabs. Out of scope: the
Lines picture (179), the Planets picture and the removal of the old Accounts and Spaces canvas (178; that canvas keeps its own colours until
then), the layout of the four other tabs, the chat's permission card, the Allow button of the Needs me tab.

Design reference (look, not code to copy): `176-agents-redesign/mockup.dc.html` and `176-agents-redesign/spec-sheet.dc.html`.

## Verified against the code (2026-12-15, ebf0668)

| Fact | Where | Consequence |
|---|---|---|
| `Palette` has no account, needs-you or runtime colours; all 15 palettes are made by `palette(...)` | `src/shared/themes.ts:22-66` | A new field, filled in `palette()` (B1). |
| `applyRecipe` spreads the palette | `src/shared/themeRecipe.ts:109-117` | Custom themes get the colours of their base. |
| Account and state colours are fixed hex pairs for dark and light | `lenses/colors.ts:4-27` | Replaced for the four tabs (B2). |
| The Map computes text ink from a `#RRGGBB` fill | `lenses/map/map.ts:56` | Colour helpers return hex, not `var(...)`. |
| The radar writes account labels in the account colour | `lenses/needs/NeedsLens.tsx` (`className="brain-needs-account" fill={color}`) | Labels become `var(--text)`: account colours are 3:1, not 4.5:1. |
| `BrainPending.text` is JSON cut at 300 characters: `Bash: {"command":"..."}` | `src/main/sessionLinks/view.ts:138-142`; `src/main/brain/snapshot.ts:30-34` | The renderer cannot know the whole command; main sends it (B4). |
| A Codex command request is `CodexCommand {command, cwd, reason}`; a Copilot one `CopilotRequest {kind:'shell', command, canOfferSession?}` | `src/main/sessions/codex/approvals.ts`; `src/main/sessions/copilot/runner.ts` (`cardOf`) | B4 knows three shapes. |
| Every live event goes through `append()`; history is put in `events` directly | `src/main/sessions/manager.ts:3609, 3832` | One place to stamp activity (B3). |
| No last-activity time exists | `grep -rn lastActivity src` finds only `remote/spaceMatch.ts` | New, memory only. |
| The snapshot is read again only on `brain:changed`, which tool events do not fire | `useBrainData.ts`; `manager.ts:3631` | A 60 s refresh (B3). |
| `brain:snapshot` is forwarded to a remote window | decision 1959 | New fields are optional: an older host sends none. |
| Every settings write stores all settings, so `brainLens: 'accounts'` may be a default | `src/main/appSettings/store.ts:79` | A new key tells a choice from a default (B5). |
| The motion gate answers for the setting, Reduce motion, focus and visibility | `src/renderer/src/theme/motion.ts:11-13` | The loop listens to it (B6). |

## Behaviour

**B1 Tokens** (`src/shared/themes.ts`). `Palette` gets `agents: AgentColors` (Interfaces). `palette()` takes it as a last parameter. `needs`
defaults to `warn`, `needsFill` to `warn`, `needsInk` to `bg`. Runtime colours by scheme: light `#C9542C #0A8C72 #7050D6`, dark
`#EE8862 #34C9A6 #AC8EFF` (Claude, Codex, Copilot). `paletteVars` adds `--st-needs`, `--st-needs-fill`, `--st-needs-ink`, `--acct-1` ..
`--acct-8`, `--rt-claude`, `--rt-codex`, `--rt-copilot`.

| Palette | needs | needsFill | needsInk | accounts 1-8 |
|---|---|---|---|---|
| light | default | #ffb62e | #2b1a00 | #305eb7 #9e366f #536f02 #076c92 #964d09 #724aab #0b764d #a8353a |
| dark | default | default | default | #5283e0 #c65b93 #729513 #0892c4 #c9690c #956ed2 #019f68 #d15b5c |
| claudeLight | default | #f0a93b | #2b1a05 | #1d5f8a #5e4a9c #7a4a14 #1f7a74 #9e366f #536f02 #305eb7 #a8421f |
| claudeDark | default | default | default | #8fc4e8 #c3b0ee #d9b48a #7fd0c8 #e8a0c4 #a9c46a #8fa8f0 #e8987a |
| ifacto | default | default | default | #4ea8de #c792ea #58bb73 #0dcaf0 #f08bb4 #a9c94a #8fa2ff #e0a080 |
| highContrastLight | default | #ffc400 | #000000 | #0038a8 #5a2ca0 #00505c #8f0000 #7a0050 #3d5200 #004d8a #6b3a00 |
| highContrastDark | default | default | default | #7fb8ff #c9a8ff #5cf0e6 #ffb8b8 #ff9ce0 #c8f06a #a8c0ff #ffc890 |
| nightShift | default | default | default | #b0a080 #c29ac9 #8fbfa8 #d9925a #d98a9a #b4b860 #9ab0d0 #c8a090 |
| solarizedLight | #a8480a | #f0a040 | #1f1200 | #18669f #b02a66 #1a7a72 #5a5fb8 #5f6f00 #8a4a9a #2a7a4a #8a5020 |
| solarizedDark | #ee8040 | #ee8040 | #00212b | #4fa8e8 #f070a8 #2fbfb5 #9a9fe8 #a4b800 #c98ae0 #5cc48a #e0a080 |
| nord | default | default | default | #88c0d0 #c3a3bd #8fbcbb #dc9a85 #81a1c1 #a3be8c #d8a0b8 #b0b8e0 |
| dracula | default | default | default | #8be9fd #ff79c6 #ffb86c #bd93f9 #50fa7b #9ab0ff #ff9a8a #d0d870 |
| matrix | default | default | default | #3dff7a #b4ffcc #1fb855 #7dffb0, then the same four again |
| eighties | #fff2d6 | #fff2d6 | #0d0800 | #ffb000 #ffe0a3 #cc8d00 #ffd27a, then the same four again |
| tomorrow | default | default | default | #3de0ff #b08cff #4dffc3 #ff9ce0 #7fb8ff #c8f06a #ff9a70 #e0b0ff |

Floors, on `bg` and `surface`: `needs` as text and `needsInk` on `needsFill` 4.5 (7 on high contrast); account and runtime colours 3, accounts 4.5
on high contrast. An account or runtime colour is never a text colour.

`brain.css`, on `.brain`: `--st-working: var(--ok)`, `--st-error: var(--failed)`, `--st-limit`, `--st-idle`, `--st-done`: `var(--muted)`,
`--platform: color-mix(in srgb, var(--text) 7%, transparent)`, `--platform-line: color-mix(in srgb, var(--text) 14%, transparent)`,
`--rail-sleeper: color-mix(in srgb, var(--muted) 80%, transparent)`, `--agent-r: 9px`; `:root[data-fx-corners='sharp'] .brain { --agent-r: 0px }`.

**B2 The four tabs** (`lenses/colors.ts`). `accountColor(id, index, palette)` gives `palette.agents.accounts[slot]`; `stateColors(palette)` gives
working `ok`, waiting `needsFill`, limit `muted`, error `failed`, idle `muted` 35% on `bg`, done `muted` 60% on `bg`, interrupted `muted` 70% on
`bg`, unknown `muted` (the mix is `mix` of `themeContrast.ts`, now exported). `STATE_COLOR` goes. `ACCOUNT_COLOR` stays for the old Spaces canvas
(178 deletes it). `LensProps` gets `palette: Palette`. Timeline: out of usage is grey with stripes (P6), legend words unchanged. Quota: the
warning line and its text use `palette.agents.needs`. Needs me: account labels `var(--text)`; the dot of an out-of-usage item stays the waiting
colour, as the legend says. No layout change.

**B3 Quiet.** `append()` sets `live.lastActivityAt = now` for every event except `status`, `notice` and `prompt_suggestion`.
`buildBrainSnapshot` adds `quiet[id] = ISO time of the last activity` when `status === 'working'`, `runningTasks` is 0 or absent, a last activity
is known and `now - last >= 600_000` (`QUIET_MS`). `useBrainData` also refreshes the snapshot every 60 s while the screen is open. A session that
starts again may therefore read quiet for at most 60 s.

**B4 Whole request** (`src/main/brain/wholeRequest.ts`). `wholeRequest(request, projectPath)` returns the command, or null:
- `Bash` with no other keys than `command`, `description`, `timeout`; `CodexCommand` with `cwd` empty or equal to `projectPath`;
  `CopilotRequest` with `kind === 'shell'`.
- Null when `blockedPath` is set, the command is not a non-empty string, it is longer than 2,000 characters, or `redact(command) !== command`.
- Every other tool: null. `pendingOf` puts a non-null value in `BrainPending.whole`. Text and `requestId` come from the same request.

**B5 Tabs** (`lenses/lens.ts`). Order: Lines, Planets, Accounts, Spaces, Timeline, Needs me, Quota, Map. `lines/ready.ts` and `planets/ready.ts` say
`READY = false` with stub components. While Planets is not ready, Accounts and Spaces are; once it is, they are not. `lensForKey` takes the n-th
ready tab for `Digit<n>`, n 1-9, other rules as decision 1958 (P5).
- New settings `agentsTab: BrainLens | null` (null) and `planetsGroup: 'account' | 'space' | null` (null); an invalid value loads as null,
  `validate.ts` throws `agentsTab must be one of lines, planets, accounts, spaces, timeline, needs, quota, map` and `planetsGroup must be account or space`.
- `chooseLens` (`BrainScreen.tsx:411`) writes `{ agentsTab }` when Lines is ready, else `{ brainLens }` as today.
- `initialLens({ agentsTab, brainLens }, ready)`: without an `agentsTab`, `brainLens` `accounts` means `lines` (P8). Then: ready: that tab. Not ready:
  `accounts` or `spaces` becomes `planets` when ready; anything else the first ready tab.
- `initialGroup({ planetsGroup, agentsTab, brainLens })`: `planetsGroup`, else `space` when `agentsTab ?? brainLens` is `spaces`, else `account`.
- `BrainScreen` draws Lines and Planets through `LensBody`. **Needs me only** shows for `lines`, `planets`, `accounts`, `spaces`; its state goes in
  `LensProps.needsOnly`. A `<div className="brain-tools">` in the header is passed as `LensProps.toolsEl`; `HeaderTools` portals its children into it,
  and renders them in place when it is null.

**B6 Shared parts.**
- `agentState.ts` `agentState(n)`: `done`; `limit` when `n.kind === 'Out of usage'`; `waiting`; `error`; `stopped` for `interrupted`; `quiet` when
  `working`, no tasks and `quietSince` set; `working`; `idle`. In that order. `stateNote(n, now)`: working `shortTokens`, quiet the whole minutes
  (`14m`), the others the word `idle`, `done`, `stopped`.
- `frames.ts` `createFrameLoop(deps)`: paints once on `start()` and on `repaint()`; with motion on, at most once per 66 ms; with motion off, no
  frame is asked for and the painter gets `moving: false`. `stop()` ends it.
- `held/held.ts` `heldButtons(item, whole, fits)`: Permission: `Allow`, `Deny` when `whole !== null && fits`, else `Review`, `Deny` (P1). Question:
  `Answer`. Out of usage: `Hand over…`. Error: `Open chat` (P4). `fitsLine(text, width, measure)`: no line break and `measure(text) <= width`.
- `held/useHeld.tsx` `useHeld(props)`: items from `toNeeds` with `useNeedsHistory`, `act(id, button)`, busy ids, error texts and the
  `HandoverDialog`. `Allow` sends `allow_once`, `Deny` `deny`, for the item's own `requestId`; `Review`, `Answer`, `Open chat` call `onOpen`. Disabled
  while busy or without a `requestId`. A failure shows `Could not answer: <text>` and the buttons work again.

## Interfaces

```ts
// src/shared/themes.ts
export interface AgentColors { needs: string; needsFill: string; needsInk: string; accounts: readonly string[]; rt: { claude: string; codex: string; copilot: string } }
// src/shared/contracts.ts (add-only)
interface BrainPending { whole?: string }
interface BrainSnapshot { quiet?: Record<SessionId, IsoDate> }
type BrainLens = 'lines' | 'planets' | 'accounts' | 'spaces' | 'timeline' | 'needs' | 'quota' | 'map'
interface AppSettings { agentsTab: BrainLens | null; planetsGroup: 'account' | 'space' | null }
// src/main/brain
export function wholeRequest(request: PermissionRequest, projectPath: string): string | null
interface BrainSnapshotDeps { lastActivity(id: string): number | undefined; now(): number }
// src/main/sessions/manager.ts
brainLastActivity(id: SessionId): number | undefined
// src/renderer/src/brain/model.ts, BrainNeuron: whole: string | null; quietSince: number | null
// src/renderer/src/brain/lenses
export type AgentState = 'working' | 'quiet' | 'waiting' | 'error' | 'limit' | 'idle' | 'stopped' | 'done'
export function agentState(n: BrainNeuron): AgentState
export function stateNote(n: BrainNeuron, now: number): string
export interface FrameLoop { start(): void; repaint(): void; stop(): void }
export function createFrameLoop(deps: { paint(tSeconds: number, moving: boolean): void; isMotionOn(): boolean; onMotionChange(cb: (on: boolean) => void): () => void; raf(cb: (ts: number) => void): number; caf(id: number): void }): FrameLoop
export type HeldButton = 'Allow' | 'Deny' | 'Review' | 'Answer' | 'Hand over…' | 'Open chat'
export function heldButtons(item: Pick<NeedsItem, 'kind'>, whole: string | null, fits: boolean): HeldButton[]
export function fitsLine(text: string, width: number, measure: (s: string) => number): boolean
interface LensProps { palette: Palette; needsOnly: boolean; toolsEl: HTMLElement | null; planetsGroup: 'account' | 'space'; is3d: boolean; onChooseView(is3d: boolean): void; waiting: ReadonlySet<string> }
```

## Decisions

Answers of waldo, 2026-12-15, for 176, 178 and 179.

- P1 (1986): Allow on a train or card only when the whole command shows there; otherwise `Review` opens the chat panel. Deny always.
- P2 (1987): Quiet: working, no running task, nothing done for 10 minutes. Memory only.
- P3 (1988): A stopped (interrupted) session looks like idle with a small square and the word `stopped`; it does not need you.
- P4 (1989): The button of an error is `Open chat`.
- P5 (1990): Number keys follow the visible tabs: 1 to 7 until Planets is in, then 1 to 6. Extends decision 1958.
- P6 (1991): Out of usage is grey with stripes everywhere, also on the Timeline.
- P7 (1992): The four other tabs take the theme's account and state colours; their layout stays. Replaces the values of decision 1950.
- P8 (1993): First opening after the update: a saved Accounts opens Lines, a saved Spaces opens Planets by space, the others stay; then the last used tab.
- P9 (1994): The tail of a working planet has one length and only says that it works.
- P10 (1995): The Planets grouping is remembered.
- P11 (1996): Three slices: this one, then Lines and Planets in parallel; a tab shows when it is finished.
- P12 (1997): One changelog line per slice.
- P13 (1998): The design round: Lines, with Planets reworked beside it, six tabs `Lines, Planets, Timeline, Needs me, Quota, Map` (replaces 1930
  and 1945), as on the two design files.
- P14 (1999): No version is released with the Lines or the Planets tab before waldo approved it in a built copy; the steps are in 178 and 179. Landing does not wait.

## Tests (Red first)

- `tests/agentColors.test.ts`: every entry of `PALETTES`: eight `#rrggbb` accounts; the floors of B1 on `bg` and `surface`; `paletteVars` has the 14 new keys.
- `tests/agentColors.test.ts`: `stateColors(PALETTES.light)`: waiting `#ffb62e`, limit equals `muted`; `accountColor('a2', index, PALETTES.nord)` is `#c3a3bd`.
- `tests/brainWholeRequest.test.ts`: `Bash {command:'npm test'}` gives `npm test`; also with `description` and `timeout`.
- `tests/brainWholeRequest.test.ts`: null for `dangerouslyDisableSandbox`, `run_in_background`, a `blockedPath`, 2,001 characters, a command `redact` changes, `Edit`, a Codex `cwd` elsewhere.
- `tests/brainSnapshot.test.ts`: `quiet` at exactly 600,000 ms; not at 599,999, not with `runningTasks: 1`, not while waiting.
- `tests/brainManager.test.ts`: a tool result moves `brainLastActivity`; a `notice` and a `status` do not.
- `tests/agentState.test.ts`: one case per state, and `limit` wins over `waiting`; `stateNote` per state.
- `tests/agentFrames.test.ts`: fake raf: motion on, ticks 16 ms apart for 1 s: at most 16 paints; motion off: one paint, no raf; motion turned off: the loop stops.
- `tests/agentHeld.test.ts`: `heldButtons` for the four kinds; a permission with `whole` null, and one that does not fit, give `Review, Deny`.
- `tests/agentHeld.test.ts`: `fitsLine('a\nb', 999, ...)` is false.
- `tests/brainLenses.test.ts`: order and labels; `lensForKey` `Digit3` with Lines ready and Planets not is `spaces`; with both it is `timeline`.
- `tests/brainLenses.test.ts`: `initialLens`: no `agentsTab` and `accounts` gives `lines`; `agentsTab: 'accounts'` stays Accounts until Planets is ready, then `planets`; with neither ready `accounts`.
- `tests/appSettings.test.ts`: the two new keys: defaults, round trip, invalid loads as null, the error texts.
- `tests/brainLenses.test.ts`, `readyLenses()`: the expected list is computed from the six `ready.ts` flags (as lines 25-27 do now), so 179 and 178 can flip theirs
  without editing this test; no other test may depend on `READY` of Lines or Planets.
- The existing `brain*View` tests get `palette: PALETTES.dark` (or `light`) and the other new props.

**Mutation:** in `heldButtons`, drop `&& fits`. The `agentHeld` case of a permission that does not fit must fail.

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

In the test copy (yellow banner), `Test-smoke` profile, one scratch space, two sessions with one message each. Open Agents: tabs `Accounts, Spaces,
Timeline, Needs me, Quota, Map`, no Lines or Planets. Change the theme to Light, Claude, The Matrix and High contrast: the colours of Timeline and
Map follow, all text stays readable. Press `1` to `6`. Stop only its own pid.

## User guide and changelog

- `docs/user/agents.md`, Timeline: `Amber is waiting on you, and striped grey is out of usage.` replaces the sentence with `hatched`.
- `CHANGELOG.md`, `## Unreleased`: `- The Agents screen uses the colours of your theme.`

## Files

Owned and edited: the frontmatter. `manager.ts`: one field, one stamp in `append()`, one getter. Shared, one line each: `CHANGELOG.md`, `STATUS.md`,
`README.md`; one sentence in `docs/user/agents.md`.

## Done when

README rules, the `STATUS.md` row, the review by `claunes-reviewer`, then land.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs SDK, CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
