---
slice: 225
title: Mock turn on a packaged test copy
parts: 225
depends: 224
owns.225: scripts/mock-local-model.mjs, scripts/mock-turn.mjs, scripts/lib/mockTurn.mjs, scripts/lib/mockTurn.d.mts, tests/mockLocalModel.test.ts, tests/mockTurnSteps.test.ts
edits.225: .github/workflows/bump-gates.yml, tests/bumpGatesWorkflow.test.ts, docs/SDK-FACTS.md
---

# Slice 225: Mock turn on a packaged test copy

`queued`. Depends on: 224 (owns `bump-gates.yml`). Decisions: 80, 186's 2085-2108, 2156, 2600-2613 (2602, 2604). Owns: see the frontmatter.

## Goal

A check `bump-mock-turn` packages an ad-hoc test copy from the PR head and drives one real Claude turn through the real SDK and its bundled CLI, on a
Local model account whose address is a mock on 127.0.0.1: the turn, an approval card, Stop, a resume after a restart, the `/` menu and the usage meter.
The same driver runs later on a released asset (229). No login, no secret, no network beyond 127.0.0.1.
Out of scope: Codex and Copilot turns, the model picker.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `probe-model-mock.ts` answers `POST /v1/messages` (a `Bash` tool call first, then `done`), `count_tokens`, 404 else; binds 127.0.0.1 only | `scripts/probe-model-mock.ts:1-22` | Its message logic is reused; a TS module, so the new plain-Node mock copies the answer shapes instead of importing it |
| `fake-ollama.mjs` serves `GET /api/tags` and `POST /api/show`, 127.0.0.1 only | `scripts/fake-ollama.mjs:1-9` | Same endpoints in the combined mock |
| A Local model account sends turns to its stored address through `ANTHROPIC_BASE_URL` with the token in `ANTHROPIC_AUTH_TOKEN` | `src/main/local/env.ts:7,48` | One mock on one port must serve both the Ollama and the Messages endpoints |
| `scripts/smoke.sh` launches a test copy with a debug port, scratch `--user-data-dir`, `DOZER_TEST_COPY=1`; `SMOKE_KEEP=1` leaves it running; `SMOKE_RESTART=<pid>` restarts it on the same home | `scripts/smoke.sh:1-12` | The driver uses smoke.sh for every launch and restart; it never kills another pid |
| The CI smoke builds the ad-hoc app and greps the test copy banner text (line 97) | `.github/actions/ci-checks/action.yml:96-98` | Same build command (`scripts/build-app-copy.sh --adhoc`) |
| `window.dozer` is the typed API; `accounts.localModels` / `createLocal` / `update`, `profiles.create`, `sessions.start` go through it | `src/renderer/src/lib/api.ts:12-14`, `src/shared/ipc.ts`, `src/main/profiles/accountsApi.ts:94-117` | The driver can create the account without clicking; `createLocal` picks the label, so `Test-Mock` needs `accounts.update` |
| Add account > Local model: fields `Address`, `Token`, `Context window (tokens)`, button `Get models` | `src/renderer/src/accounts/provider.ts:13`, `LocalAddForm.tsx:40-82` | Not needed when the account is made through `window.dozer` |
| The card's button is `Allow once` (not `Allow`), in `.permission.pending` | `src/renderer/src/chat/PermissionCard.tsx` | The driver clicks `Allow once` |
| Stop is `button.stop-button[aria-label=Stop]`; after it the session is `idle` (not `interrupted`), badge `⚪` in `.sv-title` | `chat/StopButton.tsx`, `shared/sessionState.ts:37`, `overview/sessionTree.ts:15`, observed in the smoke | Step `stop` waits for the Stop button to go, well before the slow answer ends, and for the idle badge |
| `/` menu: `.slash-menu [role=option]`, opens after an edit of `textarea[aria-label=Message]`; off in a plain chat | `chat/SlashMenu.tsx`, `chat/Composer.tsx:90`, `overview/SessionView.tsx` (`slashMenu={!isChat}`) | The driver needs a profile session |
| A Local model account has no plan usage: the usage section renders nothing without figures, and `get_usage` without a subscription login answers `rate_limits_available: false` | `docs/slices/186-local-model-accounts.md:31`, `main/usage/usageRun.ts:60-64`, `usage/UsageSection.tsx` (`if (f === null) return null`), `docs/SDK-FACTS.md:513,679` | Step `meter` reads the Context section instead (P2) |
| The Context section is `.ctx-head` (`N% used`, then `.ctx-total` `<used> / <max>`), from `panel.context`; the panel opens with the header button `Show or hide the panel` | `panel/overview/ContextView.tsx`, `panel/overview/Context.tsx`, `usage/UsagePanelButton.tsx:8` | Step `meter` opens the panel and reads `.ctx-head` |
| A plain read-only `echo` runs with no card in `default` mode | `docs/SDK-FACTS.md`, slice 184a table, row K (`echo hi`: no card) | The mock calls `touch dozer-mock-turn.txt && echo dozer-mock-turn` (P3) |

To verify first (step 1 of the part, recorded in this table before any code): the window strings and controls the driver needs (Add account >
Local model, the address field, the approval card's Allow button, the Stop button, the `/` menu, the usage meter text) with their file:line, and
whether `window.api` exposes the account creation so the driver can create the account without clicking. A missing control is a stop, not a guess.

## Behaviour

1. `scripts/mock-local-model.mjs --port <n> [--slow-ms <ms>]`: plain Node, no dependency, binds 127.0.0.1 only (another `--host` exits 2). Serves
   `GET /api/tags` (one model `mock-tools:1b` with `capabilities: ['completion','tools']`), `POST /api/show`, `POST /v1/messages` and
   `POST /v1/messages/count_tokens`. Main turn 1: a `Bash` call `touch dozer-mock-turn.txt && echo dozer-mock-turn`; after its tool result: text `done`. A prompt containing
   `slow` streams one token per second for `--slow-ms` (default 60000) so Stop can be pressed. Every answer carries `usage` `{ input_tokens: 32000, output_tokens: 34 }` (P4).
   `GET /__state` returns `{ requests, toolResults, prompts }` for the driver. It prints `mock local model on http://127.0.0.1:<port>`.
2. `scripts/mock-turn.mjs --app <Dozer.app> [--port 9340]`: starts the mock, launches the copy through `scripts/smoke.sh` with a scratch `DOZER_HOME`
   and `SMOKE_KEEP=1`, connects to the debugging port with Node's built-in `WebSocket`, and runs the steps of `scripts/lib/mockTurn.mjs` in order,
   each with a 60 s limit: `account` (a Local model account `Test-Mock` on the mock's address), `turn` (prompt `hello`, the approval card appears, `Allow once`, the
   reply `done` appears, the mock saw the tool result `dozer-mock-turn`), `stop` (prompt `slow`, Stop, the session shows stopped), `menu` (typing `/`
   opens the menu with at least one entry), `meter` (the Context section of the Overview tab, `.ctx-head`, shows `N% used` and a token
   count `32.0k`, from `panel.context`, fed by the mock's usage tokens), `restart` (`SMOKE_RESTART=<pid>`, open the session,
   prompt `again`, the mock's request holds the earlier `hello`), then quits only its own pid. Prints `STEP <name> PASS|FAIL <detail>` per step and
   `RESULT mock-turn=pass|fail`; exit 0 only when all pass.
3. `bump-gates.yml` job `bump-mock-turn`: `if: startsWith(github.head_ref, 'agents/claude-')` and same repo, `runs-on: macos-26`, `timeout-minutes: 45`,
   `npm ci`, `scripts/build-app-copy.sh --adhoc`, `node scripts/mock-turn.mjs --app "$(ls -d builds/*/mac*/Dozer.app | head -1)"`.
4. One line in `docs/SDK-FACTS.md`: the mock turn, what it proves and that it needs no login.

## Interfaces

```
node scripts/mock-local-model.mjs --port <n> [--slow-ms <ms>]
node scripts/mock-turn.mjs --app <path to Dozer.app> [--port <debug port>]    # exit 0 pass, 1 a step failed, 2 bad arguments
```
```ts
// scripts/lib/mockTurn.mjs
export const STEPS: readonly ['account', 'turn', 'stop', 'menu', 'meter', 'restart']
export function stepLine(name: string, ok: boolean, detail: string): string
export function resultLine(results: { name: string; ok: boolean }[]): string
```

## Decisions

Followed: 80, 2156, 2602, 2604. waldo's answers of 2026-12-23 (decision 2624): P1 (decision 2624) the driver uses Node's built-in `WebSocket` and the debugging protocol, no new dependency.

P2 (waldo, 2026-12-23): a Local model account has no plan usage by design (slice 186), so step `meter` checks the Context reading, not the usage meter of 2604.
P3 (waldo, 2026-12-23): a plain `echo` shows no card, so the mock calls `touch dozer-mock-turn.txt && echo dozer-mock-turn`; the file lands in the scratch project folder.
P4 (coder, 2026-12-23, to make P2 hold; for waldo to confirm): `input_tokens` is 32000, not 1200. Observed: with 1200 the Context total was the CLI's own estimate (15.3k), with 41000 it was 41.0k; `count_tokens` answers 10.

## Tests (Red first)

- `tests/mockLocalModel.test.ts`: start the mock on port 0; `GET /api/tags` lists `mock-tools:1b`; first `/v1/messages` with `tools` holding `Bash` answers a `tool_use` `touch dozer-mock-turn.txt && echo dozer-mock-turn`; with a tool result answers `done`; `usage.input_tokens` is 32000.
- same file: `--host 0.0.0.0` exits 2.
- `tests/mockTurnSteps.test.ts`: `STEPS` order is exactly the six names; `resultLine` with one fail prints `RESULT mock-turn=fail`.
- `tests/bumpGatesWorkflow.test.ts` (extended): job `bump-mock-turn` exists with the Claude condition and `runs-on: macos-26`.
- **Mutation:** the mock answers `done` on the first turn instead of the `Bash` call: the first mock test fails. Restore.

## Smoke

`scripts/build-app-copy.sh --adhoc`, then `node scripts/mock-turn.mjs --app builds/<stamp>/mac-arm64/Dozer.app`: six `PASS` lines and `RESULT mock-turn=pass`;
the copy shows the yellow test copy banner. Scratch `DOZER_HOME` only, never `/Applications` or the running app.

## User guide and changelog

Nothing visible to the user.

## Files

Owned: see the frontmatter. Edits: the job in `bump-gates.yml`, its test, one line of SDK-FACTS.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [ ] Every behaviour has the literal strings, numbers and exit codes it needs. The window controls are step 1 (to verify first).
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [ ] Every claim about existing code has a file:line or command in the verification table. See "To verify first".
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
