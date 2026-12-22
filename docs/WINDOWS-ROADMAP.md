# Claunes on Windows: roadmap

Not a spec. It records the cut of the Windows port and what each later spec starts from, so later spec sessions build on this instead of
on chat history. The decisions of the first slice are P1-P15 in `docs/slices/113-windows-foundation.md` (answered by Gunter for waldo on
2026-11-26). Later rows hold no decisions: each is grilled in its own spec session.

## Scope so far

- Windows x64 only (113 P2). `win32-arm64` keeps the unsupported-platform error.
- Claude first (113 P3). Codex and Copilot keep refusing Windows until their own slice re-verifies the credential-store guarantees.
- No app launch on Windows before slice (b) lands (113 P4): until then the secret run files of decision 80 are protected only by POSIX modes,
  which Windows ignores.

## The specs

| # | Spec | State | Starts from |
|---|---|---|---|
| a | Foundation: install, build, tests, the Claude binary, a report-only Windows CI job, `tests/windows-known-failures.txt` | **slice 113** | nothing |
| b | **slices 114 (private home) and 115 (Open guard)**, specs. Secrets on Windows: ACLs (or DPAPI) instead of `0600`/`0700` for every file decision 80 and slices 19b, 24, 69, 85, 112 write with a mode; the blocked file types of `src/main/files/boundary.ts` for Windows (`.exe`, `.bat`, `.cmd`, `.ps1`, `.lnk`, `.msi`, `.vbs`, ...) | not written | a |
| c | **slice 116** (116a main: coded, in review; 116b renderer after it). Terminal and shells: PowerShell start-up instead of the zsh/bash init of `src/main/terminal/shellInit.ts`; node-pty on ConPTY (`conpty.dll` and `OpenConsole.exe`, placed by node-pty's `post-install.js` in `scripts/install-windows.mjs` of 113); the login-shell PATH | 116a coded, in review; 116b after it | b |
| d | **slice 117**, done (B9 passed 2026-11-28). Packaging and launch: `electron-builder` `win` target (dir + zip, icon), the win32 Claude package in `asarUnpack`, `scripts/build-windows.mjs`, `scripts/smoke-windows.mjs`, the test-copy guards (`CLAUNES_AGENTS_APP` is the exe's folder), a hidden menu bar. Taskbar badge, keep-awake wording and fonts moved to row g | slice 117 | b, c |
| e | **slice 118** (spec, revised 2026-11-28). Updates on Windows like the Mac, directly from the release: an unsigned `-win.zip`, SHA-256 and version checks, a PowerShell helper that swaps the folder instead of `src/main/updates/helper.ts` (codesign, spctl, ditto, osascript, lsregister); no installer, no signing | slice 118, done | d |
| g | **slice 119** (119a done; 119b in review: taskbar badge). Windows UI: Ctrl shortcuts and labels instead of Cmd/⌘ (5 renderer files use `metaKey`, 20 ⌘ labels), a taskbar badge instead of the Dock badge (`src/main/overview/runtime.ts:55`), the "Keep Mac awake" wording (`SettingsScreen.tsx:84-87`), fonts (decisions 216, 515). Split off d by 117 P1 | not written | d |
| f | Codex and Copilot on Windows: `codex.exe` at `vendor/x86_64-pc-windows-msvc/bin/`, `copilot-runtime.exe` at `prebuilds/win32-x64/`; re-verify "no keychain" against Windows Credential Manager (`docs/CODEX-FACTS.md`, `docs/COPILOT-FACTS.md`) | not written | d |

Each slice from (b) on removes the files it fixes from `tests/windows-known-failures.txt`; the list only shrinks (113 P5).

**Closed risk (slice 114a, PR #72, decision 1926):** `parseUserSid` accepted only `S-1-5-21-...` SIDs, so an Entra-ID-joined PC (S-1-12-1-...) got "Claunes Agents could not start" (exit 78). It now accepts `^S-1-(5-21|12-1)(-\d+)+$`; service accounts stay refused. Not yet observed: icacls granting an S-1-12-1 SID on a real Entra-joined PC (Soren to confirm after the next release).

## Known facts (2026-11-26)

- The Claude Agent SDK, `@github/copilot-sdk` and `@openai/codex` all publish `win32-x64` and `win32-arm64` builds of the pinned versions.
- The Claude Windows package is already in `package-lock.json` through the SDK's optional dependencies.
- Windows installs without Visual Studio through `node scripts/install-windows.mjs` (113 P16, P17): `better-sqlite3` and `node-pty` ship N-API binaries for win32-x64, but the lockfile makes `npm ci` compile `better-sqlite3`. A local test (2026-11-26) started the app on Windows as a test copy with only the Claude resolver changed.
- The CI runner of decision 444 is a Mac; the Windows job of 113 runs in its own workflow `ci-windows.yml` on GitHub's hosted `windows-2025` (decision 2247; before that Gunter's Windows PC), report only, and never gates Mac CI or Release (113 P7, P9; decision 1402).
- Slice 124 (2026-11-30): Remote access tests skip on Windows (122 P23); npm test uppercases the drive letter of its cwd.
