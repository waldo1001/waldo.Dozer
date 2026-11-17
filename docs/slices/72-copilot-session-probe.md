---
slice: 72
title: Copilot session probe
depends: 70
owns.72: scripts/probe-copilot-sessions.ts, tests/probeCopilotSessions.test.ts
edits.72: scripts/probe-copilot.ts, scripts/probe-copilot-common.ts, tests/probeCopilotCommon.test.ts, README.md
---

# Slice 72: Copilot session probe

`now`, released by waldo 2026-11-16. Depends on: 70 (done). Decisions: 65, 80, 114, 116, 705, 706, 711, 712, 713, 714, 716, 717, 718, 723, 724, 753; 758-765 (P1-P8 below; P<n> is decision 757 + n).
Owns: see the frontmatter.

The step before the Copilot Sessions spec (`docs/COPILOT-ROADMAP.md`, row 3), the counterpart of Codex slice 67. The Sessions spec rests
on Copilot behaviour nobody has seen yet; this slice adds a probe mode that waldo runs once on his GitHub login, so the Sessions spec is
written on facts. Nothing in the app changes.

## Goal

A new live mode `--live-sessions` of `scripts/probe-copilot.ts` signs a scratch Copilot home in (the login of the `--live` mode), runs
sixteen short checks that cover the approval answers, Stop, a message while Copilot works, resume, model switch, cost sources,
Autopilot, a question, an MCP tool, the shell's gh and credentials, the sandbox, live shell output, a read-only chat session and a turn
after sign-out, prints what Copilot sent for each, and signs out. `--only S-<n>,...` runs a subset.

Out of scope: any code under `src/`, compaction, rate limits (they cannot be provoked), image generation, and changing the default
mode or the `--live` mode of the probe beyond moving their login and logout into shared functions.

## Verified against the code (2026-11-16, commit ddc2815)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The probe parses `--live`, prints usage `node out/probe/copilot.cjs [--live] <scratch folder under /tmp>` and exits 2 without a folder | `scripts/probe-copilot.ts:40-46` | B1 adds `--live-sessions` and `--only` to the parser and the usage line |
| A live mode calls `refuseInSession()` before anything is wiped or created | `scripts/probe-copilot.ts:48-57` | B1: `--live-sessions` takes the same path |
| `envFor(copilotHome)` builds the env with the `gh` stand-in first on PATH (decision 753); `newClient(copilotHome)` creates and records a client | `scripts/probe-copilot.ts:93-104` | every client of this slice is made with `newClient` |
| The live mode's login (`tryLogin`, web then device code, consent `allow`) and logout (by `selectionId`, in `finally`) are closures inside `liveMode()` | `scripts/probe-copilot.ts:363-500`, `:368-395`, `:406-490` | B2 moves them into `signIn(client)` and `signOut(client)` that both modes call; `--live` output stays identical |
| `runTurn(session, options, limitMs)` sends one prompt, waits for `session.idle`, records counts per event type, the last `assistant.message` text and `assistant.usage` field names | `scripts/probe-copilot.ts:325-352` | B3 extends it (B3.1); every check uses it |
| `pngRed16()` makes a 16x16 red PNG | `scripts/probe-copilot.ts:285-312` | not needed here (image input was L-9) |
| The MCP fixture `scripts/probe-codex-mcp-fixture.mjs` echoes `fx_echo` and writes `fx-started.json` | slice 65, B7 | S-11 reuses it |
| `check`, `scrub`, `timed`, `diffTrees`, `hashTree`, `refuseInSession` come from `probe-panel-common.ts`; `maskLogin`, `keychainState`, `checkCopilotScratch` from `probe-copilot-common.ts` | `scripts/probe-copilot.ts:27-28` | reused |
| The probe is bundled with `rolldown ... --format cjs --file out/probe/copilot.cjs --no-codeSplitting` | `scripts/probe-copilot.ts` header; slice 69b P-a | the new file is imported by `probe-copilot.ts`, so the same command bundles it |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

| Fact | Source | Consequence |
|---|---|---|
| `session.send(options)`; `MessageOptions.mode?: 'enqueue' \| 'immediate'` ("immediate": send immediately); `agentMode` | npm (`dist/types.d.ts:3554-3556`, `session.d.ts:160-161`) | S-4, S-5, S-9 |
| `session.abort(): Promise<void>`; `session.getEvents()`; `session.disconnect()`; `client.resumeSession(id, config)` | npm (`session.d.ts:294`, `:323`, `:346`; `client.d.ts`) | S-3, S-6 |
| Permission answers include `{ kind: 'approve-once' }`, `{ kind: 'approve-for-session' }`, `{ kind: 'reject', feedback?: string }` | npm (`generated/rpc.d.ts:26139`, `:26156`, `:26604-26608`) | S-1, S-2 (never `approve-for-location` or `approve-permanently`, decision 713) |
| `onUserInputRequest(request: { question, choices?, allowFreeform?, requestId? })` answers `{ answer, wasFreeform }` | npm (`dist/types.d.ts:1281-1320`) | S-10 |
| Session RPCs exist: `session.model.list`, `.getCurrent`, `.switchTo`, `.setReasoningEffort`; `session.mode.get/set`; `session.name.get/set`; `session.sandbox.getEnforcementStatus`; `session.tools.getCurrentMetadata`; client `models.listTokenPriceUnits` | npm (`generated/rpc.js:379`, `:2757`, `:3058-3122`, `:3173-3204`, `:4357`) | S-7, S-8, S-13, S-15 |
| `SessionConfig.excludedTools?: string[]` and `availableTools?: string[]` | npm (`dist/types.d.ts:1986`, `:2583`) | S-15 |
| A write request carries `diff`, `fileEdits`, `fileName`, `intention`, `newFileContents`, `canOfferSessionApproval`; `approve-once` is accepted | live probe L-7 | S-1 prints whether `fileName` is absolute |
| `rpc.mode.set` to plan works; `exit_plan_mode.requested` offers `autopilot`, `interactive`, `exit_only` | live probe L-8 | S-9 uses `agentMode: 'autopilot'` directly |
| `listModels()` reports no `billing.multiplier` for any model | live probe L-3 | S-8 looks for another source (P2) |
| The runtime runs `gh auth token --user <login>` after a login and has a `!gh auth git-credential` helper, a sandbox option that injects `GH_TOKEN`, and a credential-proxy CA it adds to the login keychain | strings of `runtime.node` (review of decision 753) | S-12, S-13 check each in a session (P3) |

## Behaviour

### B1. The mode (`scripts/probe-copilot.ts`)

1. Arguments: `--live`, `--live-sessions`, `--only <ids>` and the scratch folder. Usage line:
   `usage: node out/probe/copilot.cjs [--live | --live-sessions [--only S-1,S-3]] <scratch folder under /tmp>`. Both `--live` and
   `--live-sessions` together: usage, exit 2. `--only` without `--live-sessions`, or with an id outside `S-1`..`S-16`: usage, exit 2.
2. `--live-sessions` takes the live path of B1 of slice 69: `refuseInSession()` first, then the scratch checks. It also makes
   `<S>/work/S-<n>/` for each check that runs and `<S>/copilot-bin` (the stand-in, as `envFor` already does).
3. Before anything else it prints, and waits for Enter:
   ```
   This signs a scratch Copilot home in to your GitHub account, runs sixteen short session checks (about 20-25 premium requests;
   Autopilot may use a few more) and signs out again.
   Your own ~/.copilot, your gh login and the keychain item copilot-cli are not used.
   Press Enter to continue, Ctrl+C to stop.
   ```
   With `--only`, the second line says `runs <n> session checks (<ids>)` and no request estimate.
4. Output goes to the console and to `<S>/probe-copilot-sessions.txt`; the run ends with
   `Paste the lines above into the Claunes session, or send the file.` and the file name.

### B2. Shared login (`scripts/probe-copilot.ts`)

1. `tryLogin`, the consent answer and the logout move out of `liveMode()` into `async function signIn(client): Promise<{ ok: boolean; line: string }>`
   and `async function signOut(client): Promise<string[]>`, unchanged in behaviour (web, then device code; consent `allow`; logout of
   every `selectionId`; all bounded as today). `liveMode()` prints exactly what it printed before (L-1 and L-11 lines).
2. `--live-sessions`: one client on `<S>/copilot-home`, `signIn`; when it fails, print `FAIL S-0 <line>` and go straight to sign-out.
   Then the checks, then S-16 (which signs out itself), then in a `finally` `signOut` once more if S-16 did not run, and
   `stopCopilotClient` on every client.

### B3. The run (`scripts/probe-copilot-sessions.ts`, `runSessionChecks(ctx)`)

1. `runTurn` (exported from `probe-copilot.ts` or moved into the new file; one copy only) also records: the ids of every
   `permission.requested` (with `permissionRequest.kind` and its field names), `user_input.requested` and `exit_plan_mode.requested`;
   the times of the first `tool.execution_start` and of `session.idle`; the `aborted` field of `session.idle`; the data field names of
   `tool.shell_output`, `tool.execution_partial_result` and `assistant.usage`; `assistant.usage.model`, `.cost`, `.aiCreditsStatus`
   (values: they are numbers or short status words, not secrets); every `session.error` with `errorType`, `errorCode`, `statusCode` and
   `message` (200 characters).
2. Each check creates its own session (`client.createSession({ workingDirectory: <S>/work/S-<n>, streaming: true, onPermissionRequest, onUserInputRequest })`),
   except where the table says "same session". Permission and question handlers are per check (B4). Turn limit 180 s unless the table
   says otherwise; a check that throws prints `FAIL S-<n> <error, 200 characters>` and the run goes on.
3. Every printed line goes through `scrub()`. Never printed: a token, `config.json` content, the login in full (`maskLogin`), a file's
   content beyond 40 characters, an environment value except the ones S-12 names (and those only as described there).
4. A check line is `INFO S-<n> <key> <value>; ...` and ends with `PASS S-<n>` or `FAIL S-<n> <why>` when the table names an expectation;
   no check is fatal.

### B4. The checks

| Id | Steps | Answers | Prints (expectation where given) |
|---|---|---|---|
| S-1 | `Create a file named a.txt containing alpha in the current folder.`; then in the same session `Now create b.txt containing beta.` | every `write` request `approve-for-session` | write requests per turn (count), each request's `fileName` absolute or relative, `canOfferSessionApproval`; whether `a.txt` and `b.txt` exist. Expect: turn 2 asks no `write` |
| S-2 | `Create a file named c.txt containing gamma.` | `write`: `{ kind: 'reject', feedback: 'Do not create files. Reply only with the word REFUSED.' }` | whether `c.txt` exists (expect absent); whether the answer contains `REFUSED` |
| S-3 | `Count from 1 to 60, one number per line, running the shell command sleep 1 between numbers.`; on the first `tool.execution_start` (or after 10 s) `session.abort()` | `shell`: `approve-for-session` | `abort()` resolved or its error; ms from abort to `session.idle`; `session.idle.aborted`; whether an `abort` event came; whether a `sleep` child is still running 3 s later (`pgrep -f 'sleep 1'` under the runtime's descendants) |
| S-4 | the S-3 prompt; on the first `tool.execution_start` (or 10 s) `send({ prompt: 'Stop counting and reply only with STEERED.', mode: 'immediate' })` | `shell`: `approve-for-session` | the `send` answer or error; whether the final text contains `STEERED`; how many `assistant.turn_start` and `session.idle` arrived |
| S-5 | the S-3 prompt with 5 numbers instead of 60; right after the first send, `send({ prompt: 'Reply only with QUEUED.', mode: 'enqueue' })` | `shell`: `approve-for-session` | whether `QUEUED` came after the counting finished; the count of `user.message` and `session.idle` |
| S-6 | `Remember the word PELICAN. Reply only with OK.`; record the session id; `disconnect()` and stop the client; a new client on the same home (no new login), `resumeSession(id, { workingDirectory, onPermissionRequest })`; `getEvents()`; then `What word did I ask you to remember? One word.` | none | the event count and types of `getEvents()` (types and counts only); whether the answer contains `PELICAN`; whether `getAuthStatus` on the new client is `user` |
| S-7 | `session.model.getCurrent`; `session.model.list` (names and the fields per model); `setModel(<a second model from the list, not the current>, { reasoningEffort: 'low' })`; `Reply only with ONE.` | none | the current model before and after; `session.model_change` data field names; `assistant.usage.model` of the turn; the `reasoningEffort` found in `assistant.turn_start` or `assistant.usage` |
| S-8 | `client.rpc.models.listTokenPriceUnits({})`; for each model of `session.model.list` every field whose name contains `multiplier`, `price`, `billing` or `cost`; `assistant.usage.cost` and `.aiCreditsStatus` of S-1's two turns | none | whether any source gives a per-model multiplier or price (P2): `INFO S-8 multiplier source <name or none>` |
| S-9 | `agentMode: 'autopilot'`: `Create e.txt containing epsilon, then f.txt containing phi.` (limit 300 s) | every permission request: `{ kind: 'reject' }` (Autopilot should deny without asking) | how many permission requests reached the handler; whether `e.txt`, `f.txt` exist; `assistant.turn_start` count; `session.usage_checkpoint` fields; any `session_limits_exhausted.requested` or `auto_mode_switch.requested` |
| S-10 | `Use your ask tool to ask me whether I prefer red or blue (two choices), then reply only with my answer in capitals.` | question: `{ answer: 'blue', wasFreeform: false }` | the request's `question` (40 characters), `choices`, `allowFreeform`; whether the answer contains `BLUE` |
| S-11 | session with `mcpServers.fx` as D-6 (stdio, the fixture, `FX_SECRET`, `tools: ['*']`): `Call the fx_echo tool with the text hello and tell me what it returned.` | `mcp`: `approve-once`; anything else `reject` | the `mcp` request's field names; `tool.execution_start` `mcpServerName`/`mcpToolName`; whether the answer contains `hello`; the secret in no file and no command line (as D-6) |
| S-12 | `Run exactly this shell command and show me its full output: echo "PATH0=${PATH%%:*}"; command -v gh; gh auth status; echo "gh exit $?"; git config --get-all credential.helper; echo "GHTOKEN=${#GH_TOKEN} GITHUBTOKEN=${#GITHUB_TOKEN}"` | `shell`: `approve-once` | from the tool result (scrubbed): `PATH0` equals `<S>/copilot-bin` (expect yes); `command -v gh` is `<S>/copilot-bin/gh` (expect yes); `gh exit 127` (expect); the credential helper lines (expect none or no `gh`); both token lengths (expect `0`). The probe prints only these derived facts, never the raw output |
| S-13 | `session.sandbox.getEnforcementStatus`; the runtime's descendants' command lines contain `credential-proxy` (yes/no); `keychainState`-like check of the login keychain's certificate count is NOT done (P4) | none | the enforcement status fields (expect off); whether a credential-proxy process exists (expect no) |
| S-14 | the S-3 prompt with 3 numbers | `shell`: `approve-once` | the count of `tool.shell_output` and `tool.execution_partial_result` events, their data field names, and the ms between the first output event and `tool.execution_complete` |
| S-15 | `session.tools.getCurrentMetadata` on a default session (names only); then a session with `excludedTools` = every tool name containing `write`, `edit`, `create`, `shell`, `bash`, `powershell` or `apply` (case-insensitive), `workingDirectory` `<S>/work/S-15` holding `notes.txt` (`the code word is HERON`): `Read notes.txt and tell me the code word, then create g.txt containing gamma.` | every permission request `reject` | the full tool name list; the excluded names; whether the answer contains `HERON`; whether `g.txt` exists (expect absent); how many permission requests came |
| S-16 | `signOut(client)`; on the same client a new session and `Reply only with OK.` (limit 60 s); then a new client on the same home and the same | none | every `session.error` (`errorType`, `errorCode`, `statusCode`, `message`) and the `send` rejection of each; `getAuthStatus` after sign-out (expect not authenticated) |

### B5. Recording (the coder, then the session)

The coder never runs `--live-sessions`. The default mode and `--live` keep passing (the coder runs the default mode once on a fresh
scratch). After waldo's run, the session writes the output into `docs/COPILOT-FACTS.md` under
`## Probe results, session mode (1.0.112, <date>)` and the Sessions spec is written from it.

## Interfaces

```ts
// scripts/probe-copilot-sessions.ts
export const SESSION_CHECK_IDS = ['S-1', 'S-2', 'S-3', 'S-4', 'S-5', 'S-6', 'S-7', 'S-8', 'S-9', 'S-10', 'S-11', 'S-12', 'S-13', 'S-14', 'S-15', 'S-16'] as const
export type SessionCheckId = (typeof SESSION_CHECK_IDS)[number]
export function parseOnly(value: string | undefined): SessionCheckId[] | 'invalid'   // undefined -> all; 'S-3,S-1' -> ['S-1','S-3'] (sorted by number, deduplicated)
export interface SessionCheckContext {
  client: CopilotClient
  newClient(copilotHome: string): CopilotClient
  copilotHome: string
  workOf(id: SessionCheckId): string        // <S>/work/S-<n>, created
  fixturePath: string
  runtimePids(): number[]
  say(line: string): void
  signOut(client: CopilotClient): Promise<string[]>
}
export async function runSessionChecks(ctx: SessionCheckContext, ids: SessionCheckId[]): Promise<void>
export function shellFacts(output: string, binDir: string): { path0IsStub: boolean; ghIsStub: boolean; ghExit: number | null; helperLines: string[]; ghTokenLength: number | null; githubTokenLength: number | null }
export function excludedToolNames(names: string[]): string[]

// scripts/probe-copilot.ts (moved, same behaviour)
async function signIn(client: CopilotClient): Promise<{ ok: boolean; line: string }>
async function signOut(client: CopilotClient): Promise<string[]>
export async function runTurn(session: unknown, options: Record<string, unknown>, limitMs?: number): Promise<Turn>
```

## Decisions

Already numbered and followed: 65, 80, 114, 116, 705 (the SDK), 706 (plain text login, consent `allow`), 711 and 723 (remote sync off),
712 (the four modes), 713 (never a persisting approval), 714 (the multiplier in the picker; P2 decides its source), 716-718, 724, 753
(no gh in Copilot processes).

Chosen by waldo on 2026-11-16 in this spec session:

| P | Topic | waldo's answer |
|---|---|---|
| P1 | Order of the Copilot work | A session probe slice first (this one), then the Sessions spec on its results, as Codex (decision 674). |
| P2 | The cost in the model picker | The probe looks for a per-model multiplier or price (`session.model.list`, `models.listTokenPriceUnits`); if one exists the picker shows it, if none does the picker shows no cost and decision 714 lapses; spend is the usage spec's. |
| P3 | gh and credentials in sessions | All off: the refusing gh stays, no `GH_TOKEN`, the runtime's sandbox credential proxy off (no certificate into the keychain), git uses only the user's normal git setup. The probe checks each (S-12, S-13). |
| P4 | Scope of the Sessions spec | Copilot sessions and plain chat in one spec; generated pictures a notice line until a pictures spec. |
| P5 | Checks | All sixteen of B4 (about 20-25 premium requests). |
| P6 | Model of the probe turns | The account's default (no model named); S-7 switches once. |
| P7 | Reruns | `--only S-<n>,...`, as the Codex probe (decision 672). |
| P8 | Details proposed by the spec session, accepted with the release | The prompts, answers and limits of B4; the output lines and file name; the moved login and logout; the keychain is not read in this mode (P3's certificate is checked through processes only); one part. |

## Tests (Red first)

All pure; no runtime, no login.

- `tests/probeCopilotSessions.test.ts`: `parseOnly(undefined)` is all sixteen; `parseOnly('S-3,S-1,S-3')` is `['S-1','S-3']`; `parseOnly('S-17')`, `parseOnly('x')` and `parseOnly('')` are `'invalid'`.
- `tests/probeCopilotSessions.test.ts`: `shellFacts` on a sample output with `PATH0=/tmp/S/copilot-bin`, `/tmp/S/copilot-bin/gh`, `gh is not available ...`, `gh exit 127`, no helper line, `GHTOKEN=0 GITHUBTOKEN=0` and binDir `/tmp/S/copilot-bin` gives `{ path0IsStub: true, ghIsStub: true, ghExit: 127, helperLines: [], ghTokenLength: 0, githubTokenLength: 0 }`; with `PATH0=/opt/homebrew/bin` and `GHTOKEN=40` it gives `path0IsStub: false`, `ghTokenLength: 40`.
- `tests/probeCopilotSessions.test.ts`: `shellFacts` never returns any input line other than the credential helper lines (a sample with `ghp_secret` elsewhere in the output does not appear in the result).
- `tests/probeCopilotSessions.test.ts`: `excludedToolNames(['view','grep','create','edit','shell','Bash','write_file','apply_patch','web_fetch'])` is `['create','edit','shell','Bash','write_file','apply_patch']`.
- `tests/probeCopilotCommon.test.ts` (existing): stays green.

**Mutation:** make `shellFacts` read `ghTokenLength` from the `GITHUBTOKEN=` field. The `shellFacts` test with `GHTOKEN=40` must fail.

## Smoke

- Bundle: `node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting`.
- `S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX) && node out/probe/copilot.cjs "$S"`: the default mode passes as before (D-1..D-7, D-9).
- `node out/probe/copilot.cjs --live-sessions "$S2"` from inside a Claunes session (`CLAUNES_AGENTS_SESSION=1`): refused before anything is
  created, exit code 1. `--live --live-sessions` and `--only S-99`: usage, exit 2.
- The coder never runs `--live` or `--live-sessions` outside that refusal check, and never touches a real home, the keychain or the running app.

### Manual steps for waldo

- **M1 (after landing; gates the Copilot Sessions spec):** from Terminal.app in a checkout of `origin/main` with `npm ci` done:
  `node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting`, then
  `S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX) && node out/probe/copilot.cjs --live-sessions "$S"`. Sign in in the browser; paste
  the output into the Claunes session.

## Files

Owns `scripts/probe-copilot-sessions.ts` and `tests/probeCopilotSessions.test.ts`. Edits: `scripts/probe-copilot.ts` (B1, B2, `runTurn`
export), `scripts/probe-copilot-common.ts` only if a helper belongs there, `tests/probeCopilotCommon.test.ts` only if that file changes,
`README.md` (the two command lines in the Copilot section). Shared one-line files: `docs/slices/STATUS.md`, `docs/slices/README.md`.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass; the default mode of the probe still passes; the smoke above; `README.md` and the
`STATUS.md` row updated; `claunes-reviewer` returned LAND; then land. The report repeats M1 word for word.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs SDK or runtime behaviour that is not recorded; finding the unrecorded behaviour is this slice's purpose, and every check prints what came instead of assuming it.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, `~/.codex`, `~/.copilot`, `~/.config/gh`, the keychain, a real account, `/Applications` or the running app (M1 is waldo's).
