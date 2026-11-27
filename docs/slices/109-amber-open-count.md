---
slice: 109
title: Amber open count on the Chats and Scheduled headers
parts: 109
depends: 107
owns.109: tests/sidebarAmberCount.test.ts
edits.109: src/renderer/src/styles.css, tests/sidebarOpenCount.test.ts
---

# Slice 109: Amber open count on the Chats and Scheduled headers

`queued`. Depends on: 107 (done). Decisions: 1235, 1237-1241 stand; released as 1252-1254 (P1-P3); revises 1236. Owns: see the frontmatter. Renderer only, CSS only.

## Goal

The open count after `Chats` and `Scheduled` in the sidebar shows as the same amber pill as the `Agents` and `Settings` rows in
the footer, instead of a plain grey number that reads as part of the label. It stays right after the label.

Out of scope: what is counted (1235, 1238), when it shows (1239), its text and tooltip (1240, 1241), Spaces (1237), the footer pills
themselves, any markup or TypeScript change.

## Verified against the code (2026-11-25, 2e1924f)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `SectionToggle` renders `<span className="section-count" title={`${count} open`} aria-label={`${count} open`}>{count}</span>` after the label, only for a finite count > 0 | `src/renderer/src/shell/Sidebar.tsx:24-40` | Markup unchanged; only the `.section-count` rule changes |
| `.section-count` is `margin-left: 4px; font-weight: 600; letter-spacing: 0; color: inherit` | `src/renderer/src/styles.css:189-195` | Replaced by the pill rule (B1) |
| `.section-toggle` is `display: flex; align-items: center; gap: 4px`, and inherits `letter-spacing` and `text-transform` from the header | `styles.css:167-179` | The pill resets `letter-spacing`; digits are unaffected by `text-transform` |
| The footer pill `.brain-pill`: `flex: none; margin-left: auto; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; color: var(--warn); background: color-mix(in srgb, var(--warn) 16%, transparent)` | `src/renderer/src/brain/brain.css:325-335` | Same values, except `margin-left` (P2: after the label, not pushed right) |
| `brain.css` is imported by `BrainScreen.tsx:18`, itself statically imported in `App.tsx:3` | `src/renderer/src/brain/BrainScreen.tsx:18`, `src/renderer/src/App.tsx:3` | Could reuse the class, but the rule lives in `styles.css` so the sidebar does not depend on the brain screen's stylesheet (B1) |
| Existing tests assert the exact span markup `<span class="section-count" title="3 open" aria-label="3 open">3</span>` | `tests/sidebarOpenCount.test.ts:42` | Stay green unchanged (markup unchanged) |
| `node scripts/slice-queue.mjs next --parallel 4 --json` before this spec | `{"start":[],"waiting":[],"noFrontmatter":[]}` | Nothing running beside it |

## Behaviour

### B1. The pill (`src/renderer/src/styles.css`, rule `.section-count`)

Replace the slice 107 rule and its comment with exactly:

```css
/* Slice 109: the open count after a section label, as the amber pill of the Agents row (brain.css .brain-pill), kept next to the label */
.section-count {
  flex: none;
  margin-left: 2px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: normal;
  letter-spacing: 0;
  color: var(--warn);
  background: color-mix(in srgb, var(--warn) 16%, transparent);
}
```

`margin-left: 2px` plus the toggle's `gap: 4px` gives 6 px after the label (P2). Themed variables only; no literal colours.

### B2. Unchanged

`Sidebar.tsx`, the count rules, the `title` / `aria-label` `<n> open`, hidden at 0, shown collapsed and expanded, Spaces without a count.
`brain.css` is not edited.

## Interfaces

None. No TypeScript change.

## Decisions

Follows 1235, 1237-1241 (slice 107). Revises 1236 ("a muted plain number, no pill; amber stays reserved for needs you"): waldo saw it in
0.15.0 and chose the amber pill, accepting that amber now also means "open".

Waldo's answers (2026-11-25), released as decisions 1252-1254 (P1 = 1252 … P3 = 1254):

- **P1. Look.** The same amber pill as the Agents row, reused as is (colour, background, shape, size).
- **P2. Position.** Right after the label, where the grey number was; not pushed to the right edge.
- **P3. Parts.** One renderer part, through the coder and review cycle.

## Tests (Red first)

`tests/sidebarAmberCount.test.ts` (read `src/renderer/src/styles.css` as text; extract the `.section-count { … }` block with a regex):

1. The `.section-count` block contains `color: var(--warn)`.
2. It contains `background: color-mix(in srgb, var(--warn) 16%, transparent)`.
3. It contains `border-radius: 999px`, `padding: 1px 7px`, `font-size: 11px`, `font-weight: 600`.
4. It does not contain `margin-left: auto` and does not contain `color: inherit`.
5. Exactly one `.section-count {` rule exists in `styles.css`.

`tests/sidebarOpenCount.test.ts`: unchanged, must stay green (markup unchanged). Only edit it if a comment there names the muted look;
then change that comment only.

**Mutation:** in the new rule, change `color: var(--warn)` back to `color: inherit`. Tests 1 and 4 must fail.

## Smoke

```
H=$(mktemp -d) && CLAUNES_HOME="$H" CLAUNES_FAKE_SDK=1 scripts/smoke.sh
```

With the fake SDK, one `Test-*` account and profile (create them through the test copy's UI); the yellow "Test copy" banner is visible.

1. Start a chat: the `Chats` header shows an amber pill `1` right after the label; read its computed `color` and `background-color`
   through `scripts/eval-window.mjs` and compare with the `Agents` row pill when it shows one (same values), or with `--warn`.
2. Collapse Chats: the pill stays. Mark the chat Done: the pill disappears.
3. The `+` / action icons on the header line are where they were (not overlapped).

Stop only the test copy's own pid. Never the app at `CLAUNES_AGENTS_APP`.

## Manual steps for waldo

- **M1 (not blocking):** after the next release, look at `SCHEDULED` and `CHATS` with open items in each theme you use.

## Files

Owned (created): `tests/sidebarAmberCount.test.ts`.
Edits: `src/renderer/src/styles.css` (the `.section-count` rule only), `tests/sidebarOpenCount.test.ts` (a comment only, if needed),
`STATUS.md` and `docs/slices/README.md` (this slice's row).

## Done when

`npm test`, `npm run typecheck`, `npm run build` green; smoke 1-3 pass; `STATUS.md` row `done`; README row updated; `claunes-reviewer`
returns LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
