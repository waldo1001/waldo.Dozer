---
slice: 221
title: Operator UI fixes on Codex, Copilot and Remote
depends: 214, 215
owns.221: src/renderer/src/chat/agentName.ts, src/renderer/src/chat/dozerToolCard.ts, tests/chatDozerToolCard.test.ts, tests/remoteSectionOperators.test.ts, tests/schedulesScreenModels.test.ts
edits.221: src/renderer/src/chat/PermissionCard.tsx, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/overview/SessionView.tsx, src/renderer/src/brain/BrainChat.tsx, src/renderer/src/remote/remoteSectionModel.ts, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/schedules/ScheduleScreen.tsx, docs/user/remote.md, CHANGELOG.md
---

# Slice 221: Operator UI fixes on Codex, Copilot and Remote

`queued`. Depends on: 214, 215 (both done). Runs in parallel with slice 222 (the Copilot replay fix, split from this spec, P9); no file in common: 221 also writes 222's changelog line (P9). Decisions: 1491, 1496, 1726, 2309-2311, 2446, 2463, 2464; P1-P9 below. Owns: see the frontmatter.

## Goal

Three small fixes in the window that reviewers found after the Operators slices (209-215); the fourth finding, the Copilot replay, is slice 222. Afterwards: (1) the permission card of Dozer's own tools says
what the tool does and names the agent of the session (Claude, Codex or Copilot) instead of "Claude wants to use mcp__dozer-links__schedule_prompt";
(2) a conversation of another
Mac's operator is listed once, under that operator, not again in the Remote section; (3) the model menu of a schedule's screen shows the same labels
as the other model menus (`Opus (latest, now 5.6)`, `Opus 5.5 (fixed)`, Copilot's cost word) and no Default entry on a Local model profile once a model is set.

Out of scope: the Codex and Copilot cards of their own approval kinds (`codexCardView.ts`, `copilotCardView.ts`), the cards of other MCP tools (they keep the
generic title with the provider name), the Copilot replay (slice 222), the tool-call cards in the transcript (`toolCardHead.ts`),
any change in main to which tools ask.

## Verified against the code (2026-12-23, origin/main ce35919)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every permission whose tool is not AskUserQuestion, ExitPlanMode, a Codex or a Copilot approval kind renders `PermissionCard` | `src/renderer/src/chat/MessageList.tsx:66-78` | Dozer's own tools on every provider land in `PermissionCard`; the fix lives there. |
| `PermissionCard`'s open title is `Claude wants to use <strong>{toolName}</strong>`, except the Claude send tool: `Claude wants to send a message to "<title>"` | `src/renderer/src/chat/PermissionCard.tsx:40`, `:66-74` | Both say "Claude" on Codex and Copilot too. |
| The pre below the title shows `toolSummary`, which for `mcp__a__b` is `a: b` | `PermissionCard.tsx:51`, `:76`; `src/shared/toolSummary.ts:26-31` | A Dozer tool shows `dozer-operator: schedule_prompt` there. |
| The answered line is `<state> <toolName> <summary>` | `PermissionCard.tsx:53-62` | Shows the raw name twice. |
| The deny box placeholder is `Tell Claude why (optional)`, its aria-label `Note for Claude when denying` | `PermissionCard.tsx:112-113` | Names Claude on every provider. |
| The tools that ask through this card: `mcp__dozer-links__schedule_prompt`, `mcp__dozer-links__update_schedule` (schedules), `mcp__dozer-operator__schedule_prompt`, `__update_schedule`, `__start_in_space`, `__set_instructions`, `__add_space`, `__set_always_allow`, `mcp__dozer-assistant__schedule_prompt`, `__update_schedule`, `__start_session`, `mcp__dozer-links__send_to_session`, `mcp__dozer-links__start_session` | `src/main/schedules/tools.ts:14-15`, `:167`, `:218`; `src/main/operators/reach/actions.ts:17-22`, `:157`, `:221`, `:240`, `:260`, `:294`; `src/main/assistant/actions.ts:12-13`; `src/main/sessions/manager.ts:284`, `:287`, `:2141`; `src/main/sessionLinks/server.ts:13`; `PermissionCard.tsx:40` | The table of B1.2 has exactly these 13 names. |
| On Codex and Copilot an operator tool call runs the handler of the Claude server, cards included (same tool names) | `src/main/operators/providers/tools.ts:10-12`, `:118-135`; decision 2446 | The same 13 names reach `PermissionCard` in Codex and Copilot sessions. |
| `SessionView` already knows the agent: `providerName = copilot ? 'Copilot' : codex ? 'Codex' : 'Claude'` (Local model is `Claude`) | `src/renderer/src/overview/SessionView.tsx:92-95` | Passed to `ChatPane` as `agentName`. |
| `ChatPane` provides per-chat contexts (`OfflineContext`, `RunScriptContext`, ...) around `MessageList` | `src/renderer/src/chat/ChatPane.tsx:76-131`; `src/renderer/src/chat/offline.ts:1-10` | A new `AgentNameContext` follows the same pattern; no prop threading through `MessageList`. |
| `BrainChat` renders `ChatPane` with `codex={codex}` | `src/renderer/src/brain/BrainChat.tsx:34-44` | Passes `agentName={codex ? 'Codex' : 'Claude'}`. |
| The Remote section lists the leftovers of `mergeRemote` over all open groups; the pill counts them | `src/renderer/src/remote/RemoteSection.tsx:19-33`; `src/renderer/src/remote/remoteSectionModel.ts:19-21` | Operator conversations of a host are among them. |
| The Operators section lists a remote operator's conversations from the same open groups, by `operatorOfPath(group.operators, s.projectPath)` | `src/renderer/src/operators/remote/model.ts:17-29` | The same session shows twice. |
| `useRemoteOperators()` gives the hosts' operators, `[]` while the window shows a host; the list holds no removed operator | `src/renderer/src/operators/remote/useRemoteOperators.ts:7-27`; `src/main/remote/watch.ts:437`, `:607-613` | The filter uses it; attached, nothing is filtered (the Operators section is the host's then). |
| `mergeRemote` drops a group all of whose rows merged into spaces and that has no cut rows | `src/renderer/src/remote/spaceMatch.ts:45-70` | The new filter drops an emptied group by the same rule (P6). |
| `SpacesSection` also calls `mergeRemote` for the remote rows inside spaces | `src/renderer/src/spaces/SpacesSection.tsx:290` | Filtered there too, so an operator conversation shows only under the operator (P5). |
| `operatorOfPath(operators, path)` matches by the folder key, skipping removed operators | `src/shared/operators.ts:25-29` | Used by the filter. |
| ScheduleScreen's model menu: `Default`, then a raw `draft.model` when unknown, then `m.displayName` per row; the list is fetched as `list.models` only | `src/renderer/src/schedules/ScheduleScreen.tsx:79`, `:139-147`, `:223`, `:257-258` | `families` is thrown away, so no `(latest)`/`(fixed)` and no cost word. |
| `modelOptions(list, current, defaultHint, hideDefault)` and `selectedModelValue(list, current)` build the labels of slice 207 and the cost word | `src/renderer/src/chat/pickers/models.ts:25-33`, `:46-66` | Reused as is. |
| The session and profile menus hide Default on a Local model account (`hideDefault={localModel}`) and use provider default hints | `SessionView.tsx:97`, `:278-284`; `ModelPicker.tsx:14-22` | Same rule and hints on the schedule screen. |
| `ScheduleScreenView` gets `provider: 'claude' \| 'local' \| 'codex' \| 'copilot'` and `models: ModelChoice[]`; four tests render it with `models: []` | `ScheduleScreen.tsx:37`, `:45`, `:72`, `:281`; `tests/schedulesScreen.test.ts:30`, `tests/schedulesProviderScreen.test.ts:36`, `tests/reachSchedulesViews.test.ts:87`, `tests/schedulesCopyLink.test.ts` | `models` keeps its type; a new optional `modelFamilies` prop avoids editing those tests. |
| Decision 1491: the Remote section lists per host the same set as that host's own sidebar; there an operator's conversation shows only under the operator | `DECISIONS.md` 1491; slice 210 B4 (`src/main/spaces/buildSpaces.ts:52-53`, `:84`) | P5 amends 1491 for operator conversations. |
| Decision 2311: a stored full model id of a schedule is shown as fixed in the menu | `DECISIONS.md` 2311 | `modelOptions` already does that. |

## Behaviour

### B1 The permission card of Dozer's own tools 

1. `src/renderer/src/chat/agentName.ts`: `AgentNameContext = createContext<string>('Claude')` and `useAgentName(): string`. `ChatPane` gets the optional
   prop `agentName?: string` (default `'Claude'`) and wraps its content in `<AgentNameContext.Provider value={agentName}>`, next to `OfflineContext`.
   `SessionView` passes `agentName={providerName}`; `BrainChat` passes `agentName={codex ? 'Codex' : 'Claude'}`. Archive replay and fixtures pass nothing.
2. `src/renderer/src/chat/dozerToolCard.ts`: `dozerToolCard(toolName, input)` returns `{ action, answered }` for the 13 names below and `null` for any other.
   `action` follows "<agent> wants to "; `answered` is the answered line. `<title>` is `input.title` as a string, trimmed.

   | Tool names | action | answered |
   |---|---|---|
   | `mcp__dozer-links__schedule_prompt`, `mcp__dozer-operator__schedule_prompt`, `mcp__dozer-assistant__schedule_prompt` | `create a schedule` | `Create a schedule` |
   | `mcp__dozer-links__update_schedule`, `mcp__dozer-operator__update_schedule`, `mcp__dozer-assistant__update_schedule` | `change a schedule` | `Change a schedule` |
   | `mcp__dozer-operator__start_in_space`, `mcp__dozer-assistant__start_session` | `start a session in a space` | `Start a session in a space` |
   | `mcp__dozer-operator__set_instructions` | `replace its instructions` | `Replace the instructions` |
   | `mcp__dozer-operator__add_space` | `add a space` | `Add a space` |
   | `mcp__dozer-operator__set_always_allow` | `always allow a space` | `Always allow a space` |
   | `mcp__dozer-links__send_to_session` | `send a message to "<title>"` | `Send a message to "<title>"` |
   | `mcp__dozer-links__start_session` | `start a nested session "<title>"`; empty title: `start a nested session` | `Start a nested session "<title>"`; empty title: `Start a nested session` |

3. `PermissionCard`, open card, when `dozerToolCard` is not null: the title is the plain text `` `${agent} wants to ${action}` `` (no `<strong>`). Below it:
   the send tool keeps its `<pre className="permission-command">` with the message (today's behaviour); the other twelve show no summary pre. The reason
   line, path line, Details and the buttons stay as today.
4. `PermissionCard`, open card of any other tool: `{agent} wants to use <strong>{toolName}</strong>` and the summary pre as today.
5. `PermissionCard`, answered or not answerable, when `dozerToolCard` is not null: `<span className="permission-state">{label}</span>` then
   `<span className="permission-summary">{answered}</span>`; no `permission-tool` span. Any other tool: unchanged.
6. The deny box: placeholder `` `Tell ${agent} why (optional)` ``, aria-label `` `Note for ${agent} when denying` ``.
7. `agent` is `useAgentName()`. Nothing else in the card changes (`aria-label` of the group keeps `Permission for <toolName>`).

### B2 A remote operator's conversation is listed once 

1. `src/renderer/src/remote/remoteSectionModel.ts`: `withoutOperatorConversations(groups, operatorGroups)`. Per group, in order:
   - `hostId === null`, or no entry of `operatorGroups` with the same `hostId`: the group unchanged.
   - Otherwise `kept` = its sessions for which `operatorOfPath(entry.operators, s.projectPath) === undefined`.
     All kept: the same group object. Some kept, or `more > 0`: `{ ...group, sessions: kept }`. None kept and `more === 0`: the group is left out (P6).
2. `RemoteSection`: `const operatorGroups = useRemoteOperators()`; the groups become
   `mergeRemote(spaces ?? [], withoutOperatorConversations(all, operatorGroups), status.showsHost, links).leftovers`. The pill and `groupBody` read the result,
   so the count drops too, and a section with no group left hides.
3. `SpacesSection.tsx:290`: the same filter on `remoteGroups ?? []` before `mergeRemote`.
4. The Operators section keeps reading the unfiltered groups (`remoteOperatorEntries`), so the conversation stays under its operator.
5. While the window shows a host, `useRemoteOperators()` is `[]`: nothing is filtered.

### B3 The model menu of a schedule's screen 

1. `ScheduleScreen` keeps `models: ModelChoice[]` and adds state `families: boolean` from `list.families === true` of the same `api.sessions.models(profileId)` answer.
2. `ScheduleScreenView` gets the optional prop `modelFamilies?: boolean` (default `false`). Its model `<select>` is built from
   `modelOptions({ models, source: 'sdk', note: null, families: modelFamilies }, draft.model, hint, hideDefault)`, the value from
   `selectedModelValue(<same list>, draft.model) ?? ''`, each `<option>` with `title={o.hint}`; the old `modelKnown` line goes.
3. `hint`: `"Copilot's own default model"` for `provider === 'copilot'`, `"Codex's own default model"` for `'codex'`, else `undefined` (the default hint of `modelOptions`).
4. `hideDefault` is `provider === 'local' && draft.model !== null`: a Local model schedule stored without a model keeps showing `Default` until a model is picked (P8).
5. Read-only and change handling stay as today (`set('model', value === '' ? null : value)`).

## Interfaces

```ts
// src/renderer/src/chat/agentName.ts
export const AgentNameContext: React.Context<string> // default 'Claude'
export function useAgentName(): string

// src/renderer/src/chat/dozerToolCard.ts
export interface DozerToolCard { action: string; answered: string }
export function dozerToolCard(toolName: string, input: Record<string, unknown>): DozerToolCard | null

// src/renderer/src/chat/ChatPane.tsx (ChatPaneProps, added)
agentName?: string

// src/renderer/src/remote/remoteSectionModel.ts
export function withoutOperatorConversations(groups: readonly RemoteOpenGroup[], operatorGroups: readonly RemoteOperatorGroup[]): RemoteOpenGroup[]

// src/renderer/src/schedules/ScheduleScreen.tsx (ScheduleScreenViewProps, added)
modelFamilies?: boolean
```

No change to `src/shared/contracts.ts`.

## Decisions

P1-P9 = decisions 2545-2553 (waldo, 2026-12-23).

Followed: 1491 (amended by P5), 1496 (the section hides without a group), 1726 and 2467 (another Mac's built-in Dozer stays hidden; untouched), 2309-2311
(model labels; stored ids show as fixed), 2446 (same tools and cards on Codex and Copilot), 2463 (a remote operator's conversations show under it).

- P1: The card title names the session's agent: `Claude`, `Codex` or `Copilot` (Local model: `Claude`); the deny box too. (waldo, 2026-12-23)
- P2: Dozer's own tools get a plain action instead of the raw tool name; other tools keep the generic title. (waldo, 2026-12-23)
- P3: The answered line of those tools shows the plain action too, without the raw name. (waldo, 2026-12-23)
- P4: The literal texts of B1.2 and B1.6. (waldo, 2026-12-23)
- P5: A conversation of another Mac's operator is listed only under that operator, not in the Remote section, and not counted in its pill; nor among the remote rows inside a space. Amends decision 1491. (waldo, 2026-12-23: "Only under operator")
- P6: A Mac whose group the filter empties (no other open session, nothing cut) is left out of the Remote section, as a group that merged into spaces is. (waldo, 2026-12-23)
- P7: The nested-session start (`mcp__dozer-links__start_session`) on Claude gets the plain card too: `start a nested session "<title>"`. (waldo, 2026-12-23)
- P8: The schedule's model menu uses the rules of the other menus: labels of slice 207, the cost word, provider default hints, and no Default on a Local model profile once a model is set. (waldo, 2026-12-23)
- P9: One part, the window, guide and changelog; the Copilot replay fix is its own slice 222 so the two run in parallel. User guide: one sentence in `docs/user/remote.md`; the changelog lines below: 221's own line without the replay clause, and 222's line, which this slice writes so the two share no file. (waldo, 2026-12-23)

## Tests (Red first)

- `tests/chatDozerToolCard.test.ts`: `dozerToolCard` for each of the 13 names returns the action and answered text of B1.2 (one `it.each` row per name); `mcp__dozer-links__read_session` and `Bash` return `null`.
- same file: `mcp__dozer-links__start_session` with `{ title: '' }` gives `start a nested session` / `Start a nested session`; with `{ title: ' Fix ' }` gives `start a nested session "Fix"`.
- same file: rendering `ChatPane`-free: `renderToStaticMarkup(<AgentNameContext.Provider value="Codex"><PermissionCard request={schedule_prompt request} answer={null} active readOnly={false} .../></...>)` contains `Codex wants to create a schedule`, not `mcp__dozer-links__schedule_prompt`, not `Claude`, and contains `Tell Codex why (optional)`.
- same file: the same card with `value="Copilot"` and `mcp__dozer-operator__set_instructions` contains `Copilot wants to replace its instructions`.
- same file: without a provider (default) `mcp__dozer-operator__add_space` contains `Claude wants to add a space`.
- same file: answered `{ kind: 'allow_once' }` for `mcp__dozer-operator__schedule_prompt` contains `Allowed once` and `Create a schedule`, and no `permission-tool` class and no `dozer-operator`.
- same file: a generic MCP tool `mcp__github__create_issue` with `value="Codex"` contains `Codex wants to use` and `<strong>mcp__github__create_issue</strong>`.
- same file: answered `{ kind: 'allow_once' }` for `mcp__dozer-links__send_to_session` with `{ title: 'T' }` contains `Send a message to &quot;T&quot;` (the existing T31 tests in `tests/sessionMessagesCards.test.ts` stay green unchanged: verified, they check only `&quot;T&quot;` and the open title).
- `tests/remoteSectionOperators.test.ts`: host `h1` with sessions in `/Users/x/Ops` and `/Users/x/repo` and an operator group `h1` with an operator `homePath: '/Users/x/Ops'`: `withoutOperatorConversations` keeps only the `repo` session.
- same file: a group with only the operator's session and `more: 0` is left out; with `more: 2` it stays with `sessions: []`.
- same file: an operator group for another host, or `hostId: null`, leaves the group the same object (`toBe`).
- same file: an operator with `removedAt` set does not filter its folder.
- same file: `remoteOpenCount(withoutOperatorConversations(...))` counts 1 for the first case.
- `tests/schedulesScreenModels.test.ts`: `ScheduleScreenView` with `models: [opus follow row with resolvedModel 'claude-opus-5-6', fixed 'claude-opus-5-5' row]`, `modelFamilies: true` renders `Opus (latest, now 5.6)` and `Opus 5.5 (fixed)`.
- same file: a draft model `claude-sonnet-5-5` that no row has, with `modelFamilies: true`, renders `Sonnet 5.5 (fixed)`.
- same file: `provider: 'copilot'`, a row with `costWord: 'premium'` renders `<displayName> · premium` and the Default option has title `Copilot's own default model`.
- same file: `provider: 'local'` with `draft.model: 'qwen3'` renders no `Default` option; with `draft.model: null` it renders `Default`.
- **Mutation:** in `PermissionCard`, use the literal `'Claude'` instead of `useAgentName()` in the title: the `Codex wants to create a schedule` test fails.

## Smoke

With a scratch home and the fakes:

```
DOZER_HOME=$(mktemp -d) DOZER_FAKE_SDK=1 DOZER_FAKE_CODEX=1 DOZER_FAKE_COPILOT=1 SMOKE_KEEP=1 scripts/smoke.sh 9333
```

Check the yellow TEST COPY banner. Add a `Test-Copilot` account (fake login) and a profile on it, start a session and send
`call-schedule Daily|0 8 * * *|hello` (`devFakeCopilot.ts:123`): the card reads `Copilot wants to create a schedule` and its deny box `Tell Copilot why (optional)`;
Deny shows `Denied` and `Create a schedule`.
Open a schedule's screen on a `Test-Claude` profile (fake SDK model list): the menu shows the latest and fixed labels. Stop only the smoke's own pid.

Manual steps for waldo (not blocking the landing): with two Macs under Remote hosts, open a conversation of the other Mac's operator and check it shows under the
operator and not in the Remote section.

## User guide and changelog

- `docs/user/remote.md`, step 5: after "labelled with the Mac." add the sentence `Conversations of the host's operators show under the operator in the **Operators** section, not here.`
- `CHANGELOG.md` under `## Unreleased`:
  `- Fixes for operators: permission cards of Dozer's tools say what they do and name Codex or Copilot in their sessions, a conversation of another Mac's operator is listed once, and the schedule's model menu shows latest and fixed like the others.`
  and, for slice 222 (P9), the line `- A reopened or archived Copilot operator conversation hides note texts and prompts in its tool calls again.`

## Files

- Owns `src/renderer/src/chat/agentName.ts`, `src/renderer/src/chat/dozerToolCard.ts`, `tests/chatDozerToolCard.test.ts`, `tests/remoteSectionOperators.test.ts`,
  `tests/schedulesScreenModels.test.ts`; edits `PermissionCard.tsx` (B1.3-B1.7), `ChatPane.tsx` (one prop, one provider), `SessionView.tsx` and `BrainChat.tsx` (one prop each),
  `remoteSectionModel.ts` (one function), `RemoteSection.tsx` and `SpacesSection.tsx` (the filter before `mergeRemote`), `ScheduleScreen.tsx` (B3),
  `docs/user/remote.md`, `CHANGELOG.md`.
- Shared files: one row in `docs/slices/STATUS.md`, one row in `docs/slices/README.md`.

## Done when

README rules, the `STATUS.md` row `done`, `npm test`, `npm run typecheck` and the smoke pass, the review by `dozer-reviewer` returns LAND, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
