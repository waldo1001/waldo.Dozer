---
slice: 61
title: Show all and Show fewer in the Spaces header
parts: 61
depends: 51
owns.61: src/renderer/src/spaces/headToggle.ts, src/renderer/src/spaces/SpacesHeadToggle.tsx, tests/spacesHeadToggle.test.ts
edits.61: src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/spaces.css
---

# Slice 61: Show all and Show fewer in the Spaces header

`now`, released by waldo 2026-11-10. Depends on: 51 (active spaces, "Show all" / "Show fewer", done). Decisions: 77, 103, 426-430, 432, 572-578 (P1-P7). Owns:
`src/renderer/src/spaces/{headToggle.ts,SpacesHeadToggle.tsx}`, `tests/spacesHeadToggle.test.ts`. Renderer only, one part.

## Goal

The "Show all (n)" / "Show fewer" toggle of the Spaces list moves from under the list into the SPACES header, and that header stays
pinned to the top of the sidebar's scroll area while you scroll through the spaces. waldo can collapse a long list again from wherever he
is, without scrolling to the bottom. Out of scope: the Chats section (its header keeps scrolling), the "Filter spaces" field and the filter
chip (they scroll with the list), the Hidden spaces group, the per-space "Show all n in Archive" link, `visibleSpaces` in `model.ts`.

## Verified against the code (2026-11-10, 740317b)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The header holds only the caret toggle and the New session icon | `src/renderer/src/spaces/SpacesSection.tsx:179-184` | The toggle goes between them, grouped with the icon on the right |
| "Show all ({more} more)" and "Show fewer" are `.sp-link` buttons under the list | `SpacesSection.tsx:209-218` | Both are removed (P2) |
| Show fewer appears only when `filter === null && showAll && query.trim() === '' && collapsible` | `SpacesSection.tsx:214` | Same condition in `headToggle` |
| `more` is 0 whenever a query, `showAll` or a session filter is set | `src/renderer/src/spaces/model.ts:22-29`, `SpacesSection.tsx:155` | "Show all" and "Show fewer" can never both apply |
| A folded section renders no body; `collapsedSections.has('spaces')` | `SpacesSection.tsx:185` | Folded gives no toggle (P4) |
| `.section-head` is flex `space-between`, uppercase, 11.5px, muted | `src/renderer/src/styles.css:140-150` | A third child would spread out: wrap toggle and icon in one span; the toggle resets `text-transform` and `letter-spacing` |
| The Spaces header sits in `.slot-tree`, the scroll container (`overflow-y: auto`), after the Chats section | `styles.css:133-136`, `src/renderer/src/shell/Sidebar.tsx:133`, `src/renderer/src/chats/ChatsSection.tsx:19` | `position: sticky; top: 0` on the Spaces header pins it inside that container |
| The sidebar background is `var(--sidebar-bg)`; theme backdrops paint behind `.sidebar` children | `styles.css:70-75`, `src/renderer/src/theme/motion.css:7-37` | Solid `var(--sidebar-bg)` behind the pinned header hides the backdrop in that strip (P5) |
| The space menu is `position: absolute; z-index: 20` | `src/renderer/src/spaces/spaces.css:83-87` | The sticky header uses `z-index: 2`, below the menu |
| `.sp-link` stays in use for "Show all n in Archive" | `SpacesSection.tsx:129` | Do not delete the `.sp-link` CSS |
| No test asserts the text "Show fewer" or "Show all (" | `grep -rn "Show fewer\|Show all (" tests` (no output) | No existing test changes |
| `SectionToggle` is a button with `aria-controls="section-spaces"` | `src/renderer/src/shell/Sidebar.tsx:24-28` | The smoke folds the section through it |
| Tests render React with `renderToStaticMarkup` | `grep -rln renderToStaticMarkup tests` (e.g. `tests/panelFrame.test.ts`) | The view test can render `SpacesHeadToggle` |
| Decision 430 put "No open sessions." above the Show all link | `DECISIONS.md` row 430 | The note stays, the link under it goes (P2 amends 430) |

## Behaviour

B1. `headToggle` in `src/renderer/src/spaces/headToggle.ts` decides the toggle, in this order:
   1. `folded` is true: `null`.
   2. `more > 0`: `{ label: 'Show all (' + more + ')', showAll: true }`, for example `Show all (12)`.
   3. `filtered === false && showAll === true && query.trim() === '' && collapsible === true`: `{ label: 'Show fewer', showAll: false }`.
   4. Otherwise `null`.

B2. `SpacesSection` (`SpacesSection.tsx`) calls `headToggle({ folded: collapsedSections.has('spaces'), filtered: filter !== null, query,
   showAll, more, collapsible })` and renders the header as:

   ```tsx
   <div className="section-head sp-sticky-head">
     <SectionToggle id="spaces" label="Spaces" />
     <span className="sp-head-actions">
       <SpacesHeadToggle toggle={toggle} onToggle={setShowAll} />
       <button className="icon-button" ...>  {/* unchanged New session icon */}
     </span>
   </div>
   ```

   `SpacesHeadToggle` (`src/renderer/src/spaces/SpacesHeadToggle.tsx`; not `HeadToggle.tsx`, which macOS resolves case-insensitively
   against `headToggle.ts`, see slice 52 P12) renders nothing for `null`, else
   `<button type="button" className="sp-head-link" onClick={() => onToggle(toggle.showAll)}>{toggle.label}</button>`.

B3. The two `.sp-link` buttons under the list (`SpacesSection.tsx:209-218`) are removed. The `sidebar-note` logic stays as is; with
   nothing open it still says `No open sessions.`.

B4. "Show all" still holds until "Show fewer" or a restart (decision 428): `showAll` stays component state.

B5. CSS appended to `src/renderer/src/spaces/spaces.css`:

   ```css
   /* Slice 61: the Spaces header stays at the top of the sidebar's scroll area, with the toggle beside the session icon. */
   .sp-sticky-head {
     position: sticky;
     top: 0;
     z-index: 2;
     background: var(--sidebar-bg);
   }
   .sp-head-actions {
     display: flex;
     align-items: center;
     gap: 6px;
   }
   .sp-head-link {
     padding: 0;
     border: 0;
     background: transparent;
     color: var(--accent);
     font: inherit;
     font-size: 12px;
     font-weight: 400;
     letter-spacing: normal;
     text-transform: none;
     cursor: pointer;
   }
   .sp-head-link:hover {
     text-decoration: underline;
   }
   ```

B6. Only the Spaces header is sticky; the Chats header (`ChatsSection.tsx:44`) is not touched.

## Interfaces

```ts
// src/renderer/src/spaces/headToggle.ts
export type HeadToggle = { label: string; showAll: boolean } | null
export function headToggle(o: {
  folded: boolean
  filtered: boolean
  query: string
  showAll: boolean
  more: number
  collapsible: boolean
}): HeadToggle
```

```tsx
// src/renderer/src/spaces/SpacesHeadToggle.tsx
export function SpacesHeadToggle(props: { toggle: HeadToggle; onToggle: (showAll: boolean) => void }): React.JSX.Element | null
```

No change to `src/shared/contracts.ts`, IPC or main.

## Decisions

Follows 77, 103, 426 (active spaces only), 427, 428 (Show all state), 430 (empty note), 432 (one part). New, waldo 2026-11-10, released as decisions 572-578:

- P1 (572) Look: a small accent-coloured text link in the Spaces header, between the SPACES caret and the session icon: `Show all (12)` when
  collapsed, `Show fewer` when expanded, normal case.
- P2 (573) Bottom links: the "Show all (n more)" and "Show fewer" links under the list are removed; the header is the only place (amends 430's
  "above the Show all link").
- P3 (574) Sticky: the Spaces header stays pinned to the top of the sidebar's scroll area while scrolling the spaces.
- P4 (575) Folded: the toggle is hidden while the Spaces section is folded.
- P5 (576) Header background: solid `var(--sidebar-bg)`; a theme backdrop does not show in that strip.
- P6 (577) Pin what: only the header row; the filter chip and the "Filter spaces" field scroll with the list.
- P7 (578) Parts: one part.

## Tests (Red first)

All in `tests/spacesHeadToggle.test.ts`:

- `headToggle({folded:false, filtered:false, query:'', showAll:false, more:12, collapsible:true})` equals `{label:'Show all (12)', showAll:true}`.
- `headToggle({folded:false, filtered:false, query:'', showAll:true, more:0, collapsible:true})` equals `{label:'Show fewer', showAll:false}`.
- `headToggle({folded:true, filtered:false, query:'', showAll:false, more:12, collapsible:true})` is `null`.
- `headToggle({folded:true, filtered:false, query:'', showAll:true, more:0, collapsible:true})` is `null`.
- `headToggle({folded:false, filtered:false, query:'', showAll:true, more:0, collapsible:false})` is `null` (nothing to hide).
- `headToggle({folded:false, filtered:true, query:'', showAll:false, more:0, collapsible:true})` is `null` (session filter shows everything).
- `headToggle({folded:false, filtered:false, query:'  ab ', showAll:true, more:0, collapsible:true})` is `null` (name query).
- `headToggle({folded:false, filtered:false, query:'', showAll:false, more:0, collapsible:false})` is `null`.
- `renderToStaticMarkup(<SpacesHeadToggle toggle={{label:'Show all (3)', showAll:true}} onToggle={() => {}} />)` contains `class="sp-head-link"` and `Show all (3)`.
- `renderToStaticMarkup(<SpacesHeadToggle toggle={null} onToggle={() => {}} />)` is `''`.
- Source test on `SpacesSection.tsx`: the `.section-head` of Spaces has class `sp-sticky-head`, contains `<SpacesHeadToggle` before the `aria-label="New session"` button inside `sp-head-actions`, and the file no longer contains `Show fewer` or `({more} more)`.
- Source test on `spaces.css`: `.sp-sticky-head` has `position: sticky`, `top: 0` and `background: var(--sidebar-bg)`.
- Source test on `ChatsSection.tsx`: does not contain `sp-sticky-head`.

Mutation: in `headToggle` drop the `folded` check (rule 1). The test "folded with more:12 is null" must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc`
and `export SMOKE_APP=<bundle it prints>`; never touch the running app. Set `CLAUNES_HOME` on the launch command itself. Expected output after `#`.

```sh
H=$(mktemp -d)
for d in a b c d e f g h i j k l m n o p q r s t; do mkdir -p "$H/$d"; done
CLAUNES_HOME="$H" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
E "location.reload()"; sleep 2
S1=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$H/a'}).then(s => s.id)" | tr -d '"')
for d in b c d e f g h i j k l m n o p q r s t; do
  S=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$H/$d'}).then(s => s.id)" | tr -d '"')
  E "window.claunes.sessions.markDone('$S')"
done
E "document.querySelector('.footer-row').click(); $W.then(() => [...document.querySelectorAll('.sp-title')].map(e => e.textContent))"   # ["a"]
E "[...document.querySelectorAll('[aria-label=\"Spaces\"] .sp-head-link')].map(b => b.textContent)"   # ["Show all (19)"]
E "document.querySelectorAll('[aria-label=\"Spaces\"] .sp-link').length"                            # 0: no links under the list
E "document.querySelector('.sp-head-link').click(); $W.then(() => [document.querySelectorAll('.sp-title').length, document.querySelector('.sp-head-link').textContent])"   # [20,"Show fewer"]
E "const t = document.querySelector('.slot-tree'); t.scrollTop = t.scrollHeight; $W.then(() => Math.round(document.querySelector('.sp-sticky-head').getBoundingClientRect().top - t.getBoundingClientRect().top))"   # 0: header pinned at the top
E "document.querySelector('.sp-head-link').click(); $W.then(() => [document.querySelectorAll('.sp-title').length, document.querySelector('.sp-head-link').textContent])"   # [1,"Show all (19)"]
E "document.querySelector('[aria-controls=\"section-spaces\"]').click(); $W.then(() => document.querySelector('.sp-head-link'))"   # null: folded, no toggle
```

The window may be tall enough that 20 rows do not scroll; if the sticky line prints a non-zero number only because nothing scrolls,
add more folders or shrink the window with `E "window.resizeTo(1000, 500)"` first. Then stop only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build): with The Matrix theme and a long list, click Show all, scroll down, check the
SPACES header stays at the top with `Show fewer`, and the rows slide cleanly under it; check the iFacto and a light theme look right.

## Files

- Create (owned) `src/renderer/src/spaces/headToggle.ts` (B1), `src/renderer/src/spaces/SpacesHeadToggle.tsx` (B2), `tests/spacesHeadToggle.test.ts`.
- Edit `src/renderer/src/spaces/SpacesSection.tsx`: the header (lines 179-184), remove lines 209-218, one import of each new module.
- Append B5 to `src/renderer/src/spaces/spaces.css`.
- Shared rows: `docs/slices/STATUS.md` row 61, `docs/slices/README.md` table row, `DECISIONS.md` P1-P7 at release.

## Done when

`npm test`, `npm run typecheck`, `npm run build` pass; the smoke above printed what it says; the README row and the `STATUS.md` row are
updated; `claunes-reviewer` returned LAND; committed on main as `Slice 61: Show all and Show fewer in the Spaces header`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
