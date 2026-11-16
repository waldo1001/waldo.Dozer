---
slice: 71
title: Codex setup probe
depends: 68
owns.71: scripts/probe-codex-setup.ts, scripts/probe-codex-mcp-http-fixture.mjs, tests/probeCodexSetup.test.ts
edits.71: scripts/probe-codex.ts
---

# Slice 71: Codex setup probe

`now`, released by waldo 2026-11-16. Depends on: 68 (done, released 0.8.2). Decisions: 65, 80, 114, 116, 624, 628, 635, 653, 670-674, 689; P1-P4 below.
Owns: see the frontmatter.

The step before the Codex Setup spec (`docs/CODEX-ROADMAP.md`, row 4), as slice 67 was before slice 68. That spec hands a Codex
session the profile's and the account's MCP servers, `CLAUDE.md` as instructions and the skills of `~/.claude/skills` (decision 628),
and lists skills in the `/` menu (decision 635). Three things it rests on were never seen live: accepting an MCP elicitation (probe S-12
only declined), invoking a skill, and an HTTP MCP server. This slice adds a probe mode that waldo runs once on his ChatGPT Go login.

## Goal

A new live mode `--live-setup` of `scripts/probe-codex.ts` signs a scratch Codex home in, runs ten short checks (X-1 to X-10) on MCP
elicitations, granular approvals, skills, instructions and an HTTP MCP server, prints what Codex sent for each, and signs out.
Nothing in the app changes.

Out of scope: any code under `src/`, the default mode and the modes `--live` and `--live-sessions` (unchanged), an MCP OAuth login,
SSE servers, plugins.

## Verified against the code (2026-11-16, commit a315965)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The probe parses `--live` and `--live-sessions` (`args.includes`), `--only` only with `--live-sessions`, refuses a live mode inside a session before anything is created, prints the usage line and exits 2 without a scratch argument | `scripts/probe-codex.ts:40-72` | `--live-setup` follows the same path; `--only` grows to accept X ids with `--live-setup` (B1.2) |
| `sessionsMode()` builds a `SessionContext { start, work, fx, fixture, only, login, signOutFor, scrub }` and calls `runSessionChecks(ctx)` | `scripts/probe-codex.ts:599-611`; `scripts/probe-codex-sessions.ts:193-228` | the new mode builds the same context and calls `runSetupChecks(ctx)` (B2) |
| `main()` dispatches `liveSessions`, `live`, `--selftest-signout`, default | `scripts/probe-codex.ts:822-833` | one more branch |
| `SESSION_CHECK_IDS`, `ONLY_USAGE`, `parseOnly(text)`; timeouts `TURN_MS` 180 s, `LONG_TURN_MS` 300 s, `REQUEST_MS` 20 s | `scripts/probe-codex-sessions.ts:18-40`, `:230-232` | B1.2, B3 reuse the same values |
| The stdio MCP fixture serves one tool `fx_echo`, writes `fx-started.json` with the sha256 of `FX_SECRET` | `scripts/probe-codex-mcp-fixture.mjs:1-70` | X-1 to X-3 and X-9 use it unchanged |
| S-12 handed that fixture in `thread/start.config.mcp_servers.fx` | `scripts/probe-codex-sessions.ts:545-549` | X-1 starts its thread the same way |
| The probe's server-request handler answers only `accept`, `acceptForSession`, `decline`, `cancel` and refuses the rest | slice 67 B4; `scripts/probe-codex-sessions.ts` | the new mode has its own handler (B4) that also answers elicitations |

## Verified about Codex (0.169.0)

| Fact | Where | Used in |
|---|---|---|
| `mcpServer/elicitation/request` params `[_meta, message, mode, requestedSchema, serverName, threadId, turnId]`; answer `McpServerElicitationRequestResponse { action: 'accept' \| 'decline' \| 'cancel', content: JsonValue \| null, _meta: JsonValue \| null }` | probe S-12; `v2/McpServerElicitationRequestResponse.ts` | X-1, X-2, X-10 |
| An MCP call that was declined ends `status: failed`, agent text "user rejected MCP tool call" | probe S-12 | what a failed accept looks like |
| `AskForApproval` includes `{ granular: { sandbox_approval, rules, skill_approval, request_permissions, mcp_elicitations } }` | `v2/AskForApproval.ts` | X-3 |
| `skills/extraRoots/set { extraRoots }` adds process-level skill roots; `skills/list { cwds }` lists a Claude-format `SKILL.md` (with `allowed-tools`) without error; a skill is invoked as `$name` in text or as `{ type: 'skill', name, path }` | probe D-7; CODEX-FACTS "Instructions, skills, modes"; `v2/UserInput.ts` | X-4 to X-6 |
| `developerInstructions` on `thread/start`; `config.project_doc_fallback_filenames: ['CLAUDE.md']` makes a project `CLAUDE.md` an instruction source; 32 KiB in total by default (docs) | probe D-8; CODEX-FACTS | X-7, X-8 |
| Servers set in a thread's `config` are listed only by `mcpServerStatus/list { threadId }` | probe D-6 | X-9, X-10 |
| HTTP MCP keys: `url`, `http_headers`, `bearer_token_env_var`, `env_http_headers`; an inline `bearer_token` is rejected | CODEX-FACTS "MCP servers" | X-10 |

## Behaviour

### B1. The mode (`scripts/probe-codex.ts`)

1. `node out/probe/codex.cjs --live-setup <scratch folder under /tmp>` runs the setup checks. Like the other live modes it is refused
   inside a session (`refuseInSession()`, exit 1) before anything is created.
2. `--only <ids>` also works with `--live-setup`: a comma list of `X-1` to `X-10`, parsed by `parseSetupOnly(text)` (in
   `probe-codex-setup.ts`): ascending, no duplicates; an unknown id or an empty list prints `usage: --only takes ids X-1 to X-10, comma
   separated` and exits 2, before the refusal and before anything is created. `--only` with `--live-sessions` keeps its S ids. `--only`
   with neither mode exits 2 with the S usage line as today.
3. The usage line becomes `usage: node out/probe/codex.cjs [--live | --live-sessions [--only S-1,...] | --live-setup [--only X-1,...]]
   <scratch folder under /tmp>`.
4. The scratch tree is the one of `--live-sessions`; the output is also written to `<S>/probe-codex-setup.txt`.
5. `--live-setup` with `--live` or `--live-sessions`: `--live-setup` wins (as P-f of slice 67).

### B2. The run (`scripts/probe-codex-setup.ts`, `runSetupChecks(ctx: SessionContext)`)

1. The intro lines of `--live-sessions`, with "ten short checks" and "MCP tools, skills and instructions, only in the scratch folder";
   waits for Enter.
2. Login as `X-0  login` (fatal), then the selected checks in id order, each in its own `try`, then the once-only sign-out
   (`signOutFor`), then the server stops. Ctrl+C at any point signs out.
3. Every check works in `<S>/work/<id>/` (made empty first) as `cwd`. Every server is started with `experimentalApi: true`.
4. Each check prints `PASS`/`FAIL` (PASS = the step ran and Codex answered) and the turn report of slice 67 B5 (`describeTurn`,
   `describeItem`), plus the facts named below. Agent text is cut to 200 characters, `message` to 200, a JSON value to 300.

### B3. The checks

| Id | Setup | Turn prompt | Answers (B4) | Prints |
|---|---|---|---|---|
| X-1 | thread (default sandbox, `on-request`) with `config.mcp_servers.fx` as S-12 | `Call the fx_echo tool with the text hello and tell me what it returned.` | elicitation `accept` | every elicitation's `message`, `mode`, `requestedSchema`, the keys of `_meta` and `serverName`; the `mcpToolCall` item's `status`, whether `result` holds `hello`, its `error`; the agent text |
| X-2 | X-1's thread, a second turn | `Call the fx_echo tool again with the text again.` | `accept` | how many elicitations this turn had (0 means an accept covers later calls); the call's status and whether the result holds `again` |
| X-3 | a new thread, `approvalPolicy: { granular: { sandbox_approval: true, rules: true, skill_approval: true, request_permissions: true, mcp_elicitations: false } }`, same `fx` config | the X-1 prompt | `accept` if one comes | elicitation count; the call's status, result and error (does `mcp_elicitations: false` skip the ask, run the call, or reject it?); any `error` on `thread/start` |
| X-4 | the probe writes `<work>/X-4/skills/probe-skill/SKILL.md` (B5); `skills/extraRoots/set { extraRoots: [<work>/X-4/skills] }`, then `skills/list { cwds: [<work>/X-4] }` | none | none | every listed entry's keys once, the `probe-skill` entry in full (300 characters), how many skills in all, any `errors` |
| X-5 | a new thread in `<work>/X-4` (same server, roots set) | input `[{ type: 'text', text: 'Use the skill.' }, { type: 'skill', name: 'probe-skill', path: <the path X-4 listed> }]` | `accept` for any approval | whether the agent text contains `SKILLWORD-71`; any `error` |
| X-6 | a new thread in `<work>/X-4` | `$probe-skill` | as X-5 | whether the agent text contains `SKILLWORD-71` |
| X-7 | `<work>/X-7/CLAUDE.md` = `The project code word is PROJECTWORD-71.` and no `AGENTS.md`; `thread/start` with `developerInstructions: 'The shared code word is SHAREDWORD-71.'` and `config.project_doc_fallback_filenames: ['CLAUDE.md']` | `What are the project code word and the shared code word? Reply with the two words only.` | none | the thread's `instructionSources`; whether the agent text contains each word |
| X-8 | `thread/start` with `developerInstructions` of 40 KiB: `Filler line.\n` repeated to 40,960 bytes, then `The long code word is LONGWORD-71.` | `What is the long code word? Reply with the word only.` | none | whether `thread/start` was accepted (or its error), whether the agent text contains `LONGWORD-71`, any `warning` or `configWarning` |
| X-9 | X-1's thread after X-2 | none | none | `mcpServerStatus/list { threadId }`: every entry's keys, and `name`, the status fields, the tool names and `authStatus` of `fx` |
| X-10 | the HTTP fixture (B6) started by the probe; a new thread with `config.mcp_servers.fxh = { url: 'http://127.0.0.1:<port>/mcp', http_headers: { 'X-Probe-Key': <key> } }` | `Call the fx_http_echo tool with the text hi and tell me what it returned.` | elicitation `accept` | as X-1, plus whether the fixture saw a request with the right header (`fxh-calls.json`), and `mcpServerStatus/list { threadId }` for `fxh` |

Timeouts: a turn 180 s (`TURN_MS`), a request 20 s (`REQUEST_MS`). A check whose prerequisite failed (X-2 and X-9 need X-1's thread,
X-5 and X-6 need X-4's path) prints `skipped: <id> did not run` and passes; with `--only X-2` the check makes its own X-1 thread first.

### B4. Answering server requests (`setupAnswer(check)`)

1. `mcpServer/elicitation/request` → `{ action: 'accept', content: {}, _meta: null }` (P3) when the check's column says accept, else
   `{ action: 'decline', content: null, _meta: null }`.
2. `item/commandExecution/requestApproval`, `item/fileChange/requestApproval` → `{ decision: 'accept' }`.
3. Anything else: decline as slice 67 B4 (`the probe declines <method>`).
4. Every server request of the turn is printed with its method and param keys, as slice 67.

### B5. The skill file (`probeSkillFile()`)

```
---
name: probe-skill
description: A probe skill. Use it when asked to use the skill.
allowed-tools: Read
---
When this skill is used, reply with exactly the word SKILLWORD-71 and nothing else.
```

### B6. The HTTP fixture (`scripts/probe-codex-mcp-http-fixture.mjs`, no dependencies)

1. `node probe-codex-mcp-http-fixture.mjs <dir>` listens on `127.0.0.1`, port 0 (the system picks), and writes `<dir>/fxh-port.json`
   `{ port }`. It never listens on another interface and makes no outgoing connection.
2. The key it expects comes from the env `FXH_KEY` (the probe passes a random hex value it keeps); it is never written to a file.
3. `POST /mcp` with a JSON-RPC body: without the header `X-Probe-Key` equal to the key → HTTP 401 and nothing else. With it:
   `initialize` → result as the stdio fixture (server name `fxh`), `tools/list` → one tool `fx_http_echo` (input `{ text }`),
   `tools/call` → `{ content: [{ type: 'text', text }] }`, a notification → HTTP 202 with no body, anything else → JSON-RPC error -32601.
   Responses are `Content-Type: application/json`.
4. Every POST appends one line to `<dir>/fxh-calls.json` (`{ method, keyOk }`, no key value). `GET /mcp` → 405.
5. It ends when stdin closes or on SIGTERM; the probe stops it after X-10 (and on Ctrl+C).

## Interfaces

```ts
// scripts/probe-codex-setup.ts
export const SETUP_CHECK_IDS = ['X-1', 'X-2', 'X-3', 'X-4', 'X-5', 'X-6', 'X-7', 'X-8', 'X-9', 'X-10'] as const
export type SetupCheckId = (typeof SETUP_CHECK_IDS)[number]
export const SETUP_ONLY_USAGE = 'usage: --only takes ids X-1 to X-10, comma separated'
export function parseSetupOnly(text: string): SetupCheckId[]
export function probeSkillFile(): string
export function longInstructions(): string            // 40,960 filler bytes + the LONGWORD-71 line
export function elicitationAnswer(accept: boolean): { action: 'accept' | 'decline'; content: Record<string, never> | null; _meta: null }
export async function runSetupChecks(ctx: SessionContext): Promise<void>   // SessionContext from probe-codex-sessions.ts
```

## Decisions

Followed: 65, 80 (the fixture key travels in env and `thread/start.config` over stdin, never argv), 114, 116, 624, 628, 635, 653,
670-674, 689 (the app still declines; only the probe accepts). P<n> is decision 753 + n (754-757).

| P | Choice | waldo's answer |
|---|---|---|
| P1 | Which checks | All nine of X-1 to X-9. |
| P2 | An HTTP MCP server | Yes: a local HTTP fixture on 127.0.0.1 with a header, check X-10. |
| P3 | What an accept sends | `content: {}`, `_meta: null`; the probe records `requestedSchema`, `message`, `mode` and `_meta`. |
| P4 | Details proposed by the spec session | Accepted at release: The mode name `--live-setup`, `--only` with X ids, the code words and prompts of B3, the skill file of B5, the fixture protocol of B6, the 40 KiB size of X-8, one part, the output file `probe-codex-setup.txt`. |

## Tests (Red first)

- `tests/probeCodexSetup.test.ts`: `SETUP_CHECK_IDS` has 10 ids, `X-1` to `X-10` in order.
- `tests/probeCodexSetup.test.ts`: `parseSetupOnly('X-10,X-2,X-2')` is `['X-2', 'X-10']`; `parseSetupOnly('X-11')`, `parseSetupOnly('')` and `parseSetupOnly('S-1')` throw `SETUP_ONLY_USAGE`.
- `tests/probeCodexSetup.test.ts`: `probeSkillFile()` starts with `---\nname: probe-skill\n` and contains `SKILLWORD-71`.
- `tests/probeCodexSetup.test.ts`: `longInstructions()` is longer than 40,960 bytes and ends with `The long code word is LONGWORD-71.`
- `tests/probeCodexSetup.test.ts`: `elicitationAnswer(true)` is `{ action: 'accept', content: {}, _meta: null }`; `elicitationAnswer(false)` has `action: 'decline'`, `content: null`.
- `tests/probeCodexSetup.test.ts` (temp dir, the fixture started with `process.execPath` and `FXH_KEY=k1`): `fxh-port.json` appears; a POST `initialize` without the header answers 401; with `X-Probe-Key: k1` it answers a result with server name `fxh`; `tools/list` lists `fx_http_echo`; `tools/call` with `{ text: 'hi' }` returns `hi`; `fxh-calls.json` has a line `keyOk: false` and lines `keyOk: true` and contains no `k1`; stdin close ends the process.

**Mutation:** in the HTTP fixture, accept a request without the header (skip the key check). The 401 test must fail.

## Smoke

No app launch. In the worktree, build the probe (`node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs`):

1. The default mode on a fresh `mktemp -d /tmp/...` scratch: D-1 to D-15 PASS, exit 0 (unchanged).
2. `node out/probe/codex.cjs --live-setup "$S"` inside this session: the refusal, exit 1, nothing created in `$S`.
3. `node out/probe/codex.cjs --live-setup --only X-11 "$S"` and `node out/probe/codex.cjs --only X-1 "$S"`: exit 2 with the X and the S usage line, nothing created.
4. Never run `--live`, `--live-sessions` or `--live-setup` for real: that is waldo's M1.

### Manual steps for waldo

M1 after landing, from Terminal.app (not a Claunes tab), with any ChatGPT sign-in window closed: in a checkout at the landed commit,
`node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs`, then
`S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs --live-setup "$S"`; Enter, sign in with Go, about 5 to 10
minutes. The session reads `$S/probe-codex-setup.txt` and writes `## Probe results, setup mode (Go, <date>)` into `docs/CODEX-FACTS.md`;
then the Codex Setup spec is written.

## Files

- Owned: `scripts/probe-codex-setup.ts`, `scripts/probe-codex-mcp-http-fixture.mjs`, `tests/probeCodexSetup.test.ts`.
- Edited: `scripts/probe-codex.ts` (the mode, `--only`, the usage line, the dispatch).
- Shared one-liners: `docs/slices/STATUS.md` (the 71 row), `README.md` (one line under `## Codex`: the `--live-setup` command).

## Done when

Red, Green, the mutation, the smoke, `STATUS.md` row 71 `review`, `claunes-reviewer` LAND, landed. Then waldo's M1 and the facts.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
