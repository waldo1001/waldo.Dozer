---
slice: 63
title: Claude in Chrome for sessions
parts: 63a, 63b
depends: 62
owns.63a: src/main/sessions/chrome.ts, scripts/probe-chrome.ts, tests/{argvChrome,sessionsChrome,sessionsChromeManager,profilesChrome}.test.ts
edits.63a: src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/profiles/store.ts, src/main/profiles/migrateV1.ts, src/main/ipc/profiles.ts, src/shared/contracts.ts, docs/SDK-FACTS.md
owns.63b: tests/profilesChromeSwitch.test.ts
edits.63b: src/renderer/src/profiles/ProfileForm.tsx, src/renderer/src/profiles/ProfileScreen.tsx, src/renderer/src/profiles/validation.ts
---

# Slice 63: Claude in Chrome for sessions

`now`, released by waldo 2026-11-11. Depends on: 62 (nested sessions, done; its `startNested` is the path B3 relies on). Decisions: 13, 39, 62, 63,
65, 80, 406 (the installed-copy rule of slice 50), 581 (a nested session runs on its parent's profile); 606-615 (P1-P10 below). Owns: see the frontmatter.

## Goal

A profile gets a switch "Claude in Chrome" (default off). With it on, every real session of that profile, started from the app in
/Applications, launches `claude` with `--chrome`, so it gets the `mcp__claude-in-chrome__*` browser tools of the Claude in Chrome
extension. When the bridge is not working, the chat says so once per launch.

Out of scope: a per-session override, a per-account switch, the Chrome switch for chat sessions (CHAT_TOOLS), title, usage and command-list
runs, installing or repairing the extension or the native host (that stays `claude`'s own job), a Reconnect button of our own, and
`CLAUDE_CODE_ENABLE_CFC`.

## Verified against the code (2026-11-11, commit 21555c9)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A session's options are built in `launch()`; `...setup` spreads the run-file options, including `extraArgs: { 'mcp-config': <path> }` | `src/main/sessions/manager.ts:1208`, `:1215-1240`; `src/main/setups/options.ts:203` | `--chrome` is merged into `setup.extraArgs` in `launch()`, never in `sessionSetupOptions`, so a later key cannot replace `mcp-config` |
| The command-list run uses `this.setupOptions(...)` too, with `persistSession: false` | `manager.ts:694-702` | Putting the flag in `setupOptions` would reach this run; P6 forbids it |
| A chat is built by `chatSetupOptions`, and `chat` is known in `launch()` | `manager.ts:1208`, `:1224`, `:1255-1272` | B2: chat never gets `--chrome` |
| A nested child is started on the parent's profile through `startSession(request, nested)` and then `launch()` | `manager.ts:312-354`, `:1006`; decision 581 | B3: inheritance needs no code; one test proves it |
| `argvExposure()` turns `extraArgs` `null` values into a bare `--<name>` and keeps every other key | `src/main/setups/argv.ts:91-97` | The argv test of B1 uses it as is; `chrome` has no secret |
| `updatesAllowed({ isPackaged, exePath, env })` is true only for the packaged copy whose exe is under `/Applications/Claunes Agents.app/Contents/MacOS/` and that is not a test copy | `src/main/updates/version.ts:13-16`; `src/shared/testCopy.ts:10-12` | B4 reuses it as the one rule for "the app in /Applications" |
| `notice(live, level, text)` exists; info notices are used at launch | `manager.ts:1700`, `:1209` | B4 and B5 use it |
| `onTurnResult(live, event)` runs for every `turn_result` | `manager.ts:1347`, `:1382` | B5 hooks here |
| `run.mcpServerStatus()` exists on the handle and is called with `withTimeout(..., PANEL_CALL_TIMEOUT_MS, ...)`; `PANEL_CALL_TIMEOUT_MS = 10_000` | `src/main/sessions/sdkClient.ts:27`, `:59`; `manager.ts:1565`, `:210` | B5 uses the same call and timeout |
| `McpServerStatus.status` is `'connected' \| 'failed' \| 'needs-auth' \| 'pending' \| 'disabled'` | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:1302` | B5 rule: anything but `connected`, or missing, is not connected (P9) |
| The fake SDK answers `mcpServerStatus()` with `mcpStatuses` and logs `mcpServerStatus` in `calls`; the harness reads `extraArgs['mcp-config']` | `tests/fakes/fakeSdk.ts:110-125`; `tests/fakes/sessionsHarness.ts:16-18` | The manager tests need no new fake |
| A profile setting is a field of `StoredProfile` (`profiles.json`), defaulted in `create`, copied in `update` and `hydrate`, checked in `parseNewProfile` | `src/main/profiles/migrateV1.ts:11-25`; `src/main/profiles/store.ts:155`, `:178`, `:227`; `src/main/ipc/profiles.ts:48-51` | `chromeEnabled` follows `telemetryEnabled` exactly; no DB migration |
| `Profile` and `NewProfile` live in the add-only contracts; `ProfileChanges = Partial<NewProfile> & ...` | `src/shared/contracts.ts:105-142`; `store.ts:32` | Add `chromeEnabled?: boolean` to `Profile` and `'chromeEnabled'` to the `NewProfile` Pick |
| The telemetry switch and its screen row | `src/renderer/src/profiles/ProfileForm.tsx:42`, `:151`, `:269-275`; `ProfileScreen.tsx:84-85`; `validation.ts:13`, `:28`; `onboarding.ts:25` | 63b copies these four places |
| CLI facts: flag, scope gate, manifest rewrite, per-user bridge, permissions; the M1 probe of 2026-11-12: a second account with another email also got `connected` and working tools (no pairing refusal), and `canUseTool` was called in 1 of 2 runs | `docs/SDK-FACTS.md`, "Claude in Chrome (slice 63 ...)" | No text of this slice names an account (decision 616); the approval card is checked in the installed app (M2, decision 617) |
| `~/.local/bin/claude --version` = 2.1.322; bundled `claude --version` = 2.1.318; the global manifest points at `~/.claunes/accounts/2b519acc-.../claude/chrome/chrome-native-host`, which runs `~/.local/bin/claude --chrome-native-host`; the other two accounts have no `chrome/` folder | commands of 2026-11-11 | P-B and P-C of the probe; why P5 restricts the flag to the installed app |

## Behaviour

### Step 1: probe (63a, before any code)

`scripts/probe-chrome.ts`, built like `scripts/probe-chat-options.ts` (rolldown to `out/probe/chrome.mjs`). It cannot run without a
claude.ai login (SDK-FACTS: scope gate), so it is a manual step for waldo (below). The coder writes the script, runs its fixture mode
(`--fixture`, no login: must print `chrome tools: none` for both runs, as recorded), and stops before B1 only if the fixture mode disagrees with SDK-FACTS.
The live mode takes `--config-dir <account dir>` and prints, per check, PASS/FAIL and one line of evidence:

- P-A: SDK `query()` with `extraArgs: { chrome: null }`: `init.mcp_servers` holds `claude-in-chrome` (print its status at init), `init.tools` holds `mcp__claude-in-chrome__*`; after the first `result`, `mcpServerStatus()` status of `claude-in-chrome`.
- P-B: same run while Chrome's native host is the 2.1.322 `~/.local/bin/claude` started before the probe: prompt "Call mcp__claude-in-chrome__tabs_context_mcp once and reply with the number of tabs." returns a tool result without an error.
- P-C: after the run, print the `exec` line of `<config dir>/chrome/chrome-native-host` and the `path` of the global manifest (read only).
- P-D: `canUseTool` is called for the tool of P-B (log its name), and with a second account dir that is not the extension's account the status or tool result shows the pairing refusal.

waldo pastes the output; the coder records it in `docs/SDK-FACTS.md` (replace each **live: open** with the result) before landing 63a.
If P-A fails (no Chrome tools with `--chrome` in an SDK session), 63a stops and reports: the slice is BLOCKED, nothing else is built.

### B1. The flag (63a, `src/main/sessions/chrome.ts`, used in `manager.ts` `launch()`)

`launch()` computes `const chrome = chromeLaunch({ chat, chromeEnabled: profile?.chromeEnabled === true, allowed: this.deps.chromeAllowed === true })`
after `setup` is built. When `chrome === 'on'`, the options get `extraArgs: withChrome(setup.extraArgs)`, placed after `...setup` in the
`options` literal. `withChrome` returns `{ ...(extraArgs ?? {}), chrome: null }`: `mcp-config` is kept, the order of existing keys is kept.
With `'off'` or `'skipped'` the options are exactly what they are today (no `chrome` key, `extraArgs` untouched).

### B2. Which launches (P6, P3)

`chromeLaunch` returns `'off'` for a chat (`chat === true`) and when the profile switch is off or the profile is gone (`profile` undefined).
Only `launch()` calls it. The command-list run (`manager.ts:694`), title generation (`src/main/overview/titles.ts`) and the usage run
(`src/main/usage/usageRun.ts`) never pass `--chrome`; none of these files changes. A resumed, restarted or handed-over session reads its
profile at each launch, as every other profile setting does (decision 13): flipping the switch takes effect at the next launch.

### B3. Nested sessions inherit (P3)

A nested session runs on its parent's profile (decision 581), so it gets `--chrome` exactly when its parent's profile has the switch on.
No code beyond B1; a test proves it.

### B4. Only the app in /Applications (P5)

`SessionManagerDeps` gets `chromeAllowed?: boolean` (absent = false). `singleton.ts` sets it once:
`chromeAllowed: updatesAllowed({ isPackaged: app.isPackaged, exePath: process.execPath, env: process.env })` (`app` from `electron`,
`updatesAllowed` from `../updates/version`). `chromeLaunch` returns `'skipped'` when the switch is on, the session is not a chat and
`allowed` is false. Then `launch()` logs `log('info', 'sessions', 'chrome skipped: not the installed app', { sessionId })` and shows,
once per launch, `notice(live, 'info', CHROME_SKIPPED_TEXT)`:

`Claude in Chrome is on for this profile, but only the app in /Applications starts sessions with it. This copy left it off.`

### B5. Not connected notice (P4, P8, P9)

`LiveSession` gets `chromeCheck: boolean`; `launch()` sets it to `chrome === 'on'`. In `onTurnResult`, after the existing first three
lines, when `live.chromeCheck` is true: set it to false, then (not awaited, errors caught) read
`withTimeout(run.mcpServerStatus(), PANEL_CALL_TIMEOUT_MS, 'mcpServerStatus')` on the current `live.run`. When
`chromeNotConnected(statuses)` is true, `notice(live, 'info', chromeNotConnectedText())`. A timeout or error is
logged (`log('warn', 'sessions', 'chrome status unavailable', { sessionId, error })`) and shows nothing. So at most one check and one
notice per launch, success or failed turn alike.

`chromeNotConnected(statuses)`: true when no entry has `name === CHROME_SERVER` (`'claude-in-chrome'`, the name P-A confirms), or that
entry's `status !== 'connected'` (`failed`, `needs-auth`, `pending`, `disabled`).

`chromeNotConnectedText()` (no parameter, decision 616: no account is named):

`Claude in Chrome is on for this profile, but Chrome is not connected to this session. Open Chrome with the Claude extension. Connectors in the right panel shows its state.`

The check sits after the `staleResults` early return (not after the first three lines): the leftover result of an interrupted turn is not the
first real turn of the launch, so the check waits for the next `result` and then runs once.

### B6. The profile field (63a)

`chromeEnabled` on the stored and the hydrated profile. `create`: `input.chromeEnabled ?? false` (P1). `update`: copied when defined.
`hydrate`: `p.chromeEnabled ?? false`, so a `profiles.json` written before this slice reads as off. `parseNewProfile`: when present it
must be a boolean, else `ProfileError('"chromeEnabled" must be true or false.')`. A profile that switches account keeps the value.

### B7. The switch and the screen row (63b)

`ProfileForm.tsx`: a switch right after the "Export telemetry" label, same markup (`label.field.row`, `input type="checkbox" role="switch"`):
label `Claude in Chrome`, hint:

`Sessions of this profile start with --chrome and can use the browser tools of the Claude in Chrome extension. Takes effect when a session starts, and only in the app in /Applications.`

`ProfileFormValues.chromeEnabled: boolean`; `blankProfileValues` sets `false`; the form starts from `profile.chromeEnabled ?? false` and
submits it with the other values. `ProfileScreen.tsx`: after the Telemetry row, `<dt>Claude in Chrome</dt>` and
`<dd>{profile.chromeEnabled ? 'On for sessions of this profile' : 'Off'}</dd>`.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export interface Profile {
  // ...
  /** Slice 63 (P1, P2): sessions of this profile start with --chrome. Absent = off. */
  chromeEnabled?: boolean
}
export type NewProfile = Pick<Profile, 'name' | 'color' | 'icon'> &
  Partial<Pick<Profile, 'shareFromId' | 'sharedItems' | 'defaultModel' | 'defaultPermissionMode' | 'telemetryEnabled' | 'accountId' | 'mcpServerNames' | 'chromeEnabled'>>

// src/main/profiles/migrateV1.ts
export interface StoredProfile { /* ... */ chromeEnabled?: boolean }

// src/main/sessions/chrome.ts (new)
import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'
export const CHROME_SERVER = 'claude-in-chrome'
export const CHROME_SKIPPED_TEXT = 'Claude in Chrome is on for this profile, but only the app in /Applications starts sessions with it. This copy left it off.'
export type ChromeLaunch = 'off' | 'on' | 'skipped'
export function chromeLaunch(input: { chat: boolean; chromeEnabled: boolean; allowed: boolean }): ChromeLaunch
export function withChrome(extraArgs: Record<string, string | null> | undefined): Record<string, string | null>
export function chromeNotConnected(statuses: readonly McpServerStatus[]): boolean
export function chromeNotConnectedText(): string

// src/main/sessions/manager.ts
export interface SessionManagerDeps { /* ... */ /** Slice 63 (P5): true only for the packaged copy in /Applications that is not a test copy. */ chromeAllowed?: boolean }
```

## Decisions

Numbered decisions followed: 13 (profile defaults passed per session), 39 (the telemetry switch is the model), 62/63 (Claunes writes
nothing into a config dir: the wrapper and manifest are `claude`'s own writes), 65 (never `~/.claude`), 80 (`--chrome` has no secret;
`mcp-config` stays a path), 406 (only the packaged copy in /Applications, via `updatesAllowed`), 581 (a child on its parent's profile).

Choices of waldo (2026-11-11), released as decisions 606-615 (P1 = 606 ... P10 = 615); 616 and 617 (2026-11-12) follow the M1 probe:

- **P1 Default.** Off, for new and existing profiles.
- **P2 Scope.** Per profile: one switch in the profile form, applied at every launch of every session of that profile. No per-session override, no per-account switch.
- **P3 Nested sessions.** Inherit: a child on the parent's profile gets `--chrome` when that profile has it on. No extra code.
- **P4 Not connected.** A chat notice plus the existing Connectors row of the right panel.
- **P5 Which runs.** Only the packaged app in /Applications (`updatesAllowed`): dev runs, build copies and test copies leave it off, log `chrome skipped: not the installed app` and show the skipped notice. Reason: each `--chrome` start points the one global manifest at the session's binary; a binary that later disappears breaks Chrome for every `claude`.
- **P6 Which launches.** Real sessions only (`launch()`, not chat). Not the command list, titles or usage.
- **P7 Parts.** 63a main (probe, field, flag, notices, tests), then 63b renderer.
- **P8 When the notice decides.** After the first `result` of each launch, one `mcpServerStatus()` read; no timer.
- **P9 Which statuses.** Anything but `connected`, or the server missing, shows the notice (also `pending` and `disabled`).
- **P10 Wording.** The strings of B4, B5 and B7 as drafted; both notices level `info`, at most once per launch. Amended by decision 616 (waldo, 2026-11-12): B5 and B7 name no account (the M1 probe showed a second account worked too).
- **P11 (decision 616).** The account claim is dropped everywhere: no email in the notice, no "pairs only with the account" in the hint.
- **P12 (decision 617).** Chrome tool calls did not always reach `canUseTool` in M1 (1 of 2 runs). 63a lands anyway, the finding is in `docs/SDK-FACTS.md`, M2 checks the approval card in the installed app, and a missing card there becomes a follow-up slice.

## Tests (Red first)

63a:

- `tests/argvChrome.test.ts`: `argvExposure({ extraArgs: withChrome({ 'mcp-config': '/tmp/run/x.json' }) })` contains `--mcp-config`, `/tmp/run/x.json` and `--chrome`, `--chrome` once.
- `tests/argvChrome.test.ts`: `withChrome(undefined)` equals `{ chrome: null }`; `argvExposure({ extraArgs: withChrome(undefined) })` equals `['--chrome']`.
- `tests/argvChrome.test.ts`: `secretsInArgv({ extraArgs: withChrome({ 'mcp-config': '/p' }) }, ['FAKE'])` is empty.
- `tests/sessionsChrome.test.ts`: `chromeLaunch` table: chat true gives `off` whatever else; enabled false gives `off`; enabled and allowed gives `on`; enabled and not allowed gives `skipped`.
- `tests/sessionsChrome.test.ts`: `chromeNotConnected([])` true; `[{ name: 'claude-in-chrome', status: 'connected' }]` false; each of `failed`, `needs-auth`, `pending`, `disabled` true; only another server `connected` true.
- `tests/sessionsChrome.test.ts`: `chromeNotConnectedText()` equals the literal string of B5 (no email); `CHROME_SKIPPED_TEXT` equals B4.
- `tests/sessionsChromeManager.test.ts` (temp `CLAUNES_HOME`, fake SDK, `chromeAllowed: true`, profile with `chromeEnabled: true` and one MCP server name): `start` gives fake options with `extraArgs.chrome === null` and `mcpServersOf(options)` still the server.
- same file: profile `chromeEnabled: false`: no `chrome` key in `extraArgs` (or no `extraArgs`).
- same file: a chat on the same account: no `chrome` key.
- same file: `chromeAllowed` absent: no `chrome` key, and the events hold one notice with `CHROME_SKIPPED_TEXT`.
- same file: a nested child started through the link server's `start_session` (as `tests/nestedManager.test.ts` does) on a `chromeEnabled` profile: the child's fake options have `chrome: null`.
- same file: the command-list run of that profile (triggered as `tests/sessionsCommandList.test.ts` does): its options have no `chrome` key.
- same file: `mcpStatuses = []`, first turn ends: one notice with `chromeNotConnectedText()` (and no account email in it); a second turn: no second `mcpServerStatus` call in `calls`, no second notice.
- same file: `mcpStatuses = [{ name: 'claude-in-chrome', status: 'connected', ... }]`: no notice.
- same file: `mcpServerStatus` that never resolves (fake gate) with fake timers past 10,000 ms: no notice, the turn still ends.
- `tests/profilesChrome.test.ts` (temp dir store): `create` without the field gives `chromeEnabled: false`; a `profiles.json` fixture without the field reads `false`; `update(id, { chromeEnabled: true })` persists and reloads `true`; `parseNewProfile({ chromeEnabled: 'yes' }, true)` throws `"chromeEnabled" must be true or false.`

63b:

- `tests/profilesChromeSwitch.test.ts`: `blankProfileValues(id).chromeEnabled` is false; `renderToStaticMarkup` of `ProfileForm` for a profile with `chromeEnabled: true` contains `Claude in Chrome`, the B7 hint and a checked `role="switch"` after `Export telemetry`; `ProfileScreen` shows `On for sessions of this profile`, and `Off` for a profile without the field.

**Mutation (63a):** make `withChrome` return `{ chrome: null }` (drop the spread). `tests/argvChrome.test.ts` "contains `--mcp-config` ... and `--chrome`" and the manager test "`mcpServersOf(options)` still the server" must fail.
**Mutation (63b):** render the screen row from `profile.telemetryEnabled`; the `Off` assertion of `profilesChromeSwitch.test.ts` must fail.

## Smoke

63a and 63b each, with `scripts/smoke.sh` (scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, fake SDK), on a
`Test-Chrome` profile:

1. Turn on Claude in Chrome in the profile form (63b) or set `"chromeEnabled": true` in the scratch `profiles.json` (63a); start a session.
2. Expect the chat notice `Claude in Chrome is on for this profile, but only the app in /Applications starts sessions with it. This copy left it off.` (a test copy is never the installed app) and the log line `chrome skipped: not the installed app`.
3. Switch it off, start another session: no notice. Start a chat on the account: no notice.
4. Stop only the smoke's own pid. No real Chrome, account, `~/.claude`, `/Applications` or running app is touched.

### Manual steps for waldo

- M1 (63a, before landing): build the probe and run its live mode on the account the extension is signed into, from Terminal (not a Claunes tab):
  `node_modules/.bin/rolldown scripts/probe-chrome.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/chrome.mjs`
  then `node out/probe/chrome.mjs --config-dir ~/.claunes/accounts/<extension's account>/claude` and once more with
  `--second-config-dir <another account>/claude` for P-D. Chrome open with the extension. Paste the output. This run does rewrite the
  global manifest (SDK-FACTS); the probe prints the manifest `path` before and after so it can be compared.
- M2 (after release and deploy): in the installed app, switch on Claude in Chrome on the profile of the extension's account, start a
  session, ask "list my open Chrome tabs": an approval card for the Chrome tool, then the tab list. M1 saw `canUseTool` called in only 1 of
  2 runs (decision 617): if the tool runs with no card in `default` mode, tell the coordinator; that becomes a follow-up slice. With Chrome closed
  (or the extension off), the first turn ends with the not-connected notice of B5 (decision 616).

## Files

- 63a owns: `src/main/sessions/chrome.ts`, `scripts/probe-chrome.ts`, `tests/{argvChrome,sessionsChrome,sessionsChromeManager,profilesChrome}.test.ts`.
- 63a edits (one concern each): `manager.ts` (`SessionManagerDeps.chromeAllowed`, `LiveSession.chromeCheck`, B1/B4 in `launch()`, B5 in `onTurnResult`); `singleton.ts` (the `chromeAllowed` dep and two imports); `profiles/store.ts` (create, update, hydrate); `profiles/migrateV1.ts` (`StoredProfile.chromeEnabled?`); `ipc/profiles.ts` (the boolean check); `src/shared/contracts.ts` (one field, one Pick name); `docs/SDK-FACTS.md` (the probe results).
- 63b owns: `tests/profilesChromeSwitch.test.ts`. Edits: `profiles/ProfileForm.tsx` (switch), `profiles/ProfileScreen.tsx` (row), `profiles/validation.ts` (field and blank value).

Order: 63a, then 63b. Never in parallel with another slice that edits `launch()` or `onTurnResult` in `manager.ts`.

## Done when

README rules, the `STATUS.md` rows `63a` and `63b`, M1 recorded in `docs/SDK-FACTS.md` (63a), the review by `claunes-reviewer` with LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
