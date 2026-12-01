---
slice: 131
title: Fold the Remote section
depends: 128b
owns.131: tests/remoteSectionFold.test.ts
edits.131: src/renderer/src/shell/sidebarSections.ts, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remoteSectionModel.ts, src/renderer/src/remote/remote.css, tests/sidebarSections.test.ts
---

# Slice 131: Fold the Remote section

`queued`. Depends on: 128b (done). Decisions: 92, 1491, 1496, 1498, 1528-1531. Owns: `tests/remoteSectionFold.test.ts`. Renderer only.

## Goal

The Remote section in the sidebar gets the same caret and fold as Chats, Scheduled and Spaces: a click on `Remote` folds it to its
header, the fold is remembered across restarts, and the header shows how many sessions are open on the other Macs. Out of scope:
folding a single host group (`MacMini1`), unfolding on open, any change to Needs me, notifications or the remote connections.

## Verified against the code (2026-12-01, commit 1047b18)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The Remote header is a plain `<span className="remote-heading">`, no button | `src/renderer/src/remote/RemoteSection.tsx:16-19` | Replace it with `SectionToggle` |
| The rows sit in `<div id="section-remote">` already | `RemoteSection.tsx:20` | `SectionToggle`'s `aria-controls="section-remote"` matches without a rename |
| `SectionToggle({ id, label, count })` draws caret, label and count pill, toggles via `useShell().toggleSection` | `src/renderer/src/shell/Sidebar.tsx:25-41` | Reused as is; no edit to `Sidebar.tsx` |
| The pill shows only for a finite count > 0, tooltip and aria-label `<n> open`; with a `count` prop the button stretches | `Sidebar.tsx:29,34-37`; slice 110, `tests/sidebarCountRight.test.ts` T1-T2 | Pass a number always, so the header lays out like Scheduled |
| Section ids are `'chats' \| 'spaces' \| 'scheduled'`; `parseCollapsed` keeps only ids in `SIDEBAR_SECTIONS` | `src/renderer/src/shell/sidebarSections.ts:3-4,17` | Add `'remote'`, else a stored fold is dropped at the next start |
| The fold is stored in `localStorage` `claunes.sidebar.collapsed`, default all expanded | `sidebarSections.ts:5`; `ShellProvider.tsx:43,66,112`; decision 92 (P2) | Remembering needs no new code beyond the id |
| Scheduled pattern: `SectionToggle` then `<span className="section-icon-slot" aria-hidden="true" />`, body skipped when `collapsedSections.has(id)` | `src/renderer/src/schedules/ScheduledSection.tsx:31-39` | Same shape for Remote |
| `RemoteOpenGroup` = `{ hostId, name, state: 'connecting'\|'open'\|'unreachable', sessions, more }`; `more` counts rows cut after 20 | `src/shared/remote.ts:60-66`; `remoteSectionModel.ts:27`; decision 1498 | The count is `sessions.length + more` |
| The hook `useRemoteOpen` stays mounted while the section renders nothing, so notification clicks keep working | `RemoteSection.tsx:6-13` | Folding must keep the hook call before any early return |
| `.remote-heading` has `flex: 1; min-width: 0; padding-left: 14px` and is used only in `RemoteSection.tsx` | `src/renderer/src/remote/remote.css:143-147`; `grep -rn remote-heading src tests` | Delete the rule with the span |
| The round-trip test loops over `mask < 8` (3 sections) | `tests/sidebarSections.test.ts` ("round-trips all 8 subsets") | Becomes 16 subsets for 4 sections |
| `sidebarSections.ts` was owned by slice 23 (done) | `docs/slices/README.md` row 23 | Edited here, listed under `edits` |

## Behaviour

1. **Section id** (`sidebarSections.ts`): `SidebarSectionId` becomes `'chats' | 'spaces' | 'scheduled' | 'remote'`;
   `SIDEBAR_SECTIONS` becomes `['chats', 'spaces', 'scheduled', 'remote']` (appended last, so stored values keep their order).
2. **Header** (`RemoteSection.tsx`, function `RemoteSection`): the `section-head` div holds
   `<SectionToggle id="remote" label={REMOTE_HEADING} count={remoteOpenCount(groups)} />` then the existing
   `<span className="section-icon-slot" aria-hidden="true" />`. The `<span className="remote-heading">` is removed.
3. **Fold**: `const { collapsedSections } = useShell()` is called at the top, beside `useRemoteOpen()`, before the
   `remoteSectionVisible` early return. When `collapsedSections.has('remote')` the `<div id="section-remote">` and everything in it is
   not rendered; the `<nav>` and its header stay. Default: expanded.
4. **Count** (`remoteSectionModel.ts`, new `remoteOpenCount`): the sum over all groups of `sessions.length + more`. A group in state
   `connecting` or `unreachable` adds `sessions.length + more` as well (both are 0 there today, no special case). The `This Mac`
   group while attached (decision 1495) counts like any group. `0` shows no pill (existing `SectionToggle` rule).
5. **Remembered** (P1): through the existing `claunes.sidebar.collapsed` key; nothing new in `ShellProvider.tsx`.
6. **No unfold** (P4): opening a remote session from Needs me, the quick switcher or a notification does not change the fold. The
   selected row is then hidden until waldo unfolds; the session itself opens inline as today.
7. **Visibility** unchanged: with no group the whole section still renders nothing (decision 1496), folded or not.
8. **CSS** (`remote.css`): delete the `.remote-heading` rule. Nothing else; `.section-toggle` styles come from `styles.css`.

## Interfaces

```ts
// src/renderer/src/shell/sidebarSections.ts
export type SidebarSectionId = 'chats' | 'spaces' | 'scheduled' | 'remote'
export const SIDEBAR_SECTIONS: readonly SidebarSectionId[] = ['chats', 'spaces', 'scheduled', 'remote']

// src/renderer/src/remote/remoteSectionModel.ts
/** Slice 131 (P2): the pill on the Remote header, every open session listed or cut, over all groups. */
export function remoteOpenCount(groups: readonly RemoteOpenGroup[]): number
```

## Decisions

Follows 92 (fold remembered in `claunes.sidebar.collapsed`, default expanded), 1491, 1495, 1496 (section wording and visibility),
1498 (`more`). New, asked of waldo on 2026-12-01 (released as decisions 1528-1531):

- **P1** (decision 1528) The Remote fold is remembered across restarts, like Chats, Scheduled and Spaces (same key). waldo: as recommended.
- **P2** (decision 1529) The header shows a count pill: the total of open sessions over all host groups, rows cut at 20 included (`sessions.length + more`). waldo: as recommended.
- **P3** (decision 1530) Only the whole section folds; host groups are not foldable on their own. waldo: as recommended.
- **P4** (decision 1531) A folded Remote section stays folded when a remote session is opened from Needs me, the switcher or a notification. waldo: as recommended.

## Tests (Red first)

- `tests/remoteSectionFold.test.ts` T1: `remoteOpenCount([])` → `0`.
- T2: two groups, `{ state:'open', sessions:[a,b], more:0 }` and `{ state:'open', sessions:[c], more:5 }` → `8`.
- T3: one group `{ state:'unreachable', sessions:[], more:0 }` → `0`.
- T4: mock `useShell` with `collapsedSections` empty and `useRemoteOpen` returning one open group with 2 sessions; `renderToStaticMarkup(<RemoteSection/>)` contains `<button class="section-toggle stretch" aria-expanded="true" aria-controls="section-remote"`, contains `2 open`, contains `id="section-remote"` and both session titles.
- T5: same with `collapsedSections = new Set(['remote'])`: contains `aria-expanded="false"` and `Remote`, does NOT contain `id="section-remote"` nor either session title.
- T6: `useRemoteOpen` returning `groups: []`, collapsed or not: renders `''`.
- T7: source of `RemoteSection.tsx` does not contain `remote-heading`; `remote.css` does not contain `.remote-heading`.
- T8: the header inner HTML contains the pill before `<span class="section-icon-slot" aria-hidden="true"></span>` (same check as `sidebarCountRight` T4).
- `tests/sidebarSections.test.ts` (edit): `parseCollapsed('["remote","chats"]')` equals `new Set(['chats','remote'])`; `serializeCollapsed(new Set(['remote','chats']))` is `'["chats","remote"]'`; the round-trip loop becomes `mask < 16` and its name "round-trips all 16 subsets".

**Mutation:** in `RemoteSection.tsx` replace `collapsedSections.has('remote')` with `collapsedSections.has('scheduled')`; T5 must fail.

## Smoke

```
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 scripts/smoke.sh
```

The Remote section only shows with a remote host, which a smoke copy has none of; the smoke proves the app starts and the sidebar
renders without errors (Chats, Spaces headers fold as before). The Remote fold itself is covered by T4-T5 and the manual step below.
No `~/.claude`, no real account, no `/Applications`, never the running app.

### Manual steps for waldo

1. In a build from `scripts/build-app-copy.sh`, with MacMini1 configured: click `Remote`; the rows hide, the pill shows the open count.
2. Quit and reopen: Remote is still folded.

## Files

- Owned: `tests/remoteSectionFold.test.ts`.
- Edits: `src/renderer/src/shell/sidebarSections.ts` (the id, rule 1), `src/renderer/src/remote/RemoteSection.tsx` (rules 2, 3),
  `src/renderer/src/remote/remoteSectionModel.ts` (`remoteOpenCount`), `src/renderer/src/remote/remote.css` (delete `.remote-heading`),
  `tests/sidebarSections.test.ts` (rule 1 cases, 16 subsets).

## Done when

`npm test`, `npm run typecheck`, smoke green; `STATUS.md` row 131 `done`; `claunes-reviewer` returns LAND; landed on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
