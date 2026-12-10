---
slice: 156
title: Done check marks and header icons
parts: 156a, 156b
depends:
notWith:
owns.156a: src/renderer/src/schedules/doneChecks.ts, tests/scheduledDoneChecks.test.ts
edits.156a: src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/schedules/schedules.css, src/renderer/src/icons/UiIcon.tsx, tests/uiIcon.test.ts, tests/schedulesSection.test.ts, docs/user/schedules.md
owns.156b: src/renderer/src/overview/HeaderIconButtons.tsx, tests/sessionHeaderIcons.test.ts
edits.156b: src/renderer/src/overview/SessionView.tsx, src/renderer/src/overview/overview.css, src/renderer/src/usage/UsagePanelButton.tsx, src/renderer/src/usage/usage.css, tests/usageSectionView.test.ts, docs/user/chats.md, docs/user/continue-on-another-account.md, docs/user/right-panel.md, docs/user/shortcuts.md, docs/user/assistant.md, docs/user/copilot.md, CHANGELOG.md
---

# Slice 156: Done check marks and header icons

`queued`, released by waldo 2026-12-10 (P1-P12 = decisions 1781-1792). Depends on: nothing open (slice 88 Scheduled section, slice 93 `UiIcon` and slice 33 `UsagePanelButton` are done). Decisions: 78, 99, 1003,
1024, 1029-1031, 1076-1088 stand; P1-P12 below add to them. Owns: see the frontmatter. Two parts, renderer only: 156a then 156b (156b uses the
icons 156a adds to `UiIcon`).

## Goal

waldo can clear finished scheduled runs straight from the sidebar: a check mark on a run marks it Done, a check mark on the schedule marks all its
finished runs Done. The session header's **Continue on another account…**, **Done** and **Panel** buttons become icons with their names as tooltips.

Out of scope: an automatic "mark runs done when they finish" setting per schedule (P4: a separate slice later); check marks on Spaces, Chats or
nested rows (P2); the handover button inside the out-of-usage banner (P5: keeps its words); any main-process, IPC or contract change.

## Verified against the code (2026-12-10, commit 42578a1)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| An open run row is a single `<button className="sp-session sch-run ...">` with click, right-click menu and status badge | `src/renderer/src/schedules/ScheduledSection.tsx:67-72` | A check cannot go inside it (no button in a button): wrap the row in a `div` holding two buttons |
| The schedule row is already a `div.sp-head.sch-row` with a caret button, a name button, the Paused pill and the `!` pill | `ScheduledSection.tsx:44-64` | The mark-all check is one more button at the end of this div |
| `ScheduledEntry.openRuns` = runs of the schedule with `status !== 'done'`, newest first | `src/renderer/src/schedules/model.ts:29` | Mark-all works on `openRuns` filtered to finished ones |
| `mark_done` is allowed from `idle`, `error`, `interrupted` only | `src/shared/sessionState.ts:39` | "Finished" = those three; `working` and `waiting` are not |
| The tabs and the header each keep the same set as a local `DONE_FROM` | `src/renderer/src/workspace/TabStrip.tsx:10`, `src/renderer/src/overview/SessionView.tsx:58` | 156a adds its own `DONE_FROM` in `doneChecks.ts`; the other two are left alone (no refactor in this slice) |
| The disabled reason text is `Only a session that is not working can be marked done` | `TabStrip.tsx:11`, `SessionView.tsx:285` | Same literal on a disabled run check |
| `api.sessions.markDone(id)` is the call the header uses; it throws while working or waiting | `SessionView.tsx:286`, `src/main/sessions/manager.ts:849-851` | The sidebar uses the same call; a throw becomes the failure note (P8) |
| The header Done title today: `Hide from the list; it stays in the archive` | `SessionView.tsx:285` | Becomes `Mark done (it stays in the archive)` (P9) |
| The handover button shows `handover.title` as tooltip; enabled it says `Copy this conversation to another account and continue there` / `Copy this chat ...` | `SessionView.tsx:277-281`, `src/renderer/src/handover/model.ts:6-10` | Enabled the header icon says `Continue on another account`; disabled it keeps `handover.title` (P9). `handoverButtonState` is not changed: the banner uses it too |
| The banner has its own handover button with the words | `SessionView.tsx:294-301` | Unchanged (P5) |
| `UsagePanelButton` renders the text `Panel`, the usage dot first, `aria-label` only when there is a dot | `src/renderer/src/usage/UsagePanelButton.tsx:28-39` | Text becomes the `panel` icon, the dot a corner badge, `aria-label` always equals `title` |
| Test 18 asserts the Panel title and the dot class | `tests/usageSectionView.test.ts:67-79` | Keeps passing; 156b adds assertions |
| `UiIcon` is a 16-unit viewBox, 14 px, stroke 1.3 line icon set with a fixed name union | `src/renderer/src/icons/UiIcon.tsx:3,42-48` | 156a adds `done`, `handover`, `panel` to `UiIconName` and `SHAPES` |
| `tests/uiIcon.test.ts` lists every name in `NAMES` | `tests/uiIcon.test.ts:7` | 156a adds the three names there |
| `.ov-button` is the header button style | `src/renderer/src/overview/overview.css:214-227` | 156b adds `.ov-icon-button` beside it |
| `.usage-dot` is an inline 7 px dot with `margin-right: 5px` | `src/renderer/src/usage/usage.css:17-19` | 156b positions it absolutely inside an icon button |
| The guide names these header buttons in bold | `grep -n "\*\*Done\*\*\|\*\*Panel\*\*\|Continue on another account" docs/user/*.md`: chats.md:17,20,27,49; continue-on-another-account.md:7,13,29,30,39; right-panel.md:17; shortcuts.md:48; assistant.md:23; copilot.md:26 | 156b updates each (P11); codex.md:39 says "Mark ... Done" without the button and stays |
| The Scheduled section paragraph of the guide | `docs/user/schedules.md:11` | 156a adds the check marks there |

## Behaviour

### 156a: check marks in the Scheduled section

1. **Icons.** `src/renderer/src/icons/UiIcon.tsx`: `UiIconName` gains `'done' | 'handover' | 'panel'`; `SHAPES` gains exactly these (picked from the mockup, P1):
   - `done` (D1, check in a circle): `<><circle cx="8" cy="8" r="6" /><path d="M5.3 8.2l1.9 1.9 3.6-3.8" /></>`
   - `handover` (H1, swap arrows): `<path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" />`
   - `panel` (P1, right column): `<><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M10 2.5v11" /></>`
2. **Model**, new `src/renderer/src/schedules/doneChecks.ts` (pure, no React):
   - `DONE_FROM`: `idle`, `error`, `interrupted`.
   - `canMarkDone(status)`: `DONE_FROM.has(status)`.
   - `finishedRunIds(openRuns)`: the ids of `openRuns` with `canMarkDone(status)`, in the given order.
   - `markAllLabel(n)`: `Mark 1 finished run done` for 1, else `Mark <n> finished runs done`.
   - `markRunsDone(ids, markDone)`: calls `markDone(id)` for each id **one after another** (not in parallel), keeps going after a failure, returns `{ failed, error }` with `failed` the number of throws and `error` the message of the first throw (`e instanceof Error ? e.message : String(e)`), `null` when none failed.
   - `failureNote(failed, error)`: `Could not mark 1 run done: <error>` for 1, else `Could not mark <n> runs done: <error>`.
3. **Run row.** Each open run renders as `<div className="sch-run-row{ selected}">` holding (a) the existing run button, unchanged (classes, click, right-click menu, badge, title) and (b) a check button `className="sch-done-btn"` with `<UiIcon name="done" />`:
   - finished (`canMarkDone`): enabled, `title` and `aria-label` = `Mark done`, click calls `onMarkDone(runId)`;
   - otherwise: `disabled`, `title` and `aria-label` = `Only a session that is not working can be marked done`.
   The `selected` class on the wrapper follows the same `s.id === activeId` test as the run button. Closed (done) runs get no check.
4. **Schedule row.** In `div.sch-row`, after the Paused and `!` pills, a button `className="sch-done-btn"` with `<UiIcon name="done" />` is rendered **only when** `finishedRunIds(openRuns).length > 0` (P7); `title` and `aria-label` = `markAllLabel(n)`; click calls `onMarkAllDone(scheduleId, ids)`. No confirm (P3). Runs that are working or waiting are left as they are.
5. **Visibility** (P6), in `schedules.css`: `.sch-done-btn` is `visibility: hidden` and becomes `visible` under `.sch-run-row:hover`, `.sch-run-row:focus-within`, `.sch-run-row.selected`, `.sch-row:hover`, `.sch-row:focus-within`, `.sch-row.selected`. The button keeps its space while hidden so titles do not jump. Size 20x20 px, no border, transparent background, `color: var(--muted)`; `:hover:not(:disabled)` gives `color: var(--text)` and `background: var(--hover)`; `:disabled` gives `opacity: 0.35` and `cursor: default`. `.sch-run-row` is `display: flex; align-items: center` and its run button `flex: 1; min-width: 0`.
6. **Failure note** (P8). The container `ScheduledSection` keeps `notes: ReadonlyMap<scheduleId, string>` in component state. A run check click runs `markRunsDone([id], api.sessions.markDone)`, a schedule check click `markRunsDone(ids, api.sessions.markDone)`. When `failed > 0` it sets the schedule's note to `failureNote(failed, error)`; when `failed === 0` it deletes that schedule's note. The view renders the note under the schedule's block, after its runs, as `<p className="sidebar-note sch-done-error" role="alert">`. Not remembered: a window reload clears it.
7. **Props.** `ScheduledSectionViewProps` gains `onMarkDone?(scheduleId: string, sessionId: string): void`, `onMarkAllDone?(scheduleId: string, sessionIds: string[]): void` and `notes?: ReadonlyMap<string, string>`. Without the handlers the buttons still render (the tests render without them).
8. A successful Done removes the run from the list through the existing summary updates (`scheduledOf`, `model.ts:29`); nothing extra is refreshed by hand. A selected run that turns Done behaves exactly as after the header's Done.

### 156b: header icons

9. New `src/renderer/src/overview/HeaderIconButtons.tsx`:
   - `HandoverIconButton({ enabled, reason, onClick })`: `<button className="ov-button ov-icon-button">` with `<UiIcon name="handover" />`, `disabled={!enabled}`, `title` and `aria-label` = `Continue on another account` when enabled, else `reason`.
   - `DoneIconButton({ canDone, offline, onClick })`: same classes, `<UiIcon name="done" />`, `disabled={!canDone || offline !== null}`, `title` and `aria-label` = `offline ?? (canDone ? 'Mark done (it stays in the archive)' : 'Only a session that is not working can be marked done')`.
10. `SessionView.tsx` header (lines 277-292): the handover button becomes `<HandoverIconButton enabled={handover.enabled} reason={handover.title} onClick={() => setHandoverOpen(true)} />` (still only when `showHandover`), the Done button `<DoneIconButton canDone={canDone} offline={offline} onClick={() => void api.sessions.markDone(id).catch(report)} />`. Order stays: handover, Done, Panel. The banner's handover button (lines 297-301) is not touched (P5).
11. `UsagePanelButton.tsx`: class `ov-button ov-icon-button`; content is the dot (when any) then `<UiIcon name="panel" />`, no text; `aria-label` = the same string as `title` in both cases (with dot: `<dot.title>. Show or hide the panel (⌘\)`, without: `Show or hide the panel (⌘\)`, the shortcut text from `shortcutLabel`). `aria-pressed` unchanged.
12. CSS: `overview.css` gains `.ov-icon-button { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 28px; padding: 0; }`; `usage.css` gains `.ov-icon-button .usage-dot { position: absolute; top: 3px; right: 3px; width: 6px; height: 6px; margin: 0; }`. `overview.css` also gains `.ov-button[aria-pressed='true'] { background: var(--o-surface-2); }`: no pressed style exists today (`grep -n aria-pressed src/renderer/src/overview/overview.css src/renderer/src/styles.css` finds none), and the icon alone needs it to show the panel is open.

## Interfaces

```ts
// src/renderer/src/icons/UiIcon.tsx (156a)
export type UiIconName = 'unhide' | 'remove' | 'trash' | 'back' | 'open' | 'reveal' | 'source' | 'refresh' | 'vscode' | 'edit' | 'done' | 'handover' | 'panel'

// src/renderer/src/schedules/doneChecks.ts (156a)
import type { SessionStatus, SessionSummary } from '../../../shared/contracts'
export const DONE_FROM: ReadonlySet<SessionStatus>
export function canMarkDone(status: SessionStatus): boolean
export function finishedRunIds(openRuns: readonly Pick<SessionSummary, 'id' | 'status'>[]): string[]
export function markAllLabel(n: number): string
export function markRunsDone(ids: readonly string[], markDone: (id: string) => Promise<void>): Promise<{ failed: number; error: string | null }>
export function failureNote(failed: number, error: string): string

// src/renderer/src/overview/HeaderIconButtons.tsx (156b)
export function HandoverIconButton(props: { enabled: boolean; reason: string; onClick: () => void }): React.JSX.Element
export function DoneIconButton(props: { canDone: boolean; offline: string | null; onClick: () => void }): React.JSX.Element
```

(`SessionStatus` is exported from `src/shared/contracts.ts:194`.)

## Decisions

Followed: 78 (Done hides, never deletes), 99 (tab × marks Done), 1003/1029/1031 (Scheduled section shows open runs, caret shows closed ones),
1024 (Reopen brings a run back), 1076-1088 (icon buttons: `UiIcon`, tooltip = aria-label, disabled shows its reason, confirm buttons stay words).

Asked of waldo on 2026-12-10, from a mockup of the candidates in the session's Browser tab:

- **P1** Icons: handover = H1 swap arrows; Done = D1 check in a circle, the same shape on the header, on run rows and on the schedule row; Panel = P1 window with a right column.
- **P2** Row scope: Scheduled runs only. Spaces rows (they have the tab ×), Chats and nested rows stay as they are.
- **P3** The schedule check marks every open run that is idle, error or interrupted Done, unread ones included, without a confirm; working and waiting runs stay.
- **P4** Auto-done per schedule ("mark runs done when they finish without needing me"): a separate slice later, not here.
- **P5** The handover button in the out-of-usage banner keeps its words.
- **P6** The check marks show on hover, on keyboard focus inside the row and on the selected row; a disabled run check shows only then too.
- **P7** The schedule check is not shown when the schedule has no finished open run.
- **P8** A failed Done from the sidebar shows a muted note under the schedule: `Could not mark <n> run(s) done: <error>`, cleared by the next successful click or a reload.
- **P9** Tooltips and aria-labels: run check `Mark done`; schedule check `Mark 1 finished run done` / `Mark <n> finished runs done`; header Done `Mark done (it stays in the archive)`; header handover `Continue on another account`; Panel keeps `Show or hide the panel (⌘\)`; disabled buttons keep their current reason texts.
- **P10** Two parts: 156a (icons in `UiIcon` and the sidebar checks), then 156b (header icons).
- **P11** Guide: keep the bold button names (they are the tooltips) and name the shape at the first mention per page.
- **P12** The one changelog line below is written by 156b, the last part.

## Tests (Red first)

### 156a

- `tests/uiIcon.test.ts`: `NAMES` gains `'done', 'handover', 'panel'`; the existing `it.each` asserts each renders `class="ui-icon"`, `aria-hidden="true"`, `width="14"` (`<path` is in all three).
- `tests/scheduledDoneChecks.test.ts`: `finishedRunIds([{id:'a',status:'idle'},{id:'b',status:'working'},{id:'c',status:'error'},{id:'d',status:'waiting'},{id:'e',status:'interrupted'}])` equals `['a','c','e']`.
- `tests/scheduledDoneChecks.test.ts`: `markAllLabel(1)` is `Mark 1 finished run done`; `markAllLabel(6)` is `Mark 6 finished runs done`.
- `tests/scheduledDoneChecks.test.ts`: `markRunsDone(['a','b','c'], fn)` with `fn` throwing `new Error('busy')` for `'b'` calls `fn` for all three in order (recorded calls `['a','b','c']`) and returns `{ failed: 1, error: 'busy' }`.
- `tests/scheduledDoneChecks.test.ts`: `markRunsDone` with a `fn` whose promise for `'a'` resolves only after a tick: the call for `'b'` is recorded after `'a'` resolved (sequential).
- `tests/scheduledDoneChecks.test.ts`: `markRunsDone(['a'], ok)` returns `{ failed: 0, error: null }`; `failureNote(1,'x')` is `Could not mark 1 run done: x`, `failureNote(2,'x')` is `Could not mark 2 runs done: x`.
- `tests/schedulesSection.test.ts`: one idle run under schedule `a`: the markup has `class="sch-run-row"`, the run button still has `sp-session sch-run`, and a `sch-done-btn` button with `aria-label="Mark done"` and no `disabled`.
- `tests/schedulesSection.test.ts`: a working run: its `sch-done-btn` has `disabled` and `aria-label="Only a session that is not working can be marked done"`.
- `tests/schedulesSection.test.ts`: the selected run (`activeId` = its id) has `class="sch-run-row selected"`.
- `tests/schedulesSection.test.ts`: schedule with runs idle, error, working: the `sch-row` holds a button `aria-label="Mark 2 finished runs done"`.
- `tests/schedulesSection.test.ts`: schedule with only a working run, and a schedule with no runs: no `Mark ` aria-label inside their `sch-row`.
- `tests/schedulesSection.test.ts`: closed runs shown (`doneOpen` has the schedule): the `sch-done-run` rows contain no `sch-done-btn`.
- `tests/schedulesSection.test.ts`: `notes` = `new Map([['a','Could not mark 1 run done: busy']])`: the markup has `role="alert"` with that text under schedule `a`.
- `tests/scheduledDoneChecks.test.ts`: `schedules.css` (read as text) contains `visibility: hidden` for `.sch-done-btn` and the selectors `.sch-run-row:hover .sch-done-btn`, `.sch-run-row:focus-within .sch-done-btn`, `.sch-run-row.selected .sch-done-btn`, `.sch-row:hover .sch-done-btn`.

**Mutation (156a):** add `'waiting'` to `DONE_FROM` in `doneChecks.ts`. The `finishedRunIds` test (expects `['a','c','e']`) must fail.

### 156b

- `tests/sessionHeaderIcons.test.ts`: `HandoverIconButton({enabled:true, reason:'x'})` renders `class="ov-button ov-icon-button"`, `aria-label="Continue on another account"`, `title="Continue on another account"`, the `ui-icon` svg and no text node `Continue`.
- `tests/sessionHeaderIcons.test.ts`: `HandoverIconButton({enabled:false, reason:'Stop the session first'})` has `disabled` and `aria-label="Stop the session first"`.
- `tests/sessionHeaderIcons.test.ts`: `DoneIconButton({canDone:true, offline:null})`: `aria-label="Mark done (it stays in the archive)"`, not disabled, no text `Done`.
- `tests/sessionHeaderIcons.test.ts`: `DoneIconButton({canDone:false, offline:null})`: `disabled`, `aria-label="Only a session that is not working can be marked done"`.
- `tests/sessionHeaderIcons.test.ts`: `DoneIconButton({canDone:true, offline:'Offline: remote host'})`: `disabled`, `aria-label="Offline: remote host"`.
- `tests/sessionHeaderIcons.test.ts`: `SessionView.tsx` (read as text) still contains `Continue on another account…` exactly once (the banner) and uses `<HandoverIconButton` and `<DoneIconButton`.
- `tests/usageSectionView.test.ts` test 18 gains: both renders contain `ov-icon-button` and `class="ui-icon"`, contain no text `Panel</`, and `aria-label` equals the `title` (`aria-label="Show or hide the panel (⌘\)"` when shown; `aria-label="Fable 78%` prefix with the dot).

**Mutation (156b):** in `DoneIconButton` drop the `aria-label` attribute. The `DoneIconButton({canDone:true ...})` test must fail.

## Smoke

After 156a and again after 156b, on a test copy with the fake SDK (the schedule steps from slice 88's smoke):

```
S=$(mktemp -d)
CLAUNES_HOME=$S/home CLAUNES_FAKE_SDK=1 CLAUNES_TEST_COPY=1 scripts/smoke.sh   # --user-data-dir in $S, TEST COPY banner
```

1. Create profile `Test-Done` (fake SDK account), start a session in `$S/proj`, send `schedule Two|*/30 * * * *|report news|Found it`, Allow. Click `Run now` on `Two` three times (wait for each run to finish): three bold runs under `Two` in Scheduled.
2. No check marks are visible until the mouse is over a row. Hover the second run: a check in a circle appears at its right; its tooltip is `Mark done`. Click it: that run leaves the list, the other two stay; the selected session did not change.
3. Hover `Two`: its check's tooltip is `Mark 2 finished runs done`. Click it: both runs leave; open the caret: all three are under the closed runs. Hover `Two` again: no check.
4. Tab with the keyboard to a run row: its check shows while the row has focus.
5. (156b) Open any session: the header shows three icon buttons (swap arrows, check in circle, window with right column), no words; hover each: `Continue on another account` (or its block reason), `Mark done (it stays in the archive)`, `Show or hide the panel (⌘\)`. Click the panel icon: the panel opens and the button looks pressed.

Stop only the test copy's own pid. Never touch the running app, `~/.claude` or `/Applications`.

**Manual steps for waldo:** none required. Optional: on his real app after release, check the amber usage dot on the Panel icon from 70 % (needs a real account near its limit).

## User guide and changelog

- **156a**, `docs/user/schedules.md`, after the paragraph at line 11 (the Scheduled section): `Hover a run to see a check mark at its right: click it to mark that run **Done**. Hover the schedule's name to mark all its finished runs **Done** at once with the check mark there. A run that is still working cannot be marked done. A Done run goes to the closed runs under the caret; **Reopen** brings it back.`
- **156b**, per P11, the first mention per page names the shape, the bold name stays:
  - `chats.md:17` `Press **Done** (the check mark in the header) when ...`; `chats.md:20` `press **Continue on another account** (the two arrows in its header)`; lines 27 and 49 drop the `…` only.
  - `continue-on-another-account.md:7` `... and the header offers **Continue on another account** (the two arrows).`; line 13 `in the header of the session (the two arrows) or in the banner`; line 29 `with a dot on the **Panel** button (the window icon at the right of the header) from 70 %`; line 30 keeps `**Continue on another account…**` (it is the banner button); line 39 `press **Continue on another account** (the two arrows)`.
  - `right-panel.md:17` `Press the **Panel** button in the session header (the window with a right column), or ...`.
  - `shortcuts.md:48` `... the **Split** button and the **Panel** button (the window icon) instead.`
  - `assistant.md:23` `press **Done** (the check mark in the header)`.
  - `copilot.md:26` `**Continue on another account** (the two arrows)`.
- **156b**, `CHANGELOG.md` under `## Unreleased` (P12), exactly:
  `- The session header's Continue on another account, Done and Panel buttons are now icons; hover for their names. In the Scheduled section, hover a run and click its check mark to mark it Done, or the check mark on the schedule to mark all its finished runs Done.`

## Files

- 156a owns `src/renderer/src/schedules/doneChecks.ts`, `tests/scheduledDoneChecks.test.ts`; edits `ScheduledSection.tsx` (view rows, container state and handlers), `schedules.css` (append), `UiIcon.tsx` (three names and shapes), `tests/uiIcon.test.ts` (`NAMES`), `tests/schedulesSection.test.ts` (new cases), `docs/user/schedules.md`.
- 156b owns `src/renderer/src/overview/HeaderIconButtons.tsx`, `tests/sessionHeaderIcons.test.ts`; edits `SessionView.tsx` (header lines 277-289 only), `overview.css` (append `.ov-icon-button`), `UsagePanelButton.tsx`, `usage.css` (append), `tests/usageSectionView.test.ts` (test 18), the six guide pages above, `CHANGELOG.md` (one line).
- Shared: one row per part in `docs/slices/STATUS.md`, one row in `docs/slices/README.md`. No contract, IPC or main change.

## Done when

The README rules hold, `npm test`, `npm run typecheck` and `npm run build` pass, both mutations were seen to fail their test, the smoke steps were
seen on a test copy, the `STATUS.md` row says done, `claunes-reviewer` returned LAND, then land. 156b starts only after 156a landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
