---
slice: 263
title: Picking a space clears the Spaces filter
parts: 263
depends: 157
notWith:
owns.263: tests/spacesPickClearsFilter.test.ts
edits.263: src/renderer/src/spaces/quickPick.ts, src/renderer/src/spaces/SpacesSection.tsx, tests/spacesQuickPick.test.ts, CHANGELOG.md
---

# Slice 263: Picking a space clears the Spaces filter

`now`. Depends on: 157 (Spaces quick pick). Decisions: 1793-1812 (slice 157); P1 revises 1801 and makes 1807 hold after a pick. Owns: see
frontmatter. Renderer only, one part.

## Goal

After you pick a space from the list under the Spaces filter field (Enter on a row, or a click), the field is empty **and** the Spaces list is
unfiltered. Today the list keeps the filter you applied earlier while the field is empty, so it can read `No space matches.` with nothing typed
(waldo, 1.5.0, 2027-01-02).

Out of scope: the tree filtering only on Enter while you type other text (decision 1795 stays, P2), any marker for an applied filter, the guide.

## Verified against the code (2027-01-02, commit 9dfef0f, `origin/main`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The filter state is `PickState { text, applied, open, active }`; the tree filters by `applied`, the field shows `text` | `src/renderer/src/spaces/quickPick.ts:8-13`; `SpacesSection.tsx:228-229`, `:287-297` | The bug is a state with `text: ''` and a non-empty `applied`. |
| Enter on a highlighted row returns `{ kind: 'pick', state: { text: '', applied: state.applied, open: false, active: null } }` | `quickPick.ts:49` | B1.2 clears `applied` there. |
| A click on a row runs `openPicked`, which sets `{ text: '', applied: p.applied, open: false, active: null }` | `SpacesSection.tsx:382-388` | B1.3 clears `applied` there. |
| A blank field and the second Escape already clear `applied` | `quickPick.ts:32`, `:54` | Unchanged; they are the only other ways to an empty field. |
| The empty note reads `No space matches.` whenever `applied.trim() !== ''` and nothing shows | `SpacesSection.tsx` (`sidebar-note`, the line with `'No space matches.'`) | No change: with `applied` cleared the note is right again. |
| A test pins the old rule: `Enter on the highlighted row picks it, clears the field and keeps the applied filter` | `tests/spacesQuickPick.test.ts:59-65` | B2 changes that test. |
| The guide's sentence on the filter field says nothing about the list after a pick | `docs/user/spaces.md:21` | No guide change (P3). |

## Behaviour

### B1 A pick clears the field and the filter (`src/renderer/src/spaces/quickPick.ts`, `SpacesSection.tsx`)

1. New export in `quickPick.ts`: `export const AFTER_PICK: PickState = { text: '', applied: '', open: false, active: null }`.
2. `nextPickState`, case `Enter` with a highlighted row: the returned `state` is `AFTER_PICK` (was `applied: state.applied`).
3. `openPicked` in `SpacesSection.tsx`: `setPick(AFTER_PICK)` (was the updater that kept `p.applied`).
4. Nothing else changes: Enter without a highlighted row still applies the text (1797), typing keeps the applied filter until Enter (1795),
   a blank field and the second Escape clear it (1807, 1808).

### B2 The pinned test

`tests/spacesQuickPick.test.ts:59`: the title becomes `Enter on the highlighted row picks it and clears the field and the applied filter`, and the
expected state becomes `{ text: '', applied: '', open: false, active: null }`.

## Interfaces

```ts
// src/renderer/src/spaces/quickPick.ts
/** Slice 263 (decision 1801 revised): the state after a pick: an empty field and an unfiltered tree. */
export const AFTER_PICK: PickState = { text: '', applied: '', open: false, active: null }
```

## Decisions

Follows 1793-1800 and 1802-1812. Answers by waldo in the spec session, 2027-01-02:

| P | Question | Answer |
|---|---|---|
| P1 | After a pick (revises 1801) | A pick clears the field and the tree filter. 1807 (never an empty field with a filtered tree) then always holds. |
| P2 | Typing other text after a filter was applied | Left as it is: the tree filters only on Enter (1795). |
| P3 | User texts | One changelog line; no guide change, since the guide does not describe the old behaviour. |

## Tests (Red first)

- T1 `tests/spacesQuickPick.test.ts` (edit, B2): `nextPickState({ text: 'x', applied: 'keep', open: true, active: 1 }, 'Enter', rows3)` is a `pick` of `rows3[1]` with state `{ text: '', applied: '', open: false, active: null }`.
- T2 `tests/spacesPickClearsFilter.test.ts`: `AFTER_PICK` equals `{ text: '', applied: '', open: false, active: null }`.
- T3 same file: the sequence type `dy` (`onPickText`), plain Enter (`applied` is `dy`), type `wal`, ArrowDown, Enter on the row: the final state has `applied === ''` and `text === ''`.
- T4 same file: the source of `src/renderer/src/spaces/SpacesSection.tsx` contains `setPick(AFTER_PICK)` and does not contain `applied: p.applied`.
- T5 same file: plain Enter still applies the text, and typing after it keeps `applied` (the rules of 1795 and 1797 are untouched).

Mutation: in `nextPickState`, return `applied: state.applied` for a pick again. T1 and T3 must fail.

## Smoke

`scripts/smoke.sh` with a scratch `DOZER_HOME` and `--user-data-dir`, `DOZER_TEST_COPY=1`, the fake SDK, one `Test-*` profile and two scratch
spaces with an open session each. Set `DOZER_HOME` on the launch command itself. In the filter field type a text that matches no space and press
Enter: the list reads `No space matches.`. Type the first letters of a space, press ArrowDown and Enter: the New session dialog opens; close it.
The field is empty and both spaces show again. Repeat with a click on the row. Stop only the smoke's own pid.

Manual steps for waldo: none.

## User guide and changelog

- No guide change.
- `CHANGELOG.md` under `## Unreleased`: `- Picking a space from the filter list no longer leaves the Spaces list filtered by a text you cannot see.`

## Files

Owns `tests/spacesPickClearsFilter.test.ts`. Edits `src/renderer/src/spaces/quickPick.ts` (one export, one line in `nextPickState`),
`src/renderer/src/spaces/SpacesSection.tsx` (the import and `openPicked`), `tests/spacesQuickPick.test.ts` (one test) and `CHANGELOG.md`.

## Done when

The README rules hold, the `STATUS.md` row is done, `dozer-reviewer` returned LAND, and the part landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
