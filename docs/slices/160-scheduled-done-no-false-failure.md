---
slice: 160
title: Scheduled Done checks: no false failure note
depends: 156b
notWith:
owns.160: tests/scheduledDoneBusy.test.ts
edits.160: src/renderer/src/schedules/doneChecks.ts, src/renderer/src/schedules/ScheduledSection.tsx, tests/scheduledDoneChecks.test.ts, tests/schedulesSection.test.ts, docs/user/sessions.md, docs/user/usage.md, docs/user/tabs-and-panes.md
---

# Slice 160: Scheduled Done checks: no false failure note

`queued`, released by waldo 2026-12-10 (P1-P4 = decisions 1845-1848). Depends on: 156b (done). Decisions: 1781-1792 (slice 156) stand, 1788 (the failure note) is refined by P1-P3 below. Owns: see the
frontmatter. One part, renderer and guide only.

## Goal

Clicking a check mark in the Scheduled section twice, or on a run that was just closed elsewhere, no longer shows `Could not mark <n> run(s) done`
for runs that did end Done. A schedule's checks are blocked while its Done batch runs. The three guide pages slice 156 missed get the icon hints.

Out of scope: any change to main (`manager.markDone` keeps throwing on a Done session), the header Done button, the tab ×, the changelog (P4).

## Verified against the code (2026-12-10, commit 35dd6ae)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The container's `markDone(scheduleId, ids)` calls `markRunsDone` with no guard against a second click while one runs | `src/renderer/src/schedules/ScheduledSection.tsx:140-149` | Fix A adds a busy guard here |
| Run checks call `onMarkDone(schedule.id, s.id)`, the schedule check `onMarkAllDone(schedule.id, finished)`; both end in that `markDone` | `ScheduledSection.tsx:80,94,162-163` | One guard covers both |
| `markRunsDone(ids, markDone)` calls one after another, counts every throw | `src/renderer/src/schedules/doneChecks.ts:20-32` | Fix B adds an `isDone` lookup before and after each call |
| `mark_done` has no transition from `done`, so `manager.markDone` throws for a Done session | `src/shared/sessionState.ts:39`, `src/main/sessions/manager.ts:849-851` | The second click's calls throw; main stays as is (P2) |
| Renderer tests render static markup only; no `jsdom`, `happy-dom` or testing-library | `grep -n "testing-library\|jsdom\|happy-dom" package.json` (no match), `tests/chatCopyButton.test.ts:4` | The busy guard is a pure helper (`createDoneRunner`) tested without a DOM |
| The container reads `summaries` from `useOverview()` | `ScheduledSection.tsx:123` | The latest status for `isDone` comes from a ref updated from `summaries` on every render |
| The list only shows runs with `status !== 'done'` | `src/renderer/src/schedules/model.ts:29` | A run that ends Done leaves the list; its check is gone after the update |
| Existing tests of `markRunsDone` call it with two arguments | `tests/scheduledDoneChecks.test.ts:23-47` | The new third argument is optional, so they keep passing unchanged |
| The guide lines | `docs/user/sessions.md:19,25`, `docs/user/usage.md:15,16,19,34`, `docs/user/tabs-and-panes.md:23` (read with `sed -n`) | Changed: sessions 19, usage 15, tabs-and-panes 23. Unchanged: sessions 25, usage 16, 19, 34 (P3) |
| 0.24.1 (`8eb4ab6`) was released before slice 156 (`a3e7bdd`, `9bf8549`) | `git log --oneline` | No released version has the bug (P4) |

## Behaviour

1. **`markRunsDone`** in `doneChecks.ts` gains an optional third argument `isDone?: (id: string) => boolean`. For each id, in order:
   - `isDone?.(id) === true` before the call: skip it, no call, not a failure;
   - otherwise call `markDone(id)`; on a throw, if `isDone?.(id) === true` now, it is not a failure; else `failed += 1` and the first message is kept as today.
   Without `isDone` the behaviour is exactly as today.
2. **Latest status.** In `ScheduledSection` (container), `const statusRef = useRef(new Map<string, SessionStatus>())`, refreshed on every render from `summaries` (`id -> status`). `isDone = (id) => statusRef.current.get(id) === 'done'`.
3. **Busy guard (A)**, a pure helper in `doneChecks.ts` so it is testable without a DOM (the repo's renderer tests render static markup only; no jsdom or testing-library in `package.json`): `createDoneRunner(deps)` keeps its own `Set` of busy schedule ids and returns `run(scheduleId, ids)`:
   - the schedule is busy: return `null` at once, no call;
   - else add it, call `deps.onBusy(scheduleId, true)`, `await markRunsDone(ids, deps.markDone, deps.isDone)`, call `deps.onResult(scheduleId, result)`, and in a `finally` remove it and call `deps.onBusy(scheduleId, false)`; return the result.
   The Set is checked and filled synchronously, so two clicks before a re-render still run one batch. The container creates the runner once (`useRef`), with `markDone: (id) => api.sessions.markDone(id)`, `isDone` from rule 2, `onBusy` updating `busy: ReadonlySet<string>` state, and `onResult` setting or clearing the note exactly as today (P8 of slice 156). Its `markDone(scheduleId, ids)` becomes `void runner.run(scheduleId, ids)`.
4. **View.** `ScheduledSectionViewProps` gains `busy?: ReadonlySet<string>`. When `busy` has the schedule's id, the schedule's mark-all check and every run check of that schedule are `disabled`, with `title` and `aria-label` = `Marking done…` (one character `…`, U+2026). Other schedules are unaffected. When not busy, everything is as slice 156 left it.
5. A batch whose ids are all skipped makes no call and returns `{ failed: 0, error: null }`, which clears the schedule's note.

## Interfaces

```ts
// src/renderer/src/schedules/doneChecks.ts
export function markRunsDone(
  ids: readonly string[],
  markDone: (id: string) => Promise<void>,
  isDone?: (id: string) => boolean
): Promise<{ failed: number; error: string | null }>
export const BUSY_LABEL = 'Marking done…'
export interface DoneRunnerDeps {
  markDone(id: string): Promise<void>
  isDone(id: string): boolean
  onBusy(scheduleId: string, busy: boolean): void
  onResult(scheduleId: string, result: { failed: number; error: string | null }): void
}
export function createDoneRunner(deps: DoneRunnerDeps): { run(scheduleId: string, ids: readonly string[]): Promise<{ failed: number; error: string | null }> | null }

// src/renderer/src/schedules/ScheduledSection.tsx, ScheduledSectionViewProps
busy?: ReadonlySet<string>
```

## Decisions

Followed: 1783 (no confirm, finished runs only), 1786 (visibility), 1788 (the failure note, refined here), 1789 (texts), 1791 (guide wording).

Asked of waldo on 2026-12-10:

- **P1** While a Done batch of a schedule runs, that schedule's mark-all check and all its run checks are disabled with the tooltip `Marking done…`; other schedules stay clickable; a click on a busy schedule is ignored.
- **P2** "Already done" is handled in the renderer: skip a run whose latest status is `done` before the call, and do not count a failed call whose run is `done` by then. Main is not changed.
- **P3** Guide: sessions.md:19, usage.md:15 and tabs-and-panes.md:23 get the shape hint (texts below); sessions.md:25, usage.md:16, :19 and :34 stay word for word (19 and 34 point to the banner button, which keeps its words).
- **P4** No changelog line: no released version had the bug.

## Tests (Red first)

- `tests/scheduledDoneBusy.test.ts`: `markRunsDone(['a','b'], fn, (id) => id === 'a')` calls `fn` only for `'b'` and returns `{ failed: 0, error: null }`.
- `tests/scheduledDoneBusy.test.ts`: `fn` throws `new Error('done already')` for `'a'`, `isDone` returns `false` before the call and `true` after it (a flag set inside `fn`): returns `{ failed: 0, error: null }`.
- `tests/scheduledDoneBusy.test.ts`: `fn` throws `new Error('busy')` for `'a'`, `isDone` always `false`: returns `{ failed: 1, error: 'busy' }`.
- `tests/scheduledDoneBusy.test.ts`: all ids done: `fn` never called, `{ failed: 0, error: null }`.
- `tests/scheduledDoneBusy.test.ts`: `BUSY_LABEL` is `Marking done…`.
- `tests/schedulesSection.test.ts`: schedule `a` with runs idle and error, `busy = new Set(['a'])`: its mark-all button and both run checks have `disabled` and `aria-label="Marking done…"`.
- `tests/schedulesSection.test.ts`: schedules `a` (busy) and `b` (not busy, one idle run): `b`'s run check has `aria-label="Mark done"` and no `disabled`.
- `tests/scheduledDoneBusy.test.ts`: `createDoneRunner` with a `markDone` mock that resolves only when the test releases it; `run('a', ['r1','r2'])` then at once `run('a', ['r1','r2'])`: the second returns `null`; after release `markDone` was called 2 times (one batch), `onResult` once with `{ failed: 0, error: null }`, `onBusy` calls are `('a', true)` then `('a', false)`.
- `tests/scheduledDoneBusy.test.ts`: while `a` is busy, `run('b', ['r3'])` is not `null` and calls `markDone('r3')`.
- `tests/scheduledDoneBusy.test.ts`: after the batch of `a` ended, `run('a', ['r1'])` runs again (not `null`).
- `tests/scheduledDoneBusy.test.ts`: `markDone` rejecting with `new Error('boom')` and `isDone` false: `onResult` gets `{ failed: 1, error: 'boom' }` and `onBusy('a', false)` was still called.
- `tests/scheduledDoneChecks.test.ts`: unchanged and still green (the two-argument calls).

**Mutation:** in `markRunsDone`, drop the `isDone` recheck inside the `catch` (count every throw). The test "throws for `'a'` but `isDone` is true after the call" must fail.

## Smoke

```
S=$(mktemp -d)
CLAUNES_HOME=$S/home CLAUNES_FAKE_SDK=1 CLAUNES_TEST_COPY=1 scripts/smoke.sh   # --user-data-dir in $S, TEST COPY banner
```

1. Profile `Test-Busy` (fake SDK), a session in `$S/proj`, `schedule Two|*/30 * * * *|report news|Found it`, Allow, `Run now` three times, wait for the three runs.
2. Hover `Two` and double-click its check quickly: all three runs leave the list, no `Could not mark` note appears.
3. `Run now` twice more. Open one run, mark it Done with the header check, go back and at once click `Two`'s check: the other run leaves, no note.
4. While a batch runs (`Run now` three times, then click `Two`'s check), hover a run check of `Two`: tooltip `Marking done…` (may be too quick to see; the unit test covers it).

Stop only the test copy's own pid. Never touch the running app, `~/.claude` or `/Applications`.

**Manual steps for waldo:** none.

## User guide and changelog

- `docs/user/sessions.md:19`: `7. Stop a working session with `⌘.` (`Ctrl+.` on Windows). Press **Done** (the check mark in the header) when you are finished: the session leaves the list but stays in the archive.`
- `docs/user/usage.md:15`: `1. Open the right panel with `⌘\` (`Ctrl+\` on Windows) or the **Panel** button (the window icon at the right of the header), and look at **Usage** at the bottom. Click its heading to fold it.`
- `docs/user/tabs-and-panes.md:23`: `- On some non-US keyboard layouts (Belgian or French AZERTY, for example), `⌘⇧[`, `⌘⇧]` and `⌘\` need Alt and may not fire. `Ctrl+Tab` always works for tabs, and the **Split** button and the **Panel** button (the window icon) work as well.`
- Unchanged: `sessions.md:25`, `usage.md:16`, `usage.md:19`, `usage.md:34`.
- `CHANGELOG.md`: nothing (P4).

## Files

Owned: `tests/scheduledDoneBusy.test.ts`. Edits: `doneChecks.ts` (`markRunsDone`, `BUSY_LABEL`, `createDoneRunner`), `ScheduledSection.tsx` (container guard and status ref, view `busy`), `tests/schedulesSection.test.ts` (two cases), the three guide lines. Shared: the `STATUS.md` row and the `docs/slices/README.md` row.

## Done when

The README rules hold, `npm test`, `npm run typecheck` and `npm run build` pass, the mutation was seen to fail its test, the smoke was seen on a
test copy, the `STATUS.md` row says done, `claunes-reviewer` returned LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
