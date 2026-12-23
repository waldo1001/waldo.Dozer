---
slice: 231
title: Operators fold like spaces
depends: 210
owns.231: src/renderer/src/operators/OperatorsSection.tsx, src/renderer/src/operators/model.ts, src/renderer/src/operators/operators.css, tests/operatorsSpacesFold.test.ts
edits.231: src/renderer/src/nested/NestedRows.tsx, tests/operatorsSection.test.ts, tests/operatorsBuiltIn.test.ts, tests/remoteOperatorsAttached.test.ts, tests/remoteOperatorsSection.test.ts, docs/user/operators.md, CHANGELOG.md
---

# Slice 231: Operators fold like spaces

Queued, released. Depends on: 210 (done). Decisions: 103, 2345, 2361, slice 164 (Done check); 2477-2483 (P1-P7), amending spec 210 B5.3, B5.4 and B10.4. Owns: see
Files.

## Goal

Every row of the Operators section, the built-in `Dozer` and the user's own operators, works like a space in Spaces: its open conversations
always show, each with the Done check button of Spaces, and the caret on the row only shows or hides the Done history. So the user sees
Dozer and its open chats but no `Done (17)` row. Out of scope: the Chats section, the remote operator rows (`RemoteOperatorRows`, slice
215b), the section fold `Operators`, anything in the main process.

## Verified against the code (2026-12-23, ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Spec 210: the Dozer block "cannot be folded away" (2345); own operators fold their open conversations, remembered in `dozer.sidebar.operatorsFolded`; a separate `Done (n)` toggle under each | `docs/slices/210-operators-core.md:157-167`, `:221-222`; `OperatorsSection.tsx:105-230` | Amended by P1-P3. |
| A space head: caret `sp-expand` (`aria-expanded`, `aria-label` `Expand <name>`/`Collapse <name>`, disabled by `canExpand` when `historyCount === 0`); the open sessions always show through `NestedRows`; expanded adds `<div className="sp-done-label">Done (<n>)</div>`, the done rows and `Show all <n> in Archive` | `src/renderer/src/spaces/SpacesSection.tsx:89-99`, `:179-208`; `spaces/model.ts:102-104` | The operator blocks copy this markup. |
| Decision 103: collapsed by default, not remembered; a selected Done session expands its space once (`autoExpand` with `lastAuto`) | `DECISIONS.md:256`; `spaces/model.ts:119-125`; `SpacesSection.tsx:237`, `:309` | Same for operators (P2); `autoExpand` is reused with the block id as `path`. |
| `NestedRows` draws open rows with a sibling Done check (`sp-done-btn`, `Mark done`, disabled with `Only a session that is not working can be marked done` or `Marking done…`) when `onMarkDone` is given; row title is `s.title \|\| 'Untitled'` | `src/renderer/src/nested/NestedRows.tsx:20-23`, `:46-90` | Used for every operator's open rows; Dozer rows then show their own titles (P5). |
| The Done check runner of Spaces: `createDoneRunner` + `doneStatusMap` + `sessionDoneNote` (`Could not mark 1 session done: <error>`) shown as `<p className="sidebar-note sp-done-error" role="alert">` under the block | `SpacesSection.tsx:247-275`, `:187-191`; `spaces/sessionDone.ts:4-17`; `schedules/doneChecks.ts:40-71` | Same runner and note, keyed per operator block. |
| The Dozer name calls `onOpenDozer` (`openAssistant()`); an own operator's name toggles the fold; `onSettings(id)` selects `{ kind: 'operator', operatorId }` | `OperatorsSection.tsx:119`, `:174`, `:369` | Dozer keeps it (2345); an own operator's name calls `onSettings` (P6). |
| Dozer rows use `chatRowTitle`, which gives `Dozer` for every assistant chat | `src/renderer/src/chats/model.ts:77-79`; `OperatorsSection.tsx:127`, `:140` | Open and done Dozer rows show `s.title \|\| 'Untitled'` (P5). |
| The Dozer head has a 16px spacer instead of a caret | `OperatorsSection.tsx:115`; `operators.css:19-22` | Replaced by the caret; CSS rule removed. |
| `OperatorsSectionView` props are built by four test files | `grep -l dozerDoneOpen tests/` gives `operatorsSection`, `operatorsBuiltIn`, `remoteOperatorsAttached`, `remoteOperatorsSection` | Their render helpers move to the new props (one edit each). |
| No DOM in tests: `environment: 'node'` | `vitest.config.mts:18` | Click tests call the view function and the element props (test 10). |
| Operator ids are `randomUUID()` | `src/main/operators/service.ts:119` | The fixed id `dozer` never clashes. |

## Behaviour

1. `operators/model.ts`: `export const DOZER_BLOCK_ID = 'dozer'` (the id of the Dozer block in the expanded set; operator ids are UUIDs).
2. One rule per block, Dozer and own operators alike (P1). `OperatorsSectionView` takes `expanded: ReadonlySet<string>` (block ids) instead of
   `folded`, `doneOpen` and `dozerDoneOpen`, and `onToggleExpanded(id)` instead of `onToggleFold`, `onToggleDone` and `onToggleDozerDone`.
3. The head of a block gets the caret of a space: `<button className="sp-expand" aria-expanded={isExpanded} aria-label={isExpanded ?
   'Collapse <name>' : 'Expand <name>'} disabled={doneCount === 0} onClick={() => onToggleExpanded(id)}>` with `<span className="sp-caret"
   aria-hidden>` `▾` when expanded, else `▸`. `<name>` is `Dozer` for the built-in block. For Dozer it replaces the span `op-dozer-pad`.
4. Under the head, always (collapsed or not): `<NestedRows active={live} activeId={activeId} onMarkDone={(id) => onMarkDone(blockId, id)}
   busyIds={doneBusy} />` with `onSelectSession` = `onSelect`, `onSelectHistory` = `onSelectDone`, `onContextMenu` = `(e, s) => onRowMenu?.(e, s)`.
   Then the note `doneNotes.get(blockId)` when set, as `<p className="sidebar-note sp-done-error" role="alert">`.
5. Expanded and `doneCount > 0` (P3): `<div className="sp-done-label">Done (<doneCount>)</div>`, the done rows (markup of today's done rows,
   title `s.title || 'Untitled'`, history marker, date), and `Show all <doneCount> in Archive` when `doneCount > OPERATOR_DONE_LIMIT`, with
   `onArchiveDozer` for Dozer and `onArchive(entry)` for an operator. The button `sp-done-toggle` is gone from this section.
6. Not remembered, collapsed by default (P2): `OperatorsSection` holds `useState<AutoExpandState>({ expanded: new Set(), lastAuto: null })`
   and on `[activeId, entries, dozer]` runs `autoExpand(state, blocks, activeId)` from `spaces/model.ts` with
   `blocks = [{ path: DOZER_BLOCK_ID, done: dozer.done }, ...entries.map((e) => ({ path: e.operator.id, done: e.done }))]`. The caret toggles
   with `toggleExpanded(expanded, id)` from `spaces/model.ts`. `readFolded`, `changeFolded`, `toggleFold`, the `owner` memo and effect,
   `doneOpen` and `dozerDoneOpen` are removed from the section. `foldedKey`, `parseFolded` and `serializeFolded` stay in `model.ts` (their
   tests stay); the stored key is no longer read or written, and nothing removes it.
7. Done check (P1): the section creates one runner as `SpacesSection.tsx:247-275` does: `createDoneRunner` with
   `markDone: (id) => api.sessions.markDone(id)`, `isDone` over `doneStatusMap([...dozer.live, ...entries.flatMap((e) => e.live)], summaries)`,
   `doneBusy` from `onBusy`, `onResult: () => undefined`; `onMarkDone(blockId, sessionId)` runs `runner.run(sessionId, [sessionId])` and sets or
   clears `doneNotes[blockId]` with `sessionDoneNote(result)`.
8. Name click: Dozer keeps `onOpenDozer` (2345). An own operator's name calls `onSettings(operator.id)` (P6), so it opens the operator's screen
   and the head shows `selected` there, like a space.
9. Dozer rows show their own title (P5): `chatRowTitle` is no longer used in this section. `chatRowTitle` itself is unchanged (other callers).
10. `NestedRows.tsx` is used as is; no prop is added.
11. `operators.css`: the rule `.operators-section .op-dozer-pad` is removed. The `sp-session-row` and `sp-done-btn` styles come from
    `nested/nested.css` (imported by `NestedRows`). If the open rows under an operator do not line up with the done rows
    (`padding-left: 26px` on `.operators-section .sp-session`), add `.operators-section .sp-session-row > .sp-session { padding-left: 26px; }`
    and nothing else.
12. Unchanged: the header and its count, the badge (it shows collapsed and expanded), the warning `!`, the two `sp-act` buttons, the note
    `Dozer is your first operator. Press + to make your own.`, no Dozer block while `showsHost`, `RemoteOperatorRows`.

## Interfaces

```ts
// src/renderer/src/operators/model.ts
/** Slice 231 (P1): the id of the built-in Dozer block in the expanded set; operator ids are UUIDs. */
export const DOZER_BLOCK_ID = 'dozer'

// src/renderer/src/operators/OperatorsSection.tsx, OperatorsSectionViewProps
// removed: folded, doneOpen, dozerDoneOpen, onToggleFold, onToggleDone, onToggleDozerDone
expanded: ReadonlySet<string>
onToggleExpanded(id: string): void
onMarkDone(blockId: string, sessionId: string): void
doneBusy: ReadonlySet<string>
doneNotes: ReadonlyMap<string, string>
```

## Decisions

Follows 103 (Spaces sidebar), 2345 (the built-in operator; its name opens Dozer), 2361, and slice 164 (the Done check of a row).

- **P1** (decision 2477) Dozer and the user's own operators work like a space: open conversations always show, each with the Done check of Spaces; the caret
  only shows or hides the Done history. Amends 2345 / spec 210 B10.4 ("cannot be folded away") and spec 210 B5.3-B5.4. (waldo: "Make it the
  same behavior as spaces: always show open chats, collapse done, add a done button next to the sessions that are open"; "Dozer + own
  operators".)
- **P2** (decision 2478) Collapsed by default, not remembered; a selected Done conversation expands its block once, as decision 103. (waldo: "Exactly like
  Spaces".)
- **P3** (decision 2479) No separate `Done (n)` toggle: the caret opens the history, headed by the label `Done (n)`; the caret is disabled without Done
  conversations. (waldo: "Like Spaces".)
- **P4** (decision 2480) The Chats section is not changed. (waldo: "No, operators only".)
- **P5** (decision 2481) Dozer's rows show each chat's own title instead of `Dozer`. (waldo: "Own chat titles".)
- **P6** (decision 2482) A click on an own operator's name opens its screen; only the caret opens the Done history. Dozer's name keeps opening Dozer.
  (waldo: "Open its screen".)
- **P7** (decision 2483) The guide and changelog texts below. (waldo: "Guide + changelog".)

## Tests (Red first)

New file `tests/operatorsSpacesFold.test.ts`, with the mocks and render helper of `tests/operatorsBuiltIn.test.ts:1-60` moved to the new props
(`expanded: new Set()`, `onToggleExpanded`, `onMarkDone`, `doneBusy: new Set()`, `doneNotes: new Map()`), assistant chats in `/h/chat-cwd`:

1. Collapsed Dozer still shows its open chats: one live assistant chat titled `Fix the tunnel` and one done; output contains
   `aria-label="Expand Dozer"`, `▸`, `Fix the tunnel`, and not `Done (`.
2. Dozer open rows have the Done check: same setup; output contains `class="sp-done-btn"` and `aria-label="Mark done"`.
3. A working chat's check is disabled: live assistant chat with `status: 'running'`; output contains
   `aria-label="Only a session that is not working can be marked done"` and `disabled=""`.
4. A busy chat: `doneBusy: new Set(['a'])` for live chat `a`; output contains `aria-label="Marking done…"`.
5. Expanded Dozer shows the history: `expanded: new Set(['dozer'])` with one done chat titled `Old talk`; output contains
   `aria-label="Collapse Dozer"`, `class="sp-done-label">Done (1)<`, `Old talk`, and not `sp-done-toggle`.
6. Dozer rows no longer read `Dozer`: live chat titled `Fix the tunnel`; output does not contain `sp-session-title">Dozer<`.
7. No done chats disables the caret: only live chats; the Dozer `sp-expand` button carries `disabled=""`.
8. Own operator, same rules: operator `Tank` with one live and one done conversation, `expanded` empty: contains the live title and
   `aria-label="Expand Tank"`, not the done title; with `expanded: new Set(['o1'])` the done title and `Done (1)` show.
9. Note under the block: `doneNotes: new Map([['dozer', 'Could not mark 1 session done: boom']])`; output contains `role="alert"` and that text.
10. Clicks: call `OperatorsSectionView(props)` directly (its only hook `useShell` is mocked), walk `props.children` of the returned tree, call
    `onClick` of the element with `aria-label` `Expand Dozer`: the `onToggleExpanded` spy is called with `'dozer'`; of the `sp-name` element in
    the Dozer block: `onOpenDozer` called once; of the `sp-name` element in Tank's block: `onSettings` called with `'o1'` and `onToggleExpanded`
    not called again. Find the `NestedRows` element of the Dozer block and call its `onMarkDone('a')`: the `onMarkDone` spy gets `('dozer', 'a')`.
11. `DOZER_BLOCK_ID` with `autoExpand`: `autoExpand({ expanded: new Set(), lastAuto: null }, [{ path: 'dozer', done: [summary({ id: 'd' })] }],
    'd').expanded` has `'dozer'`; calling it again with the returned state and `'d'` returns the same object.

Existing tests: in `tests/operatorsSection.test.ts`, the case `live conversations show under the row; a folded operator hides them but keeps
the badge` becomes "a collapsed operator still shows its open conversations and keeps the badge", and `Done is folded by default ...` uses
`expanded` and `Done (n)` as a label; in `tests/operatorsBuiltIn.test.ts`, `its chats show under it with the row title Dozer ...` becomes "with
their own titles"; the render helpers of `tests/remoteOperatorsAttached.test.ts` and `tests/remoteOperatorsSection.test.ts` move to the new
props with no assertion change.

**Mutation:** in rule 4, render `NestedRows` only when the block is expanded. Test 1 must fail.

## Smoke

```
S=$(mktemp -d)
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 DOZER_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile `Test-Op` (fake SDK). The Operators section shows `Dozer` with a disabled caret `▸` (no Done chats yet).
2. Click the name `Dozer`, send a message; the chat shows under `Dozer` with its own title. Hover it: the Done check shows. Press it: the
   chat leaves the open rows; the caret is enabled and still `▸`; no `Done (1)` shows.
3. Open another Dozer chat and leave it open. Click the caret: `Done (1)` and the done chat show under the open chat. Click it again: hidden.
4. Restart with `SMOKE_RESTART=<pid>`: `Dozer` shows its open chat and the caret `▸` (not remembered).
5. Make operator `Tank` on `Test-Op`, start a conversation, mark it Done with the check: same behaviour. Click the name `Tank`: its screen
   opens and the row is highlighted.

No manual steps for waldo.

## User guide and changelog

`docs/user/operators.md`, line 11: the sentence "Under the row are its open conversations, then a collapsed **Done (n)** group." becomes
`Under the row are its open conversations, each with a check mark to mark it **Done**. The caret before the icon shows or hides its Done conversations.`

`docs/user/operators.md`, step 3 (line 62): "Click the name, or the caret, to fold or unfold its conversations." becomes
`Click the name to open its screen, or the caret to show or hide its Done conversations. **Dozer** works the same way, except that clicking its name opens Dozer.`

`CHANGELOG.md`, under `## Unreleased`:

```
- Operators work like spaces in the sidebar: open conversations always show, with a check mark to mark one Done, and the caret shows or hides the Done ones. Dozer too.
```

## Files

Owned: `src/renderer/src/operators/OperatorsSection.tsx`, `src/renderer/src/operators/model.ts` (`DOZER_BLOCK_ID`),
`src/renderer/src/operators/operators.css`, `tests/operatorsSpacesFold.test.ts`.

Edits: `src/renderer/src/nested/NestedRows.tsx` (none expected, rule 10; listed so the loop does not run a NestedRows slice beside it),
`tests/operatorsSection.test.ts`, `tests/operatorsBuiltIn.test.ts`, `tests/remoteOperatorsAttached.test.ts`, `tests/remoteOperatorsSection.test.ts`
(props and the named cases only), `docs/user/operators.md` (two sentences), `CHANGELOG.md` (one line), and the shared `docs/slices/STATUS.md`
row and `docs/DEVELOPMENT.md` dev log line.

## Done when

README rules, `STATUS.md` row `231` done, `npm test` and `npm run typecheck` green, the review by `dozer-reviewer` returns LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
