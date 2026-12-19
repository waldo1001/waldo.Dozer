---
slice: 197
title: Public README
owns.197: README.md, docs/DEVELOPMENT.md, docs/images/**, scripts/readme-screenshots.mjs, tests/readme.test.ts
edits.197: scripts/lib/sliceQueue.mjs, tests/sliceQueue.test.ts, tests/oldName.test.ts, tests/remoteInlineView.test.ts, .claude/skills/dozer-slice/SKILL.md
---

# Slice 197: Public README

`queued`, released by waldo 2026-12-19 (P<n> = decision 2211+n). Depends on: nothing. May run beside 196 and 198. Decisions: 38, 2141, 2159; 2212-2218 (P1-P7 below). Owns: see the frontmatter.

One of the three go-public slices (196 scan, 197 README, 198 guide); the go-live checklist is in `196-go-public-scan.md`.

## Goal

Someone who lands on the GitHub page understands what Dozer is, why it is called that, what it needs, how to install it, what it does with their data and what they may expect from waldo; three screenshots show it. The 828-line developer log that is the README today moves unchanged to `docs/DEVELOPMENT.md`, and every rule that pointed slices at `README.md` points there.

Out of scope: the scan (196); the user guide (198); the theme or app code; making the repo public.

## Verified against the code (2026-12-19, commit ecd70c6)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| README.md is the per-slice developer log, 828 lines; line 4 says "Private and not for distribution (see `DECISIONS.md`, decision 38)" | `wc -l README.md`; `README.md:3-4` | Moved to `docs/DEVELOPMENT.md`; that line goes (P2) |
| `LICENSE` is MIT, copyright Eric Wauters (waldo); `TRADEMARK.md` lists the marks and says Dozer is "not made, endorsed or supported by" Anthropic, OpenAI, GitHub | `LICENSE:1-3`; `TRADEMARK.md` | README links both, repeats the not-affiliated line |
| The `claude` CLI comes with the app (the SDK's bundled binary) | `docs/SDK-FACTS.md:41` ("CLI commands Dozer runs (bundled binary ...)") | README: no separate Claude Code install needed |
| Updates need `gh` installed and logged in; Windows is not signed and checks SHA-256 | `docs/user/updates.md:24,29,30` | README requirements and install |
| Release assets: `waldo.Dozer-X.Y.Z.zip` (Apple Silicon), `-intel.zip`, `-win.zip`, each with `.sha256` | `gh release view v1.0.0 -R waldo1001/waldo.Dozer` | README install section |
| `SHARED_FILES` exempts `README.md` from the overlap check | `scripts/lib/sliceQueue.mjs:12-23`; pinned in `tests/sliceQueue.test.ts:355-364` | Add `docs/DEVELOPMENT.md` beside it |
| The slice skill tells coders to update `README.md` as the dev log | `.claude/skills/dozer-slice/SKILL.md:87,92` | Point to `docs/DEVELOPMENT.md` |
| A test reads the dev log from `README.md` | `tests/remoteInlineView.test.ts:572-577` | Read `docs/DEVELOPMENT.md` |
| `oldName.test.ts` allows the old name in `README.md` | `tests/oldName.test.ts:31` | Same entry for `docs/DEVELOPMENT.md`; `README.md` keeps its entry only if the new text names Claunes |
| The test-copy banner is a block inside the sidebar, text `TEST_COPY_BANNER` | `src/renderer/src/shell/Layout.tsx:104-108`, class `test-copy-banner`; `src/shared/testCopy.ts:7` | Hidden by CSS only in the capture (P6) |
| A test copy can be driven through its debugging port; `scripts/eval-window.mjs` evaluates JS in the main window | `scripts/smoke.sh:1-10` (`SMOKE_KEEP=1`); `scripts/eval-window.mjs:1-15` | The screenshot script uses the same port |
| `Page.captureScreenshot` is used on browser views, not yet on the hidden main window | `scripts/probe-browser-dark.mjs:101` | Probe P-1 first |
| Fake SDK: a prompt with "permission" asks to run Bash (a Needs me item); any other text gives a streamed markdown reply | `src/main/sessions/devFakeSdk.ts:13,22` | Demo content for the screenshots |
| The bundle ships `docs/user` and `CHANGELOG.md`, not `README.md` | `.github/workflows/ci.yml:14` comment; `electron-builder.yml` | README is not in the app: nothing visible to the user |

## Probe P-1 (step 1, before any other code)

`scripts/readme-screenshots.mjs --probe`: start a test copy (`DOZER_HOME=$(mktemp -d) SMOKE_KEEP=1 scripts/smoke.sh 9341`), connect to the main window's CDP target, call `Page.captureScreenshot` with `format: 'png'`, write it to the scratch folder, print its width and height and whether more than 5 % of the sampled pixels differ from the first pixel (not blank). PASS when the PNG is not blank. Record the result in `docs/SDK-FACTS.md` (one bullet under Electron facts, with the date and Electron version). FAIL: stop the slice and report to the session; do not fall back to showing the window.

## Behaviour

1. **Move (P2).** `git mv README.md docs/DEVELOPMENT.md` (keeps history). In it, replace lines 1-4 with `# Dozer: development log` and one line `What each slice added, newest at the bottom. The user guide is docs/user/; the specs are docs/slices/.`; nothing else in it changes.
2. **Pointers.** `SHARED_FILES` in `scripts/lib/sliceQueue.mjs` gets `'docs/DEVELOPMENT.md'` after `'README.md'` (both stay); the pinned list in `tests/sliceQueue.test.ts` likewise. `.claude/skills/dozer-slice/SKILL.md:87` says `update docs/DEVELOPMENT.md (what the app does now and what to try)`, `:92` lists `docs/DEVELOPMENT.md` instead of `README.md`, and `:42` says `the foundations in docs/DEVELOPMENT.md`. `tests/remoteInlineView.test.ts:574` reads `docs/DEVELOPMENT.md`. `tests/oldName.test.ts:31` gets the same entry for `docs/DEVELOPMENT.md`.
3. **New README.md (P3)**, written for people who want to try Dozer, these headings in this order, nothing claimed that `docs/user/`, `TRADEMARK.md`, `LICENSE` or the release does not support:
   - `# Dozer`, then one line: `One window for all your Claude Code sessions, across several Claude accounts.`
   - the three screenshots (rule 5), each with a one-line caption.
   - `## Why "Dozer"?` with exactly (P4): `Dozer is one of the crew of the Nebuchadnezzar in The Matrix, the people on the ship who keep watch while the others are jacked in. This app does the same for your Claude sessions: one window, many sessions running, and you keep watch over all of them.`
   - `## What it does`: 6 to 10 bullets, each naming a feature with a link to its `docs/user/` page (sessions and chats, Needs me, several accounts and profiles, spaces, schedules, linking sessions, the built-in browser, the archive, Codex, Copilot and local model accounts).
   - `## Requirements`: macOS on Apple Silicon or Intel, or Windows x64; a Claude account (or the other account types the guide names); the `claude` CLI is included; `gh` installed and logged in for updates.
   - `## Install`: download from the Releases page (link `https://github.com/waldo1001/waldo.Dozer/releases/latest`), which zip for which machine, check the `.sha256`; Mac: unzip and move `Dozer.app` to `/Applications` (signed and notarized); Windows: unzip anywhere, not signed (SmartScreen may warn); then link `docs/user/getting-started.md`.
   - `## Your data`: data stays on your machine in `~/.dozer` (Windows `%USERPROFILE%\.dozer`); no telemetry; the only network calls of the app itself, as a list: the update check through your own `gh`, the built-in browser, Remote access over your own ssh when switched on, and a Local model account's own server. Each Claude account logs in with the `claude` CLI in its own folder; Dozer never reads or sends your login.
   - `## Status and contributing` with exactly (P7): `A personal project, shared as is, with no support promised. Issues are welcome; open an issue before a pull request, so we can agree on it first.`
   - `## How it is built`: two or three sentences: Electron, React and TypeScript on the Claude Agent SDK, built slice by slice with Claude; links to `docs/DEVELOPMENT.md`, `docs/slices/README.md` and `DECISIONS.md`.
   - `## License and trademarks`: MIT, link `LICENSE`; names and logos per `TRADEMARK.md`; and exactly: `Dozer is not made, endorsed or supported by Anthropic, OpenAI or GitHub.`
4. **Style.** No em dash or en dash anywhere in `README.md`. Relative links for files in the repo. No mention of iFacto, Dynex, customers or colleagues.
5. **Screenshots (P5, P6).** `node scripts/readme-screenshots.mjs` builds nothing: it uses `SMOKE_APP` when set, else the `dist` build `scripts/smoke.sh` makes. It starts a test copy with a fresh `DOZER_HOME=$(mktemp -d)`, `DOZER_FAKE_SDK=1`, `SMOKE_KEEP=1`, a window of 1440 x 900 (CDP `Emulation.setDeviceMetricsOverride` if the window cannot be sized), then through `window.dozer.*` over CDP creates: a Claude account `Test-Work` and a Local model account `Test-Local` (address `http://127.0.0.1:9`, never contacted for the picture), a profile `Test-Demo` on `Test-Work`, a space `Demo` on a scratch folder, and three sessions: `Plan the release` (prompt `Draft a release checklist for version 2.0`), `Fix the login test` (prompt `permission`), `Tidy the docs` (prompt `permission`). Right before each capture it evaluates `document.head.insertAdjacentHTML('beforeend','<style>.test-copy-banner{display:none}</style>')`. It writes, overwriting: `docs/images/chat.png` (the `Plan the release` chat with the sidebar), `docs/images/needs-me.png` (the Needs me queue with the two waiting sessions), `docs/images/accounts.png` (Settings, the accounts list). It then stops only its own pid, as `smoke.sh` does, and prints the three paths. It never touches `~/.claude`, `~/.dozer`, `/Applications` or a running Dozer. If an account cannot be created without a login, use the first account type the test copy accepts and say so in the PR.
6. The README embeds the images as `![<caption>](docs/images/<name>.png)`; each PNG is at most 600 KB (resize with `sips -Z 1600` if larger).

## Interfaces

```
node scripts/readme-screenshots.mjs [--probe] [--port <n>]     # default port 9341; exit 0 ok, 1 failed step (stderr names it), 2 usage
```

## Decisions

Follows 38 (in force; README makes no claim about approval), 2141 (the name), 2159.

- P1. Part of the go-public work, three parallel slices (see 196 P8). (waldo, 2026-12-19)
- P2. The developer log moves unchanged to `docs/DEVELOPMENT.md` with `git mv`; slices keep writing to it. (waldo)
- P3. The README is for users, with an honest scope; developers get a short "How it is built". (waldo)
- P4. The "Why Dozer?" text is the crew wording above. (waldo)
- P5. Three screenshots: a chat with the sidebar, Needs me with two waiting sessions, the accounts in Settings with two accounts of different types. (waldo)
- P6. Screenshots by a script from a scratch test copy with the fake SDK; the banner is hidden by one CSS rule in that copy only, right before the capture; the app code does not change. (waldo)
- P7. Contributing text: issues welcome, open an issue before a pull request, no support promised. (waldo)

The README is not in the app bundle, so there is no changelog line (a fact, see the verification table).

## Tests (Red first)

`tests/readme.test.ts`:
- `README.md` starts with `# Dozer\n`.
- It has the headings of rule 3 in that order (`## Why "Dozer"?`, `## What it does`, `## Requirements`, `## Install`, `## Your data`, `## Status and contributing`, `## How it is built`, `## License and trademarks`).
- It contains the literal P4 paragraph, the literal P7 paragraph and `Dozer is not made, endorsed or supported by Anthropic, OpenAI or GitHub.`
- It does not contain `Private and not for distribution`, `iFacto`, `Dynex`, U+2014 (em dash) or U+2013 (en dash).
- Every relative link target (`](path)` not starting with `http`) exists in the repo.
- Every `docs/images/*.png` it embeds exists and is at most 600 KB.
- `docs/DEVELOPMENT.md` exists, starts with `# Dozer: development log`, and contains the slice paragraph heading `## Setup injection and the session manager (slice 14b, decisions 62-64)` (proof it is the moved log).
- `SHARED_FILES` includes `docs/DEVELOPMENT.md` (in `tests/sliceQueue.test.ts`, the pinned list).

Mutation: remove `'docs/DEVELOPMENT.md'` from `SHARED_FILES`; the pinned-list test in `tests/sliceQueue.test.ts` must fail.

## Smoke

`DOZER_HOME=$(mktemp -d) node scripts/readme-screenshots.mjs --probe` (P-1), then `node scripts/readme-screenshots.mjs` and open the three PNGs: no yellow banner, no real names, the demo sessions visible. Only scratch homes, `Test-*` names, the fake SDK.

## User guide and changelog

Nothing visible to the user (the README is not in the app).

## Files

Owned and edited: see the frontmatter. Shared one-line edits: `docs/SDK-FACTS.md` (the P-1 bullet), `docs/slices/STATUS.md` row. If 196 or 198 lands first and wrote a paragraph into `README.md`, move it into `docs/DEVELOPMENT.md` on rebase.

## Done when

The README rules of `docs/slices/README.md`, the `STATUS.md` row `done`, a LAND from `dozer-reviewer` (who reads the README as a newcomer and checks each claim against the guide), then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
