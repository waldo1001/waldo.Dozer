---
slice: 219
title: Operators polish: keyboard, Done fold, Dozer archive, notes
parts: 219a, 219b
depends: 210, 211
owns.219a: tests/operatorsPolish.test.ts, tests/archiveAssistantOnly.test.ts
edits.219a: src/renderer/src/operators/OperatorsSection.tsx, src/renderer/src/operators/model.ts, src/renderer/src/operators/operators.css, src/renderer/src/archive/ArchiveBrowser.tsx, src/renderer/src/archive/model.ts, src/main/help/server.ts, tests/helpServer.test.ts, src/renderer/src/overview/OverviewProvider.tsx, src/renderer/src/schedules/ScheduledSection.tsx, docs/user/operators.md, docs/user/settings.md, docs/user/local-models.md, docs/user/schedules.md, CHANGELOG.md
owns.219b: tests/memoryNotesPolish.test.ts
edits.219b: src/main/operators/memory/notes.ts, src/main/operators/service.ts, src/shared/contracts.ts, src/renderer/src/operators/memory/NotesPart.tsx, tests/operatorsService.test.ts
---

# Slice 219: Operators polish: keyboard, Done fold, Dozer archive, notes

`queued`. Depends on: 210 (Operators core and the built-in Dozer, 210c) and 211 (Operator memory, 211b). Decisions: 2565-2574 (this slice), 2344-2373 (slice 210),
2375-2399 (slice 211). Owns: two new test files; everything else is a one-concern edit, listed under Files.

## Goal

Polish left by the reviewers of slices 210c ([PR #170](https://github.com/waldo1001/waldo.Dozer/pull/170), finding 5 and the doc follow-ups 1 and 3)
and 211b ([PR #173](https://github.com/waldo1001/waldo.Dozer/pull/173), findings 1 and 2). Afterwards the user can reach Dozer in the Operators
section with the keyboard, fold a Done group even while one of its conversations is selected, and open only Dozer's chats from Dozer's
`Show all N in Archive`; a note the operator writes while the user types a `New note` title is never replaced, and a Rename that hits a changed
note shows the new text at once. The help text every session gets no longer says the Assistant icon sits in the Chats header.

Out of scope: Operators on symlinked folders and on worktree folders (another spec session covers that), arrow-key navigation in the sidebar,
remembering whether a Done group is open across restarts (P5), the `Dozer Assistant` card title in Settings, the `homeGuard` firmlink gap and the
models probe (slice 220).

## Verified against the code (2026-12-23, ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The name `Dozer` is a `div` with `onClick={onOpenDozer}`, not focusable | `src/renderer/src/operators/OperatorsSection.tsx:119-121` | B1 makes it a `<button>` |
| An operator's name is a clickable `div` that folds, and its caret is a `<button className="sp-expand">` with `aria-expanded` and `aria-label` | `OperatorsSection.tsx:168-176` | Operator names stay as they are (P1) |
| Dozer's Done group is open when `dozerDoneOpen` OR one of its Done chats is the selection: `dozerOpen = dozerDoneOpen \|\| dozer.done.some((s) => s.id === activeId)` | `OperatorsSection.tsx:96` | While a Dozer Done chat is selected the toggle does nothing; B2 removes the OR |
| Same for an operator: `open = doneOpen.has(operator.id) \|\| entry.done.some((s) => s.id === activeId)` | `OperatorsSection.tsx:163` | B2 removes the OR |
| `doneOpen` and `dozerDoneOpen` are plain `useState`, not stored | `OperatorsSection.tsx:288-289` | P5: stays that way |
| B5.4 unfolds the operator that owns the selection once, through an effect keyed on the owner id | `OperatorsSection.tsx:282-286` | B2 opens the Done group the same way |
| `onArchiveDozer` routes to `archiveRouteOf({ path: chatFolder, worktreePaths: [] })` | `OperatorsSection.tsx:366`; `src/renderer/src/spaces/model.ts:128-130` | The Archive of the whole chat folder |
| Every plain chat and every Dozer chat has the same `projectPath`, the chat folder: `isChatPath` is an exact match | `src/shared/chat.ts:7-10`; `dozerChats` in `src/renderer/src/operators/model.ts:76-82` filters `assistant === true && isChatPath(...)` | The Archive of that folder lists every plain chat too; B3 filters it |
| An Archive hit counts as Dozer's when its session in `summaries` has `assistant === true` | `isAssistantHit`, `src/renderer/src/assistant/model.ts:48-50` | B3 reuses it |
| The Archive reads its folder filter from the route through `routeArchiveFilter`; the route type allows extra keys | `src/renderer/src/archive/model.ts:142-149`; `src/renderer/src/shell/store.ts:12` (`{ kind: string; [key: string]: unknown }`) | `assistantOnly` rides on the route, no new route kind |
| A folder listing without text is capped at 500 hits; picking a Project by hand clears `alsoProjectPaths` | `archive/model.ts:126`; `ArchiveBrowser.tsx:270` | The filter applies to those at most 500 hits; picking a Project clears `assistantOnly` the same way |
| The worktrees note is a muted span beside `<h1>Archive</h1>` | `ArchiveBrowser.tsx:241-243` | B3's note goes in the same place |
| `New note` creates the note on the editor's Save with `{ title, text }`, no `file`, no `base` | `src/renderer/src/operators/memory/NotesPart.tsx:120-130` | Goes through the create-or-replace path of `saveNote` |
| `saveNote` without `file` takes the note with exactly this title as its target and replaces its text | `src/main/operators/memory/notes.ts:121-147` (`target = notes.find((n) => n.title === title)`) | The race of PR #173 finding 1; B4 adds `createOnly` |
| `service.noteSave` validates the input field by field and passes only `title`, `text`, `file`, `base` | `src/main/operators/service.ts:264-270` | B4 adds the `createOnly` check and passes it on |
| The contract of `noteSave` | `src/shared/contracts.ts:1196` | B4 adds `createOnly?: boolean` (add-only) |
| The model tool `save_note` calls `store.saveNote({ title, text })` | `src/main/operators/memory/tools.ts:41` | Unchanged: the operator keeps create-or-replace |
| A Rename that answers `changed` sets the form error and `setDetail(null)`, then relies on the `operators:memory-changed` reload | `NotesPart.tsx:213-224`; `useOperatorMemory.ts:34` | B5 re-reads the note itself |
| The help sentence a project session gets says `the Dozer Assistant (its icon is in the Chats header)`; its test pins the text | `src/main/help/server.ts:26`; `tests/helpServer.test.ts:101` | B6 |
| The sidebar order is Operators, Spaces, Chats, Scheduled, Remote | `src/renderer/src/overview/Slots.tsx:36-46` | The comment at `ScheduledSection.tsx:188` and `docs/user/schedules.md:11` ("between Chats and Spaces") are stale; B6 |
| Stale comment: `the Assistant opens from the icon in the Chats header and from the update banner only` | `src/renderer/src/overview/OverviewProvider.tsx:207` | B6 |
| `docs/user/settings.md:19` ends `See the page on the Dozer Assistant.`; the card itself is still titled `Dozer Assistant` | `docs/user/settings.md:19`; `src/renderer/src/assistant/AssistantCardView.tsx:20` | B6 changes only the last sentence |
| `docs/user/local-models.md:7` says `the Dozer Assistant run on such an account` | `docs/user/local-models.md:7` | B6 |
| The section tests render `OperatorsSectionView` with `renderToStaticMarkup` | `tests/operatorsBuiltIn.test.ts:1-60`, `tests/operatorsSection.test.ts:42` | The new tests do the same |

## Behaviour

### Part 219a: the Operators section, the Archive filter, stale texts

B1. Keyboard access to Dozer (`OperatorsSectionView`, `OperatorsSection.tsx`). The `<div className="sp-name op-name" onClick={onOpenDozer}>` becomes
`<button type="button" className="sp-name op-name op-dozer-name" onClick={onOpenDozer} aria-label="Open Dozer">` holding the same
`<span className="sp-title">Dozer</span>`. Tab reaches it and Enter and Space open Dozer's chat (native button behaviour). `operators.css` gets one rule,
`.operators-section .op-dozer-name`, that resets the button look (`background: none; border: 0; padding: 0; font: inherit; color: inherit; text-align: left;
cursor: pointer;`), and `.operators-section .op-dozer-name:focus-visible` gets the ring of the inputs and buttons in `src/renderer/src/styles.css:512-518`:
`outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset: 1px;`. Operator names do not change (P1).

B2. A Done group folds while one of its conversations is selected.
1. In the view the open state is only the stored state: `dozerOpen = dozerDoneOpen` and `open = doneOpen.has(operator.id)`. The two `|| ... activeId` clauses go.
2. New pure function in `src/renderer/src/operators/model.ts`:
   `doneGroupOf(activeId, entries, dozerDone)` answers `{ kind: 'dozer' }` when `activeId` is in `dozerDone`, `{ kind: 'operator', operatorId }` for the first
   entry whose `done` holds it, else `null` (also for `activeId === null`). Dozer is checked first.
3. In the container `OperatorsSection`: `const doneKey = ...` is `null`, `'dozer'` or `'op:' + operatorId` from `doneGroupOf(activeId, entries, dozer.done)`
   (memoised). A `useEffect` keyed on `doneKey` only: for `'dozer'` it calls `setDozerDoneOpen(true)`; for `'op:<id>'` it adds `<id>` to `doneOpen` when it is not
   in it (return the same set when it is, so nothing re-renders). It never closes a group. So selecting a Done conversation opens its group once, and after that the
   toggle always works: folding hides the selected row, and the selection stays (P3).
4. The live conversations are not affected.

B3. Dozer's `Show all N in Archive` lists only Dozer's chats (P2, P7).
1. `onArchiveDozer` in the container selects `{ ...archiveRouteOf({ path: chatFolder, worktreePaths: [] }), assistantOnly: true }`. The operators' own
   `onArchive` does not change.
2. `routeArchiveFilter` (`archive/model.ts`) answers `{ projectPath, alsoProjectPaths, assistantOnly }`, where `assistantOnly` is `route['assistantOnly'] === true`
   (false for every other route and value).
3. `SearchForm` gets `assistantOnly?: boolean`. `ArchiveBrowser` puts it into the form from the route at mount and in the effect that copies the route's
   folder (the effect's dependencies gain `routeAssistantOnly`). The Project select's `onChange` sets `assistantOnly: false` beside `alsoProjectPaths: []`.
   `buildQuery` does not change (the filter is applied to the hits, not sent to main).
4. New pure function `visibleHits(hits, assistantOnly, summaries)` in `archive/model.ts`: `hits` unchanged when `assistantOnly` is not true, else only the
   hits for which `isAssistantHit(hit, summaries)` holds, order kept; `null` stays `null`. `ArchiveBrowser` renders and selects from `visibleHits(...)`
   wherever it uses `hits` today (the list, `selected`, the empty-result line, the `projects` set keeps using all hits).
5. While `form.assistantOnly` is true the heading shows `<span className="muted small">Only Dozer's chats</span>` beside `Archive`, before the worktrees
   note. The literal is the export `ASSISTANT_ONLY_NOTE = "Only Dozer's chats"` in `archive/model.ts`.
6. A Dozer chat whose session is not in `summaries` is not listed under the filter (accepted, P2).

B4 is part 219b. B6. Stale texts (P6), each a one-line edit:
1. `src/main/help/server.ts:26` `PROJECT_SENTENCE` becomes
   `' A session works in its own folder; Dozer, the built-in operator (the first entry of the Operators section), can start sessions and schedules in any space.'`
   and `tests/helpServer.test.ts:101` the same literal. `helpInstructions(true)` stays the base text.
2. `OverviewProvider.tsx:207` comment: `// Slice 152e (E3, P36), slice 210c: the Assistant (the operator Dozer) opens from the Dozer entry of the Operators section and from the update banner only.`
3. `ScheduledSection.tsx:188` comment: `/** Layout slot `tree`, under Chats (decision 1028, amends P27; order in Slots.tsx): the schedules and their open runs. */`
4. `docs/user/settings.md:19`: the last sentence becomes `See the page on the Dozer operator.`; the rest of the line stays (the card is still titled **Dozer Assistant**).
5. `docs/user/local-models.md:7`: `the Dozer Assistant run on such an account` becomes `Dozer, the built-in operator, run on such an account`.
6. `docs/user/schedules.md:11`: `sits between **Chats** and **Spaces**` becomes `sits under **Chats**`.

### Part 219b: notes

B4. `New note` is create-only (P4).
1. `SaveInput` in `src/main/operators/memory/notes.ts` gets `createOnly?: boolean`. In `saveNote`, right after the title check and before the `other` check:
   when `input.createOnly === true` and `input.file === undefined` and any note's title equals `title` case-insensitively, answer
   `fail(`Another note is already called ${title}.`)` (the same text as the existing case-insensitive refusal). With `file` set, `createOnly` is ignored.
2. `src/shared/contracts.ts:1196`: the input type of `noteSave` gains `createOnly?: boolean` (add-only).
3. `service.noteSave` (`src/main/operators/service.ts:264`): `input.createOnly` must be `undefined` or a boolean, else `throw new Error('Invalid note')`; it is passed
   on as `...(input.createOnly === true ? { createOnly: true } : {})`.
4. `NotesPart.save` sends `{ title, text, createOnly: true }` when `sent.file === null` (a new note). A refusal shows in the editor's `error` as today
   (`setEdit({ ...sent, saving: false, error: result.error })`), the draft is kept, and the user can Cancel or go back. The model tool `save_note` does not change.

B5. Rename after a conflict re-reads the note (P8). In `NotesPart.submitTitle`, when the rename answers `{ ok: false, reason: 'changed' }`: the form stays open with
`error: 'This note changed on disk.'` and `saving: false` (as today), and instead of `setDetail(null)` it calls `api.operators.noteRead(operatorId, shown.file)`; on
`ok` it sets `detail` to `{ file: shown.file, title, text, version }` of the answer (so a second Rename sends the new version); on a refusal it sets `detailError` to
`resultError(result)`; on a throw `detailError` to `friendlyError(e)`. A refusal that is not `changed` does not re-read.

## Interfaces

```ts
// src/renderer/src/operators/model.ts (219a)
export type DoneGroup = { kind: 'dozer' } | { kind: 'operator'; operatorId: string }
export function doneGroupOf(
  activeId: string | null,
  entries: readonly Pick<OperatorEntry, 'operator' | 'done'>[],
  dozerDone: readonly Pick<SessionSummary, 'id'>[]
): DoneGroup | null

// src/renderer/src/archive/model.ts (219a)
export const ASSISTANT_ONLY_NOTE = "Only Dozer's chats"
export interface SearchForm { /* existing fields */ assistantOnly?: boolean }
export function routeArchiveFilter(route: { kind: string; [key: string]: unknown }): { projectPath: string; alsoProjectPaths: string[]; assistantOnly: boolean }
export function visibleHits(
  hits: ArchiveHit[] | null,
  assistantOnly: boolean | undefined,
  summaries: readonly Pick<SessionSummary, 'id' | 'assistant'>[]
): ArchiveHit[] | null

// src/main/operators/memory/notes.ts (219b)
export interface SaveInput { title: string; text: string; file?: string; base?: { version: string; overwrite?: boolean }; createOnly?: boolean }

// src/shared/contracts.ts (219b, add-only)
noteSave(id: OperatorId, input: { file?: string; title: string; text: string; base?: { version: string; overwrite?: boolean }; createOnly?: boolean }): Promise<MemoryResult<{ file: string; version: string }>>
```

## Decisions

Follows 2344-2373 (slice 210: B5.3 badge, B5.4 unfold on selection, B10 the built-in Dozer) and 2375-2399 (slice 211: B2.1 titles, B2.3 save,
P3 and P4 of 211b). Asked of waldo on 2026-12-23:

- P1 (decision 2565) Keyboard (item 1): the `Dozer` name becomes a real button (`aria-label="Open Dozer"`); operator names stay as they are, their caret and `…` already are buttons. (waldo: recommended option)
- P2 (decision 2566) Dozer's Archive link (item 3): it opens the Archive filtered to Dozer's chats through a route flag `assistantOnly` and `isAssistantHit`; a chat not in the loaded summaries drops out. (waldo: recommended option)
- P3 (decision 2567) Done fold (item 2): selecting a Done conversation opens its group once, as B5.4 unfolds an operator; after that the toggle always works and folding hides the selected row. (waldo: recommended option)
- P4 (decision 2568) New-note race (item 4): `noteSave` gets `createOnly`, and main refuses an existing title in the same call with `Another note is already called <title>.` (waldo: recommended option)
- P5 (decision 2569) Whether a Done group is open is not remembered across restarts, as today. (waldo: recommended option)
- P6 (decision 2570) The stale texts of PR #170 (help sentence, settings, local models, schedules order, two comments) are fixed in this slice. (waldo: recommended option; the schedules order was checked against `Slots.tsx`: Scheduled sits under Chats, not between Chats and Spaces)
- P7 (decision 2571) The Archive shows the note `Only Dozer's chats` while the filter is on; picking a Project clears it. (waldo: recommended option)
- P8 (decision 2572) Rename after `changed` re-reads the note itself with `noteRead`, the form stays open with the error. (waldo: recommended option)
- P9 (decision 2573) Two slices: this one (Operators UI and notes) and slice 220 (hardening), no shared files, so they may run in parallel. (waldo: recommended option)
- P10 (decision 2574) Changelog: one combined line, notes fixes not mentioned (below). (waldo: recommended option)

## Tests (Red first)

Part 219a, `tests/operatorsPolish.test.ts` (render `OperatorsSectionView` with `renderToStaticMarkup`, the mocks and helpers of `tests/operatorsBuiltIn.test.ts`):
- T1 Dozer is a button: render with no operators; the markup has `<button` with `aria-label="Open Dozer"` holding `Dozer`, and no `<div class="sp-name op-name"` for Dozer.
- T2 Dozer's Done group can fold while selected: one Dozer Done chat `d1`, `activeId: 'd1'`, `dozerDoneOpen: false`; the toggle has `aria-expanded="false"` and no `sp-session done` row is rendered.
- T3 An operator's Done group can fold while selected: operator `o1` with a Done session `s1`, `activeId: 's1'`, `doneOpen: new Set()`; the toggle has `aria-expanded="false"` and no `sp-session done` row.
- T4 Open when stored: T3 with `doneOpen: new Set(['o1'])`; the `s1` row is rendered with `selected`.
- T5 `doneGroupOf('d1', entries, [d1])` is `{ kind: 'dozer' }`; `doneGroupOf('s1', [entry with done s1], [])` is `{ kind: 'operator', operatorId: 'o1' }`; a live id, an unknown id and `null` give `null`.
- T6 `doneGroupOf` checks Dozer first: an id in both `dozerDone` and an entry's `done` gives `{ kind: 'dozer' }`.

Part 219a, `tests/archiveAssistantOnly.test.ts` (pure functions of `archive/model.ts`):
- T7 `routeArchiveFilter({ kind: 'archive', projectPath: '/c', alsoProjectPaths: [], assistantOnly: true })` gives `assistantOnly: true`; without the key, with `'true'` (a string) or for `{ kind: 'home' }` it is `false`.
- T8 `visibleHits([h1, h2, h3], true, summaries)` where only `h2`'s session has `assistant: true` gives `[h2]`; with `false` or `undefined` it gives all three in order; `visibleHits(null, true, s)` is `null`.
- T9 A hit whose session is not in `summaries` is left out under the filter.
- T10 `ASSISTANT_ONLY_NOTE` is exactly `Only Dozer's chats`.

Part 219a, `tests/helpServer.test.ts` (edit): T11 the `SENTENCE` literal of B6.1; `helpInstructions(false)` ends with it and contains no `Chats header`.

Part 219b, `tests/memoryNotesPolish.test.ts` (a temp dir as memory folder, `createMemoryStore(dir, () => fixedDate)` as `tests/operatorsService.test.ts` does):
- T12 `saveNote({ title: 'Customers', text: 'a', createOnly: true })` on an empty folder creates `customers.md` (ok).
- T13 With a note `Customers` saved, `saveNote({ title: 'Customers', text: 'b', createOnly: true })` answers `{ ok: false, error: 'Another note is already called Customers.' }` and the file still holds `a`.
- T14 Same with title `customers` (other case): the same refusal text with `customers`.
- T15 Without `createOnly`, `saveNote({ title: 'Customers', text: 'b' })` still replaces the text (the model tool's path, unchanged).
- T16 With `file` set, `createOnly: true` is ignored: an edit of `customers.md` with its `base.version` succeeds.

Part 219b, `tests/operatorsService.test.ts` (append):
- T17 `api.noteSave(id, { title: 'A', text: 'x', createOnly: 'yes' })` rejects with `Invalid note`; `createOnly: true` on an existing title answers the refusal of T13.

Part 219b, `tests/memoryNotesPolish.test.ts` (view, `NotesPart` with `api.operators` mocked as `tests/memoryTabView.test.ts` does):
- T18 New note sends `createOnly: true`: drive `New note`, title `Projects`, Save in the editor; the mocked `noteSave` got `{ title: 'Projects', text: '', createOnly: true }`.
- T19 Rename after `changed` re-reads: `noteSave` answers `{ ok: false, reason: 'changed' }`; `noteRead` is called with the shown file, the shown text becomes the text `noteRead` answered, and the form still shows `This note changed on disk.`

If driving `NotesPart` interactively is not possible with the existing helpers, extract the two decisions as pure functions in `memory/model.ts`
(`newNoteRequest(title, draft)` returning the request with `createOnly: true`, and `afterRenameResult(result)` returning `'reread' | 'error' | 'done'`), test those
for T18 and T19, and use them in `NotesPart`; `memory/model.ts` is then an edit of 219b.

Mutations (one per part):
- 219a: put `|| entry.done.some((s) => s.id === activeId)` back into `open` in `OperatorsSectionView`; T3 must fail.
- 219b: remove the `createOnly` refusal in `saveNote`; T13 must fail.

## Smoke

Build an ad-hoc copy with `scripts/build-app-copy.sh --adhoc` and start it with `scripts/smoke.sh`, with a scratch `DOZER_HOME` and `--user-data-dir` set on the command
itself, `DOZER_TEST_COPY=1` and `DOZER_FAKE_SDK=1` (the yellow banner must show). Use a profile `Test-Op` on a fake login.

219a:
1. Press Tab until the focus ring sits on `Dozer` in Operators; press Enter: Dozer's chat opens.
2. Make two Dozer chats, mark both Done; make one plain chat (New chat), mark it Done.
3. Open Dozer's `Done (2)`, click one: it is selected. Click the `Done (2)` toggle: the group folds, the chat stays open on the right.
4. Same with an operator `Tank`: start a conversation, mark it Done, select it from its Done group, fold the group.
5. Dozer's `Show all N in Archive` only shows with over 50 Done chats (`OPERATOR_DONE_LIMIT`), so B3 itself is covered by T7 to T10. In the test copy open the
   Archive from a Space's `Show all in Archive`: the heading shows no `Only Dozer's chats` note, and the Project select works as before.
6. B6.1 (the help sentence) is covered by T11.

219b (fake SDK `memory note <title>|<text>`):
1. Operator `Tank`, Settings, Memory, `New note`, title `Projects`, stay in the editor.
2. In a conversation with Tank send `memory note Projects|from the operator`.
3. Back in the editor type `mine` and Save: the editor shows `Another note is already called Projects.`; the note `Projects` still reads `from the operator`.
4. Select `Projects`, Rename; meanwhile send `memory note Projects|changed again`; submit the rename `Projects 2`: the form shows `This note changed on disk.` and the
   note shows `changed again` at once; submit again: the rename succeeds.

Stop only the test copy's own pid.

## User guide and changelog

219a:
- `docs/user/operators.md`, the paragraph at line 11 (`Under the row are its open conversations, then a collapsed **Done (n)** group.`) gets after it:
  `Opening a conversation from the **Done** group keeps the group open until you fold it again. You can reach **Dozer** with the Tab key and open it with Enter.`
- `docs/user/operators.md`, line 96 (`Mark a conversation **Done** ...`) gets after it: `Under **Dozer**, **Show all in Archive** lists only Dozer's chats.`
- The edits of B6.4 to B6.6 in `settings.md`, `local-models.md` and `schedules.md`.
- `CHANGELOG.md` under `## Unreleased`:
  `- Operators: reach Dozer with the keyboard, fold a Done group even while one of its conversations is open, and Dozer's Show all in Archive now lists only Dozer's chats.`

219b: Nothing visible to the user (P10).

## Files

219a owns `tests/operatorsPolish.test.ts`, `tests/archiveAssistantOnly.test.ts`. One-concern edits:
- `src/renderer/src/operators/OperatorsSection.tsx`: B1 (Dozer button), B2 (open state, effect), B3.1 (`onArchiveDozer`).
- `src/renderer/src/operators/model.ts`: `doneGroupOf` and `DoneGroup`.
- `src/renderer/src/operators/operators.css`: the `.op-dozer-name` rules.
- `src/renderer/src/archive/model.ts`: `ASSISTANT_ONLY_NOTE`, `SearchForm.assistantOnly`, `routeArchiveFilter`, `visibleHits`.
- `src/renderer/src/archive/ArchiveBrowser.tsx`: B3.3 to B3.5.
- `src/main/help/server.ts`, `tests/helpServer.test.ts`: B6.1. `OverviewProvider.tsx:207`, `ScheduledSection.tsx:188`: comments only.
- `docs/user/{operators,settings,local-models,schedules}.md`, `CHANGELOG.md`.

219b owns `tests/memoryNotesPolish.test.ts`. One-concern edits:
- `src/main/operators/memory/notes.ts`: `SaveInput.createOnly` and its refusal in `saveNote`.
- `src/main/operators/service.ts`: the `createOnly` check and pass-on in `noteSave`.
- `src/shared/contracts.ts`: `createOnly?: boolean` on the `noteSave` input (add-only).
- `src/renderer/src/operators/memory/NotesPart.tsx`: B4.4 and B5 (and `memory/model.ts` only in the fallback of T18 and T19).
- `tests/operatorsService.test.ts`: T17 appended.

Never in parallel with a slice that edits `OperatorsSection.tsx` or `NotesPart.tsx` (the queue's overlap check sees it). Slice 220 shares no file with this one.

## Done when

README rules, `STATUS.md` rows `219a` and `219b` done, the review by `dozer-reviewer` returned LAND for each part, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
