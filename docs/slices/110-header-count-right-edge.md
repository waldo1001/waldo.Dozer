---
slice: 110
title: Header count pills at the right edge
parts: 110
depends: 109
owns.110: tests/sidebarCountRight.test.ts
edits.110: src/renderer/src/shell/Sidebar.tsx, src/renderer/src/styles.css, src/renderer/src/schedules/ScheduledSection.tsx, tests/sidebarAmberCount.test.ts
---

# Slice 110: Header count pills at the right edge

`queued`, released by waldo 2026-11-25. Depends on: 109 (done). Decisions: 1235, 1237-1241, 1252-1254 stand; 1255-1258 (P1-P4 below, in order); revises 1253 (P2 of slice 109, "right after
the label"). Owns: `tests/sidebarCountRight.test.ts`. Renderer only, one part.

## Goal

The amber open count on the `Chats` and `Scheduled` headers moves from right after the label to the right side of the header, like the
amber pills on the `Agents` and `Settings` footer rows. In Chats it sits left of the New chat icon; in Scheduled it sits in the same column.
The whole header left of the icon folds the section.

Out of scope: what is counted, when it shows, its text and tooltip, its colour and shape (1235, 1238-1241, 1252); the Spaces header
(1237), which keeps today's markup and fold area; the footer rows.

## Verified against the code (2026-11-25, b97a998)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `SectionToggle({ id, label, count })` renders one `<button className="section-toggle">` with caret, label and, for a finite `count > 0`, `<span className="section-count" title="<n> open" aria-label="<n> open">` | `src/renderer/src/shell/Sidebar.tsx:24-40` | The pill stays inside the button (P4); only a class is added |
| Chats and Scheduled pass `count` (also 0); Spaces passes none | `src/renderer/src/chats/ChatsSection.tsx:44`, `src/renderer/src/schedules/ScheduledSection.tsx:36`, `src/renderer/src/spaces/SpacesSection.tsx:243` | "count prop given" is the switch for the stretched button; Spaces stays untouched |
| `.section-head` is `display: flex; align-items: center; justify-content: space-between; padding: 10px 8px 4px` | `src/renderer/src/styles.css:140-150` | A `flex: 1` button fills the row up to the icon |
| `.section-toggle` is `display: flex; align-items: center; gap: 4px`, no `flex` of its own | `styles.css:167-180` | Stretch only through a modifier class |
| `.section-count` has `margin-left: 2px`, amber pill values | `styles.css:189-201` | `margin-left: auto` pushes it to the button's right end |
| The Chats header has the New chat `icon-button` (22 x 22 px) as the button's sibling, at the right edge | `ChatsSection.tsx:43-48`, `styles.css:151-161` | The pill ends 4 px left of it (P2) |
| The Scheduled header holds only the toggle | `ScheduledSection.tsx:35-37` | A 22 px empty slot keeps its pill in the Chats pill's column (P3) |
| The footer pills use `.brain-pill` with `margin-left: auto` | `src/renderer/src/brain/brain.css:325-335`, `Sidebar.tsx:58-75` | Same right-side placement; `brain.css` not edited |
| `tests/sidebarAmberCount.test.ts` T4 asserts the block has no `margin-left: auto` | `tests/sidebarAmberCount.test.ts:25-29` | T4 is replaced (revised decision 1253) |
| `tests/sidebarOpenCount.test.ts:42-43` asserts the exact span markup and label-before-count order | `tests/sidebarOpenCount.test.ts:42-43` | Stays green unchanged: span markup and order unchanged |
| `next --parallel 4 --json` before this spec | `{"start":[],"waiting":[],"noFrontmatter":[]}` | Nothing running beside it |

## Behaviour

B1. `SectionToggle` (`src/renderer/src/shell/Sidebar.tsx`): when the `count` prop is given (`count !== undefined`, any value, also 0), the
button's class is `section-toggle stretch`; without it, `section-toggle` exactly as today. Nothing else in the markup changes: the span, its
`title` / `aria-label`, the hide rule for 0, negative and non-finite stay.

B2. CSS (`src/renderer/src/styles.css`):

```css
.section-toggle.stretch {
  flex: 1;
  min-width: 0;
}
```

placed after `.section-toggle:hover`; and in the `.section-count` rule replace `margin-left: 2px;` with the two lines
`margin-left: auto;` and `margin-right: 4px;`, everything else in that rule unchanged. Update its comment to
`/* Slices 109, 110: the open count of a section, as the amber pill of the Agents row (brain.css .brain-pill), at the right of the header */`.

B3. Scheduled header (`src/renderer/src/schedules/ScheduledSection.tsx`, `ScheduledSectionView`): after the `SectionToggle`, inside
`.section-head`, add `<span className="section-icon-slot" aria-hidden="true" />`, always (count or not). CSS in `styles.css`, after B2's rule:

```css
/* Slice 110: an empty icon-sized slot, so a header without an icon keeps its count in the same column as Chats */
.section-icon-slot {
  flex: none;
  width: 22px;
  height: 22px;
}
```

B4. Result: `CHATS ......... [1] [+]` and `SCHEDULED ..... [1] [ ]`; both pills end 4 px left of a 22 px slot, so they line up (P2, P3).
A click anywhere on the button, label, gap or pill, folds or unfolds the section as the label does today (P4). The + icon keeps its own click.

B5. Spaces: no `count`, so no `stretch`, no slot: header markup and fold area byte-identical to today.

## Interfaces

No signature change. `SectionToggle` keeps `{ id: SidebarSectionId; label: string; count?: number }`; only its class output depends on
`count !== undefined`. No contracts, IPC or main change.

## Decisions

Follows 1235, 1237-1241, 1252, 1254. Revises 1253 (slice 109 P2: "right after the label, not pushed to the right edge"): waldo saw it in
0.15.1 and called it not consistent with the footer pills.

Waldo's answers (2026-11-25), released as decisions 1255-1258 (P1 = 1255 ... P4 = 1258):

- P1. Direction: the header pills move to the right, like the Agents and Settings pills; the footer stays.
- P2. Chats: the pill sits left of the New chat (+) icon, which stays at the edge.
- P3. Scheduled: an empty 22 px slot where Chats has the +, so the two pills form one column.
- P4. Click: the fold button stretches up to the icon and holds the pill; a click on label, gap or pill folds the section.

## Tests (Red first)

`tests/sidebarCountRight.test.ts` (renderToStaticMarkup with the mocks of `tests/sidebarOpenCount.test.ts:8-17`; CSS read as text with
`readFileSync` as in `tests/sidebarAmberCount.test.ts:6-8`):

- T1. `SectionToggle { id: 'chats', label: 'Chats', count: 2 }` -> markup starts with `<button class="section-toggle stretch"`.
- T2. `SectionToggle { id: 'chats', label: 'Chats', count: 0 }` -> class `section-toggle stretch` and no `section-count`.
- T3. `SectionToggle { id: 'spaces', label: 'Spaces' }` -> markup starts with `<button class="section-toggle"` and does not contain `stretch`.
- T4. `ScheduledSectionView` with one schedule and one open run -> markup contains `<span class="section-icon-slot" aria-hidden="true"></span>` after `section-count`, both inside the `section-head` div.
- T5. `ScheduledSectionView` with one schedule and no open run -> still contains `section-icon-slot`.
- T6. CSS: the `.section-toggle.stretch { ... }` block contains `flex: 1` and `min-width: 0`.
- T7. CSS: the `.section-count` block contains `margin-left: auto` and `margin-right: 4px`, and not `margin-left: 2px`.
- T8. CSS: the `.section-icon-slot` block contains `width: 22px`, `height: 22px`, `flex: none`.
- T9. `ChatsSection` with one live chat -> the `section-head` div holds the stretched toggle and then the `New chat` icon button, in that order (`indexOf('section-count') < indexOf('aria-label="New chat"')`).

Edit `tests/sidebarAmberCount.test.ts` T4: rename to `T4: it sits at the right: auto margin, no inherited color` and assert the block
contains `margin-left: auto` and not `color: inherit`. T1-T3 and T5 stay.

Mutation M1: drop the `stretch` class in `SectionToggle` (always `section-toggle`) -> T1 fails.

## Smoke

```
npm run build
CLAUNES_HOME=$(mktemp -d) CLAUNES_TEST_COPY=1 scripts/smoke.sh
```

In the test copy (yellow `Test copy` banner), dev fake SDK, a `Test-Smoke` profile: start a chat and a schedule with `Run now`. The `CHATS`
pill sits right, left of the +; the `SCHEDULED` pill sits in the same column. Click the gap between `CHATS` and the pill: the section folds.
The `SPACES` header looks as before. Stop only the smoke pid.

Manual steps for waldo: none beyond a look after the next release.

## Files

- Owned: `tests/sidebarCountRight.test.ts`.
- Edits, one concern each: `src/renderer/src/shell/Sidebar.tsx` (`stretch` class in `SectionToggle`), `src/renderer/src/styles.css`
  (`.section-toggle.stretch`, `.section-count` margins and comment, `.section-icon-slot`), `src/renderer/src/schedules/ScheduledSection.tsx`
  (the slot span), `tests/sidebarAmberCount.test.ts` (T4 only).
- Shared: `docs/slices/STATUS.md` (row 110), `DECISIONS.md` (P1-P4 on release), `docs/slices/README.md` (row 110).

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; M1 shown failing T1; smoke passed; STATUS row 110 `done`; `claunes-reviewer` returns
LAND; committed on main as `Slice 110: header count pills at the right edge`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
