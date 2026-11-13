# Codex in Claunes: roadmap

Not a spec. It records the cut of the Codex series and what each later spec starts from, so the spec session after the live probe (M1
of slice 65) loses nothing. The decisions are waldo's, taken on 2026-11-13 and listed as P1-P31 in `docs/slices/65-codex-foundation.md`
(decisions 623-653 in `DECISIONS.md`; P<n> is 622 + n). The facts are in `docs/CODEX-FACTS.md`.

## What waldo asked for

Use the ChatGPT subscription inside Claunes: a Codex account in the Accounts list, Codex sessions that code in a space the way Claude
sessions do, and pictures. Plan today: ChatGPT Go; Plus if Go turns out not to be enough (P3).

## The seven specs (P22)

| # | Spec | State | Starts from |
|---|---|---|---|
| 1 | Foundation: pinned binary and probe | **slice 65**, written | nothing |
| 2 | Codex accounts and login | **slice 66**, written | 65, M1 |
| 3 | Codex sessions | not written; waits for the session probe (**slice 67**) and its live run by waldo | 2, 67 |
| 4 | Codex setup: MCP servers, instructions, skills, slash menu | not written | 3 |
| 5 | Codex pictures and plain chat | not written | 3 |
| 6 | Codex usage and right panel | not written | 3 |
| 7 | Codex history and archive | not written | 3 |
| 8 | Codex links and nested sessions | not written | 3 |

The Foundation of P22 is split in two: slice 65 (binary, probe) could be written before M1, the accounts and login half cannot. So
there are eight rows for seven features. Specs 4 to 8 depend only on 3 and can be coded in parallel where their files allow.

**Gate (P3, P25):** specs 2 to 8 are written only after `docs/CODEX-FACTS.md` holds `## Probe results, live mode`. If the live probe
says Go cannot run a turn, waldo upgrades to Plus and reruns it; the specs are then written against Plus.

## Rules that hold for every Codex spec

- `~/.codex` is never a target (P2): `buildCodexEnv()` refuses it; no session, login, logout or read.
- Claunes writes nothing into an account's Codex home (decisions 62, 63): no `config.toml`, no `AGENTS.md`, no `codex mcp add`, no
  `config/value/write`, no `config/batchWrite`. Configuration travels in `thread/start.config` over stdin.
- No secret on a command line (decision 80): the start arguments are the fixed list of slice 65, B5.
- Every Codex process starts with analytics, feedback and the update check off and both credential stores on `file` (P20, slice 65 B5).
- One app-server per session (P9), started on the first message, stopped with the session.
- Never `thread/delete`, never `chatgptAuthTokens`, never `danger-full-access`, never an approval answer that persists a rule
  (`acceptWithExecpolicyAmendment`, `applyNetworkPolicyAmendment`): "Allow for this session" maps to `acceptForSession` (decision 21).
- Tests use `tests/fakes/fakeCodex.ts` and temp folders; a real login is only ever waldo's (decision 114).
- The renderer keeps seeing `ChatEvent`, `SessionSummary` and `PermissionRequest` (`src/shared/contracts.ts`): a Codex runner translates
  into those, so the chat, tabs, Needs me, notifications and keep-awake work without a second UI.

## What the code looks like today (2026-11-13, commit ef0ae7e)

- `src/main/sessions/manager.ts` (about 1,800 lines) builds the Claude SDK's `Options` in `launch()` and reads SDK messages through
  `translate.ts`, `permissions.ts`, `tasks.ts`. The seam `SdkClient` (`sdkClient.ts`) is Claude-shaped. A Codex session needs its own
  runner beside it, chosen by the account's provider, sharing the state machine (`src/shared/sessionState.ts`), the event log and `publish()`.
- An account is Claude in these places: `Account.configDir`, `paths.accountConfigDir` (`accounts/<id>/claude`), `buildSessionEnv`
  (`CLAUDE_CONFIG_DIR`), `auth/status.ts` (`claude auth status --json`), `auth/login.ts` (`claude auth login --claudeai`),
  `archive/copy/roots.ts` and the copier (`<configDir>/projects`), `usage/adapter.ts` (`five_hour`, `seven_day`), `handover/**`,
  `terminal/service.ts` (the shell env), `files/service.ts` (the locked locations of decision 136).
- A Claunes session id IS the Claude session id. A Codex thread id is made by Codex, so a Codex session needs a stored thread id.
- `SessionSummary.permissionMode` and `Profile.defaultPermissionMode` hold Claude's modes; `ModelChoice` has no effort.
- `ContentBlock` has `text`, `thinking`, `tool_use`: no image block. The window's CSP already allows `img-src 'self' data:`.

## Per spec: decided, and still open

Open points are choices for waldo or facts for a probe. Nothing below is a rule until its spec says so.

### 2. Codex accounts and login

Decided: P2 (own home `~/.claunes/accounts/<id>/codex`), P4 (same list, a provider per account), P10 (browser login, one at a time,
warning about the ChatGPT app), P23 (Add account asks `Claude` or `Codex (ChatGPT)`; muted tag `Codex`), P24 (a profile may move between
providers; default model and mode reset with a note), P20 (the Telemetry switch is hidden for a profile on a Codex account).

From the probe: L-1 (the login flow and its events), L-2 (plan and email fields), L-10 (logout), D-3.

Open: the account check without a session (a short app-server asking `account/read`, how often; decision 18 says every 15 minutes);
what the login sheet shows (the URL, a copy button, the port warning text); what "needs login" means for Codex (an `account/updated` with
no auth, an `error` on a turn); account delete (the Codex home to the Trash, as decision 19); the wording of the plan (`go`, `plus`) in
`Profile · account · plan`; adding `~/.codex` and each Codex home's `auth.json` to the locked locations of decision 136. All of these
are settled in slice 66 (decisions 654-669), except the Terminal tab's shell, which moved to spec 3.

### 3. Codex sessions

Decided: P7 (default: edit in the folder, ask for the rest), P9, P11 (modes: default, Ask before every change, Plan if confirmed),
P12 (effort inside the model picker), P15 (Codex's thread name as the title), P17 (no handover).

From the probe: L-5 (streaming, token usage, thread name), L-6 (approval requests and decisions), D-4 and L-4 (models and efforts),
D-9 (plan mode), D-14 (shutdown).

Open: how the generated protocol types are kept (committed, generated at build, or a narrow hand-written subset checked against the
schema); the mapping of every thread item to a `ChatEvent` (commands, file changes with their diff, MCP calls, web search, reasoning);
the approval card's text per kind and whether a file change shows its patch; `item/tool/requestUserInput` as a question card;
`mcpServer/elicitation/request` and `item/permissions/requestApproval`; Stop (`turn/interrupt`, then the process); sending while a turn
runs (`turn/steer` or a queue); resume after a restart (`thread/resume` with the stored thread id); what an auth failure looks like;
out of usage (`rateLimitReachedType`) in Needs me; the Terminal tab's shell for a Codex session (`CODEX_HOME` set, credentials
scrubbed, decision 95; moved here from spec 2); attachments (images as `localImage`, text inline, everything else as a path, since
Codex has no document input); the mode names in the picker; where the stored thread id lives (a migration).

### 4. Codex setup

Decided: P6 (MCP servers of the profile and the account; `CLAUDE.md` as instructions; skills of `~/.claude/skills`), P13 (the `/` menu
lists Codex's skills; a pick is sent as a skill input).

From the probe: D-6 (MCP by `thread/start.config`), D-7 (extra skill roots, a Claude-format skill), D-8 (`CLAUDE.md` fallback and
`developerInstructions`).

Open: translating a Claude MCP config (`type`, `command`, `args`, `env`, `url`, `headers`) into Codex's keys, and what cannot be
translated; servers that need an OAuth login (hint only, as decision 113); the size limit of instructions (32 KiB by default); which
skills are hidden because they need Claude-only tools; the prefix a shared skill shows with; plugins (out of scope so far).

### 5. Codex pictures and plain chat

Decided: P8 (inline, Reveal in Finder, Save as; kept in the account's `generated_images`; archived with the session), P19 (a chat: web
search and pictures, read-only, MCP servers ask on each use), P5 (plain chat on a Codex account is in the first series).

From the probe: L-7 (how a picture arrives, where it is saved, whether Go may make one).

Open: the image block in `ChatEvent` (a path that main serves, never megabytes of base64 through IPC); the size shown and a click to
enlarge; picture input (attach an image to edit it); what a refusal on the plan looks like; how the chat folder and the sandbox combine;
the New chat dialog with accounts of both providers.

### 6. Codex usage and right panel

Decided: P5 (usage meter), P14 (Context as one bar, Connectors, Environment; no Tasks).

From the probe: L-3 and L-9 (the windows, their durations, what a turn and a picture cost), D-6 (`mcpServerStatus/list`).

Open: the labels of the windows (derived from `windowDurationMins`); credits; a usage figure for an idle account (a short app-server, as
decision 391); Reconnect for a connector (only if a call exists); what "until compaction" means for Codex.

### 7. Codex history and archive

Decided: P16 (read through the pinned binary; copy the raw files byte-exact as a backup), P5 (archive in the first series).

From the probe: L-8 (`thread/read`, `thread/turns/list`, the rollout file and its line types), D-11.

Open: the archive root layout for a Codex home (`sessions/` instead of `projects/`), what else is copied (`generated_images/`,
never `auth.json`, never the SQLite files or all of them); when the search index is filled; the cost and the time limit of the short
process that reads a session; Resume from the archive on a Codex account; sessions made outside Claunes in a Claunes Codex home.

### 8. Codex links and nested sessions

Decided: P5 (in the first series), P18 (reads across providers are allowed, with the notice naming the provider; masking as 370).

From the probe: D-10 (dynamic tools on `thread/start`).

Open: the route for Claunes' own tools into Codex (dynamic tools are experimental; the alternative is a small local MCP server that
Claunes starts per session); what happens when neither works (the series ships without links for Codex); nested sessions started by a
Codex parent (its profile, its mode, the start card of decision 585); a Claude parent's child is never Codex unless a later decision says so.

## Not in the series

Codex-to-Codex handover and any cross-provider handover (P17), Codex plugins and hooks, the Tasks section for Codex sub-agents (P14),
Codex's device-code login (P10), reading or importing `~/.codex` (P2), voice, Codex Cloud tasks, code review mode.
