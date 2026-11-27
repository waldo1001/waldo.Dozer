---
slice: 119
title: Windows UI: Ctrl, taskbar badge, wording, fonts
parts: 119a, 119b
depends: 117a
owns.119a: src/renderer/src/lib/platformKeys.ts, tests/platformKeys.test.ts, tests/shortcutsWindows.test.ts, tests/terminalKeysWindows.test.ts, tests/keepAwakeWording.test.ts, tests/themeFontsWindows.test.ts
edits.119a: src/renderer/src/overview/shortcuts.ts, src/renderer/src/workspace/tabShortcuts.ts, src/renderer/src/panel/panelState.ts, src/renderer/src/chat/Composer.tsx, src/renderer/src/chat/backticks.ts, src/renderer/src/terminal/TerminalView.tsx, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/overview/NeedsMe.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/usage/UsagePanelButton.tsx, src/renderer/src/workspace/TabStrip.tsx, src/renderer/src/shell/SettingsScreen.tsx, src/shared/themes.ts, docs/slices/STATUS.md
owns.119b: src/main/overview/taskbarBadge.ts, src/renderer/src/overview/TaskbarBadge.tsx, src/renderer/src/overview/badgeImage.ts, tests/taskbarBadge.test.ts, tests/badgeImage.test.ts
edits.119b: src/main/overview/runtime.ts, src/main/ipc/settings.ts, src/shared/contracts.ts, src/renderer/src/overview/OverviewProvider.tsx, docs/SDK-FACTS.md, docs/WINDOWS-ROADMAP.md, README.md, docs/slices/STATUS.md
---

# Slice 119: Windows UI: Ctrl, taskbar badge, wording, fonts

`queued`, released by Gunter for waldo 2026-11-26. Depends on: 117a (Windows main process: env, window). Decisions: 24, 26, 99, 135, 216, 515, 348, 355, and the Windows decisions 1298-1358 stand;
1359-1368 (P1-P10 below, in order) add to them (P5 amends 216 and 515). Owns: see the frontmatter. Parts 119a (renderer), then 119b (taskbar badge). Sixth slice of the Windows
port (`docs/WINDOWS-ROADMAP.md`, row g).

## Goal

On Windows every Cmd shortcut works as the same Ctrl shortcut and every label says so (`Ctrl+Shift+N`); in the Terminal tab only app-only Ctrl combos reach
the app, Ctrl+C copies a selection and Ctrl+V pastes; Settings says "Keep PC awake"; the UI and mono fonts fall back to Segoe UI and Cascadia Mono/Consolas
instead of Arial; and the taskbar button shows a red badge with the number of sessions waiting for you. The Mac is unchanged.

Out of scope, by name: Windows font choices in the theme picker (P5); remapping any shortcut beyond Cmd→Ctrl (P1); the Dock badge on the Mac; jump lists and
taskbar progress.

## Verified against the code (2026-11-26, main at 89a0955)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| App shortcuts test `metaKey`: Cmd+Shift+N chat, Cmd+Shift+B brain, Cmd+1..9, Cmd+K, Cmd+., Cmd+N | `src/renderer/src/overview/shortcuts.ts:12-30` | B1 replaces `metaKey` with `primaryKey(event)`. |
| Tab shortcuts: Ctrl+Tab/Ctrl+Shift+Tab, then `if (!metaKey \|\| ctrlKey) return null`, Cmd+Alt+arrows, Cmd+Shift+[ ] D, Cmd+T | `src/renderer/src/workspace/tabShortcuts.ts:6-22` | On Windows Ctrl is both: Ctrl+Tab stays first (B1). |
| Panel toggle Cmd+\\ | `src/renderer/src/panel/panelState.ts:54-62` | B1. |
| Composer: Cmd/Ctrl+Shift+A attach (already either), Cmd+Shift+V plain paste (meta only), Enter action sends on meta or ctrl | `src/renderer/src/chat/Composer.tsx:124,214,248`; `chat/backticks.ts:167-170` | B1 for line 214; 124 and 248 already work. |
| The terminal lets every Cmd key through to the app: `attachCustomKeyEventHandler((e) => !e.metaKey)` | `src/renderer/src/terminal/TerminalView.tsx:57` | B3. |
| ⌘ labels: `CODE_BLOCK_HINT` ('…⌘Enter sends'), `New chat (⌘⇧N)`, Needs me `⌘{i + 1}`, `New session (⌘N)`, `Show or hide the panel (⌘\\)`, TabStrip titles (⌘T, ⌘⇧D), Composer attach title `Attach files (⌘⇧A)` | `chat/backticks.ts:20`, `chats/ChatsSection.tsx:45`, `overview/NeedsMe.tsx:74`, `spaces/SpacesSection.tsx:246`, `usage/UsagePanelButton.tsx:6`, `workspace/TabStrip.tsx:161,169`, `chat/Composer.tsx:268` | B2. |
| The Dock badge: `waitingCount` (waiting Claunes sessions, decision 24), set only on darwin | `src/main/overview/dockBadge.ts:3-12`, `overview/runtime.ts:53-56` | 119b adds the Windows overlay from the same count. |
| Keep Mac awake card: title, explanation, checkbox text | `src/renderer/src/shell/SettingsScreen.tsx:84-95` | B4. |
| Font stacks: `FONT_UI = '-apple-system, BlinkMacSystemFont, sans-serif'`, `FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'`, `FONT_POPPINS`, `FONT_MENLO`, `FONT_ANDALE` | `src/shared/themes.ts:43-48`; picker entries `src/shared/themeRecipe.ts:37-73` | B5 appends Windows fallbacks before the generic family. |
| SDK-FACTS: only `system-ui` and `BlinkMacSystemFont` reach the Mac system font; `-apple-system` alone is not resolved by this Chromium | `docs/SDK-FACTS.md:670-672` | B5 keeps `BlinkMacSystemFont` first; Windows names come after the Mac ones. |
| The API is `api.<group>.<method>` over IPC with fixed groups; events through `emitEvent`; `settings` group has `get` and `update` | `src/shared/ipc.ts:1-30`, `src/shared/contracts.ts:864-868`, `src/main/ipc/settings.ts:17` | 119b adds `settings.setTaskbarBadge` (add-only) and the event `overview:waiting-count`. |
| The renderer's root overlays mount in `OverviewProvider` (QuitDialog) | `src/renderer/src/overview/OverviewProvider.tsx:214` | `<TaskbarBadge />` mounts beside it. |

## Behaviour

### 119a: renderer

**B1. One modifier** (`src/renderer/src/lib/platformKeys.ts`, P1). `isWindowsRenderer(ua = navigator.userAgent)`: true when `ua` contains `Windows`.
`primaryKey(e, windows = isWindowsRenderer())`: `e.ctrlKey && !e.metaKey` on Windows, `e.metaKey && !e.ctrlKey` elsewhere. Every Cmd check above uses it,
with the rest of each rule unchanged. In `matchTabShortcut` the Ctrl+Tab rule stays first, and on Windows the "no other modifier" guard becomes
`!primaryKey(e)` (Ctrl is the primary key there). `shortcuts.ts` and `tabShortcuts.ts` still never both match (their existing test, now run for both platforms).

**B2. Labels** (P2). `shortcutLabel(keys, windows?)` with `keys` an array of `'primary' | 'shift' | 'alt' | <key>`: Mac `⌘`, `⇧`, `⌥` joined without separator
(`⌘⇧N`, as today); Windows `Ctrl`, `Shift`, `Alt` and the key joined by `+` (`Ctrl+Shift+N`). Every label of the table uses it: e.g. `New chat (Ctrl+Shift+N)`,
`Show or hide the panel (Ctrl+\)`, Needs me keys `Ctrl+1`…`Ctrl+9`, and on Windows `CODE_BLOCK_HINT` reads `Code block: Enter adds a line, Ctrl+Enter sends`.
The Mac strings stay byte-identical.

**B3. Terminal keys on Windows** (P3, `TerminalView.tsx`). The handler returns `false` (xterm ignores the key, the app gets it) on Windows for: Ctrl+1..9,
Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+N, Ctrl+Shift+B, Ctrl+Shift+D, Ctrl+Shift+[, Ctrl+Shift+], Ctrl+\\. Ctrl+C with `term.hasSelection()` copies
`term.getSelection()` to the clipboard, clears the selection and returns `false`; without a selection it returns `true` (the shell gets ^C). Ctrl+V returns
`false` so the browser's paste reaches xterm's own paste handling. Every other Ctrl key returns `true` (the shell gets it: Ctrl+K, Ctrl+N, Ctrl+T, Ctrl+.).
On the Mac the handler stays `(e) => !e.metaKey`. Exported as `terminalKeyGoesToShell(e, hasSelection, windows)` for the tests.

**B4. Keep awake wording** (P6, `SettingsScreen.tsx`). On Windows: aria-label and title `Keep PC awake`; text `Keeps this PC from going to sleep while a session or
subagent is working, so the work finishes. It may sleep again 30 seconds after everything is done or waiting for you. The screen still turns off as usual, and
closing the lid can still put the PC to sleep.`; checkbox `Keep this PC awake while sessions work`. The Mac text unchanged.

**B5. Font fallbacks** (P5, `src/shared/themes.ts`). Exactly:
`FONT_UI = '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif'`;
`FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, "Cascadia Mono", Consolas, monospace'`;
`FONT_POPPINS = '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", sans-serif'`;
`FONT_MENLO = 'Menlo, "Cascadia Mono", Consolas, monospace'`; `FONT_ANDALE = '"Andale Mono", Menlo, "Cascadia Mono", Consolas, monospace'`.
The picker entries of `themeRecipe.ts` are unchanged (they reach these constants or fall back to the generic family).

### 119b: taskbar badge

**B6. Count** (`src/main/overview/taskbarBadge.ts`, P4). On `win32` only, `startOverview`'s `refreshBadge` also emits `overview:waiting-count`
`{ count: waitingCount(...) }` to all windows when the count changed (and once when a window finishes loading, so a reload redraws it).

**B7. Image** (`src/renderer/src/overview/badgeImage.ts`, P7, P8). `badgeText(count)`: `''` for 0, `'1'`…`'9'`, `'9+'` above 9. `drawBadge(count, dpr)`: a canvas
of `16 × dpr` square, a filled circle `#C42B1C` touching the edges, the text in white, `bold ${(text.length > 1 ? 8.5 : 11) * dpr}px "Segoe UI", sans-serif`,
centred; returns `canvas.toDataURL('image/png')`. `badgeDescription(count)`: `1 session waiting for you` / `<n> sessions waiting for you`.
`<TaskbarBadge />` (mounted in `OverviewProvider` beside `<QuitDialog />`) listens to `overview:waiting-count` and calls
`api.settings.setTaskbarBadge(count > 0 ? drawBadge(count, devicePixelRatio) : null, badgeDescription(count))`; on non-Windows it renders nothing and listens to nothing.

**B8. Set it** (`settings.setTaskbarBadge(png: string | null, description: string)` in `src/main/ipc/settings.ts`, P4). Not `win32`: resolves, does nothing.
`null`: `setOverlayIcon(null, '')` on the main window. Otherwise the value must start with `data:image/png;base64,` and be at most 65,536 characters, else it
throws `Bad badge image`; `nativeImage.createFromDataURL(png)` and `mainWindow().setOverlayIcon(image, description)`; `description` is cut to 100 characters.

**B9. Docs.** SDK-FACTS "Taskbar badge (slice 119)" with what M1 shows; `docs/WINDOWS-ROADMAP.md` row g: "slice 119"; `README.md`: the Windows shortcuts
are the Mac's with Ctrl.

## Interfaces

```ts
// src/renderer/src/lib/platformKeys.ts
export function isWindowsRenderer(ua?: string): boolean
export function primaryKey(e: { metaKey: boolean; ctrlKey: boolean }, windows?: boolean): boolean
export type LabelKey = 'primary' | 'shift' | 'alt' | string
export function shortcutLabel(keys: LabelKey[], windows?: boolean): string
// src/renderer/src/terminal/TerminalView.tsx (exported for tests)
export function terminalKeyGoesToShell(e: { key: string; code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }, hasSelection: boolean, windows: boolean): boolean | 'copy'
// src/renderer/src/overview/badgeImage.ts
export function badgeText(count: number): string
export function badgeDescription(count: number): string
export function drawBadge(count: number, dpr: number, doc?: Document): string
// src/shared/contracts.ts (add-only)
settings.setTaskbarBadge(png: string | null, description: string): Promise<void>
// event 'overview:waiting-count': { count: number }
```

## Decisions

Followed: 24, 26, 99, 135, 348, 355, 1298-1358. Answers by Gunter for waldo (decision 1298), 2026-11-26:

- **P1** On Windows every Cmd shortcut is the same Ctrl shortcut (one helper); Ctrl+Tab stays next tab.
- **P2** Windows labels read `Ctrl+Shift+N`; the Mac keeps ⌘⇧N.
- **P3** In the Windows terminal only app-only combos go to the app (Ctrl+1..9, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Shift+N/B/D/[/], Ctrl+\\); Ctrl+C copies a
  selection, else interrupts; Ctrl+V pastes; every other Ctrl key goes to the shell.
- **P4** Windows shows the waiting count as a taskbar overlay icon.
- **P5** Font stacks get Windows system fallbacks (Segoe UI Variable, Segoe UI; Cascadia Mono, Consolas); nothing bundled; amends 216 and 515 to "macOS fonts
  plus Windows system fallbacks". No Windows picker fonts.
- **P6** Windows shows "Keep PC awake" wording; the Mac text stays.
- **P7** The badge is drawn by the renderer on a canvas and sent as a PNG to main.
- **P8** The badge is a red circle (#C42B1C) with a white bold number (1-9, 9+).
- **P9** Two parts: 119a (renderer), then 119b (badge).
- **P10** Depends on 117a.

## Tests (Red first)

119a:
- `tests/platformKeys.test.ts`: `isWindowsRenderer('Mozilla/5.0 (Windows NT 10.0; Win64; x64) … Electron/45.2.3')` → true; a Mac UA → false.
- `primaryKey({ metaKey: false, ctrlKey: true }, true)` → true; `({ metaKey: true, ctrlKey: false }, true)` → false; `({ metaKey: true, ctrlKey: false }, false)` → true.
- `shortcutLabel(['primary','shift','N'], false)` → `'⌘⇧N'`; `(…, true)` → `'Ctrl+Shift+N'`; `shortcutLabel(['primary','\\'], true)` → `'Ctrl+\\'`.
- `tests/shortcutsWindows.test.ts`: with `windows: true`, Ctrl+K → switcher, Ctrl+3 → needs-me 2, Ctrl+Shift+N → new-chat, Ctrl+. → stop; Cmd+K → null.
- same: `matchTabShortcut` on Windows: Ctrl+Tab → next-tab, Ctrl+Shift+Tab → prev-tab, Ctrl+T → new-tab, Ctrl+Shift+D → toggle-split, Ctrl+Alt+ArrowLeft → focus-pane 0.
- same: for every key combo of both tables on Windows, at most one of `matchShortcut` and `matchTabShortcut` is non-null.
- same: the existing Mac tests of both files still pass unchanged (run with `windows: false`).
- `tests/terminalKeysWindows.test.ts`: on Windows Ctrl+3 → false (app), Ctrl+K → true (shell), Ctrl+C with selection → `'copy'`, Ctrl+C without → true, Ctrl+V → false, Ctrl+Shift+N → false, Ctrl+Shift+A → true; on the Mac Cmd+K → false and Ctrl+K → true (today's rule).
- `tests/keepAwakeWording.test.ts`: the card on a Windows UA renders `Keep PC awake` and `Keep this PC awake while sessions work`; on a Mac UA the current strings.
- `tests/themeFontsWindows.test.ts`: the five constants equal B5 exactly; in each, every Mac name comes before the first Windows name.
- the label strings: with `windows: true`, `CODE_BLOCK_HINT` resolves to `'Code block: Enter adds a line, Ctrl+Enter sends'`; NeedsMe renders `Ctrl+1` for the first row.

119b:
- `tests/badgeImage.test.ts`: `badgeText(0)` → `''`, `(1)` → `'1'`, `(9)` → `'9'`, `(10)` → `'9+'`; `badgeDescription(1)` → `'1 session waiting for you'`, `(3)` → `'3 sessions waiting for you'`.
- `drawBadge(3, 2, fakeDocument)` → the fake canvas is 32 × 32, `fillStyle` `#C42B1C` for the arc, then `#FFFFFF` and font `bold 22px "Segoe UI", sans-serif` for `'3'`; returns the fake's `toDataURL('image/png')`.
- `tests/taskbarBadge.test.ts`: `setTaskbarBadge` on `darwin` → no `setOverlayIcon` call; on `win32` with `null` → `setOverlayIcon(null, '')`; with `'data:image/png;base64,AAA'` → `createFromDataURL` then `setOverlayIcon(image, desc)`; with `'data:image/svg+xml;…'` → throws `Bad badge image`; 65,537 chars → throws; a 150-char description is cut to 100.
- same: `refreshBadge` on `win32` emits `overview:waiting-count` with the count only when it changed (two equal summaries → one event).

**Mutations.** 119a M1: make `primaryKey` return `e.metaKey` on Windows; the Ctrl+K switcher test must fail. 119b M2: make `badgeText(10)` return `'10'`;
its test must fail.

## Smoke

On the Mac (each part): `scripts/smoke.sh` as in every slice (scratch home and `--user-data-dir`, `CLAUNES_TEST_COPY=1`, fake SDK): Cmd+K opens the switcher,
the tooltips still show ⌘, Settings shows "Keep Mac awake", the Dock badge counts a waiting fake session (no Mac regression).

## Manual steps for Gunter

- **M1** (after 119b on a Windows build of 117, not blocking): Ctrl+K opens the switcher, Ctrl+1 jumps to the first Needs me session, tooltips read
  `Ctrl+Shift+N`; in the Terminal tab Ctrl+K and Ctrl+C reach PowerShell, Ctrl+C with a selection copies, Ctrl+V pastes, Ctrl+1 switches session; Settings
  says "Keep PC awake"; the UI font is Segoe UI; a waiting fake session puts a red `1` on the taskbar button (sharp at 150% scaling), and it clears when you
  answer.

## Files

119a owns `src/renderer/src/lib/platformKeys.ts` and its four tests plus `tests/themeFontsWindows.test.ts`; one-concern edits: the twelve renderer files of the
frontmatter (Cmd checks through `primaryKey`, labels through `shortcutLabel`, `terminalKeyGoesToShell`, the keep-awake strings) and `src/shared/themes.ts` (B5),
`docs/slices/STATUS.md` (row 119a).
119b owns `src/main/overview/taskbarBadge.ts`, `src/renderer/src/overview/{TaskbarBadge.tsx,badgeImage.ts}`, `tests/{taskbarBadge,badgeImage}.test.ts`; one-concern
edits: `overview/runtime.ts` (the win32 emit in `refreshBadge`), `ipc/settings.ts` (`setTaskbarBadge`), `src/shared/contracts.ts` (add-only: the method and the
event), `OverviewProvider.tsx` (mount), `docs/SDK-FACTS.md`, `docs/WINDOWS-ROADMAP.md` (row g), `README.md`, `docs/slices/STATUS.md` (row 119b).

## Done when

Each part: tests green on the Mac, its mutation fails its named test, the Mac smoke passes, `STATUS.md` row `review (branch <name>)`, `claunes-reviewer`
returned LAND, then the coder lands and sets the row to `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions. (Gunter for waldo, decision 1298.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (`setOverlayIcon`
  and `createFromDataURL` are documented Electron APIs; their look on Windows is M1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
