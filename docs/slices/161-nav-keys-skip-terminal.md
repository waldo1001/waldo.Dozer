---
slice: 161
title: Back and forward leave Alt+arrows to the terminal
depends: 158a
notWith:
owns.161: tests/navKeysTerminal.test.ts
edits.161: src/renderer/src/navigation/navKeys.ts, docs/user/shortcuts.md
---

# Slice 161: Back and forward leave Alt+arrows to the terminal

`queued`, released by waldo 2026-12-10 (P1-P3 = decisions 1851-1853). Depends on: 158a (done). Decisions: 1832, 1838 (amended by P1 below), 1843, 1850; slice 119a's terminal key rules (B3, B9.4).
Owns: `tests/navKeysTerminal.test.ts`. One part, renderer only.

## Goal

On Windows, Alt+Left and Alt+Right in a Terminal tab go only to the shell (a word jump there), instead of also going Back or Forward
in Claunes. Every other Back/Forward key keeps working as slice 158a made it.

Out of scope, by name: ⌘[ and ⌘] in a terminal on the Mac (they keep going Back and Forward; a Mac shell never receives ⌘ keys);
Ctrl+[ and Ctrl+] on Windows and ⌘← ⌘→ on the Mac (already left to the terminal, see the table); the mouse side buttons and the swipe
of slice 158b; the Back and Forward buttons; the changelog.

## Verified against the code (2026-12-10, e5c1143)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `matchNavKey` on Windows matches Alt+Left / Alt+Right "always" (no target check) and Ctrl+[ / Ctrl+] | `src/renderer/src/navigation/navKeys.ts:10-13` | The clash is Alt+arrows only |
| `createNavKeyHandler` calls `matchNavKey(event, opts.windows, isTextTarget(event.target))`, then `dialogOpen`, then `preventDefault()` and `go` | `navKeys.ts:55-63` | The new check goes between the match and `dialogOpen`, before `preventDefault` |
| The handler is a bubbling `window` `keydown` listener | `src/renderer/src/navigation/NavButtons.tsx:110-111` | A key the terminal keeps and does not stop reaches it |
| xterm keeps every Windows key that is not an app-only Ctrl combo: `if (!e.ctrlKey \|\| e.metaKey \|\| e.altKey) return true` | `src/renderer/src/terminal/TerminalView.tsx` `terminalKeyGoesToShell` (slice 119a, B3) | Alt+Left/Right go to the shell |
| On Windows only a Ctrl keydown the shell keeps stops propagating; an Alt key is not stopped | `TerminalView.tsx:76` (`if (windows && verdict && e.ctrlKey && !e.metaKey && e.type === 'keydown') e.stopPropagation()`) | Today Alt+Left in a terminal does both: the shell gets it and the window listener goes Back. Ctrl+[ / Ctrl+] never reach the Back/Forward listener from a terminal |
| On the Mac every ⌘ key goes to the app, never to the shell (`if (!windows) return !e.metaKey`) | `TerminalView.tsx` `terminalKeyGoesToShell`; slice 119a B9.4 | ⌘[ / ⌘] in a terminal do not clash; out of scope |
| The terminal's hidden textarea counts as a text field, so ⌘← / ⌘→ are already skipped in a terminal | `navKeys.ts:24-31` (`isTextTarget`, comment "The terminal's hidden textarea counts") | Nothing to do on the Mac |
| Slice 157a skips the terminal for Ctrl+R with `(event.target as Element \| null)?.closest?.('.xterm')` | `src/renderer/src/overview/OverviewProvider.tsx:233` | The same test marks "in a terminal" here |
| Tests of the keys live in `tests/navKeys.test.ts` (K1-K7, slice 158a) with a plain-object `ev(key, mods)` helper | `tests/navKeys.test.ts:1-15` | This slice adds its own test file, so 158a's file stays untouched |
| The Windows sentence of the guide is the last sentence of `docs/user/shortcuts.md:7`: "Back and forward are Alt+Left and Alt+Right on Windows (and Ctrl+[ and Ctrl+])." | `docs/user/shortcuts.md:7` | P2 appends one sentence after it |
| The 158a changelog line is 197 characters, the cap is 200 (`tests/changelog.test.ts`) | `CHANGELOG.md:6` | No changelog change (P2) |

## Behaviour

1. **`isTerminalTarget(target)`** (new, exported, `navKeys.ts`): `true` when `target` is an element inside `.xterm`, i.e.
   `(target as Element | null)?.closest?.('.xterm') != null`; `false` for `null`, a plain object without `closest`, or an element outside `.xterm`.
2. **Skip rule** in `createNavKeyHandler` (`navKeys.ts`), right after `if (!direction) return` and before `dialogOpen`:
   `if (opts.windows && event.altKey && isTerminalTarget(event.target)) return`. No `preventDefault`, no `go`: the key stays with xterm and the shell.
3. Nothing else changes: Ctrl+[ / Ctrl+] on Windows, every Mac key, the dialog rule (1843), the buttons and `matchNavKey` keep their behaviour.
   On Windows, Alt+Left / Alt+Right outside a terminal (also in the message box) still go Back and Forward (decision 1838).
4. The doc comment of `matchNavKey` (`navKeys.ts:6`) gets: "Alt+Left and Alt+Right are skipped in a terminal by `createNavKeyHandler` (slice 161)."

## Interfaces

```ts
// src/renderer/src/navigation/navKeys.ts
/** Slice 161: the event comes from inside a Terminal tab (`.xterm`), as slice 157a's Ctrl+R check. */
export function isTerminalTarget(target: EventTarget | null): boolean
// createNavKeyHandler: signature unchanged
```

No change to `src/shared/contracts.ts`, the IPC, the preload or the main process.

## Decisions

Follows: 1832 (Mac keys), 1838 (Windows keys, amended by P1), 1843 (dialogs), 1850; slice 119a's terminal key rules.

- **P1** Keys skipped in a terminal: only Alt+Left and Alt+Right on Windows, while the focus is in a Terminal tab (`.xterm`). ⌘[ / ⌘] on the Mac
  keep working in a terminal; Ctrl+[ / Ctrl+] and ⌘← / ⌘→ are already left to the terminal. Amends 1838's "always". (waldo, 2026-12-10)
- **P2** User texts: the guide only, one sentence in `docs/user/shortcuts.md`; no changelog line (158a is not released yet). (waldo, 2026-12-10)
- **P3** Cut: its own slice, one part, renderer only; it does not wait for 158b. (waldo, 2026-12-10)

## Tests (Red first)

In the new file `tests/navKeysTerminal.test.ts` (plain objects, no DOM; a fake element is `{ closest: (s: string) => (s === '.xterm' ? {} : null) }`,
an outside element `{ closest: () => null }`; the handler gets `nav = { canStep: () => true, go: vi.fn() }`, `doc = () => ({ querySelector: () => null })`):

- T1 `isTerminalTarget`: the fake terminal element is `true`; the outside element, `null` and `{}` are `false`.
- T2 Windows handler, Alt+Left with the terminal target: `go` not called, `preventDefault` not called.
- T3 Windows handler, Alt+Right with the terminal target: `go` not called, `preventDefault` not called.
- T4 Windows handler, Alt+Left with the outside target: `go('back')` called once, `preventDefault` called once.
- T5 Windows handler, Ctrl+[ with the terminal target: `go('back')` called once (the handler does not skip it; xterm stops it before, slice 119a).
- T6 Mac handler (`windows: false`), ⌘[ with the terminal target: `go('back')` called once, `preventDefault` called once.
- T7 Mac handler, Alt+Left with the terminal target: `go` not called (not a Mac nav key; unchanged).

`tests/navKeys.test.ts` (K1-K7) stays unchanged and green.

**Mutation:** drop `event.altKey &&` from the skip rule. T5 must fail (Ctrl+[ from a terminal is then skipped too).

## Smoke

On the Mac only the unchanged behaviour can be checked: `scripts/build-app-copy.sh --adhoc`, then `scripts/smoke.sh <port>` with a scratch
`CLAUNES_HOME` set on the command itself, the fake SDK, a `Test-*` profile and two spaces, one with a Terminal tab open:

1. Visit space A, then space B; focus the Terminal tab of B; send ⌘[ through CDP: space A shows (⌘[ still works in a terminal on the Mac, P1).
2. Focus the message box; send ⌘[: Back still works.

The Windows rule needs a Windows copy: manual step M1.

**Manual steps (Gunter, Windows test copy, after landing):**
- M1: in a Terminal tab running PowerShell, type `echo one two three`, press Alt+Left: the shell moves the cursor or does nothing, and the space
  does NOT change. Outside the terminal (space list focused) Alt+Left goes Back. Ctrl+[ in the terminal behaves as before (stays with the shell).

## User guide and changelog

- `docs/user/shortcuts.md` line 7: append after "Back and forward are Alt+Left and Alt+Right on Windows (and Ctrl+[ and Ctrl+])." the sentence
  `In a Terminal tab, Alt+Left and Alt+Right go to the shell.`
- `CHANGELOG.md`: no line (P2).

## Files

- Owned: `tests/navKeysTerminal.test.ts`.
- Edits: `src/renderer/src/navigation/navKeys.ts` (rule 1, rule 2, the doc comment), `docs/user/shortcuts.md` (one sentence), `docs/slices/STATUS.md` (own row, at landing).

## Done when

README rules, the `STATUS.md` row `done`, the review by `claunes-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
