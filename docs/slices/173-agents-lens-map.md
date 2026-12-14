---
slice: 173
title: Agents lens: Map
parts: 173
depends: 169
owns.173: src/renderer/src/brain/lenses/map/**, tests/brainMap.test.ts, tests/brainMapView.test.ts
---

# Slice 173: Agents lens: Map

`queued`. Depends on: 169 (tab frame, grouping, colours, helpers). Decisions: P9, P13, P22, P24 of `169-agents-lenses.md` (numbered when
released). Owns: `src/renderer/src/brain/lenses/map/**` and its two tests. May run in parallel with 170, 171 and 172.

## Goal

The **Map** tab of the Agents screen is a treemap of every shown session: account, then space, then session, with area = tokens and colour =
state, so the weight of the work reads at a glance even with 40 sessions. Out of scope: links and nesting (the Accounts lens shows those),
zooming into a block, any data the Accounts lens does not have.

Design reference: the `#map` tab of `docs/slices/169-agents-lenses/mockup.html`.

## Verified against the code (2026-12-14, 689a7e7; plus the interfaces slice 169 adds)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `model.neurons` are the Accounts lens's sessions (open, plus Done seen in the last 10 minutes) with `accountId`, `accountLabel`, `tokens`, `look`, `needsMe`, `title`, `runtime`, `stateWords` | `src/renderer/src/brain/model.ts:27-60, 185-262` | The tiles (P22: same set). |
| `model.accounts` are in lobe order with `line1` | `model.ts:252-256` | Account block order and titles. |
| `RUNTIME_NAME` gives `Claude`, `Codex`, `Copilot` | `model.ts:19` | The hover line. |
| `groupOf`, `orderGroups`, `foldGroup`, `STATE_COLOR`, `accountIndex`, `accountColor`, `shortTokens`, `LensTooltip`, `LensProps` | `169-agents-lenses.md` B5, B6, Interfaces | Grouping, colours and labels as in the other lenses. |
| `lenses/map/ready.ts` (`READY = false`) and the stub `MapLens.tsx` exist | `169-agents-lenses.md` B1.2, B3.6 | Set `READY = true`, fill the stub. |

## Behaviour

1. `map/squarify.ts` `squarify<T>(items: readonly { value: number; item: T }[], rect: Rect): { rect: Rect; item: T }[]` (pure): the squarified
   treemap of Bruls, Huizing and van Wijk; items sorted by `value` descending (ties keep input order); each row is laid along the shorter side
   while adding the next item does not worsen the worst aspect ratio; the areas are proportional to `value` and fill `rect` exactly. Items with
   `value <= 0` are skipped. An empty list returns `[]`.
2. `map/map.ts` `toMap(input: { model, summaries, spaces, chatFolder }): MapAccount[]` (pure):
   - Session value: `tokens` when it is a number above 0, else `1000` (P22).
   - Accounts in `model.accounts` order with the sum of their sessions; groups per account by `groupOf` (spaces in `orderGroups` order, at
     most 8 per account, the rest folded into `other` with `foldGroup`, then `Other spaces`, then `Chats`, P13); sessions per group.
3. Layout (`map/MapLens.tsx`), one SVG filling the lens body (`ResizeObserver`, at least 400 px high):
   - Accounts: `squarify` over the whole area. Each block: a 1.5 px frame in `accountColor`, `rx 6`, inset 2 px; title `line1` at (10, 18),
     600 weight, clipped to the block.
   - Groups: `squarify` inside the block minus 6 px at the sides, 26 px at the top and 6 px at the bottom; the group label (`orderGroups` label)
     at (4, 12) in the muted text colour, 10.5 px; its sessions below it (16 px down).
   - Sessions: `squarify` inside the group area; each tile inset 1 px (a 2 px gap), `rx 4`, fill `STATE_COLOR[look]` (`look` `waiting`
     covers out of usage). A tile of a session that `needsMe` pulses its opacity 1 to 0.45 over 1.6 s (none under `prefers-reduced-motion:
     reduce`).
   - Text, clipped to the tile (a `clipPath` per tile, 6 px short of the right edge): when the tile is wider than 70 and higher than 34 px,
     the title (600) at (8, 18) and `<shortTokens> · <stateWords>` at (8, 33); else when wider than 40 and higher than 18 px, `shortTokens`
     at (5, 14); else nothing. Text colour: `#FFFFFF` (title) and `rgba(255,255,255,0.8)` (second line) when the fill's relative luminance is
     below 0.4, else `#14171C` and `rgba(20,23,28,0.75)`.
   - Hover: `LensTooltip` with `<title>`, `<runtime> · <account label> · <stateWords>`, `<group label> · <shortTokens> tokens` (or
     `tokens: not reported` when `tokens` is null). Click: `onOpen(id)` (P9).
4. Legend under the map: swatches `working`, `needs you`, `error`, `idle / interrupted`, `done`, then one frame swatch per shown account with
   its label.
5. Empty (no session): only `No open sessions. Start one with Cmd+N.` (P24).
6. `map/ready.ts`: `export const READY = true`. Styles in `map/map.css` under `.brain-map`.

## Interfaces

```ts
// src/renderer/src/brain/lenses/map/squarify.ts
export interface Rect { x: number; y: number; w: number; h: number }
export function squarify<T>(items: readonly { value: number; item: T }[], rect: Rect): { rect: Rect; item: T }[]
// src/renderer/src/brain/lenses/map/map.ts
export interface MapSession { id: SessionId; value: number; neuron: BrainNeuron }
export interface MapGroup { id: string; label: string; value: number; sessions: MapSession[] }
export interface MapAccount { id: AccountId; title: string; value: number; groups: MapGroup[] }
export function toMap(input: { model: BrainModelInput; summaries: SessionSummary[]; spaces: Space[]; chatFolder: string }): MapAccount[]
export function textColours(fill: string): { title: string; sub: string }
// src/renderer/src/brain/lenses/map/MapLens.tsx: width and height override the ResizeObserver (tests only)
export function MapLens(props: LensProps & { width?: number; height?: number }): React.JSX.Element
```

## Decisions

From waldo on 2026-12-14, in `169-agents-lenses.md`: P9 (click opens the chat panel), P13 (`Chats`), P22 (the Accounts set; no token count =
1,000 tokens of area), P24 (empty text).

## Tests (Red first)

- `tests/brainMap.test.ts`: `squarify` of values 6, 6, 4, 3, 2, 2, 1 in a 6 x 4 rect: 7 rects, areas 6, 6, 4, 3, 2, 2, 1 (within 1e-9), none outside the rect, no two overlapping.
- same file: `squarify` of `[]` is `[]`; an item with value 0 is skipped.
- same file: a session with `tokens: null` and one with `tokens: 0` both have `value` 1000; `tokens: 412_000` has 412000.
- same file: two accounts, the second with more tokens but later in `model.accounts`: `toMap` keeps the `model.accounts` order.
- same file: a chat, a session in no space and two in one space: groups of that account in order space, `other`, `chats`.
- same file: `textColours('#35A37B')` gives white text; `textColours('#C9CED8')` gives `#14171C`.
- `tests/brainMapView.test.ts`: `renderToStaticMarkup(MapLens)` with a fixed size (the test passes `width` and `height` props that override the observer): one frame per account, a `clipPath` per tile, a large tile shows its title and `412k · working`.
- same file: no sessions: only `No open sessions. Start one with Cmd+N.`

Mutation: in `toMap`, give a session without tokens the value 0. `tests/brainMap.test.ts` "value" must fail.

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

Test copy (yellow banner), `Test-smoke` profile, fake SDK. Start three sessions in two scratch folders and one plain chat; send a message in
each and `permission` in one. Cmd+Shift+B, press `6`: tab `Map`; one account frame, three group labels (two folder names and `Chats`), the
waiting tile pulses amber; hover a tile: title, runtime, account, state, group and tokens. Click a tile: the chat panel opens. Resize the
window: the map refills the space. Stop only the test copy's own pid.

Manual steps for waldo: none.

## User guide and changelog

Nothing to write: `docs/user/agents.md` (section Map) and the changelog line come with 169b. If the behaviour above differs from what 169b
wrote, correct that section in this slice (add `docs/user/agents.md` to the edits and say so in the report).

## Files

Owns `src/renderer/src/brain/lenses/map/**` (`ready.ts`, `MapLens.tsx`, `map.ts`, `squarify.ts`, `map.css`), `tests/brainMap.test.ts`,
`tests/brainMapView.test.ts`. No edits outside.

## Done when

README rules met, `STATUS.md` row 173 `done`, reviewed by `claunes-reviewer` (LAND), landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
