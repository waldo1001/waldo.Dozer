---
slice: 105
title: Agents: rename, zoom with detail, chat in the side panel
parts: 105a, 105b
depends: 97
owns.105a: src/renderer/src/brain/zoom.ts, src/renderer/src/brain/BrainTags.tsx, tests/brainZoom.test.ts, tests/brainTags.test.ts
edits.105a: src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/frame.ts, src/renderer/src/brain/brain.css, src/renderer/src/shell/Sidebar.tsx, tests/brainView.test.ts
owns.105b: src/renderer/src/chat/useSessionEvents.ts, src/renderer/src/brain/BrainChat.tsx, tests/brainChatPanel.test.ts
edits.105b: src/renderer/src/brain/BrainPanel.tsx, src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/actions.ts, src/renderer/src/brain/uiState.ts, src/renderer/src/brain/brain.css, src/renderer/src/overview/SessionView.tsx, tests/brainView.test.ts
---

# Slice 105: Agents: rename, zoom with detail, chat in the side panel

`now`. Depends on: 97 (done). Decisions: 1127-1148 (97), 1130 and 1145 revised here; P1-P19 below = decisions 1207-1225. Owns: see the frontmatter.
Renderer only: no main, preload or contracts change.

## Goal

The screen called `Agent Brain` is called `Agents`. You can zoom into it (pinch, scroll wheel, buttons) and drag to move in 2D; the
further in, the more each agent shows under its neuron (title, then runtime/account/state/tokens, then its last output or pending
request). Clicking an agent opens its live chat in the side panel, with the composer focused, so you continue the conversation without
leaving the screen.

Out of scope: renaming code names (route `brain`, folder `src/renderer/src/brain`, css classes, `brain:*` channels, `AppSettings.brain3d`,
Cmd+Shift+B stay); remembering zoom or pan; model, mode or effort pickers, slash menu, Run and file links in the panel; a resizable panel;
label collision handling.

## Verified against the code (2026-11-24, 7d72f17)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The visible name `Agent Brain` appears in the sidebar row, the screen's `aria-label` and `h1`, and one test. | `grep -rniE "agent ?brain" src tests`: `Sidebar.tsx:148`, `BrainScreen.tsx:91`, `BrainScreen.tsx:94`, `tests/brainView.test.ts:56`; comments only in `Sidebar.tsx:55`, `shortcuts.ts:1,15`, `contracts.ts:253,648,932`, `manager.ts:2885` | 105a changes the three strings and the test; comments may stay (P1). |
| All neuron, lobe and synapse sizes scale with the projected `s`; positions come from one projection `P()`. | `frame.ts:81-91` (`P`), `:113`, `:119` (`n.p`, `a.p`), radii `n.r * ks * p.s` (`:250`ff), lobes `a.R * ks * a.p.s` (`:151`), arcs `a.R * kx * lp.s` (`:163-164`), synapse width `ks * (p.p.s + n.p.s)/2` | Zoom = one affine step after `P()`: `x' = ox + z*x`, `y' = oy + z*y`, `s' = s*z`. Nothing else in the frame needs to know. |
| The frame loop positions the DOM buttons from `drawFrame`'s `ScreenPoint`s every frame. | `BrainScreen.tsx:250-261` | The detail tags are positioned in the same loop from the same points. |
| The waiting neuron carries its own label `<title> · needs you` inside its button. | `BrainScreen.tsx:129`, css `.brain-wait-label` `brain.css:111-123` | At detail level 1+ that label is not rendered; the tag shows the title instead (B2.4). |
| 3D projection depth: `d = Z2`, `sc = 1600/(1600+Z2)`; larger `d` is further away. | `frame.ts:87-90` | Tags hidden when `q.d > 0` in 3D (back half). |
| Drag in 3D turns the orbit; pointer handlers on the stage. | `BrainScreen.tsx:299-307`, `:111` | 2D drag pans; 3D keeps turning. Handlers ignore events from inside `.brain-panel`. |
| The panel is a 340 px absolute overlay in the stage, `overflow: auto`. | `brain.css:184-205`, `BrainScreen.tsx:135` | Becomes 480 px, column layout, the chat takes the rest of the height. |
| Escape on `window` closes the panel on any Escape. | `BrainScreen.tsx:267-275` | Changed by B5.6. |
| The composer stops propagation of the Escape it handles (slash menu). | `Composer.tsx:226-229` | Such an Escape never reaches the window listener. |
| The session chat log = `sessions.events(id)` snapshot + `session:event` folded with `foldEvent`, inside SessionView. | `SessionView.tsx:79-92` | Moved to `useSessionEvents` (105b) and used by both. |
| SessionView marks read on open and when `summary.unread` turns true. | `SessionView.tsx:103-109` | BrainChat does the same (P15). |
| `ChatPane` takes `events`, `draftKey`, `onSend`, `onAnswer`, `onStop`, `composerPlaceholder`, `autoFocusComposer`, `slashMenu`, `codex`; the permission and question cards are answered inline through `onAnswer`. | `ChatPane.tsx:15-39` | The panel's own Allow/Deny block is dropped (P6). |
| `composerPlaceholder` is shown only when no permission or question waits. | `Composer.tsx:41-45` | `Message <title>` otherwise the waiting texts stay. |
| Composer focuses on mount when `autoFocus && shortcutsActive`. | `Composer.tsx:77-78` | `key={sessionId}` remounts per agent, so switching focuses again. |
| `answerOpen`, `answerPermission` and `answerError` are used only by the brain panel and its tests. | `grep -rn "answerOpen\|answerPermission\|answerError" src tests` | Removed in 105b with their tests. |
| `BrainNeuron` has `runtime`, `title`, `unread`, `kind`, `text`, `tokens`, `stateWords`, `accountLabel`. | `model.ts:27-51`; `metaLine` `model.ts:256`, `tokensLabel` `model.ts:101` | All tag content comes from the model; no new data. |
| Pinch arriving as a `wheel` event with `ctrlKey`, and the window itself not zooming on pinch, are not recorded in `docs/SDK-FACTS.md`; no `setVisualZoomLevelLimits` in `src/main`. | `grep -rn "VisualZoom\|setZoom" src/main` (no hits) | Manual step M1 by waldo; the wheel path is tested with plain wheel events. |
| Spec 103a (queued) edits `Sidebar.tsx`. | `docs/slices/103-profiles-accounts-under-settings.md` frontmatter | 105a's edit there is the one text line; no `notWith` (P19). |

## Behaviour

### B1. Rename (105a)

1. `Sidebar.tsx:148`: the footer row text is `Agents`. The comment on `:55` says `Agents row`.
2. `BrainScreen.tsx` `BrainScreenView`: `<section className="brain" aria-label="Agents">` and `<h1>Agents</h1>`.
3. Nothing else is renamed (P1).

### B2. Zoom and pan (105a, `zoom.ts`, `BrainScreen.tsx`, `frame.ts`)

1. State `BrainZoom { z, ox, oy }` in a ref of `BrainScreen` (read by the frame loop) plus React state for the percent and the detail
   level, set only when they change. Starts at `{ z: 1, ox: 0, oy: 0 }` on every mount; not remembered (P8).
2. Range `ZOOM_MIN = 1` to `ZOOM_MAX = 6`. `clampZoom` clamps `z` to the range and in 2D `ox` to `[W*(1-z), 0]`, `oy` to `[H*(1-z), 0]`
   (P17), where `W`, `H` are the stage size in CSS px. At `z = 1` that is `ox = oy = 0`, today's fit exactly.
3. 3D: always centred, `ox = W/2*(1-z)`, `oy = H/2*(1-z)` (`centred()`), no pan (P9). Switching 2D/3D keeps `z`; going back to 2D clamps.
4. Wheel on the stage (also trackpad pinch, which arrives as a wheel event with `ctrlKey`): a native `wheel` listener with
   `{ passive: false }` added in a `useEffect` on the stage; it calls `preventDefault()` and `zoomAt(v, wheelFactor(e.deltaY), px, py, W, H)`
   with the pointer position relative to the stage in 2D, the stage centre in 3D. `wheelFactor(d) = Math.exp(-d * 0.01)`. A wheel event
   whose target is inside `.brain-panel` is ignored (no `preventDefault`), so the chat scrolls.
5. `zoomAt` keeps the base point under `(px, py)` fixed: `b = (p - o) / z`, `o' = p - z' * b`, then `clampZoom`.
6. Top bar, between `Needs me only` and the `2D | 3D` control, a group `<div className="brain-zoom" role="group" aria-label="Zoom">` with
   three buttons: `−` (U+2212, `aria-label="Zoom out"`), `<n>%` (`aria-label="Reset zoom"`, text `zoomLabel(z)` = `Math.round(z*100) + '%'`),
   `+` (`aria-label="Zoom in"`) (P12). `+` and `−` call `zoomAt` with factor `1.25` and `1/1.25` around the stage centre (P13). Reset
   sets `{1,0,0}`. `−` is `disabled` at `z <= 1`, `+` at `z >= 6`.
7. 2D drag pans: pointer down on the stage (not inside `.brain-panel`) records the start; once the pointer moved more than
   `DRAG_CLICK_PX = 4` px from the start the drag pans by the movement (`panBy`) and the next neuron click is ignored (P17). Pointer up
   or leave ends the drag. In 3D the existing turn drag stays, also ignoring `.brain-panel`.
8. `frame.ts`: `FrameView` gets `zoom: { z: number; ox: number; oy: number }` (optional; absent = `{1,0,0}`, so existing tests pass).
   `drawFrame` applies `applyZoom` to the result of `P()` for nodes and accounts (`x' = ox + z*x`, `y' = oy + z*y`, `s' = s*z`;
   `f` and `d` unchanged). Account name text keeps its 12/11 px size.
9. Footer hint (P12): 2D `Pinch or scroll to zoom · drag to move · click to chat`; 3D `Drag to turn · pinch or scroll to zoom · click to chat`.

### B3. Detail tags (105a, `BrainTags.tsx`)

1. `detailLevel(z)`: `0` below `1.5`, `1` from `1.5`, `2` from `2.5`, `3` from `4` (P3).
2. Level 0: no tags; everything as today.
3. Level 1+: one `<div className="brain-tag" data-tag="<id>" aria-hidden="true">` per neuron in the stage, `pointer-events: none`,
   positioned by the frame loop at `(q.x, q.y + q.r + 6)` with `transform: translate(x, y) translateX(-50%)`, `opacity` = node
   `vis * p.f` (read from the layout node), `display: none` when the node is gone from `scr` or, in 3D, when `q.d > 0`. Its z-index is
   the button's z-index; the hovered neuron's tag gets `z-index: 5000` (P14).
   - Level 1: line 1 `.brain-tag-title` = `title`, plus ` · needs you` when `look === 'waiting'` (amber class `brain-tag-wait`).
   - Level 2: plus line 2 `.brain-tag-meta` = `metaLine(n) + ' · ' + tokensLabel(n.tokens)`.
   - Level 3: plus `.brain-tag-kind` = `n.kind` (amber class as `kindClass` when not `Last output`) and `.brain-tag-text` = `n.text`
     (max 4 lines, `-webkit-line-clamp: 4`), tag `max-width: 240px`.
4. At level 1+ the button does not render its `.brain-wait-label` (the tag shows the title).
5. Tags are text, not canvas: the font stays sharp at any zoom; font sizes 12 px title, 11 px the rest.
6. `BrainTags({ model, level })` renders the tags; `tagLines(n: BrainNeuron, level: 0|1|2|3): string[]` is the pure part that the tests call.

### B4. Side panel shell (105b, `BrainPanel.tsx`, `brain.css`)

1. Width `480px` (`max-width: calc(100% - 24px)`), still the overlay at the right of the stage (P10); `display: flex; flex-direction: column;
   overflow: hidden`; the chat area `.brain-panel-chat` is `flex: 1; min-height: 0`.
2. Head as today: runtime dot, `h2` title, round close button `aria-label="Close agent"`. Under it the meta line (`metaLine`) and, in one
   row, the foot text (`footText`) and the `Open session` button (P7).
3. The summary block (kind, text, Allow, Deny, `Could not answer: …`) is removed (P6). `BrainPanelHandlers` loses `onAnswer`; `BrainUi`
   loses `answerError` and the `answerError` action; `actions.ts` loses `answerPermission` and `answerOpen` (only `chooseView` stays).
4. `BrainPanel` gets a prop `chat: React.ReactNode`, rendered inside `.brain-panel-chat`. `BrainScreenView` passes `chat` from a new prop
   `renderChat?: (n: BrainNeuron) => React.ReactNode` (absent in the static tests = nothing in the area).

### B5. The chat (105b, `BrainChat.tsx`, `useSessionEvents.ts`)

1. `useSessionEvents(id)` is SessionView's effect at `SessionView.tsx:79-92` moved into `src/renderer/src/chat/useSessionEvents.ts`,
   unchanged in behaviour, plus a `gone` flag so a snapshot that answers after the id changed or the view unmounted is dropped.
   `SessionView` uses it (`const events = useSessionEvents(id)`); its `setEvents` state and the `foldEvent` import go.
2. `BrainChat({ sessionId, title, codex, unread })`: `ChatPane` with `key={sessionId}`, `draftKey={sessionId}`, `events`,
   `composerPlaceholder={'Message ' + title}` (P18), `autoFocusComposer` true (P16), `slashMenu={false}`, `codex`,
   `onSend={(text, att) => api.sessions.send(sessionId, text, att)}`, `onAnswer` → `api.sessions.answer`, `onStop` → `api.sessions.stop`.
   No `onRunScript`, `onOpenPath`, `toolJump` (P15).
3. Mark read: `api.sessions.markRead(sessionId)` on mount and whenever `sessionId` changes, and again when `unread` turns true while open
   (as `SessionView.tsx:103-109`) (P15).
4. A rejected `answer` or `stop`: an error line `<div className="brain-error" role="alert">` above the chat with the message stripped of
   `Error invoking remote method '…': (Error: )?` (same regex as `SessionView` `report`); a click on it clears it; switching agent clears it.
5. `codex` = `neuron.runtime === 'codex'`.
6. Escape (`BrainScreen.tsx` window listener): closes the panel only when `event.defaultPrevented` is false and `document.activeElement`
   is not a `textarea`, `input` or `[contenteditable]` (P5). So right after opening (composer focused) Escape does nothing; after clicking
   outside the composer it closes.
7. Clicking another neuron while the panel is open switches the panel to that agent (P11): `open` with the new id; the chat remounts on the
   new key, its draft comes from `draftKey`. Clicking the open neuron again changes nothing.
8. Opening and closing the panel never quits, stops or marks Done any session.

## Interfaces

```ts
// src/renderer/src/brain/zoom.ts (105a)
export interface BrainZoom { z: number; ox: number; oy: number }
export const ZOOM_MIN = 1
export const ZOOM_MAX = 6
export const ZOOM_STEP = 1.25
export const WHEEL_K = 0.01
export const DRAG_CLICK_PX = 4
export const DETAIL_TITLE = 1.5
export const DETAIL_META = 2.5
export const DETAIL_TEXT = 4
export const initialZoom: BrainZoom // { z: 1, ox: 0, oy: 0 }
export function clampZoom(v: BrainZoom, w: number, h: number): BrainZoom
export function centred(z: number, w: number, h: number): BrainZoom
export function zoomAt(v: BrainZoom, factor: number, px: number, py: number, w: number, h: number): BrainZoom
export function panBy(v: BrainZoom, dx: number, dy: number, w: number, h: number): BrainZoom
export function wheelFactor(deltaY: number): number
export function detailLevel(z: number): 0 | 1 | 2 | 3
export function zoomLabel(z: number): string
export function applyZoom<T extends { x: number; y: number; s: number }>(p: T, v: BrainZoom): T

// src/renderer/src/brain/BrainTags.tsx (105a)
export function tagLines(n: BrainNeuron, level: 0 | 1 | 2 | 3): string[]
export function BrainTags(props: { model: BrainModelInput; level: 0 | 1 | 2 | 3 }): React.JSX.Element | null

// src/renderer/src/brain/frame.ts (105a): FrameView gains
zoom?: BrainZoom

// src/renderer/src/brain/BrainScreen.tsx: BrainScreenHandlers gains (105a)
onZoomIn(): void
onZoomOut(): void
onZoomReset(): void
// BrainScreenViewProps gains (105a) `zoomPercent: string; level: 0 | 1 | 2 | 3`, (105b) `renderChat?: (n: BrainNeuron) => React.ReactNode`
// BrainScreenHandlers loses onAnswer (105b)

// src/renderer/src/chat/useSessionEvents.ts (105b)
export function useSessionEvents(id: SessionId): ChatEvent[]

// src/renderer/src/brain/BrainChat.tsx (105b)
export function BrainChat(props: { sessionId: SessionId; title: string; codex: boolean; unread: boolean }): React.JSX.Element
```

## Decisions

Follows 1127-1129, 1131-1144, 1146-1148 (slice 97). Revises 1130 (P6) and 1145 (P1). Waldo's answers, 2026-11-24, released as decisions 1207-1225 (P<n> = 1206 + n):

- P1 Rename: visible text only (sidebar row, `aria-label`, `h1`, README) says `Agents`; route, folder, classes, channels, `brain3d` and Cmd+Shift+B stay.
- P2 Zoom input: trackpad pinch and scroll wheel zoom around the pointer; 2D drag pans (3D drag turns); `−`, percent reset, `+` in the top bar.
- P3 Detail: 3 steps: from 1.5x title, from 2.5x plus runtime · account · state · tokens, from 4x plus kind and the 160-character text.
- P4 Click: the side panel shows the chat and composer.
- P5 Escape closes the panel unless focus is in a text field or something handled it already.
- P6 The old summary block with Allow/Deny goes; the permission and question cards in the chat answer.
- P7 The panel keeps dot, title, close and `Open session`.
- P8 Zoom range 1x-6x, not remembered; every open starts at 100%.
- P9 3D: zoom too, around the centre, no pan; tags hidden for neurons in the back half.
- P10 Panel 480 px overlay; the canvas does not move aside.
- P11 Clicking another neuron switches the panel; drafts stay per session.
- P12 Buttons `−` / `<n>%` (reset) / `+`; hints `Pinch or scroll to zoom · drag to move · click to chat` (2D) and `Drag to turn · pinch or scroll to zoom · click to chat` (3D).
- P13 Buttons zoom by x1.25; wheel and pinch by `exp(-deltaY × 0.01)`.
- P14 Overlapping tags are allowed; the hovered neuron's tag is on top. No collision layout.
- P15 Panel chat: messages, cards, composer and Stop only; opening marks the session read. No pickers, slash menu, Run or file links.
- P16 The composer is focused when the panel opens or switches.
- P17 Pan is clamped to the edges of the zoomed brain; a drag under 4 px is still a click.
- P18 Composer placeholder `Message <title>`.
- P19 Cut: 105a rename + zoom + tags, then 105b chat panel; may run beside 103a (one text line in `Sidebar.tsx`).

## Tests (Red first)

105a, `tests/brainZoom.test.ts` (pure, no DOM):
- `clampZoom({z:8,ox:5,oy:5},1000,600)` → `{z:6, ox:0, oy:0}`; `clampZoom({z:0.5,ox:-10,oy:0},1000,600)` → `{z:1,ox:0,oy:0}`.
- `clampZoom({z:2,ox:-1500,oy:-700},1000,600)` → `{z:2, ox:-1000, oy:-600}`.
- `zoomAt(initialZoom, 2, 250, 150, 1000, 600)` → `{z:2, ox:-250, oy:-150}` (the point (250,150) stays under the pointer).
- `zoomAt({z:2,ox:-250,oy:-150}, 0.5, 400, 400, 1000, 600)` → `{z:1,ox:0,oy:0}` (zooming out ends at the fit).
- `panBy({z:2,ox:-500,oy:-300}, 100, -50, 1000, 600)` → `{z:2, ox:-400, oy:-350}`; `panBy(initialZoom, 30, 30, 1000, 600)` → `initialZoom`.
- `centred(2,1000,600)` → `{z:2, ox:-500, oy:-300}`.
- `wheelFactor(-100)` ≈ `Math.E`; `wheelFactor(0)` = `1`.
- `detailLevel` for 1, 1.49, 1.5, 2.49, 2.5, 3.99, 4, 6 → 0, 0, 1, 1, 2, 2, 3, 3.
- `zoomLabel(1)` = `100%`, `zoomLabel(1.5625)` = `156%`.
- `applyZoom({x:10,y:20,s:1,f:0.5,d:3},{z:2,ox:-5,oy:-6})` → `{x:15,y:34,s:2,f:0.5,d:3}`.

105a, `tests/brainTags.test.ts` (`toBrainModel` fixtures as in `brainView.test.ts`, `renderToStaticMarkup`):
- `tagLines(s1, 0)` → `[]`; `tagLines(s1, 1)` → `['Test-s1 · needs you']`; `tagLines(s2, 1)` → `['Test-s2']`.
- `tagLines(s1, 2)[1]` = `'Claude · Test-a1 · waiting for you · 18k tokens'` (take the exact tokens text from `tokensLabel(18_400)`).
- `tagLines(s1, 3)` ends with `'Pending permission'`, `'Bash: git push origin x'`; `tagLines(s2, 3)` ends with `'Last output'`, `'Edited the table'`.
- `BrainTags` at level 0 renders nothing; at level 1 renders 4 `data-tag` divs with `aria-hidden="true"`.

105a, `tests/brainView.test.ts` (edit):
- the existing top-bar test expects `<h1>Agents</h1>` and `aria-label="Agents"`.
- with `level: 1` the `· needs you` text is in a `brain-tag` and not in a `brain-wait-label`; with `level: 0` it is in `brain-wait-label` as today.
- the zoom group: `aria-label="Zoom out"` is `disabled` at `zoomPercent: '100%'`, the reset button shows `100%`.
- the hints: 2D `Pinch or scroll to zoom · drag to move · click to chat`, 3D `Drag to turn · pinch or scroll to zoom · click to chat`.
- `drawFrame` with `zoom: {z:2, ox:-500, oy:-300}` on the existing fake 2D context returns `r` twice the `r` without zoom for the same node, and `x` = `-500 + 2 * x0`.

105b, `tests/brainChatPanel.test.ts` (`vi.mock` of `lib/api` with `sessions.{events,send,answer,stop,markRead}` fakes and `on`):
- `renderToStaticMarkup(BrainPanel(...chat: <span>CHAT</span>))` contains `CHAT`, `aria-label="Close agent"`, `>Open session<`, and no `>Allow<`, no `>Deny<`, no `Could not answer`.
- `.brain-panel` css width rule is `480px` (read `brain.css` as text and match `/\.brain-panel \{[^}]*width: 480px/`).
- `BrainScreenView` with `openId: 's2'` and `renderChat: (n) => 'chat:' + n.id` contains `chat:s2`.
- `BrainChat` static render contains the placeholder `Message Test-s2`.
- `useSessionEvents` via a tiny test component with `react-dom/client` in jsdom (or `act` + `createRoot`): `events('s1')` resolves `[e1]`, then a `session:event` for `s1` folds in, one for `s2` is ignored; unmount before the snapshot resolves leaves no state update (no act warning).
- Escape rule as a pure helper `escapeCloses(event: { defaultPrevented: boolean }, active: Element | null): boolean` exported from `BrainScreen.tsx`: true for `body`, false for a `textarea`, `input`, a `[contenteditable]` element, and for `defaultPrevented: true`.
- `brainUiReducer` with `open` `s1` then `open` `s2` → `openId: 's2'`; `BrainUi` has no `answerError` key.

Mutation (105a): in `zoomAt`, compute `o' = p - z * b` (old `z` instead of `z'`). `tests/brainZoom.test.ts` "the point (250,150) stays under the pointer" must fail.
Mutation (105b): in `escapeCloses`, drop the `textarea` check. The Escape test "false for a textarea" must fail.

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

In the test copy (yellow `TEST COPY` banner), with a `Test-smoke` profile on the fake SDK, start two sessions and send each one message.

105a: the sidebar footer row reads `Agents`; Cmd+Shift+B opens it, the top bar reads `Agents`. Click `+` four times: the percent reads
`244%` and every neuron shows title and meta line; `+` four more times: 600%, text lines appear, `+` disabled. Drag in 2D: the view moves
and stops at the edge. Reset: `100%`, no tags. Switch to 3D, `+`: zoom around the centre, back tags hidden. Wheel over the canvas zooms.

105b: click a neuron: the 480 px panel shows that session's messages and the focused composer with `Message <title>`. Type `hello` and
Enter: the fake SDK answers in the panel. Escape while in the composer: the panel stays. Click on the panel head, Escape: it closes.
Open one, click the other neuron: the panel switches, the first draft is still there when you switch back. A session with the blue unread
dot loses it when opened. Stop the test copy with `SMOKE_RESTART` or its own pid only.

Manual steps for waldo: M1, trackpad pinch on his Mac (the smoke has no trackpad) zooms around the fingers and does not zoom the whole
window.

## Files

105a owns `src/renderer/src/brain/zoom.ts`, `src/renderer/src/brain/BrainTags.tsx`, `tests/brainZoom.test.ts`, `tests/brainTags.test.ts`;
edits `BrainScreen.tsx` (zoom state, wheel/drag, buttons, tags, hints, `aria-label`/`h1`), `frame.ts` (`FrameView.zoom`, `applyZoom` after
`P()`), `brain.css` (`.brain-zoom`, `.brain-tag*`), `Sidebar.tsx` (the row text on `:148` and comment on `:55` only), `tests/brainView.test.ts`.

105b owns `src/renderer/src/chat/useSessionEvents.ts`, `src/renderer/src/brain/BrainChat.tsx`, `tests/brainChatPanel.test.ts`; edits
`BrainPanel.tsx`, `BrainScreen.tsx` (renderChat, Escape rule, switch), `actions.ts` (drop the answer functions), `uiState.ts` (drop
`answerError`), `brain.css` (panel width and column), `SessionView.tsx` (use the hook, nothing else), `tests/brainView.test.ts` (drop the
Allow/Deny and answer tests).

Shared: `README.md` one paragraph for slice 105 and `Agent Brain` → `Agents` in the slice 97 paragraph (105a), `STATUS.md` own rows.

## Done when

README paragraph, `STATUS.md` rows 105a and 105b `done`, review by `claunes-reviewer` with LAND per part, then land on main. 105b starts
after 105a landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
