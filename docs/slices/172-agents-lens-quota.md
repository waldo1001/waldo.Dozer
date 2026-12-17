---
slice: 172
title: Agents lens: Quota
parts: 172
depends: 169
owns.172: src/renderer/src/brain/lenses/quota/**, tests/brainQuota.test.ts, tests/brainQuotaView.test.ts
---

# Slice 172: Agents lens: Quota

`queued`. Depends on: 169 (usage samples, tab frame, helpers). Decisions: 104, 106, 1141 (slice 97 P15: the screen never fetches usage), P4,
P8, P9, P24, P25, P27, P28 of `169-agents-lenses.md` (P<n> = decision 1929 + n). Owns: `src/renderer/src/brain/lenses/quota/**` and its two tests.
May run in parallel with 170, 171 and 173.

## Goal

The **Quota** tab of the Agents screen shows, per account, how its first usage window filled up so far, where it heads at the current rate
(and whether it hits 100% before the reset), and which sessions are heaviest. Out of scope: fetching usage (never, decision 1141), a line for
the second window (text only, P27), money, history across app restarts (samples are memory only, P4).

Design reference: the `#quota` tab of `docs/slices/169-agents-lenses/mockup.html`.

## Verified against the code (2026-12-14, 689a7e7; plus the interfaces slice 169 adds)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `api.usage.samples(accountId)` returns `UsageSample[]` (`{ at, windows }`), oldest first, current window only, since app start | `169-agents-lenses.md` A2 | The line's points. |
| A new sample comes with a `usage:changed` event for that account | `169-agents-lenses.md` A2.4; `src/shared/contracts.ts:1105` | Ask `samples` again on that event. |
| Figures arrive only on start, turn end, rate limit, reset; at most once per 60 s per account; never polled | `src/main/usage/meter.ts:10, 115-121`; decision 106 | Gaps are normal; the projection needs 2 samples 10+ minutes apart (P8). |
| `UsageWindow { key, label, percent, resetsAt }`; `key` is `five_hour`, `seven_day` or `model:<name>` for Claude; Codex and Copilot have their own | `contracts.ts:736-744`; `src/main/usage/adapter.ts:17` | A 5-hour window is drawn over its 5 hours. |
| `resetsAt` may be null for Claude, Codex and Copilot | `src/main/usage/adapter.ts:17`; `src/main/sessions/copilot/usage.ts:42`; `src/main/sessions/codex/usage.ts:36` | The per-hour variant (P28). |
| A lobe's `line1` is `<label> · <plan>` when the plan is known | `src/renderer/src/brain/model.ts:165-182` | The card title. |
| `model.neurons` carry `accountId`, `tokens`, `look`, `title` | `model.ts:27-60` | Sessions by tokens. |
| `accountIndex`, `accountColor`, `clock`, `duration`, `shortTokens`, `LensTooltip`, `LensProps` | `169-agents-lenses.md` B5, B6, Interfaces | No own formatting. |
| `lenses/quota/ready.ts` (`READY = false`) and the stub `QuotaLens.tsx` exist | `169-agents-lenses.md` B1.2, B3.6 | Set `READY = true`, fill the stub. |

## Behaviour

1. `quota/useSamples.ts` `useSamples(accountIds: readonly AccountId[]): Record<AccountId, UsageSample[]>`: `api.usage.samples(id)` for each id on
   mount and when the id list changes; again for one id on each `usage:changed` of that id; a rejection keeps the previous value. It never
   calls `usage.fetch` or `usage.get`.
2. Accounts shown: live accounts (`deletedAt === null`) with at least one sample, in `accountIndex` order.
3. `quota/quota.ts` `toQuota(input: { accounts, model, samples, now }): QuotaCard[]` (pure). Per account, `w0` = `windows[0]` of each sample,
   `last` = the newest sample:
   - `percent` = `last.windows[0].percent`; `second` = `last.windows[1]` (label and percent) when present.
   - `resetsAt` = `Date.parse(last.windows[0].resetsAt)` or null.
   - Domain: `end` = `resetsAt` when set, else `now + 3_600_000`; `start` = `end - 18_000_000` when `w0.key === 'five_hour'` and `resetsAt` is
     set, else the first sample's `at`; `start` is never later than the first sample.
   - Projection (P8): the samples with `at >= now - 3_600_000`; with fewer than 2, or less than 600,000 ms between the oldest and newest of
     them, `status = 'Not enough data yet'` and no projection. Else `slope = (pNewest - pOldest) / (tNewest - tOldest)` (percent per ms).
     - With a reset (P8): `slope <= 0`: `atReset = percent`; else `hitAt = tNewest + (100 - percent) / slope`. When `hitAt < resetsAt`:
       `warn = true`, `status = '⚠ at this rate: 100% at <clock(hitAt)>'`, the dashed line ends at `(hitAt, 100)`. Else
       `atReset = min(100, percent + slope * (resetsAt - tNewest))`, `status = 'at this rate: ~<round(atReset)>% at reset'`, the line ends at
       `(resetsAt, atReset)`.
     - Without a reset (P28): no reset line; `perHour = round(slope * 3_600_000)`; when `slope > 0` and `hitAt <= now + 3_600_000`:
       `status = '⚠ at this rate: 100% at <clock(hitAt)>'`, the line ends at `(hitAt, 100)`; else `status = 'at this rate: +<perHour>% per hour'`
       (`+0%` when `slope <= 0`), the line ends at `(now + 3_600_000, min(100, percent + max(0, slope) * 3_600_000))`. An account without a
       reset never counts for the headline.
   - Sessions: the account's `model.neurons` sorted by `tokens` descending (null last), then title A-Z; at most 8.
4. A card (`quota/QuotaLens.tsx`), grid `repeat(auto-fill, minmax(320px, 1fr))`, gap 14 px:
   - Title: an 8 px dot in `accountColor` and the lobe's `line1` (the account label when it has no lobe).
   - Big number `<percent>%` (rounded), then muted `of <w0.label>` and, when `second`, ` · <second.label> <second.percent rounded>%`.
   - The status line; amber (`STATE_COLOR.waiting`) with `warn`, muted otherwise.
   - Chart, SVG 360 x 150, padding left 38, right 10, top 10, bottom 22: grid lines and labels `0%` `50%` `100%`; the solid line through the
     samples (2 px, `accountColor`), a dot (r 4) at the newest; the dashed projection (`4 4`, alpha 0.7) from the newest sample to its end;
     an amber open circle at `(hitAt, 100)` when it warns; a dotted vertical line at `resetsAt` when set. Bottom labels: `clock(start)` left,
     `now` at `now`, `reset <clock(resetsAt)>` right when set. Hover on a sample dot: `LensTooltip` `<clock(at)>`, `<percent>% of <w0.label>`.
   - `Sessions by tokens (bright = working)`, then rows: name (150 px, ellipsis), a bar (8 px high, rounded right end, width = tokens / the
     largest of the card, `accountColor`, opacity 1 when `look === 'working'` else 0.55), the value `shortTokens(tokens)` right-aligned. A
     click on a row calls `onOpen(id)` (P9).
5. Headline (P25), above the grid: for each warning account with a reset, one line
   `<line1> hits 100% around <clock(hitAt)>, <duration(resetsAt - hitAt)> before its reset.`; with none,
   `No account is on track to hit its limit before reset.`
6. Empty (no account with a sample): only `No usage figures yet. They arrive when a session of the account starts or finishes a turn.` (P24).
7. `quota/ready.ts`: `export const READY = true`. Styles in `quota/quota.css` under `.brain-quota`.

## Interfaces

```ts
// src/renderer/src/brain/lenses/quota/quota.ts
export interface QuotaPoint { at: number; percent: number }
export interface QuotaCard {
  accountId: AccountId; title: string; percent: number; windowLabel: string
  second: { label: string; percent: number } | null
  points: QuotaPoint[]; start: number; end: number; resetsAt: number | null
  projection: { from: QuotaPoint; to: QuotaPoint } | null
  hitAt: number | null; warn: boolean; status: string
  sessions: { id: SessionId; title: string; tokens: number | null; working: boolean }[]
}
export function toQuota(input: { accounts: Account[]; model: BrainModelInput; samples: Record<AccountId, UsageSample[]>; now: number }): QuotaCard[]
export function quotaHeadline(cards: readonly QuotaCard[]): string
// src/renderer/src/brain/lenses/quota/useSamples.ts
export function useSamples(accountIds: readonly AccountId[]): Record<AccountId, UsageSample[]>
```

## Decisions

Decisions 104, 106, 1141 (no fetch from the screen). From waldo on 2026-12-14, in `169-agents-lenses.md`: P4 (memory samples), P8 (last 60 min,
linear, 2 samples 10+ min apart), P9 (click opens the chat panel), P24 (empty text), P25 (headline), P27 (first window line, second as text),
P28 (no reset time: per-hour projection 60 min ahead, `at this rate: +NN% per hour`, or `100% at HH:MM` within the hour; never in the headline).

## Tests (Red first)

- `tests/brainQuota.test.ts`: now 14:00, `five_hour` reset 15:30, samples 13:00 40%, 13:30 52%, 14:00 64%: slope 24% per hour, `hitAt` = 15:30, equal to the reset so not before it: `warn` false, status `at this rate: ~100% at reset`.
- same file: same with 14:00 at 70%: `hitAt` 15:15, `warn` true, status `⚠ at this rate: 100% at 15:15`; `quotaHeadline` `Test-a1 hits 100% around 15:15, 15m before its reset.`
- same file: only one sample in the last hour: status `Not enough data yet`, `projection` null.
- same file: two samples 5 minutes apart: `Not enough data yet`.
- same file: falling percent: samples 10:30 0%, 13:10 64%, 14:00 60%: status `at this rate: ~60% at reset` (only the last 60 minutes count).
- same file: `resetsAt` null, 10% then 16% over 30 min: status `at this rate: +12% per hour`, no reset; `quotaHeadline` of only this card is `No account is on track to hit its limit before reset.`
- same file: `resetsAt` null, 70% then 90% over 30 min: status `⚠ at this rate: 100% at 14:15`.
- same file: `five_hour` with reset 15:30: `start` 10:30; a `model:Fable` window: `start` = the first sample's time.
- same file: neurons of the account with tokens 5k, null, 412k: sessions order 412k, 5k, null; nine neurons: 8 rows.
- `tests/brainQuotaView.test.ts`: `renderToStaticMarkup(QuotaLens)` (api mocked) with one warning card: the big number `70%`, `of 5h · 7d 22%`, the status text, a dotted reset line, `reset 15:30`.
- same file: no samples: only `No usage figures yet. They arrive when a session of the account starts or finishes a turn.`
- same file: the mocked api records calls: `usage.fetch` and `usage.get` are never called.

Mutation: in `toQuota`, use every sample of the window instead of the last 60 minutes for the slope. `tests/brainQuota.test.ts` "falling
percent" must fail (with the 10:30 sample the whole-window slope is positive).

## Smoke

```
npm run typecheck && npm test
CLAUNES_FAKE_SDK=1 CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh
```

Test copy (yellow banner), `Test-smoke` profile, fake SDK (its `usage()` answers 5h 24 %, 7d 60 %, `devFakeSdk.ts:23`). Start a session and
send a message. Cmd+Shift+B, press `5`: tab `Quota`; one card with `24%`, `of 5h · 7d 60%`, the status `Not enough data yet`, one dot on the
chart, the session under `Sessions by tokens`. Send `usage limit`: after the turn the card reads `100%`. Click the session row: the chat panel
opens. Stop only the test copy's own pid.

Manual steps for waldo: M1, after release, on a busy day with real accounts: a card's projection line and status follow the next turns.

## User guide and changelog

Nothing to write: `docs/user/agents.md` (section Quota) and the changelog line come with 169b. If the behaviour above differs from what 169b
wrote, correct that section in this slice (add `docs/user/agents.md` to the edits and say so in the report).

## Files

Owns `src/renderer/src/brain/lenses/quota/**` (`ready.ts`, `QuotaLens.tsx`, `quota.ts`, `useSamples.ts`, `quota.css`), `tests/brainQuota.test.ts`,
`tests/brainQuotaView.test.ts`. No edits outside.

## Done when

README rules met, `STATUS.md` row 172 `done`, reviewed by `claunes-reviewer` (LAND), landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
