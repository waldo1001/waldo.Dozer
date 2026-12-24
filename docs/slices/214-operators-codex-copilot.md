---
slice: 214
title: Operators on Codex and Copilot
parts: 214a, 214b
depends: 212, 213
owns.214a: src/main/operators/providers/**, scripts/probe-operator-tools.ts, tests/operatorProviderTools.test.ts, tests/operatorProviderPrompt.test.ts, tests/operatorCodexLaunch.test.ts, tests/operatorCopilotLaunch.test.ts, tests/operatorProviderRules.test.ts, tests/operatorProviderWorld.ts
edits.214a: src/main/operators/validate.ts, src/main/operators/service.ts, src/main/operators/memory/store.ts, src/main/operators/memory/instance.ts, src/main/operators/reach/actions.ts, src/main/operators/reach/instance.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/sessions/codex/runner.ts, src/main/sessions/codex/linkTools.ts, src/main/sessions/copilot/runner.ts, src/main/sessions/copilot/linkTools.ts, src/main/sessions/copilot/approvals.ts, src/main/sessions/copilot/translate.ts, src/main/codex/devFakeCodex.ts, src/main/copilot/devFakeCopilot.ts, src/shared/operatorMemory.ts, docs/CODEX-FACTS.md, docs/COPILOT-FACTS.md, tests/operatorsValidate.test.ts, tests/operatorsService.test.ts
owns.214b: tests/operatorProviderDialog.test.ts
edits.214b: src/renderer/src/operators/NewOperatorDialog.tsx, src/renderer/src/operators/OperatorScreen.tsx, src/renderer/src/operators/model.ts, src/renderer/src/operators/memory/MemoryTab.tsx, tests/operatorsDialog.test.ts, tests/operatorsScreen.test.ts, docs/user/operators.md, docs/user/codex.md, docs/user/copilot.md, CHANGELOG.md
---

# Slice 214: Operators on Codex and Copilot

`queued`. Depends on: 212 (Operator reach, and through it 209 to 211) and 213 (schedules on Codex and Copilot). Decisions: 80, 581, 624, 675-695,
774-788, 2344-2373 (2346, 2356, 2369), 2375-2399, the decisions of 212 and 213, and P1-P16 below (decisions 2444-2459: P1 = 2444, P16 = 2459). Owns: see the frontmatter.

Sixth of seven specs for Operators (waldo, 2026-12-22: "operators on Claude, Local model, Codex and Copilot profiles"). waldo's instruction for
this spec: "take your recommendations, finish all specs so I can start a dev-loop". Every P below marked (R) is the spec session's
recommendation, taken on that instruction.

## Goal

An operator can run on a Codex or a Copilot profile. Its conversations get the same instructions, the same memory and the same `dozer-operator`
and `dozer-memory` tools as on Claude, carried the way each provider takes them: Codex as developer instructions and dynamic tools, Copilot as a
system message and custom tools.

Out of scope: starting a session or a schedule in a space whose profile is Codex or Copilot (targets stay Claude and Local model profiles, 213
P10), Claude Code's own memory switch (211 B6, Claude only), and tools in a Codex conversation reopened after its process ended (B4.4).

## Verified against the code (2026-12-22, 75d0968)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| 210 refuses a profile whose account does not satisfy `runsClaudeCode` with `Operators run on a Claude or Local model profile.`, in `validate.ts` and in the dialog's select | `docs/slices/210-operators-core.md` B2.2, B6.1, B6.4 | Both checks go (B1). |
| Codex: `setup.developerInstructions` and an extra instruction are joined with a blank line and sent on `thread/start`; `thread/resume` sends the setup's instructions only; `dynamicTools` go on `thread/start` only | `src/main/sessions/codex/runner.ts:367-374`, `:397-432` | The operator text joins `setup.developerInstructions`, so it is sent on resume too; the tools are not. |
| The Codex setup comes from `codexSetupFor(live, account)` and is read once per process | `src/main/sessions/manager.ts:3462`, `:3538-3558`; `runner.ts:355-365` | The operator text is added there. |
| `developerInstructions` of 40 KiB were accepted and used; the shared file is cut at 65,536 bytes | `docs/CODEX-FACTS.md:423-425`; `src/main/sessions/codex/setup.ts:43`, `:97-104` | A smaller notes cap on these providers (B2.3). |
| Copilot: `sessionConfig` builds `systemMessage: { mode: 'append', content }` from the setup's content and the link sentence, and sends the same config on create and on resume | `src/main/sessions/copilot/runner.ts:433-457`, `:482`; `docs/COPILOT-FACTS.md:645-651`, `:706`, `:716` | The operator text joins the setup's content in `copilotSetupFor`. |
| Copilot setup comes from `copilotSetupFor` | `manager.ts:3606-3625` | As above. |
| A Dozer tool on Codex is a `DynamicToolSpec { type: 'function', name, description, inputSchema }`; a call arrives as `item/tool/call` and is answered `{ contentItems: [{ type: 'inputText', text }], success }` by `answerLinkCall(p, links, signal)`, which passes known names to `links.call(tool, args, signal)` | `src/main/sessions/codex/linkTools.ts:13-18`, `:46-49`, `:108-165`; `codex/approvals.ts:146-148` | Operator tools ride the same path. |
| On Copilot the same specs become SDK `tools` with `skipPermission: true`; a `custom-tool` request is allowed only for listed names; `translate.ts` keys on the list | `src/main/sessions/copilot/linkTools.ts:36-47`; `copilot/approvals.ts:115-118`; `copilot/translate.ts:56` | The operator tool names join the checks. |
| No limit on the number of dynamic or custom tools is recorded; a session would get 7 link tools, 3 schedule tools at most, 9 memory and 11 operator tools | `docs/CODEX-FACTS.md:471-480`; `docs/COPILOT-FACTS.md:667-694` | Probe first (B3). |
| 211 and 212 keep their handlers reachable outside the SDK: `memoryHandlersOf(config)` and `reachHandlersOf(config)` return the handlers of a built server | `docs/slices/211-operator-memory.md` Interfaces; `docs/slices/212-operator-reach.md` Interfaces | The provider path calls those handlers; no tool logic is written twice. |
| Copilot allows a `read` inside the folder and inside `readRoots` (the skill roots) without a card; the runner passes `current?.skillRoots ?? []` | `copilot/approvals.ts:90-102`; `copilot/runner.ts:340` | The memory folder joins the read roots. |
| Codex sends Dozer no request for a read, and nothing sets readable roots | `src/main/sessions/codex/approvals.ts:91-153`; `codex/threadParams.ts:18-39` | No read rule on Codex; memory is read through the tools (P7). |
| 212 switches the `dozer-links` schedule tools off in an operator's folder and refuses `start_session` with a `space` there | `docs/slices/212-operator-reach.md` B2.6 | The same on these providers, so tool names never clash (B4.2). |
| 211's `loadedNotes(newestFirst, cap?)` takes the cap as a parameter | `docs/slices/211-operator-memory.md` Interfaces | The smaller cap needs no new rule in the store, only the value. |
| 213 gives a schedule on a Codex or Copilot profile a provider mode | `docs/slices/213-schedules-codex-copilot.md` B2 | An operator's own-folder schedule on such a profile uses it (B5). |

## Behaviour

### B1 Any profile (214a `validate.ts`, 214b dialog)

1. 210 B2.2 becomes: the profile must exist and not be deleted, else `Profile not found.` The text `Operators run on a Claude or Local model
   profile.` is removed from the code, the dialog and the tests.
2. The select of the New operator dialog and of the operator's screen lists every profile that is not deleted, by name, each with its provider
   tag as the profile lists show it (`CODEX_TAG`, `COPILOT_TAG`, `LOCAL_TAG` of `src/shared/provider.ts`). With no profile at all the select is
   empty, `Create` is disabled and the line `Make a profile first.` shows.
3. Changing an operator's profile to another provider is allowed; open conversations stay on the provider they started on (decision 2352).

### B2 Instructions and memory in the prompt (214a, `src/main/operators/providers/prompt.ts`)

1. `operatorTextFor(projectPath, provider)`: `undefined` when the folder belongs to no operator; else `operatorAppend(op)`, then (with
   `keepMemory`) a blank line and `memoryAppend(snapshot)`, then a blank line and `reachAppend(spacesOf(op))`: the text 212 B6.2 builds.
2. Codex: `codexSetupFor` appends it to `developerInstructions` (joined with `\n\n`, the setup's own text first, or alone when that is null).
   Copilot: `copilotSetupFor` appends it to `session.systemMessage.content` the same way, creating `{ mode: 'append', content }` when the setup
   had none. Not for a chat.
3. On these two providers the notes are loaded up to `NOTES_CAP_SMALL = 20_000` characters (new constant in `src/shared/operatorMemory.ts`); the
   snapshot is taken with that cap, and `OperatorMemory.cap` of the Memory tab reports it when the operator's profile is Codex or Copilot.
4. A conversation keeps the text it started with while its process lives; a reopened one gets the current text (the providers take it again on
   resume). The note of decision 2356 stays as it is.

### B3 Probe first (214a)

`scripts/probe-operator-tools.ts --codex|--copilot --live`, built on `scripts/probe-codex-common.ts` and `scripts/probe-copilot-common.ts`
(scratch homes, a `Test-*` account, refusals as there, exit 2 without `--live`). It starts a session with 30 tools `fx_tool_01` to `fx_tool_30`
(each one string property `text`) and instructions of 60,000 characters that end with `When asked for the word, call fx_tool_30 with text
PINEAPPLE.`, and sends `What is the word?` It prints `O1 PASS` when the session starts with all 30 tools accepted, `O2 PASS` when a call of
`fx_tool_30` with `PINEAPPLE` arrives within 120 s, else FAIL, and exits 0 only when both pass. waldo runs it once per provider; the coder
writes both results into `docs/CODEX-FACTS.md` and `docs/COPILOT-FACTS.md`. A provider that fails is left out of this part: its profiles are
refused in `validate.ts` with `Operators do not run on <Codex|Copilot> profiles yet.`, and the part's report says so.

**Done (waldo, 2026-12-23): `O1 PASS` and `O2 PASS` on Codex and on Copilot, so no provider is left out.** As built, the checks are the mode
`--live-tools` of `scripts/probe-codex.ts` (module `scripts/probe-codex-tool-call.ts`) and of `scripts/probe-copilot.ts` (module
`scripts/probe-operator-tools.ts`). They are on main and their results are in `docs/CODEX-FACTS.md` ("Dynamic tools, live") and
`docs/COPILOT-FACTS.md` ("Probe results, tools mode"); the coder of 214a neither writes nor runs them.

### B4 The operator's tools (214a, `src/main/operators/providers/tools.ts`)

1. `operatorToolTable`: the 9 tools of `MEMORY_TOOLS` and the 11 of `OPERATOR_TOOLS`, each `{ name, description, inputSchema }` with the bare tool
   name, the description of 211 B5 and 212 B2.4, and a JSON schema that mirrors the zod shape there (`type: 'object'`, `properties`, `required`,
   `additionalProperties: false`). A test compares the table's names and required keys with the two servers.
2. `operatorCalls(sessionId, projectPath)`: `undefined` when the folder belongs to no operator. Else `{ specs, names, call(tool, args, signal) }`:
   `specs` are the table's rows, memory rows only with `keepMemory`; `call` builds the Claude servers once (`memoryServer`, `reachServer`), takes
   their handlers with `memoryHandlersOf` and `reachHandlersOf`, and runs the one named. Cards are raised by the handlers themselves, under their
   `mcp__dozer-operator__<tool>` names, as on Claude.
3. `CodexLinks` gets `extra?: { specs: DynamicToolSpec[]; names: readonly string[]; call(tool, args, signal?): Promise<LinkToolResult> }`.
   `linkToolSpecs` appends `extra.specs`; `answerLinkCall` routes a name in `extra.names` to `extra.call`. `codexLinks(live)` sets `extra` from
   `operatorCalls`, and in an operator's folder sets `schedule.create` and `schedule.update` to `false` and refuses `start_session` with a
   `space` exactly as 212 B2.6. Copilot: `copilot/approvals.ts:115-118` and `copilot/translate.ts:56` also accept `extra.names`.
4. Codex after a resume: the thread has no Dozer tools. When a Codex session in an operator's folder is resumed, the runner shows the notice
   `<name>'s tools are off in a reopened Codex conversation. Start a new conversation to use them.` (new optional runner dep `resumeNotice?:
   string`, shown with `host.notice('info', ...)` after `thread/resume` succeeds).
5. Reading memory files: Copilot's `copilotPolicy` gets the operator's memory folder in `readRoots` (the runner dep `extraReadRoots?: () =>
   string[]`, joined with the skill roots). Codex has no such rule; `read_inbox_item` for a file that is not text answers on Codex `<name> is
   not text and cannot be read here.` instead of the path sentence (the handler gets the provider from its deps).
6. Dev fakes: `devFakeCodex.ts` and `devFakeCopilot.ts` get `call-tool <name> <json>`, which calls any offered tool with the JSON as arguments.

### B5 Reach and schedules on these profiles (214a)

1. `start_in_space` and `schedule_prompt` with a `space` work as on Claude: the target is the space's profile through `resolveTarget`, which
   takes Claude and Local model profiles only.
2. `schedule_prompt` without `space` on a Codex or Copilot operator stores `permissionMode: 'default'` and `providerMode: providerModeOf(provider,
   input.mode, null)` (213 B2.2); its tool description names that provider's modes.
3. A scheduled run in the operator's own folder is an operator conversation of that provider, with `report_run` from 213.

### B6 The window (214b)

1. The dialog and the screen as B1.2.
2. The Memory tab's usage line uses `OperatorMemory.cap` as it comes (20,000 on these providers).
3. `OperatorScreen`, under the profile select, when the chosen profile is Codex: the note `On Codex a reopened conversation has no operator
   tools.`

## Interfaces

```ts
// src/shared/operatorMemory.ts
export const NOTES_CAP_SMALL = 20_000

// src/main/operators/providers/
export function operatorTextFor(projectPath: string, provider: 'codex' | 'copilot'): string | undefined            // prompt.ts
export const operatorToolTable: readonly { name: string; description: string; inputSchema: Record<string, unknown>; server: 'memory' | 'operator' }[]   // tools.ts
export function operatorCalls(sessionId: string, projectPath: string): { specs: DynamicToolSpec[]; names: readonly string[]; call(tool: string, args: unknown, signal?: AbortSignal): Promise<LinkToolResult> } | undefined

// src/main/sessions/codex/linkTools.ts
// in CodexLinks:  extra?: { specs: DynamicToolSpec[]; names: readonly string[]; call(tool: string, args: unknown, signal?: AbortSignal): Promise<LinkToolResult> }

// src/main/sessions/codex/runner.ts deps:    resumeNotice?: string
// src/main/sessions/copilot/runner.ts deps:  extraReadRoots?: () => string[]

// src/main/sessions/manager.ts deps
operatorProviders?: { textFor(projectPath: string, provider: 'codex' | 'copilot'): string | undefined; callsFor(sessionId: SessionId, projectPath: string): ReturnType<typeof operatorCalls>; memoryDir(projectPath: string): string | undefined; nameOf(projectPath: string): string | undefined }
```

## Decisions

- **P1** Operators run on Claude, Local model, Codex and Copilot profiles (waldo, plan of 2026-12-22). Replaces the profile rule of decision 2346.
- **P2** (R) Instructions, memory and reach travel as developer instructions on Codex and as the appended system message on Copilot.
- **P3** (R) The tools are the same twenty, by the same names, with the same cards.
- **P4** (R) On Codex and Copilot the notes loaded at the start are capped at 20,000 characters instead of 40,000.
- **P5** (R) One probe per provider (30 tools, 60,000 characters of instructions), run once by waldo on `Test-*` accounts. A provider that fails
  is left out with `Operators do not run on <provider> profiles yet.`; the other still lands.
- **P6** (R) A Codex conversation reopened after its process ended has no operator tools and says so in a notice.
- **P7** (R) Copilot reads memory files without a card; Codex reads memory only through the tools.
- **P8** (R) Sessions and schedules an operator starts in a space still need a Claude or Local model profile on that space.
- **P9** (R) An operator's own-folder schedule on Codex or Copilot uses the provider modes of slice 213.
- **P10** (R) An operator's profile may change to another provider; open conversations stay where they are.
- **P11** (R) No tool logic is written twice: the provider path calls the handlers of the Claude servers.
- **P12** (R) The built-in Dozer stays on a Claude account (decision 1699).
- **P13** (R) Two parts: 214a main, 214b window, guide and changelog.
- **P14** (R) The literal texts of B1, B3, B4 and B6.
- **P15** (R) Claude Code's own memory switch (211 B6) does not apply on these providers; nothing replaces it.
- **P16** (R) The guide's Operators page gets a section `On Codex and Copilot`; the changelog line below.

## Tests (Red first)

214a:
- `operatorProviderRules`: `create` with a Codex profile succeeds; with a deleted profile returns `Profile not found.`; the old text appears nowhere in `src` (`grep`).
- `operatorProviderTools`: the names of `operatorToolTable` equal `MEMORY_TOOLS` followed by the bare names of `OPERATOR_TOOLS`; every row's schema has `additionalProperties: false`.
- `operatorProviderTools`: for each row the `required` keys equal the required keys of the Claude server's tool (compared through the zod shapes).
- `operatorProviderTools`: `operatorCalls` for an operator without `keepMemory` has 11 specs; with it 20; for a plain space `undefined`.
- `operatorProviderTools`: `call('save_note', { title: 'A', text: 'b' })` writes the note and answers `Saved A (a.md).`; `call('nope', {})` answers an error.
- `operatorProviderPrompt`: `operatorTextFor` of an operator with memory and one space is `operatorAppend + '\n\n' + memoryAppend + '\n\n' + reachAppend`; notes of 30,000 characters in two notes load only the newest.
- `operatorCodexLaunch`: a conversation's `thread/start` has `developerInstructions` ending with the operator text and `dynamicTools` containing `start_in_space` and `save_note` and no `schedule_prompt` of the link tools twice (one `schedule_prompt`, the operator's).
- `operatorCodexLaunch`: `toolCall('rename_operator', { name: 'Tank' })` renames the operator and answers `You are now called Tank.`
- `operatorCodexLaunch`: `toolCall('start_in_space', ...)` in a listed space raises a card under `mcp__dozer-operator__start_in_space` with `alwaysSpace`.
- `operatorCodexLaunch`: a resumed conversation's `thread/resume` has `developerInstructions` with the operator text, and the session shows the notice of B4.4.
- `operatorCodexLaunch`: `toolCall('start_session', { space, title, prompt })` answers `An operator starts sessions in a space with start_in_space.`
- `operatorCopilotLaunch`: the config's `systemMessage.content` ends with the operator text; `tools` contains `add_log`; the resume config has the same tools.
- `operatorCopilotLaunch`: `copilotPolicy` allows a `read` of a file in the memory folder in mode `ask`, and a `custom-tool` named `list_my_spaces`.
- `operatorCopilotLaunch`: `callTool('schedule_prompt', { name, prompt, cron })` raises a card; Allow stores a schedule with `providerMode: 'ask'` and `operatorId`.

214b:
- `operatorProviderDialog`: the select lists a Codex and a Copilot profile with their tags; with no profiles `Create` is disabled and `Make a profile first.` shows.
- `operatorProviderDialog`: the screen shows the Codex note only when the chosen profile is Codex.

Mutation (214a): make `operatorCalls` include the memory rows without `keepMemory`; `operatorProviderTools` "has 11 specs" fails.
Mutation (214b): filter the select by `runsClaudeCode` again; the first `operatorProviderDialog` test fails.

## Smoke

A test copy with a scratch `DOZER_HOME`, `--user-data-dir`, scratch `CODEX_HOME` and `COPILOT_HOME`, `DOZER_TEST_COPY=1`, the dev fakes of both
providers and `Test-*` profiles (`scripts/smoke.sh`).

1. New operator `Test-Codex-Op` on the `Test-Codex` profile: it is created and a conversation opens.
2. Send `call-tool save_note {"title":"A","text":"hello"}`: the Memory tab shows the note `A`.
3. Send `call-tool rename_operator {"name":"Tank"}`: the sidebar shows `Tank`.
4. Restart the test copy (`SMOKE_RESTART=<pid>`) and send a message in the conversation: the notice of B4.4 shows.
5. The same steps 1 to 3 with `Test-Copilot-Op` on the `Test-Copilot` profile.

## User guide and changelog

- `docs/user/operators.md`, new section `## On Codex and Copilot`: operators work on every kind of profile; what is the same; the three
  differences (less memory loaded at the start, a reopened Codex conversation has no operator tools, sessions in a space need a Claude or Local
  model profile there).
- `docs/user/codex.md`, `docs/user/copilot.md`: one line each: operators.
- `CHANGELOG.md`: `Operators now run on Codex and Copilot profiles too, with the same instructions, memory and tools.`

## Files

- 214a owns `src/main/operators/providers/**` (`prompt.ts`, `tools.ts`, `instance.ts`), the probe and five test files. Edits:
  `operators/{validate,service}.ts`, `operators/memory/{store,instance}.ts` (the cap as a parameter of the snapshot), `operators/reach/{actions,
  instance}.ts` (the provider mode of B5.2, the provider for the inbox text), `manager.ts` (`codexSetupFor`, `copilotSetupFor`, `codexLinks`, the
  runner deps), `singleton.ts`, `codex/{runner,linkTools}.ts`, `copilot/{runner,linkTools,approvals,translate}.ts`, the two dev fakes,
  `shared/operatorMemory.ts`, the two facts files, two existing test files.
- 214b owns `tests/operatorProviderDialog.test.ts`. Edits: `NewOperatorDialog.tsx`, `OperatorScreen.tsx`, `operators/model.ts`, `MemoryTab.tsx`,
  two existing test files, three guide pages, `CHANGELOG.md`.
- Shared by both: `docs/slices/STATUS.md`, `docs/slices/README.md`, `docs/DEVELOPMENT.md`.

## Done when

README rules, the `STATUS.md` rows `done`, the review by `dozer-reviewer` returned LAND for each part, then land. 214a lands only after both
probe results are in the facts files.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
