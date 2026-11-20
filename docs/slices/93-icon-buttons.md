---
slice: 93
title: Icon buttons for hidden spaces and the right panel
parts: 93a, 93b
depends: 90, 91
owns.93a: src/renderer/src/icons/UiIcon.tsx, src/renderer/src/icons/icons.css, tests/uiIcon.test.ts, tests/hiddenSpaceRowIcons.test.ts
edits.93a: src/renderer/src/spaces/HiddenSpaceRow.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/spaces.css, src/renderer/src/spaces/deleteModel.ts, tests/spacesDeleteModel.test.ts
owns.93b: src/renderer/src/panel/files/PreviewHead.tsx, tests/panelIcons.test.ts
edits.93b: src/renderer/src/panel/files/FilesTab.tsx, src/renderer/src/panel/overview/OverviewTab.tsx, src/renderer/src/panel/panel.css, src/renderer/src/diff/DiffApp.tsx, src/renderer/src/diff/diff.css, src/renderer/src/usage/UsageCard.tsx, src/renderer/src/usage/usage.css, tests/usageCardView.test.ts, tests/panelOverviewVsCode.test.ts
---

# Slice 93: Icon buttons for hidden spaces and the right panel

`queued`, released (decisions 1076-1088). Depends on: 90 (hidden rows), 91 (Files tab "From the chat" roots), both done. Decisions: 249, 422 (inline SVG, no icon library),
1041-1047, 1055, 1076-1088 (P1-P13 below). 93a then 93b (93b uses the icon component 93a creates). Renderer only; no main, preload or contracts change.

## Goal

Text buttons become line icons with a tooltip: the Hidden spaces rows (`Unhide` / `Remove` / `Trash`), the Files tab (`Back`, `Open`, `Reveal`,
`Source`, `Refresh`, the `Reveal` of a "From the chat" root), the Overview tab (`Reveal`, `VS Code`), the diff window's `Refresh` and the Usage
card's `Refresh`. A hidden row also says when the space still has open sessions, and a failed load of the row states is shown instead of
swallowed (waldo hit Remove disabled on Spike5 because of an open session he could not see).

Out of scope: the inline confirm buttons of a hidden row (`Remove`, `Move to Trash`, `Cancel`) stay words (P4); the diff window's
`Unified` / `Side by side` toggle; the space menu; a "Mark Done" action on a hidden row (P3); every other text button.

## Verified against the code (2026-11-20, 0c0f941)

| Fact | Where | Consequence |
|---|---|---|
| Hidden row buttons are words `Unhide`, `Remove`, `Trash` with class `sp-act text`; Remove/Trash `disabled={state === null \|\| block !== null}`, `title={block ?? undefined}` | `src/renderer/src/spaces/HiddenSpaceRow.tsx:117-128` | 93a replaces the three idle-row buttons. |
| The confirm row's buttons are words (`Remove` / `Move to Trash` / `Cancel`) | `HiddenSpaceRow.tsx:148-160` | Unchanged (P4). |
| `removeBlock` is `Mark its open sessions Done first` when `space.active.length > 0` | `src/main/spaces/deleteSpace.ts:9,70` | The hint (B3) uses the same `space.active`. |
| `Space.active` = live Claunes sessions (not done) | `src/shared/contracts.ts:523-524` | Count for the hint. |
| A failed `spaceDeleteStates()` is swallowed: `() => undefined`; state stays `null`, buttons stay disabled with no tooltip | `src/renderer/src/spaces/SpacesSection.tsx:178-182` | B4 shows it. |
| The Hidden group already shows a note line `<p className="sp-warning sp-note">` | `SpacesSection.tsx:250` | B4 uses the same classes. |
| `errorText(e)` strips the IPC prefix | `src/renderer/src/panel/overview/ContextRefresh.ts:22`, imported by `HiddenSpaceRow.tsx:4` | B4 uses it. |
| `.sp-act` is hidden (opacity 0) until hover; `.sp-act.text` is always visible; `.sp-act.text:disabled` opacity 0.4 | `src/renderer/src/spaces/spaces.css:55-80,297-298` | New `.sp-act.icon` rules (B2). |
| Existing inline-SVG icon style: 14x14, viewBox 0 0 16 16, stroke currentColor 1.3, round caps, `aria-hidden` | `src/renderer/src/sidebarActions/ActionIcon.tsx:6-8` | `UiIcon` uses the same style; `ActionIcon` stays as it is. |
| Files preview: `Back` in `.fp-head`, then a second row `.fp-actions` with `Open` (title `data.openRefusedReason ?? 'Open in the default app'`), `Reveal`, and `Source` (`aria-pressed={showSource}`, only for text Markdown) | `src/renderer/src/panel/files/FilesTab.tsx:322-346` | 93b moves them into the head line (P8) via `PreviewHead`. |
| Files tree head: `Refresh` | `FilesTab.tsx:385-397` | Icon. |
| "From the chat" root: `Reveal` then `x` (already `aria-label`/`title` `Remove from the list`) | `FilesTab.tsx:417-422` | Reveal becomes the icon; `x` unchanged. |
| `.po-button` is the panel button style; `.fp-head, .fp-actions` share one rule | `src/renderer/src/panel/panel.css:86-103,116-123` | New `.po-button.icon` rule; `.fp-actions` rule may stay (unused selector is harmless) but 93b removes `.fp-actions` from it. |
| Overview: `Reveal` (no title) then `VS Code` (title `Open this folder in VS Code`), only when `!chat` | `src/renderer/src/panel/overview/OverviewTab.tsx:81-101` | Icons. |
| `tests/panelOverviewVsCode.test.ts:32-39` asserts `>VS Code</button>`, `>Reveal</button>` and their order | test file | 93b rewrites those assertions to `aria-label`. |
| Diff window `Refresh` with class `df-refresh`; `.df-toolbar button` is `no-drag` | `src/renderer/src/diff/DiffApp.tsx:96-98`, `src/renderer/src/diff/diff.css:18-21` | Icon. |
| Usage card: `<button className="button" disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</button>` | `src/renderer/src/usage/UsageCard.tsx:20-28` | Icon with spin (P11). |
| `tests/usageCardView.test.ts:27,37,42,46` match `>Refreshing…</button>` / `>Refresh</button>` | test file | 93b rewrites them to `aria-label`. |
| Components are tested with `renderToStaticMarkup` | `tests/usageCardView.test.ts:21`, `tests/panelOverviewVsCode.test.ts` | Same for the new tests. |
| Reduced motion is honoured with `@media (prefers-reduced-motion: reduce)` | `src/renderer/src/chat/chat.css:736` | The spin stops under it. |
| No `src/renderer/src/icons/` folder exists | `ls src/renderer/src/icons` (no such dir) | 93a creates it. |

## Behaviour

### B1. `UiIcon` (93a, `src/renderer/src/icons/UiIcon.tsx`, `icons.css`)

One component, inline SVG like `ActionIcon`: `<svg className="ui-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">`. With `spin` the class is `ui-icon ui-icon-spin`. The
paths, exactly (the shapes waldo picked from the mockups):

| name | used for | paths |
|---|---|---|
| `unhide` | eye | `<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>` |
| `remove` | plain X (P1) | `<path d="M4 4l8 8M12 4l-8 8"/>` |
| `trash` | trash can | `<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v4.5M9.2 6.5v4.5"/>` |
| `back` | arrow left | `<path d="M13 8H3M7.5 3.5L3 8l4.5 4.5"/>` |
| `open` | box with outgoing arrow | `<path d="M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7M10 2.5h3.5V6M13.5 2.5L8 8"/>` |
| `reveal` | folder + magnifier (P7) | `<path d="M1.5 12V4a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1V7"/><path d="M1.5 12a1 1 0 0 0 1 1h4.5"/><circle cx="11" cy="11" r="2.3"/><path d="M12.7 12.7l1.8 1.8"/>` |
| `source` | `</>` | `<path d="M5 4.5L1.5 8 5 11.5M11 4.5L14.5 8 11 11.5M9.2 3l-2.4 10"/>` |
| `refresh` | circular arrow | `<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M12.5 1.5v3h-3"/>` |
| `vscode` | VS Code-like ribbon (P10) | `<path d="M11 1.8l3 1.4v9.6l-3 1.4L4.2 8 11 1.8z"/><path d="M11 1.8v12.4"/><path d="M2 5.6l9 7.6M2 10.4l9-7.6"/>` |

`icons.css` (imported by `UiIcon.tsx`):

```css
.ui-icon { display: block; flex: none; }
.ui-icon-spin { animation: ui-icon-spin 0.9s linear infinite; }
@keyframes ui-icon-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ui-icon-spin { animation: none; } }
```

Every icon button carries `aria-label` = its label and `title` = its tooltip (P12): the label, or the block reason when disabled for a reason.

### B2. Hidden row icons (93a, `HiddenSpaceRow.tsx`, `spaces.css`)

The idle row's three buttons become `<button className="sp-act icon" ...><UiIcon name=.../></button>`, always visible (P2):

| Button | aria-label | title | disabled |
|---|---|---|---|
| Unhide | `Unhide` | `Unhide` | never |
| Remove | `Remove` | `removeBlock ?? 'Remove from Claunes (folder stays)'` | `state === null \|\| removeBlock !== null` |
| Trash | `Move to Trash` | `trashBlock ?? 'Move to Trash'` | `state === null \|\| trashBlock !== null` |

While `state === null` (loading or failed) the title is the label. CSS added to `spaces.css`:

```css
.sp-act.icon { display: inline-flex; align-items: center; justify-content: center; padding: 0 4px; opacity: 1; }
.sp-act.icon:disabled { opacity: 0.4; cursor: default; }
.sp-act.icon:disabled:hover { background: transparent; color: var(--muted); }
```

The confirm row (`Remove` / `Move to Trash` / `Cancel`, the texts, the git warning) is unchanged (P4).

### B3. Open-session hint (93a, `deleteModel.ts` `openSessionsHint`, `HiddenSpaceRow.tsx`)

`openSessionsHint(n)` returns `null` for 0, `1 open session`, `<n> open sessions`. The idle row renders it after the name inside `.sp-name` as
`<span className="sp-hint sp-open">{hint}</span>` when not null, from `space.active.length` (P3). It is shown next to the existing path hint
when both apply (path hint first). Not shown in the confirm row.

### B4. Load error of the row states (93a, `SpacesSection.tsx`, `deleteModel.ts` `statesErrorNote`)

`SpacesSection` keeps `statesError: string | null`. The `spaceDeleteStates()` rejection sets it to `errorText(e)` (only while `live`); a
success sets it to `null`; closing the group resets it to `null` with the other resets at line 173-175. While `showHidden` and not null, a line
`<p className="sp-warning sp-note" role="alert">{statesErrorNote(statesError)}</p>` is rendered directly under the toggle, before the
failed-files note. `statesErrorNote(message)` returns `Could not check the hidden spaces: <message>` (P5). Unhide keeps working; Remove and
Trash stay disabled (state null). The next load (reopening the group or a spaces refresh) retries, as today.

### B5. Files tab (93b, `PreviewHead.tsx`, `FilesTab.tsx`, `panel.css`)

New pure component `PreviewHead` renders the preview's single head line (P8): `[back] <path> [outside project tag] [open][reveal][source]`.
The action buttons appear under the same condition as today's `.fp-actions` row (`data && !(data.kind === 'none' && data.reason === 'missing')`);
`source` only when `markdown` is true. `FilesTab` renders `<PreviewHead>` in place of lines 323-346; the `.fp-actions` row is gone.

| Button | icon | aria-label | title | other |
|---|---|---|---|---|
| Back | `back` | `Back` | `Back` | |
| Open | `open` | `Open` | `openRefusedReason ?? 'Open in the default app'` | `disabled={!openable}` (as today) |
| Reveal | `reveal` | `Show in Finder` | `Show in Finder` | |
| Source | `source` | `showSource ? 'Show preview' : 'Show source'` | same as aria-label | `aria-pressed={showSource}` (as today) |
| Refresh (tree head) | `refresh` | `Refresh` | `Refresh` | |
| Reveal ("From the chat" root) | `reveal` | `Show in Finder` | `Show in Finder` | the `x` next to it is unchanged |

Every one uses `className="po-button icon"`. `panel.css`: `.po-button.icon { display: inline-flex; align-items: center; justify-content: center; padding: 3px 5px; }`
and the shared rule at line 116 becomes `.fp-head { ... }` only.

### B6. Overview tab (93b, `OverviewTab.tsx`)

`Reveal` becomes `po-button icon` with `reveal`, aria-label and title `Show in Finder`. `VS Code` becomes `po-button icon` with `vscode`,
aria-label and title `Open this folder in VS Code` (existing tooltip). Order unchanged (Reveal, then VS Code); chats still show neither.

### B7. Diff window (93b, `DiffApp.tsx`, `diff.css`)

`Refresh` keeps `className="df-refresh"`, content `<UiIcon name="refresh"/>`, aria-label and title `Refresh`. `diff.css`:
`.df-refresh { display: inline-flex; align-items: center; justify-content: center; }`.

### B8. Usage card (93b, `UsageCard.tsx`, `usage.css`)

The button becomes `<button className="button icon" onClick={onRefresh} disabled={busy} aria-label={label} title={label}>` with
`label = busy ? 'Refreshing…' : 'Refresh'` and `<UiIcon name="refresh" spin={busy}/>` (P11). `usage.css`:
`.usage-card .button.icon { display: inline-flex; align-items: center; justify-content: center; padding: 4px 6px; }`.

## Interfaces

```ts
// src/renderer/src/icons/UiIcon.tsx
export type UiIconName = 'unhide' | 'remove' | 'trash' | 'back' | 'open' | 'reveal' | 'source' | 'refresh' | 'vscode'
export function UiIcon({ name, spin }: { name: UiIconName; spin?: boolean }): React.JSX.Element

// src/renderer/src/spaces/deleteModel.ts (add)
export function openSessionsHint(n: number): string | null
export function statesErrorNote(message: string): string

// src/renderer/src/panel/files/PreviewHead.tsx
export interface PreviewHeadProps {
  pathText: string          // shown.text
  pathTitle: string         // data?.path ?? preview.asked
  outside: boolean          // shown.outside
  actions: boolean          // today's .fp-actions condition
  openable: boolean
  openRefusedReason: string | null
  markdown: boolean         // text && isMarkdownPath(data.path)
  showSource: boolean
  onBack(): void
  onOpen(): void
  onReveal(): void
  onToggleSource(): void
}
export function PreviewHead(props: PreviewHeadProps): React.JSX.Element
```

No change to `src/shared/contracts.ts`, preload or main.

## Decisions

Follows 422 (inline SVG, no icon library), 1041-1046 and 1055 (hidden rows, their tooltips and confirm texts), 249 (no Copy in the Files preview).
Replaces the visible labels of 1047 (`Unhide` · `Remove` · `Trash` stay as the aria-labels and tooltips). Choices by waldo, 2026-11-20:

| P | Choice | Answer |
|---|---|---|
| P1 (1076) | Remove icon on a hidden row | Plain X (option B of the mockup). Eye for Unhide, trash can for Trash. |
| P2 (1077) | Hidden-row icon visibility | Always visible, as the words were; not hover-only. |
| P3 (1078) | Open sessions on a hidden row | A muted hint after the name: `1 open session` / `<n> open sessions`. No "Mark Done" action. |
| P4 (1079) | Confirm buttons of a hidden row | Stay words. |
| P5 (1080) | Failed load of the row states | A note under the Hidden spaces header: `Could not check the hidden spaces: <error>`. |
| P6 (1081) | Route and cut | A spec'd slice, one slice in two parts: 93a hidden rows, 93b right panel and the other Refresh buttons. |
| P7 (1082) | Reveal icon | Folder + magnifier (option A). |
| P8 (1083) | Files preview layout | Open / Reveal / Source move into the head line next to Back and the file name, on the right. |
| P9 (1084) | Extra scope | Also the "From the chat" Reveal, the Overview tab Reveal and VS Code, the diff window Refresh and the Usage card Refresh. |
| P10 (1085) | VS Code icon | VS Code-like ribbon line sketch (option A), our own stroke style. |
| P11 (1086) | Usage card busy | The refresh icon spins while busy (no spin under reduced motion), button disabled, tooltip `Refreshing…`. |
| P12 (1087) | Tooltip and label texts | As listed in B2, B5-B8: Back `Back`; Open `Open in the default app`; Reveal `Show in Finder`; Source `Show source` / `Show preview`; Refresh `Refresh`; VS Code `Open this folder in VS Code`; Unhide `Unhide`; Remove `Remove from Claunes (folder stays)`; Trash `Move to Trash`; a disabled button shows its block reason instead. |
| P13 (1088) | Details found while writing | One `UiIcon` component in a new `src/renderer/src/icons/`, created by 93a, used by 93b, so 93b runs after 93a; `ActionIcon` stays separate; the preview head is extracted to `PreviewHead.tsx` to make it testable. |

## Tests (Red first)

93a:
- `tests/uiIcon.test.ts`: `renderToStaticMarkup(UiIcon{name})` for each of the 9 names contains `class="ui-icon"`, `aria-hidden="true"`, `width="14"` and a `<path`.
- `tests/uiIcon.test.ts`: `UiIcon{name:'refresh', spin:true}` has `class="ui-icon ui-icon-spin"`; without `spin` it has no `ui-icon-spin`.
- `tests/uiIcon.test.ts`: `readFileSync(icons.css)` contains `prefers-reduced-motion: reduce` and `animation: none`.
- `tests/hiddenSpaceRowIcons.test.ts` (render `HiddenSpaceRow` with a fixture space, `state` `{ sessions: 1, folderExists: true, removeBlock: null, trashBlock: null }`): three buttons with `aria-label="Unhide"`, `aria-label="Remove"`, `aria-label="Move to Trash"`, each with an `<svg`, and none of the texts `>Unhide<`, `>Remove<`, `>Trash<`.
- same file: that state gives Remove `title="Remove from Claunes (folder stays)"` and Trash `title="Move to Trash"`, neither `disabled`.
- same file: `removeBlock` and `trashBlock` `Mark its open sessions Done first` give both buttons that title and `disabled=""`.
- same file: `state: null` gives Remove and Trash `disabled=""` with titles `Remove from Claunes (folder stays)` and `Move to Trash`.
- same file: a space with `active` of 2 summaries renders `2 open sessions` in a `sp-open` span; `active: []` renders no `sp-open`.
- `tests/spacesDeleteModel.test.ts`: `openSessionsHint(0)` null, `(1)` `1 open session`, `(3)` `3 open sessions`; `statesErrorNote('boom')` is `Could not check the hidden spaces: boom`.
- `tests/hiddenSpaceRowIcons.test.ts`: `readFileSync(SpacesSection.tsx)` no longer contains `() => undefined` in the `spaceDeleteStates()` call and contains `statesErrorNote(`.

93b:
- `tests/panelIcons.test.ts` (render `PreviewHead` with `actions: true, openable: true, markdown: true, showSource: false`): one line `fp-head` holding buttons with aria-labels `Back`, `Open`, `Show in Finder`, `Show source`, in that order; no `fp-actions`; no `>Back<`, `>Open<`, `>Reveal<`, `>Source<`.
- same file: `showSource: true` gives `aria-label="Show preview"` and `aria-pressed="true"`; `markdown: false` has no Source button.
- same file: `openable: false, openRefusedReason: 'Too large'` gives Open `disabled=""` and `title="Too large"`; `actions: false` renders only Back and the path.
- same file: `readFileSync(FilesTab.tsx)` contains `<PreviewHead`, and the "From the chat" and tree-head buttons use `name="reveal"` and `name="refresh"` (the source has no `>\s*Reveal\s*<` and no `>\s*Refresh\s*<`).
- `tests/panelOverviewVsCode.test.ts` (rewritten): `aria-label="Show in Finder"` comes before `aria-label="Open this folder in VS Code"`, both with an `<svg`; a chat contains neither label.
- `tests/usageCardView.test.ts` (rewritten 23, 24, 25, 25b): busy gives `disabled=""`, `aria-label="Refreshing…"` and `ui-icon-spin`; idle gives `aria-label="Refresh"`, no `disabled`, no `ui-icon-spin`.
- `tests/panelIcons.test.ts`: `renderToStaticMarkup` is not possible for `DiffApp` (it loads on mount), so `readFileSync(DiffApp.tsx)` contains `className="df-refresh"` and `<UiIcon name="refresh"` and not `>\s*Refresh\s*<`.

**Mutation (93a), `remove-title-ignores-block`:** in `HiddenSpaceRow.tsx` set Remove's `title` to `'Remove from Claunes (folder stays)'`
always. The test "`removeBlock` ... give both buttons that title" must fail.

**Mutation (93b), `usage-no-spin`:** in `UsageCard.tsx` pass `spin={false}`. The rewritten test 25b (busy gives `ui-icon-spin`) must fail.

## Smoke

```
H=$(mktemp -d); P=$(mktemp -d)/Test-IconSpike; mkdir -p "$P"
scripts/build-app-copy.sh --adhoc          # prints the bundle path; use it as SMOKE_APP
CLAUNES_HOME=$H CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9342
```

With `scripts/eval-window.mjs` on port 9342, on the test copy (yellow "Test copy" banner visible), fake SDK, a `Test-Icons` profile:
1. Start a session in `$P`, leave it open, hide the space, open Hidden spaces: the row shows `1 open session`, an eye, an X and a trash can; the X's
   `title` is `Mark its open sessions Done first`.
2. Unhide, mark the session Done, hide again: the hint is gone, the X's title is `Remove from Claunes (folder stays)`; click it: the confirm
   still says `Remove Test-IconSpike from Claunes? The folder and its history stay.` with word buttons.
3. Right panel, Files tab: click a file: one head line with the back arrow, the name and the three icons; for a `.md` file the `</>` toggles
   preview/source. The tree head shows the refresh icon.
4. Overview tab: the folder line shows the reveal and the VS Code icons with their tooltips (do not click VS Code).
5. Usage card (only if the test profile shows one; the fake SDK may not): the refresh icon; skip if not shown and say so.

B4 (load error) is covered by the unit tests; it is not forced in the smoke.

## Manual steps for waldo

- After landing, in his real app: hover a disabled X on a hidden row and confirm the tooltip shows the block reason.
- Check the Usage card spin on a real account (the fake SDK has no usage).

## Files

93a owns `src/renderer/src/icons/UiIcon.tsx`, `src/renderer/src/icons/icons.css`, `tests/uiIcon.test.ts`, `tests/hiddenSpaceRowIcons.test.ts`;
edits `HiddenSpaceRow.tsx` (idle buttons, hint), `SpacesSection.tsx` (statesError, note line), `spaces.css` (`.sp-act.icon` rules, `.sp-open`
needs no rule beyond `.sp-hint`), `deleteModel.ts` (two functions), `tests/spacesDeleteModel.test.ts` (new cases).

93b owns `src/renderer/src/panel/files/PreviewHead.tsx`, `tests/panelIcons.test.ts`; edits `FilesTab.tsx`, `OverviewTab.tsx`, `panel.css`,
`DiffApp.tsx`, `diff.css`, `UsageCard.tsx`, `usage.css`, `tests/usageCardView.test.ts`, `tests/panelOverviewVsCode.test.ts`.

Shared: one `STATUS.md` row per part, one row in `docs/slices/README.md`.

## Done when

Each part: `npm test`, `npm run typecheck`, `npm run build` green; its mutation fails its named test and is reverted; the smoke steps of the
part pass on a test copy; `STATUS.md` row updated; `claunes-reviewer` returns LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
