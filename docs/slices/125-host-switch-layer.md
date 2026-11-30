---
slice: 125
title: Host switch menu above the sidebar
parts: 125
depends: 122
notWith:
owns.125: tests/remoteSwitchLayer.test.ts
edits.125: src/renderer/src/remote/remote.css, docs/slices/STATUS.md
---

# Slice 125: Host switch menu above the sidebar

`queued`. Depends on: 122 (done). Decisions: 1480-1482 (P1-P3 below). Owns: `tests/remoteSwitchLayer.test.ts`; edits
`src/renderer/src/remote/remote.css`.

## Goal

The open menu of the host switch at the top of the sidebar (slice 122d) is readable: the sidebar sections below it (NEEDS ME, CHATS
and the rest) no longer paint over it. Released as 0.19.2 to both Macs.

Out of scope, by name: the menu's colours (`background: var(--surface)` stays; it is opaque in every palette), other popovers,
`src/renderer/src/theme/motion.css`.

## Verified against the code (2026-11-30, 2fec6f0)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every direct child of the sidebar gets its own layer at z-index 1, in every theme | `src/renderer/src/theme/motion.css:36-39` (`.sidebar > :not(.theme-backdrop) { position: relative; z-index: 1; }`), not under any `html[data-...]` selector | Siblings at the same z-index paint in tree order: later sections paint over earlier ones |
| The host switch is the sidebar's direct child, before the sections | `src/renderer/src/shell/Layout.tsx:56` (`<aside className="sidebar">`), `:66` (`<HostSwitch />`), `:67` (`<Sidebar ... />`) | Its open menu (absolute, `z-index: 20`, `remote.css:51-64`) only counts inside its own z-index 1 layer, so the later `Sidebar` paints over it |
| The menu's background is opaque | `remote.css:62` `background: var(--surface)`; `src/shared/themes.ts:243-247` sets `--surface` from each palette (The Matrix: `#04170b`, `themes.ts:145-148`) | Not a colour problem: no change to the background |
| waldo's screenshot (2026-11-30, The Matrix theme) | the NEEDS ME heading and the "AL Runner watch" row drawn over the menu items `This Mac`, `MacMini1`, `Manage hosts…` | The visible symptom this slice removes |
| Selector weight | `.sidebar > :not(.theme-backdrop)` counts two classes; `.sidebar > .host-switch:not(.theme-backdrop)` counts three | The new rule wins whatever order the two stylesheets load in (`remote.css` is imported by `HostSwitch.tsx:6`, `motion.css` by the theme runtime) |
| Renderer tests are source checks | `tests/remoteSwitchView.test.ts` and `tests/themeCss.test.ts` read source text; no browser in `npm test` | The test reads the CSS files (P2) |

## Behaviour

1. `src/renderer/src/remote/remote.css` gets one rule, placed right after the `.host-switch` rule (P1):
   ```css
   /* Slice 125: every sidebar child is its own z-index 1 layer (motion.css); the switch sits one layer higher so its open menu
      paints over the sections below it. */
   .sidebar > .host-switch:not(.theme-backdrop) {
     z-index: 2;
   }
   ```
2. Nothing else changes: not the menu's `z-index: 20`, not its background, not `motion.css`.

## Interfaces

None (CSS only).

## Decisions

- P1 = decision 1480 (waldo, 2026-11-30): the fix is its own rule in `src/renderer/src/remote/remote.css`, `.sidebar > .host-switch:not(.theme-backdrop) { z-index: 2; }`, so its selector outranks `motion.css` whatever the load order, and `motion.css` stays untouched.
- P2 = decision 1481 (waldo, 2026-11-30): the guard is a source check of the CSS in `npm test`, not only a smoke screenshot.
- P3 = decision 1482 (waldo, 2026-11-30): a small slice now, released at once as the next patch (0.19.2; 0.19.1 is taken by slice 124) to both Macs.

## Tests (Red first)

New file `tests/remoteSwitchLayer.test.ts` (P2), reading files with `readFileSync`:

- "the host switch sits one layer above the other sidebar children": read `src/renderer/src/remote/remote.css`; find the rule whose selector is exactly `.sidebar > .host-switch:not(.theme-backdrop)`; its body contains `z-index: 2`.
- "the sidebar children rule it outranks is still z-index 1": read `src/renderer/src/theme/motion.css`; the rule `.sidebar > :not(.theme-backdrop)` contains `z-index: 1`; and 2 is greater than 1 (parse both numbers from the files, do not hard-code the comparison).
- "the switch is still the sidebar's direct child": read `src/renderer/src/shell/Layout.tsx`; inside `<aside className="sidebar">` the text `<HostSwitch />` comes before `<Sidebar `.

Named mutation M-a: delete the new rule from `remote.css`. "the host switch sits one layer above the other sidebar children" must fail.

## Smoke

A test copy with the fake SDK and a fake host so the switch has items:

```
H=$(mktemp -d); CLAUNES_HOME=$H CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_HOST=1 SMOKE_KEEP=1 scripts/smoke.sh 9400
C=$(mktemp -d); CLAUNES_HOME=$C CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_SSH="$PWD/scripts/fake-ssh.sh" CLAUNES_FAKE_SSH_SOCKET="$H/remote/host.sock" SMOKE_KEEP=1 scripts/smoke.sh 9401
```

In the client copy: pick the theme The Matrix in Settings, add the host `Test-Mini` (target `test@mini`), start a fake session so the
NEEDS ME or CHATS section has a row, open the switch menu, and take a screenshot over the debug port: the menu items `This Mac`,
`Test-Mini` and `Manage hosts…` are not overdrawn by the sections. Stop only your own pids; remove the scratch folders.

## Files

Owned: `tests/remoteSwitchLayer.test.ts`. Edits: `src/renderer/src/remote/remote.css` (one rule), `docs/slices/STATUS.md` (row 125).

## Done when

The STATUS row 125 is `done`, `claunes-reviewer` said LAND, the part landed, and 0.19.2 is released.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
