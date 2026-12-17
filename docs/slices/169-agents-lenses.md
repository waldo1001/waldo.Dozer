---
slice: 169
title: Agents screen lenses: history, samples, tabs and Spaces
parts: 169a, 169b
depends: 97, 105
owns.169a: src/main/brain/stateHistory.ts, src/main/usage/samples.ts, src/main/db/migrations/019_session_states.ts, tests/brainStateHistory.test.ts, tests/dbSessionStates.test.ts, tests/usageSamples.test.ts, tests/brainStateManager.test.ts
edits.169a: src/shared/contracts.ts, src/main/ipc/brain.ts, src/main/ipc/usage.ts, src/main/db/migrations/index.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/usage/meter.ts, src/main/usage/instance.ts, src/main/appSettings/store.ts, tests/appSettings.test.ts
owns.169b: src/renderer/src/brain/lenses/**, docs/slices/169-agents-lenses/**, docs/user/agents.md, tests/brainLenses.test.ts, tests/brainLensTabs.test.ts, tests/brainSpacesLens.test.ts
edits.169b: src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/model.ts, src/renderer/src/brain/layout.ts, src/renderer/src/brain/frame.ts, src/renderer/src/brain/brain.css, src/renderer/src/brain/useBrainData.ts, src/renderer/src/brain/uiState.ts, tests/brainView.test.ts, docs/user/needs-me.md, docs/user/shortcuts.md, CHANGELOG.md
---

# Slice 169: Agents screen lenses: history, samples, tabs and Spaces

`queued`. Depends on: 97 (Agent Brain, done), 105 (zoom and chat panel, done). Decisions: 104, 106, 1127-1148 (slice 97), 1207-1225 (slice
105), and P1-P28 below (= decisions 1930-1957). Owns: see the frontmatter. First of five specs; 170 Timeline, 171 Needs me, 172 Quota and 173 Map each depend on this one
and run in parallel after it (P11).

## Goal

The Agents screen (route `brain`, Cmd+Shift+B) gets six tabs: **Accounts** (today's brain), **Spaces** (the same brain with one lobe per space
and the account as a ring around each neuron), **Timeline**, **Needs me**, **Quota** and **Map**. This slice records what those lenses need and
main does not keep today: a 24-hour history of session states (database) and the usage figures of the current window (memory). It also builds the
tab strip, the remembered tab, keys 1-6 and the Spaces lens. The four other lenses ship as hidden stubs that slices 170-173 fill.

Out of scope: the bodies of Timeline, Needs me, Quota and Map (slices 170-173); any new usage call (decision 1141, P15 of slice 97: the screen
never fetches); a separate window; history older than 24 hours; changes to the Accounts lens other than moving its controls into the tab row.

The look is the mockup `docs/slices/169-agents-lenses/mockup.html` (open it in a browser; lens switcher top right, `#space`, `#timeline`,
`#radar`, `#quota`, `#map` jump to a tab). It is a design reference with invented data; where it and this spec differ, the spec wins.

## Verified against the code (2026-12-14, 689a7e7)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every status change runs through `apply(live, event)`, the only `summary.status =` in the manager | `src/main/sessions/manager.ts:3459-3463`; `grep -n "summary.status = " manager.ts` (1 hit) | Status changes alone could be hooked there, but `usageLimit` is set elsewhere (next row). |
| `usageLimit` is set or cleared in six places | `manager.ts:855, 1567, 2529, 2548, 2643, 3409` | The history hooks `publish()`, which every one of them reaches, and derives the state from the summary. |
| `publish(live)` upserts and emits every live summary change | `manager.ts:3559-3568` | One hook point: `this.deps.stateHistory?.observe(summary)` after the upsert. |
| `needsMeSince` is set only when a session starts waiting (a question or a permission) | `manager.ts:2579, 2941`; cleared at `:842, 858, 867, 1270, 1572, 2467, 2567, 2576, 2582, 2645, 2965, 3411, 3414, 3417` | Error and out-of-usage ages come from the history (slice 171). |
| Manager deps already carry optional brain hooks (`brainChanged?`) | `manager.ts:228`; wired in `src/main/sessions/singleton.ts:98-103` | Add `stateHistory?` the same way. |
| Latest migration is 018; migrations are objects `{ version, name, up(db) }` listed in `ALL_MIGRATIONS` | `src/main/db/migrations/018_session_assistant.ts`, `migrations/index.ts:19-40` | New `019_session_states.ts`. |
| The usage meter publishes every new set of figures in `publishFigures(accountId, state, windows)` (calls and Codex `ingest` both end there) | `src/main/usage/meter.ts:286-300` | The sample ring is fed from there through a new optional dep. |
| Figures arrive only on start, turn end, rate limit, reset, enable; at most one call per account per 60 s; no poll | `meter.ts:10, 115-121`; `UsageRefreshReason` `manager.ts:141`; decision 106 (P1, P2) | Samples are irregular; the Quota lens (172) must cope with gaps. |
| `usage.get(accountId)` returns null when no process of the account runs | `src/shared/contracts.ts:948-949` | `usage.samples` is separate and keeps the window's samples while no process runs. |
| The meter is built once in `getUsageMeter()` | `src/main/usage/instance.ts:10-18` | `onFigures` wired there. |
| `ipc/usage.ts` validates `accountId must be a non-empty string` | `src/main/ipc/usage.ts:6` | `samples` uses the same check and message. |
| `UsageWindow { key, label, percent, resetsAt }` | `contracts.ts:736-744` | Samples keep whole windows. |
| `AppSettings.brain3d` is read with a type check and written in one object | `src/main/appSettings/store.ts:11, 64, 74`; `contracts.ts:687` | `brainLens` and `timelineSpan` follow the same three spots. |
| The `brain` IPC group has `snapshot()` only | `src/main/ipc/brain.ts`; `contracts.ts:1028-1031` | Add `history(since)`. |
| Events `brain:spark`, `brain:changed`, `usage:changed` exist | `contracts.ts:1105, 1124-1126` | Add `brain:state`. |
| The screen's top bar holds title, summary, Needs me only, zoom, 2D/3D; footer holds legend and hint | `src/renderer/src/brain/BrainScreen.tsx:112-141, 169-173` | Tabs go in the top bar; canvas-only controls show only on Accounts and Spaces. |
| Layout groups neurons by `n.accountId` (`M.acc[n.accountId]`) and places lobes with `centres(count)` (circle for more than 4) | `src/renderer/src/brain/layout.ts:101-111, 131-132, 167-190` | The Spaces lens feeds the same layout a model whose `accountId` is the group id. |
| Lobes are drawn from `a.hue` as `hsla(hue, ...)` with usage arcs | `src/renderer/src/brain/frame.ts:170-206`; `LAcc.hue: number` `layout.ts:51-57` | `hue: number \| null`; null draws a neutral lobe without arcs. |
| `LOBE_HUES = [222, 332, 84, 192, 30, 270, 150, 0]`, index = account order by `createdAt` | `src/renderer/src/brain/model.ts:16, 188-190` | The lens account colours use the same index. |
| `toBrainModel` chooses shown sessions (origin `claunes`, not trashed, not Done or Done seen < 10 min) and `needsMe` | `model.ts:185-262, 120-123` | Every lens works from this model, so all lenses show the same sessions. |
| `useOverview()` gives `spaces`, `chatFolder`, `summaries`, `accounts`, `profiles`, `authByAccount`, `selectSession` | `src/renderer/src/overview/OverviewProvider.tsx:50, 63, 274` | The Spaces lens needs no own fetch. |
| Plain chats are never a space | `src/main/spaces/buildSpaces.ts:52, 80, 89`; `isChatPath(path, folder)` `src/shared/chat.ts:7` | A `Chats` lobe (P13). |
| Claude worktrees roll up into the parent space (`Space.worktreePaths`) | `buildSpaces.ts:97-145`; `contracts.ts:602-603` | A session in a worktree belongs to the parent's lobe. |
| Sidebar order: favorites (`splitFavorites`, by name then path) then the other visible spaces in list order; hidden spaces listed apart | `src/renderer/src/spaces/favorites.ts:8-13`, `spaces/model.ts:15-17` | The Spaces lens order (P14). |
| The sidebar names a duplicate folder name with `pathHint(path)` | `src/renderer/src/spaces/SpacesSection.tsx:297, 403`; `spaces/model.ts:42, 91` | The lobe name does the same. |
| The ui reducer holds `hoverId`, `openId`, `needsOnly`, `is3d` | `src/renderer/src/brain/uiState.ts:4-50` | The chat panel (`openId`) works over every lens. |
| `/dev-loop` runs the parts of one spec in order (part k depends on part k-1) | `scripts/lib/sliceQueue.mjs:245` | The four lenses are separate slices 170-173 (P11). |
| Guide: the Agents screen is a paragraph in `docs/user/needs-me.md` | `docs/user/needs-me.md:21-28, 47` | New page `docs/user/agents.md` (P20). |

## Behaviour

### 169a: main

#### A1 State history (`src/main/brain/stateHistory.ts`)

1. `stateOf(s: Pick<SessionSummary, 'status' | 'usageLimit'>): SessionStateKind`: `'limit'` when `s.status !== 'done'` and `s.usageLimit` is
   set, else `s.status` (P18).
2. `createStateHistory(deps: { db: Database; now: () => Date; emit: (change: SessionStateChange) => void }): StateHistory` with:
   - `observe(summary: SessionSummary): void`: only `summary.origin === 'claunes'`. Computes `stateOf(summary)`. The last state per session is
     kept in a `Map`; on the first observe of a session it is seeded from the newest row of that session in the table (none = no state). When
     the state differs from the last one: insert `(session_id, state, at = now().toISOString())`, update the map, `emit(change)`. Same state:
     nothing. A database error is caught and logged once per session at `warn` (`stateHistory write failed`), never thrown.
   - `list(since: string): SessionStateChange[]`: rejects with `since must be an ISO date` when `Number.isNaN(Date.parse(since))`. Returns every
     row with `at >= since`, plus, for each session with such a row or with a row before `since`, the newest row before `since` (the state at
     the start of the span). Order `at`, then `session_id`, then `rowid`.
   - `prune(): number`: deletes rows with `at < now - RETENTION_MS`, returns the count. `RETENTION_MS = 86_400_000` (P3).
3. Wiring (`singleton.ts`): one history per app run, created next to `brainChanged`, with `db = getDb()`, `emit` = `emitEvent(..., 'brain:state',
   change)`. `prune()` runs once when it is created (app start). The manager gets `stateHistory: history`.
4. `manager.ts`: new optional dep `stateHistory?: { observe(summary: SessionSummary): void }`. In `publish(live)`, right after
   `this.deps.repository.upsert(summary)`: `this.deps.stateHistory?.observe(summary)`. Nothing else in the manager changes.
5. Migration 019 `session_states`:
   `CREATE TABLE IF NOT EXISTS session_states (session_id TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL)`,
   `CREATE INDEX IF NOT EXISTS session_states_at ON session_states (at)`,
   `CREATE INDEX IF NOT EXISTS session_states_session ON session_states (session_id, at)`. No foreign key (a row may outlive its session for up
   to 24 h). The table holds no title, text or path (P19).
6. IPC: `api.brain.history(since)` returns `history.list(since)`. Event `brain:state` carries one `SessionStateChange`, never coalesced.

#### A2 Usage samples (`src/main/usage/samples.ts`)

1. `createUsageSamples(options: { max?: number } = {}): UsageSamples` (default `max = 500`), memory only (P4):
   - `add(accountId: AccountId, windows: UsageWindow[], at: string): void`: no-op for an empty `windows`. When the ring has samples and
     `windows[0].resetsAt` differs from the last sample's `windows[0].resetsAt` (both not null), the ring is emptied first (a new window). When
     the windows equal the last sample's (same length, and per index same `key`, `label`, `percent`, `resetsAt`), nothing is added. Otherwise
     push `{ at, windows }`; above `max`, drop the oldest.
   - `list(accountId: AccountId): UsageSample[]`: a copy, oldest first; `[]` for an unknown account.
2. `meter.ts`: new optional dep `onFigures?(accountId: AccountId, windows: UsageWindow[], at: string): void`, called at the end of
   `publishFigures` with `usage.fetchedAt`; an exception is caught and logged at `warn`.
3. `usage/instance.ts`: one `getUsageSamples()` singleton; `getUsageMeter()` passes `onFigures: (id, w, at) => getUsageSamples().add(id, w, at)`.
4. IPC: `api.usage.samples(accountId)`: `accountId must be a non-empty string` like `usage.get`, then `getUsageSamples().list(accountId)`. The
   renderer asks again on `usage:changed` (no new event).

#### A3 Settings (`appSettings/store.ts`)

1. `brainLens: BrainLens`, default `'accounts'`; `update` rejects any other value with
   `brainLens must be one of accounts, spaces, timeline, needs, quota, map`; a stored unknown value reads as the default.
2. `timelineSpan: 2 | 8 | 24`, default `8`; `update` rejects with `timelineSpan must be 2, 8 or 24`; a stored unknown value reads as the default.
   Used by slice 170 (P5).

### 169b: the tabs and the Spaces lens

#### B1 Lenses (`src/renderer/src/brain/lenses/lens.ts`)

1. `LENSES: readonly { id: BrainLens; label: string; key: '1' | '2' | '3' | '4' | '5' | '6' }[]` in this order (P16):
   `accounts` `Accounts` `1`, `spaces` `Spaces` `2`, `timeline` `Timeline` `3`, `needs` `Needs me` `4`, `quota` `Quota` `5`, `map` `Map` `6`.
2. Readiness: `accounts` and `spaces` are always ready. Each other lens has `src/renderer/src/brain/lenses/<folder>/ready.ts` with
   `export const READY = false` (folders `timeline`, `needs`, `quota`, `map`); `readyLenses()` returns the ids whose lens is ready, in `LENSES`
   order. A lens that is not ready has no tab and no key; slices 170-173 set their own `READY = true` (P12).
3. `CANVAS_LENSES = ['accounts', 'spaces']`: the lenses drawn on the brain canvas.
4. `lensForKey(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }, ready: readonly BrainLens[]):
   BrainLens | null`: the lens of `event.key` when no modifier is down and that lens is ready, else null.
5. `isTypingTarget(el: Element | null): boolean`: true for `input`, `textarea`, `select` and anything inside `[contenteditable]`.
6. `initialLens(saved: BrainLens | null, ready: readonly BrainLens[]): BrainLens`: `saved` when ready, else `'accounts'`.

#### B2 The tab strip (`lenses/LensTabs.tsx`)

1. `<div role="tablist" aria-label="Lens" className="brain-lens-tabs">` with one `<button role="tab" aria-selected id="brain-tab-<id>"
   aria-controls="brain-lens-body">` per ready lens; the selected tab has class `on` and `tabIndex={0}`, the others `-1`.
2. Left and Right move the selection to the previous or next ready tab (wrapping) and choose it; Home and End choose the first and last.
3. Placement: in `.brain-top`, after the summary text `<n> agents · <m> accounts` and before the spacer. `Needs me only`, the zoom group and the
   `2D` `3D` control show only when the chosen lens is in `CANVAS_LENSES`; the footer (legend and hint) also only then (P1).

#### B3 Choosing a lens (`BrainScreen.tsx`)

1. State `lens: BrainLens`, from `initialLens(data.brainLens, readyLenses())` once settings answered (`useBrainData` reads `brainLens` and
   `timelineSpan` from `api.settings.get()` and `settings:changed` like `brain3d`); before that `'accounts'`. A tab click or key before settings
   answered wins (like `is3dTouched`).
2. Choosing: set state at once, then `api.settings.update({ brainLens })`; a rejection is ignored (the tab stays) (P2).
3. Keys: a `keydown` listener on `window` while the screen is mounted: when `!event.defaultPrevented`, `!isTypingTarget(document.activeElement)`
   and `lensForKey(event, readyLenses())` returns a lens, `preventDefault()` and choose it (P10).
4. The stage: for a canvas lens, the canvas stage as today; for another lens, `<div id="brain-lens-body" role="tabpanel"
   aria-labelledby="brain-tab-<id>" className="brain-lens-body">` with the lens component (`TimelineLens`, `NeedsLens`, `QuotaLens`, `MapLens` from
   their folders) given `LensProps` (Interfaces). `BrainPanel` (the 105b chat panel) renders over both when `ui.openId` is set; `onOpen(id)` of
   a lens dispatches `{ type: 'open', id }` (P9). The hover card stays a canvas-lens feature.
5. Switching between Accounts and Spaces: each keeps its own `LayoutModel` (built with `build(model)` the first time that lens shows, then
   `syncLayout` as today); zoom, pan and 3D are shared. Switching to a non-canvas lens keeps both layouts.
6. The stubs `TimelineLens`, `NeedsLens`, `QuotaLens`, `MapLens` (in `timeline/TimelineLens.tsx`, `needs/NeedsLens.tsx`, `quota/QuotaLens.tsx`,
   `map/MapLens.tsx`) take `LensProps` and render nothing; they are never shown while `READY = false`.

#### B4 The Spaces lens (`lenses/spaces.ts`, `toSpacesModel`)

1. Input: the Accounts model (`toBrainModel` output), `summaries`, `spaces`, `chatFolder`, `light` is not needed (colours are picked in the
   frame). Output: a `BrainModelInput` with the same neurons, links, `big`, `maxTokens`, `needsCount`, where:
   - each neuron's `accountId` becomes its group id: `chats` when `isChatPath(summary.projectPath, chatFolder)`; else `space:<path>` of the
     space whose `path` equals the session's `projectPath` or whose `worktreePaths` contains it; else `other`;
   - each neuron gets `ring: ACCOUNT_COLOR[i]` where `i` is `LOBE_HUES.indexOf(<its account lobe's hue>)` (B6), and keeps its account in
     `ringAccountId`;
   - `accounts` becomes one lobe per group, `hue: null`, `intensity: 0`, `arcs: []`.
2. Groups and order (P14, P15): spaces that hold a shown neuron, in sidebar order: favorites as `splitFavorites(spaces, '')` orders them, then
   the other visible spaces in list order, then hidden spaces in list order. The first 8 get a lobe each; the sessions of the 9th and later
   join `other`. Then `other` (label `Other spaces`) when it has a neuron, then `chats` (label `Chats`) when it has one.
3. Labels (P17): `line1` = the space name, plus ` · <pathHint(path)>` when `duplicateNames(spaces)` holds the name; `Other spaces`; `Chats`.
   `line2` = `<n> sessions · <w> working` (`1 session` for one), plus ` · <k> needs you` when `k > 0`; `n` = shown neurons of the lobe,
   `w` = those with `look === 'working'`, `k` = those with `needsMe`.
4. Drawing (`frame.ts`): a lobe with `hue === null` is a neutral soft region, `rgba(255,255,255,0.05)` dark, `rgba(0,0,0,0.05)` light, at the
   same radius and dimming as a hued lobe, no arcs. A node with `ring` gets a circle at `r + 3.5`, line width 2, colour `ring.dark` or
   `ring.light`, alpha `0.9 * vis` (times the Needs me only dim), drawn before the core.
5. The hover card and the neuron `aria-label` keep the account (`<title>, <runtime>, <state words>, <account label>`).
6. Legend (footer, Spaces only): an extra line `Ring` followed by one key per account that has a shown neuron: a ring swatch in its colour and
   the account label.
7. Empty: the existing `No open sessions. Start one with Cmd+N.`

#### B5 Account and state colours (`lenses/colors.ts`), validated with the dataviz palette validator (P21)

1. `ACCOUNT_COLOR: readonly { dark: string; light: string }[]`, index = `LOBE_HUES` index:
   `#5283E0/#305EB7`, `#C65B93/#9E366F`, `#729513/#536F02`, `#0892C4/#076C92`, `#C9690C/#964D09`, `#956ED2/#724AAB`, `#019F68/#0B764D`,
   `#D15B5C/#A8353A`. Slots 1-6 pass the colour-blind check in both modes; 7 and 8 clash with each other for deutan readers, so every account
   mark in every lens carries its label (P21).
2. `STATE_COLOR: Record<SessionStateKind | 'unknown', { dark: string; light: string }>`: `working #35A37B/#1F8A63`, `waiting #C28418/#A66A00`,
   `limit` same as `waiting` (drawn hatched by slice 170), `error #D4457A/#B8326A`, `idle #3A404D/#C9CED8`, `done #6B7280/#9AA1AD`,
   `interrupted #8A93A6/#8A93A6`, `unknown #4B5160/#B5BBC6`.
3. Used by 169b's legend and slices 170-173; nothing else in the brain changes colour.
4. `accountIndex(accounts: readonly Account[]): Map<AccountId, number>`: live accounts (`deletedAt === null`) sorted by `createdAt`, then `id`,
   index modulo 8 (the same order `toBrainModel` uses for `LOBE_HUES`). `accountColor(accountId, index, light): string` =
   `ACCOUNT_COLOR[index.get(accountId) ?? 0][light ? 'light' : 'dark']`.

#### B6 Shared helpers for slices 170-173

1. `lenses/groups.ts` (the grouping of B4, used by Spaces, Timeline, Needs me and Map):
   - `groupOf(s: Pick<SessionSummary, 'projectPath'>, spaces: readonly Space[], chatFolder: string): string`: `chats`, `space:<path>` or `other`
     exactly as B4.1.
   - `orderGroups(ids: ReadonlySet<string>, spaces: readonly Space[]): { id: string; label: string }[]`: the order, cap and labels of B4.2 and
     B4.3 line 1 for the group ids given (ids past the cap of 8 are folded into `other` by the caller through `foldGroup(id, kept)`).
   - `foldGroup(id: string, kept: ReadonlySet<string>): string`: `id` when it is `chats`, `other` or in `kept`, else `other`.
   `toSpacesModel` uses these three; nothing else does the grouping.
2. `lenses/format.ts`: `clock(ms: number): string` = local `HH:MM`, 24 h, zero-padded; `duration(ms: number): string` = whole minutes
   rounded, `<m>m` under 60 minutes, else `<h>h <mm>m` with two-digit minutes (`0m`, `41m`, `2h 05m`); `shortTokens(tokens: number | null): string`
   = `<n>k` rounded to whole thousands, `<1k` below 1,000, `n/a` for null.
3. `lenses/Tooltip.tsx`: `<LensTooltip x y lines />` a fixed-position box (max width 300 px, the hover-card colours of `.brain-card`), first line
   bold, kept inside the lens body; lenses 170-173 use it for their hovers.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
/** Slice 169 (P18): a session state as the history records it; `limit` = out of usage (usageLimit set, not Done). */
export type SessionStateKind = SessionStatus | 'limit'
export interface SessionStateChange { sessionId: SessionId; state: SessionStateKind; at: IsoDate }
/** Slice 169 (P4): one set of usage figures as the meter published it. */
export interface UsageSample { at: IsoDate; windows: UsageWindow[] }
export type BrainLens = 'accounts' | 'spaces' | 'timeline' | 'needs' | 'quota' | 'map'
// AppSettings
  brainLens: BrainLens        // slice 169, default 'accounts'
  timelineSpan: 2 | 8 | 24    // slice 169/170, default 8
// ClaunesApi.brain
  /** Slice 169: state changes since `since` plus the state each session had at `since`; at most 24 h kept. */
  history(since: IsoDate): Promise<SessionStateChange[]>
// ClaunesApi.usage
  /** Slice 169: the figures of the account's current window, oldest first; memory only, since app start. */
  samples(accountId: AccountId): Promise<UsageSample[]>
// ClaunesEvents
  'brain:state': SessionStateChange

// src/main/brain/stateHistory.ts
export const RETENTION_MS = 86_400_000
export function stateOf(s: Pick<SessionSummary, 'status' | 'usageLimit'>): SessionStateKind
export interface StateHistory { observe(summary: SessionSummary): void; list(since: string): SessionStateChange[]; prune(): number }
export function createStateHistory(deps: { db: Database.Database; now: () => Date; emit: (change: SessionStateChange) => void }): StateHistory

// src/main/usage/samples.ts
export interface UsageSamples { add(accountId: AccountId, windows: UsageWindow[], at: string): void; list(accountId: AccountId): UsageSample[] }
export function createUsageSamples(options?: { max?: number }): UsageSamples

// src/renderer/src/brain/lenses/lens.ts
export interface LensProps {
  /** The Accounts model of `toBrainModel` (same sessions in every lens). */
  model: BrainModelInput
  summaries: SessionSummary[]
  accounts: Account[]
  profiles: Profile[]
  authByAccount: Record<AccountId, AccountStatus>
  spaces: Space[]
  chatFolder: string
  light: boolean
  /** Ticks every 15 s (BrainScreen's existing timer). */
  now: number
  /** Opens the 105b chat panel for this session. */
  onOpen(id: SessionId): void
  /** Leaves the screen and selects the session (`handlers.onOpenSession`). */
  onOpenSession(id: SessionId): void
}
// BrainNeuron gets (model.ts, add-only): ring?: { dark: string; light: string }; ringAccountId?: AccountId
// BrainAccount.hue and LAcc.hue become number | null (null = neutral lobe, no arcs)
```

## Decisions

Follows 104, 106 (usage meter, no poll, no call from the brain), 1127-1148 (slice 97, in particular P15: never `usage.fetch`; P16 lobe hues),
1207-1225 (slice 105: zoom, chat panel). Asked of waldo on 2026-12-14; P<n> = decision 1929 + n (P1 = 1930, P28 = 1957):

- P1 Six tabs: Accounts, Spaces, Timeline, Needs me, Quota, Map. Zoom, 2D/3D and Needs me only show on Accounts and Spaces only.
- P2 The screen opens on the last used tab (`AppSettings.brainLens`).
- P3 State history in the database, 24 h, pruned at app start (migration 019).
- P4 Usage samples in memory in main, fed by the meter; current window only.
- P5 Timeline span picker 2h / 8h / 24h, default 8h, remembered (`timelineSpan`).
- P6 Timeline rows grouped by space (as the Spaces lens), open sessions plus sessions that ended inside the span; nested right under their parent.
- P7 Needs me card actions per kind: Permission Allow / Deny; Question opens the chat panel; Out of usage opens the handover dialog; Error opens the chat panel; every card also `Open session`.
- P8 Quota projection: linear over the samples of the last 60 minutes of the current window; needs 2 samples at least 10 minutes apart.
- P9 A click on a session in any lens opens the 105b chat side panel.
- P10 Keys 1-6 switch tabs when focus is not in a text field; the tabs are an ARIA tablist with arrow keys.
- P11 Cut: slice 169 (169a main, 169b tabs and Spaces), then slices 170 Timeline, 171 Needs me, 172 Quota, 173 Map, each depending on 169 and running in parallel. (waldo chose "6 parts, 4 in parallel"; `/dev-loop` runs one spec's parts in order, so he chose separate slices.)
- P12 A lens not yet built has no tab (its `READY = false`), so a build between 169 and 173 never shows an empty tab.
- P13 Plain and Assistant chats form a `Chats` lobe (Spaces), group (Timeline) and block (Map).
- P14 Space lobes in sidebar order (favorites, then the rest), at most 8, the rest in `Other spaces`, `Chats` last.
- P15 A session of a hidden space gets a normal lobe, after the visible spaces, inside the cap.
- P16 Tab labels `Accounts · Spaces · Timeline · Needs me · Quota · Map`, keys 1-6 in that order.
- P17 Space lobe line 2 `<n> sessions · <w> working · <k> needs you` (singular `1 session`, the needs part only above 0).
- P18 The history records out of usage as its own state `limit`.
- P19 The history table holds session id, state and time only.
- P20 New guide page `docs/user/agents.md`; `needs-me.md` keeps a short paragraph and links to it; `shortcuts.md` gets keys 1-6.
- P21 Account colours: all 8 lobe hues as fixed validated hex values, labels always shown.
- P22 Map tiles: the Accounts set; a session without a token count has the area of 1,000 tokens.
- P23 Timeline: the part of a row before its first recorded change is a thin dashed line, hover `No history recorded`.
- P24 Empty texts: Spaces and Map `No open sessions. Start one with Cmd+N.`; Timeline `Nothing happened in the last <span>.`; Needs me `Nothing needs you.`; Quota `No usage figures yet. They arrive when a session of the account starts or finishes a turn.`
- P25 Headlines (Timeline, Needs me, Quota) as written in slices 170-172.
- P26 Radar: square-root scale to 60 min, rings 5/15/30/60, older on the edge as `60m+`; queue oldest first; refresh every 15 s.
- P27 Quota: `windows[0]` gets the line and projection, `windows[1]` only as text; Timeline rows inside a space by start time, oldest first.
- P28 Quota, a window without a reset time: no reset line; the projection runs 60 minutes ahead, status `at this rate: +NN% per hour`, or `⚠ at this rate: 100% at HH:MM` when that falls within the hour; such an account never counts for the headline.

## Tests (Red first)

169a:
- `tests/dbSessionStates.test.ts`: temp dir, `openDatabase` + `migrate(ALL_MIGRATIONS)`; `PRAGMA table_info(session_states)` lists `session_id`, `state`, `at`; both indexes exist; migrating twice does not throw.
- `tests/brainStateHistory.test.ts`: `stateOf({ status: 'idle', usageLimit: {...} })` is `limit`; `stateOf({ status: 'done', usageLimit: {...} })` is `done`.
- same file: migrated temp db, fixed `now`; `observe` working, working, waiting: 2 rows, `emit` called twice with `working` then `waiting`.
- same file: a row `idle` for `s1` already in the table, new history, `observe(s1 idle)`: no row added (seeded from the table).
- same file: `observe` of `origin: 'imported'`: no row.
- same file: rows at 10:00 (`working`), 11:00 (`waiting`), 12:30 (`idle`); `list('2026-12-14T11:30:00.000Z')` returns the 11:00 row then the 12:30 row.
- same file: `list('nope')` throws `since must be an ISO date`.
- same file: rows 25 h and 1 h old, `prune()` returns 1 and only the 1 h row is left.
- same file: a db whose insert throws (closed db): `observe` does not throw.
- `tests/brainStateManager.test.ts`: fake SDK manager with a fake `stateHistory` spy; start a session, run one turn: `observe` saw `working` then `idle`; a rate-limit result sets `usageLimit`: `observe` received a summary with `usageLimit` set.
- `tests/usageSamples.test.ts`: `add` twice with equal windows: one sample; a new `percent`: two; `resetsAt` changed on `windows[0]`: ring emptied, one sample; `max: 3` and 5 different adds: the 3 newest; `list('x')` is `[]`; `list` returns a copy.
- same file: `UsageMeter` with `onFigures` spy, `ingest('a1', windows)`: spy called with `'a1'`, the windows and an ISO string.
- `tests/appSettings.test.ts` (edit): defaults `brainLens: 'accounts'`, `timelineSpan: 8`; `update({ brainLens: 'map' })` saved; `update({ brainLens: 'x' })` rejects `brainLens must be one of accounts, spaces, timeline, needs, quota, map`; `update({ timelineSpan: 5 })` rejects `timelineSpan must be 2, 8 or 24`; a stored `brainLens: 'zzz'` reads as `accounts`.

169b:
- `tests/brainLenses.test.ts`: `readyLenses()` with all stubs not ready is `['accounts', 'spaces']`; `lensForKey({ key: '2', ...no mods })` is `spaces`; with `metaKey` null; key `3` with timeline not ready null; `initialLens('timeline', ['accounts','spaces'])` is `accounts`; `isTypingTarget(textarea)` true, `button` false, a span inside `[contenteditable]` true.
- same file: `duration(0)` `0m`, `duration(41*60e3)` `41m`, `duration(125*60e3)` `2h 05m`; `shortTokens(412_300)` `412k`, `shortTokens(800)` `<1k`, `shortTokens(null)` `n/a`; `clock` of a local 09:05 date is `09:05`.
- same file: `accountIndex` of three live accounts created out of order plus one deleted: indexes 0, 1, 2 by `createdAt`, the deleted one absent; `accountColor('a2', index, true)` is `ACCOUNT_COLOR[1].light`.
- same file: `foldGroup('space:/x', new Set(['space:/y']))` is `other`; `foldGroup('chats', new Set())` is `chats`.
- `tests/brainLensTabs.test.ts`: `renderToStaticMarkup(LensTabs)` with lens `spaces`: a `role="tablist"` with `aria-label="Lens"`, two tabs `Accounts`, `Spaces`, `Spaces` has `aria-selected="true"`.
- same file: `BrainScreenView` with lens `accounts`: the markup has the `2D` radio and `Needs me only`; with lens `timeline` (forced ready in the test): no `2D`, no `Needs me only`, an element `id="brain-lens-body"` with `role="tabpanel"`.
- `tests/brainSpacesLens.test.ts`: three summaries in `/r/a`, one in `/r/a/.claude/worktrees/w` (space `/r/a` lists it in `worktreePaths`), one chat in `chatFolder`, one in `/r/x` (no space): groups `space:/r/a` (4 neurons with the worktree one), `other`, `chats`, in that order.
- same file: ten spaces each with one session: 8 lobes, then `Other spaces` with 2 neurons.
- same file: a favorite `zeta` and a non-favorite `alpha` first in the list: `zeta` lobe before `alpha`; a hidden space with a session comes after both.
- same file: line2 `1 session · 0 working`, `3 sessions · 2 working · 1 needs you`; two spaces named `app` show `app · <pathHint>`.
- same file: every neuron has `ring` equal to `ACCOUNT_COLOR[LOBE_HUES.indexOf(hue of its account)]` and `ringAccountId`; every lobe has `hue: null` and `arcs: []`.
- `tests/brainView.test.ts` (edit): `drawFrame` with a lobe `hue: null` on a recording context: no `arc` stroke for usage arcs and the lobe fill string starts with `rgba(255,255,255,0.05` in dark.

Mutation: in `toSpacesModel`, drop the `worktreePaths` check (only `projectPath === space.path`). `tests/brainSpacesLens.test.ts` "groups" must
fail (the worktree session lands in `other`).

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

In the test copy (yellow `TEST COPY` banner), `Test-smoke` profile on the fake SDK, two scratch folders as spaces (`mktemp -d`), two sessions
in the first, one in the second, one plain chat. Send one message in each.

169a: `sqlite3 "$CLAUNES_HOME/claunes.db" "select state, count(*) from session_states group by state"` (the file of
`src/main/platform/paths.ts:49`) shows `working` and `idle` rows, and no column holds a title or path. The IPC methods are covered by the tests;
the smoke needs no devtools.

169b: Cmd+Shift+B: tabs `Accounts` `Spaces` only (the four stubs are not ready). Press `2`: the Spaces lens, three lobes (two spaces, `Chats`),
every neuron with a coloured ring, line 2 like `2 sessions · 0 working`. Press `1`: back, the brain as before. Click in the chat panel
composer of a neuron and type `2`: the digit lands in the composer, the lens does not change. Leave with Cmd+Shift+B and come back: the
Spaces tab is still selected. Quit the test copy with `SMOKE_RESTART=<pid>` and check again: still Spaces. Stop only its own pid.

Manual steps for waldo: none for 169. Do not release (`claunes-release`) between 169 and 173: the guide and the changelog line of 169b already
describe all six tabs (P11, P12).

## User guide and changelog

- New `docs/user/agents.md`, `# Agents`, sections `## What it is`, `## How to use it` (open with **Agents** in the sidebar or `⌘⇧B`; the six
  tabs and keys `1`-`6`; a click opens the chat panel on every tab), then one `##` per tab: **Accounts** (the brain, as `needs-me.md` describes it
  today, moved here), **Spaces** (lobes per space, ring = account, `Other spaces`, `Chats`), **Timeline** (rows per session over 2, 8 or 24 hours,
  amber is waiting on you, hatched is out of usage; history kept 24 hours), **Needs me** (radar and queue, Allow / Deny, Answer, Hand over),
  **Quota** (5h line, the projection, sessions by tokens; figures only arrive while sessions work), **Map** (area = tokens, colour = state), then
  `## Limits` (history 24 h; usage samples since app start; usage figures are never fetched by this screen) and `## Tips`.
- `docs/user/needs-me.md`: step 5 and the paragraph after it shrink to two sentences that point to the Agents page with a link
  `[Agents](agents.md)`; the Limits and Tips lines about the Agents screen move to `agents.md`.
- `docs/user/shortcuts.md`: a row `1`-`6` `Switch tab on the Agents screen (not while typing)`.
- `CHANGELOG.md` under `## Unreleased`: `- New: the Agents screen has six tabs: Accounts, Spaces, Timeline, Needs me, Quota and Map.`

## Files

169a owns `src/main/brain/stateHistory.ts`, `src/main/usage/samples.ts`, `src/main/db/migrations/019_session_states.ts` and its tests; edits
`contracts.ts` (add-only types, settings fields, two methods, one event), `ipc/brain.ts` (`history`), `ipc/usage.ts` (`samples`),
`migrations/index.ts` (one import, one entry), `manager.ts` (the dep and one line in `publish`), `singleton.ts` (create, prune, pass),
`usage/meter.ts` (`onFigures` dep and call), `usage/instance.ts` (samples singleton, `onFigures`), `appSettings/store.ts` (two fields in the three
spots), `tests/appSettings.test.ts`.

169b owns `src/renderer/src/brain/lenses/**` (`lens.ts`, `LensTabs.tsx`, `spaces.ts`, `colors.ts`, the four stub folders), `docs/user/agents.md`,
this spec's folder and its tests; edits `BrainScreen.tsx` (lens state, tabs, keys, lens body, two layouts), `model.ts` (`ring`, `ringAccountId`,
`hue` nullable), `layout.ts` (`LAcc.hue` nullable, `LNode.ring`), `frame.ts` (neutral lobe, ring), `brain.css` (`.brain-lens-tabs`,
`.brain-lens-body`), `useBrainData.ts` (`brainLens`, `timelineSpan`), `uiState.ts` only if the reducer needs a type change, `tests/brainView.test.ts`,
`docs/user/{needs-me,shortcuts}.md`, `CHANGELOG.md`.

## Done when

README rules met, `STATUS.md` rows 169a and 169b `done`, reviewed by `claunes-reviewer` (LAND), landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
