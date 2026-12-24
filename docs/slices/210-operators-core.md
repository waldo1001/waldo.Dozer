---
slice: 210
title: Operators core
parts: 210a, 210b, 210c
depends: 209
owns.210a: src/main/operators/**, src/main/ipc/operators.ts, src/shared/operators.ts, scripts/probe-operator-prompt.ts, tests/operatorsShared.test.ts, tests/operatorsStore.test.ts, tests/operatorsValidate.test.ts, tests/operatorsService.test.ts, tests/operatorsPrompt.test.ts, tests/operatorsSpaces.test.ts
edits.210a: src/shared/contracts.ts, src/shared/ipc.ts, src/shared/remoteClasses.ts, src/main/ipc/index.ts, src/main/platform/paths.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/spaces/buildSpaces.ts, src/main/spaces/service.ts, src/main/spaces/instance.ts, docs/SDK-FACTS.md
owns.210b: src/renderer/src/operators/**, tests/operatorsModel.test.ts, tests/operatorsSection.test.ts, tests/operatorsDialog.test.ts, tests/operatorsScreen.test.ts, tests/operatorsRemovedCard.test.ts
edits.210b: src/renderer/src/overview/Slots.tsx, src/renderer/src/shell/sidebarSections.ts, src/renderer/src/App.tsx, src/renderer/src/overview/SessionView.tsx, src/renderer/src/browser/browserModel.ts, src/renderer/src/shell/SettingsScreen.tsx, src/renderer/src/spaces/useSpaces.ts, src/renderer/src/schedules/groups.ts, src/renderer/src/schedules/ScheduledSection.tsx, tests/browserPanelTabs.test.ts, tests/schedulesGroups.test.ts, tests/sidebarSections.test.ts
owns.210c: docs/user/operators.md, tests/operatorsBuiltIn.test.ts
edits.210c: src/shared/assistant.ts, src/renderer/src/chats/ChatsSection.tsx, src/renderer/src/chats/model.ts, src/renderer/src/operators/model.ts, src/renderer/src/operators/OperatorsSection.tsx, tests/operatorsSection.test.ts, docs/user/assistant.md, docs/user/chats.md, docs/user/spaces.md, docs/user/getting-started.md, CHANGELOG.md
---

# Slice 210: Operators core

`queued`. Depends on: 209 (the Schedules tab: both edit `browserModel.ts` and `SessionView.tsx`). Decisions: 46, 62, 63, 77, 78, 80, 92, 112,
317-344, 1028, 1040, 1174, 1699-1738 (1710, 1726, 1732), 2334-2343, and P1-P30 below (decisions 2344-2373). Owns: see the frontmatter.

Second of seven specs for Operators (waldo, 2026-12-22). Later specs add memory (notes, log, inbox, brainmap), reach (a spaces list, "Always
allow", schedule ownership, settings by chat, caps), Codex and Copilot operators, and remote operators.

## Goal

The user makes **operators**: personal assistants with a free name, an icon, one profile (its account, skills and MCP servers), a text of
instructions and a folder of their own that Dozer keeps. An operator has many conversations; each is a full session in the operator's folder
with the instructions added to the system prompt. Operators have their own sidebar section, first in the sidebar, and today's Dozer Assistant
shows there as the fixed operator **Dozer**.

Out of scope, each a later spec: memory files and their view, the spaces list and "Always allow", schedule ownership by an operator, changing
an operator by chat, caps in Settings, operators on Codex and Copilot profiles, operators of another Mac. Also out: group conversations,
messages between operators, a shortcut for a new conversation (P15), moving an operator to another folder (P9), any change to the Agents
screen's lenses.

## Verified against the code (2026-12-22, 026c1d4)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Profiles live in `profiles.json`, not SQLite; the store writes a temp file 0600 and renames it | DECISIONS 46; `src/main/profiles/store.ts:78-81`, `:303-312` | Operators get `operators.json`, written the same way. |
| App folders are keys of `paths`; the chat folder is made 0700 and returned as its real path, and no file is written into it | `src/main/platform/paths.ts:12-52`; `src/main/sessions/chat.ts:29-38` | New keys `operatorsFile`, `operatorsDir`, `operatorDir`; `makeHome` follows `chatFolder`. |
| `start(request)` starts a session from `{ profileId, projectPath, firstMessage?, ... }`; it refuses only the chat folder; a folder under `DOZER_HOME` is accepted | `src/main/sessions/manager.ts:508-521`; `src/shared/contracts.ts:486-504` | A conversation is `start({ profileId, projectPath: homePath, firstMessage })`. No new start path. |
| A project session sets no `systemPrompt`; the Assistant and a chat pass a plain string | `manager.ts:2582` | The launch gets one more branch for an operator folder. |
| The SDK type allows `systemPrompt: { type: 'preset'; preset: 'claude_code'; append?: string; ... }`; its comment says a different `append` on a later launch of the same session is ignored until compaction | `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:2752-2762` | P13's note. Not in `docs/SDK-FACTS.md` yet: probe first (B3). |
| `systemPrompt` travels in the initialize request, never on argv | `docs/SDK-FACTS.md:420`; `src/main/setups/argv.ts:59` | Instructions are no argv exposure (decision 80). |
| The manager tests read the launch options of a run (`h.runs[0]!.options.systemPrompt`) | `tests/sessionsAssistant.test.ts:95`, `tests/sessionsAssistantActions.test.ts:120` | Same harness for `tests/operatorsPrompt.test.ts`. |
| `buildSpaces(sessions, projects, profiles, options)` skips the chat folder through `options.isChat` for sessions and projects; a worktree with sessions joins its parent and can make the parent a space | `src/main/spaces/buildSpaces.ts:74-92`, `:104-112`; `src/main/spaces/service.ts:38`; `src/main/spaces/instance.ts:33` | New option `isOperatorHome`, also applied to a worktree's parent. |
| Sessions of every profile in one folder fall under that folder | `buildSpaces.ts:72-84` | The same holds for an operator's folder (P5). |
| `useSpaces` reloads on session changes and has `refresh()` | `src/renderer/src/spaces/useSpaces.ts:9-40` | It also reloads on `operators:changed`. |
| The sidebar tree is `ChatsSection`, `ScheduledSection`, `RemoteSection`, `SpacesSection` | `src/renderer/src/overview/Slots.tsx:36-45` | New order (P16). |
| A section header is `SectionToggle({ id, label, count })`; fold ids are `'chats' \| 'spaces' \| 'scheduled' \| 'remote'`, stored in `dozer.sidebar.collapsed` | `src/renderer/src/shell/Sidebar.tsx:27-43`; `src/renderer/src/shell/sidebarSections.ts:3-5` | New id `'operators'`. |
| The Chats section lists live chats, a folded `Done (n)` group of the newest 50 and `Show all <n> in Archive`; rows use `statusBadge`, `statusTitle`, `useSessionRowMenu` | `src/renderer/src/chats/ChatsSection.tsx:36-99`; `src/renderer/src/chats/model.ts:10-31` | The operator rows reuse the same markup and rules. |
| Assistant chats are chats with `assistant === true`, listed in Chats with an icon; the header icon calls `openAssistant()`, hidden while `remote.showsHost` | `ChatsSection.tsx:56-62`, `:72`; `chats/model.ts:77-79` | Part c moves both. |
| `openAssistant()` selects the open Assistant chat, else starts one | DECISIONS 1710; `src/renderer/src/overview/OverviewProvider.tsx:208-212` | The `Dozer` row calls it. |
| `ASSISTANT_TITLE = 'Dozer Assistant'`, used for the row title, the dialog title and the starter name of sessions it starts | `src/shared/assistant.ts:2`; `grep -rn ASSISTANT_TITLE src` (8 hits) | Part c changes the constant to `'Dozer'` (P18; amends 1732). |
| A space row has a caret, the name, an action button and a menu button (`sp-head`, `sp-expand`, `sp-name`, `sp-act`) | `src/renderer/src/spaces/SpacesSection.tsx:80-110` | The operator row uses the same classes. |
| The session header's sub line is `<profile> · <account> · <folder>` for a project session | `src/renderer/src/overview/SessionView.tsx:208-224` | A conversation shows `<profile> · <operator>` (P21). |
| `hasTerminal` gates the Files and Terminal bodies; `panelTabsFor` decides the tabs (after 209 with `schedules`) | `SessionView.tsx:92-96`; `src/renderer/src/browser/browserModel.ts:16-20`; `docs/slices/209-schedules-tab.md` B2 | New input `operator` (P7). |
| A profile's icon is one grapheme (emoji or letter) and its colour `#rrggbb`; `runsClaudeCode(account)` is true for Claude and Local model accounts | `src/main/profiles/store.ts:70-73`; `src/renderer/src/profiles/validation.ts:29`, `:58`; `src/shared/provider.ts:35-39` | Same rules for an operator; the profile filter. |
| Routes are `{ kind: string; ... }`, switched in `App.tsx`; Settings is a list of cards | `src/renderer/src/shell/store.ts:8-12`; `src/renderer/src/App.tsx:29-44`; `src/renderer/src/shell/SettingsScreen.tsx:163-186` | Route `{ kind: 'operator', operatorId }`; a `Removed operators` card. |
| IPC groups are `API_GROUPS`; a group is registered by `registerGroup`; every method and event must be in a list of `remoteClasses.ts` (a test fails otherwise) | `src/shared/ipc.ts:4`; `src/main/ipc/schedules.ts:20-22`; `src/shared/remoteClasses.ts:1-45` | Group `operators`, `'operators:*'` in `LOCAL`, `'operators:changed'` in `EVENT_LOCAL` (P12). |
| The Scheduled section labels a group by its folder name | `src/renderer/src/schedules/groups.ts:40-62` | A group whose folder is an operator's shows the operator's name (P10). |
| Probes refuse real homes and a run inside a session with `refuseReal` and `refuseInSession`, and need `--live` | `scripts/probe-skip-question.ts:12-30`, `:40`, `:65-72` | The probe of B3 is built the same way. |
| The newest migration is `021_dozer.ts` | `ls src/main/db/migrations` | This slice adds no migration: a conversation belongs to an operator by its folder. |

## Behaviour

### B1 The operator record (210a)

1. `src/main/operators/store.ts`: `<DOZER_HOME>/operators.json`, `{ "version": 1, "operators": [...] }`, written to `operators.json.tmp` with mode
   0600 and renamed, as `ProfileStore.save`. A missing file is an empty list; a file that does not parse is renamed to `operators.json.broken`
   (overwriting an older one) and treated as empty, with a `warn` log line. Records are kept forever; Remove sets `removedAt`.
2. Fields: see `Operator` in Interfaces. `homePath` is a real path. `icon` and `color` are `null` for "as the profile".
3. `src/shared/operators.ts`: `homeKeyOf(path)` strips trailing separators and cuts a Claude worktree (`/.claude/worktrees/` or its backslash
   form) to its repo, exactly as `spaceKeyOf` in `src/renderer/src/schedules/groups.ts:22-30`. `operatorOfPath(operators, path)` is the first
   operator with `removedAt === null` and `homePath === homeKeyOf(path)`, else `undefined`.
4. A session belongs to an operator when `operatorOfPath` finds one for its `projectPath`. Nothing is stored on the session (P5).

### B2 Rules and calls (210a, `src/main/operators/validate.ts`, `service.ts`, `home.ts`)

Every call returns `{ ok: true, operator }` or `{ ok: false, error }` with the literal texts below; each successful change emits
`operators:changed` with the full list.

1. **Name** (P11): trimmed; empty `Give it a name.`; over 40 characters `Names can be 40 characters at most.`; equal, ignoring case, to another
   operator with `removedAt === null` or to `Dozer`: `Another operator is already called <name>.`
2. **Profile** (P3): must exist and not be deleted, else `Profile not found.`; its account must satisfy `runsClaudeCode`, else
   `Operators run on a Claude or Local model profile.`
3. **Icon**: `null` or exactly one grapheme, else `One emoji or one letter.` **Colour**: `null` or `#rrggbb`, else `Pick a colour.`
4. **Instructions** (P13): at most 20,000 characters (`INSTRUCTIONS_MAX = 20_000`), else `Instructions can be 20,000 characters at most.` Stored as typed.
5. **Folder at create** (P4, P8). Without `existingFolder`: `makeHome(id)` makes `<DOZER_HOME>/operators/<id>/` (0700, recursive) and stores its
   real path; `homeKind: 'dozer'`. With `existingFolder`: resolve it with `realpathSync`; refuse in this order: it does not exist or is not a
   directory `Folder not found.`; it is the chat folder `This folder belongs to chats.`; it is `DOZER_HOME` or inside it
   `This folder is part of Dozer's own data.`; `operatorOfPath` finds an operator `This folder already belongs to <name>.` Else store it;
   `homeKind: 'existing'`. Dozer writes nothing into either folder in this slice.
6. `showFiles` (P7) defaults to `false` for `'dozer'` and `true` for `'existing'`.
7. `update(id, changes)` (P9): `name`, `icon`, `color`, `profileId`, `instructions`, `showFiles`, each by the rules above. `homePath` and
   `homeKind` cannot change. A removed operator: `This operator was removed.`
8. `remove(id)` (P14): count the sessions with `origin === 'dozer'`, `status !== 'done'` and `operatorOfPath === this`. More than zero:
   `Mark its <n> open conversations Done first.` (`Mark its 1 open conversation Done first.` for one). Else set `removedAt` to now. Nothing on
   disk changes.
9. `restore(id)`: the name rule and the folder rule `This folder already belongs to <name>.` are checked again; then `removedAt = null`. A
   deleted profile does not block a restore.
10. `startConversation(id, request?)`: removed `This operator was removed.` (thrown); a deleted or missing profile `Profile not found.`
    (thrown); for `'dozer'` the folder is made again when missing; then `sessionManager().start({ profileId, projectPath: homePath,
    firstMessage: request?.firstMessage })` and its summary is returned.
11. Removing an operator, or restoring one, changes which folders are spaces (B4) with no further step.

### B3 Instructions in the system prompt (210a)

1. **Probe first.** `scripts/probe-operator-prompt.ts`, built as `scripts/probe-skip-question.ts` (`refuseReal`, `refuseInSession`, exit 2 with
   `needs --live on a logged-in Test-* account` without `--live`). On a `Test-*` account in a scratch `DOZER_HOME` and a scratch cwd it runs:
   - R1: a session with `systemPrompt: { type: 'preset', preset: 'claude_code', append: 'End every reply with the single word PINEAPPLE.' }` and
     the prompt `Say hello.`: the reply ends with `PINEAPPLE`.
   - R2: the `tools` of that session's init message contain `Bash` (the preset keeps Claude Code's own prompt and tools).
   - R3: the same session resumed with the append `End every reply with the single word MANGO.` and the prompt `Say hello again.`: prints which
     word the reply ends with (informational; the SDK comment predicts `PINEAPPLE`).
   It prints `R1 PASS|FAIL`, `R2 PASS|FAIL`, `R3 <word>` and exits 0 when R1 and R2 pass, else 1. The coder writes the result into
   `docs/SDK-FACTS.md` (a row for `systemPrompt` preset with append, and the R3 observation). If R1 or R2 fails the part stops with BLOCK.
   **Done (waldo, 2026-12-23): `R1 PASS`, `R2 PASS`, `R3 PINEAPPLE`.** The script is on main and its result is in `docs/SDK-FACTS.md`
   ("Operator probes"); the coder of 210a neither writes nor runs it and goes on with step 2. R3: do not count on a resumed conversation
   following changed instructions.
2. `src/shared/operators.ts`: `operatorAppend(op)` is `` `You are ${op.name}, an operator in Dozer: a personal assistant of the user.` `` and, when
   `op.instructions.trim() !== ''`, a blank line and the instructions as typed (P19).
3. `manager.ts`, where the launch options are built (`:2567-2582`): new optional dep `operatorOf?: (projectPath: string) => Pick<Operator, 'name' |
   'instructions'> | undefined`. When the session is not a chat and `operatorOf(summary.projectPath)` returns an operator, the options get
   `systemPrompt: { type: 'preset', preset: 'claude_code', append: operatorAppend(operator) }`. This holds for a conversation, a nested session
   in the folder and a scheduled run in the folder. Any other session is unchanged (no `systemPrompt` key).
4. `src/main/sessions/singleton.ts` wires `operatorOf` to `(path) => operatorOfPath(operatorStore().list(), path)`.
5. A conversation is otherwise a project session: its tools, cards, link tools and schedule tools are the ones a session in that folder gets
   today (P10).

### B4 Operator folders are not spaces (210a)

1. `buildSpaces` options get `isOperatorHome?: (path: string) => boolean`. A session or project whose key satisfies it is skipped where
   `isChat` is checked (`buildSpaces.ts:80`, `:89`). A worktree whose `parent` satisfies it is skipped too (`:104-112`), so the parent never
   returns as a space.
2. `spaces/service.ts` passes the option through; `spaces/instance.ts` sets it to
   `(path) => operatorOfPath(operatorStore().list(), path) !== undefined`.
3. A folder under `<DOZER_HOME>/operators/` whose operator is removed is still not a space: `isOperatorHome` is also true for a path equal to or
   inside `paths.operatorsDir()`. An `'existing'` folder of a removed operator is a space again (P8).

### B5 The Operators section (210b, `src/renderer/src/operators/`)

1. `useOperators()`: `api.operators.list()` once, then every `operators:changed`, as `useSchedules`.
2. `model.ts`, `operatorEntries(operators, summaries, profiles, accounts, authByAccount)`: one entry per operator with `removedAt === null`,
   sorted by name (case-insensitive, then id):
   - `live`: summaries with `operatorOfPath === operator`, no `scheduleId`, not a child of a scheduled run, `origin === 'dozer'` and
     `status !== 'done'`, newest activity first (the order rule of `chats/model.ts:13-23`);
   - `done`: the other summaries of the folder under the same two exclusions, newest first, cut to `OPERATOR_DONE_LIMIT = 50`; `doneCount` the total;
   - `waiting`: the number of `live` with `status === 'waiting'`; `unread`: one of `live` has `unread` (P17);
   - `warning`: `Profile deleted` when the profile is missing or deleted; else `Account needs login` when the profile's account has the auth
     state `needs_login`; else `null`;
   - `icon` and `color`: the operator's, else the profile's, else `null`.
3. `OperatorsSection` is `null` while `remote.showsHost` (P12). Else `<nav className="sp-section operators-section" aria-label="Operators">`:
   - header: `<SectionToggle id="operators" label="Operators" count={entries.length} />` and an icon button `New operator` (title and
     aria-label) that opens the dialog of B6;
   - folded section: nothing more;
   - per entry a block `sp-space`: a head `sp-head` (`selected` while the route is this operator's screen) with a caret button
     (`aria-label` `Expand <name>` or `Collapse <name>`), the icon (`ProfileIcon` drawing), the name in `sp-title`, the badge, and two
     `sp-act` buttons: `New conversation with <name>` (calls `api.operators.startConversation(id)` and selects the session; disabled with the
     warning as title when `warning !== null`) and `Settings of <name>` (selects the route of B7). A click on the name toggles the fold;
   - the badge (P17): `waiting > 0` shows `<span className="section-count" title="<n> waiting">` with the number; else `unread` shows
     `<span className="panel-tab-dot" aria-label="Unread" />`; else nothing. It shows folded and unfolded;
   - a warning shows as `<span className="sch-warn" title="<warning>">!</span>` after the name;
   - unfolded: the `live` rows, then `Done (<doneCount>)` folded, its rows, and `Show all <doneCount> in Archive` when `doneCount > 50`, with
     the markup and handlers of `ChatsSection.tsx:68-99` (`archiveRouteOf({ path: homePath, worktreePaths: [] })`);
   - no own operators: nothing under the header (part c adds the built-in row and the note).
4. Fold per operator: unfolded by default, the folded ids kept in localStorage `dozer.sidebar.operatorsFolded` (a JSON array of ids, sorted;
   bad JSON is an empty set). Selecting a conversation of a folded operator unfolds it.
5. `Slots.tsx`, `TreeSlot` (P16): `OperatorsSection`, `SpacesSection`, `ChatsSection`, `ScheduledSection`, `RemoteSection`. Nothing else about
   the three lower sections changes. `sidebarSections.ts`: the id `'operators'` is added first in the type and in `SIDEBAR_SECTIONS`.
6. `useSpaces` also schedules a reload on `operators:changed`.
7. `schedules/groups.ts`: `scheduledGroups(entries, nameOf?)` with `nameOf?: (key: string) => string | null`; a group whose `nameOf(key)` is a
   string uses it as its label. `ScheduledSection` passes `(key) => operatorOfPath(operators, key)?.name ?? null`.

### B6 The New operator dialog (210b, `NewOperatorDialog.tsx`, P3)

1. Title `New operator`. Fields in this order: `Name` (text, focused), `Profile` (a select of the profiles that are not deleted and whose
   account satisfies `runsClaudeCode`, by name; preselected: the default profile when it is in the list, else the first), `Icon` (one emoji or
   letter, empty by default), `Colour` (the swatches of the profile form plus `As the profile`, the default), `Instructions` (a textarea, empty).
2. A fold `Advanced` (closed): a checkbox `Use an existing folder`, and when ticked a path line with `Browse…` (`api.sessions.pickFolder`).
   Under the checkbox: `Leave this off and Dozer keeps the operator's files itself.`
3. Buttons `Create` and `Cancel`. `Create` calls `api.operators.create`; an error shows in `<p className="form-error">` and the dialog stays.
   On success the dialog closes, `api.operators.startConversation(id)` runs and its session is selected.
4. With no fitting profile the select is empty, `Create` is disabled and the line `Operators run on a Claude or Local model profile.` shows.

### B7 The operator's screen (210b, `OperatorScreen.tsx`, route `{ kind: 'operator', operatorId }`)

1. Fields: `Name`, `Profile` (the select of B6; a deleted profile shows an empty select and the line `Pick a profile.`), `Icon`, `Colour`,
   `Instructions` with the note `New conversations use these instructions. A conversation that is already open keeps the ones it started
   with.` (P13), and the switch `Show Files and Terminal` (P7).
2. A facts line `Folder`: `Files kept by Dozer` for `'dozer'`, else the path (P4).
3. Buttons: `Save` (enabled when something changed; calls `api.operators.update`; errors in `form-error`), `New conversation`, `Remove`.
4. `Remove` (P14): with open conversations the button is disabled and `Mark its <n> open conversations Done first.` shows beside it. Else it
   asks `Remove <name>? Its conversations and files are kept; you can bring it back in Settings.` with `Remove` and `Cancel`; on success the
   route goes to `home`.
5. An unknown or removed id shows `This operator was removed.`
6. `App.tsx`: `case 'operator'` renders `<OperatorScreen key={operatorId} operatorId={operatorId} />`.

### B8 A conversation in view (210b, `SessionView.tsx`)

1. `operator = inline === undefined && !isChat ? operatorOfPath(operators, summary.projectPath) : undefined`.
2. With an operator the sub line is `<profile name> · <operator name>` (the profile in the `sv-chip`, `Unknown profile` when missing), and the
   placeholder of an empty conversation is `Message <operator name>` (P21).
3. `hasTerminal` also requires `operator === undefined || operator.showFiles`.
4. `panelTabsFor` gets the optional input `operator?: { showFiles: boolean }`: when given with `showFiles === false`, `'files'` and
   `'terminal'` are left out (P7). The other tabs follow the existing rules, so such a conversation has Overview, Browser (when offered) and
   Schedules.

### B9 Removed operators (210b, `RemovedOperatorsCard.tsx`, P14)

A card in `SettingsScreen.tsx` after `AssistantCard`, rendered only when an operator has `removedAt !== null`: heading `Removed operators`, one
row per operator (newest removal first) with its name, `Removed <date>` (`toLocaleDateString`) and a button `Restore` that calls
`api.operators.restore`; an error shows under the row.

### B10 The built-in operator Dozer (210c, P2, P18)

1. `ASSISTANT_TITLE` becomes `'Dozer'` (amends decision 1732: one fixed name, now `Dozer`).
2. `chats/model.ts`, `chatsOf`: summaries with `assistant === true` are left out. `ChatsSection.tsx`: the Assistant icon button and
   `AssistantRowIcon` are removed.
3. `operators/model.ts`: `dozerChats(summaries, chatFolder)` gives `live`, `done` (newest 50) and `doneCount` of the chats with
   `assistant === true`, by the rules of `chatsOf`.
4. `OperatorsSection` draws a fixed first block before the entries: the Assistant glyph (`ActionIcon kind="assistant"`), the name `Dozer`, the
   badge by the rule of B5.3 over its live chats, no `sp-act` buttons, its chats under it as in B5.3 (row title `Dozer`). A click on the name
   calls `openAssistant()`. It cannot be folded away, renamed or removed. The header count is the own operators plus one.
5. With no own operator the section shows, under the `Dozer` block, `<p className="sidebar-note">Dozer is your first operator. Press + to make
   your own.</p>`
6. Everything else about the Assistant is unchanged: its account dialog, its tools and cards, its Settings card, its banner, its read-only
   state on a host, and its place in the Agents screen (decisions 1699-1738, 1942).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
export type OperatorId = string
export interface Operator {
  id: OperatorId
  name: string
  /** One grapheme, or null for the profile's icon. */
  icon: string | null
  /** `#rrggbb`, or null for the profile's colour. */
  color: string | null
  profileId: ProfileId
  /** Real path of the operator's folder. */
  homePath: string
  homeKind: 'dozer' | 'existing'
  instructions: string
  showFiles: boolean
  createdAt: IsoDate
  removedAt: IsoDate | null
}
export interface NewOperator { name: string; profileId: ProfileId; icon?: string | null; color?: string | null; instructions?: string; existingFolder?: string }
export interface OperatorChanges { name?: string; profileId?: ProfileId; icon?: string | null; color?: string | null; instructions?: string; showFiles?: boolean }
export type OperatorResult = { ok: true; operator: Operator } | { ok: false; error: string }
// in DozerApi:
  /** Slice 210: operators. Main validates every argument. */
  operators: {
    /** Every operator, removed ones included. */
    list(): Promise<Operator[]>
    create(input: NewOperator): Promise<OperatorResult>
    update(id: OperatorId, changes: OperatorChanges): Promise<OperatorResult>
    remove(id: OperatorId): Promise<OperatorResult>
    restore(id: OperatorId): Promise<OperatorResult>
    startConversation(id: OperatorId, request?: { firstMessage?: string }): Promise<SessionSummary>
  }
// in DozerEvents:
  'operators:changed': Operator[]

// src/shared/operators.ts
export const OPERATOR_NAME_MAX = 40
export const INSTRUCTIONS_MAX = 20_000
export const BUILT_IN_NAME = 'Dozer'
export function homeKeyOf(path: string): string
export function operatorOfPath<T extends Pick<Operator, 'homePath' | 'removedAt'>>(operators: readonly T[], path: string): T | undefined
export function operatorAppend(op: Pick<Operator, 'name' | 'instructions'>): string

// src/main/platform/paths.ts
operatorsFile: (env?) => join(dozerHome(env), 'operators.json')
operatorsDir: (env?) => join(dozerHome(env), 'operators')
operatorDir: (operatorId: string, env?) => join(dozerHome(env), 'operators', operatorId)

// src/main/operators/
export class OperatorStore { list(): Operator[]; get(id): Operator | undefined; add(op: Operator): void; patch(id, changes: Partial<Operator>): Operator }
export function operatorStore(): OperatorStore                         // instance.ts, the one store of the running app
export function makeHome(id: OperatorId, env?: NodeJS.ProcessEnv): string // home.ts
export function checkExistingFolder(path: string, deps: { chatFolder: string; dozerHome: string; operators: readonly Operator[] }): { ok: true; realPath: string } | { ok: false; error: string }
export function createOperatorService(deps: OperatorServiceDeps): DozerApi['operators']   // service.ts

// src/main/spaces/buildSpaces.ts options
isOperatorHome?: (path: string) => boolean

// src/renderer/src/browser/browserModel.ts
export function panelTabsFor(input: { chat: boolean; claude: boolean; terminal: boolean; browserEnabled: boolean; schedules?: boolean; operator?: { showFiles: boolean } }): PanelTab[]

// src/renderer/src/operators/model.ts
export const OPERATOR_DONE_LIMIT = 50
export interface OperatorEntry { operator: Operator; icon: string | null; color: string | null; live: SessionSummary[]; done: SessionSummary[]; doneCount: number; waiting: number; unread: boolean; warning: string | null }
export function operatorEntries(operators: readonly Operator[], summaries: readonly SessionSummary[], profiles: readonly Profile[], accounts: readonly Account[], authByAccount: Record<AccountId, AccountStatus>): OperatorEntry[]
export function dozerChats(summaries: readonly SessionSummary[], chatFolder: string): { live: SessionSummary[]; done: SessionSummary[]; doneCount: number }   // 210c
```

## Decisions

Followed: 46 (JSON store), 62 and 63 (profile, account, setup), 77 and 112 (a space is a folder), 80 (no secret on argv), 92 (foldable
sections), 1040 (Remove changes nothing on disk), 1174 (cards in Settings), 1699-1738 (the Assistant's rules), 1726 (no Assistant on a host).
Amended: 1028 (the order of the sidebar, P16), 1710 and 1732 (the Assistant is reached from the Operators section and is called `Dozer`, P2 and P18).

Asked of waldo (2026-12-22), released as decisions 2344-2373 (P1 = 2344 ... P30 = 2373):

- **P1** The concept is called **Operator**. An operator is a new record: free name, icon, one profile, one folder, instructions. Spaces and
  profiles stay as they are.
- **P2** Today's Dozer Assistant becomes the fixed first operator and gains nothing else. Its icon leaves the Chats header and its chats leave
  the Chats list; both show under its row.
- **P3** The dialog asks Name and Profile; icon, colour, instructions and "Use an existing folder" are optional. Create opens a first
  conversation. This spec offers Claude and Local model profiles.
- **P4** Dozer makes the operator's folder itself; an existing folder is an advanced choice. The user never needs to see a path.
- **P5** With an existing folder, all sessions of that folder show under the operator, whatever their profile. Scheduled runs stay in Scheduled.
- **P6** A conversation is a full session in the operator's folder on its profile; an operator has many.
- **P7** Its right panel has no Files and no Terminal, unless the operator's switch `Show Files and Terminal` is on (default on for an existing folder).
- **P8** One operator per folder. An existing folder leaves the Spaces section and returns there when the operator is removed.
- **P9** Name, icon, colour, instructions and profile can be changed; a new profile holds for new conversations. The folder is fixed.
- **P10** A conversation has the tools of any project session today (linked sessions, schedules in its own folder), with today's cards.
- **P11** Names are free, 1 to 40 characters, unique ignoring case; `Dozer` is taken; a removed operator's name is free again.
- **P12** No Operators section while the window shows another Mac.
- **P13** Instructions: at most 20,000 characters, with the note that open conversations keep the ones they started with.
- **P14** Remove is refused while conversations are open; it hides the operator and keeps everything. A Settings card `Removed operators` restores it.
- **P15** No keyboard shortcut for a new conversation.
- **P16** Sidebar order: Operators, Spaces, Chats, Scheduled, Remote. Order only; nothing else about the three lower sections changes.
- **P17** The row badge is the number of waiting conversations, else a dot for unread, else nothing.
- **P18** The texts of this spec, the built-in operator's name `Dozer` included.
- **P19** The system prompt gets the name line, then the instructions.
- **P20** The four extra error texts: `Operators run on a Claude or Local model profile.`, `Profile not found.`, `This operator was removed.`,
  `Pick a profile.`
- **P21** A conversation's header reads `<profile> · <operator>` and its empty message box `Message <operator>`.
- **P22** Three parts in order: main, renderer, the built-in Dozer with guide and changelog.
- **P23** The coder writes the probe for the appended system prompt; waldo runs it once on a `Test-*` account before 210a lands.
- **P24** Model, effort and permission mode of a conversation are the profile's defaults.
- **P25** Out of scope here: gardeners (shared skillsets and agents), group conversations, messages between operators, event triggers.
- **P26** Later specs, in order: memory; reach (spaces list as allow list, "Always allow", schedule ownership, settings by chat, caps of 5
  open started sessions and 20 schedules as changeable defaults); schedules on Codex and Copilot; operators on Codex and Copilot; remote operators.
- **P27** The user guide gets a page `Operators`; the changelog line below.
- **P28** An operator's row starts unfolded; the fold is remembered.
- **P29** A damaged `operators.json` is set aside as `operators.json.broken` and Dozer starts with no own operators; nothing else is touched.
- **P30** The small texts `Pick a colour.`, `As the profile` and `Removed <date>`.

## Tests (Red first)

210a, `tests/operatorsShared.test.ts` (pure):

- `homeKeyOf('/a/op/')` → `'/a/op'`; `homeKeyOf('/a/op/.claude/worktrees/w')` → `'/a/op'`; `homeKeyOf('C:\\a\\op\\.claude\\worktrees\\w')` → `'C:\\a\\op'`.
- `operatorOfPath`: an operator at `/a/op` is found for `/a/op/` and for its worktree; a removed one is not; `/a/other` → undefined.
- `operatorAppend({ name: 'Tank', instructions: '' })` → `'You are Tank, an operator in Dozer: a personal assistant of the user.'`; with
  instructions `Answer in Dutch.` → that line, a blank line, `Answer in Dutch.`; instructions of only spaces → the line alone.

210a, `tests/operatorsStore.test.ts` (temp `DOZER_HOME`):

- no file: `list()` is `[]`; `add` then a new store on the same home lists the operator; the file mode is 0600 (skip on win32).
- a file holding `not json`: `list()` is `[]` and `operators.json.broken` exists.
- `patch` of `removedAt` keeps the record in `list()`.

210a, `tests/operatorsValidate.test.ts` (pure, temp dirs for folders):

- names: `''` and `'  '` → `Give it a name.`; 41 characters → the 40 text; `tank` beside a live `Tank` → `Another operator is already called tank.`;
  beside a removed `Tank` → ok; `dozer` → `Another operator is already called dozer.`
- profile: unknown id and a deleted profile → `Profile not found.`; a Codex account's profile → `Operators run on a Claude or Local model
  profile.`; a Local model profile → ok.
- icon `ab` → `One emoji or one letter.`; colour `red` → `Pick a colour.`; instructions of 20,001 characters → the 20,000 text; 20,000 → ok.
- `checkExistingFolder`: a missing path and a file → `Folder not found.`; the chat folder → `This folder belongs to chats.`; `DOZER_HOME` and a
  folder inside it → `This folder is part of Dozer's own data.`; another operator's home, and a symlink to it → `This folder already belongs to
  <name>.`; a fresh temp dir → `{ ok: true, realPath }` with the resolved path.

210a, `tests/operatorsService.test.ts` (temp `DOZER_HOME`, fake session manager and profile list):

- `create` without a folder: `homeKind` `'dozer'`, `showFiles` false, the folder exists under `<home>/operators/<id>` with mode 0700 (skip on
  win32) and is empty; `operators:changed` was emitted once.
- `create` with an existing folder: `homeKind` `'existing'`, `showFiles` true, no file was written into it.
- `update` with `homePath` in the changes leaves `homePath` unchanged; `update` of a removed operator → `This operator was removed.`
- `remove` with two open sessions in the folder → `Mark its 2 open conversations Done first.`; with one → the singular text; with none (a Done
  one present) → ok and `removedAt` set, the folder still there.
- `restore` when another live operator took the name → the name error; else `removedAt` null.
- `startConversation`: calls `start` with `{ profileId, projectPath: homePath, firstMessage }`; on a removed operator throws `This operator was
  removed.`; with a deleted profile throws `Profile not found.`; a `'dozer'` folder that was deleted is made again first.

210a, `tests/operatorsPrompt.test.ts` (the harness of `tests/sessionsAssistant.test.ts`):

- a session in an operator's folder: `options.systemPrompt` equals `{ type: 'preset', preset: 'claude_code', append: operatorAppend(op) }`.
- a session in another folder: `options` has no `systemPrompt` key.
- a chat and the Assistant keep their string prompts when the chat folder is not an operator home.
- a scheduled run in the operator's folder gets the same `systemPrompt` as the first test.

210a, `tests/operatorsSpaces.test.ts` (pure `buildSpaces`):

- sessions in `/a/op` and `/a/proj` with `isOperatorHome` true for `/a/op` → one space, `/a/proj`.
- a project row for `/a/op` alone → no space.
- a worktree session `/a/op/.claude/worktrees/w` classified as a worktree of `/a/op` → no space.
- without the option the same input gives two spaces (the existing behaviour).

210b, `tests/operatorsModel.test.ts` (pure): order by name ignoring case; a removed operator gives no entry; `live` excludes Done, scheduled
runs and children of runs; `done` is cut to 50 with `doneCount` 51; `waiting` 2 with two waiting conversations; `unread` true with one unread;
`warning` `Profile deleted`, `Account needs login`, null; icon and colour fall back to the profile's.

210b, `tests/operatorsSection.test.ts` (static markup): header `Operators` with the count; a row with `New conversation with Tank` and `Settings
of Tank`; a waiting entry shows `section-count` with `2`; an unread one shows the dot; a warning disables the conversation button and shows `!`;
`showsHost` renders nothing.

210b, `tests/operatorsDialog.test.ts` (static markup): the five labels in order; the profile select lists a Claude and a Local model profile
and not a Codex one; with no fitting profile `Create` is disabled and the profile line shows; the Advanced hint text is present.

210b, `tests/operatorsScreen.test.ts` (static markup): the note under Instructions; `Files kept by Dozer` for `'dozer'` and the path for
`'existing'`; with 2 open conversations `Remove` is disabled and the text shows; a deleted profile shows `Pick a profile.`; an unknown id
shows `This operator was removed.`

210b, `tests/operatorsRemovedCard.test.ts`: no removed operator → empty markup; one → `Removed operators`, its name and `Restore`.

210b, appended: `tests/browserPanelTabs.test.ts`: `operator: { showFiles: false }` with `schedules: true` on Claude with the browser →
`['overview', 'browser', 'schedules']`; `showFiles: true` → all five. `tests/schedulesGroups.test.ts`: `nameOf` returning `Tank` for a key →
that group's label is `Tank`. `tests/sidebarSections.test.ts`: `'operators'` round-trips through `serializeCollapsed` and `parseCollapsed`.

210c, `tests/operatorsBuiltIn.test.ts`: `chatsOf` leaves out an `assistant` chat; `dozerChats` returns it; `ASSISTANT_TITLE === 'Dozer'`; the
section markup starts with a `Dozer` block without `sp-act` buttons; with no own operator the note `Dozer is your first operator. Press + to
make your own.` is present, with one it is absent.

**Mutations:** 210a: in `checkExistingFolder`, drop the `realpathSync` step; the test `a symlink to it` must fail. 210b: in `operatorEntries`,
drop the `scheduleId` exclusion; the test `live excludes ... scheduled runs` must fail. 210c: in `chatsOf`, keep assistant chats; the test
`chatsOf leaves out an assistant chat` must fail.

## Smoke

```
S=$(cd "$(mktemp -d)" && pwd -P)   # the real path: on macOS mktemp gives /var/folders, a link to /private/var/folders (slice 218)
DOZER_HOME=$S/home DOZER_FAKE_SDK=1 DOZER_TEST_COPY=1 scripts/smoke.sh   # scratch --user-data-dir, TEST COPY banner
```

1. Profile `Test-Op` (fake SDK). The sidebar starts with `Operators`, then `Spaces`, `Chats`, `Scheduled`. After 210c the section shows `Dozer`
   and the note.
2. Press `New operator`: name `Tank`, profile `Test-Op`, `Create`. A conversation opens with the header `Test-Op · Tank` and the box
   `Message Tank`; its panel has no Files and no Terminal. `ls $S/home/operators` shows one folder; `Spaces` has no new row.
3. Send a message; the row `Tank` shows the conversation. Open `Settings of Tank`: `Folder` reads `Files kept by Dozer`. Type instructions, `Save`.
4. Press `Remove`: disabled with `Mark its 1 open conversation Done first.` Mark the conversation Done, `Remove`, confirm: `Tank` leaves the
   sidebar. Settings shows `Removed operators` with `Tank`; `Restore` brings it back with its Done conversation.
5. `mkdir $S/work`; start a normal session there (it shows under Spaces). New operator `Link`, Advanced, `Use an existing folder`, `$S/work`:
   `work` leaves Spaces and its session shows under `Link`; `Show Files and Terminal` is on and the panel has both tabs. Remove `Link` (after
   Done): `work` is back under Spaces.
6. New operator with the name `tank`: `Another operator is already called tank.`
7. After 210c: click `Dozer`: the Assistant chat opens (first its account dialog); the Chats header has no Assistant icon and the chat is not
   listed under Chats.

**Manual steps for waldo:** run `scripts/probe-operator-prompt.ts --live` once on a logged-in `Test-*` account in a scratch `DOZER_HOME`, from a
normal Terminal window (the script prints its exact command line in its header), and give the three result lines to the coder of 210a.
Done on 2026-12-23 (B3.1); nothing is left for waldo before 210a.

## User guide and changelog

All in part 210c.

`docs/user/operators.md` (new), sections `What it is`, `How to use it`, `Limits`, `Tips`, written for users:

- What it is: an operator is your own assistant: a name, an icon, a profile (so an account, skills and connectors), instructions, and
  conversations of its own. Dozer keeps its files. **Dozer**, the first operator, knows this guide (see the page on the Dozer operator).
- How to use it: `New operator` in the **Operators** header; Name and Profile; Create opens the first conversation; the two buttons on a row;
  the screen with Instructions and `Show Files and Terminal`; Remove and **Removed operators** in Settings; Advanced, `Use an existing folder`.
- Limits: Claude and Local model profiles only; one operator per folder; instructions reach new conversations; no Operators section while the
  window shows another Mac; an operator cannot be moved to another folder.
- Tips: one job per operator; put house rules in the profile and the job in the instructions.

`docs/user/assistant.md`: the title becomes `# Dozer, the built-in operator`; `Dozer Assistant` becomes `Dozer` throughout; step 1 becomes
`Click **Dozer** in the **Operators** section.`; step 3's "in the **Chats** section" becomes "under **Dozer** in the **Operators** section".

`docs/user/chats.md`: remove the sentences about the Assistant icon in the Chats header and about Assistant chats in the list.
`docs/user/spaces.md`: add `A folder you gave to an operator is not listed here; it shows under that operator.`
`docs/user/getting-started.md`: where the sidebar is described, the order becomes Operators, Spaces, Chats, Scheduled, Remote.

`CHANGELOG.md`, under `## Unreleased`:

```
- New: Operators. An operator is your own assistant with a name, a profile, instructions and its own conversations. The Dozer Assistant is now the operator "Dozer", and the sidebar starts with Operators and Spaces.
```

## Files

- 210a owns `src/main/operators/**` (`store.ts`, `instance.ts`, `home.ts`, `validate.ts`, `service.ts`), `src/main/ipc/operators.ts`,
  `src/shared/operators.ts`, `scripts/probe-operator-prompt.ts` and its six test files. Edits: `src/main/ipc/index.ts` (register),
  `src/main/platform/paths.ts` (three keys), `src/main/sessions/manager.ts` (dep `operatorOf`, the `systemPrompt` branch),
  `src/main/sessions/singleton.ts` (wiring), `src/main/spaces/{buildSpaces,service,instance}.ts` (the option), `docs/SDK-FACTS.md` (the probe's result).
  Shared: `contracts.ts` (add-only), `ipc.ts` (`'operators'` in `API_GROUPS`), `remoteClasses.ts` (`'operators:*'` in `LOCAL`,
  `'operators:changed'` in `EVENT_LOCAL`).
- 210b owns `src/renderer/src/operators/**` (`useOperators.ts`, `model.ts`, `OperatorsSection.tsx`, `NewOperatorDialog.tsx`,
  `OperatorScreen.tsx`, `RemovedOperatorsCard.tsx`, `operators.css`) and its five test files. Edits: the files of `edits.210b`.
- 210c owns `docs/user/operators.md` and `tests/operatorsBuiltIn.test.ts`. Edits: the files of `edits.210c`.
- Shared by all: `docs/slices/STATUS.md` and `docs/slices/README.md` (their rows), `docs/DEVELOPMENT.md`.

## Done when

README rules, the `STATUS.md` rows `done`, the review by `dozer-reviewer` returned LAND for each part, then land. 210a lands only after the
probe result is in `docs/SDK-FACTS.md`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
