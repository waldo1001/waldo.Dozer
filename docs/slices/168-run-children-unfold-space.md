---
slice: 168
title: Run children unfold their space
parts: 168
depends: 167b
owns.168: tests/schedulesGroupsChildren.test.ts
edits.168: src/renderer/src/schedules/groups.ts
---

# Slice 168: Run children unfold their space

`queued`. Released (decisions 1927-1929). Depends on: 167b (done). Decisions: 1909 (slice 166 B8, P9), 1915, 1923, 1927-1929 (P1-P3). Owns: `tests/schedulesGroupsChildren.test.ts`.

## Goal

Since slice 167 a scheduled run can start nested sessions, listed as `↳` rows under the run in the Scheduled section. Selecting such a child
from elsewhere (Needs me, a `claunes://session/<id>` link) while its space group is folded leaves the group folded, so the selected row stays
hidden. After this slice, selecting a listed run child unfolds its group, exactly as selecting a run already does (slice 166 B8, P9).

Out of scope: a Done child (it has no row, P2); the O(runs x summaries) scan in `scheduledOf` (`model.ts`, P1, a later slice if needed); the
schedule's done caret; any main-process, IPC, contract, guide or changelog change (P3).

## Verified against the code (2026-12-14, a79a92b)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `groupOfSelection(groups, activeId, activeScheduleId)` matches only `schedule.id`, `openRuns` and `doneRuns` | `src/renderer/src/schedules/groups.ts:81-89` | Add one clause for `children`; nothing else changes. |
| `ScheduledEntry.children: ReadonlyMap<string, SessionSummary[]>` holds each run's non-Done children only | `src/renderer/src/schedules/model.ts:12-13,34-38` (`s.status !== 'done'`) | Matching `children` gives exactly the listed children (P2); a Done child gives null. |
| A closed run with a non-Done child stays in `openRuns` | `model.ts:39-40` | Its children are in `children` too; no special case. |
| The container computes `selKey = useMemo(() => groupOfSelection(groups, activeId, activeScheduleId), [...])` and unfolds on `[selKey, changeGroups]` | `src/renderer/src/schedules/ScheduledSection.tsx:220-227` | No container change: a new `selKey` for a child unfolds through the existing effect. |
| `activeId` is the history route's session id, else `selectedId` | `ScheduledSection.tsx:187` | Selecting a child from Needs me or a link sets `selectedId`, so it reaches `groupOfSelection`. |
| A run's child cannot nest: `startNested` refuses `Nested sessions cannot start nested sessions.` for a parent with `parentSessionId` | `src/main/sessions/manager.ts:1708` | One level only; no grandchildren to match. |
| The existing test helper `groupsOf(list, runs)` = `scheduledGroups(scheduledOf(list, runs))`, `summary()` and `schedule()` helpers | `tests/schedulesGroups.test.ts:61`, `tests/overviewHelpers.ts:3`, `tests/schedulesHelpers.ts` | The new test file builds groups the same way. |
| The fake SDK answers `say link <link>` with `Have a look at <link> when you can.`; a `claunes://session/<id>` link in a chat is clickable and only selects the session | `src/main/sessions/devFakeSdk.ts:479-487`, `src/renderer/src/chat/Markdown.tsx:29` | The smoke selects the child through a link while its group is folded. |
| A run child's row has the context menu with `Copy link to session` | `src/renderer/src/sessionLinks/CopyLinkItem.tsx:10`, `ScheduledSection.tsx:62-64` (`onRunMenu` on child rows, slice 167b) | The smoke copies the child's link from its row. |
| 166 and 167 are still under `## Unreleased`; latest tag `v0.28.0` | `CHANGELOG.md:3-8`, `git tag --sort=-v:refname` | The bug never shipped: no changelog line (P3). |

## Behaviour

B1. **`groupOfSelection` matches a listed run child** (`src/renderer/src/schedules/groups.ts`, `groupOfSelection`). For each group and each
entry, in the existing order, after the existing schedule and run checks: when `activeId !== null` and some list in `entry.children.values()`
holds a summary with `id === activeId`, return `group.key`. The doc comment becomes:
`/** B8 (P9), slice 168: the group that holds the open schedule screen, the run (open or closed) or the listed run child that is selected; else null. */`

B2. Everything else stays: the signature, the order of checks, null when nothing matches, the container effect (`ScheduledSection.tsx:220-227`),
the stored open set (`claunes.sidebar.scheduledOpen`). A Done child is not in `children`, so selecting it returns null for its group (P2).

## Interfaces

Unchanged:

```ts
export function groupOfSelection(groups: readonly ScheduledGroup[], activeId: string | null, activeScheduleId: string | null): string | null
```

## Decisions

Follows decision 1909, slice 166 B8/P9 (selecting a run or schedule screen of a folded group unfolds it and stores that; only the user folds it again) and
decisions 1915 (where a run's children show) and 1923 (closing a run).

- **P1** Scope: only the unfold fix; the O(runs x summaries) scan in `scheduledOf` stays for a later slice. (waldo, 2026-12-14, as recommended; decision 1927)
- **P2** A run child that is already Done (no row in the section) does not unfold its group; only listed (non-Done) children do. (waldo, 2026-12-14, as recommended; decision 1928)
- **P3** No changelog line and no guide change: 166 and 167 are unreleased, so the bug never reached users. (waldo, 2026-12-14, as recommended; decision 1929)

## Tests (Red first)

All in the new file `tests/schedulesGroupsChildren.test.ts`, groups built with `scheduledGroups(scheduledOf(list, runs))` and the `schedule()`
and `summary()` helpers:

- Two schedules `a` (`/w/p`) and `b` (`/w/q`); run `r1` of `a` (idle); child `k1` with `parentSessionId: 'r1'`, status `idle` -> `groupOfSelection(groups, 'k1', null)` is `'/w/p'`.
- Same, child `k2` of a run `r2` of `b` with status `working` -> `groupOfSelection(groups, 'k2', null)` is `'/w/q'`.
- A closed run `r3` of `b` (`status: 'done'`, `endedAt` set) with child `k3` status `idle` (so `r3` stays in `openRuns`) -> `groupOfSelection(groups, 'k3', null)` is `'/w/q'`.
- Child `k4` of `r1` with status `done` (not listed, P2) -> `groupOfSelection(groups, 'k4', null)` is `null`.
- A session `p1` whose `parentSessionId` is a project session `proj` (no `scheduleId`) -> `groupOfSelection(groups, 'p1', null)` is `null`.
- Regression: with the children above present, `groupOfSelection(groups, null, 'b')` is `'/w/q'` and `groupOfSelection(groups, 'r1', null)` is `'/w/p'`.

**Mutation:** remove the new `children` clause from `groupOfSelection`. The first test (`k1` -> `'/w/p'`) must fail (it returns null).

## Smoke

```
S=$(mktemp -d)
CLAUNES_HOME=$S/home CLAUNES_FAKE_SDK=1 CLAUNES_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile and account `Test-Nest` (fake SDK), **Start and message sessions without asking** on. Make a scratch git repo `$S/alpha`. Start a
   plain session in `$S/alpha`. In the Assistant send `assistant schedule $S/alpha|Sweep|0 8 * * *|nest Check A|say done` and allow its card
   (the project-session form `schedule ...|nest ...` does not work: the fake SDK's `nest` branch runs before its schedule branch).
   A scratch account is `needs_login`, so Run now refuses: as slices 167a and 167b did, replace the bundled `claude` only in your own
   `builds/<stamp>` test copy with a script answering `auth status --json` as logged in, and restore it byte for byte afterwards (compare sha256).
2. Unfold `alpha` in Scheduled, open `Sweep`, press `Run now`. Under the run a row `↳ Check A` appears. Right-click it, `Copy link to session`.
3. Select the plain session, fold `alpha` (`▸`). In the plain session send `say link <the copied link>`; click the link in the answer.
4. `alpha` unfolds (`▾`) and the `↳ Check A` row is selected. Before this slice `alpha` stays folded (check on main if in doubt).
5. Stop only your own pid; delete `$S`.

**Manual steps for waldo:** none required.

## User guide and changelog

Nothing visible to the user. (P3: slices 166 and 167 are unreleased; the guide's `Selecting one of its runs elsewhere unfolds it.` and the
167 changelog line stay as they are.)

## Files

- Owned: `tests/schedulesGroupsChildren.test.ts` (new).
- Edits: `src/renderer/src/schedules/groups.ts` (`groupOfSelection` and its doc comment only).
- Shared files: `docs/slices/STATUS.md` (its row), `docs/slices/README.md` (its row). Renderer only.

## Done when

README rules, `STATUS.md` row `done`, the review by `claunes-reviewer` returned LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
