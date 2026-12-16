---
slice: 183
title: Claude Agent SDK bump past 0.3.327
parts: 183a, 183b
owns.183a: scripts/probe-sdk-delivery.ts
edits.183a: docs/SDK-FACTS.md
owns.183b: src/main/sessions/sdkClient.ts, src/main/setups/argv.ts, src/main/sessions/authError.ts, tests/sdkDelivery.test.ts, tests/sessionsKeychainAuthError.test.ts
edits.183b: package.json, package-lock.json, src/main/sessions/manager.ts, src/main/usage/usageRun.ts, src/main/overview/titles.ts, tests/argvSecrets.test.ts, scripts/probe-argv-secrets.ts, docs/SDK-FACTS.md, CHANGELOG.md
---

# Slice 183: Claude Agent SDK bump past 0.3.327

`queued`. Depends on: nothing. Decisions: 80, 85, 980, 623, 705. Owns: see the frontmatter.

## Goal

Claunes runs on Claude Agent SDK 0.3.346 (decision 2068, amends P1: the last version before 0.3.347's Bash permission change) instead of 0.3.327: the type
change of `setPermissionMode` compiles, the two delivery options the SDK now wants are set explicitly, and the command-line model
(`argvExposure`), the tripwire test and the argv-secrets probe describe what the new SDK really does. Out of scope: using the new
`setPermissionMode` answer, any new SDK feature, the Codex and Copilot runtimes, the bump workflow (slice 182 fixes its script).

## Verified against the code (2026-12-16, commit 532d712)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Claunes pins `@anthropic-ai/claude-agent-sdk` `0.3.327`; npm latest is `0.3.348` | `package.json:19`; `npm view @anthropic-ai/claude-agent-sdk dist-tags.latest` | 183b moves to the latest stable when it starts (P1) |
| `SdkQueryHandle.setPermissionMode(mode): Promise<void>`; the real client passes `q.setPermissionMode(mode)` straight through | `src/main/sessions/sdkClient.ts:20,54` | With 0.3.346 this is TS2322 (bump run 49218233485, `sdkClient.ts(47,3)`); wrap and drop the value (P2) |
| The manager awaits the handle's call and returns void; the fake SDK's is `async` | `src/main/sessions/manager.ts:916-923`; `src/main/sessions/devFakeSdk.ts:883` | No change outside `sdkClient.ts` |
| SDK-FACTS records for 0.3.327 the new options `mcpServersDelivery`, `settingsDelivery`, `managedSettingsDelivery`, `disallowedToolsDelivery`, all defaulting to argv, and that Claunes passes none of them | `docs/SDK-FACTS.md:824-831` | 0.3.333 (mcpServers default to initialize) and 0.3.345 (unset settingsDelivery deprecated) are not recorded yet: 183a reads and records them |
| `argvExposure` throws on an option it has not classified; the delivery options are not in `ARGV_KEYS` or `NON_ARGV_KEYS` | `src/main/setups/argv.ts:19-57,66` | 183b classifies `settingsDelivery` and `mcpServersDelivery` |
| `argvExposure` models `options.mcpServers` of non-sdk type as `--mcp-config <inline JSON>` | `argv.ts:78-79` | With `mcpServersDelivery: 'initialize'` that line no longer happens: the model changes (P4) |
| Sessions pass settings as a file path and external MCP servers as a file through `extraArgs['mcp-config']`; chats pass a settings object and in-process servers in `options.mcpServers` | `src/main/setups/options.ts:200-209,248-250` | `--mcp-config <path>` from `extraArgs` stays; only `options.mcpServers` moves to initialize |
| `Options` objects for the SDK are built in four places | `manager.ts:1213` and `:2481`, `src/main/usage/usageRun.ts:96`, `src/main/overview/titles.ts:95` (`grep -rn pathToClaudeCodeExecutable src/main`) | Each gets the two delivery options |
| The tripwire pins the SDK version that was read | `tests/argvSecrets.test.ts:255-258` (`expect(pkg.version).toBe('0.3.327')`); decision 980 | A person-made bump (this slice) updates it after the re-read; the workflow never does |
| The tripwire's expectations name `--mcp-config <json>` for options.mcpServers | `tests/argvSecrets.test.ts:57,69-71` | Updated with the model |
| The argv-secrets probe's BEFORE check expects inline `--settings` and `--mcp-config` JSON | `scripts/probe-argv-secrets.ts:179-180` | Updated so BEFORE still proves the probe can see a leak (P4) |
| The bump workflow's PR #73 (0.3.346) is open and fails the typecheck | `gh pr view 73`; run 49218233485 | Closed when 183b lands (P1) |
| `CHANGELOG.md` has no SDK lines yet | `grep -n -i "agent sdk" CHANGELOG.md` → nothing | 183b adds the first (P6) |

## Behaviour

**183a: read and record (no app code)**

1. Install the target version `0.3.346` (decision 2068) in a scratch folder
   (`npm init -y && npm install --save-exact @anthropic-ai/claude-agent-sdk@<v>`), never in the repo.
2. Read its `sdk.d.ts` and `sdk.mjs` against 0.3.327 and the changelog entries from 0.3.328 to `<v>` (`npm view
   @anthropic-ai/claude-agent-sdk@<v>` and the package's CHANGELOG if shipped). Write a section `## Re-read for SDK <v> (bundled CLI
   <cli>; slice 183a, <date>)` in `docs/SDK-FACTS.md` with, each as `[read <v>]` lines with the minified evidence like the 0.3.327 section:
   - the return type of `Query.setPermissionMode`;
   - the default and effect of `mcpServersDelivery` and `settingsDelivery`, and the deprecation text for an unset `settingsDelivery`;
   - for every option Claunes passes (the `ARGV_KEYS` of `argv.ts`), whether its command-line mapping changed;
   - every other breaking or deprecation entry in the range.
3. `scripts/probe-sdk-delivery.ts` (no login, scratch `HOME`, `CLAUDE_CONFIG_DIR` and cwd, the stub `security` first on PATH, like
   `probe-argv-secrets.ts`): start the target SDK twice with a fixture `options.mcpServers` holding a stdio server whose env has
   `FAKE-SECRET-MCP` and a `settings` file path; run A without delivery options, run B with `settingsDelivery: 'argv'` and
   `mcpServersDelivery: 'initialize'`. Search the child command line (`ps -ww -o args= -p <pid>`, never printed) and print PASS/FAIL for:
   B has no `FAKE-SECRET-MCP` and no `--mcp-config`; B has `--settings <path>`; B's stderr has no deprecation line for settingsDelivery.
   Record the result in the same SDK-FACTS section.
4. **Stop rule:** a change found in steps 2-3 that this spec does not handle (anything beyond the setPermissionMode type and the two
   delivery options) ends 183a as `blocked (183a: <the change>)` for waldo to decide (P1). Otherwise 183a lands the SDK-FACTS
   section and the probe; nothing else.

**183b: the bump** (after 183a; the target version is the one 183a recorded)

5. `npm install --save-exact @anthropic-ai/claude-agent-sdk@<v>` (package.json and package-lock.json, nothing else).
6. `sdkClient.ts`: `setPermissionMode: async (mode) => { await q.setPermissionMode(mode) }`; the interface keeps `Promise<void>` (P2).
7. `argv.ts`: export `const SDK_DELIVERY = { settingsDelivery: 'argv', mcpServersDelivery: 'initialize' } as const`; put both keys in
   `NON_ARGV_KEYS` (they are never arguments themselves); `argvExposure` adds the `--mcp-config` line for `options.mcpServers` only when
   `options.mcpServersDelivery === 'argv'` (P3, P4). `extraArgs['mcp-config']` stays exactly as today.
7b. **Keychain-save failure (decision 2069).** Since 0.3.329 an assistant message for a refreshed login the macOS keychain cannot save carries
    `error: 'invalid_request'` (with `api_error_status: null`) instead of `authentication_failed`. `authError.ts` gains
    `export function isAuthFailureMessage(error: unknown, text: string): boolean`: true when `error === 'authentication_failed'`, or when
    `error === 'invalid_request'` and `isAuthFailureText(text)`. `manager.ts` `handleMessage` calls it for an assistant message, with the
    message's text blocks joined by `\n`, instead of `isAuthErrorCode` alone; a plain `invalid_request` (an ordinary bad request) never
    flags the account. `isAuthErrorCode` stays as it is for other callers. 183a records the 0.3.329 change in its SDK-FACTS section.
8. The four `Options` builders (verification table) spread `...SDK_DELIVERY` next to `pathToClaudeCodeExecutable`.
9. `tests/argvSecrets.test.ts`: the version line becomes `<v>`; the expectations that options.mcpServers appear as `--mcp-config` are
   changed to: with `SDK_DELIVERY` they do not appear; with `mcpServersDelivery: 'argv'` they do (the model still knows the old path).
10. `scripts/probe-argv-secrets.ts`: the BEFORE run passes `mcpServersDelivery: 'argv'` so its check "BEFORE: --settings and
    --mcp-config were inline JSON" still proves the probe can see a leak; AFTER passes `SDK_DELIVERY` as the app does.
11. `CHANGELOG.md` under `## Unreleased`: `- Claude sessions run on Agent SDK <v> (bundled Claude Code <cli>).` (P6)
12. After landing, the coder closes PR #73: `gh pr close 73 --comment "Superseded by slice 183 (SDK <v>, re-read in 183a)."`

## Interfaces

```ts
// src/main/setups/argv.ts
export const SDK_DELIVERY: { readonly settingsDelivery: 'argv'; readonly mcpServersDelivery: 'initialize' }
// src/main/sessions/sdkClient.ts (unchanged signature)
setPermissionMode(mode: PermissionMode): Promise<void>
```

`scripts/probe-sdk-delivery.ts` run as the other probes: `node_modules/.bin/rolldown scripts/probe-sdk-delivery.ts --platform node
--format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/sdk-delivery.mjs && node out/probe/sdk-delivery.mjs <scratch>`.

## Decisions

Followed: 80 (no secret on the command line), 85 (version bumps), 623 and 705 (pinned agents), 980 (only a person updates the
tripwire, after a re-read).

Asked of waldo on 2026-12-16; P<n> is decision 2059 + n (2060-2065):

- P1 Version: the newest stable at the time the slice starts; 183a re-reads everything from 0.3.327 up and stops as blocked on any
  change this spec does not cover. PR #73 is closed when 183b lands.
- P2 The `{ mode }` answer of `setPermissionMode` is ignored; the handle keeps `Promise<void>`.
- P3 `settingsDelivery: 'argv'` explicitly (today's behaviour, no warning).
- P4 `mcpServersDelivery: 'initialize'` explicitly (the new default), and `argvExposure`, the tripwire and the probe follow it.
- P5 Two parts: 183a read and probe, 183b the bump, with waldo's look in between.
- P6 One changelog line, no user guide page.

## Tests (Red first)

183b, `tests/sessionsKeychainAuthError.test.ts` (decision 2069):

- `isAuthFailureMessage('authentication_failed', '')` is true; `isAuthFailureMessage('invalid_request', 'OAuth token could not be refreshed')` is true; `isAuthFailureMessage('invalid_request', 'Bad request: max_tokens too large')` is false; `isAuthFailureMessage(undefined, 'please run /login')` is false.
- The session manager on the fake SDK: an assistant message `{ type: 'assistant', error: 'invalid_request', message: { content: [{ type: 'text', text: 'Your login could not be refreshed. Please run /login.' }] } }` calls `reportAuthFailure` once (spy on the auth service's `markNeedsLogin`, as `tests/overviewAuthFailure.test.ts` does); the same with text `Bad request` does not.

183b, `tests/sdkDelivery.test.ts`:

- `SDK_DELIVERY` equals `{ settingsDelivery: 'argv', mcpServersDelivery: 'initialize' }`.
- `argvExposure({ ...SDK_DELIVERY, mcpServers: { x: { type: 'stdio', command: 'c', env: { T: 'FAKE' } } } })` contains no
  `--mcp-config` and no `FAKE`.
- `argvExposure({ mcpServersDelivery: 'argv', mcpServers: { x: { ... } } })` contains `--mcp-config` (the old path is still modelled).
- `argvExposure({ ...SDK_DELIVERY, settings: '/run/s.json' })` contains `--settings` and `/run/s.json`.
- `argvExposure({ settingsDelivery: 'argv' })` and `({ mcpServersDelivery: 'initialize' })` do not throw (both are classified).
- Each of the four `Options` builders includes both keys: the manager's session start and resume (fake SDK, `tests/fakes`), the usage
  run (`usageRun` with an injected start), the title query (`titles` with an injected start); assert on the options the fake receives.
- `realSdkClient.start(...).setPermissionMode('plan')` resolves to `undefined` with a stub `query` whose `setPermissionMode` returns
  `{ mode: 'plan' }`.

183b, `tests/argvSecrets.test.ts`: the version line is `<v>`; the changed expectations of rule 9 pass.

**Mutation:** in `argvExposure`, drop the `mcpServersDelivery === 'argv'` condition (always add `--mcp-config`). The test
"argvExposure with SDK_DELIVERY contains no --mcp-config" fails.

## Smoke

183a: the probe of rule 3 in scratch folders only, no login (the turn ends "Not logged in" as in the 0.3.327 probe).
183b: `npm test`, `npm run typecheck`, `npm run build`; then the no-login `probe-argv-secrets.ts` on the bumped tree (all checks PASS);
then a test copy: `scripts/build-app-copy.sh --adhoc`, `scripts/smoke.sh` with `SMOKE_APP`, scratch `CLAUNES_HOME` and
`--user-data-dir`, the fake SDK (`CLAUNES_FAKE_SDK=1`): start a session, change its mode in the header, send a message.

Manual steps for waldo (183b, not blocking the land): one real session on a `Test-*` profile on the test copy: change the mode to Plan
and back, run a turn with an MCP server of the profile, and check the server connects.

## User guide and changelog

No user guide page. `CHANGELOG.md`, `## Unreleased`: `- Claude sessions run on Agent SDK <v> (bundled Claude Code <cli>).` with the
version 183a recorded.

## Files

183a owns `scripts/probe-sdk-delivery.ts`; edits a new section of `docs/SDK-FACTS.md`.
183b owns `src/main/sessions/sdkClient.ts`, `src/main/setups/argv.ts`, `tests/sdkDelivery.test.ts`; edits `package.json`,
`package-lock.json` (the SDK only), one line each in `src/main/sessions/manager.ts` (two builders), `src/main/usage/usageRun.ts`,
`src/main/overview/titles.ts`, the lines of rule 9 in `tests/argvSecrets.test.ts`, rule 10 in `scripts/probe-argv-secrets.ts`, the
183b lines of `docs/SDK-FACTS.md`, one line in `CHANGELOG.md`.

## Done when

183a: SDK-FACTS section and probe on main (or blocked with the change named). 183b: tests green, `npm test`, `npm run typecheck`,
`npm run build` green, the probe PASS, the mutation shown, the smoke run, review LAND, landed through a PR, PR #73 closed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
