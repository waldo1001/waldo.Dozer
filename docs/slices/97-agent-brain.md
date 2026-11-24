---
slice: 97
title: Agent Brain
parts: 97a, 97b
depends: 48, 62, 27
owns.97a: src/main/brain/**, src/main/ipc/brain.ts, src/main/db/migrations/015_session_tokens.ts, tests/brainTokens.test.ts, tests/brainSnapshot.test.ts, tests/brainActivity.test.ts, tests/brainManager.test.ts, tests/dbSessionTokens.test.ts
edits.97a: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/sessions/translate.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/fakeMessages.ts, src/main/sessions/codex/runner.ts, src/main/sessions/copilot/runner.ts, src/main/sessionLinks/service.ts, src/main/sessionLinks/instance.ts, src/main/sessionLinks/grants.ts, src/main/sessionLinks/view.ts, src/main/appSettings/store.ts
owns.97b: src/renderer/src/brain/**, docs/slices/97-agent-brain/**, tests/brainLayout.test.ts, tests/brainModel.test.ts, tests/brainView.test.ts, tests/brainShortcut.test.ts
edits.97b: src/renderer/src/App.tsx, src/renderer/src/shell/Sidebar.tsx, src/renderer/src/overview/shortcuts.ts, src/renderer/src/overview/OverviewProvider.tsx
---

# Slice 97: Agent Brain

`queued`. Depends on: 48 (session links), 62 (nested sessions), 27 (usage meter), all done. Decisions: 20, 23, 24, 26, 28, 62, 78, 90, 104, 106, 366-389, 581-604, and P1-P22 below (decisions 1127-1148). Owns: see the frontmatter.

## Goal

A new screen, **Agent Brain**, shows every open session of every account as a living network: sessions are neurons (runtime color, size by tokens, state by animation), nested sessions hang off their parent on thick synapses, sessions that may read each other are joined by thin synapses that spark on every `read_session` and keep sparking during a `wait_for_session`, and accounts are soft colored lobes whose intensity and edge arcs show their plan usage. A hover card shows the last output or the pending question; a click opens a side panel that can answer a pending permission with Allow or Deny, or open the session. 2D glow by default, 3D orbit as a toggle.

The look and the motion are the Claude Design prototype `docs/slices/97-agent-brain/Main.dc.html` with its handoff `docs/slices/97-agent-brain/HANDOFF.md` (waldo: "Use that design - implement it!"). The prototype is the reference for drawing and layout; its `<x-dc>` markup, `{{holes}}`, `<sc-for>`, `<sc-if>`, `DCLogic` and `support.js` are canvas-runtime artefacts and are not ported.

Out of scope: Task-tool subagents inside a session (P8), imported and outside sessions (decision 28), a separate window (P1), a handover line between a session and its continuation (P17), inline answers to questions (P4), any usage call started by the brain (P15), the prototype's theme toggle and "Demo: spawn child" button.

## Verified against the code (2026-11-24, 66134e4)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `SessionSummary` has `status`, `waitingKind`, `unread`, `accountId`, `parentSessionId`, `usageLimit`, `turns`, `endedAt`; no token count | `src/shared/contracts.ts:196-236` | Add `tokens?: number \| null` (add-only). |
| `SessionStatus = 'working' \| 'waiting' \| 'idle' \| 'error' \| 'interrupted' \| 'done'`; `WaitingKind = 'permission' \| 'question'` | `contracts.ts:181-182` | Six states to draw; the design has five plus `interrupted` (P6). |
| `markDone` sets `endedAt` | `src/main/sessions/manager.ts:759` | Not used for the fade (P14: memory only). |
| Nesting is one level; a child cannot start children | DECISIONS 583 | Depth is 0 or 1 in practice; the layout still handles any depth. |
| Grants live in `session_links (reader_id, target_id, created_at)`; `LinkGrants` has `add`, `has`, `copy`, no list | `src/main/db/migrations/009_session_links.ts`, `src/main/sessionLinks/grants.ts:4-10` | Add `list()` to `LinkGrants`. |
| Every runtime's read and wait go through `LinkService.read` / `LinkService.wait` | `src/main/sessionLinks/service.ts:50-74`, `server.ts:59-61`, `sessions/codex/linkTools.ts:97-101` | One hook point for sparks for Claude, Codex and Copilot. |
| `LinkService.wait` polls every 1 s up to 10 min and returns on a stop reason or cancel | `service.ts:62-74`, `WAIT_POLL_MS`, `WAIT_MAX_MS` | `wait-start` before the loop, `wait-end` in a `finally`. |
| `manager.linkSubject(id)` gives the pending `PermissionRequest[]` of a live session (`broker.pending(id)`) | `manager.ts:2163-2178` | The snapshot's pending text comes from the broker. |
| Waiting text helpers `questionText`, `waitingOn` exist (not exported), redact input, cut tool input to `TOOL_INPUT_MAX` | `src/main/sessionLinks/view.ts:129-143` | Export both and reuse them for the card text. |
| A live session keeps `events: ChatEvent[]` in memory | `manager.ts:208-211` | Last output is read from it; no transcript load. |
| Claude result: `modelUsage: Record<string, ModelUsage>` is cumulative across turns, subagents included; `ModelUsage` has `inputTokens`, `outputTokens` (thinking included), `cacheReadInputTokens`, `cacheCreationInputTokens` | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:6236-6244`, `:1561-1573` | Tokens = sum over models of `inputTokens + outputTokens` (P10). |
| `result` is translated to `turn_result` without usage | `src/main/sessions/translate.ts:99-113` | Add `tokens?: number` to the `turn_result` event (add-only). |
| Codex sends `thread/tokenUsage/updated { tokenUsage: { total, last, modelContextWindow } }`; a breakdown has `totalTokens`, `inputTokens`, `cachedInputTokens`, `outputTokens`, `reasoningOutputTokens` | `docs/CODEX-FACTS.md:165-166, 256-258`; handled at `sessions/codex/runner.ts:666-670` | Tokens from `total`: `inputTokens - cachedInputTokens + outputTokens`. No probe needed. |
| Copilot sends `assistant.usage` per model call (`inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `reasoningTokens`); not handled today | `docs/COPILOT-FACTS.md:195, 491`; `sessions/copilot/runner.ts:403-410` | Add per-call `inputTokens + outputTokens` to the session's count. No probe needed. |
| Account usage for all three runtimes is `AccountUsage { windows: UsageWindow[] }`; Claude `5h`, `7d`; Codex primary, secondary; Copilot one premium window | `contracts.ts:626-643`, `src/main/usage/adapter.ts:30-32`, `sessions/codex/usage.ts:43-47`, `sessions/copilot/usage.ts:8-11` | Lobe arcs use `windows[0]` (thick) and `windows[1]` (thin). |
| The renderer has `api.usage.get(accountId)` and the `usage:changed` event | `contracts.ts:815-819, 906` | The brain reads figures; it never calls `usage.fetch` (P15). |
| `Account` has no color; `AccountStatus.subscriptionType` is the plan for Claude | `contracts.ts:42-56`, `:166-171` | Lobe hue from a fixed palette (P16); plan label from `authByAccount`. |
| `PermissionAnswer` has `allow_once` and `deny` | `contracts.ts:436-445`; `api.sessions.answer(id, requestId, answer)` `contracts.ts:724` | Allow and Deny in the side panel use them. |
| Themes have `scheme: 'light' \| 'dark'`, `fontUi`, `fontMono`; `currentPalette()`, `onThemeChange()` | `src/shared/themes.ts:22-39`, `src/renderer/src/theme/runtime.ts:131-150` | Light or dark follows the theme; no own toggle; fonts from the palette, no Google Fonts. |
| Routes: `{ kind: string; ... }` is open; `App.tsx` switches on `route.kind` | `src/renderer/src/shell/store.ts:7-12`, `src/renderer/src/App.tsx:25-32` | New route `{ kind: 'brain' }`. |
| The sidebar footer has rows `Archive`, `Settings`; no sidebar header exists | `src/renderer/src/shell/Sidebar.tsx:141-149` | A footer row `Agent Brain` above `Archive` (P19). |
| Shortcuts: Cmd+1..9, Cmd+K, Cmd+., Cmd+N, Cmd+Shift+N in `matchShortcut`; dispatched in `OverviewProvider` | `src/renderer/src/overview/shortcuts.ts:1-30`, `OverviewProvider.tsx:142-170` | Add `{ type: 'brain' }` for Cmd+Shift+B. |
| IPC groups are listed in `API_GROUPS`; events need no registration | `src/shared/ipc.ts:4` | Add `'brain'`. |
| `AppSettings` is stored by `appSettings/store.ts` with defaults in `DEFAULT_APP_SETTINGS` | `src/main/appSettings/store.ts:9, 48, 61` | Add `brain3d: boolean`, default `false`. |
| Latest migration is 014 | `ls src/main/db/migrations` | New `015_session_tokens.ts`. |
| Fake result messages are built in `fakeMessages.ts` | `src/main/sessions/fakeMessages.ts:86` | Add a `modelUsage` to the fake result. |

## Behaviour

### B1 Tokens per session (97a)

1. `src/main/brain/tokens.ts`:
   - `claudeTokens(modelUsage: unknown): number | null`: sum over every value of `inputTokens + outputTokens`; non-finite or missing fields count 0; null when `modelUsage` is not an object or has no entries.
   - `codexTokens(params: unknown): number | null`: from `params.tokenUsage.total`: `inputTokens - cachedInputTokens + outputTokens` (missing `cachedInputTokens` counts 0); null when `total` or `inputTokens` or `outputTokens` is missing. `reasoningOutputTokens` is not added.
   - `copilotCallTokens(data: unknown): number | null`: `inputTokens + outputTokens` of one `assistant.usage` event; null when either is missing.
   - `class TokenCounter`: per live process, `cumulative(reported: number): number` returns the delta since the last reported value of this process (first call: the whole value; a value lower than the last one counts as a reset and returns the value itself); `add(delta: number): number` returns `delta` unchanged. The caller adds the result to the stored total.
2. `translate.ts` `case 'result'`: `turn_result` gets `tokens: claudeTokens(m['modelUsage'])` when not null.
3. `manager.ts`:
   - `onTurnResult`: when `event.tokens` is a number, `addTokens(live, live.tokenCounter.cumulative(event.tokens))`.
   - Codex runner: a new host callback `onTokens(cumulative: number)` called from the `thread/tokenUsage/updated` case with `codexTokens(params)`; the manager handles it like the Claude cumulative value.
   - Copilot runner: in `readUsageEvent`, `assistant.usage` calls a new host callback `onTokenDelta(delta: number)` with `copilotCallTokens(event.data)`; the manager does `addTokens(live, delta)`.
   - `private addTokens(live, delta)`: `delta > 0` only; `summary.tokens = (summary.tokens ?? 0) + delta`; persist; emit `session:summary` at most once per second per session (trailing emit).
4. Migration 015 adds `tokens INTEGER` (NULL) to `sessions`; `repositories.ts` reads and writes it. No backfill. A session with `tokens` null shows "tokens: not reported" (B8) and the smallest size (P9).

### B2 Activity events (97a)

1. `src/main/brain/activity.ts`: `createBrainActivity(emit: (e: BrainSpark) => void, now: () => number)` with `read(readerId, targetId)`, `waitStart(readerId, targetId)`, `waitEnd(readerId, targetId)`.
2. `LinkService` gets an optional dep `activity?: { read; waitStart; waitEnd }`. `read`: after the access check passes and the subject exists, `activity.read(readerId, id)`. `wait`: after the check, `activity.waitStart(readerId, id)`; the loop runs inside `try { ... } finally { activity.waitEnd(readerId, id) }`.
3. Each call emits `brain:spark` at once (no coalescing). Memory only, never persisted, never logged above debug.
4. `instance.ts` wires `activity` with `safeEmit('brain:spark', ...)`.

### B3 Snapshot (97a)

1. `api.brain.snapshot(): Promise<BrainSnapshot>` (`src/main/ipc/brain.ts`, logic in `src/main/brain/snapshot.ts` `buildBrainSnapshot(deps)`):
   - `links`: every grant from `LinkGrants.list()` whose reader and target are both Claunes sessions that are not Done (origin `claunes`); `{ readerId, targetId }`, ordered by `created_at`.
   - `pending`: per live session with a pending request, the oldest one: `{ requestId, kind: 'permission' | 'question', text }`; `text` = `waitingOn(request)` (exported from `sessionLinks/view.ts`), for a question without the `Question: ` prefix.
   - `lastOutput`: per live session, the `text` blocks of the last `assistant_message` event with no `parentToolUseId` (`contracts.ts:454, 471-474`) that has at least one `text` block, joined with a space, whitespace collapsed to single spaces, cut to 160 characters plus `…` when longer (P18). Sessions with no assistant text are absent.
2. `brain:changed` (no payload) is emitted, coalesced to at most one per 1,000 ms (trailing), when: a grant is added or copied, a request becomes pending or is resolved, or a live session gets a new assistant text. The renderer then calls `snapshot()` again.
3. `LinkGrants.list(): { readerId: string; targetId: string; createdAt: string }[]` `SELECT reader_id, target_id, created_at FROM session_links ORDER BY created_at, reader_id, target_id`.

### B4 Setting (97a)

`AppSettings.brain3d: boolean`, default `false`; `settings.update({ brain3d })` validates `brain3d must be true or false`.

### B5 The screen (97b)

1. Route `{ kind: 'brain' }`; `App.tsx` renders `<BrainScreen />`.
2. Entry: a sidebar footer row `Agent Brain` above `Archive`, same classes and selected state as `Archive`; when the number of sessions that need you (B7.2) is > 0 a small amber pill with that number follows the text, `aria-label="<n> need you"`.
3. Cmd+Shift+B: `matchShortcut` returns `{ type: 'brain' }` (checked beside the Cmd+Shift+N rule); `OverviewProvider` opens the brain, or, when the route is already `brain`, goes back to the route it came from (memory only; `home` when there is none).
4. Top bar, left to right: the brain icon (the prototype's SVG), `Agent Brain` (h1), the summary `<n> agents · <m> accounts`, a spacer, the `Needs me only <count>` toggle button (`aria-pressed`), the segmented control `2D` `3D` (`role="radiogroup"`, `aria-label="View"`). No theme toggle.
5. Footer: the prototype's legend (Runtime: Claude, Codex, Copilot; State: working, waiting for you, idle, done, error, interrupted, unread result; Synapse: parent to child, reads or waits on) and the hint `Hover for detail · click to open` in 2D, `Drag to turn · pauses on hover` in 3D. No spawn button.
6. Empty: no open sessions shows the centered text `No open sessions. Start one with Cmd+N.` on the stage.

### B6 What is drawn (97b, `src/renderer/src/brain/model.ts` `toBrainModel(input)`)

1. Neurons: every session from the overview summaries with origin `claunes` and status other than `done`, plain chats included (P5); plus Done sessions that turned Done while this renderer ran, for 10 minutes after the renderer saw the change (P6, P14).
2. Runtime color: Claude `#EE8862` dark / `#C9542C` light, Codex `#34C9A6` / `#0A8C72`, Copilot `#AC8EFF` / `#7050D6` (prototype values).
3. Size: radius as in the prototype `addNode` from `tokens / maxTokens`, where `maxTokens` is the largest `tokens` among shown neurons (at least 1); null tokens = the minimum radius.
4. State mapping:

| Session | Drawn as | Needs me |
|---|---|---|
| `working` | soft pulse | no |
| `waiting` (permission or question) | amber throb, expanding rings, label `<title> · needs you` | yes |
| any status with `usageLimit` set | as `waiting`; hover kind `Out of usage`, text `limitLabel(usageLimit)` from `shared/usageLimit.ts` (P11) | yes |
| `error` | red ring and flicker | yes (P12) |
| `idle` | dim (core 0.42); blue unread dot when `unread` | no |
| `interrupted` | dim (core 0.42) with a grey ring `#8A93A6` (P6) | no |
| Done (seen this run) | hollow; alpha from 0.62 to 0 over 600 s, then removed with the shrink | no |

5. Thick synapse: `parentSessionId` to the session, when both are shown. New neurons grow out of their parent (prototype `spawn` idea: placed at the parent, then `relax(M, 140)`); a removed neuron shrinks over 400 ms, then `relax(M, 140)`.
6. Thin synapse: every snapshot link with both ends shown, drawn from reader to target, dotted when the two sessions are on different accounts. A `brain:spark` `read` sends one spark from reader to target; between `wait-start` and `wait-end` the link sparks continuously at the prototype's period. The hover card foot lists `reads <title>` or `waits on <title>` (`waits on` while a wait is active, else `reads`).
7. Lobes: one per account that has at least one shown neuron. Hue from the list `[222, 332, 84, 192, 30, 270, 150, 0]` by the account's index in all live accounts sorted by `createdAt`, wrapping (P16). Intensity `max(windows[0].percent, windows[1]?.percent ?? 0) / 100`, clamped to 0..1. Arc 1 (2.5 px) = `windows[0]`, arc 2 (1.5 px) = `windows[1]` when present. Label line 1 `<account label>` plus ` · <subscriptionType>` when known; line 2 the windows as `<label> <percent>%` joined by `  ·  ` (e.g. `5h 72%  ·  7d 41%`). No figures: intensity 0, no arcs, line 2 `usage unknown` (P15).
8. Layout: prototype `build`, `relax`, `lobes` in a fixed 1000 x 600 design space, scaled to the stage; lobe centres from the prototype's `cents` lists for 1-4 accounts, and for more than 4 accounts on a circle of radius 220 around (500, 300). Settle once (500 iterations) when the screen opens; afterwards only `relax(M, 140)` on an added or removed neuron. Positions ease toward `tx, ty` (never jump).
9. Theme: dark or light from `currentPalette().scheme`, updated on `onThemeChange`; canvas and DOM fonts `fontUi` and `fontMono` of the palette. The prototype's dark and light color sets are kept for the canvas; panel and card colors use the app's CSS variables.
10. Needs me only: dims every neuron that does not need you (table above) to 0.13, lobes by 0.7, as in the prototype `frame`. The count on the button = sessions that need you. Always starts off (P20).
11. 3D: the prototype's orbit projection (`th = base + spin * 0.16`), pauses on hover or while a panel is open, drag to turn. The segmented control saves `brain3d` through `api.settings.update` (P20). No sway option (P7).

### B7 Hover, panel, keyboard (97b)

1. Every neuron is a real `<button data-session="<id>">` positioned over its canvas neuron, `aria-label="<title>, <Claude|Codex|Copilot>, <state words>, <account label>"`; hover and focus show the card, `Escape` closes the panel.
2. Hover card (300 px): color dot and title; meta `<runtime> · <account label> · <state words>` plus ` · unread result`; kind `Pending permission`, `Question`, `Out of usage` or `Last output`; text = snapshot `pending.text`, the limit label, or `lastOutput`, else `No output yet`; foot `<n>k tokens` (rounded to whole thousands, `<1k` below 1,000) or `tokens: not reported`, then the link list, then ` · click to open`.
3. Side panel (340 px, right): title, meta, then:
   - permission: block `Pending permission` with the text and buttons `Allow` (`api.sessions.answer(id, requestId, { kind: 'allow_once' })`) and `Deny` (`{ kind: 'deny' }`); on rejection the panel shows `Could not answer: <message>` and stays open;
   - question: block `Question` with the text, no inline answer (P4);
   - else: `Last output` block;
   - always the button `Open session` (selects `{ kind: 'session', sessionId }`) and a close button `aria-label="Close agent"`.
4. State words: `working`, `waiting for you`, `idle`, `done`, `error`, `interrupted`, `out of usage`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface SessionSummary {
  // ...
  /** Slice 97 (P2, P10): input plus output tokens of the session, cache excluded; null or absent when never reported. */
  tokens?: number | null
}
// ChatEvent turn_result gets: tokens?: number  // Slice 97: Claude's cumulative modelUsage input + output
export interface BrainLink { readerId: SessionId; targetId: SessionId }
export interface BrainPending { requestId: string; kind: 'permission' | 'question'; text: string }
export interface BrainSnapshot {
  links: BrainLink[]
  pending: Record<SessionId, BrainPending>
  lastOutput: Record<SessionId, string>
}
export interface BrainSpark { readerId: SessionId; targetId: SessionId; kind: 'read' | 'wait-start' | 'wait-end'; at: IsoDate }
// ClaunesApi
brain: {
  /** Slice 97: grants between open sessions, pending requests and last output of live sessions. */
  snapshot(): Promise<BrainSnapshot>
}
// ClaunesEvents
'brain:spark': BrainSpark
'brain:changed': Record<string, never>
// AppSettings
/** Slice 97 (P20): Agent Brain in 3D. Default false. */
brain3d: boolean
```

```ts
// src/main/brain/tokens.ts
export function claudeTokens(modelUsage: unknown): number | null
export function codexTokens(params: unknown): number | null
export function copilotCallTokens(data: unknown): number | null
export class TokenCounter { cumulative(reported: number): number }
// src/main/brain/activity.ts
export interface BrainActivity { read(readerId: string, targetId: string): void; waitStart(readerId: string, targetId: string): void; waitEnd(readerId: string, targetId: string): void }
export function createBrainActivity(emit: (spark: BrainSpark) => void, now: () => Date): BrainActivity
// src/main/brain/snapshot.ts
export interface BrainSnapshotDeps {
  grants: { list(): { readerId: string; targetId: string; createdAt: string }[] }
  summaries(): SessionSummary[]
  pending(id: string): PermissionRequest[]
  events(id: string): readonly ChatEvent[] | undefined   // live sessions only
}
export function buildBrainSnapshot(deps: BrainSnapshotDeps): BrainSnapshot
// src/renderer/src/brain/model.ts
export interface BrainInput { summaries: SessionSummary[]; accounts: Account[]; authByAccount: Record<AccountId, AccountStatus>; usage: Record<AccountId, AccountUsage | null>; snapshot: BrainSnapshot; doneSeenAt: Record<SessionId, number>; now: number }
export function toBrainModel(input: BrainInput): BrainModelInput
// src/renderer/src/brain/layout.ts (ported from the prototype, pure)
export function build(model: BrainModelInput): LayoutModel
export function relax(M: LayoutModel, iterations: number): void
export function lobes(M: LayoutModel, snap: boolean): void
// src/renderer/src/brain/frame.ts (canvas drawing, ported from the prototype `frame`)
export function drawFrame(ctx: CanvasRenderingContext2D, M: LayoutModel, view: FrameView, now: number): Record<string, { x: number; y: number; r: number; d: number }>
// src/renderer/src/brain/BrainScreen.tsx, BrainCard.tsx, BrainPanel.tsx, brain.css
```

## Decisions

Followed: 20, 23, 24, 26 (shortcuts), 28 (outside sessions not live), 62, 78 (Done), 90 (usage limit), 104, 106 (no extra usage calls), 366-389 (links read-only, grants), 581-604 (nesting), and the safety rules (no network: no Google Fonts).

Choices made by waldo, 2026-11-24, released as decisions 1127-1148 (P<n> = 1126 + n):

- P1 Place: its own screen in the main window (route `brain`), not a separate window or a panel tab.
- P2 Size: session tokens, persisted on the session.
- P3 Watching: a thin line for every grant between shown sessions; a spark per `read_session`, continuous sparks during `wait_for_session`, from a memory-only activity event.
- P4 Click: a side panel as designed; Allow and Deny inline for a permission; a question shows its text and `Open session` only; `Open session` always.
- P5 Scope: every open session across all spaces and accounts, Claude, Codex and Copilot, plain chats included.
- P6 Done and interrupted: a session marked Done shows hollow and fades over 10 minutes, then leaves; interrupted is dimmed with a grey ring; a finished turn is idle with the blue unread dot.
- P7 3D: 2D by default plus a 3D orbit toggle in this slice; no sway option.
- P8 Subagents: not shown in v1.
- P9 Missing tokens: the smallest size and `tokens: not reported`; the slice does not block on it.
- P10 Token sum: input plus output, cache reads and writes excluded.
- P11 Out of usage: drawn as waiting, counts for Needs me only.
- P12 Needs me only: waiting sessions plus errors (and out of usage, P11) stay lit.
- P13 Parts: 97a main, then 97b renderer.
- P14 Restart: the Done fade is memory only; after a restart the brain shows open sessions only.
- P15 No usage figures: neutral lobe, no arcs, `usage unknown`; the brain never starts a usage call.
- P16 Lobe color: fixed palette of 8 hues by account `createdAt` order.
- P17 Handover: no special line; the continuation is a normal neuron.
- P18 Last output: the last assistant text, whitespace collapsed, first 160 characters; `No output yet` without one.
- P19 Entry: sidebar footer row `Agent Brain` above `Archive` with an amber count pill, plus Cmd+Shift+B (toggles back).
- P20 Remembered: the 2D/3D choice in `AppSettings.brain3d`; Needs me only always starts off.
- P21 3D switch: a segmented `2D | 3D` control in the top bar where the prototype's theme toggle was.
- P22 Design: the prototype and its handoff are the reference for look, motion, layout and strings (waldo: "Use that design - implement it!"); its theme toggle and demo spawn button are dropped, its fonts replaced by the theme's.

## Tests (Red first)

97a:
- `tests/brainTokens.test.ts`: `claudeTokens({ a: { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 900, cacheCreationInputTokens: 50 }, b: { inputTokens: 1, outputTokens: 2 } })` is 18.
- `tests/brainTokens.test.ts`: `claudeTokens(undefined)`, `claudeTokens({})` are null.
- `tests/brainTokens.test.ts`: `codexTokens({ tokenUsage: { total: { inputTokens: 14233, cachedInputTokens: 11264, outputTokens: 5, reasoningOutputTokens: 0 } } })` is 2974.
- `tests/brainTokens.test.ts`: `copilotCallTokens({ inputTokens: 100, outputTokens: 20, cacheReadTokens: 5000 })` is 120; missing `outputTokens` is null.
- `tests/brainTokens.test.ts`: `TokenCounter.cumulative` 100 then 150 then 40 returns 100, 50, 40.
- `tests/dbSessionTokens.test.ts`: temp `CLAUNES_HOME`, migrate, upsert a summary with `tokens: 1234`, list returns 1234; a row from before migration 015 reads `tokens` null.
- `tests/brainManager.test.ts`: fake SDK session, two turns whose results carry `modelUsage` totals 100 and 250 input+output: `summary.tokens` is 250 and one `session:summary` per second at most (fake clock).
- `tests/brainManager.test.ts`: fake Codex host calls `onTokens(500)` then `onTokens(700)`: `tokens` 700; fake Copilot host calls `onTokenDelta(30)` twice: `tokens` 60.
- `tests/brainActivity.test.ts`: `LinkService.read` with a granted link emits one `read` spark (reader, target); a refused read (no grant) emits none.
- `tests/brainActivity.test.ts`: `LinkService.wait` with a fake clock emits `wait-start`, then `wait-end` once when the subject turns idle, and also `wait-end` when the signal aborts.
- `tests/brainSnapshot.test.ts`: grants A->B, A->C where C is Done and D is imported: `links` holds only A->B.
- `tests/brainSnapshot.test.ts`: a live session with a pending `Bash` request and one with `AskUserQuestion`: `pending` kinds `permission` and `question`, question text without `Question: `.
- `tests/brainSnapshot.test.ts`: last assistant text of 400 characters with newlines: `lastOutput` is 160 characters plus `…`, no newline.
- `tests/brainSnapshot.test.ts`: three grant additions within 1,000 ms emit one `brain:changed` (fake timers).
- `tests/appSettings.test.ts` style, inside `tests/brainManager.test.ts`: `settings.update({ brain3d: 'x' })` rejects with `brain3d must be true or false`; default false.

97b:
- `tests/brainModel.test.ts`: summaries with one `done` session not seen changing, one `working`, one imported: model has only the working session.
- `tests/brainModel.test.ts`: a session seen turning Done at t0: shown at t0 + 599 s, gone at t0 + 600 s.
- `tests/brainModel.test.ts`: `idle` with `usageLimit` maps to the waiting look and counts for Needs me; `error` counts; `interrupted` does not.
- `tests/brainModel.test.ts`: three accounts created in order get hues 222, 332, 84; an account without usage gets intensity 0, no arcs, line 2 `usage unknown`.
- `tests/brainModel.test.ts`: tokens null gets the minimum radius; the largest tokens gets the maximum.
- `tests/brainLayout.test.ts`: `build` on the prototype's 6-agent data then `relax(M, 500)`: no two neurons of the same account closer than `r1 + r2 + padIn - 1`; all `tx` in 50..950, `ty` in 95..540.
- `tests/brainLayout.test.ts`: adding one neuron and `relax(M, 140)` moves no existing neuron more than 40 design units.
- `tests/brainView.test.ts`: render `BrainScreen` with fakes: one `button[data-session]` per neuron with the `aria-label` of B7.1; a waiting session shows `<title> · needs you`.
- `tests/brainView.test.ts`: click a waiting neuron, click `Allow`: `api.sessions.answer` called with `(id, requestId, { kind: 'allow_once' })`; a question shows no `Allow`.
- `tests/brainView.test.ts`: `3D` click calls `settings.update({ brain3d: true })`; `Needs me only` sets `aria-pressed="true"`.
- `tests/brainShortcut.test.ts`: `matchShortcut({ key: 'b', metaKey: true, shiftKey: true, ... })` is `{ type: 'brain' }`; `{ key: 'b', metaKey: true }` is null.

Mutation: in `LinkService.wait`, move `activity.waitEnd` out of the `finally` into the normal return path only. The test "`LinkService.wait` ... also `wait-end` when the signal aborts" in `tests/brainActivity.test.ts` must fail.

## Smoke

```
npm run build
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh
```

On the test copy (yellow "TEST COPY" banner), with a `Test-Brain` profile on the fake SDK:
1. Start two sessions; the footer row `Agent Brain` opens the screen; two neurons in one lobe, labelled with the account.
2. Paste the link of session 1 into session 2 and let the fake call `read_session`: a thin line appears and a spark runs from 2 to 1.
3. Let the fake raise a permission in session 1: amber throb, `needs you` label, the footer row pill shows 1; open the panel, `Allow`: the session goes on working.
4. `3D`: the brain orbits; quit and relaunch with `SMOKE_RESTART=<pid>` and the same `CLAUNES_HOME`: 3D is still on, Needs me only is off.
5. Cmd+Shift+B twice returns to the previous screen.
6. Switch the theme to a light one: the canvas turns light.

Stop only the test copy's own pid. Never the running app.

Manual steps for waldo (not blocking): M1 one real Claude, one Codex and one Copilot session: neuron sizes grow after turns and the hover shows plausible `<n>k tokens`.

## Files

97a owns: `src/main/brain/{tokens,activity,snapshot}.ts`, `src/main/ipc/brain.ts`, `src/main/db/migrations/015_session_tokens.ts`, `tests/{brainTokens,brainSnapshot,brainActivity,brainManager,dbSessionTokens}.test.ts`.

97a one-concern edits: `contracts.ts` (B1, B3, B4 types, add-only), `shared/ipc.ts` (`'brain'` in `API_GROUPS`), `ipc/index.ts` (register), `migrations/index.ts` (015), `repositories.ts` (`tokens` column), `translate.ts` (`tokens` on `turn_result`), `manager.ts` (`addTokens`, `onTokens`, `onTokenDelta`, `brain:changed` triggers, snapshot deps), `singleton.ts` (wiring), `fakeMessages.ts` (`modelUsage`), `codex/runner.ts` (`onTokens`), `copilot/runner.ts` (`onTokenDelta`), `sessionLinks/service.ts` (activity hook), `sessionLinks/instance.ts` (wiring), `sessionLinks/grants.ts` (`list`; note: `grants.ts` is slice 48's file, the one method is the only edit), `sessionLinks/view.ts` (export `waitingOn`, `questionText`), `appSettings/store.ts` (`brain3d`).

97b owns: `src/renderer/src/brain/**`, `docs/slices/97-agent-brain/**` (already copied), `tests/{brainLayout,brainModel,brainView,brainShortcut}.test.ts`.

97b one-concern edits: `App.tsx` (route), `shell/Sidebar.tsx` (footer row), `overview/shortcuts.ts` (`brain`), `overview/OverviewProvider.tsx` (dispatch, previous route). `brain.css` is imported by `BrainScreen.tsx` itself, as `archive/ArchiveBrowser.tsx:10` does.

## Done when

README rules, the `STATUS.md` rows 97a and 97b, `npm test`, `npm run typecheck`, the smoke above, the review by `claunes-reviewer` returning `LAND`, then land 97a before 97b starts.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
