---
slice: 171
title: Agents lens: Needs me
parts: 171
depends: 169
owns.171: src/renderer/src/brain/lenses/needs/**, tests/brainNeeds.test.ts, tests/brainNeedsView.test.ts
---

# Slice 171: Agents lens: Needs me

`queued`. Depends on: 169 (history, tab frame, helpers). Decisions: P7, P9, P24, P25, P26 of `169-agents-lenses.md` (P<n> = decision 1929 + n),
decision 90 (handover). Owns: `src/renderer/src/brain/lenses/needs/**` and its two tests. May run in parallel with 170, 172 and 173.

## Goal

The **Needs me** tab of the Agents screen shows only the sessions that need waldo: a radar where distance from the centre is how long each has
waited and the sector is its account, and beside it a queue, oldest first, with the action for each kind right on the card. Out of scope: an
inline answer to a question (the chat panel does that), changing the sidebar's Needs me section, notifications.

Design reference: the `#radar` tab of `docs/slices/169-agents-lenses/mockup.html`.

## Verified against the code (2026-12-14, 689a7e7; plus the interfaces slice 169 adds)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A neuron `needsMe` when waiting, error or out of usage, never when Done; `look` is `waiting` for out of usage | `src/renderer/src/brain/model.ts:120-123, 136-143` | The radar's items = `model.neurons.filter(n => n.needsMe)`. |
| A neuron has `kind` (`Pending permission`, `Question`, `Out of usage`, `Last output`), `text` and `requestId` (set only for a permission main still holds) | `model.ts:216-230` | Card text and Allow / Deny come from the model. |
| `needsMeSince` is set when a session starts waiting, never for error or out of usage | `src/main/sessions/manager.ts:2579, 2941` | Error and out-of-usage ages come from the history (`api.brain.history`). |
| `api.sessions.answer(id, requestId, answer)`; `PermissionAnswer` has `{ kind: 'allow_once' }` and `{ kind: 'deny' }` | `src/shared/contracts.ts:504, 510`; used in `src/renderer/src/brain/BrainChat.tsx:43` | Allow and Deny. |
| `HandoverDialog` takes `summary, profiles, accounts, authByAccount, spacePin, chat, copilot, onContinued, onClose` | `src/renderer/src/handover/HandoverDialog.tsx:27`; props `:1-26` | Reused as is for out of usage. |
| `SessionView` computes `chat = isChatPath(projectPath, chatFolder)`, `copilot = isCopilotAccount(account)`, `spacePin` from the space's `defaultProfileId` | `src/renderer/src/overview/SessionView.tsx:81, 86, 197` | The lens computes the same three. |
| `isCopilotAccount`, `accountOfSummary` | `src/shared/provider.ts:18`; `src/renderer/src/accounts/labels.ts:68` | Imported. |
| `LensProps` with `onOpen`, `onOpenSession`, `profiles`, `authByAccount`; `groupOf`, `orderGroups`, `STATE_COLOR`, `accountIndex`, `accountColor`, `duration`, `LensTooltip` | `169-agents-lenses.md` Interfaces, B5, B6 | No own data plumbing. |
| `lenses/needs/ready.ts` (`READY = false`) and the stub `NeedsLens.tsx` exist | `169-agents-lenses.md` B1.2, B3.6 | Set `READY = true`, fill the stub. |

## Behaviour

1. `needs/radar.ts` `toNeeds(input: { model, summaries, changes, now }): NeedsItem[]` (pure), one item per `model.neurons` entry with `needsMe`:
   - `kind`: `Out of usage` when the neuron's `kind` is `Out of usage`; else `Error` when the summary's `status` is `error`; else `Permission`
     when the neuron's `kind` is `Pending permission`; else `Question`.
   - `since` (ms): for a waiting session (`Permission`, `Question`) `Date.parse(summary.needsMeSince)` when set; otherwise the `at` of the newest
     change of that session in `changes` whose state is `limit` (out of usage), `error` (error) or `waiting`; otherwise `now`.
   - `ageMs = max(0, now - since)`.
   - Sort: `ageMs` descending (oldest wait first), then title A-Z (P26).
2. `needs/useNeedsHistory.ts`: `api.brain.history(new Date(now - 86_400_000).toISOString())` on mount, plus every `brain:state` event; a
   rejection leaves `[]`.
3. The radar (left, SVG 620 x 560, `role="img"`, `aria-label="Radar of the sessions that need you"`):
   - Centre (300, 280), `RMAX = 230`. `radius(m) = 18 + sqrt(min(m, 60) / 60) * RMAX * 0.92` with `m` in minutes (P26).
   - Rings at 5, 15, 30, 60 min: dashed circles (`2 4`), labels `5m` `15m` `30m` `60m` just above each ring at the right of the centre line.
   - Sectors: the accounts with at least one item, in the order of `model.accounts`, equal angles starting at -90° (top), clockwise; each
     filled with its `accountColor` at alpha 0.06, a faint border line, and the account label outside the outer ring at the sector's middle.
   - A centre disc (r 14) with the text `you`.
   - An item: in its account's sector at angle `start + (k + 1) / (n + 1) * width` (k = its index among that account's items in sort order),
     at `radius(ageMinutes)`; a dot r 8 in `STATE_COLOR.error` for `Error` else `STATE_COLOR.waiting`, a 2 px ring in the background colour, and
     an expanding ring animation (2 s, none under `prefers-reduced-motion: reduce`). Label above: `<title> · <age>` where `<age>` is
     `duration(ageMs)`, or `60m+` when older than 60 minutes. Hover: `LensTooltip` with the title, `<kind> · <account label>`, the item text.
     Click: `onOpen(id)` (P9).
4. The queue (right, max width 420 px): one card per item in sort order:
   - Head: a badge with the kind (`Permission`, `Question`, `Out of usage`, `Error`), border and text in the item's dot colour; the title
     (600); the age right-aligned (`duration(ageMs)`).
   - Meta: an 8 px dot in `accountColor`, `<account label> · <group label>` (group label from `groupOf` and `orderGroups`: the space name,
     `Chats` or `Other spaces`).
   - Text: the neuron's `text`.
   - Buttons (P7), in this order:
     - Permission: `Allow` (`api.sessions.answer(id, requestId, { kind: 'allow_once' })`), `Deny` (`{ kind: 'deny' }`), `Open session`; Allow and
       Deny are disabled while `requestId` is null or a call is running.
     - Question: `Answer` (`onOpen(id)`), `Open session`.
     - Out of usage: `Hand over…` (opens `HandoverDialog` for this summary), `Open session`.
     - Error: `Open chat` (`onOpen(id)`), `Open session`.
     `Open session` calls `onOpenSession(id)`.
   - A rejected answer shows a line `Could not answer: <message>` in the card until the next click on that card.
5. `HandoverDialog` (from `../../../handover/HandoverDialog`) with `summary`, `profiles`, `accounts`, `authByAccount`, `spacePin` =
   `spaces.find(sp => sp.path === summary.projectPath)?.defaultProfileId ?? null`, `chat = isChatPath(summary.projectPath, chatFolder)`,
   `copilot = isCopilotAccount(accountOfSummary(summary, profiles, accounts))`, `onContinued(next)` closes it and calls `onOpenSession(next.id)`,
   `onClose` closes it.
6. Headline above both (P25): one item `1 session needs you: <title>, waiting <duration>.`; more
   `<n> sessions need you. Oldest: <title>, waiting <duration>.` (the first item in sort order).
7. Empty (no item): only the text `Nothing needs you.` (P24); no radar, no queue, no headline.
8. Refresh: the lens re-renders on `LensProps.now` (every 15 s) and on every summary or history change.
9. Legend under the radar: a dot `waiting / out of usage`, a dot `error`, a dashed swatch `rings: minutes waiting (√ scale)`.
10. `needs/ready.ts`: `export const READY = true`. Styles in `needs/needs.css` under `.brain-needs-lens`.

## Interfaces

```ts
// src/renderer/src/brain/lenses/needs/radar.ts
export type NeedsKind = 'Permission' | 'Question' | 'Out of usage' | 'Error'
export interface NeedsItem { id: SessionId; title: string; accountId: AccountId; kind: NeedsKind; text: string; requestId: string | null; ageMs: number }
export function toNeeds(input: { model: BrainModelInput; summaries: SessionSummary[]; changes: SessionStateChange[]; now: number }): NeedsItem[]
export function radius(minutes: number): number
export const RMAX = 230
```

## Decisions

From waldo on 2026-12-14, in `169-agents-lenses.md`: P7 (card actions per kind), P9 (click opens the chat panel), P24 (`Nothing needs you.`),
P25 (headline), P26 (√ scale to 60 min, rings 5/15/30/60, `60m+`, oldest first, 15 s refresh). Decision 90: the handover dialog is the existing one.

## Tests (Red first)

- `tests/brainNeeds.test.ts`: neurons waiting permission (`needsMeSince` 10 min ago), waiting question (30 min), error (history `error` change 5 min ago), out of usage (history `limit` change 20 min ago), and one working: four items, order question, out of usage, permission, error.
- same file: an error session with no history: `ageMs` 0.
- same file: `radius(0)` is 18; `radius(60)` and `radius(240)` are both `18 + 230 * 0.92`.
- same file: two items with the same age: title A-Z.
- `tests/brainNeedsView.test.ts`: `renderToStaticMarkup(NeedsLens)` (api mocked) with the four items: headline `4 sessions need you. Oldest: Test-q, waiting 30m.`; the permission card has buttons `Allow`, `Deny`, `Open session`; the question card `Answer`, `Open session`; out of usage `Hand over…`, `Open session`; error `Open chat`, `Open session`.
- same file: one item: `1 session needs you: Test-q, waiting 30m.`
- same file: a permission with `requestId: null`: `Allow` and `Deny` have `disabled`.
- same file: no items: the text `Nothing needs you.` and no `svg`.
- same file: an item 90 minutes old: its radar label ends in `· 60m+`.

Mutation: in `toNeeds`, sort `ageMs` ascending. `tests/brainNeeds.test.ts` "order" must fail.

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

Test copy (yellow banner), `Test-smoke` profile, fake SDK (its trigger words, `src/main/sessions/devFakeSdk.ts:5-14`). Start four sessions
and send `permission`, `question`, `usage limit` and `fail`. Cmd+Shift+B, press `4`: tab `Needs me`; the headline counts 4; four dots in one
sector, the `fail` one magenta; the queue shows `Permission` (`Allow`, `Deny`, `Open session`), `Question` (`Answer`, `Open session`),
`Out of usage` (`Hand over…`, `Open session`) and `Error` (`Open chat`, `Open session`). Click `Allow`: that card and dot go. `Answer` opens the
chat panel. `Hand over…` opens the handover dialog; Cancel closes it. `Open session` leaves the Agents screen and selects the session. Answer
the rest until `Nothing needs you.` shows. Stop only the test copy's own pid.

Manual steps for waldo: none.

## User guide and changelog

Nothing to write: `docs/user/agents.md` (section Needs me) and the changelog line come with 169b. If the behaviour above differs from what 169b
wrote, correct that section in this slice (add `docs/user/agents.md` to the edits and say so in the report).

## Files

Owns `src/renderer/src/brain/lenses/needs/**` (`ready.ts`, `NeedsLens.tsx`, `radar.ts`, `useNeedsHistory.ts`, `needs.css`),
`tests/brainNeeds.test.ts`, `tests/brainNeedsView.test.ts`. No edits outside.

## Done when

README rules met, `STATUS.md` row 171 `done`, reviewed by `claunes-reviewer` (LAND), landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
