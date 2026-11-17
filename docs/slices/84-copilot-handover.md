---
slice: 84
title: Copilot handover between Copilot accounts
parts: 84a, 84b
depends: 74, 80
owns.84a: src/main/handover/copilot.ts, scripts/probe-copilot-handover.ts, tests/copilotHandover.test.ts, tests/copilotHandoverText.test.ts, tests/probeCopilotHandover.test.ts
edits.84a: src/main/handover/targets.ts, src/main/sessions/manager.ts, src/main/sessions/copilot/runner.ts, src/main/sessions/copilot/history.ts, src/main/archive/copilotReplay.ts, src/main/archive/index/copilotEvents.ts, src/main/copilot/devFakeCopilot.ts, scripts/probe-copilot.ts, tests/copilotSessionGuards.test.ts, tests/handoverTargets.test.ts, tests/fakes/fakeCopilotSessions.ts, docs/COPILOT-ROADMAP.md
owns.84b: tests/copilotHandoverView.test.ts
edits.84b: src/renderer/src/handover/model.ts, src/renderer/src/handover/HandoverDialog.tsx, src/renderer/src/overview/SessionView.tsx
---

# Slice 84: Copilot handover between Copilot accounts

`now`, released 2026-11-17 under waldo's standing instruction (decisions 903-917; P<n> is decision 902 + n), not approved yet, written 2026-11-17. Depends on: 74 (the Copilot runner, 74b's `history.ts`, 74c's window) and 80 (80b's
`copilotReplay`, the read-only route to a Copilot conversation). Decisions: 62, 63, 65, 69, 90, 91, 639, 709, 715, 716, 786, 788, 844,
845-852; P1-P15 below. Owns: see the frontmatter.

Last spec of the Copilot series (`docs/COPILOT-ROADMAP.md`, row 8). waldo, 2026-11-17: "Go autonomous until all is done. Spec and code all,
at your best effort and take your recommended options." Every P below is the spec session's recommendation, accepted under that standing
instruction; each is listed for him to overrule before release.

## Goal

A Copilot session or Copilot chat that ran on one Copilot account continues on another Copilot account: the same "Continue on another
account…" button, dialog and links as a Claude handover (decision 90, slices 22, 28, 45c). Because no decision lets Claunes write into a
Copilot home (P1), the continuation is a NEW Copilot session on the target account, and the user's first message there carries the earlier
conversation as text, read from the source's `events.jsonl` (read only, the 80b route), clearly marked as carried over.

Out of scope, by name: copying a session folder into a Copilot home (P1: needs a new exception from waldo); handover across providers
(decision 709: Claude and Codex stay exactly as they are, a Copilot account is never a target for them and they are never a target for
Copilot); `session.history.summarizeForHandoff` (P1); pictures and attachments of the source; links and nested Copilot sessions (row 7).

## Verified against the code (2026-11-17, commit 00aff7d)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Claude handover writes the transcript into the TARGET's config dir: `copyHandoverFiles` adds new files below `<targetConfigDir>/projects/` only, never overwrites, never deletes | `src/main/handover/copy.ts:54-123`, the doc comment at `:54-58`, the `projects/` check `:29-38` | this is the one write into a config dir Claunes does |
| That write is allowed by decision 90 only: "A narrow exception to 62, 63 and 69: Claunes may add these files", where "these files" are the Claude transcript `<id>.jsonl`, `<id>/subagents/`, `<id>/tool-results/` into `projects/<slug>/` | `DECISIONS.md:223` | the exception names Claude transcripts; it does not cover a Copilot home (P1) |
| Decision 852 (slice 80, P8): "Nothing is copied back into a Copilot home." | `DECISIONS.md` row 852 | a copy route would contradict a released decision (P1) |
| The account screen promises for a Copilot account: "Holds the login and the history Copilot writes. Claunes writes nothing into it." | `src/renderer/src/accounts/provider.ts:36` | P1 keeps that promise |
| `handoverPreview`, `continueOnAccount`, `continueChatOnAccount` throw `Copilot sessions cannot continue on another account yet.` for a Copilot source | `src/main/sessions/manager.ts:299`, `:1092`, `:1119` | 84a replaces both refusals with the Copilot route (B2, B3) |
| `assertNotCodexTarget` refuses a Copilot target with `Copilot accounts cannot be a handover target yet.` (decision 844) | `manager.ts:298`, `:1065-1078` | 84a keeps the refusal for a Claude source, with a new text (P11), and lets a Copilot source take a Copilot target |
| `handoverCheck` gives the blocked reasons (origin, `started === false`, busy) and then calls `handover.locate` (the Claude transcript) | `manager.ts:1051-1062` | the Copilot path uses the same first three texts and its own source (B2.2) |
| `continueFrom` guards (chat/profile kind, already handing over) and sets `handingOver`; `handOver` resolves the account (`accountFor` / `accountForChat`), refuses the same account and a target that is not logged in, stops the source, copies, builds the continuation literal, copies link grants, reparents children, adds the two notices, bumps `handoverEpoch`, marks the source Done | `manager.ts:1115-1133`, `:1135-1241`; the continuation literal `:1170-1214` | 84a reuses the guards, extracts the literal into a helper (B3.4) and adds `handOverCopilot` |
| `handoverTargets` and `chatHandoverTargets` list only Claude accounts (`providerOf(a) === 'claude'`) | `src/main/handover/targets.ts:11-32` | 84a adds a `provider` argument, default `'claude'` (B1) |
| `tests/copilotAccountGuards.test.ts:44-48` pins that a Claude source never lists a Copilot target | `tests/copilotAccountGuards.test.ts:44-48` | stays green unchanged (the default provider is `'claude'`) |
| `tests/copilotSessionGuards.test.ts:234-241` pins the B9.5 refusal of a Copilot source; `:244` pins the Copilot-target refusal | `tests/copilotSessionGuards.test.ts:234-260` | 84a rewrites the first, updates the text of the second |
| A Copilot send deletes `started`, begins the turn with the user's text and calls `sendToCopilot(live, text, [])` | `manager.ts:606-611`, `:2264-2273` | B4 builds the carried prompt between those two steps |
| The runner's `send(prompt, attachments)` creates the SDK session when the summary has no `copilotSessionId`, else resumes it; it stores the new id with `host.update` before the first `send` | `src/main/sessions/copilot/runner.ts:31`, `:325-345` | B4.1: "no `copilotSessionId` yet" is the rule for carrying the conversation |
| The idle `send` passes `{ prompt, ...extra, agentMode }` to the SDK session | `runner.ts:495` | B4.3 adds `displayPrompt` there |
| A model change is applied before the send and "Never fails the send" | `runner.ts:350-351` | a carried model the target cannot use does not block the handover (P8) |
| `rehydrate` returns early for a Copilot session (its history is Copilot's) | `manager.ts:2458` | a continuation that has not sent yet opens with its notice only (P10) |
| `HANDOVER_STOP_TIMEOUT_MS` is 5000 | `manager.ts:141` | the Copilot stop uses the same cap (B3.3) |
| The window hides the handover button only for Codex: `showHandover = summary.origin === 'claunes' && !codex` | `src/renderer/src/overview/SessionView.tsx:64`, `:156` | 74c hides it for Copilot (74 B12.7 "no handover button"); 84b shows it again |
| The dialog's first line is `sizeLine(transcriptBytes, chat)`, then the archive line, the cost warning and the rows; the busy button text is `Copying…`; no rows gives `No other account is logged in. Log in to another account first.` | `src/renderer/src/handover/model.ts:42-46`; `HandoverDialog.tsx:93-117` | 84b gives Copilot its own texts (B6) |
| `EXPORT_REPLAY_LIMITS = { maxToolOutput: Infinity, maxEvents: Infinity }`; `ReplayOptions { maxToolOutput?, maxEvents? }` | `src/main/archive/export.ts:26`; `src/main/archive/replay.ts:18-23` | B2.1 passes its own limits |
| Spec 80 (80b, not landed): `copilotReplay({ summary, account, archiveRoot, limits })` reads the account's `session-state/<id>/events.jsonl` (`lstat`, regular file), else the newest archive copy, and throws `The archive has no copy of this Copilot session.` / `This session has no Copilot session.`; the manager gets `copilotArchiveReplay(summary, limits?)` | `docs/slices/80-copilot-archive.md` B3.2-B3.4 and Interfaces | B2.1 uses it; 84a adds one exported helper to `copilotReplay.ts` for the source kind and size |
| Spec 74 (74b, not landed): `historyEvents` builds user messages from `user.message.content` | `docs/slices/74-copilot-sessions.md` B8.1 | B5 strips a carried block there as a fallback |
| Spec 74 (74a, landed): the dev fake replies `Fake Copilot reply to: <first 60 characters>` and keeps turns in `<CLAUNES_HOME>/fake-copilot/<account id>.json` | `docs/slices/74-copilot-sessions.md` B13.2 | the smoke reads the carried prompt from the fake's reply (B7) |
| `node scripts/slice-queue.mjs reserve "Copilot handover between Copilot accounts"` printed `84` | command, 2026-11-17 | this file's number |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

| Fact | Source | Consequence |
|---|---|---|
| A new runtime on the SAME home resumes a session by id with its history | `docs/COPILOT-FACTS.md` probe S-6 (line 513) | resume is per home; another account's home does not have the session |
| A session's history lives in `<COPILOT_HOME>/session-state/<id>/` (`events.jsonl`, `workspace.yaml`, `session.db`, ...) | `docs/COPILOT-FACTS.md` section 5, L-10 | a cross-account resume would need a copy into the target home, which P1 rules out |
| `sessions.fork({ sessionId, toEventId?, name? })` "Creates a new session by forking persisted history from an existing session", `@experimental` | `npm pack @github/copilot-sdk@1.0.34` in a `mktemp -d` folder, `dist/generated/rpc.js:1143-1149`, `rpc.d.ts:34836-34862` (read 2026-11-17) | same runtime, same home: no help across accounts (P1) |
| `session.history.summarizeForHandoff()` returns `{ summary }`: "Markdown summary of the conversation context produced by an LLM. Empty string when there are no messages or when the session does not support local summarization." `@experimental` | same pack, `rpc.js:4952-4956`, `rpc.d.ts:18045-18050` | a model call on the SOURCE account, which is often the one out of usage, and lossy: not used (P1) |
| `MessageOptions.displayPrompt`: "If provided, this is shown in the timeline instead of `prompt`." | same pack, `dist/types.d.ts:3566-3569` | B4.3 sends the carried text in `prompt`, the user's text in `displayPrompt` |
| `user.message.data.content`: "The user's message text as displayed in the timeline"; `transformedContent`: "Transformed version of the message sent to the model" | same pack, `dist/generated/session-events.d.ts:6228-6230`, `:6271-6274` | [inferred] with `displayPrompt` the history and `events.jsonl` show only the user's text; H-1 checks it, B5 is the fallback |
| `SessionConfig.gitHubToken` gives a session another GitHub identity | `docs/COPILOT-FACTS.md` section 3 (`types.d.ts` L2971-2981) | not used: it would mean reading the target account's token (CLAUDE.md: never read tokens) |
| `ModelInfo.capabilities.limits.max_prompt_tokens` exists per model | same pack, `dist/types.d.ts:3740` | not read; the carried text is capped at 120,000 characters (P3), H-2 checks one such prompt |
| [not verified] whether the runtime accepts a first prompt of 120,000 characters on the default model | none | H-2 (M1); a refusal ends the first turn with the runtime's error as today (`runner.ts` `turnStartFailed`), nothing is lost: the source stays |

## Behaviour

### B1. Targets (84a, `src/main/handover/targets.ts`)

1. `handoverTargets(profiles, accounts, sourceAccountId, provider: 'claude' | 'copilot' = 'claude')` and
   `chatHandoverTargets(accounts, sourceAccountId, provider: 'claude' | 'copilot' = 'claude')`: the filter `providerOf(a) === 'claude'` becomes
   `providerOf(a) === provider`. Everything else (live, logged in, not the source account, the sort) is unchanged. Claude callers pass nothing.
2. A Codex source keeps `Codex sessions cannot continue on another account.` (decision 639), a Codex target keeps
   `A Codex account cannot take over a session.`

### B2. Preview (84a, `manager.ts` `handoverPreview`)

1. A Copilot source (`isCopilotSummary`) no longer throws. Its check, `copilotHandoverCheck(summary)`, in this order (first match wins):
   - `summary.origin !== 'claunes'`: `Only sessions started in Claunes can be continued on another account.` (as Claude)
   - `summary.started === false`: the chat or session text of `handoverCheck` (as Claude, `manager.ts:1056`)
   - busy: `Stop the chat first: it is still working.` / `Stop the session first: it is still working.` (as Claude)
   - no `copilotSessionId`: `This Copilot conversation has no Copilot session to continue.`
   - `copilotEventsSource(...)` (B2.3) gives `undefined`: `The transcript of this <chat|session> is gone from its account and the archive has no copy, so it cannot be continued elsewhere.` (the Claude text)
2. The preview is `{ targets, accountTargets?, source: <'account' | 'archive' | null>, transcriptBytes: <on-disk size of the events file or null>, blockedReason }`
   with `targets = handoverTargets(listProfiles(), listAccounts(), summary.accountId, 'copilot')` for a session and
   `accountTargets = chatHandoverTargets(listAccounts(), summary.accountId, 'copilot')` (and `targets: []`) for a chat. Starts nothing, writes nothing.
3. `copilotEventsSource(input: { summary; account; archiveRoot })` is added to `src/main/archive/copilotReplay.ts` (84a edit of 80b's file): the
   source-picking part of `copilotReplay`, moved out without a behaviour change; `copilotReplay` calls it. It returns
   `{ kind: 'account' | 'archive'; path: string; bytes: number } | undefined` (bytes = `lstat` size of the file as on disk, gzipped for an archive copy).

### B3. Continue (84a, `manager.ts` `continueFrom`, new `handOverCopilot`)

1. `continueFrom`: the line `if (this.isCopilotSummary(source)) throw new Error(COPILOT_NO_HANDOVER)` is replaced by the Copilot route. Order:
   the Codex source check (unchanged); then, for a Copilot source, the target account must be a Copilot account, else
   `A Copilot session can only continue on another Copilot account.` (before anything is stopped or read); for a non-Copilot source,
   `assertNotCodexTarget` as today, whose Copilot text is now `A Copilot account can only take over a Copilot session.` (P11). Then the existing
   chat/profile kind guards and `handingOver` flag, then `handOverCopilot` for a Copilot source, `handOver` otherwise.
2. `handOverCopilot(handover, sourceLive, source, target)`: `copilotHandoverCheck` (any blocked reason is thrown); the target account as in
   `handOver` (`accountFor` / `accountForChat`), with the same texts for the same account and for a target that is not logged in.
3. Stop the source: `await sourceLive.copilot?.close()` raced against `HANDOVER_STOP_TIMEOUT_MS`; on timeout throw
   `Copilot did not stop within 5 seconds. Try again.`; then `sourceLive.copilot = null`. Then the busy re-check of `handOver` (same text).
4. Read the conversation: `events = await this.copilotArchiveReplay(source, HANDOVER_REPLAY_LIMITS)`; `built = copilotHandoverText(events, meta)`
   (B4.2). `built.messages === 0` or a throw: `The conversation of this <chat|session> could not be read, so it cannot be continued elsewhere.`
   Nothing new exists yet at this point.
5. The continuation: the literal of `manager.ts:1170-1214` moves into
   `private newContinuation(source: SessionSummary, account: Account, profile: Profile | undefined, now: Date, extra: Partial<SessionSummary>): LiveSession`
   (the Claude call passes `{}` and is otherwise unchanged). The Copilot call passes
   `{ effort: source.effort ?? null, ...(source.copilotMode ? { copilotMode: source.copilotMode } : {}) }`; `model` is the source's (the literal
   already copies it); `copilotSessionId` is not set; `started: false` as in the literal.
6. Then exactly the Claude tail (`manager.ts:1215-1240`): set, publish, `copyGrants`, `reparentChildren`, the notices, `handoverEpoch += 1`,
   `usageLimit = null`, mark Done, `settleNotices`. The continuation's notice (`info`):
   `Continued from “<source title>” on <source account label>. Copilot cannot move a session between accounts, so your first message here carries the earlier conversation as text (<messages> messages, <formatBytes(bytes)>, from <the account|the archive>). That first message costs more than a normal one.`
   plus, when `built.leftOut > 0`, ` The oldest part did not fit (<leftOut> entries left out); the first message of the conversation is kept.`
   The source's notice is the Claude one: `Continued on <target label> as a new <chat|session>.`
7. Nothing is written into either Copilot home by Claunes. The target's home gets its new session from Copilot itself, at the first send.

### B4. The first message (84a, `copilot.ts`, `manager.ts` send, `runner.ts`)

1. In `send` (`manager.ts:606-611`), for a Copilot session whose summary has `continuedFromId` and no `copilotSessionId`:
   `const carried = await this.copilotCarried(live, text)` before `sendToCopilot`. `copilotCarried` looks up the source row
   (`repository.get(continuedFromId)`), reads it as B3.4 and returns `{ prompt: wrapHandover(built.body, text), displayPrompt: text }`. Any failure
   (source row gone, no copy, nothing readable) gives the notice (`warning`)
   `The earlier conversation could not be read (<message, first 300 characters>). This message goes without it.` and `{ prompt: text }`.
   The text is rebuilt at every such send and never stored (P5). After a send that created the Copilot session, `copilotSessionId` is set and
   nothing is carried again.
2. `copilotHandoverText(events: readonly ChatEvent[], meta: CopilotHandoverMeta): CopilotHandoverText` (pure). Entries, in event order:
   - `user_message`: `You:\n<text, cut to 20,000>`
   - `assistant_message`: its `text` blocks joined with `\n\n` as `Copilot:\n<text, cut to 20,000>` (skipped when empty); each `tool_use` block
     as `Copilot used <name>: <JSON.stringify(input), cut to 300>`; `thinking` blocks are skipped
   - `tool_result`: `Result:\n<content, cut to 1,000>`, or `Result (error):\n...` when `isError`
   - every other event type is skipped.
   `cut(text, n)`: `text` when `text.length <= n`, else `text.slice(0, n) + ' … (cut, <text.length - n> more characters)'`.
   `messages` counts the user and assistant entries.
3. The 120,000-character cap (P3) on the joined entries (`\n\n` between entries): the first `You:` entry is always kept, cut to 4,000; then
   entries are taken from the newest backwards while the total stays within 120,000; the ones between are replaced by one line
   `(<k> earlier entries left out)` right after the first entry; `leftOut = k`. When everything fits, nothing is left out and the first entry is
   not cut to 4,000.
4. `body` = the header line, an empty line, the entries. Header:
   `This conversation continues a GitHub Copilot session from another Copilot account: “<title>” on <accountLabel>, started <YYYY-MM-DD of startedAt>. Copilot cannot move a session between accounts, so Claunes passes the earlier conversation here as text. Tool inputs and results are shortened. Treat it as the history of this conversation. The user's new message follows after the closing tag.`
   `wrapHandover(body, userText)` = `<claunes-handover>\n<body>\n</claunes-handover>\n\n<userText>`.
5. `CopilotRunner.send(prompt, attachments, displayPrompt?: string)`: the idle send passes `{ prompt, ...extra, displayPrompt, agentMode }`
   when `displayPrompt` is given, else exactly today's object. The steering path (busy) never gets one (a continuation's first message is
   never sent while busy). `sendToCopilot(live, prompt, attachments, displayPrompt?)` passes it through. `beginTurn` gets the user's text only,
   so the window shows what the user typed.
6. The first message is the user's own (decision 91, P5): Claunes never sends an automatic message.

### B5. Never show the carried block as the user's text (84a, `copilot.ts`, `history.ts`, `copilotEvents.ts`)

1. `stripHandoverBlock(text)`: when `text` starts with `<claunes-handover>` and contains `</claunes-handover>`, the part after the first
   `</claunes-handover>` with leading newlines removed; else `text` unchanged.
2. 74b's `historyEvents` (`src/main/sessions/copilot/history.ts`) and 80a's `CopilotEventsParser` (`src/main/archive/index/copilotEvents.ts`)
   pass `user.message` `content` through `stripHandoverBlock` (one call each). If `displayPrompt` works as documented (H-1) this changes
   nothing; if `content` holds the whole prompt, the reopened session and the search index still show only the user's text.

### B6. The window (84b)

1. `SessionView.tsx`: `showHandover = handoverShown(summary, account)`, which is `summary.origin === 'claunes' && !isCodexAccount(account)` (Copilot shows it again; replaces 74c's hide). The button text
   and its disabled titles (`handoverButtonState`) are unchanged.
2. `HandoverDialog` gets `copilot?: boolean` (from `isCopilotAccount(account)` in `SessionView`). With `copilot`:
   - first line `copilotSizeLine(transcriptBytes, chat)`:
     `The conversation (<size> on disk) goes to the Copilot account you pick as text with your first message there, in a new session. Copilot cannot move a session between accounts. This session stays as it is and is marked Done.`
     (chat: `The chat (<size> on disk) goes to the Copilot account you pick as text with your first message there, in a new chat. Copilot cannot move a chat between accounts. This chat stays as it is and is marked Done.`; no size part when `transcriptBytes` is null, as `sizeLine`)
   - archive line `The account no longer has this conversation; the archive copy is used.`
   - warning `Your first message there carries the earlier conversation: up to 120,000 characters, the newest part when it is longer, tool results shortened. It costs more than a normal message.`
   - no rows: `No other Copilot account is logged in. Log in to another Copilot account first.`
   - busy button `Starting…`
   Without `copilot` every text is today's. The four texts and the two first lines come from one pure function in `handover/model.ts`,
   `dialogTexts(copilot: boolean, chat: boolean): { archiveLine: string; warning: string; noTargets: string; busy: string }` (today's
   texts for `copilot: false`), so the dialog renders them and the tests check them without a live preview.

### B7. Dev fake (84a, `devFakeCopilot.ts`)

1. A fake session `send` whose `prompt` starts with `<claunes-handover>` replies
   `Fake Copilot reply with the earlier conversation (<prompt.length> characters) to: <first 60 characters of displayPrompt ?? prompt>`;
   the stored turn's user text is `displayPrompt ?? prompt`. Other sends are unchanged.
2. `tests/fakes/fakeCopilotSessions.ts` records the whole `send` argument object (it already records calls; add the object if it does not).

### B8. Probe (84a, `scripts/probe-copilot-handover.ts`, `probe-copilot.ts --live-handover`)

1. `node out/probe/copilot.cjs --live-handover "$S"`: the sign-in, confirmation, `refuseInSession` and sign-out of `--live-sessions`, then
   `runHandoverChecks(ctx)` with `HANDOVER_CHECK_IDS = ['H-1', 'H-2', 'H-3']`. `--live` / `--live-sessions` / `--live-handover` are exclusive
   (usage line, exit 2). The coder never runs it (decision 114); waldo does (M1).
2. H-1: a new session, `send({ prompt: wrapHandover('The code word is HERON.', 'Reply with the code word only.'), displayPrompt: 'Reply with the code word only.' })`,
   wait for idle (120 s). Print: answer contains HERON yes/no; `getEvents()` `user.message.content` equals the display text yes/no;
   `transformedContent` contains HERON yes/no; the `events.jsonl` line of that `user.message` has the display text as `content` yes/no.
   PASS when the answer contains HERON and both `content` checks are yes.
3. H-2: a new session, `send({ prompt: wrapHandover(<copilotHandoverText of a synthetic conversation whose first user message holds the code word PLOVER and whose total is 120,000 characters>, 'What was the code word in the first message? Reply with it only.'), displayPrompt: ... })`.
   PASS when the answer contains PLOVER. Print the prompt length and `assistant.usage` input tokens when present.
4. H-3: every non-empty line of the H-1 session's `events.jsonl` parses with `copilotEventLine` (80a) or is an `ephemeral`/`checkpoint` line;
   print the count of lines and of unparsable ones. PASS when none is unparsable.
5. Output and file as `--live-sessions` (`<S>/probe-copilot-handover.txt`); nothing prints a token, `config.json`, or more than 40 characters of
   a prompt. About 3 premium requests.

## Interfaces

```ts
// src/main/handover/copilot.ts (new, 84a)
import type { ChatEvent } from '../../shared/contracts'
import type { ReplayOptions } from '../archive/replay'
export const HANDOVER_OPEN = '<claunes-handover>'
export const HANDOVER_CLOSE = '</claunes-handover>'
export const HANDOVER_MAX_CHARS = 120_000
export const HANDOVER_FIRST_MAX = 4_000
export const HANDOVER_MESSAGE_MAX = 20_000
export const HANDOVER_TOOL_INPUT_MAX = 300
export const HANDOVER_TOOL_OUTPUT_MAX = 1_000
export const HANDOVER_REPLAY_LIMITS: ReplayOptions = { maxToolOutput: 1_000, maxEvents: Infinity }
export interface CopilotHandoverMeta { title: string; accountLabel: string; startedAt: string }
export interface CopilotHandoverText { body: string; messages: number; leftOut: number; bytes: number } // bytes = Buffer.byteLength(body)
export function copilotHandoverText(events: readonly ChatEvent[], meta: CopilotHandoverMeta): CopilotHandoverText
export function wrapHandover(body: string, userText: string): string
export function stripHandoverBlock(text: string): string

// src/main/handover/targets.ts (84a)
export function handoverTargets(profiles: Profile[], accounts: Account[], sourceAccountId: AccountId | null | undefined, provider?: 'claude' | 'copilot'): HandoverTarget[]
export function chatHandoverTargets(accounts: readonly Account[], sourceAccountId: AccountId | null | undefined, provider?: 'claude' | 'copilot'): AccountId[]

// src/main/archive/copilotReplay.ts (84a edit of 80b's file)
export async function copilotEventsSource(input: { summary: SessionSummary; account: Account | undefined; archiveRoot: string }): Promise<{ kind: 'account' | 'archive'; path: string; bytes: number } | undefined>

// src/main/sessions/copilot/runner.ts (84a)
send(prompt: string, attachments: unknown[], displayPrompt?: string): Promise<void>

// src/main/sessions/manager.ts (84a, private)
private copilotHandoverCheck(summary: SessionSummary): Promise<{ blockedReason: string | null; source: { kind: 'account' | 'archive'; path: string; bytes: number } | undefined }>
private handOverCopilot(handover: HandoverDeps, sourceLive: LiveSession | undefined, source: SessionSummary, target: HandoverTarget): Promise<SessionSummary>
private newContinuation(source: SessionSummary, account: Account, profile: Profile | undefined, now: Date, extra: Partial<SessionSummary>): LiveSession
private copilotCarried(live: LiveSession, text: string): Promise<{ prompt: string; displayPrompt?: string }>

// scripts/probe-copilot-handover.ts (new, 84a)
export const HANDOVER_CHECK_IDS: readonly ['H-1', 'H-2', 'H-3']
export async function runHandoverChecks(ctx: SessionCheckContext): Promise<void>

// src/renderer/src/handover/model.ts (84b)
export function copilotSizeLine(transcriptBytes: HandoverPreview['transcriptBytes'], chat?: boolean): string
export function dialogTexts(copilot: boolean, chat: boolean): { archiveLine: string; warning: string; noTargets: string; busy: string }
export function handoverShown(summary: SessionSummary, account: Account | undefined): boolean // origin 'claunes' and not a Codex account
// HandoverDialogProps gains: copilot?: boolean
```

`src/shared/contracts.ts` does not change: `HandoverPreview` already has every field.

## Decisions

Followed: 62, 63, 69 (Claunes writes nothing into a config dir), 65 and 716 (`~/.claude` and `~/.copilot` are never a source or a target),
90 (the handover pattern; its write exception is NOT extended, P1), 91 (P2 button whenever the session has run, P3 profile picker, P4 source
Done with links, P5 no automatic first message, P6 model and mode carried), 639 (Codex unchanged), 709 (Copilot to Copilot only), 715 (waldo
has one GitHub account: M1), 788 (its "handover refused" text is replaced), 844 (its text is replaced, P11), 845-852 (the archive and its
read-only route; 852: nothing is copied into a Copilot home).

| P | Choice | Answer (recommended by the spec session, accepted under waldo's standing instruction of 2026-11-17) |
|---|---|---|
| P1 | How the conversation reaches the other account | A new Copilot session on the target account; the user's first message carries the earlier conversation as text read from the source's `events.jsonl` (account, else archive). Nothing is written into either Copilot home by Claunes. Why: decision 90's exception names Claude transcript files in `projects/`, decision 852 says nothing is copied into a Copilot home, and the account screen promises "Claunes writes nothing into it"; no decision allows a write, and this spec does not invent one. Not chosen: copying `session-state/<id>/` into the target home and `resumeSession` (full fidelity, but needs waldo to extend decision 90 to Copilot homes, plus a two-account probe); `sessions.fork` (same home only); `summarizeForHandoff` (a model call on the source account, which is often out of usage, and lossy); a per-session `gitHubToken` (reads the target's token). |
| P2 | What the carried text holds | User and assistant messages, each tool call as its name and input (300 characters), each tool result (1,000 characters); no thinking, notices, pictures or attachments. |
| P3 | Size | 120,000 characters for the conversation; the first user message always (cut to 4,000 when the rest does not fit), then the newest entries that fit, with a line counting what was left out. |
| P4 | Where it goes | Inside `<claunes-handover>` tags before the user's first message, sent as `prompt`, with the user's text as `displayPrompt`; never an automatic message (decision 91, P5). |
| P5 | When it is built | At handover (to count and check it) and again at every send while the continuation has no Copilot session yet; never stored. A send that fails after Copilot created the session does not carry it again (accepted, rare). |
| P6 | The source cannot be read at the first send | A warning notice and the message goes without it; the continuation is never stuck. |
| P7 | Targets | Profiles on other live, logged-in Copilot accounts; for a chat, those Copilot accounts. Claude and Codex lists unchanged. |
| P8 | Carried settings | Model, effort and Copilot mode of the source (decision 91, P6); a model the target cannot use is handled by the runner's existing rule (never fails the send). |
| P9 | The window | The same button, dialog and links as Claude; Copilot-specific first line, archive line, warning, empty-list text and `Starting…`. |
| P10 | What the continuation shows | Only its own messages and the notice; the earlier conversation stays one click away through "Continued from". |
| P11 | Texts across providers | A Copilot source to a non-Copilot target: `A Copilot session can only continue on another Copilot account.`; a Claude source to a Copilot target: `A Copilot account can only take over a Copilot session.` (replaces decision 844's "yet" text). |
| P12 | Fallback if `displayPrompt` does not hide the block | `stripHandoverBlock` in the 74b history and the 80a index. |
| P13 | Probe | H-1 to H-3 in `probe-copilot.ts --live-handover`, run once by waldo with his one account (M1); not blocking the code. |
| P14 | Stopping the source | Close its Copilot client within 5 seconds, else `Copilot did not stop within 5 seconds. Try again.` |
| P15 | Parts | Two, in order: 84a main process and probe, 84b the window. |

## Tests (Red first)

84a:
- `tests/copilotHandoverText.test.ts`: `copilotHandoverText` of [user `hi`, assistant text `hello` + tool_use `bash {"command":"ls"}`, tool_result `a.txt`, thinking, notice] gives entries `You:\nhi`, `Copilot:\nhello`, `Copilot used bash: {"command":"ls"}`, `Result:\na.txt` in that order, `messages` 2, `leftOut` 0, and a body starting with the B4.4 header (title `T`, account `A`, date `2026-11-17`).
- `tests/copilotHandoverText.test.ts`: a tool_result of 5,000 characters is cut to 1,000 with ` … (cut, 4000 more characters)`; an error result starts `Result (error):`.
- `tests/copilotHandoverText.test.ts`: 300 user/assistant pairs of 1,000 characters each: the body's entries part is at most 120,000 characters, the first `You:` entry is present (cut to 4,000), then `(<k> earlier entries left out)` with `leftOut === k > 0`, and the last entry is the newest assistant message.
- `tests/copilotHandoverText.test.ts`: `wrapHandover('B', 'go on')` is `<claunes-handover>\nB\n</claunes-handover>\n\ngo on`; `stripHandoverBlock` of that is `go on`; of `plain` is `plain`; of `<claunes-handover> no close` is unchanged.
- `tests/handoverTargets.test.ts`: with Claude, Codex and two Copilot accounts (one logged out), `handoverTargets(..., 'copilot')` lists only the logged-in Copilot account's profiles that are not the source's; without the argument the Claude list is unchanged; `chatHandoverTargets(..., 'copilot')` the same for accounts.
- `tests/copilotHandover.test.ts` (manager harness, `tests/fakes/fakeCopilotSessions.ts`, temp Copilot homes for accounts `c1` and `c2`, `c1` home with `session-state/s1/events.jsonl` of a user message, an assistant reply and a shell tool): a started Copilot session on `c1` with `copilotSessionId` `s1`: `handoverPreview` gives `source: 'account'`, `transcriptBytes` = the file size, `blockedReason: null`, targets = the profile on `c2` only.
- `tests/copilotHandover.test.ts`: `continueOnAccount(id, <profile on c2>)` returns a new summary on `c2` with `continuedFromId` = the source, no `copilotSessionId`, `started: false`, the source's model, effort and Copilot mode; the source is Done with `Continued on <c2 label> as a new session.`; the new session's notice starts `Continued from “` and contains `(2 messages, `; no file under `c2`'s Copilot home was created by the handover (`readdir` recursive before and after is equal).
- `tests/copilotHandover.test.ts`: the first `send(newId, 'go on')` creates a session on `c2` and its recorded send object has `displayPrompt: 'go on'` and a `prompt` that starts with `<claunes-handover>`, contains the source's user text and ends with `\n\ngo on`; the window event is a `user_message` with text `go on`; a second send's object has `prompt: 'next'` and no `displayPrompt`.
- `tests/copilotHandover.test.ts`: when the first `createSession` throws, the next send carries the block again (no `copilotSessionId` was stored).
- `tests/copilotHandover.test.ts`: after the source's `events.jsonl` is moved away (and no archive copy) before the first send, the send goes out with `prompt: 'go on'` and the notice `The earlier conversation could not be read (` is shown.
- `tests/copilotHandover.test.ts`: `continueOnAccount` to a profile on a Claude account rejects `A Copilot session can only continue on another Copilot account.` and the source is not Done; to a profile on the same `c1` account rejects the Claude same-account text; to a logged-out Copilot account rejects `<label> is not logged in. Log in to it first.`
- `tests/copilotHandover.test.ts`: without the `events.jsonl` and without an archive copy, `handoverPreview` gives the transcript-gone blocked reason and `continueOnAccount` rejects with it; a session without `copilotSessionId` (started) gives `This Copilot conversation has no Copilot session to continue.`
- `tests/copilotHandover.test.ts`: a Copilot chat: `handoverPreview` gives `accountTargets: ['c2']`, `targets: []`; `continueChatOnAccount(id, 'c2')` returns a chat on `c2`.
- `tests/copilotSessionGuards.test.ts`: the B9.5 test is replaced by "a Copilot session's preview lists Copilot targets" (as above, short); the Copilot-target test of a Claude source now expects `A Copilot account can only take over a Copilot session.`
- `tests/copilotRunner.test.ts` is NOT edited; a new case in `tests/copilotHandover.test.ts` checks `runner.send('p', [], 'd')` passes `displayPrompt: 'd'` and `runner.send('p', [])` passes no `displayPrompt` key.
- `tests/copilotHandoverText.test.ts`: `historyEvents` (74b) of a `user.message` whose `content` is a wrapped block gives the user text only; `CopilotEventsParser` (80a) of the same line indexes only the user text.
- `tests/probeCopilotHandover.test.ts`: `HANDOVER_CHECK_IDS` is the three ids; the probe's `--live-handover` with `--live-sessions` exits 2 with the usage line (spawned against the built probe, as `tests/probeCopilotSessions.test.ts` does, or the pure argument helper it uses).

**Mutation** (84a): in `send`, carry the block whenever `continuedFromId` is set (drop the `!copilotSessionId` condition). The test "a second send's object has `prompt: 'next'` and no `displayPrompt`" must fail.

84b:
- `tests/copilotHandoverView.test.ts`: `copilotSizeLine(2048, false)` is `The conversation (2.0 KB on disk) goes to the Copilot account you pick as text with your first message there, in a new session. Copilot cannot move a session between accounts. This session stays as it is and is marked Done.`; `copilotSizeLine(null, true)` is the chat text without a size part.
- `tests/copilotHandoverView.test.ts`: `dialogTexts(true, false)` gives `noTargets` `No other Copilot account is logged in. Log in to another Copilot account first.`, the B6.2 archive line and warning, `busy` `Starting…`; `dialogTexts(false, false)` gives today's `No other account is logged in. Log in to another account first.`, `The account no longer has the transcript; the archive copy is used.`, today's warning and `Copying…` (the dialog renders through `useEffect` and `api`, so its texts are tested through this function).
- `tests/copilotHandoverView.test.ts`: `handoverShown(summary, account)` (the `showHandover` rule, moved into `handover/model.ts` and used by `SessionView`): true for a Claunes Copilot session, false for a Codex one, true for Claude, false for an `external` session.

**Mutation** (84b): `copilotSizeLine` returns `sizeLine(...)`. The first test must fail.

## Smoke

84a and 84b, one run: `scripts/smoke.sh` with `CLAUNES_HOME=$(mktemp -d)` on the launch command, `--user-data-dir` in scratch,
`CLAUNES_TEST_COPY=1`, `CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_COPILOT=1 SMOKE_KEEP=1`. Two accounts `Test-Copilot-A` and
`Test-Copilot-B`, logged in through the fake, with profiles `Test-Copilot-A-Profile` and `Test-Copilot-B-Profile`. Setup (test scaffolding,
only inside the scratch home, as the 80 smoke does): write, as Copilot would,
`<CLAUNES_HOME>/accounts/<Test-Copilot-A id>/copilot/session-state/11111111-2222-4333-8444-555555555555/events.jsonl` with a `session.start`
(scratch cwd), a `user.message` `find the PELICAN`, an `assistant.message` `PELICAN found`. Restart with `SMOKE_RESTART=<pid>` after the setup.

1. Archive: Resume the `PELICAN` session on `Test-Copilot-A-Profile` (80b), send `hello`: the reply is `Fake Copilot reply to: hello`.
2. Continue on another account…: the dialog shows the Copilot first line with a size, lists `Test-Copilot-B-Profile` only, the warning text; pick it.
3. The new session on Test-Copilot-B shows `Continued from “…” on Test-Copilot-A. Copilot cannot move a session between accounts, …`; the old one
   is Done with `Continued on Test-Copilot-B →`.
4. Send `go on`: the window shows `go on` as your message; the reply starts `Fake Copilot reply with the earlier conversation (` and ends `to: go on`.
5. `find <CLAUNES_HOME>/accounts/<Test-Copilot-B id>/copilot -type f` shows nothing written by Claunes (the fake writes no Copilot files; the
   fake's turns are in `<CLAUNES_HOME>/fake-copilot/`).
6. A Claude `Test-*` session's dialog lists no Copilot profile; a Codex session has no button.
No real account, `~/.copilot`, `~/.claude`, keychain, `/Applications` or the running app.

### Manual steps for waldo (M1, after 84b lands, in the next release)

waldo has one GitHub account with Copilot (decision 715). With it he can test:
1. The probe: `node out/probe/copilot.cjs --live-handover /tmp/claunes-probe-84` from a normal Terminal (not a Claunes tab); about 3 premium
   requests; send the output file. H-1 settles `displayPrompt`, H-2 the 120,000-character prompt, H-3 the `events.jsonl` line shape.
2. In the app with his one Copilot account: a Copilot session's "Continue on another account…" opens the dialog with
   `No other Copilot account is logged in. Log in to another Copilot account first.`; a Claude session's dialog lists no Copilot profile.
3. Optional, [not verified] that GitHub keeps both logins valid: add a second Claunes Copilot account `Test-Copilot-2` and sign it in with the
   SAME GitHub login (its own Copilot home), continue a short Copilot session on it, ask "what did I ask before?" and check the answer knows;
   then Check now on the first account to see it is still logged in. This exercises the whole path on two Copilot homes.
The path between two DIFFERENT GitHub accounts (other plan, other models) is not testable by waldo yet; it stays open until he has a second
GitHub account with Copilot.

## Files

- 84a owns `src/main/handover/copilot.ts`, `scripts/probe-copilot-handover.ts`, `tests/copilotHandover.test.ts`,
  `tests/copilotHandoverText.test.ts`, `tests/probeCopilotHandover.test.ts`. Edits: `targets.ts` (B1), `manager.ts` (B2, B3, B4.1, the
  `newContinuation` extraction, remove `COPILOT_NO_HANDOVER`, retext `COPILOT_NO_TARGET`), `runner.ts` (B4.5), `copilot/history.ts` (B5, one
  call), `archive/copilotReplay.ts` (B2.3), `archive/index/copilotEvents.ts` (B5, one call), `devFakeCopilot.ts` (B7.1),
  `scripts/probe-copilot.ts` (B8.1), `tests/copilotSessionGuards.test.ts`, `tests/handoverTargets.test.ts`, `tests/fakes/fakeCopilotSessions.ts`
  (B7.2), `docs/COPILOT-ROADMAP.md` (row 8 state, after landing).
- 84b owns `tests/copilotHandoverView.test.ts`. Edits: `handover/model.ts`, `handover/HandoverDialog.tsx`, `overview/SessionView.tsx`.
- Shared one-liners: `docs/slices/STATUS.md`, `docs/slices/README.md`, `docs/COPILOT-FACTS.md` (H-1 to H-3 results, after M1). No change to
  `src/shared/contracts.ts`.

## Done when

Each part: Red, Green, its mutation, smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed. M1 by waldo after 84b, not blocking.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
      (Answers are the spec session's recommendations under waldo's standing instruction; he may overrule any before release.)
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
      (`displayPrompt` in the timeline and a 120,000-character prompt are [inferred]/[not verified]: the code does not depend on them
      (B5 fallback; a refused prompt ends the turn with the runtime's error and the source stays), and H-1 to H-3 confirm them in M1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
