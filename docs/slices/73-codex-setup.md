---
slice: 73
title: Codex setup
parts: 73a, 73b
depends: 71
owns.73a: src/main/sessions/codex/{setup,skills,mcpTranslate}.ts, tests/codexSetup.test.ts, tests/codexMcpTranslate.test.ts, tests/codexSkills.test.ts, tests/codexMcpApproval.test.ts
edits.73a: src/main/sessions/codex/{runner,approvals,translate}.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/codex/devFakeCodex.ts, tests/fakes/fakeCodexThreads.ts, docs/CODEX-FACTS.md
owns.73b: src/renderer/src/chat/codex/codexSkillsMenu.ts, tests/codexSkillsMenu.test.ts
edits.73b: src/renderer/src/chat/codex/{codexCardView.ts,CodexPermissionCard.tsx}, src/renderer/src/chat/{Composer.tsx,SlashMenu.tsx,MessageList.tsx}, src/renderer/src/overview/SessionView.tsx, tests/codexPermissionCard.test.ts
---

# Slice 73: Codex setup

`now`, released by waldo 2026-11-16. Depends on: 71 (done, its live run M1 done 2026-11-16). Decisions: 13, 63, 64, 80, 113, 133, 136, 624, 628, 635,
641, 675-703, 754-757; P1-P8 below. Owns: see the frontmatter.

Fourth spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 4). Facts: `docs/CODEX-FACTS.md`, sections "MCP servers",
"Instructions, skills, modes" and "Probe results, setup mode (Go, 2026-11-16)".

## Goal

A Codex session gets the setup a Claude session on the same profile gets: the profile's and the account's MCP servers (stdio and HTTP),
the shared `~/.claude/CLAUDE.md` and the project's `CLAUDE.md` as instructions, and the skills of `~/.claude/skills`. Every MCP tool call
shows a card. The `/` menu of a Codex session lists the skills Codex reports, and a pick invokes the skill.

Out of scope, by name: an MCP OAuth login (only a hint), SSE servers (left out), plugins and hooks, `codex_apps` settings (left as Codex
has it), the Connectors and Context sections of the right panel (spec 6), remembering an MCP approval (`_meta.persist`, not verified),
a Codex chat's setup beyond the account's MCP servers.

## Verified against the code (2026-11-16, commit d9e9507)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `thread/start` sends `{ cwd, sandbox, approvalPolicy, model? }`, `thread/resume` `{ threadId, cwd, sandbox, approvalPolicy, initialTurnsPage? }`; neither sends `config` or `developerInstructions` | `src/main/sessions/codex/runner.ts:286-321` | B2 adds both to start and resume |
| `CodexRunnerDeps { host, account, connect, version, now?, timers? }`; built in `manager.ts` with `createCodexRunner({ host, account, connect, version, now })`; no profile, setup or MCP input | `runner.ts:18-27`; `manager.ts:1899` | B1 adds a `setup` input computed by the manager |
| A Claude session's setup: `sessionSetupContent` puts the profile's MCP servers (`profile.mcpServerNames` through `mcpConfigs(names)`) and the account's (`accountMcpConfigs()`) into `{ ...mcpServers, ...accountServers }` (account wins); `memory = shared('CLAUDE.md')`; skills reach Claude through the `shared` plugin's symlink when `skills` is shared | `src/main/setups/options.ts:249-294`; `src/main/setups/build.ts:17-58` | B1 mirrors these rules for Codex |
| Readers: `readMcpServerConfigs(names)` (user-scope servers of `~/.claude.json`), `readAccountServerConfigs(paths.accountMcpFile(id))` (throws `AccountServersCorruptError`) | `src/main/mcp/servers.ts:56`; `src/main/mcp/accountServers.ts:189`; wired `src/main/sessions/singleton.ts:88-95` | B1 uses the same readers through the manager's deps |
| Stored server shapes: stdio `{ type?: 'stdio', command, args?, env? }` (no `type` with `command` means stdio), http/sse `{ type: 'http' \| 'sse', url, headers? }` | `src/main/mcp/accountServers.ts:107-110`; `src/main/mcp/servers.ts:22` | B3 translates these |
| `Profile.sharedItems: SharedItem[]` with `skills`, `CLAUDE.md` among them; `Profile.mcpServerNames?` | `src/shared/contracts.ts:15-16`, `:128`, `:149-150` | P5: the same ticks decide for Codex |
| Elicitations are declined with the notice "Codex asked for input for a connector; connectors come with a later update." | `src/main/sessions/codex/approvals.ts:113-115` | B4 replaces it with a card |
| Codex `UserInput` in the runner has `text` and `localImage` only | `src/main/sessions/codex/translate.ts:8` | B5 adds `{ type: 'skill', name, path }` |
| `commands(id)` of a Codex session returns `{ state: 'ready', commands: [], note: CODEX_COMMANDS_NOTE }`; no list-only process for Codex | `src/main/sessions/manager.ts:262`, `:717`, `:757` | B5 returns the skills instead |
| `CommandRow { name, description, argumentHint, builtin, aliases }`; the menu groups by `builtin` ('Skills and commands', 'Built-in') | `src/shared/contracts.ts:793-806`; `src/shared/slashCommands.ts:84-85` | P3 needs a third group: an add-only `group?` on `CommandRow` |
| The renderer turns the menu off for Codex: `slashMenu={!isChat && !codex}`; a pick only inserts `/<name> ` | `src/renderer/src/overview/SessionView.tsx:268`; `src/renderer/src/chat/Composer.tsx:124-127` | B6 turns it on for a Codex session; a pick inserts `$<name> ` |
| `codexCardView(request)` builds the Codex card for `CodexCommand` / `CodexFileChange` | `src/renderer/src/chat/codex/codexCardView.ts` (slice 68c P-a) | B6 adds `CodexMcpCall` |
| A Codex chat: read-only, approvals `never`, the shared chat folder; a Claude chat gets the account's MCP servers only and no `CLAUDE.md` (`purpose: 'chat'`) | `src/main/sessions/codex/threadParams.ts`; `src/main/setups/options.ts:228-247` | P8: a Codex chat gets the account's servers only |

## Behaviour

### B1. What a Codex session gets (73a, `codex/setup.ts`, `codexSetup(input): CodexSetup`)

1. Input: the profile (or none for a chat), the account, the project path, the readers of the Claude path, `~/.claude` (the source
   dir) and `homes` for `assertCodexHome`.
2. MCP servers: for a session the profile's ticked servers (`profile.mcpServerNames` through `readMcpServerConfigs`) then the account's
   (`readAccountServerConfigs`), account winning a name clash (as `options.ts:285`); for a chat the account's only (P8). A corrupt
   account file gives the notice of the Claude path ("The MCP servers added to this account were left out of this session. ...") and
   no account servers. Each server goes through B3.
3. Instructions (P4, P5): when the profile's `sharedItems` holds `CLAUDE.md` and `~/.claude/CLAUDE.md` exists, its text is the
   `developerInstructions`, cut to 64 KiB (65,536 bytes) at a line end; when cut, the notice `The shared CLAUDE.md is larger than 64 KiB;
   Codex got its first 64 KiB.` (`warning`). The project's own `CLAUDE.md` comes in through `config.project_doc_fallback_filenames:
   ['CLAUDE.md']` (Codex reads it only where there is no `AGENTS.md`). A chat gets neither.
4. Skills (P5): when `sharedItems` holds `skills` and `~/.claude/skills` exists, its real path is the extra skill root. A chat gets none.
5. Result: `CodexSetup { config: { mcp_servers?: Record<string, CodexMcpServer>, project_doc_fallback_filenames?: string[] },
   developerInstructions: string | null, skillRoots: string[], notices: Array<{ level, text }> }`. Computed once when the runner
   starts its process; a change to the profile applies to the next process (the next session or after Done).

### B2. Handing it over (73a, `runner.ts`)

1. After the handshake, when `skillRoots` is not empty: `skills/extraRoots/set { extraRoots: skillRoots }` (20 s); a failure gives the
   notice `Codex could not load your skills: <message, 300 characters>.` and the session goes on.
2. `thread/start` and `thread/resume` both carry `config` and `developerInstructions` from B1 (resume too, so a reopened session has the
   same setup). Nothing is written to the Codex home or a file (CODEX-ROADMAP rule; decision 80: the values travel over stdin).
3. The setup's notices are appended once, when the process starts.

### B3. MCP translation (73a, `codex/mcpTranslate.ts`, `toCodexServer(name, config): CodexMcpServer | { skip: string }`)

| Claude config | Codex config |
|---|---|
| stdio (`type: 'stdio'` or no `type` with `command`): `command`, `args`, `env` | `{ command, args?, env? }` |
| `type: 'http'`: `url`, `headers` | `{ url, http_headers? }` |
| `type: 'sse'` | skipped (P6): `MCP server <name> uses SSE, which Codex does not support; it was left out.` |
| anything else (no `command`, no `url`, unknown `type`) | skipped: `MCP server <name> has a setting Codex cannot use; it was left out.` |

A name Codex would reject (anything but `[A-Za-z0-9_-]{1,64}`) is skipped with the second text. Values are passed as they are; no secret
is logged.

### B4. MCP calls (73a, `approvals.ts`)

1. P1: `mcpServer/elicitation/request` becomes a card: `host.requestPermission({ toolName: 'CodexMcpCall', input: { server: serverName,
   tool: _meta.tool_name, params: _meta.tool_params_display ?? _meta.tool_params, description: _meta.tool_description, message },
   hasSuggestions: false, blockedPath: null, decisionReason: null })`. Missing `_meta` fields are `null`.
2. Answers: `allow_once` → `{ action: 'accept', content: {}, _meta: null }`; `deny` → `{ action: 'decline', content: null, _meta: null }`;
   `stop` → `{ action: 'cancel', content: null, _meta: null }` (and the turn is stopped as any Stop card). `allow_session` is never
   offered for this card.
3. The old decline notice of decision 689 for elicitations is removed; `item/permissions/requestApproval` keeps being declined.
4. In a chat the same card (decision 641: the account's MCP servers ask on each use).
5. OAuth (P6): when Codex reports a configured server with `authStatus` other than `unsupported` and not logged in (an `mcpServer/
   startupStatus/updated` or an `mcpToolCall` error naming auth), the notice once per server `MCP server <name> needs a login, which
   Claunes cannot do for Codex yet; its tools will fail until then.` (`info`). (No command is named: Claunes' bundled `codex` is not on
   the Terminal tab's PATH, so a typed `codex mcp login` would not reach this account.)

### B5. Skills in the `/` menu (73a, `codex/skills.ts`, `manager.commands`)

1. `commands(id)` of a Codex session (not a chat): when its process runs, `skills/list { cwds: [projectPath] }` (20 s), cached for the
   process; before the first message, `{ state: 'ready', commands: [], note: 'Skills appear after the first message.' }`. A failure:
   `{ state: 'failed', commands: [] }`.
2. Each enabled skill becomes `CommandRow { name, description, argumentHint: '', builtin: false, aliases: [], group }` with `group`
   (P3): `Your skills` for a skill under a skill root of B1.4, `Codex skills` for one under `CODEX_HOME/skills/.system`, `Project skills`
   for anything else. Sorted by group in that order, then by name.
3. Sending: a message whose text holds `$<name>` for a listed skill gets one input item `{ type: 'skill', name, path }` per distinct
   skill, after the text item (both forms verified, X-5, X-6). Names not in the list stay plain text.

### B6. The window (73b)

1. `SessionView.tsx`: the `/` menu is on for a Codex session (`slashMenu={!isChat}`); a Codex chat keeps it off.
2. `Composer.tsx`: in a Codex session a pick inserts `$<name> ` instead of `/<name> `.
3. `SlashMenu.tsx` groups rows by `row.group` when set (titles as given, order `Your skills`, `Project skills`, `Codex skills`), else as
   today. `CommandList.note` is shown as a muted line when the list is empty.
4. `codexCardView`: `CodexMcpCall` → title `Codex wants to use <tool> (<server>)`, the tool description below, the params in a `pre`
   (JSON, 2-space indent, cut to 4,000 characters), buttons `Allow once`, `Deny`, `Stop`; resolved lines as for the other Codex cards.
   `MessageList` picks it with the other Codex cards.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// CommandRow
  group?: string    // slice 73: a Codex skill's group ('Your skills' | 'Project skills' | 'Codex skills')

// src/main/sessions/codex/setup.ts
export interface CodexMcpServer { command?: string; args?: string[]; env?: Record<string, string>; url?: string; http_headers?: Record<string, string> }
export interface CodexSetup { config: { mcp_servers?: Record<string, CodexMcpServer>; project_doc_fallback_filenames?: string[] }; developerInstructions: string | null; skillRoots: string[]; notices: Array<{ level: 'info' | 'warning'; text: string }> }
export interface CodexSetupInput { profile: Pick<Profile, 'sharedItems' | 'mcpServerNames'> | null; chat: boolean; sourceDir: string; readMcpServerConfigs(names: readonly string[]): Record<string, unknown>; readAccountServers(): Record<string, unknown>; readFile?(path: string): string | null; realpath?(path: string): string | null }
export function codexSetup(input: CodexSetupInput): CodexSetup
export const MAX_INSTRUCTIONS_BYTES = 65_536
// src/main/sessions/codex/mcpTranslate.ts
export function toCodexServer(name: string, config: unknown): CodexMcpServer | { skip: string }
// src/main/sessions/codex/skills.ts
export function skillRows(data: unknown, roots: { user: string[]; system: string }): CommandRow[]
export function skillInputs(text: string, skills: ReadonlyArray<{ name: string; path: string }>): Array<{ type: 'skill'; name: string; path: string }>
// runner.ts: CodexRunnerDeps gains `setup: () => CodexSetup` and CodexRunner gains `skills(): Promise<CommandList>`
// src/renderer/src/chat/codex/codexSkillsMenu.ts
export function skillPickText(name: string): string          // `$${name} `
export function groupRows(rows: CommandRow[]): Array<{ title: string; rows: CommandRow[] }>
```

## Decisions

Followed: 13, 63, 64, 80, 113, 133, 136, 624, 628, 635, 641, 675-703 (689 narrowed: elicitations now ask), 754-757. P<n> is decision 765 + n (766-773).

| P | Choice | waldo's answer |
|---|---|---|
| P1 | MCP tool calls | A card per call: Allow once, Deny, Stop. No "for the session" (remembering is not verified). |
| P2 | `codex_apps` | Left on as Codex has it; its calls ask through the same card. |
| P3 | The `/` menu | Every skill Codex reports, grouped `Your skills`, `Project skills`, `Codex skills`; a pick invokes the skill. |
| P4 | Instructions | Both: the shared `~/.claude/CLAUDE.md` as `developerInstructions` (64 KiB cap with a notice) and the project `CLAUDE.md` via the fallback name. |
| P5 | Which items | The profile's shared-items ticks and MCP checklist decide for Codex as for Claude; the account's servers always come. |
| P6 | SSE and OAuth servers | SSE left out with a notice; an OAuth server is passed on, with a login hint when Codex reports it needs one. |
| P7 | Parts | Two, in order: 73a main, 73b the window. |
| P8 | Details proposed by the spec session | Accepted at release: Every literal text of B1-B6; a Codex chat gets the account's MCP servers only, no instructions, no skills, no menu (as a Claude chat); setup computed once per process; `$<name>` detection adds skill input items; skills listed after the first message; the `group` field. |

## Tests (Red first)

73a:
- `tests/codexMcpTranslate.test.ts`: `toCodexServer('a', { command: 'x', args: ['1'], env: { K: 'v' } })` is `{ command: 'x', args: ['1'], env: { K: 'v' } }`; `{ type: 'http', url: 'https://h/mcp', headers: { A: 'b' } }` gives `{ url, http_headers: { A: 'b' } }`; `{ type: 'sse', url }` gives `{ skip }` with the SSE text; `{}` and a name with a space give the second text.
- `tests/codexSetup.test.ts` (temp `~/.claude`): with `sharedItems: ['CLAUDE.md', 'skills']` the setup has `developerInstructions` = the file, `skillRoots` = `[<real path of skills>]`, `config.project_doc_fallback_filenames` `['CLAUDE.md']`; without the ticks all three are absent.
- `tests/codexSetup.test.ts`: a 70 KiB `CLAUDE.md` gives 64 KiB or less ending at a line end and the warning notice.
- `tests/codexSetup.test.ts`: profile server `p` and account servers `p`, `q`: `mcp_servers` has the account's `p` and `q`; a chat gets only the account's; a corrupt account file gives the notice and no account servers.
- `tests/codexMcpApproval.test.ts` (fake Codex): an elicitation with `_meta { tool_name: 'fx_echo', tool_params_display: ... }` becomes one `requestPermission` with `toolName: 'CodexMcpCall'`; `allow_once` answers `{ action: 'accept', content: {}, _meta: null }`, `deny` `decline`, `stop` `cancel`.
- `tests/codexSkills.test.ts`: `skillRows` of a `skills/list` answer with a user, a project and a `.system` skill gives three rows in the order Your, Project, Codex; a disabled skill is left out.
- `tests/codexSkills.test.ts`: `skillInputs('use $a and $a, not $zz', [{ name: 'a', path: '/s/a/SKILL.md' }])` is one item for `a`.
- `tests/codexSetup.test.ts` (runner + fake): the first send calls `skills/extraRoots/set` with the roots, then `thread/start` with `config` and `developerInstructions`; a resume carries them too.

73b:
- `tests/codexSkillsMenu.test.ts`: `skillPickText('probe')` is `$probe `; `groupRows` orders the groups Your, Project, Codex and keeps rows without a group in today's groups.
- `tests/codexPermissionCard.test.ts`: `codexCardView` for `CodexMcpCall` has the title `Codex wants to use fx_echo (fx)`, the buttons `Allow once`, `Deny`, `Stop`, no session button.

**Mutation** (73a): in `approvals.ts` answer `allow_once` with `decline`. The `codexMcpApproval.test.ts` mapping test must fail.

## Smoke

On a test copy (`scripts/build-app-copy.sh --adhoc`, `scripts/smoke.sh`, scratch `CLAUNES_HOME` on the launch command, scratch `HOME`
with a `.claude/CLAUDE.md`, `.claude/skills/probe-skill/SKILL.md` and a `.claude.json` with one stdio server, `CLAUNES_FAKE_SDK=1
CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1`). The dev fake Codex records the `config`, `developerInstructions` and extra roots it got and
answers `skills/list`; a message with `mcp-call` asks one elicitation.

73a: a Codex session on a profile with `CLAUDE.md`, `skills` and the server ticked: the fake's log shows the three; `mcp-call` gives a
`CodexMcpCall` card; `allow_once` runs it. `commands` after the first message lists `probe-skill` under `Your skills`.

73b: the window: `/` in a Codex session shows the groups; a pick inserts `$probe-skill `; the MCP card shows its title and three buttons.

### Manual steps for waldo

M1 after 73b lands, in a release: a Codex session on a profile with one of your real MCP servers ticked: a tool call shows the card and
works after Allow once; `/` lists your skills, a pick runs one; asking Codex "What do your instructions say about AL objects?" shows it
read the shared `CLAUDE.md`.

## Files

- 73a owns `src/main/sessions/codex/{setup,skills,mcpTranslate}.ts` and its tests; edits the files in `edits.73a`, one concern each.
- 73b owns `src/renderer/src/chat/codex/codexSkillsMenu.ts` and its test; edits the files in `edits.73b`.
- Shared one-liners: `src/shared/contracts.ts` (the `group` field, add-only), `docs/slices/STATUS.md`, `README.md` (one line under
  `## Codex`: `Codex sessions get your MCP servers, CLAUDE.md and skills.`).

## Done when

Each part: Red, Green, the mutation (73a), smoke, `STATUS.md` row `review`, `claunes-reviewer` LAND, landed. After 73b: waldo's M1 on a
release.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
