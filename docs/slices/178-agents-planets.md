---
slice: 178
title: Agents redesign: the Planets tab
parts: 178
depends: 176
owns.178: src/renderer/src/brain/lenses/planets/**, src/renderer/src/brain/frame.ts, src/renderer/src/brain/layout.ts, src/renderer/src/brain/BrainTags.tsx, src/renderer/src/brain/BrainCard.tsx, src/renderer/src/brain/uiState.ts, src/renderer/src/brain/zoom.ts, src/renderer/src/brain/lenses/spaces.ts, tests/agentPlanets.test.ts, tests/agentPlanetsView.test.ts, tests/brainLayout.test.ts, tests/brainTags.test.ts, tests/brainSpacesLens.test.ts, tests/brainZoom.test.ts
edits.178: src/renderer/src/brain/BrainScreen.tsx, src/renderer/src/brain/BrainPanel.tsx, src/renderer/src/brain/brain.css, src/renderer/src/brain/model.ts, src/renderer/src/brain/lenses/colors.ts, src/renderer/src/brain/lenses/lens.ts, tests/brainView.test.ts, tests/brainModel.test.ts, tests/brainLenses.test.ts, tests/brainLensTabs.test.ts, tests/brainChatPanel.test.ts
---

# Slice 178: Agents redesign: the Planets tab

`queued`. Depends on: 176. Decisions: 1128, 1129, 1131-1133, 1135, 1137, 1138, 1141, 1146, 1147, 1150, 1938, 1942-1944 and P1-P14 (1986-1999) of `176-agents-redesign-base.md`. May run
in parallel with 179.

## Goal

One **Planets** tab replaces Accounts and Spaces: an account (or a space) is a star, a session a planet, and its place says what it does. Only sessions that work move; what waits
for you leaves its orbit and stops in front of the star with a card. 2D, 3D and zoom stay. Out of scope: Lines (179), main, the four other tabs.

Design reference: `176-agents-redesign/mockup.dc.html`, functions `groupsOf`, `systems`, `planetVals`, `ball`, `paintPlanets` and the CSS `.planet .pcard`;
`176-agents-redesign/spec-sheet.dc.html`, part Planets. Where they differ from this text, this text wins.

## Verified against the code (2026-12-15, ebf0668, plus what 176 adds)

| Fact | Where | Consequence |
|---|---|---|
| The canvas, drag, wheel and zoom code of the old picture is in `BrainScreen` | `src/renderer/src/brain/BrainScreen.tsx` (`tick`, `onWheel`, `handlers`) | Moves into `PlanetsLens`; `BrainScreen` keeps the header, tabs, data and panel. |
| `zoom.ts` is pure: 100-600%, step 1.25, `detailLevel` at 1.5, 2.5 and 4 | `zoom.ts:13-27, 58-63` | Kept, moved as it is. |
| From 250% a tag shows meta and tokens, from 400% also kind and text | `BrainTags.tsx:7-14` | Kept on the names (B6). |
| A read sends one spark, a wait sends sparks until it ends | decision 1129; `BrainScreen.tsx` (`brain:spark`) | Kept on the links (B5). |
| `brain3d` is remembered through `chooseView` | `actions.ts`; decision 1146 | Kept. |
| The old canvas runs at the screen's frame rate | `BrainScreen.tsx` (`raf = requestAnimationFrame(tick)`) | Now `createFrameLoop`, 15 fps at most. |
| Claude tokens arrive only with a turn's `result` | `src/main/brain/tokens.ts:11-17` | No burn rate; the tail has one length (P9). |
| `LOBE_HUES`, `ACCOUNT_COLOR`, `RUNTIME_COLOR` serve only the old picture, `BrainCard` and `BrainPanel` after 176 | `grep -rn` over `src` | Removed; `BrainPanel` uses `var(--rt-<runtime>)`. |
| `toQuota` gives percent, `hitAt`, `resetsAt` | `lenses/quota/quota.ts` | The star. |

## Behaviour

**B1 Systems** (`planets/planets.ts` `layoutSystems`, pure). Grouped by account (`accountIndex` order, unknown last) or by space (`orderGroups`). Columns: 1 for one system, 2 up to 4, 3 up
to 6, else 4; a short last row centres. Outer orbit `rx = min(268, 0.39 * cell)`, `ry = min(104, 0.4 * rx)`; the middle orbit 80%, the inner 56%. Room above for the name 40 (62 when `rx < 200`),
below 112 with held sessions, else 24.

**B2 Place = state.** Inner: working. Middle: quiet, idle, stopped. Outer: done. Planets of one orbit are spread evenly, in model order. A nested session circles its parent, 24 between them, when both
are in the system and neither is held; else a dotted link joins them. Held (waiting, error, limit), longest wait first: in front of the star on a row below the orbits, with a dotted line from the star.

**B3 Movement.** Only planets on the inner orbit and their nested sessions move: one lap in 140 s, nested 60 s, moons 8 s. In 3D the view turns once in 2 minutes. All of it stops on hover; the 3D turn also while dragging and
with the chat open. Motion off: everything stands where it is.

**B4 Planet.** Radius `(8 + 14 * sqrt(min(1, tokens / maxTokens))) px`, times 0.8 when `rx < 200`; unknown tokens the smallest. Click area at least 36. Colour `palette.agents.rt`, lit on the star's side.
Surface: Claude smooth, Codex two bands, Copilot a ring.

| State | Look |
|---|---|
| working | tail of 46 degrees (P9), one moon of 6 px per running task, at most 8 |
| quiet | 60%, broken ring 6 outside, name with `, quiet <n> min` |
| idle | 42%, name muted |
| stopped | as idle, with a 6 px square in the middle, name with `, stopped` |
| done | hollow with a check, fades over 10 minutes, name muted |
| waiting | `needs` ring, amber glow, a pulse every 2 s, diamond |
| error | `failed` ring, a crack, cross; no flicker |
| limit | striped, striped glyph |

Unread: `--accent` dot of 10 px. Grouped by space: a 2.5 px ring in the account colour.

**B5 Star and links.** By account: disc of 70, ring 7 that fills with the used percent, `<n>%` bold; rays when `hitAt` lies before the reset; a dashed ring when used up; without figures no ring and the text `?`. By space: the
number of sessions and a thin ring. Text: name 20 bold, below it `<runtime>, full at HH:MM`, `<runtime>, used up, back HH:MM`, `<runtime>, enough until HH:MM`, `<runtime>, Not enough data yet`, or `<runtime>, usage unknown`;
by space `1 session` / `<n> sessions`. Top left of the system in 2D, centred above the orbits in 3D (17 bold).
Links: 1.5 px dots at 26%, 2.5 px at 90% when an end is hovered. With motion on: one 4 px spark per read, 1.15 s from reader to target, again and again while a wait runs.

**B6 Cards and names.** Held: a card of 190 by 90, 14 beside the planet: title, wait time, command or text, buttons, with the rules of `179-agents-lines.md` B4 (`heldButtons`, `fitsLine`, `useHeld`). When
`floor(cellWidth / 272)` is smaller than the number held: lines of 150 by 28 with title and time; a click opens the chat. In 3D a held planet floats on a stem, and a card that covers another hides.
Every session has a name, 12 semibold, below, above, right or left of its planet, the first free place; none free: on hover only. Order of placing: hovered, held, quiet, working, done, idle and stopped. From 250% zoom a second
line `metaLine · tokens`, from 400% also kind and text (`tagLines`, moved here).
Hover shows no separate card any more; the name, its ring and its links light up, and `LensTooltip` shows title, `metaLine`, `n.text`.

**B7 Header and footer.** Through `HeaderTools`: `Accounts | Spaces`, `2D | 3D`, zoom `-`, `<n>%`, `+`. The grouping writes `planetsGroup` at once (P10) and starts from `initialGroup`. Footer: `Orbits, inner to outer:
working, idle, done`, `Moons: tasks`, by space a key per account ring, `unread`. Wheel and pinch zoom round the pointer, a drag pans in 2D above 100% and turns in 3D, a drag of 4 px or less is a click. **Needs me only**: the rest at 18%, stars
without held sessions at 35%. Empty: `No open sessions. Start one with Cmd+N.`

**B8 Clean up.** `planets/ready.ts` becomes `READY = true`. Deleted: `frame.ts`, `layout.ts`, `BrainTags.tsx`, `BrainCard.tsx` (its `footText` and `kindClass` move to `BrainPanel.tsx`), `lenses/spaces.ts`, `CANVAS_LENSES`, `LOBE_HUES`,
`ACCOUNT_COLOR`, `RUNTIME_COLOR`, the old canvas CSS and the tests that only covered them. `accountIndex` wraps at the literal 8. `zoom.ts` moves to `planets/zoom.ts` with its test. `uiState.ts` stays for
the open panel and `needsOnly`; its hover fields, `cardPosition` and the `ScreenPoint` import go. `Accounts` and `Spaces` stay valid in `BrainLens` and in saved settings (P8), without a tab.

## Interfaces

```ts
export type Grouping = 'account' | 'space'
export interface PlanetSystem { id: string; label: string; accountId: AccountId | null; cx: number; cy: number; rx: number; ry: number; cellW: number; members: BrainNeuron[]; held: BrainNeuron[]; fullCards: boolean }
export function layoutSystems(input: { neurons: readonly BrainNeuron[]; groups: readonly { id: string; label: string; accountId: AccountId | null }[]; groupOfId: ReadonlyMap<SessionId, string>; ages: ReadonlyMap<SessionId, number>; width: number; height: number }): PlanetSystem[]
export type Orbit = 'inner' | 'middle' | 'outer'
export function orbitOf(state: AgentState): Orbit | 'held'
export function planetRadius(tokens: number | null, maxTokens: number, small: boolean): number
export interface Placed { id: SessionId; x: number; y: number; r: number; depth: number; held: boolean; moves: boolean; hostId: SessionId | null }
export function placePlanets(systems: readonly PlanetSystem[], view: { is3d: boolean; angle: number; orbitT: number; zoom: BrainZoom; width: number; height: number }): Placed[]
export function placeNames(items: readonly { id: SessionId; x: number; y: number; r: number; width: number; rank: number; hovered: boolean }[], taken: readonly [number, number, number, number][], width: number, height: number): Map<SessionId, { x: number; y: number; align: 'center' | 'left' | 'right' }>
export function paintPlanets(c: CanvasRenderingContext2D, scene: PlanetScene, t: number, moving: boolean): void
export function PlanetsLens(props: LensProps & { width?: number; height?: number }): React.JSX.Element
```

`PlanetScene` holds the systems, the placed planets, the names, the palette, links, sparks, `needsOnly` and the hovered id; it stays inside `planets/`.

## Decisions

As 176: P1-P14. No new ones. Decision 1129 (sparks) and the zoom details of slice 105a stay.

## Tests (Red first)

- `agentPlanets.test.ts`: `orbitOf` for the eight states.
- `agentPlanets.test.ts`: 1, 4, 5 and 7 systems give 1, 2, 3 and 4 columns; in 1280 x 700 no two systems overlap.
- `agentPlanets.test.ts`: `placePlanets` at `orbitT` 0 and 10: working planets moved, quiet, idle, done and held ones did not.
- `agentPlanets.test.ts`: two planets on the inner orbit keep the same angle between them at every `orbitT`.
- `agentPlanets.test.ts`: held planets lie below the orbits, the longest wait first; `fullCards` false when 3 are held in a 400 px cell.
- `agentPlanets.test.ts`: a nested session with a held parent is on its own orbit.
- `agentPlanets.test.ts`: `planetRadius(null, ...)` is 8, the biggest 22, small 17.6.
- `agentPlanets.test.ts`: `placeNames`: two close planets get places that do not overlap; with no room only the hovered one gets a name.
- `agentPlanetsView.test.ts` (static markup): grouped by space shows `Spaces` pressed, a ring key per account; the text `burn rate` does not occur.
- `agentPlanetsView.test.ts`: a waiting session shows its card with `Allow` for a short command and `Review` for a long one.
- `agentPlanetsView.test.ts`: every session has a button with its `aria` text; the empty text without sessions.
- `brainLenses.test.ts`: `readyLenses()` has no `accounts` and `spaces`.
- `brainView.test.ts`: an unmounted `PlanetsLens` leaves no frame loop (its `stop` ran).

**Mutation:** in `placePlanets`, let quiet planets move too. The `orbitT` test must fail.

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

In the test copy (yellow banner), two `Test-*` profiles, two scratch spaces, a plain chat, six sessions on the fake SDK, one waiting. Agents, tab **Planets**: only working planets move; the waiting one stands in front of its star with a card
and its button works. Switch to Spaces, 3D, zoom to 400%, drag, then restart with `SMOKE_RESTART=<pid>`: still Planets, Spaces and 3D. Blur the window: all movement stops. Click a planet after a drag: no chat opens by the drag
itself. Check Light, Dark, Claude, The Matrix and High contrast. Stop only its own pid.

Steps that need waldo's real sessions: see "Before release: waldo's check".

## Before release: waldo's check

Decision 1999 (P14 of 176). Landing on main does not wait for this; a version with the Planets tab does. The coder lists these steps in its report under "Manual steps for
waldo" and never ticks them. waldo does them in a copy built with `scripts/build-app-copy.sh`, on his own sessions, after quitting the running app and opening the copy.

1. Planets next to `176-agents-redesign/mockup.dc.html`, in waldo's own theme: grouped by Accounts and by Spaces, in 2D and 3D. The look is approved or the differences are listed.
2. A permission with a short command: the whole command shows, `Allow` lets the session go on. A long command: `Review`, and it opens the chat.
3. A session that works but did nothing for 10 minutes shows as quiet. If none occurs during the check, this step is skipped: the tests of 176 cover the rule.
4. With 10 or more real sessions the app stays under 5% of one core on this tab, in 2D and in 3D (decision 534).

Approved: the `STATUS.md` note `Waits for waldo's check before a release` becomes `Checked by waldo <YYYY-MM-DD>`. Not approved: no release with this tab; each point becomes a fix first.

## User guide and changelog

- `docs/user/agents.md`: `### Planets` replaces `### Accounts` and `### Spaces`: star, orbits, what moves, cards, the Accounts and Spaces switch, 2D and 3D, zoom. The tab list, the keys (`1` to `6`) and both tips follow. The word neuron goes.
- `docs/user/shortcuts.md`: `1` to `6`.
- `CHANGELOG.md`: `- New: the Planets tab replaces Accounts and Spaces. Only sessions that work move, and what waits for you comes to the front.`

179 edits the same guide pages: whoever lands second rebases and corrects the list of tabs and the key range.

## Files

Owned and edited: the frontmatter. Shared, own lines only: `docs/user/agents.md`, `docs/user/shortcuts.md`, `CHANGELOG.md`, `STATUS.md`, `README.md`.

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
