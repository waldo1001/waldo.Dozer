---
slice: 34
title: Subagent conversation view
parts: 34a, 34b
depends: 29
owns.34a: src/main/sessions/subagentHistory.ts, scripts/probe-subagent-text.ts, tests/sessionsSubagentHistory.test.ts
edits.34a: src/main/sessions/history.ts, src/main/archive/replay.ts, src/main/sessions/manager.ts, docs/SDK-FACTS.md
owns.34b: tests/sessionsForwardText.test.ts
edits.34b: src/main/sessions/manager.ts, src/main/sessions/devFakeSdk.ts, docs/SDK-FACTS.md
---
# Slice 34: Subagent conversation view

**Released by waldo 2026-11-06, every P as recommended (decisions 171-182).** P1-P12 are 171-182 in order. Before each part starts, re-run the "Verified against the code" list if the code moved.

Next. Depends on: 29. Two parts, in order: **34a** restore after a restart and the probe script, **34b** live text and thinking, which starts only after waldo has run the probe (P9).
Decisions: 56, 62, 63, 69, 79, 90, 101 (its P4, P5 and P6; this slice supersedes P6 for sessions), 109, 171-182. Owns: see the frontmatter.

## Goal

A subagent's whole conversation, its text, thinking and tool steps, can be read inside its `Agent` tool card, while it runs and after a restart. Today the card only shows its tool steps live and nothing nested after a restart.

**Out of scope, by name:**

- a panel tab or a separate view for a subagent (P1);
- nesting in the Archive browser and a space's history replay (P3);
- subagent turns when the main history came from the archive copy (P10);
- `agentProgressSummaries` (P6);
- hiding the repeat between a subagent's last text and the card's Result (P8);
- opening a card by itself (P5);
- `<id>/tool-results/` files and search over subagent turns (decision 56);
- typing into a running subagent.

Slice 17c's task rows reach these cards through its own jump; this slice adds nothing for that and does not depend on 17.

## Verified against the code (2026-11-06, commit `1a72d69`, SDK 0.3.318)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| `forwardSubagentText` forwards "subagent text and thinking blocks as assistant/user messages with `parent_tool_use_id` set"; by default only tool blocks | `sdk.d.ts:1941-1946` | 34b sets it. Streaming and volume are not recorded, so the probe comes first (P9) |
| It travels in the initialize request, not on the command line | `grep -o '.\{60\}forwardSubagentText.\{80\}' sdk.mjs` (`initConfig`) | Decision 80 is not touched; `argvExposure` stays as it is |
| It is set nowhere today; the session options are built in one place | `grep -rn forwardSubagentText src`: no hits; `src/main/sessions/manager.ts:663-667` | One line in 34b. Title generation has its own options and stays without it |
| `translate` keeps `parent_tool_use_id` on text and thinking deltas, assistant messages and tool results, and keys streams by parent | `src/main/sessions/translate.ts:27,44,56-57,73,88` | No translate change |
| A `user` frame yields only `tool_result` events | `src/main/sessions/translate.ts:76-90` | A forwarded subagent prompt adds nothing to the top level |
| The reducer nests by `parentToolUseId` at any depth; an unknown parent falls back to the **top level** | `src/renderer/src/chat/model.ts:58-61` | Restore must load only subagents whose card is already in the log, parents first, or their turns land in the main chat |
| `AssistantMessage` renders text, thinking and tools under "Subagent activity"; `ToolCard` is closed by default and shows `n steps` | `chat/AssistantMessage.tsx:21-34`; `chat/ToolCard.tsx:41,52` | No renderer change (P1, P5). `steps` counts assistant items, so it also counts messages that hold only text |
| The other readers ignore subagent messages | `manager.ts:827`; `overview/titles.ts:106` | Handover and titles do not change |
| Replay and history drop every `isSidechain` line | `src/main/archive/replay.ts:77`; `src/main/sessions/history.ts:59` | `linesToEvents` gets an option; the default stays, so the Archive and the export do not change (P3) |
| A subagent line is a normal `user` or `assistant` line with `isSidechain: true`, `agentId`, `message`, `uuid`, `timestamp`; other line types exist (`attachment`, `api-request*`) | Key-only read of the running account's transcripts, 2026-11-06, 14 subagents | `CONVERSATION` (`replay.ts:27`) already filters the others |
| `agent-<id>.meta.json` lies beside each transcript and holds `toolUseId`, `spawnDepth`, `agentType`, `description`, `finished` | Same read: 14 of 14 with `toolUseId`, each found in its main transcript | The main link (R3). No `spawnDepth` above 1 was seen, so depth 2 is checked by the probe |
| The main transcript's tool result line carries `toolUseResult.agentId` beside `tool_use_id` | Same read: 14 of 14 agent ids found in the main file | The fallback link (P4) |
| Sizes there: largest subagent 237 lines, 1.4 MB; largest session 2.8 MB and 4 subagents, including request data that is not shown | Same read | P7's limits are far above what is seen |
| The history is loaded once per `LiveSession`, on first open, and its events go in front of `live.events` | `src/main/sessions/manager.ts:1027-1036,1056-1072` | Restored subagent events use the same path; nothing is emitted |
| `loadSessionHistory` reads the account's transcript, then the archive copy | `src/main/sessions/history.ts:82-108` | Subagents only on the account branch (P10) |
| `findTranscript` returns `<configDir>/projects/<slug>/<id>.jsonl` | `src/main/archive/sessionEnd.ts:69-76` | The folders are `<dirname>/<id>/subagents` |
| A continuation's copy holds `<source id>/subagents`, byte-identical | `docs/SDK-FACTS.md`, P-B; `src/main/handover/source.ts:62-67` | P11 looks there too. If a fork rewrote tool ids, nothing would match and the cards stay flat: harmless, and the probe does not need to cover it |
| A started session's subject has no source id; an unstarted continuation's subject **is** the source | `src/main/sessions/manager.ts:1033,1036` | `HistorySubject` gains one optional field, set only at line 1036 |
| Probes bundle with rolldown into `out/probe/` and refuse real dirs | `scripts/probe-usage.ts:1-34` | The probe copies this pattern |
| The fake SDK records `options`; the dev fake records a description of them | `tests/fakes/fakeSdk.ts:13,22`; `src/main/sessions/devFakeSdk.ts:127` | 34b's test reads `run.options.forwardSubagentText` |

## Behaviour

### 34a: restore (`src/main/sessions/subagentHistory.ts`)

- **R1 When.** Only inside `loadSessionHistory`, on its account branch, after `readHistory` answers `loaded`. Not for `from: 'archive'` (P10). Read-only: nothing is written, moved or linked (decisions 62, 63, 69).
- **R2 Folders.** `[<dirname(main)>/<subject.id>/subagents, <dirname(main)>/<subject.continuedFromId>/subagents]`, the second only when `continuedFromId` is set (P11). A missing folder is no error. Files: regular files named `agent-<agentId>.jsonl` (`lstat`; symlinks are skipped). The same `agentId` in both folders: the first folder wins.
- **R3 Link.** A subagent's card id is `toolUseId` of `agent-<agentId>.meta.json` when that file parses and the value is a non-empty string; else `links.get(agentId)` (P4). Only that field of the meta file is read. Nothing else from it is used or logged.
- **R4 Links.** `agentLinks(lines)`, pure: for each `user` line whose `toolUseResult` is an object with a string `agentId` and whose content has a `tool_result` block: `agentId → tool_use_id`. It runs over the main history's kept lines and over each loaded subagent's lines.
- **R5 Order (fixpoint).** `known` = every `tool_use` id in the main events. Repeat until a pass loads nothing: for each unloaded subagent, newest file `mtime` first, then `agentId`, whose link is in `known`: read it, append its events, add its `tool_use` ids to `known` and its links to `links`. A subagent whose link never gets into `known` is not shown and not counted: its card is not in the log (older than the 2,000 lines of decision 101, or a housekeeping agent with no card). Parents therefore always come before children, and the reducer's top-level fallback is never reached.
- **R6 Events.** `linesToEvents(lines, { subagentOf: link, maxToolOutput: SUBAGENT_MAX_TOOL_OUTPUT, maxEvents: Infinity })`. New `ReplayOptions.subagentOf?: string`: when set, `isSidechain` lines are kept (`isMeta` lines stay dropped), user text is **not** turned into `user_message`, since the prompt is already the card's Input, and every `assistant_message` and `tool_result` gets `parentToolUseId: subagentOf`. Unset, the function behaves exactly as today.
- **R7 Limits (P7).** Constants in `subagentHistory.ts`: `SUBAGENT_MAX_AGENTS = 50`, `SUBAGENT_MAX_LINES = 2_000`, `SUBAGENT_MAX_CHARS = 16 * 1024 * 1024`, `SUBAGENT_MAX_TOOL_OUTPUT = HISTORY_MAX_TOOL_OUTPUT`, `SUBAGENT_DEADLINE_MS = 10_000`.
  - Only the 50 newest files by `mtime` are considered; each file beyond that counts in `shortened`.
  - One file keeps its latest 2,000 conversation lines; a file cut this way counts in `shortened` once.
  - Characters are summed over kept raw lines of all subagents. A file that would pass the 16 Mi total is not loaded and counts in `shortened`; later, smaller files can still load.
  - The deadline covers the whole load and is its own, on top of the main history's. When it passes: stop, keep what is loaded, `failed: true`.
- **R8 Errors (P12).** A read error on a folder or a transcript, or the deadline, sets `failed: true` and the load goes on with the next file. A partial or unparsable line is skipped as in `readHistory`, and is not a failure. A bad meta file is not a failure: R3 falls back. `loadSubagents` never throws, and a failure never touches the main history.
- **R9 What the log shows, `historyEvents`.** Order: the existing dropped-lines notice, then the failure notice if `failed`, then the shortened notice if `shortened > 0`, then the main events, then the subagent events, then the existing closing notice. All of it is in `fromHistory` and nothing is emitted, as today.
  - Failure, level `info`: `Some subagent turns could not be read, so those cards show only their result.`
  - Shortened, level `info`: `1 subagent is left out or shortened here: over the limit for one session.` or `<n> subagents are left out or shortened here: over the limit for one session.` with `<n>` through `toLocaleString('en-US')`.
- **R10 Log.** `fillHistory` logs `log('warn', 'sessions', 'subagent history failed', { sessionId, reason })` when `subagents.failed`. `reason` is the first error's message or `it took longer than 10 seconds`. Never transcript content.
- **R11 What follows without code.** Step counts, slice 17c's jump to a nested card, and slice 17b's chat-path grants (decision 154: what the chat shows can be opened) include restored subagent turns, because they read the same log. 17c's rule T9 still covers archive-loaded sessions.

### 34a: the probe (`scripts/probe-subagent-text.ts`)

Built and run like `scripts/probe-usage.ts`, with its overlap refusal copied: before any SDK call it refuses when `<configDir>` or `<work>` is, is inside or contains `~/.claude`, `~/.claunes` or `~/.clauth`.

```sh
node_modules/.bin/rolldown scripts/probe-subagent-text.ts --platform node --format esm --external @anthropic-ai/claude-agent-sdk --file out/probe/subagent-text.mjs
node out/probe/subagent-text.mjs <configDir> <work> [model]      # model `haiku` by default
```

Needs one logged-in `Test-*` account in a scratch `CLAUNES_HOME`. Run by waldo, never by a session. Options: `includePartialMessages: true`, `forwardSubagentText: true`, `settingSources: []`, env from `buildSessionEnv`; never `agentProgressSummaries`. `canUseTool` allows `Agent` and a `Bash` command starting with `echo `, denies the rest. `options.agents` defines `outer` (`tools: ['Agent']`) and `inner` (`tools: ['Bash']`), both `model: 'haiku'`.

Turns, one session: (1) "Use the Agent tool with subagent `inner`. It must run `echo hi` with Bash, then reply with one sentence." (2) "Use the Agent tool with subagent `outer`. It must use the Agent tool with subagent `inner`, which replies with one sentence."

Output, stdout only, structure and counts, never text: per frame with a non-null `parent_tool_use_id`: its position, `type`, `event.type` for `stream_event`, block types, text length, `message.id`, `parent_tool_use_id`. Every `Agent` `tool_use` id. Per turn: the frame count and total text characters. After the last result, with `fs`: per file under `<configDir>/projects/*/<sessionId>/subagents/`: the name, `toolUseId` and `spawnDepth` of its meta file, and whether the main or a sibling transcript has a `toolUseResult.agentId` for it. Print the `CLI` version from `system/init`.

| Question | Answer | What it changes | Stop and report to waldo? |
|---|---|---|---|
| (a) Do subagent frames with `text` blocks arrive with `parent_tool_use_id` set to the `Agent` id? | Yes | 34b as written | No |
| | No | The option does nothing here; do not set it | **Yes** |
| (b) Do `thinking` blocks arrive? | Either | Rows show what arrives | No |
| (c) Do `stream_event` deltas arrive for subagents? | Yes or no | Either works: `translate` keys by parent. Recorded | No |
| (d) Do frames with `type: 'user'` carry anything but `tool_result` blocks? | Either | `translate` ignores the rest, so no effect | Only if a text block should clearly be shown |
| (e) Depth 2: is the inner frame's `parent_tool_use_id` the inner `Agent` id, inside `outer`? | Yes | Nesting as written | No |
| | No | The reducer would misplace them | **Yes** |
| (f) Volume: over 5,000 frames, or over 1 Mi text characters, in one of these small turns | Yes | The reducer re-runs over the log per event (`ChatPane.tsx:46`), so live text could lag the window | **Yes** |
| (g) Depth 2 on disk: does an inner subagent's file lie in the same `subagents/` folder, with `spawnDepth: 2` and `toolUseId` the inner `Agent` id? | Yes | R5 as written | No |
| | No | Nested restore does not reach them; 34a's top level still works | **Yes**, for a follow-up |
| (h) Does a foreground subagent have `toolUseResult.agentId` in the main transcript? | Either | Recorded; the fallback then works or only misses | No |

The answers go to `docs/SDK-FACTS.md` under "Observed in slice 34", with the CLI version. 34a also records the transcript facts from the table above there, marked as read on 2026-11-06.

### 34b: live text and thinking

- **Gate (P9).** 34b does not start its Red tests until `docs/SDK-FACTS.md` holds "Observed in slice 34" with answers (a) to (h); otherwise it stops as `blocked (probe manual)` (decision 109). A stop condition above stops it too.
- **L1.** `forwardSubagentText: true` in the session options, `src/main/sessions/manager.ts:667`, beside `includePartialMessages`. Set for every session start, resume and continuation; no setting, no UI. The title call and probes of other slices stay without it.
- **L2.** No change in `translate`, the reducer or the renderer: the text lands in the existing "Subagent activity" block (P1). Cards stay collapsed (P5); the step count grows. The Result and the last text may repeat in an open card (P8).
- **L3.** The dev fake gets a script for a prompt containing `subagent text`: an assistant `Agent` tool_use `t-text`; then, with `parent_tool_use_id: 't-text'`, `text_delta` stream events with `Working on it`, an assistant message with a thinking and a text block, a `Bash` tool_use with its tool_result; then the `tool_result` of `t-text` and the end of the turn.

## Interfaces

```ts
// src/main/archive/replay.ts, ReplayOptions, add
/** Keep sidechain lines, drop user text, and tag events with this parent tool id (slice 34). */
subagentOf?: string

// src/main/sessions/history.ts
export type HistorySubject = Pick<SessionSummary, 'id' | 'projectPath'> & { accountId: string | null | undefined; continuedFromId?: string | null }
export type HistoryLoad =
  | { kind: 'loaded'; events: ChatEvent[]; from: 'account' | 'archive'; dropped: number; subagents?: SubagentLoad }
  | { kind: 'missing' }
  | { kind: 'failed'; reason: string }
export interface ReadHistoryOptions { /* as is, plus */ onKept?: (lines: readonly string[]) => void }   // called once with the kept raw lines

// src/main/sessions/subagentHistory.ts
export interface SubagentLoad { events: ChatEvent[]; shortened: number; failed: boolean; reason: string | null }
export function agentLinks(lines: Iterable<string>): Map<string, string>
export async function loadSubagents(args: {
  folders: string[]
  mainEvents: ChatEvent[]
  mainLinks: Map<string, string>
  options?: { maxAgents?: number; maxLines?: number; maxChars?: number; deadlineMs?: number; now?: () => number }
}): Promise<SubagentLoad>
```

`src/main/sessions/manager.ts:1036` adds `continuedFromId: stored.continuedFromId` to the subject. No IPC and no `contracts.ts` change.

## Decisions

Numbered decisions followed: 56 (search covers top-level transcripts only), 62, 63, 69 (nothing written in a config dir), 79, 90 and P-B (the copied folder), 101 (P4, P5; **P6 is superseded for sessions by this slice**, and still holds for replay), 109.

| Id | waldo's answer, 2026-11-06, each as recommended | Why |
|---|---|---|
| P1 | The conversation shows inside the `Agent` tool card, in the existing nested block. Not a panel tab, not a separate view. | Same renderer, and slice 17c's rows already jump there. Cost: deep nesting gets narrow. |
| P2 | Restored subagent turns load with the session's history, into the same log. Not on opening a card, and not live only. | Step counts, the jump and grants work at once, with no new IPC. Cost: more to read at first open and more in memory. |
| P3 | Restored turns only in the session view. Archive browser and history replay stay as they are. | No `.gz` reading of subagent files; a follow-up can add it. Imported history stays flat. |
| P4 | A missing meta file falls back to `toolUseResult.agentId` in the main or a loaded subagent transcript. No match: that subagent is not shown. | Older sessions still nest, for about 20 lines. |
| P5 | Cards stay collapsed while a subagent runs; the step count climbs. | The main chat stays readable with parallel subagents. |
| P6 | `agentProgressSummaries` stays off. | No extra model calls. One option to add later. |
| P7 | A separate budget per session: 16 Mi characters, 50 subagents, 2,000 lines each, tool output cut at 50,000 characters, its own 10 s. Over the limit: newest kept, and one notice says how many. | Busy subagents must not push the main conversation out, and a slow load must not cost the main history. |
| P8 | The subagent's last text and the card's Result both stay. | No matching logic that could hide the wrong text. |
| P9 | 34a runs without waldo. 34b stops as `blocked (probe manual)` until waldo has run the probe. | Streaming and volume are not recorded, and nothing unmeasured reaches his real sessions. |
| P10 | Subagents load only when the main history came from the account. An archive-loaded history stays flat, with no extra notice. | The existing "read from its archive copy" line already says the source. |
| P11 | A continuation also looks in `<continuedFromId>/subagents` in the same account. | A session moved mid-work keeps its detail, and a started continuation does not look poorer than an unstarted one. |
| P12 | A read failure shows one info notice per session, with the reason in the log. | A flat card otherwise looks like a subagent that did nothing. |

## Tests (Red first)

**34a, `tests/sessionsSubagentHistory.test.ts`, on a temp dir with fixture transcripts, no SDK:**

- "options off": `linesToEvents` of a sidechain assistant line and a user line, no option → no events (the Archive and export do not change).
- "subagentOf": same lines with `subagentOf: 't1'` → one `assistant_message` and one `tool_result`, both `parentToolUseId: 't1'`; no `user_message`.
- "meta dropped": `isMeta: true` with `subagentOf` → no event.
- "agentLinks": a user line with `toolUseResult.agentId: 'a1'` and a `tool_result` for `t1` → `a1 → t1`; `toolUseResult` a string → no entry.
- "links by meta": main with tool `t1`, `agent-a1.jsonl` and its meta `toolUseId: 't1'` → events tagged `t1`, `failed: false`.
- "falls back": no meta file, `mainLinks` has `a1 → t1` → events tagged `t1` (P4).
- "bad meta falls back": meta holds `{nope`, `mainLinks` has it → events tagged `t1`, `failed: false`.
- "no link not shown": a file with neither → no events, `shortened: 0`, `failed: false`.
- "card not in log": meta `toolUseId: 't9'`, not in main → no events, `shortened: 0`.
- "parents first": `a2` (card `t2`, the newer file) and `a1` (card `t1`, holds tool_use `t2`) → `a1`'s events come before `a2`'s; `a2` tagged `t2`.
- "reducer nests": `reduceEvents` of main, `a1`, `a2` from the case above → top-level items hold only the main message; `t2`'s assistant is inside `t1`'s children (mutation target).
- "second folder": `continuedFromId` folder holds `a1`, first folder does not → loaded; both hold `a1` with different text → the first folder's.
- "symlink skipped": `agent-a1.jsonl` is a symlink → not read.
- "agent cap": three files, `maxAgents: 2` → the two newest, `shortened: 1`.
- "line cap": a file of three lines, `maxLines: 2` → the latest two, `shortened: 1`.
- "char cap": two files, `maxChars` fits one → the newest, `shortened: 1`; a smaller third still loads.
- "deadline": an injected `now` past 10,000 ms after the first file → `failed: true`, `reason` is `it took longer than 10 seconds`, first file's events kept.
- "read error": a `subagents` path that is a file → `failed: false`, no events; an unreadable transcript (`chmod 000`) → `failed: true`, other files still loaded.
- "never writes": hash every file under the fixture before and after `loadSessionHistory` → equal, and no new file.
- "account only": `loadSessionHistory` with `from: 'archive'` → `subagents` undefined (P10).
- "main safe": `loadSubagents` failing → `load.kind === 'loaded'`, main events unchanged.
- "notice order": `historyEvents` with `failed: true`, `shortened: 2`, `dropped: 1` → dropped notice, failure notice literal, `2 subagents are left out or shortened here: over the limit for one session.`, main events, subagent events, closing notice.
- "one subagent": `shortened: 1` → `1 subagent is left out or shortened here: over the limit for one session.`
- "no subagents": `subagents` undefined → `historyEvents` output is what it is today.
- "manager subject": with a fake `loadHistory`, a stored started session with `continuedFromId: 's0'` → the subject has `continuedFromId: 's0'`; a stored one without → absent or null.

**Named mutation for 34a:** in `loadSubagents`, drop the `known` check of R5, so every linked subagent loads in `mtime` order: "reducer nests" must fail.

**34b, `tests/sessionsForwardText.test.ts`, fake SDK:**

- "option set": start a session; `run.options.forwardSubagentText === true` and `includePartialMessages === true`.
- "resume keeps it": resume a stored session → still `true`.
- "not on the command line": `argvExposure(run.options)` contains no `forward` string.
- "live nests": the fake pushes an `Agent` tool_use `t1` and an assistant with a text block and `parent_tool_use_id: 't1'` → `reduceEvents(manager.events(id))`: `t1`'s children hold that text, and the top level does not.
- "deltas replaced": a subagent's `text_delta` then its final message, same id and parent → the log holds no delta for it, as at `manager.ts:963`.
- "title ignores it": a subagent's text after the main reply does not become the title source (`manager.ts:827`).
- "prompt not shown": a `user` frame with a text block and `parent_tool_use_id` → no `user_message`.

**Named mutation for 34b:** remove `forwardSubagentText: true` from the options: "option set" must fail.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (`CLAUNES_AGENTS_APP`). When a copy of this repo runs, build a copy first: `scripts/build-app-copy.sh --adhoc`, then `SMOKE_APP=<the bundle it prints>`. The fixture transcripts are written by this script into the scratch `Test-A` account dir, standing in for what `claude` would write; the app writes nothing there.

**34a:**

```sh
export CLAUNES_HOME=$(mktemp -d); mkdir -p "$CLAUNES_HOME/x"
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333            # "app left running, pid <PID1>"
E() { node scripts/eval-window.mjs 9333 "$1"; }
A=$(E "window.claunes.accounts.create({label:'Test-A'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-P', color:'#336699', icon:'A', accountId: '$A'}).then(p => p.id)" | tr -d '"')
S=$(E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/x'}).then(s => s.id)" | tr -d '"')
E "window.claunes.sessions.send('$S', 'hello')"; sleep 3
kill <PID1>; sleep 2                                                # only our own pid
SLUG=$(echo "$CLAUNES_HOME/x" | sed 's#[/.]#-#g'); D="$CLAUNES_HOME/accounts/$A/claude/projects/$SLUG"; mkdir -p "$D/$S/subagents"
```

Write into `$D/$S.jsonl` a user line and an assistant line with a `tool_use` of `Agent`, id `t1`, `isSidechain: false`. Write into `$D/$S/subagents/agent-a1.jsonl` a sidechain user line with text `Prompt not shown`, and a sidechain assistant line with a text block `Smoke subagent text` and a `tool_use` `b1`. Write `agent-a1.meta.json` as `{"toolUseId":"t1"}`. Run `shasum` over those files, then:

```sh
CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9333            # second launch, same CLAUNES_HOME, pid <PID2>
E "window.claunes.sessions.events('$S').then(l => l.filter(e => e.parentToolUseId === 't1').map(e => e.type))"
#   ["assistant_message"]
E "window.claunes.sessions.events('$S').then(l => l.some(e => e.type === 'user_message' && e.text === 'Prompt not shown'))"
#   false
```

Open the session and click the `Agent` card's head: `.sv-chat` shows `1 step` on the card and, inside `.subagent`, `Smoke subagent text`. Before the click, `.subagent` is absent. Then `kill <PID2>`; the `shasum` values are unchanged.

**34b:** start a fake session, send `subagent text`. `.tool-steps` on the card reads a step count, and the top level has no `Working on it`. Open the card: `.subagent` shows `Working on it` and the final text, a thinking block and a `Bash` card. `kill` your own pid.

## Manual steps for waldo

- The probe, before 34b starts (P9): a logged-in `Test-*` account in a scratch `CLAUNES_HOME`, two small turns.
- After 34b: one real session with a subagent, to see the text arrive and the window stay responsive; after a restart, the same card still nests.

## Files

**34a owns:** `src/main/sessions/subagentHistory.ts`, `scripts/probe-subagent-text.ts`, `tests/sessionsSubagentHistory.test.ts`.

**34b owns:** `tests/sessionsForwardText.test.ts`.

**Allowed edits elsewhere, one concern each:**

- 34a: `src/main/archive/replay.ts` (`subagentOf`, R6); `src/main/sessions/history.ts` (`onKept`, the `subagents` field, the call after `readHistory`, the two notices in `historyEvents`, `continuedFromId`); `src/main/sessions/manager.ts` (the subject at line 1036, the log line in `fillHistory`); `docs/SDK-FACTS.md`.
- 34b: `src/main/sessions/manager.ts` (one option line); `src/main/sessions/devFakeSdk.ts` (the `subagent text` script); `docs/SDK-FACTS.md`.

No renderer file changes. Slices 17b and 17c and 32 edit some of the same files, so `slice-queue next` keeps them from running beside it.

## Done when

README rules per part, `STATUS.md` rows 34a and 34b, the review by `claunes-reviewer`, then land. 34a's final report names the manual probe. 34b stops as `blocked (probe manual)` while `docs/SDK-FACTS.md` lacks the answers (P9), and its final report lists the manual step after it.

## Sonnet-codeable checklist

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1 (the probe gates 34b; 34a's transcript facts are in the table and recorded by 34a).
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
