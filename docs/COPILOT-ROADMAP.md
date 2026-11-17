# GitHub Copilot in Claunes: roadmap

Not a spec. It records the cut of the Copilot series and what each later spec starts from, so the spec session after the live probe
(M1 of slice 69) loses nothing. The decisions are waldo's, taken on 2026-11-15 and listed as P1-P19 in
`docs/slices/69-copilot-foundation.md` (decisions 704-722 in `DECISIONS.md`; P<n> is 703 + n). The facts are in
`docs/COPILOT-FACTS.md`. The Codex series (`docs/CODEX-ROADMAP.md`) is the model: same order, same rules, a third provider beside it.

## What waldo asked for

Use his GitHub Copilot credits inside Claunes, with the same possibilities as a Claude account: Copilot accounts in the Accounts list,
Copilot sessions and plain chats, setup (MCP servers, skills, the `/` menu), the usage meter and right panel, history and archive, links
and nested sessions, and continuing a session on another Copilot account (P5).

## The specs (P1, P5)

| # | Spec | State | Starts from |
|---|---|---|---|
| 1 | Foundation: pinned SDK runtime and probe | **slice 69**, done; M1 done 2026-11-15 (all checks passed) | nothing |
| 2 | Copilot accounts and login | **slice 70**, done; M1 done 2026-11-16 | 69, M1 |
| 3a | Copilot session probe | **slice 72**, done; M1 done 2026-11-16 (all sixteen checks) | 2 |
<<<<<<< Updated upstream
| 3 | Copilot sessions and plain chat | **slice 74**, released; 74a done | 2, 3a |
| 4 | Copilot setup: MCP servers, instructions, skills, `/` menu | **slice 82**, released | 3 |
| 5 | Copilot usage meter and right panel | **slice 81**, released | 3 |
| 6 | Copilot history and archive | **slice 80**, released | 3 |
| 7 | Copilot links and nested sessions | **slice 83**, released | 3, 6 |
| 8 | Copilot handover between Copilot accounts | **slice 84**, released: a new session on the target carries the conversation as text, no copy into a Copilot home | 3, 6 |
=======
| 3 | Copilot sessions and plain chat | not written; facts in `docs/COPILOT-FACTS.md`, session mode | 2, 3a |
| 4 | Copilot setup: MCP servers, instructions, skills, `/` menu | not written | 3 |
| 5 | Copilot usage meter and right panel | not written | 3 |
| 6 | Copilot history and archive | not written | 3 |
| 7 | Copilot links and nested sessions | not written | 3 |
| 8 | Copilot handover between Copilot accounts | not written | 3, 6 |
| 9 | Copilot pictures (parity with Codex slice 75; export is in slice 80) | **slice 85**, released | 3, 6 |
>>>>>>> Stashed changes

**Gate (P1):** specs 2 to 8 are written only after `docs/COPILOT-FACTS.md` holds `## Probe results, live mode`. If the probe shows that
the plaintext store of P3 does not work (the login lands in the keychain item `copilot-cli`, or the consent step cannot be answered), the
next spec session asks waldo again before anything else.

Nothing imports `src/main/copilot` after slice 69, so the first slice that imports `client.ts` from the main process carries the smoke that the packaged app starts with the SDK bundled (reviewer of 69a).

## Rules that hold for every Copilot spec

- `~/.copilot` is never a target (P13): no session, login, logout or read. Every Copilot account gets its own home
  `~/.claunes/accounts/<id>/copilot` (`COPILOT_HOME`); `buildCopilotEnv()` refuses `~/.copilot`, `~/.claude`, `~/.codex` and `~/.config/gh`.
- The login lives in plain text in the account's own home, written by Copilot itself (P3): `COPILOT_DISABLE_KEYTAR=1` on every process,
  the login's plaintext consent answered yes. The keychain item `copilot-cli` is never written. Claunes never reads, logs or copies the token.
- No fallback to another login (P3): every `GH_*` (except the two Claunes sets), `GITHUB_*` and `COPILOT_*` (except the allow-list of
  slice 69, B2) is refused in the environment, and `GH_CONFIG_DIR` points at a folder that does not exist, so `gh auth token` finds nothing.
- Claunes writes nothing into an account's Copilot home (decisions 62, 63): no `settings.json`, no `config.json`, no `mcp-config.json`, no
  `permissions-config.json`. Configuration travels per session over the protocol (`createSession` options: `mcpServers`,
  `skillDirectories`, `systemMessage`, `model`, `reasoningEffort`).
- No secret on a command line (decision 80): the runtime arguments are the fixed list of slice 69, B5; MCP servers go in the session body.
- Every Copilot process starts with telemetry off, remote session sync off, auto-update off and the login-shell read off (P8, P15).
  Memory and the built-in GitHub MCP server stay on (P8).
- One runtime process per session (decision 5), started on the first message, stopped with the session.
- Never `permissionMode: 'allow-all'`, never `'assisted'` (P9); never an approval answer that saves a rule (`approve-for-location`,
  `approve-permanently`): "Allow for this session" maps to `approve-for-session` (decision 21, P10).
- Never `deleteSession` on a Copilot session (no hard deletes).
- Tests use `tests/fakes/fakeCopilot.ts` and temp folders; a real login is only ever waldo's (decision 114).
- The renderer keeps seeing `ChatEvent`, `SessionSummary` and `PermissionRequest` (`src/shared/contracts.ts`): a Copilot runner translates
  into those, beside the Codex runner (P4, decision 681), so the chat, tabs, Needs me, notifications and keep-awake work without a second UI.

## Per spec: decided, and still open

Open points are choices for waldo or facts for a probe. Nothing below is a rule until its spec says so.

### 2. Copilot accounts and login

Decided: P3 (plaintext in the own home), P7 (browser login; the device code when the browser flow does not work headless), P13 (own home),
P12 (one real account for the probes).

From the probe: L-1 (the login steps and the consent input), L-2 (who is signed in, plan), L-9 (logout), D-3 (no login without one).

Open: the provider value and the texts (`Add account` choice wording, the muted tag, for Codex `Codex (ChatGPT)` and `Codex`); one login at
a time or several (a web login uses a loopback port); the account check without a session (a short runtime with `getAuthStatus`, how
often; decision 18 says every 15 minutes, Codex chose no timer, decision 654); what "needs login" means for Copilot (a `session.error`
with status 401); account delete (the home to the Trash, as decision 661); the plan shown (Free, Pro, Pro+, Business); adding `~/.copilot`
to the locked locations of decision 136; a profile moving between providers (decision 646 for Codex).

### 3. Copilot sessions and plain chat

Decided: P4 (a runner beside Codex), P9 (modes: `Ask before changes` the default, `Accept edits`, `Plan`, `Autopilot`; no assisted, never
allow-all), P10 (card answers: Allow once, Allow for this session, Deny with an optional note sent as feedback, Stop), P11 (the
multiplier in the model picker), P8 (memory on).

From the probe: L-3 (models and efforts; NOTE: `listModels()` reports no `billing.multiplier` for any model, so P11 needs another source or a new decision), L-5 (a turn's events), L-6 (an approval and its answers), L-7 (plan mode and
`exit_plan_mode.requested`), L-8 (image input).

Open: whether a session probe slice comes first (Codex had one, slice 67); the mapping of every session event to a `ChatEvent` (tool
execution, shell output, reasoning, subagents); `Accept edits` exactly (which `write` requests Claunes approves without a card: inside the
project folder only); the Autopilot limits (`--max-autopilot-continues`, a soft `--max-ai-credits`); a message while Copilot works
(`mode: 'immediate'` steering or `enqueue`); Stop (`abort()`); resume after a restart (`resumeSession` with the stored Copilot session id);
the Terminal tab's shell for a Copilot session (as decisions 683, 696, 697); attachments (file and blob, vision models only); the plain
chat's tools (read only, no shell); `user_input.requested` as a question card; elicitation and MCP OAuth requests; image generation
(`session.binary_asset`) as a notice until pictures come; titles (`session.title_changed`).

Also open for spec 3 (review of decision 753): the runtime has more gh and credential machinery that matters once sessions run tools: a
`!gh auth git-credential` helper for clones, a sandbox option that injects `GH_TOKEN`, a credential-proxy CA added to
`Library/Keychains/login.keychain-db` through `/usr/bin/security`, and agent shells that may rebuild PATH from the login shell (which
would put Homebrew's gh ahead of `copilot-bin`). Each needs a rule before Copilot sessions ship.

### 4. Copilot setup

Decided: P5 (in the series).

Facts so far: Copilot reads project `CLAUDE.md`, `AGENTS.md`, `.claude/skills`, `.claude/agents`, `.claude/commands` by itself, not the
personal `~/.claude/*` (`docs/COPILOT-FACTS.md`, section 8). MCP servers per session in `createSession`, stdio and http shapes.

Open: translating a profile's MCP config into Copilot's shape; servers that need an OAuth login (`onMcpAuthRequest`, token storage
`in-memory` so nothing lands in the home); the shared `~/.claude/CLAUDE.md` (`systemMessage` append or `instructionDirectories`);
`~/.claude/skills` through `skillDirectories`; what the `/` menu lists (`session.commands.list`, skills) and which built-in commands work
headless; the built-in GitHub MCP server in the Connectors list.

### 5. Copilot usage meter and right panel

Decided: P5 (in the series).

From the probe: L-4 (`account.getQuota`), L-10 (the change after the turns).

Open: what the meter shows for AI credits and for premium requests; the session and weekly limits (if reachable); an idle account's
figure (a short runtime, as decision 391); Context (`session.usage_info`), Connectors (`session.mcp.list`), Tasks for Copilot subagents
(`subagent.*` events) and Environment.

### 6. Copilot history and archive

Decided: P5 (in the series).

Facts so far: `$COPILOT_HOME/session-state/<id>/` holds `events.jsonl`, `workspace.yaml`, `plan.md`, `session.db`, `checkpoints/`,
`files/`; sessions are kept until deleted and are not encrypted.

Open: reading through the runtime (`resumeSession` and `getEvents`) or the files; what the archive copies (never `config.json`, which
holds the token); the search index; Resume from the archive on a Copilot account.

### 7. Copilot links and nested sessions

Decided: P5 (in the series), decision 640 for Codex (reads across providers allowed, with the notice naming the provider).

Open: the route for Claunes' own tools (SDK `tools` defined in the session, or the local MCP server Claunes already runs); nested sessions
started by a Copilot parent; a Claude or Codex parent's child is never Copilot unless a later decision says so.

### 8. Copilot handover between Copilot accounts

Decided: P6 (Copilot to Copilot only; never across providers).

Open, needs a probe: whether a session folder copied into another account's home resumes there (`resumeSession` on the copied id); what is
copied (never `config.json`); the same preview and card as decision 90.

## Not in the series

Handover across providers (P6), BYOK providers, GitHub Enterprise and Entra logins, Copilot cloud tasks and remote sessions, canvases,
workflows, the computer-use and browser-use plugins of the runtime, reading or importing `~/.copilot` (P13).
