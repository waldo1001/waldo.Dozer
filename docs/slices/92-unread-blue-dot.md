---
slice: 92
title: Blue dot for unread finished sessions
parts: 92
owns.92: tests/unreadBadge.test.ts
edits.92: src/renderer/src/overview/sessionTree.ts, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/nested/NestedRows.tsx, src/renderer/src/schedules/ScheduledSection.tsx, src/renderer/src/workspace/TabStrip.tsx, src/renderer/src/overview/NeedsMe.tsx, src/renderer/src/overview/QuickSwitcher.tsx, src/renderer/src/overview/SessionView.tsx, tests/overviewTree.test.ts
---

# Slice 92: Blue dot for unread finished sessions

`queued`, released by waldo 2026-11-20 (decisions 1070-1075). Depends on: nothing open (the touched files belong to done slices 08, 21, 45, 62, 88). Decisions: 20, 24, 78; 1070-1075 (P1-P6 below, in order).
Owns: `tests/unreadBadge.test.ts`. Renderer only.

## Goal

A session whose turn finished while you were not looking (status `idle`, `unread` true) shows a blue dot 🔵 instead of the white ⚪,
everywhere the status dot is drawn, so finished-but-unread work stands out from idle work you already read. The row tooltip says
`(unread)` in Chats and Scheduled rows, as Spaces rows already do. Out of scope: any other status colour, the Dock badge, an
accessible name for the dot, the Done group rows (they show no dot), any main-process change.

## Verified against the code (2026-11-20, 03e5dab)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The dot is an emoji from a fixed map on status only: `{ working: '🟢', waiting: '🟠', idle: '⚪', error: '🔴', interrupted: '⏸', done: '✅' }` | `src/renderer/src/overview/sessionTree.ts:14-18` | The one place to change; it never sees `unread`. |
| `SessionSummary.unread: boolean` exists | `src/shared/contracts.ts:208` | No contract change. |
| `unread` is set to true only when a turn ends with success, which also moves the status to `idle` | `src/main/sessions/manager.ts:2046-2063` | Idle + unread is the "finished, unread" state. A later status change (working, error) keeps the flag until read, so the rule must check both. |
| Opening a session clears unread | `src/renderer/src/overview/SessionView.tsx:95-98` (`api.sessions.markRead`) | The session header will rarely show 🔵; no special case needed. |
| `statusBadge(` is called in 7 renderer places | `grep -rn "statusBadge(" src/renderer/src`: `ChatsSection.tsx:54`, `nested/NestedRows.tsx:37`, `schedules/ScheduledSection.tsx:68`, `workspace/TabStrip.tsx:101`, `overview/NeedsMe.tsx:67`, `overview/QuickSwitcher.tsx:73`, `overview/SessionView.tsx:172` | Every call passes the summary's `unread`. |
| The existing badge test checks the map | `tests/overviewTree.test.ts:48-50` | Its expectation stays true for `unread` false; it gets the extra argument. |
| Tooltips today: Spaces rows `${s.status}${s.unread ? ' (unread)' : ''}` | `src/renderer/src/nested/NestedRows.tsx:30` | The form to reuse (P3). |
| Chats rows: `${s.status} · ${chatAccountLabel(s, accounts)}`, also used for Done rows | `src/renderer/src/chats/ChatsSection.tsx:39, 53, 69` | Gets `(unread)` after the status. |
| Scheduled open runs: `title={`${s.status}`}` | `src/renderer/src/schedules/ScheduledSection.tsx:67` | Gets `(unread)`. Done runs keep `s.runSummary ?? s.title` (line 74). |
| Tabs: `title={title}` (session title only) | `src/renderer/src/workspace/TabStrip.tsx:94` | Unchanged (P3). |
| Done rows in Chats and Scheduled render no badge | `ChatsSection.tsx:66-70`, `ScheduledSection.tsx:73-76` | Nothing to do for Done. |
| Renderer components are tested with `renderToStaticMarkup` and the `summary()` helper | `tests/schedulesSection.test.ts:1-14`, `tests/nestedTreeView.test.ts:1-20`, `tests/overviewHelpers.ts:3` | The new test follows that pattern. |
| No open slice (28b, 89, 90a, 90b, 91a, 91b) owns or edits any of these files | frontmatter of `docs/slices/{28,89,90,91}-*.md` | Can run beside any of them. |

## Behaviour

1. **The dot** (`sessionTree.ts`, `statusBadge(status, unread)`): when `status === 'idle'` and `unread === true`, return `'🔵'`
   (U+1F535). Every other combination returns the existing map value unchanged; in particular `working`, `waiting`, `error`,
   `interrupted` and `done` ignore `unread` (P2).
2. **Where** (P1): all 7 call sites pass the summary's `unread`: `statusBadge(s.status, s.unread)` (in `SessionView.tsx`:
   `statusBadge(summary.status, summary.unread)`).
3. **Tooltip text** (`sessionTree.ts`, new `statusTitle(s)`): returns `` `${s.status}${s.unread ? ' (unread)' : ''}` ``, for any
   status (the existing Spaces wording, P3).
   - `NestedRows.tsx:30`: `title={statusTitle(s)}` (same output as today).
   - `ChatsSection.tsx:39`: `` `${statusTitle(s)} · ${chatAccountLabel(s, accounts)}` ``, e.g. `idle (unread) · Test-Acc`.
   - `ScheduledSection.tsx:67`: `title={statusTitle(s)}`, e.g. `idle (unread)`.
   - `TabStrip.tsx`, `NeedsMe.tsx`, `QuickSwitcher.tsx`, `SessionView.tsx`: no tooltip change.
4. **Unchanged**: the bold `.unread` title class (P4), the Dock badge (decision 24), Needs me contents and order (decision 20), the
   `.tr-badge` / `.nm-badge` CSS, no `aria-label` (P5).

## Interfaces

```ts
// src/renderer/src/overview/sessionTree.ts
export function statusBadge(status: SessionStatus, unread = false): string
export function statusTitle(s: Pick<SessionSummary, 'status' | 'unread'>): string
```

`unread` defaults to `false` so a missed call site still compiles and keeps today's look; rule 2 still requires every call site to
pass it, and the test of rule 2 checks the rendered rows.

## Decisions

Follows 20 (Needs me), 24 (Dock badge: waiting only), 78 (Done group). Choices by waldo (2026-11-20), numbered at release:

- **P1** Where: everywhere `statusBadge` draws the dot (all 7 call sites). waldo: "Everywhere".
- **P2** Which state: only `idle` + unread becomes 🔵; `error` stays 🔴, `interrupted` ⏸, `working` 🟢, `waiting` 🟠, `done` ✅ even
  when unread. waldo, in chat before the spec ("Blue is ok").
- **P3** Tooltip: `(unread)` after the status in Chats and Scheduled rows, using the existing Spaces wording; tabs keep the title only.
  waldo: "Add (unread) everywhere".
- **P4** The bold title stays, so unread never depends on colour alone. waldo, in chat.
- **P5** No accessible name for the dot in this slice. waldo: "Leave out".
- **P6** Colour: blue 🔵. waldo: "Blue is ok".

## Tests (Red first)

`tests/overviewTree.test.ts` (edit):
- existing line 50: unchanged expectation, now also asserts `statusBadge('idle', false) === '⚪'` and `statusBadge('idle') === '⚪'`.

`tests/unreadBadge.test.ts` (new):
- `statusBadge('idle', true)` returns `'🔵'`.
- `['working','waiting','error','interrupted','done'].map(s => statusBadge(s, true))` equals `['🟢','🟠','🔴','⏸','✅']`.
- `statusTitle(summary({ status: 'idle', unread: true }))` is `'idle (unread)'`; with `unread: false` it is `'idle'`; with `status: 'error', unread: true` it is `'error (unread)'`.
- `renderToStaticMarkup(NestedRows)` with `summary({ id: 'A', status: 'idle', unread: true })` and `summary({ id: 'B', status: 'idle', unread: false })`: the markup holds `🔵` once and `⚪` once, and `title="idle (unread)"`.
- `renderToStaticMarkup(ScheduledSectionView)` (setup as `tests/schedulesSection.test.ts:5-14`) with one open run `summary({ status: 'idle', unread: true, scheduleId: <the schedule> })`: the markup holds `🔵` and `title="idle (unread)"`.
- `renderToStaticMarkup(NeedsMe)` or its view component with one `summary({ status: 'idle', unread: true })`: the markup holds `🔵` (mock `api` and the shell as the schedules tests do; if `NeedsMe` cannot render without its hooks, assert through `QuickSwitcher` instead and say so in the report).

**Mutation**: in `statusBadge`, drop the `status === 'idle'` check (return 🔵 for any unread). The test
"`['working','waiting','error','interrupted','done'].map(s => statusBadge(s, true))`" must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with
`scripts/build-app-copy.sh --adhoc` and `export SMOKE_APP=<bundle it prints>`; never touch the running app.

```sh
SCRATCH=$(mktemp -d); mkdir -p "$SCRATCH/alpha"
CLAUNES_HOME="$SCRATCH" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9392   # TEST COPY banner; "app left running, pid N"
E() { node scripts/eval-window.mjs 9392 "$1"; }
W='new Promise(r => setTimeout(r, 1500))'
E "window.claunes.accounts.create({label:'Test-Dot-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Dot', color:'#336699', icon:'D', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$SCRATCH/alpha'}).then(s => (window.__a = s.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$SCRATCH/alpha'}).then(s => (window.__b = s.id))"
# Select session B in the sidebar (click its row), so A is not open, then:
E "window.claunes.sessions.send(window.__a, 'hello')"
E "$W.then(() => [...document.querySelectorAll('.sp-session')].map(b => [b.querySelector('.tr-badge')?.textContent, b.title]))"
#   S1: A's row is ["🔵","idle (unread)"], B's row is ["⚪","idle"]
E "[...document.querySelectorAll('.ws-tab .tr-badge')].map(e => e.textContent)"
#   S2: one "🔵" and one "⚪"
# Click A's row, then:
E "$W.then(() => [...document.querySelectorAll('.sp-session')].map(b => b.querySelector('.tr-badge')?.textContent))"
#   S3: no "🔵" left (A is read)
```

Then stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build):

- **M1** Let a session finish while another one is open: its row and tab show 🔵 with a bold title; opening it turns the dot ⚪.

## Files

- Owned: `tests/unreadBadge.test.ts`.
- Edits (one concern each): `src/renderer/src/overview/sessionTree.ts` (`statusBadge` gets `unread`, new `statusTitle`); the 7 call
  sites pass `unread` (`ChatsSection.tsx`, `NestedRows.tsx`, `ScheduledSection.tsx`, `TabStrip.tsx`, `NeedsMe.tsx`, `QuickSwitcher.tsx`,
  `SessionView.tsx`); tooltips in `ChatsSection.tsx`, `NestedRows.tsx`, `ScheduledSection.tsx` use `statusTitle`; `tests/overviewTree.test.ts`
  (rule 1 for `unread` false).
- Shared: the `STATUS.md` row; `DECISIONS.md` gets P1-P6 at release.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the mutation was run and caught; the smoke above gives the expected output; `STATUS.md`
row set; `claunes-reviewer` returns LAND; landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
