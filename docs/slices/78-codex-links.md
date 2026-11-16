---
slice: 78
title: Codex links and nested sessions
parts: 78a, 78b
depends: 77
owns.78a: src/main/sessions/codex/linkTools.ts, tests/codexLinkTools.test.ts, tests/codexLinksManager.test.ts
edits.78a: src/main/sessionLinks/{service,view,instance}.ts, src/main/sessions/codex/{runner,approvals,translate}.ts, src/main/sessions/manager.ts, src/main/nested/notice.ts, src/main/codex/devFakeCodex.ts, tests/fakes/fakeCodexThreads.ts, tests/codexSessionGuards.test.ts, tests/codexRunner.test.ts, tests/sessionLinksManager.test.ts, docs/CODEX-FACTS.md
owns.78b: tests/codexNestCard.test.ts
edits.78b: src/renderer/src/chat/codex/{codexCardView.ts,CodexPermissionCard.tsx}, tests/codexPermissionCard.test.ts
---

# Slice 78: Codex links and nested sessions

`now`, released 2026-11-16. Depends on: 77 (shares the manager and runner files). Decisions: 370, 383, 389, 581, 583, 585, 586, 587, 589, 600,
627, 640, 694; P1-P10 below = 818-827. Owns: see the frontmatter.

Eighth and last spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 8). waldo, 2026-11-16: the spec session takes its recommendation for
every choice of specs 5 to 8, accepted in advance; and for this spec "no live probe, build at your best effort; we test and improve
afterwards". The live call path is therefore built on the generated types and marked [not verified live].

## Goal

Session links work in both directions between Codex and other sessions (decision 640): a Claude session reads and waits for a Codex
session, a Codex session reads and waits for any session it was given a link to, and a Codex session can start a nested Codex session
(start card, decision 585). Out of scope: a Claude parent's Codex child or the reverse (the child stays on the parent's account, decision
581), Copilot.

## Verified against the code (2026-11-16, commit e186ed2)

| Fact | Where | Consequence |
|---|---|---|
| `read_session` and `wait_for_session` refuse a Codex target with `CODEX_LINK` (`Links to Codex sessions come with a later update.`); `linkSubject` returns undefined for a Codex session | `src/main/sessionLinks/service.ts:32-36`, `:58`, `:70`; `src/main/sessions/manager.ts:1638-1650` | B1 removes both |
| The read view labels agent text `Claude:` / `Claude (still writing):` / `Last from Claude:`; header lines without a provider | `src/main/sessionLinks/view.ts:78`, `:98`, `:136-152`, `:205` | B1.2 provider-aware labels |
| The cross-account notice `This session can now read "<title>" on <label>. What it reads goes to this session's subscription.` (decision 383) fires only across accounts and names no provider | `manager.ts:1620-1632` | B1.3 adds the provider (decision 640) |
| Claude gets the link tools as an in-process SDK MCP server (`LINK_SERVER`, `createSdkMcpServer`), only in `launch`, which refuses Codex | `src/main/sessionLinks/server.ts:8-84`; `manager.ts:1310-1364` | B2: a Codex route through dynamic tools |
| `recordLinks` already runs on every Codex turn (grants are collected) | `manager.ts:1610` | reused |
| The runner's server-request handler refuses `item/tool/call` with -32601; `setupParams` has no `dynamicTools`; experimental API is on | `src/main/sessions/codex/approvals.ts:140-142`; `runner.ts:301`, `:326-366` | B2 adds both |
| `dynamicToolCall` items are dropped by `translateItem` | `src/main/sessions/codex/translate.ts:112-160` | B2.5 shows them |
| `startNested` builds the child request with `permissionMode`, no `codexMode`/`effort`; the card reason names `<permissionMode> mode`; `sendNotice` goes through the Claude `launch` (refuses Codex) | `manager.ts:1095-1188`, `:1241-1246` | B3 |
| Generated types 0.169.0 (`codex app-server generate-ts --experimental`, 2026-11-16): `DynamicToolSpec = { type: 'function', name, description, inputSchema }`; server request `item/tool/call` params `{ threadId, turnId, callId, namespace, tool, arguments }`; answer `{ contentItems: [{ type: 'inputText', text }], success }`; `thread/start` takes `dynamicTools`, `thread/resume` does not | `/tmp` generated types (`v2/DynamicTool*.ts`, `ThreadStartParams.ts`, `ThreadResumeParams.ts`) | B2; recorded in CODEX-FACTS by 78a |
| Probe D-10: `thread/start` with `dynamicTools` was accepted; a call back was never seen | `docs/CODEX-FACTS.md:222` | B2 is [not verified live] |

## Behaviour

### B1. Reading Codex sessions (78a)

1. `linkSubject` returns a subject for a Codex session (its events as for any session); `CODEX_LINK` and both refusals are removed.
   `runningSubagents` is empty for Codex.
2. The read view names the agent by provider (P1): `Codex:`, `Codex (still writing):`, `Last from Codex:` for a Codex session (a
   Claude session keeps `Claude`); the header gains `Provider: Codex` (or `Claude`). Tool lines as today (`Tool Bash (...)`, ...). A
   `codex_picture` event appears as `Picture: <prompt or 'no prompt'>` (P2). Masking (decision 370) unchanged.
3. The cross-account notice fires as today, when the target is on another account (a Codex and a Claude session are always on different
   accounts, since an account has one provider), and its text names the target's provider (P3): `This session can now read "<title>" on
   <label> (<Codex|Claude>). What it reads goes to this session's subscription.`

### B2. Link tools inside a Codex session (78a, `codex/linkTools.ts`)

1. A Codex session that is not a chat gets three dynamic tools on `thread/start` (P4): `read_session` `{ link: string, before?: integer,
   after?: integer, entry?: integer }`, `wait_for_session` `{ link: string }`, and, when it is not itself a nested session,
   `start_session` `{ title: string, prompt: string }`; descriptions and the instruction sentence as `server.ts` (the claude.ai and Chrome
   notes left out). A chat gets `read_session` and `wait_for_session` only.
2. `item/tool/call` with one of these names calls the session-links service with the Codex session as reader (the same access rules,
   grants and 300-character input cut of decision 389) and answers `{ contentItems: [{ type: 'inputText', text }], success: !isError }`.
   An unknown tool answers `{ contentItems: [{ type: 'inputText', text: 'Claunes has no tool <name>.' }], success: false }`.
3. Read and wait raise no card (as for Claude); `start_session` raises the start card (B3.1).
4. Fallback (P5): if `thread/start` with `dynamicTools` fails, the runner starts the thread without them and adds the notice
   `Codex could not load Claunes' session tools; links from this session are off.` (`warning`). After a resume (`thread/resume` takes no
   `dynamicTools`) the tools may be gone: [not verified live]; nothing is retried.
5. A `dynamicToolCall` item shows as a tool card `ClaunesLink` with input `{ tool, link or title }` and its result text (cut to 2,000
   characters).

### B3. Nested sessions from a Codex parent (78a, 78b)

1. The start card: `host.requestPermission({ toolName: 'CodexStartSession', input: { title, prompt }, decisionReason: 'Starts a nested
   Codex session on this profile, in this folder, in <Codex mode label> mode. It runs on this subscription.' })`; Allow once starts it,
   Deny answers the tool with `The user did not allow this nested session.` (P6).
2. The child: same profile, account and folder (decision 581), the parent's `codexMode`, model and effort (decision 586 for Codex, P7),
   `parentSessionId`, the fixed header (decision 600). Limits as decision 583 (5 open, one level).
3. The done notice to a Codex parent (P8): `sendNotice` routes a Codex parent through the Codex send path (`sendToCodex`) instead of the
   Claude launch; the notice text names `Codex` where it says `Claude` today (`nested/notice.ts:53`: `Not sent to Codex: ...`).
4. The window (78b): `CodexStartSession` is a Codex card: title `Codex wants to start a nested session "<title>"`, the prompt in a `pre`
   (cut to 4,000 characters), buttons `Allow once`, `Deny` (no Stop, no session button) (P9).

## Interfaces

```ts
// src/main/sessions/codex/linkTools.ts
export const LINK_TOOL_NAMES = ['read_session', 'wait_for_session', 'start_session'] as const
export function linkToolSpecs(opts: { nest: boolean }): Array<{ type: 'function'; name: string; description: string; inputSchema: unknown }>
export function linkInstruction(opts: { nest: boolean }): string
export async function answerToolCall(params: unknown, deps: { read(link: string, opts: object): Promise<{ text: string; isError: boolean }>; wait(link: string): Promise<{ text: string; isError: boolean }>; start(title: string, prompt: string): Promise<{ text: string; isError: boolean }> }): Promise<{ contentItems: Array<{ type: 'inputText'; text: string }>; success: boolean }>
// src/main/sessions/codex/runner.ts: CodexRunnerDeps gains `links?: { nest: boolean; call(tool: string, args: unknown): Promise<{ text: string; isError: boolean }> }`
```

## Decisions

Followed: 370, 383 (extended by P3), 389, 581, 583, 585, 586, 587, 589, 600, 627, 640, 694 (lifted).

| P | Choice | Answer (spec session's recommendation, accepted in advance by waldo 2026-11-16) |
|---|---|---|
| P1 | Agent label in a read | `Codex:` for a Codex session, `Claude:` for a Claude one, and a `Provider:` header line. |
| P2 | A picture in a read | `Picture: <prompt>`. |
| P3 | The cross-account notice | Names the target's provider in brackets. |
| P4 | The route for Claunes' tools into Codex | Dynamic tools on `thread/start` (experimental, accepted in probe D-10), answered by the runner. |
| P5 | When the route fails | Start without them, with a warning notice; no retry after a resume. |
| P6 | The start card | A Codex card naming the Codex mode; Allow once or Deny. |
| P7 | The child's settings | The parent's Codex mode, model and effort. |
| P8 | The done notice | Delivered through the Codex send path; texts say Codex. |
| P9 | Card buttons | Allow once and Deny only. |
| P10 | Parts | Two, in order: 78a main, 78b the start card. |

## Tests (Red first)

78a:
- `tests/codexLinkTools.test.ts`: `linkToolSpecs({ nest: true })` has the three names with object schemas; `{ nest: false }` has two.
- `tests/codexLinkTools.test.ts`: `answerToolCall({ tool: 'read_session', arguments: { link: 'claunes://session/x' } }, deps)` calls `read` and answers `{ contentItems: [{ type: 'inputText', text }], success: true }`; an error answer gives `success: false`; an unknown tool gives the B2.2 text.
- `tests/codexLinksManager.test.ts` (manager harness, fake Codex): a Claude session with a grant reads a Codex session and gets `Codex:` lines and `Provider: Codex`; the cross-account notice names `(Codex)`.
- `tests/codexLinksManager.test.ts`: a Codex session's `thread/start` carries `dynamicTools`; a fake `item/tool/call` for `read_session` of a granted Claude session answers with its text; for an ungranted one the access refusal.
- `tests/codexLinksManager.test.ts`: a fake `thread/start` that rejects `dynamicTools` gives a thread without them and the B2.4 warning.
- `tests/codexLinksManager.test.ts`: `start_session` from a Codex parent raises a `CodexStartSession` card; Allow once starts a Codex child with the parent's codexMode, model and effort; the child's end notice reaches the parent through the Codex send path.
- Update `tests/codexSessionGuards.test.ts`: `linkSubject` of a Codex session is now defined.

78b:
- `tests/codexNestCard.test.ts`: `codexCardView` for `CodexStartSession` has the title `Codex wants to start a nested session "fix tests"`, buttons `Allow once`, `Deny`, no Stop.

**Mutation** (78a): in `answerToolCall` answer `success: true` for an error. The "error answer gives success false" test must fail.

## Smoke

Test copy, scratch `CLAUNES_HOME` and `HOME`, fake SDK, login and Codex. The dev fake Codex, on a message containing `call-read <link>`,
sends `item/tool/call` for `read_session` with that link and puts the answer text into its reply; `call-start` asks `start_session`.

78a: a Claude session's `read_session` of a Codex session returns `Codex:` lines; a Codex session's `call-read` of a Claude session's
link (after pasting it) returns its content; `call-start` raises the start card and, after Allow once, a nested Codex session appears.
78b: the start card shows its title, the prompt and two buttons.

### Manual steps for waldo

In the final 0.8.4 M1: paste a Claude session's link into a Codex session and ask it to read it; paste a Codex session's link into a
Claude session and ask the same; ask a Codex session to start a nested session. This is the first live call of Claunes' tools from Codex:
report what happens, it may need a fix.

## Files

- 78a owns `src/main/sessions/codex/linkTools.ts` and its tests; edits `edits.78a`.
- 78b owns `tests/codexNestCard.test.ts`; edits `edits.78b`.
- Shared one-liners: `docs/slices/STATUS.md`, `README.md` (one line under `## Codex`), `docs/CODEX-FACTS.md` (the dynamic tool types, [generated types 0.169.0, not verified live]).

## Done when

Each part: Red, Green, the mutation (78a), smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed. Then the Codex series is complete
apart from waldo's M1.

## 78a notes (coder, 2026-11-16)

Choices taken inside the spec; none contradicts a decision. Everything on the live call path is [not verified live].

- P-a: the read header shows `Provider: Claude` for a Claude session too (spec: "or Claude"); `LinkSubject.provider` is optional and absent reads as Claude, so other callers and tests keep working.
- P-b: the cross-account notice names the provider for every target, a Claude one included: `... on <label> (Claude). What it reads ...`. The existing `NOTICE` helper of `tests/sessionLinksManager.test.ts` was updated for it.
- P-c: a `thread/start` with `dynamicTools` is repeated without them only when Codex answers an RPC error; a transport error or a timeout is thrown as before (a repeat could start a second thread).
- P-d: the link sentence (`linkInstruction`) joins `developerInstructions` on the `thread/start` that carries the tools only, never on `thread/resume`, and not on the repeat without tools.
- P-e: `runner.links.call(tool, args, signal)` has a third argument (add-only on the spec's interface): Stop, closing and the end of the process abort the call in flight, so a waiting `wait_for_session` ends (`Wait cancelled.`) and a waiting start card is denied. `SessionLinksPort` gained an optional `service` (the instance already had it) so the manager can call read, wait and start for a Codex reader.
- P-f: the main process cannot import the renderer's mode labels, so `codexModeWords` (linkTools.ts) repeats them: `Edit in folder`, `Ask before every change`, `Plan`. 78b may read the same strings from the card's `decisionReason`.
- P-g: a session that may not nest (a chat, a nested session) is not offered `start_session`; if Codex calls it anyway the answer is `Claunes has no tool start_session.`, as is any call in a session whose thread started without the tools.
- P-h: `CODEX_LINK`, `LinkServiceDeps.isCodexSession` and `SessionManager.isCodexSession` are removed (nothing used them any more). The test `B9.4` of `codexSessionGuards.test.ts` (the refusal) is gone; the guard `linkSubject` now expects a subject.
- P-i: the spec names `src/main/sessions/nested/notice.ts`; the file is `src/main/nested/notice.ts` (`renderNotSent` gets a fifth argument, `'Claude'` by default; the manager passes `'Codex'` for a Codex parent). Added to `edits.78a`, as are the two existing tests that had to change: `tests/codexRunner.test.ts` (`item/tool/call` is answered now; the method-not-found test uses another method) and `tests/sessionLinksManager.test.ts` (P-b).
- P-j: the card of a link tool call (`ClaunesLink`) holds `{ tool, link }` or `{ tool, title }`, each cut to 300 characters; the start prompt is not part of it (the start card shows it). The result is cut to 2,000 characters; `success: false` or status `failed` is an error result.
- P-k: the child of a Codex parent gets `codexMode` and `effort` from the parent summary (`workspace` and `null` when absent) and the parent's `model`; its `permissionMode` stays `default`, as for every Codex session.
- P-l: until 78b the `CodexStartSession` card is drawn by the generic `PermissionCard` (78b adds `CodexStartSession` to `CODEX_APPROVAL_TOOLS` and gives it its own view); answering it works as for any card, which is how the smoke did it.
- P-m (review round 1): reading a Codex target that is not open must not rehydrate it or start a lasting process. `manager.linkSubject` builds the subject of such a session from its stored row (no `rehydrate`, no pending cards), and the new `manager.linkEvents` (used by the link service in place of `loadEvents`) reads it through `codexArchiveReplay` (the read-only route of 77b: a short `thread/read` process on the account, stopped after, the archive copy as fallback; a failure is one warning notice `Codex could not load this session: ...`, a session that never sent has no events). An open target and every Claude target keep `loadEvents`.
- P-n (review round 1): `startNested` drops the raw answer `answer()` keeps in `codexAnswers` for a Codex card once the tool call settled, so the map does not grow; `sendNotice` for a Codex parent awaits `codexHistory(parent)` first, as `send` does, so a reopened parent shows its earlier conversation before the notice turn.
- The dev fake Codex answers `call-read <link>` and `call-start` (spec smoke) and records the names of the `dynamicTools` in its `setup-<account id>.json`; `ThreadsHandle.toolCall(tool, args)` in `fakeCodexThreads.ts` sends an `item/tool/call` for tests.

## 78b notes (coder, 2026-11-16)

Choices taken inside the spec; none contradicts a decision. 78b changes no file outside `edits.78b`.

- P-o: `CodexStartSession` joins `CODEX_APPROVAL_TOOLS` (78a P-l), so `MessageList` draws it with `CodexPermissionCard`; the existing test "MessageList takes these ... tool names" in `tests/codexPermissionCard.test.ts` names four tools now.
- P-p: `CodexCardView` gains `prompt: string | null` (add-only; `null` for the other cards). The prompt shows in a `pre` (class `permission-input codex-params`), cut to 4,000 characters including the ellipsis with the same cutter as MCP params (`MAX_PARAMS_CHARS`); the title uses `input.title`, and without a title reads `Codex wants to start a nested session`.
- P-q: the reason line is the card's `decisionReason` as 78a built it (it already names the Codex mode, so 78b repeats no mode label; P-f needs no change).
- P-r: the resolved line shows the answer, the title and the first 120 characters of the prompt (whitespace collapsed).
- P-s: the `ClaunesLink` tool card of 78a gets no look of its own in 78b (the spec gives it none); it stays the generic tool card.
- P-t: the mutation (the spec names one for 78a only): `CodexStartSession` removed from `CODEX_APPROVAL_TOOLS`; `tests/codexNestCard.test.ts` "is a Codex approval card" and `tests/codexPermissionCard.test.ts` "MessageList takes these four tool names and no other" fail.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (waldo waived the probe for this spec: built on generated types, marked [not verified live].)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
