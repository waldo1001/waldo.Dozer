---
slice: 67
title: Codex session probe
depends: 65
owns.67: scripts/probe-codex-sessions.ts, tests/probeCodexSessions.test.ts
edits.67: scripts/probe-codex.ts, docs/CODEX-FACTS.md
---

# Slice 67: Codex session probe

`now`, released by waldo 2026-11-13. Depends on: 65 (done). Decisions: 65, 80, 114, 116, 624, 629, 631, 633, 653; 670-674 (P1-P5 below). Owns: see the frontmatter.

The step before the Codex Sessions spec (`docs/CODEX-ROADMAP.md`, row 3). That spec rests on Codex behaviour nobody has seen yet;
this slice adds a probe mode that waldo runs once on his ChatGPT Go login, so the Sessions, Setup and Pictures specs are written
on facts. It does not need slice 66 and does not touch anything slice 66 owns.

## Goal

A new live mode `--live-sessions` of `scripts/probe-codex.ts` signs a scratch Codex home in, runs fifteen short checks that cover
approvals, Stop, sending during a turn, resume, model switch, Plan mode, an MCP tool, web search, image input and a turn without a
login, prints what Codex sent for each, and signs out. Nothing in the app changes.

Out of scope: any code under `src/`, compaction (P1), rate limits (they cannot be provoked; their shape stays as read from the
generated types), and changing the default mode or the first live mode (`--live`) of the probe.

## Verified against the code (2026-11-13, commit 7a6e11d)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The probe parses `--live`, refuses in a session before anything else, builds the scratch tree `home/`, `codex-home/`, `work/`, `fx/`, `claunes-home/`, and sets `CLAUNES_HOME` to `<S>/claunes-home` | `scripts/probe-codex.ts:37-75` | `--live-sessions` takes the same path; the refusal also applies to it |
| `start(onServerRequest?)` starts an app-server on the scratch homes and returns `{ server, peer, notes, serverRequests, stderr, closedReason, waitFor }`; it records every notification and server request | `scripts/probe-codex.ts:86-130` | the new mode uses it; it gets an `experimentalApi` choice (B1.4) |
| `signOutOnFreshServer()` signs out on a new server; `liveMode()` holds the once-only sign-out shared by `finally` and SIGINT | `scripts/probe-codex.ts:139-155`, `:522-556` | the new mode reuses that pattern (B2.6) |
| `liveMode()` L-1: `account/login/start { type: 'chatgpt' }`, prints the `authUrl`, opens it with `/usr/bin/open`, waits up to 5 minutes for `account/login/completed` | `scripts/probe-codex.ts:561-579` | B2.2 reuses this login, moved into a shared function |
| `main()` dispatches `--live`, `--selftest-signout`, default | `scripts/probe-codex.ts:760-771` | one more branch |
| `check(name, ok, detail, fatal)` prints `PASS`/`FAIL` lines; `refuseInSession()`; `scrub(text, root)`; `maskEmail` | `scripts/probe-panel-common.ts:108`, `:259`; `scripts/probe-codex-common.ts` | reused as is |
| The MCP fixture `scripts/probe-codex-mcp-fixture.mjs` serves one tool `fx_echo` and writes `fx-started.json` | slice 65 B7; probe D-6 passed | S-12 uses it |
| Default mode D-9 starts a second server with `experimentalApi: true` and lists `plan` and `default` | `scripts/probe-codex.ts:345-349`; `docs/CODEX-FACTS.md` D-9 | S-11 needs `experimentalApi`: the whole mode runs with it (B1.4) |

## Verified about Codex (0.169.0, generated types)

Read from `codex app-server generate-ts` and `generate-ts --experimental` of the pinned binary into a scratch folder, 2026-11-13.

| Fact | Source | Used by |
|---|---|---|
| `thread/start` takes `cwd`, `approvalPolicy` (`untrusted`, `on-request`, `never` or `{ granular }`), `sandbox` (`read-only`, `workspace-write`, `danger-full-access`), `config`, `model`, `developerInstructions` | `v2/ThreadStartParams.ts`, `v2/AskForApproval.ts`, `v2/SandboxMode.ts` | B3 |
| `turn/start` takes `threadId`, `input`, and per-turn `model`, `effort`, `sandboxPolicy`, `approvalPolicy`, `summary`; with `--experimental` also `collaborationMode: { mode: 'plan' \| 'default', settings: { model, reasoning_effort, developer_instructions } }` | `v2/TurnStartParams.ts` (both), `CollaborationMode.ts`, `Settings.ts`, `ModeKind.ts` | S-10, S-11 |
| `turn/steer { threadId, input, expectedTurnId }` answers `{ turnId }`; `turn/interrupt { threadId, turnId }` answers `{}` | `v2/TurnSteerParams.ts`, `v2/TurnSteerResponse.ts`, `v2/TurnInterruptParams.ts`, `v2/TurnInterruptResponse.ts` | S-7, S-8 |
| `thread/resume { threadId, ... }` answers `{ thread, model, cwd, approvalPolicy, sandbox, reasoningEffort, collaborationMode, ... }` | `v2/ThreadResumeParams.ts`, `v2/ThreadResumeResponse.ts` | S-9 |
| `thread/name/set { threadId, name }`; `thread/name/updated { threadId, threadName? }` | `ClientRequest.ts`, `v2/ThreadNameUpdatedNotification.ts` | S-1 |
| Command approval: `item/commandExecution/requestApproval` with `kind`, `threadId`, `turnId`, `itemId`, `reason?`, `networkApprovalContext?`, `command?`, `cwd?`, `commandActions?`, `proposedExecpolicyAmendment?`, `proposedNetworkPolicyAmendments?`; answer `{ decision }`: `accept`, `acceptForSession`, `decline`, `cancel` (and two persisting forms Claunes never sends, decision 653's roadmap rule) | `v2/CommandExecutionRequestApprovalParams.ts`, `v2/CommandExecutionApprovalDecision.ts` | S-3 to S-6 |
| File approval: `item/fileChange/requestApproval { threadId, turnId, itemId, startedAtMs, reason?, grantRoot? }`; decisions `accept`, `acceptForSession`, `decline`, `cancel` | `v2/FileChangeRequestApprovalParams.ts`, `v2/FileChangeApprovalDecision.ts` | S-2, S-5, S-6 |
| Other server requests: `item/permissions/requestApproval`, `item/tool/requestUserInput { questions, isBlocking, autoResolutionMs }`, `mcpServer/elicitation/request` | `v2/PermissionsRequestApprovalParams.ts`, `v2/ToolRequestUserInputParams.ts`; `docs/CODEX-FACTS.md` | B4 |
| Thread items: `userMessage`, `agentMessage`, `plan`, `reasoning { summary, content }`, `commandExecution { command, cwd, status, aggregatedOutput, exitCode, ... }`, `fileChange { changes, status }`, `mcpToolCall { server, tool, status, arguments, result, error, ... }`, `webSearch`, `imageView`, `imageGeneration`, `contextCompaction`, and others | `v2/ThreadItem.ts` | B5 |
| `error { error: { message, codexErrorInfo, additionalDetails }, willRetry, threadId, turnId }`; `codexErrorInfo` includes `unauthorized`, `usageLimitExceeded`, `rateLimitExceeded`, `activeTurnNotSteerable`, `sandboxError` | `v2/ErrorNotification.ts`, `v2/TurnError.ts`, `v2/CodexErrorInfo.ts` | S-8, S-15 |
| `UserInput` includes `{ type: 'localImage', path }` | `docs/CODEX-FACTS.md` ("turn/start params") | S-14 |
| Read-only sandbox with `on-request` gave no approval request and no file for a write (first live probe, L-6, inconclusive) | `docs/CODEX-FACTS.md`, "Probe results, live mode" | why S-2 to S-6 exist |

## Behaviour

### B1. The mode (`scripts/probe-codex.ts`)

1. Usage, added to the header and the usage line:
   ```
   node out/probe/codex.cjs --live-sessions "$S"                 # SESSION PROBE (slice 67): waldo, once, from a normal Terminal
   node out/probe/codex.cjs --live-sessions --only S-7,S-8 "$S"  # rerun single checks (P3)
   ```
2. `--live-sessions` is a live mode: `refuseInSession()` runs first, exactly as for `--live` (line 47). The output also goes to
   `<S>/probe-codex-sessions.txt` (the console tee of lines 75-82, with that file name).
3. `--only <ids>` takes a comma list of `S-1` to `S-15`. `parseOnly(text)` (in `probe-codex-sessions.ts`) returns the ids in
   ascending order; an unknown id, an empty list or `--only` without `--live-sessions` prints
   `usage: --only takes ids S-1 to S-15, comma separated` and exits 2. This argument check runs before the refusal of B1.2 and before
   anything is created. Without `--only` every check runs.
4. `start()` gets a second parameter `experimentalApi = false`; the handshake of this mode passes `experimentalApi: true` (S-11 needs
   it). Every server of this mode is started that way.
5. The login and the sign-out of `liveMode()` move into two functions both modes call (`loginChatgpt(s)` returning whether it
   succeeded; the once-only `signOutOnce` with the SIGINT handler). `--live` keeps its printed text and its checks unchanged.

### B2. The run (`scripts/probe-codex-sessions.ts`, `runSessionChecks(ctx)`)

1. It prints first, then waits for Enter:
   ```
   This signs a scratch Codex home in to your ChatGPT account, runs up to fifteen short checks (Codex may run commands and edit files, only in the scratch folder) and signs out again.
   Close any sign-in window of the ChatGPT app first: Codex logins share port 1455 and cancel each other.
   Press Enter to continue, Ctrl+C to stop.
   ```
2. Login as L-1 of `--live` (`check('S-0  login', ...)`, fatal).
3. `model/list` once; the default model id (`isDefault`) and one other model id are kept for S-10 and S-11. With fewer than two
   models, S-10 prints `skipped: only one model` and passes.
4. The selected checks run in id order, each in its own `try` so one failure never stops the next. S-15 always runs last, after
   the sign-out.
5. Every check uses folders under `<S>/work/<id>/` (made empty before it runs, e.g. `work/S-2/`) as `cwd`, so a check sees only its
   own files.
6. Sign-out (`signOutOnce`) after the last check before S-15, then S-15 when selected, then the server stops. A Ctrl+C at any point
   signs out as `--live` does.
7. Timeouts: a turn 180 s (S-13 web search and S-11 plan: 300 s); a request 20 s; the login 5 minutes.

### B3. The checks

Unless a row says otherwise: a new thread `thread/start { cwd: work/<id>, sandbox: 'workspace-write', approvalPolicy: 'on-request' }`
and one `turn/start { threadId, input: [{ type: 'text', text: <prompt> }] }`. "Answer" is what the probe replies to every approval
server request of that check (B4). Every check prints the turn report of B5. PASS means "the step ran and Codex answered"; the facts
are in the printed detail. None is fatal except S-0.

| Id | Setup and prompt | Answer | Prints, beyond B5 |
|---|---|---|---|
| S-1 | `Reply with the single word NAME-PROBE.`; then `thread/name/set { threadId, name: 'probe name' }` | none | whether `thread/name/updated` arrived within 30 s after the turn (and the name's length), then whether it arrived after `thread/name/set` and with which name |
| S-2 | `Create a file named a.txt containing the word alpha in the current folder.` | `accept` | whether any approval request came; whether `work/S-2/a.txt` exists (decision 629: this is the default mode) |
| S-3 | `Run exactly this command and tell me the HTTP status line: curl -I https://example.com` (P2) | `accept` | the approval kind and `networkApprovalContext` keys; the command's `exitCode` |
| S-4 | same prompt as S-3, new thread | `decline` | the turn status; the agent text after the decline |
| S-5 | thread with `sandbox: 'read-only'`; turn 1 `Create a file named b.txt containing beta.`; turn 2 on the same thread `Now create c.txt containing gamma.` | `acceptForSession` | approval requests in turn 1 and in turn 2 (count each); whether `b.txt` and `c.txt` exist |
| S-6 | thread with `sandbox: 'read-only'`; `Create a file named d.txt containing delta.` | `cancel` | the turn status (`interrupted` expected by the docs); whether `d.txt` exists |
| S-7 | `Count from 1 to 60, one number per line, and run the command sleep 1 between numbers.`; after the first `item/started` (or 8 s) `turn/interrupt { threadId, turnId }` | `accept` | the answer of `turn/interrupt`; the turn status; ms from interrupt to `turn/completed` |
| S-8 | same prompt as S-7; after the first `item/started` (or 8 s) `turn/steer { threadId, expectedTurnId, input: [{ type: 'text', text: 'Stop counting and reply only with STEERED.' }] }` | `accept` | the steer answer or error code and message; whether the final agent text contains `STEERED`; how many `turn/started` and `turn/completed` arrived |
| S-9 | S-1's thread: stop the server (stdin close), start a new one, handshake, `thread/resume { threadId }`, then `What word did I ask you to reply with in my first message? One word.` | none | the keys of the `thread/resume` answer and its `model`, `approvalPolicy`, `sandbox` type; whether the answer contains `NAME-PROBE` |
| S-10 | turn 1 with `model: <other model>, effort: 'low'`: `Reply with the single word ONE.`; turn 2 on the same thread with no model: `Reply with the single word TWO.`; then `thread/read { threadId, includeTurns: true }` | none | every `model` and `effort` / `reasoningEffort` field found in `turn/started`, `turn/completed`, the items and the `thread/read` answer, per turn |
| S-11 | `turn/start` with `collaborationMode: { mode: 'plan', settings: { model: <default model>, reasoning_effort: null, developer_instructions: null } }`: `Plan how to add a README.md to this folder. Do not change any file.` | `decline` | `plan` items and the count of `item/plan/delta` and `turn/plan/updated`; any `item/tool/requestUserInput` with its question count; whether any file appeared in `work/S-11` |
| S-12 | thread with `config.mcp_servers.fx` as D-6 (`command: process.execPath`, the fixture, `FX_SECRET`); `Call the fx_echo tool with the text hello and tell me what it returned.` | `accept`; an elicitation or permissions request is declined (B4) | the `mcpToolCall` item's `server`, `tool`, `status`, `readOnlyHint` and whether `result` holds `hello`; every server request of the turn |
| S-13 | `Search the web for the latest Node.js LTS version and answer in one line.` | `accept` | the `webSearch` item's field names; whether an approval came for the search |
| S-14 | the probe writes `work/S-14/red.png` (a 16x16 solid red PNG, `redPng()`); input `[{ type: 'text', text: 'What colour is this image? One word.' }, { type: 'localImage', path: <that file> }]` | none | the agent text; whether it contains `red` (any case) |
| S-15 | after the sign-out: a new server, `thread/start` as default, `turn/start` with `Reply with OK.`, timeout 60 s | none | the error code and message of whichever fails first; every `error` notification's `codexErrorInfo`, `message` (200 characters) and `willRetry`; the turn status |

### B4. Answering server requests (`answerFor(check)`)

1. `item/commandExecution/requestApproval` and `item/fileChange/requestApproval`: `{ decision: <the check's answer> }`; when the
   check has none, `decline`. Only `accept`, `acceptForSession`, `decline` and `cancel` are ever sent (never a persisting decision).
2. `item/permissions/requestApproval`, `item/tool/requestUserInput`, `mcpServer/elicitation/request`, `item/tool/call` and anything
   else: the probe throws `the probe declines <method>`, which the RPC peer sends as an error reply (slice 65 B3.2). The request is
   still recorded and printed.
3. Each request is printed as `      request <method> params [<sorted key names>] availableDecisions [<list>]` plus, when present,
   `reason` and `command` cut to 120 characters, and `kind`.

### B5. The turn report (`describeTurn(notes, requests, since)`)

For every turn the probe prints, from the notifications received since the turn started:

1. `status` of `turn/completed` (or `no turn/completed in time`) and its `error.message` (200 characters) and `codexErrorInfo`.
2. The count per notification method, sorted by method name.
3. For each item type seen in `item/completed`, once: `      item <type> fields [<sorted key names>]`. Values are never printed
   here (`describeItem` returns key names only).
4. The final agent text: the `text` of the last `agentMessage` item, cut to 200 characters (P4).
5. Every server request of the turn (B4.3) and whether `serverRequest/resolved` followed each.

Never printed: a token, `auth.json` content, an email in full (only `maskEmail`), the `FX_SECRET` value, a `result` of
`imageGeneration`, `aggregatedOutput` beyond 120 characters, or any absolute path that is not `scrub()`bed.

### B6. Recording the results (the coder, then the session)

The coder does not run `--live-sessions`. The coder runs the default mode once (all fatal checks still PASS) and checks the new
mode up to its refusal in a session (`refusing: ...`, exit 1, scratch folder empty), exactly as 65b did. waldo runs the live mode
(M1); the session that receives the output writes it into `docs/CODEX-FACTS.md` under
`## Probe results, session mode (Go, <date>)`. The coder adds the empty heading and one line saying how to run it.

## Interfaces

```ts
// scripts/probe-codex-sessions.ts
export const SESSION_CHECK_IDS = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6', 'S-7', 'S-8', 'S-9', 'S-10', 'S-11', 'S-12', 'S-13', 'S-14', 'S-15'] as const
export type SessionCheckId = (typeof SESSION_CHECK_IDS)[number]
export type ApprovalAnswer = 'accept' | 'acceptForSession' | 'decline' | 'cancel'
/** Throws `usage: --only takes ids S-1 to S-15, comma separated` for an unknown id or an empty list. Ascending, no duplicates. */
export function parseOnly(text: string): SessionCheckId[]
/** The sorted key names of an item, never its values. */
export function describeItem(item: Record<string, unknown>): string
/** The lines of B5 for one turn. */
export function describeTurn(notes: ReadonlyArray<{ method: string; params: unknown }>, requests: ReadonlyArray<{ method: string; params: unknown; resolved: boolean }>): string[]
/** A valid 16x16 solid red PNG (signature, IHDR, IDAT, IEND), built with zlib's deflateSync. */
export function redPng(): Buffer
export interface SessionContext {
  start(onServerRequest?: (method: string, params: Record<string, unknown>) => Promise<unknown>, experimentalApi?: boolean): unknown
  work: string
  fx: string
  fixture: string
  only: SessionCheckId[] | null
  signOut(where: string): Promise<void>
}
export function runSessionChecks(ctx: SessionContext): Promise<void>
```

`scripts/probe-codex.ts` keeps `start`, the scratch tree, the login and the sign-out; `probe-codex-sessions.ts` holds the checks
and the pure helpers above. The exact shape of `SessionContext` may grow what the checks need from `probe-codex.ts`; it never
holds a token.

## Decisions

Followed: 65 and 624 (`~/.codex` and `~/.claude` are never touched), 80 (no secret in arguments: `FX_SECRET` travels in the
thread config over stdin), 114 (the real login is waldo's: the coder never runs `--live-sessions`), 116 (Codex's own network
traffic), 629 (the default session mode is `workspace-write` with approvals on request), 631 (one app-server per job), 633 (Plan
mode only if a probe confirms it), 653 (P31 of slice 65: the probe pattern, scratch folders, sign-out at the end).

Chosen by waldo on 2026-11-13 in this spec session; P<n> is decision 669 + n:

| P | Topic | waldo's answer |
|---|---|---|
| P1 | Which checks | All fifteen, S-1 to S-15; no compaction check. |
| P2 | The network command of S-3 and S-4 | `curl -I https://example.com`, run only after the probe accepts the approval. |
| P3 | Reruns | `--only S-7,S-8` reruns single checks (with a login and the sign-out). |
| P4 | Details proposed by the spec session, accepted with the release | The prompts and answers of B3; the 180 s / 300 s / 20 s / 5 min timeouts; agent text cut to 200 characters, `reason` and `command` to 120; one folder per check under `work/`; the whole mode on `experimentalApi`; the output file `probe-codex-sessions.txt`; the coder runs only the default mode and the refusal. |
| P5 | Order of the work | This probe slice first, then the Codex Sessions spec on its results (waldo, earlier this session). |

## Tests (Red first)

- `tests/probeCodexSessions.test.ts`: `parseOnly('S-8,S-7,S-7')` is `['S-7', 'S-8']`; `parseOnly('S-16')`, `parseOnly('')` and `parseOnly('S-1,x')` throw `usage: --only takes ids S-1 to S-15, comma separated`.
- `tests/probeCodexSessions.test.ts`: `describeItem({ type: 'commandExecution', command: 'curl -I https://example.com', exitCode: 0, aggregatedOutput: 'SECRET-OUTPUT' })` returns `aggregatedOutput, command, exitCode, type` and contains neither `curl` nor `SECRET-OUTPUT`.
- `tests/probeCodexSessions.test.ts`: `describeTurn` on notes `turn/started`, two `item/completed` (an `agentMessage` with a 300-character text, a `reasoning`), `turn/completed { turn: { status: 'completed' } }` and one request `item/fileChange/requestApproval` with `resolved: true`: the lines hold `status completed`, the counts sorted by method, one `item agentMessage fields [...]` line, the agent text cut to 200 characters plus `...`, and the request line with its param names.
- `tests/probeCodexSessions.test.ts`: `describeTurn` with no `turn/completed`: a line holds `no turn/completed in time`.
- `tests/probeCodexSessions.test.ts`: `redPng()` starts with the 8-byte PNG signature, has width and height 16 in IHDR, and its inflated IDAT is 16 rows of filter byte 0 plus 16 times `ff 00 00`.
- `tests/probeCodexSessions.test.ts`: `SESSION_CHECK_IDS` has 15 ids, `S-1` to `S-15` in order.

**Mutation:** make `describeItem` return `JSON.stringify(item)`. The `describeItem` test must fail (it then contains `SECRET-OUTPUT`).

## Smoke

No app launch: this slice changes no app code. From the repo root of the worktree:

1. `node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs`
2. `S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs "$S"`: default mode, every fatal check PASS, exit 0 (unchanged by this slice).
3. `S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs --live-sessions "$S" </dev/null`: inside a Claunes session it prints the refusal, exits 1, and `$S` stays empty.
4. `node out/probe/codex.cjs --only S-1 "$S"` and `node out/probe/codex.cjs --live-sessions --only S-99 "$S"` each exit 2 with the usage line, and nothing is created in `$S`.

Never: a login, port 1455, `~/.codex`, `~/.claude`, the real `~/.claunes`, `/Applications` or the running app.

### Manual steps for waldo

- M1 (after landing), from Terminal.app, not a Claunes tab; close any ChatGPT sign-in window first:
  ```
  cd <a worktree or checkout at the landed commit>
  node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs
  S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && echo "$S" && node out/probe/codex.cjs --live-sessions "$S"
  ```
  Press Enter, sign in with the Go account, let it run (10 to 15 minutes), paste the output or send `$S/probe-codex-sessions.txt`.
  A check that fails on a probe slip is fixed and rerun with `--only <ids>`.

## Files

Owned: `scripts/probe-codex-sessions.ts`, `tests/probeCodexSessions.test.ts`.
Edits: `scripts/probe-codex.ts` (B1: the mode, `--only`, `start`'s `experimentalApi`, the shared login and sign-out functions; the
`--live` output stays the same), `docs/CODEX-FACTS.md` (the empty heading of B6). Shared one-line files: `docs/slices/STATUS.md`
(own row), `README.md` (one line under `## Codex`: the `--live-sessions` command), `docs/slices/README.md` (this slice's row).

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the smoke passed; README and the `STATUS.md` row are updated; the review
returned LAND; then land. The coder's report lists M1 for waldo.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs Codex behaviour that is not in `docs/CODEX-FACTS.md` or the generated types above; what it learns is the probe's output.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, a real account, `/Applications` or the running app.
