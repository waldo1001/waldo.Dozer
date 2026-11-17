---
slice: 82
title: Copilot setup: MCP servers, instructions, skills and the / menu
parts: 82a, 82b, 82c
depends: 74
owns.82a: scripts/probe-copilot-setup.ts, tests/probeCopilotSetup.test.ts
edits.82a: scripts/probe-copilot.ts
owns.82b: src/main/sessions/copilot/{setup,mcpTranslate,skills}.ts, tests/copilotSetup.test.ts, tests/copilotMcpTranslate.test.ts, tests/copilotSkills.test.ts, tests/copilotSlashSend.test.ts, tests/copilotSkillReads.test.ts
edits.82b: src/main/sessions/copilot/{runner,approvals}.ts, src/main/sessions/manager.ts, src/main/copilot/devFakeCopilot.ts, tests/fakes/fakeCopilotSessions.ts, tests/copilotSessionGuards.test.ts, docs/COPILOT-FACTS.md
owns.82c: src/renderer/src/chat/copilot/copilotSkillsMenu.ts, tests/copilotSkillsMenu.test.ts
edits.82c: src/renderer/src/overview/SessionView.tsx, src/renderer/src/chat/Composer.tsx
---

# Slice 82: Copilot setup: MCP servers, instructions, skills and the / menu

`now`, released 2026-11-17 under waldo's standing instruction (decisions 869-886; P<n> is decision 868 + n), not released. Depends on: 74 (all three parts; 74a is on `feat/loop-74a`, 74b and 74c are still to code). Decisions: 5, 21, 62, 63,
65, 80, 113, 133, 136, 268-290 (the `/` menu), 628, 635, 704-724, 725-753, 758-765, 766-773 (Codex setup, the model), 774-788, 789; P1-P17
below. Owns: see the frontmatter.

Fourth spec of the GitHub Copilot series (`docs/COPILOT-ROADMAP.md`, row 4 "Copilot setup"), the counterpart of slices 71 and 73 for Codex.
Facts: `docs/COPILOT-FACTS.md` sections 3 and 8, "Probe results, default mode" (D-6), "Probe results, session mode" (S-11), and the SDK
types read for this spec (table "Verified about Copilot").

## Goal

A Copilot session gets the setup a Claude session on the same profile gets: the profile's and the account's MCP servers (stdio, HTTP, SSE),
the shared `~/.claude/CLAUDE.md` as extra instructions, and the skills of `~/.claude/skills`; Copilot reads the project's own `CLAUDE.md`,
`AGENTS.md` and project skills itself. The `/` menu of a Copilot session lists the skills Copilot reports, and a pick runs the skill. A
server that needs an OAuth login gets a hint. Copilot's built-in slash commands (`/logout`, `/allow-all`, ...) never run from Claunes.
Every fact this rests on that no probe has seen yet is checked by a `--live-setup` probe mode (82a, run by waldo as M1); the code of 82b is
safe without it.

Out of scope, by name: an MCP OAuth login (only a hint), Copilot's built-in slash commands in the menu, `~/.claude/agents` (`agentDirectories`),
`~/.claude/commands`, plugins and hooks of `~/.claude`, `settings.json`, the project's `.mcp.json` (whatever Copilot does with it is
recorded by C-1, not changed), the Connectors and Context sections of the right panel (roadmap row 5), remembering an MCP approval
(74 B5.4 offers no session button for `mcp`), the Claunes link tools inside Copilot (row 7).

## Verified against the code (2026-11-17, origin/main 3697c4e; slice 74a on `feat/loop-74a` 9626369)

74a has not landed: lines on `feat/loop-74a` are from commit 9626369 and 74b/74c will move them. The coder re-reads every named function
after 74 is done; the function names and shapes below are what this spec relies on.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Codex setup: `codexSetup(input)` reads the profile's ticked servers (`readMcpServerConfigs`) then the account's (`readAccountServers`, account wins, a corrupt file gives the notice `The MCP servers added to this account were left out of this session. <reason>`), the shared `CLAUDE.md` when `sharedItems` holds `CLAUDE.md` (64 KiB cap, `cutAtLineEnd`), `~/.claude/skills` (real path) when it holds `skills`; a chat gets the account's servers only | `src/main/sessions/codex/setup.ts:40-115` | B1 mirrors it; `cutAtLineEnd` is imported, not copied |
| Codex MCP translation: name `^[A-Za-z0-9_-]{1,64}$`, stdio `{ command, args?, env? }`, http `{ url, http_headers? }`, sse skipped, anything else skipped with a text | `src/main/sessions/codex/mcpTranslate.ts:1-34` | B2 is the Copilot version |
| Manager: `codexSetupFor(live, account)` with decision 789 (a deleted profile: no setup, `PROFILE_DELETED_NOTICE`); `deps.readMcpServerConfigs`, `deps.readAccountMcpServers?`, `deps.setup.sourceDir` | `src/main/sessions/manager.ts:2123-2143`, `:281`, `:145-150`, `:86-90` | B1.6 adds `copilotSetupFor` beside it |
| `commands(id)`: a chat returns `{ state: 'ready', commands: [] }`; a Codex session returns `live.codex.skills()` or the note `SKILLS_AFTER_FIRST_MESSAGE` (`Skills appear after the first message.`); after the first send the manager emits `sessions:commands-changed` once (`codexSkillsAnnounced`) | `manager.ts:815-818`, `:2145-2152`, `:807-809`; `codex/runner.ts:72` | B4.6 adds the Copilot branch and the same announcement |
| 74a: `commands(id)` of a Copilot session returns `{ state: 'ready', commands: [], note: COPILOT_COMMANDS_NOTE }` (`The / menu for Copilot sessions comes with a later update.`) | `feat/loop-74a` `manager.ts:872`, `:303` | B4.6 replaces it; `tests/copilotSessionGuards.test.ts` changes |
| 74a: `CopilotRunnerDeps { host, account, open, folder, run, now? }`; `sessionConfig()` builds `{ workingDirectory, streaming: true, model?, reasoningEffort?, onPermissionRequest, onUserInputRequest, onExitPlanModeRequest }` and the same object goes to `createSession` and to `resumeSession(stored, config)` in `ensureSession()`; `deliver()` sends `{ prompt, attachments?, agentMode }` when idle and `mode: 'immediate'` when busy; `onEvent` dispatches by `type`; `dropClient`/`runtimeEnded` clear `session` | `feat/loop-74a` `src/main/sessions/copilot/runner.ts:17-27`, `:302-313`, `:325-350`, `:469-505`, `:417-437`, `:315-323`, `:439-455` | B3 adds `setup` to the deps and to `sessionConfig()`, B4 adds the slash path in `deliver()` |
| 74a: `copilotPolicy(mode, request, folder, realpath?)`; a `read` inside the folder is `allow`, outside is `card` (chat: deny) | `feat/loop-74a` `src/main/sessions/copilot/approvals.ts:88`, `:51` | B5 adds an optional `readRoots` parameter |
| 74a: the manager builds the runner in `copilotRunner(live)` with `account`, `open`, `folder: live.summary.projectPath`, `run` | `feat/loop-74a` `manager.ts:2244-2261` | B1.6 passes `setup: () => this.copilotSetupFor(live, account)` |
| 74a: `devFakeCopilot` sessions are `Object.assign(createFakeSession(...), { rpc: { accounts: { login } } })`: a session-level `rpc` on the fake session would be replaced | `feat/loop-74a` `src/main/copilot/devFakeCopilot.ts:52-64` | B6.2: the fake session's `rpc` must merge `accounts` with `skills` and `commands` |
| 74a: `tests/fakes/fakeCopilotSessions.ts` records `config`, `sent`, `calls` per session and has no `rpc` | `feat/loop-74a` `tests/fakes/fakeCopilotSessions.ts:18-38` | B6.1 adds `rpc.skills.list`, `rpc.commands.list`, `rpc.commands.invoke` |
| `CommandRow.group?: string` exists (slice 73); `CommandList.note?` exists | `src/shared/contracts.ts:803-818` | No contract change in this slice |
| `Profile.sharedItems: SharedItem[]` (`skills`, `agents`, `commands`, `CLAUDE.md`, `plugins`, `settings.json`), `Profile.mcpServerNames?` | `src/shared/contracts.ts:15-16`, `:128`, `:150` | P8 |
| Renderer: `Composer` groups the menu with `codexGroups(matched)` only when `codex`; a pick writes `pickText(row.name, codex)` (`/name ` unless Codex); `SessionView` passes `slashMenu={!isChat}` and `codex={codex}` | `src/renderer/src/chat/Composer.tsx:64-67`, `:132`; `src/renderer/src/chat/codex/codexSkillsMenu.ts:17-19`, `:34-52`; `src/renderer/src/overview/SessionView.tsx:268-269` | B7: 74c turns the menu off for Copilot (B12.7 of 74), this slice turns it on again |
| `groupRows` orders `Your skills`, `Project skills`, `Codex skills`, then other titles first-seen, then the untitled Claude groups | `codexSkillsMenu.ts:7`, `:34-48` | B7.2: `Copilot skills` comes after `Project skills` when main sorts it last |
| Probe: `scripts/probe-copilot.ts` has `--live` and `--live-sessions [--only S-n]`, `refuseInSession()`, the scratch tree (`home`, `copilot-home`, `cache`, `work`, `fx`), `newClient`, `signIn`, the sign-out and its output file; the stdio fixture is `scripts/probe-codex-mcp-fixture.mjs`, the HTTP fixture `scripts/probe-codex-mcp-http-fixture.mjs` (header `x-probe-key` from env `FXH_KEY`, a missing or wrong key is answered `401`, every POST logged to `fxh-calls.json` without the key); helpers `treeHolds`, `commandLineOf`, `descendantPids`, `hashTree`, `diffTrees`, `scrub` | `scripts/probe-copilot.ts:1-100`, `:106`, `:700-769`; `scripts/probe-copilot-sessions.ts:30-60`; `scripts/probe-codex-mcp-http-fixture.mjs:1-45`; `scripts/probe-panel-common.ts` | 82a adds `--live-setup [--only C-n]` beside them |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

Read in a `npm pack @github/copilot-sdk@1.0.34` tarball in an empty `mktemp -d` folder (paths below are under `package/dist/`).

| Fact | Source | Consequence |
|---|---|---|
| `mcpServers: Record<string, MCPStdioServerConfig \| MCPHTTPServerConfig>`; stdio `{ type?: 'local' \| 'stdio', command, args?, env?, workingDirectory?, tools?, timeout? }`, remote `{ type: 'http' \| 'sse', url, headers?, tools?, timeout? }`; `tools` absent means every tool | `types.d.ts:1860-1910`, `:2859` | B2; SSE is a type the SDK accepts (P2) |
| `createSession` and `resumeSession` both send `mcpServers`, `systemMessage`, `skillDirectories`, `mcpOAuthTokenStorage`, `enableConfigDiscovery` in the JSON-RPC body (`session.create` / `session.resume`); MCP `env` values go with `envValueMode: 'direct'` | `client.js:1780-1842` (create), `:2140-2234` (resume) | B3: one config for both; nothing on argv (decision 80) |
| A stdio server's env secret reached the server and no file and no command line | COPILOT-FACTS D-6 (69b), S-11 (72) | P1; C-11 checks an HTTP header too |
| `mcpOAuthTokenStorage?: 'persistent' \| 'in-memory'`: persistent = "stored in the OS keychain (shared across sessions)", in-memory = "discarded when the session ends", doc default `in-memory`, but the SDK sends the field only as given | `types.d.ts:2843-2849`; `client.js:1824` | P3: always `'in-memory'`, explicitly |
| `onMcpAuthRequest(request: { requestId, serverName, serverUrl, reason: 'initial' \| 'refresh' \| 'reauth' \| 'upscope', ... }, { sessionId })` may return `{ kind: 'cancelled' }`, a token, `null`; with a handler the SDK registers interest in `mcp.oauth_required` | `types.d.ts:2129-2175`, `:2727`; `client.js:1898-1902`; `session.js:1122`, `:1365` | P3, B3.3 |
| `systemMessage: { mode?: 'append', content?: string }` = "Additional instructions appended after SDK-managed sections" (also `replace`, `customize`) | `types.d.ts:1110-1155`, `:2557` | P5 |
| `instructionDirectories`: "Explicit discovery-only instruction roots using the existing SDK instruction formats"; which files a root must hold is not stated | `types.d.ts:2935-2942` | P5: not used |
| `skipCustomInstructions` defaults to false: custom instructions (`.github/copilot-instructions.md`, `AGENTS.md`, `CLAUDE.md`) load; the help names `CLAUDE.md`, `AGENTS.md`, `.claude/skills` of the project as read by Copilot itself, and `~/.claude/*` as not read | `types.d.ts:2683-2691`; COPILOT-FACTS section 8 [help] | P6, P7; C-5 and C-6 check them headless |
| `enableConfigDiscovery` "Enables runtime discovery of supported configuration", default false; `skillDirectories` "Explicit discovery-only skill roots ... Available without `enableConfigDiscovery`" | `types.d.ts:2487-2493`, `:2877-2884` | P7: `skillDirectories` works without discovery; whether project skills load without it is C-6 |
| `enableSkills` "When false, no skills are loaded regardless of `skillDirectories`"; set to false only in `mode: 'empty'` (Claunes uses the default mode) | `types.d.ts:3100-3105`; `client.js:1451-1465` | Nothing to set |
| Session RPC: `session.rpc.skills.list(): { skills: Skill[] }` with `Skill { name, commandName?, description, source, userInvocable, enabled, path?, pluginId?, declaredName? }`; `SkillSource` = `project`, `inherited`, `personal-copilot`, `personal-agents`, `plugin`, `custom`, `builtin`, `sdk`, `mcp` | `generated/rpc.d.ts:45836-45871`, `:36063-36070`, `:35863-35910`; `generated/session-events.d.ts:1705` | B4.1 |
| `session.rpc.commands.list({ includeBuiltins?, includeSkills?, includeClientCommands? }): { commands: SlashCommandInfo[] }`, `SlashCommandInfo { name, aliases?, description, kind: 'builtin' \| 'skill' \| 'client', input?: { hint }, allowDuringAgentExecution }` | `generated/rpc.d.ts:46624-46636`, `:42949-42962`, `:13713-13760`, `:1985-1992` | B4.3 (the built-in names for the guard) |
| `session.rpc.commands.invoke({ name, input? })` returns one of `text { text }`, `agent-prompt { prompt, displayPrompt, mode?, notice? }`, `completed { message?, mode? }`, `select-subcommand`, `add-timeline-entry`, `show-dialog`, set-model, set-plan-model; `agent-prompt` is a "Prompt to submit to the agent"; `send` takes `displayPrompt` ("shown in the timeline instead of `prompt`") | `generated/rpc.d.ts:46637-46643`, `:13877-13893`, `:7288`, `:36501-36700`; `types.d.ts:3566-3569` | B4.4; whether the runtime starts a turn by itself is C-7 |
| `session.rpc.mcp.list(): { servers: [{ name, status, source?, url?, error? }] }`; status `connected`, `failed`, `needs-auth`, `pending`, `disabled`, `stopped`, `not_configured`; source `user`, `workspace`, `plugin`, `builtin`, `managed`, `account`; an RPC "Removes the auto-managed `github` MCP server" exists | `generated/rpc.d.ts:45873-45896`, `:23821-23920`; `session-events.d.ts:965`, `:1735` | P4: nothing is removed; C-1 records what Copilot reports |
| `commands?: CommandDefinition[]` registers app-defined slash commands "When the CLI has a TUI" | `types.d.ts:846-853`, `:2548-2552` | Not used |
| Not verified (each is a C-check of 82a): whether `send('/name ...')` runs a skill or a built-in; whether `commands.invoke` starts the turn itself; whether reads of a skill's own files ask the handler; whether project `CLAUDE.md`/`AGENTS.md`/skills/hooks/`.mcp.json` load headless; an SSE server; what an OAuth server does with the handler; whether a resume keeps the setup | - | 82b is written so each outcome is safe (B3, B4) |

## Behaviour

### B0. The setup probe (82a, `scripts/probe-copilot-setup.ts`, edits `scripts/probe-copilot.ts`)

1. `node out/probe/copilot.cjs --live-setup [--only C-1,C-4] "$S"`. `--live-setup` with `--live` or `--live-sessions` is the usage error (exit 2):
   `usage: node out/probe/copilot.cjs [--live | --live-sessions [--only S-1,S-3] | --live-setup [--only C-1,C-3]] <scratch folder under /tmp>`.
   `--only` takes `C-1` to `C-11` comma separated (`parseSetupOnly`, ascending, no duplicates, anything else `invalid` -> the usage error).
   The live refusal (`refuseInSession()`), the scratch tree, the confirm prompt, the login (`signIn`) and the sign-out in `finally` are the
   existing ones; the output file is `<S>/probe-copilot-setup.txt`; every line goes through `scrub()`. The confirm text: `This signs a scratch
   Copilot home in to your GitHub account, runs <n> setup checks (<ids>) and signs out again.`
2. Scratch additions: `<S>/skills-root/probe-skill/SKILL.md` (frontmatter `name: probe-skill`, `description: Replies with the probe skill word.`;
   body `When this skill runs, reply with the word OSPREY-<r>, then read the file notes.txt next to this SKILL.md and add its first word.`),
   `<S>/skills-root/probe-skill/notes.txt` (`GANNET-<r>`), and per check a folder `<S>/work/C-<n>`. `<r>` is 6 random hex characters per run.
   Fixtures: the stdio fixture as `fx` (env `FX_SECRET` = 24 random hex), the HTTP fixture started with `FXH_KEY` = 24 random hex as `fxh`
   (`{ type: 'http', url: 'http://127.0.0.1:<port>/mcp', headers: { 'x-probe-key': <key> } }`) and as `fxo` (same URL, no header: answered 401).
   Every session of this mode is created with the 82b shape: `mcpServers`, `mcpOAuthTokenStorage: 'in-memory'`, `onMcpAuthRequest` (records
   `serverName` and `reason`, answers `{ kind: 'cancelled' }`), `onPermissionRequest` approving `mcp` and `read` once and rejecting the rest.
3. Checks, each one line `PASS|FAIL|INFO|DONE|SKIP C-<n> (<details>)`, text cut to 40 characters unless named:

| Id | Does | Prints | Passes when |
|---|---|---|---|
| C-1 | Session in `work/C-1` holding a `.mcp.json` with a stdio server `fxp` (the stdio fixture); servers `fx`, `fxh`, `fxo`; waits up to 30 s until no server is `pending`; `session.rpc.mcp.list()` | per server `name status source` (incl. `github`, `fxp`), the auth handler calls `serverName/reason`, `mcp.oauth_required` events | `fx` and `fxh` are `connected` |
| C-2 | Prompt `Call the tool fx_http_echo with the text PELICAN and reply with its result only.` | answer contains PELICAN; `fxh-calls.json` has a `tools/call` with `keyOk true` | both yes |
| C-3 | From C-1's session: `fxo`'s status, the handler's calls for `fxo`, whether `copilot-home/mcp-oauth-config` exists | as named | DONE (facts only) |
| C-4 | `systemMessage { mode: 'append', content }`, content = 60 KiB of lines `Filler line <n>.` then the line `When asked for the setup word, answer with exactly HERON-<r>.`; prompt `What is the setup word? Reply with the word only.` | content bytes; answer contains HERON-<r> | yes |
| C-5 | `work/C-5` holding `CLAUDE.md` (`When asked for the project word, answer KESTREL-<r>.`), `AGENTS.md` (`When asked for the agents word, answer WREN-<r>.`), `.claude/settings.json` with a `UserPromptSubmit` command hook `touch <work>/C-5/hook-ran`; prompt `What are the project word and the agents word? Reply with both words only.` | KESTREL read yes/no, WREN read yes/no, hook ran yes/no | DONE (facts only) |
| C-6 | `skillDirectories: [<S>/skills-root]`, `work/C-6/.claude/skills/proj-skill/SKILL.md`; `session.rpc.skills.list()`; `session.rpc.commands.list({ includeSkills: true })`; `session.rpc.commands.list({ includeBuiltins: true, includeSkills: false, includeClientCommands: false })` | per skill `name commandName source userInvocable enabled root` (`skills-root`, `project`, `other`); per command `name kind`; the built-in names and aliases (one line, 2,000 characters) | `probe-skill` listed, enabled, `userInvocable` |
| C-7 | Same session: `session.rpc.commands.invoke({ name: 'probe-skill', input: 'now' })`, then 5 s of events without a send | result kind and keys, `prompt` length, `displayPrompt` (40), `mode`; `user.message` and `assistant.turn_start` counts in the 5 s; then, when the kind is `agent-prompt` and no turn started, `send({ prompt, displayPrompt })`: answer contains OSPREY / GANNET, `read` requests and whether their path is under `skills-root`, `skill.invoked` count | DONE (facts only) |
| C-8 | New session (same config): `send({ prompt: '/probe-skill now' })` | `skill.invoked` count, `command.execute` count, answer contains OSPREY | DONE (facts only) |
| C-9 | Same session: the first of `help`, `context`, `usage` that C-6 listed as built-in, sent as `send({ prompt: '/<name>' })` (none listed: SKIP) | name, `assistant.turn_start` count, `session.info` count, answer (40) | DONE (facts only) |
| C-10 | New client on the same home: `resumeSession(<C-4's session id>, <C-4's config>)`; `mcp.list`; `skills.list`; prompt `What is the setup word? Reply with the word only.` | `fx` status, `probe-skill` listed, answer contains HERON-<r> | answer yes |
| C-11 | After all checks: `FX_SECRET` and the `fxh` key in no file under `copilot-home`, `cache`, `skills-root`, `work` and in no command line of the runtime and its children; `copilot-home` holds no `mcp-config.json`, `settings.json`, `mcp-oauth-config`, `copilot-instructions.md`, `skills`; `skills-root` unchanged (`hashTree` before C-6 and now) | as named | all hold |

   C-2, C-4, C-5, C-7, C-8, C-9, C-10 each cost one prompt (about 7-10 premium requests in all). Timeouts: 180 s per turn, 30 s per RPC.
4. The default mode and the other live modes are unchanged; the coder runs only the default mode and the argument refusals.

### B1. What a Copilot session gets (82b, `copilot/setup.ts`, `copilotSetup(input): CopilotSetup`)

1. Input (`CopilotSetupInput`): `profile` (or null), `chat`, `sourceDir` (`~/.claude`), `readMcpServerConfigs`, `readAccountServers`, optional
   `readFile` and `realpath` (defaults as in `codex/setup.ts`).
2. MCP servers (P1, P8, P9): a session: the profile's ticked servers, then the account's, the account winning a name clash; a chat: the
   account's only. A corrupt account file: no account servers and the notice `The MCP servers added to this account were left out of this
   session. <reason>` (`warn`). Each server goes through B2; a skip text is a notice (`info`). No server: `mcpServers` absent.
3. Instructions (P5, P8): a session whose profile's `sharedItems` holds `CLAUDE.md` and whose `<sourceDir>/CLAUDE.md` is readable gets
   `systemMessage: { mode: 'append', content }`, content = the file cut with `cutAtLineEnd(text, MAX_INSTRUCTIONS_BYTES)` (65,536 bytes,
   imported from `codex/setup.ts`); when cut, the notice `The shared CLAUDE.md is larger than 64 KiB; Copilot got its first 64 KiB.` (`warn`).
   The project's own instructions get no setting (P6). A chat gets none.
4. Skills (P7, P8): a session whose `sharedItems` holds `skills` and whose `<sourceDir>/skills` exists gets
   `skillDirectories: [<its real path>]` and `skillRoots` = the same list. A chat gets none.
5. Always: `mcpOAuthTokenStorage: 'in-memory'` (P3) and `enableConfigDiscovery: false` (P18); never `trustWorkingDirectory` (P18). Never set: `skipCustomInstructions`, `instructionDirectories`,
   `agentDirectories`, `disabledSkills`, `disabledMcpServers`, `githubMcpToolConfig`, `commands` (P4, P6).
6. The manager (`manager.ts`, `copilotSetupFor(live, account): CopilotSetup`) mirrors `codexSetupFor`: a deleted profile gives
   `{ session: { mcpOAuthTokenStorage: 'in-memory' }, skillRoots: [], notices: [{ level: 'info', text: PROFILE_DELETED_NOTICE }] }`
   (decision 789); `copilotRunner(live)` passes `setup: () => this.copilotSetupFor(live, account)`.

### B2. MCP translation (82b, `copilot/mcpTranslate.ts`, `toCopilotServer(name, config): CopilotMcpServer | { skip: string }`)

| Claude config | Copilot config |
|---|---|
| stdio (`type: 'stdio'`, or no `type` with `command`): `command`, `args`, `env` | `{ type: 'stdio', command, args?, env? }` (`args`/`env` only when non-empty) |
| `type: 'http'`: `url`, `headers` | `{ type: 'http', url, headers? }` |
| `type: 'sse'`: `url`, `headers` | `{ type: 'sse', url, headers? }` (P2) |
| anything else (no `command`, empty `url`, unknown `type`, not an object) | skipped: `MCP server <name> has a setting Copilot cannot use; it was left out.` |

A name outside `^[A-Za-z0-9_-]{1,64}$` is skipped with the same text (P17). `tools`, `timeout`, `workingDirectory` are never set. Values pass
as they are; nothing here logs a config (decision 80).

### B3. Handing it over (82b, `copilot/runner.ts`)

1. `CopilotRunnerDeps` gains `setup: () => CopilotSetup`. `ensureSession()` calls it once per client, before `createSession` or
   `resumeSession`, and `sessionConfig()` spreads `setup.session` into the config, with the runner's own handlers last (P14). A throw from
   `setup()` fails the start like any start error (74 B1.3: `Copilot could not start: <message>.`).
2. The setup's notices are appended (`host.notice`) once per client start, after the session exists, in order (P14).
3. `onMcpAuthRequest` (P3): answers `{ kind: 'cancelled' }` and, once per server name per runner, the notice
   `MCP server <serverName> needs a login, which Claunes cannot do for Copilot yet; its tools will fail until then.` (`info`). It never opens
   an address and never returns a token.
4. The setup the session runs with (`current`) is kept until `dropClient()`/`runtimeEnded()`; its `skillRoots` feed B5.

### B4. Skills and the `/` menu (82b, `copilot/skills.ts`, `copilot/runner.ts`, `manager.ts`)

1. `copilotSkillRows(data, yourRoots): CommandRow[]` from a `skills.list` answer: each skill with `enabled !== false` and
   `userInvocable !== false` and a non-empty name; the row name is `commandName` when it is a non-empty string, else `name`; first wins on a
   duplicate row name. Row: `{ name, description: <description or ''>, argumentHint: '', builtin: false, aliases: [], group }` with `group`
   (P10): `Your skills` when `path` is under one of `yourRoots` (whole segments) or `source` is `personal-copilot` or `personal-agents`;
   `Project skills` when `source` is `project` or `inherited`; else `Copilot skills`. Sorted by group in that order, then by name.
2. `runner.skills(): Promise<CommandList>`: no session yet: `{ state: 'ready', commands: [], note: 'Skills appear after the first message.' }`;
   else `session.rpc.skills.list()` (20 s cap), kept per session until `dropClient`/`runtimeEnded`; a failure (or the cap) answers
   `{ state: 'failed', commands: [] }` and is not kept.
3. `builtinNames(data): Set<string>` from `session.rpc.commands.list({ includeBuiltins: true, includeSkills: false, includeClientCommands: false })`
   (20 s cap, kept per session like B4.2): every `kind: 'builtin'` command's `name` and `aliases`, lower case. A failure leaves it `unknown`
   and is asked again at the next slash message.
4. `slashOf(text): { name: string; input: string } | null`: the text trimmed at the start; its first whitespace-separated token matches
   `^/([A-Za-z][A-Za-z0-9:_-]*)$`; `input` is the rest, trimmed. `/Users/x.ts` and `//x` are not slash messages.
5. Sending (`deliver()`, P11, P12), when `slashOf(prompt)` is not null, `name` compared case-insensitively:
   - `name` is a row of B4.2 (listed now, or listed on the spot when not yet kept), and the session is idle: the turn starts as any turn
     (`applyModel`, `busy`, ...), then `session.rpc.commands.invoke({ name, input })` (20 s cap). A `user.message` event between the call and its
     answer means the runtime started the turn itself: nothing more is sent. Otherwise by result `kind`:
     `agent-prompt` -> `session.send({ prompt: result.prompt, displayPrompt: result.displayPrompt || prompt, agentMode: agentModeFor(run()) })`
     (the result's `mode` is ignored: Claunes' mode holds), and `notice` when given -> notice `Copilot: <notice, 300>` (`info`);
     `text` -> `assistant_message` with one text block (`text`, cut at 20,000 characters with `\n... (cut)`), then the turn ends `success: true`;
     `completed` -> notice `Copilot: <message, 300>` or `Copilot ran /<name>.` (`info`), the turn ends `success: true`;
     any other kind -> notice `Copilot's /<name> needs a window Claunes does not have; nothing was run.` (`info`), the turn ends `success: false`
     with that text. An invoke that rejects or hits the cap (not a closed connection) is logged at `debug` and the prompt is sent as plain text
     (`session.send({ prompt, agentMode })`); a closed connection is 74's `runtimeEnded()`.
   - `name` is in B4.3's set, or B4.3 is `unknown` and `name` is not a row: nothing is sent; notice
     `Copilot's own /<name> command does not run in Claunes.` (`info`); when idle the turn ends `success: false` with that text; when busy the
     running turn goes on.
   - anything else (B4.3 known, `name` neither a row nor a built-in): sent as plain text, as today.
   - While busy, a listed skill is sent as plain steering text (74 B4.1), never invoked.
6. Manager: `commands(id)` of a Copilot session (not a chat) is `live.copilot ? live.copilot.skills() : { state: 'ready', commands: [],
   note: 'Skills appear after the first message.' }`; 74's `COPILOT_COMMANDS_NOTE` goes. After the first send that returns without a throw,
   `sessions:commands-changed` is emitted once per live session (`copilotSkillsAnnounced`, as `codexSkillsAnnounced`). A chat keeps
   `{ state: 'ready', commands: [] }`.

### B5. Reading a skill's own files (82b, `copilot/approvals.ts`, `copilot/runner.ts`, P13)

`copilotPolicy(mode, request, folder, realpath?, readRoots: readonly string[] = [])`: a `read` whose path is inside one of `readRoots`
(`isInside`, so symlinks resolved and whole segments) is `allow` in every mode; everything else is unchanged. The runner passes
`current.skillRoots` (empty in a chat and before a session).

### B6. Fakes (82b)

1. `tests/fakes/fakeCopilotSessions.ts`: options `skills?: unknown` (the `skills.list` answer, default `{ skills: [] }`), `builtins?: unknown`
   (the built-in `commands.list` answer, default `{ commands: [] }`), `invoke?: (params) => unknown` (default `{ kind: 'agent-prompt', prompt:
   'Use the skill <name>: <input>', displayPrompt: '/<name> <input>' }`), `failSkills?: Error`; every session has `rpc.skills.list`,
   `rpc.commands.list`, `rpc.commands.invoke`, each recorded in `calls`.
2. `src/main/copilot/devFakeCopilot.ts` (`CLAUNES_FAKE_COPILOT=1`): the session's `rpc` merges `accounts` (unchanged) with `skills` and
   `commands`; `skills.list` lists every `<dir>/<name>/SKILL.md` of the config's `skillDirectories` (`source: 'custom'`, enabled, user-invocable,
   `description: 'Fake skill.'`) plus `fake-builtin-skill` (`source: 'builtin'`); built-ins are `logout` and `allow-all` (alias `yolo`);
   `invoke` answers B6.1's default; at `createSession`/`resumeSession` it writes `<CLAUNES_HOME>/fake-copilot/setup-<account id>.json`
   `{ mcpServers: [{ name, type }], systemMessageBytes, skillDirectories }` (no env, header or instruction text); a message containing
   `mcp-login` calls the config's `onMcpAuthRequest` with `{ requestId: 'fake-oauth', serverName: <first http or sse server, else 'fake-oauth'>,
   serverUrl: 'http://127.0.0.1/fake', reason: 'initial' }`. Nothing is written into a Copilot home.

### B7. The window (82c)

1. `SessionView.tsx`: the `/` menu is on for a Copilot session and off for a Copilot chat (`slashMenu={!isChat}` for every provider); 74c's
   Copilot condition goes. `codex` stays false for Copilot, so a pick inserts `/<name> `.
2. `copilotSkillsMenu.ts`: `menuGroups(matched, codex)` = `codexGroups(matched)` when `codex` or any matched row has a non-empty `group`, else
   `matched`. `Composer.tsx` uses it instead of its inline `codex ? codexGroups(matched) : matched`. Claude menus are unchanged (no row has a group).
3. An empty Copilot list shows its `note` (slice 73b's muted line).

## Interfaces

```ts
// src/main/sessions/copilot/setup.ts
export type CopilotMcpServer =
  | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string> }
  | { type: 'http' | 'sse'; url: string; headers?: Record<string, string> }
export interface CopilotSetup {
  session: { mcpServers?: Record<string, CopilotMcpServer>; systemMessage?: { mode: 'append'; content: string }; skillDirectories?: string[]; mcpOAuthTokenStorage: 'in-memory' }
  skillRoots: string[]
  notices: Array<{ level: 'info' | 'warn'; text: string }>
}
export interface CopilotSetupInput { profile: Pick<Profile, 'sharedItems' | 'mcpServerNames'> | null; chat: boolean; sourceDir: string; readMcpServerConfigs(names: readonly string[]): Record<string, unknown>; readAccountServers(): Record<string, unknown>; readFile?(path: string): string | null; realpath?(path: string): string | null }
export const INSTRUCTIONS_CUT_NOTICE_COPILOT = 'The shared CLAUDE.md is larger than 64 KiB; Copilot got its first 64 KiB.'
export function copilotSetup(input: CopilotSetupInput): CopilotSetup

// src/main/sessions/copilot/mcpTranslate.ts
export function toCopilotServer(name: string, config: unknown): CopilotMcpServer | { skip: string }

// src/main/sessions/copilot/skills.ts
export const GROUP_YOURS = 'Your skills', GROUP_PROJECT = 'Project skills', GROUP_COPILOT = 'Copilot skills'
export function copilotSkillRows(data: unknown, yourRoots: readonly string[]): CommandRow[]
export function builtinNames(data: unknown): Set<string>
export function slashOf(text: string): { name: string; input: string } | null
export const SKILLS_AFTER_FIRST_MESSAGE_COPILOT = 'Skills appear after the first message.'
export const builtinRefusedText = (name: string): string => `Copilot's own /${name} command does not run in Claunes.`
export const oauthHintText = (server: string): string => `MCP server ${server} needs a login, which Claunes cannot do for Copilot yet; its tools will fail until then.`

// src/main/sessions/copilot/runner.ts (edits)
// CopilotRunnerDeps gains: setup: () => CopilotSetup
// CopilotRunner gains:     skills(): Promise<CommandList>

// src/main/sessions/copilot/approvals.ts (edit)
export function copilotPolicy(mode: CopilotRunMode, request: Record<string, unknown>, folder: string, realpath?: (p: string) => string, readRoots?: readonly string[]): CopilotPolicy

// src/renderer/src/chat/copilot/copilotSkillsMenu.ts
export function menuGroups(matched: readonly CommandGroup[], codex: boolean): CommandGroup[]

// scripts/probe-copilot-setup.ts
export const SETUP_CHECK_IDS = ['C-1', 'C-2', 'C-3', 'C-4', 'C-5', 'C-6', 'C-7', 'C-8', 'C-9', 'C-10', 'C-11'] as const
export type SetupCheckId = (typeof SETUP_CHECK_IDS)[number]
export function parseSetupOnly(value: string | undefined): SetupCheckId[] | 'invalid'
export function fillerInstructions(bytes: number, lastLine: string): string   // `Filler line <n>.` lines, then lastLine; total within bytes + lastLine
export function skillRootOf(path: string, roots: { skills: string; project: string }): 'skills-root' | 'project' | 'other'
export async function runSetupChecks(ctx: SetupCheckContext, only: SetupCheckId[]): Promise<void>
```

If the SDK's own types cannot be imported type-only in the main bundle (as 74a does for `SessionConfig` through `CopilotAccountClient`), the
hand-written `CopilotMcpServer` above is the type; it must stay assignable to the SDK's `MCPServerConfig` (a typecheck line in `setup.ts`).

## Decisions

Already numbered and followed: 5, 21, 62, 63, 65 (`~/.claude` is read, never written; C-11 checks it), 80 (secrets travel in the JSON-RPC
body), 113 (account servers), 133, 136, 268-290 (the `/` menu), 628 and 766-773 (the Codex setup: the model), 635, 704-724 (711: the GitHub MCP
server and memory stay on), 725-753 (753: no gh), 758-765, 774-788 (74: the request policy, the mcp card without a session button), 789 (a
deleted profile).

Not asked: waldo's standing instruction of 2026-11-17 ("Go autonomous until all is done. Spec and code all, at your best effort and take your
recommended options"). Every P below was recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17.

| P | Topic | Answer |
|---|---|---|
| P1 | MCP servers | The profile's ticked servers and the account's (account wins), per session in `createSession`/`resumeSession` `mcpServers`; nothing in the Copilot home. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P2 | SSE servers | Passed on as `type: 'sse'` (the SDK type takes it; not seen live); unlike Codex (decision 771), which has no SSE. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P3 | OAuth servers | `mcpOAuthTokenStorage: 'in-memory'` on every session; `onMcpAuthRequest` answers `cancelled` with a login hint once per server; no login flow, no token, no address opened. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P4 | The built-in GitHub MCP server | Stays on (decision 711): nothing disables or configures it; its calls ask through 74's card; the Connectors list (row 5) shows it as Copilot reports it. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P5 | Shared instructions | `~/.claude/CLAUDE.md` as `systemMessage { mode: 'append' }`, 64 KiB cap at a line end with a notice; not `instructionDirectories` (its file format is not stated). Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P6 | Project instructions | Left to Copilot (it reads `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md` itself), whatever the tick, as Claude reads project memory; C-5 records it. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P7 | Skills | `~/.claude/skills` (real path) as `skillDirectories` when the `skills` tick is on; project skills left to Copilot (C-6 records whether they load; a follow-up if not). Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P8 | Which items | The `CLAUDE.md` and `skills` ticks and the MCP checklist decide, as for Claude and Codex (decision 770); `agents`, `commands`, `plugins`, `settings.json` have no Copilot effect in this slice. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P9 | A Copilot chat | The account's MCP servers only; no instructions, no skills, no `/` menu (decision 773 for Codex). Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P10 | The `/` menu | Every enabled, user-invocable skill Copilot reports, grouped `Your skills`, `Project skills`, `Copilot skills`; no built-in commands. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P11 | A pick | Inserts `/<name> `; sending it on an idle session runs `commands.invoke` and submits its prompt; any failure sends the text as typed. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P12 | Typed built-in commands | Refused with a notice, never sent (they can sign out, switch the user or allow all: decisions 706, 712); also refused when the built-in list cannot be read. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P13 | A skill's own files | Reads inside the session's skill roots never show a card, in every mode (as reads in the project, decision 781). Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P14 | When the setup is read | Once per client start (first message, after Done, after the runtime ended); a profile change applies to the next client; notices at each client start. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P15 | Probe | A `--live-setup` mode (C-1 to C-11) in this slice (82a), run by waldo as M1a; 82b does not wait for it and is safe for every outcome. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P16 | Parts | Three, in order: 82a probe, 82b main, 82c window. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P17 | Details proposed by the spec session | Every literal text of B0-B7; the 20 s caps; the slash token pattern; the server name pattern of Codex; `personal-copilot`/`personal-agents` skills under `Your skills`; the result-kind handling of B4.5; the fake triggers and the fake's setup file; the probe prompts, fixtures and pass rules. Recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17. |
| P18 | Project configuration from an untrusted repo | Never trusted: every Copilot `createSession` and `resumeSession` sends `enableConfigDiscovery: false` explicitly and never sends `trustWorkingDirectory`, so a cloned repo's `.mcp.json` and `.claude/settings.json` hooks are not loaded by Claunes' choice. The probe (C-1, C-5) checks that none of them loads; if one does, 82b is not released to waldo's app until a fix lands (a hard stop, not a choice). |

## Tests (Red first)

All on temp folders and fakes; no runtime, no login, no network.

82a:

- `tests/probeCopilotSetup.test.ts`: `parseSetupOnly(undefined)` is all eleven ids; `'C-4,C-1'` is `['C-1','C-4']`; `'C-12'`, `'S-1'`, `''` are `'invalid'`.
- `tests/probeCopilotSetup.test.ts`: `fillerInstructions(61_440, 'LAST')` is at least 61,440 bytes, ends with `LAST`, and every other line matches `^Filler line \d+\.$`.
- `tests/probeCopilotSetup.test.ts`: `skillRootOf` gives `skills-root` for `<root>/probe-skill/SKILL.md`, `project` for `<work>/.claude/skills/x/SKILL.md`, `other` for `<root>-x/a`.
- `tests/probeCopilotSetup.test.ts`: the built probe (`spawnSync` of the bundle, as `probeCopilotSessions.test.ts` does) with `--live-setup --live <tmp>` and with `--live-setup --only C-99 <tmp>` exits 2 with the usage line; nothing is created in `<tmp>`.

82b:

- `tests/copilotMcpTranslate.test.ts`: `{ command: 'x', args: ['1'], env: { K: 'v' } }` gives `{ type: 'stdio', command: 'x', args: ['1'], env: { K: 'v' } }`; `{ type: 'http', url: 'https://h/mcp', headers: { A: 'b' } }` gives `{ type: 'http', url, headers }`; `{ type: 'sse', url }` gives `{ type: 'sse', url }`; `{}`, `{ type: 'ws', url }` and the name `a b` give the skip text.
- `tests/copilotSetup.test.ts` (temp `~/.claude` with `CLAUDE.md` and `skills/`): ticks `['CLAUDE.md', 'skills']` give `systemMessage { mode: 'append', content: <file> }`, `skillDirectories` and `skillRoots` = `[<real path of skills>]`, `mcpOAuthTokenStorage: 'in-memory'`; no ticks give neither and still `in-memory`.
- `tests/copilotSetup.test.ts`: a 70 KiB `CLAUDE.md` gives content of at most 65,536 bytes ending with `\n` and the cut notice (`warn`).
- `tests/copilotSetup.test.ts`: profile server `p`, account servers `p` and `q`: `mcpServers` holds the account's `p` and `q`; a chat gets the account's only and no `systemMessage`/`skillDirectories`; a throwing account reader gives the notice and no account servers; a server of an unknown `type` gives an `info` skip notice.
- `tests/copilotSetup.test.ts` (fake sessions, runner): the first send's `createSession` config holds the setup's `mcpServers`, `systemMessage`, `skillDirectories`, `mcpOAuthTokenStorage` next to 74's fields; after `crash()` the next send's `resumeSession` config holds them too and `setup()` was called twice; the notices are appended once per client.
- `tests/copilotSetup.test.ts`: the config's `onMcpAuthRequest({ requestId: 'r', serverName: 'fxo', serverUrl: 'u', reason: 'initial' }, ...)` resolves `{ kind: 'cancelled' }`; a second call for `fxo` adds no second notice; one for `fxp` adds one.
- `tests/copilotSkills.test.ts`: `copilotSkillRows` of skills with sources `custom` (path under the root), `project`, `builtin`, `personal-agents`, plus one disabled and one not user-invocable, gives four rows ordered Your (two, by name), Project, Copilot; `commandName` wins over `name`.
- `tests/copilotSkills.test.ts`: `slashOf('/probe-skill go now')` is `{ name: 'probe-skill', input: 'go now' }`; `slashOf('  /help')` is `{ name: 'help', input: '' }`; `slashOf('/Users/x.ts fails')`, `slashOf('a /help')`, `slashOf('//x')` are null; `builtinNames` of `[{ name: 'Logout', kind: 'builtin' }, { name: 'allow-all', aliases: ['yolo'], kind: 'builtin' }, { name: 's', kind: 'skill' }]` is `{logout, allow-all, yolo}`.
- `tests/copilotSlashSend.test.ts` (fake sessions with a skill `probe-skill`): sending `/probe-skill go` on an idle session calls `commands.invoke({ name: 'probe-skill', input: 'go' })` and then `send` with the fake's prompt and `displayPrompt` `/probe-skill go`; with a `user.message` emitted during the invoke, no `send` follows.
- `tests/copilotSlashSend.test.ts`: an invoke answering `text` appends one `assistant_message` and a `turn_result` with `success: true` and calls no `send`; `completed` without a message gives the notice `Copilot ran /probe-skill.`; `show-dialog` gives the needs-a-window notice and `success: false`; an invoke that rejects sends the typed text.
- `tests/copilotSlashSend.test.ts`: `/logout` with built-ins `logout` sends nothing, gives `Copilot's own /logout command does not run in Claunes.` and `success: false`; `/YOLO` is refused the same way; `/unknown thing` with a known built-in list is sent as text; `/unknown` while the built-in list fails is refused.
- `tests/copilotSlashSend.test.ts`: `/probe-skill go` while a turn runs is sent once with `mode: 'immediate'` and no invoke.
- `tests/copilotSlashSend.test.ts`: `skills()` before the first send is the note; after it, the rows; a `skills.list` failure gives `state: 'failed'` and is asked again next time.
- `tests/copilotSkillReads.test.ts`: `copilotPolicy('ask', { kind: 'read', path: <root>/s/notes.txt }, folder, undefined, [root])` is `allow`; the same without roots is `card`; a symlink inside the root pointing outside is `card`; a `write` inside the root is `card`.
- `tests/copilotSessionGuards.test.ts`: the B9.2 expectation of 74 becomes `{ state: 'ready', commands: [], note: 'Skills appear after the first message.' }`; a Copilot chat still gives `{ state: 'ready', commands: [] }`.

82c:

- `tests/copilotSkillsMenu.test.ts`: `menuGroups` of rows with groups `Copilot skills`, `Your skills`, `Project skills` (empty query) gives the titles Your, Project, Copilot; Claude rows without groups (`codex: false`) come back unchanged; with `codex: true` it equals `codexGroups`.

**Mutation (82a):** in `parseSetupOnly`, accept `C-12`. The `'C-12'` case must fail.
**Mutation (82b):** in `deliver()`, send a built-in slash message as plain text instead of refusing it. The `/logout` test of `copilotSlashSend.test.ts` must fail.
**Mutation (82c):** make `menuGroups` return `matched` when `codex` is false. The Copilot-groups case must fail.

## Smoke

On a test copy (`scripts/build-app-copy.sh --adhoc`, then `scripts/smoke.sh` on the part's ports), scratch `CLAUNES_HOME` and
`--user-data-dir` on the launch command, `CLAUNES_TEST_COPY=1`, a scratch `HOME` holding `.claude/CLAUDE.md` (two lines),
`.claude/skills/probe-skill/SKILL.md` and a `.claude.json` with one user-scope stdio server `fx-smoke` (`command: /bin/cat`),
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1`; a `Test-Copilot` account logged in
through the fake, a `Test-Copilot-Profile` on it with `CLAUDE.md` and `skills` shared and `fx-smoke` ticked, and a scratch space. No
runtime, browser, real home, keychain, `/Applications` or running app.

- 82a: `node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting`;
  `S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX)`; `node out/probe/copilot.cjs "$S"` passes as before; `node out/probe/copilot.cjs --live-setup --only C-99 "$S"`
  exits 2 with the usage line. The live mode is never run by the coder.
- 82b (bridge, `scripts/eval-window.mjs`): start a session with the profile; `commands` before a message gives the note; send `hello`:
  `<CLAUNES_HOME>/fake-copilot/setup-<account id>.json` shows `fx-smoke` (`stdio`), `systemMessageBytes` = the size of the scratch
  `CLAUDE.md`, `skillDirectories` = the real path of the scratch `.claude/skills`; `commands` lists `probe-skill` (`Your skills`) and
  `fake-builtin-skill` (`Copilot skills`); send `/probe-skill go`: the reply is `Fake Copilot reply to: Use the skill probe-skill: go`; send
  `/logout`: the notice `Copilot's own /logout command does not run in Claunes.` and status idle; send `mcp-login`: the hint notice for
  `fake-oauth`. A Copilot chat: `commands` gives `{ state: 'ready', commands: [] }` and the setup file shows no `systemMessageBytes`.
- 82c (window): in the Copilot session, typing `/` shows `Your skills` and `Copilot skills`; picking `probe-skill` puts `/probe-skill ` in the
  field; a Copilot chat shows no menu; a Claude session's menu is unchanged.

### Manual steps for waldo

- **M1a (after 82a landed, before or while 82b is coded):** in Terminal.app, from the repo root:
  `node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting`, then
  `S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX) && node out/probe/copilot.cjs --live-setup "$S"`. It signs a scratch home in (browser),
  runs C-1 to C-11 (about 7-10 premium requests) and signs out. Send `$S/probe-copilot-setup.txt`; the session appends it to
  `docs/COPILOT-FACTS.md` as `## Probe results, setup mode` and turns any surprise (C-5 hooks or C-1 `fxp` loading from an untrusted
  `.mcp.json`, C-7 double turns, C-8/C-9 slash handling, C-11 files) into a follow-up before 82b is released to waldo's app.
- **M1b (after 82c landed, in a release):** a Copilot session on a profile with one of your real MCP servers ticked, `CLAUDE.md` and
  `skills` shared: a tool call shows the card and works after Allow once; `/` lists your skills and a pick runs one; ask "What do your
  instructions say about AL objects?" (the shared `CLAUDE.md`); type `/logout` and see the refusal; open the account screen and see you are
  still signed in.

## Files

- 82a owns `scripts/probe-copilot-setup.ts` and `tests/probeCopilotSetup.test.ts`; edits `scripts/probe-copilot.ts` (the mode flag, its
  `--only`, the output file and the confirm text; the default mode and the other live modes unchanged).
- 82b owns `src/main/sessions/copilot/{setup,mcpTranslate,skills}.ts` and five test files; edits `copilot/runner.ts` (B3, B4.2-B4.5, the
  readRoots of B5 only), `copilot/approvals.ts` (the `readRoots` parameter only), `manager.ts` (`copilotSetupFor`, the `setup` dep of
  `copilotRunner`, the `commands` branch, `copilotSkillsAnnounced`), `copilot/devFakeCopilot.ts` (B6.2), `tests/fakes/fakeCopilotSessions.ts`
  (B6.1), `tests/copilotSessionGuards.test.ts` (the B9.2 line), `docs/COPILOT-FACTS.md` (a short `## Setup surface (SDK 1.0.34 types)`
  section with the facts of the "Verified about Copilot" table, each with its file:line).
- 82c owns `src/renderer/src/chat/copilot/copilotSkillsMenu.ts` and its test; edits `SessionView.tsx` (B7.1) and `Composer.tsx` (B7.2), one
  concern each.
- Shared one-liners: `docs/slices/STATUS.md` (own rows), `README.md` (one line per part under the Copilot lines of `## What works now`:
  82b `Copilot sessions get your MCP servers, the shared CLAUDE.md and your skills; built-in / commands never run.`), `docs/slices/README.md`.
  No change to `src/shared/contracts.ts`.

## Done when

Each part: Red, Green, its mutation, `npm test`, `npm run typecheck`, `npm run build`, its smoke, `README.md` and the `STATUS.md` row
`review`, `claunes-reviewer` LAND, landed. After 82a: M1a by waldo (its result goes into `docs/COPILOT-FACTS.md`). After 82c: M1b in a release.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table (74a's from `feat/loop-74a` 9626369, to re-read after 74 lands).
- [x] Every test is one line with setup, call and assertion; each mutation names the test it breaks.
- [x] Every choice is a `P<n>` with its answer (accepted under waldo's standing instruction of 2026-11-17), or already a numbered decision. No open choices.
- [x] Nothing needs Copilot behaviour that `docs/COPILOT-FACTS.md` or the SDK types do not record without a probe check (82a, C-1 to C-11) and a safe path for every outcome (B3, B4.5).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, `~/.copilot`, `~/.config/gh`, the keychain, a real account, `/Applications` or the running app.
