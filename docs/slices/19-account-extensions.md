---
slice: 19
title: Install plugins and MCP servers on an account
parts: 19a, 19b, 19c
depends: 14c
notWith:
owns.19a: scripts/probe-account-install.ts
edits.19a: docs/SDK-FACTS.md, docs/slices/17-right-panel.md
owns.19b: src/main/mcp/accountServers.ts, src/main/ipc/extensions.ts, src/renderer/src/accounts/ExtensionsCard.tsx, src/renderer/src/accounts/ExtensionSheets.tsx, src/renderer/src/accounts/extensions.ts, tests/accountServers.test.ts, tests/extensionsIpcInput.test.ts, tests/accountExtensionsUi.test.ts
edits.19b: src/main/setups/options.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/mcp/servers.ts, src/main/profiles/delete.ts, src/main/platform/paths.ts, src/main/ipc/index.ts, src/shared/ipc.ts, src/shared/contracts.ts, src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/profiles/ProfileScreen.tsx, DECISIONS.md, docs/SDK-FACTS.md, docs/HANDOFF.md, README.md, docs/slices/STATUS.md
owns.19c: src/main/plugins/accountPlugins.ts, src/main/ipc/extensions.ts, src/renderer/src/accounts/ExtensionsCard.tsx, src/renderer/src/accounts/ExtensionSheets.tsx, src/renderer/src/accounts/extensions.ts, tests/accountPlugins.test.ts, tests/accountExtensionsUi.test.ts
edits.19c: src/main/setups/options.ts, src/main/sessions/manager.ts, src/main/sessions/singleton.ts, src/main/mcp/servers.ts, src/main/profiles/delete.ts, src/main/platform/paths.ts, src/main/ipc/index.ts, src/shared/ipc.ts, src/shared/contracts.ts, src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/profiles/ProfileScreen.tsx, DECISIONS.md, docs/SDK-FACTS.md, docs/HANDOFF.md, README.md, docs/slices/STATUS.md
---
# Slice 19: Install plugins and MCP servers on an account

**Approved by waldo, 2026-11-05.** At the start: give the decisions below the next free numbers in `DECISIONS.md`, and re-run the
"Verified against the code" list (checked at commit `9ade149`; other sessions keep changing the code).

Three slices, in order: **19a** probes, **19b** MCP servers, **19c** plugins. Depends on 14c and decision 80.
Decisions: 42, 43, 62, 63, 65, 68, 71, 80, and the ones below.

## Goal

From an account's screen, add and remove MCP servers and install and uninstall marketplace plugins. Every profile on that account gets them
in new sessions, on top of what it shares from `~/.claude`.

**Out of scope:** changing a running session (no `reloadPlugins()` or `setMcpServers()`), per-profile choice of account items, copying between
accounts, plugin updates, plugin `eval`/`init`/`tag`, and anything that writes to `~/.claude`.

## Why reading the account dir is new

Sessions run with `settingSources: ['project','local']`, so an account's own settings and servers are deliberately not loaded (decision 63,
`docs/SDK-FACTS.md:246-250`). `claude plugin install` under the account's config dir alone would succeed and never reach a session, so the setup
has to read the new sources explicitly.

## Decisions (approved; number them at the start)

| Decision | Chosen | Why |
|---|---|---|
| Reach | An item installed on an account reaches **every profile on that account**, in new sessions, regardless of `sharedItems` and `mcpServerNames`. | What waldo asked for and the smallest change. Plugin files and OAuth logins live per account anyway. Accepted cost: one profile can't leave out something installed on its account. |
| Narrows 63 | `~/.claude` stays a read-only source. Sessions also load the account's Claunes MCP file and the plugins `claude` installed in the account's config dir. Other content of that dir stays out, including `.claude.json` `mcpServers` and the rest of its `settings.json`. | Keeps 63's isolation apart from what the user installed here on purpose. |
| MCP storage | `<CLAUNES_HOME>/accounts/<id>/mcp-servers.json`, mode 0600, folder 0700, written by Claunes, **for every account including migrated ones**. Same shape as a `mcpServers` object. Delivered through the existing run files. | `claude mcp add-json` has no stdin option, so a secret would be in argv while it runs (`SDK-FACTS.md:163`), which decision 80 forbids. The path is outside the config dir, so "Claunes writes nothing into a config dir" holds and the archive never copies it. Accepted cost: a terminal `claude` on that config dir doesn't see these servers. |
| Plugin storage | `claude plugin ...` under `CLAUDE_CONFIG_DIR=<account>`. Claunes writes nothing there itself. | "Only `claude` itself writes there". |
| Name clash | The account's item wins over the `~/.claude` item with the same name, for servers and plugins. | The more specific and more recent choice. |
| Timing | New sessions only; the card says so. | Live changes are a separate problem (slice 17's probes touch it). |
| Account delete | `mcp-servers.json` goes to the Trash with the account, secrets included. | "No hard deletes"; only the run files of decision 80 are excepted. |
| Network | Marketplace and plugin commands run only on an explicit user action in the sheet: never at startup, on a timer or on opening a screen. | "No network calls of the app's own." The installed list reads local data only. |
| No secret in arguments | Refused at input: a marketplace source URL with userinfo (`https://token@host/...`). Never used: `claude plugin install --config`, `claude mcp add -e/--header`, `add-json` with env or headers. | Decision 80. |
| Marketplace-declared commands | Shown to the user with their sha256; `--accept-command <sha256>` only after an explicit confirmation of that command. Never `-y` for this. | The CLI requires a person to see them; a plugin runs code on this machine. |

## Verified against the code (re-run at the start)

| Claim | Where | Consequence |
|---|---|---|
| Plugins read only from the source | `installedPlugins`, `src/main/setups/options.ts:97-133`, gated by `shared('plugins')` at `:185` | Add a `sourceDir` parameter; a second, ungated call with `account.configDir` |
| Servers come from names | `options.ts:187-189`, `mcpConfigs` from `sessions/manager.ts:456` | Add an `accountMcpConfigs` input, merged over the selected servers |
| Title and bare runs carry no setup | `options.ts:165-171` | Stays that way; a test pins it |
| `sessionSetupOptions` splits secrets into run files | `options.ts:142-154` | Account servers go through it; `argvExposure` needs no change |
| A migrated account's config dir is `profiles/<id>/claude`, and its delete moves only that dir | `src/main/profiles/delete.ts:39-41`, decision 68 | `deleteAccount` must also trash `accounts/<id>` in that case (see Behaviour) |
| `deleteProfile` trashes all of `profiles/<id>` except config dirs | `delete.ts:57-66` | Why the MCP file must not live beside a migrated config dir |
| `cliRunner.run` defaults to 60 s and has no stdin; `start` has a stdin pipe | `src/main/platform/cli.ts:15-17, 30` | Pass a longer `timeoutMs` for installs; use `start` for anything through stdin |
| `transportOf` is private | `src/main/mcp/servers.ts:17` | Export it |
| The Folder card says "Claunes writes nothing else there" | `src/renderer/src/accounts/AccountScreen.tsx:221` | Reword (see UI) |
| The CLI has these commands (help only, behaviour unverified) | bundled CLI 2.1.318: `plugin install/uninstall/list/marketplace add/list`, `plugin configure --values-stdin`, `mcp login [--no-browser]`; `plugin list --available` requires `--json` | 19a probes the behaviour |

## Slice 19a: probes

`scripts/probe-account-install.ts`. Fixtures and a scratch `CLAUNES_HOME` only; never a real account or `~/.claude`. Answers go in `docs/SDK-FACTS.md`.

| # | Question | If not |
|---|---|---|
| P-1 | Do `claude plugin marketplace add <local fixture>` and `claude plugin install x@y` under `CLAUDE_CONFIG_DIR` write only inside that dir? What do `<dir>/plugins/installed_plugins.json` and `<dir>/settings.json` hold, and do they match the shape `installedPlugins` expects? Do `--json` runs work without a TTY? What is the exact JSON of `install`, `list --json`, `list --available --json`, and of a refused marketplace-declared command (`shownCommand`)? | **Writes outside the dir: stop and report.** Another shape: adapt the reader |
| P-2 | Does that plugin load in a session when passed by `installPath`, and do its `userConfig` values resolve with `CLAUDE_CONFIG_DIR` set? | Support plugins without `userConfig` only; report |
| P-3 | Can `claude mcp login <name>` authenticate a server that isn't in `.claude.json`, for example through `.mcp.json` in its cwd? Do its tokens apply when the same config arrives through `--mcp-config`? Does it need a TTY, and does `--no-browser` work over pipes? Test with a fixture `http` server that answers 401. A real login is waldo's manual check. | Register OAuth-only servers (no env, no headers, so no secret) with `claude mcp add-json --scope user` as well, and record that exception to the "`.claude.json` stays out" rule. If that fails too: the hint "authenticate in a terminal" |
| P-4 | Does `claude plugin configure --values-stdin` take values through stdin only? | No plugin config in the app; plugins that need it get a terminal hint |

**Done when:** every answer is recorded and the spec lines it changes are listed. Stop for waldo if P-1 or P-3 changes behaviour.

## Behaviour

### 19b: MCP servers

- `api.extensions.mcpServers(accountId)` returns facts only: name, transport, `hasSecrets`. Values never leave main (as `listMcpServers`).
- Add validates input first, then writes atomically (temp file in the same folder, mode 0600, rename); folder 0700, re-chmod as `runFiles.ts:72-73`.
- Name: 1 to 64 characters of `[A-Za-z0-9_-]`. A name that already exists on this account is refused; remove it first. A name that also exists
  in `~/.claude` is allowed, with a note that the account's wins.
- `stdio` needs `command`, optional `args` and `env`. `http` and `sse` need an `http:`/`https:` `url`, optional `headers`.
- If an arg looks like a secret, warn but allow: decision 80 doesn't cover a server's own args (use the `serverHasSecrets` heuristic).
- A corrupt file is reported by file name, never quoted, and the session starts without those servers with a warning (as `readSources`). Add refuses to overwrite a corrupt file.
- Remove edits the file in place; no Trash copy, and no backup holding a secret.
- Delete: `deleteAccount` already trashes `accounts/<id>` for a normal account. For a migrated one it also trashes `accounts/<id>` when that folder exists. `deleteProfile` stays as it is.
- Only `AccountId`s are accepted, so `~/.claude` can't be named; an unknown or deleted id is refused.

### 19c: plugins

- All commands go through one module with `buildSessionEnv({ base, configDir: account.configDir, loginShellPath })` (git needs the login PATH) and `--json`.
- One queue per account: overlapping installs can lose `enabledPlugins` entries (`DECISIONS.md:169`). A second request waits; the UI shows the state.
- Install timeout 5 minutes. On failure the UI shows the `--json` result's error text; logs hold the command name and exit code only, never output.
- Whether an install needs a logged-in account is not known yet: P-1 runs on a logged-out fixture dir. If it needs a login, the sheet says so and offers the login sheet.
- The installed list reads `<configDir>/plugins/installed_plugins.json` and `<configDir>/settings.json` directly (read-only, no network, shape from P-1).
- Only plugins with `enabledPlugins[id] === true`, an installed `user`-scope entry and an existing folder are passed, with the existing warnings. That rule is `installedPlugins` unchanged.
- Dedupe: the account's plugin first, by id, then the source's. Keep the setup plugin first in the list (`options.ts:184`).
- `userConfig` only per P-2 and P-4, through stdin.

### UI

On `AccountScreen`, between the Folder card and `AttachedProfiles`, a card **"Plugins and MCP servers"** using `.card-head`, `.attached-list`, `.mcp-row`:

- Head: "Add MCP server" (19b), "Install plugin" (19c).
- A line: "For every profile on this account, in new sessions."
- Rows: name, kind, transport or marketplace, a "holds secrets" chip, Remove with the inline confirm of `DeleteSection`, and Authenticate where P-3 allows.
- **MCP sheet** (pattern `AccountSheets.tsx`): name, transport, command and args or URL, env or header pairs with values in `type="password"` fields. After saving, values aren't shown again; to change one, remove and re-add.
- **Plugin sheet:** marketplaces already known for this account; "Add marketplace" (source field); "Show available" runs the listing; Install per row. Fixed text: "A plugin runs code on this machine with your rights. Install only what you trust." A refused declared command opens a confirmation showing the full command.
- `ProfileScreen` `McpFacts`: a read-only "From this account" list of servers and plugins, so a profile shows everything its sessions get. `SetupFacts`' "Plugins" stays about `~/.claude`; its label says so.
- Folder card text: "Holds the login, the transcripts and the plugins you install here (written by `claude`). MCP servers you add are kept beside it, in a file only you can read. Skills and settings come from ~/.claude per profile."

Pure logic (input validation, row building, the name-clash note) goes in `src/renderer/src/accounts/extensions.ts`; there are no component tests.

## Interfaces (add to `contracts.ts`; plugin shapes follow P-1)

```ts
export interface AccountMcpServerInput {
  name: string
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
}
export interface AccountPlugin { id: string; name: string; marketplace: string; version: string | null; enabled: boolean }
export interface AvailablePlugin { id: string; name: string; marketplace: string; description: string | null; installed: boolean }
export type PluginInstallResult =
  | { kind: 'installed'; plugin: AccountPlugin }
  | { kind: 'confirm-command'; command: string; sha256: string }

// ClaunesApi
extensions: {
  mcpServers(accountId: AccountId): Promise<McpServerOption[]>
  addMcpServer(accountId: AccountId, server: AccountMcpServerInput): Promise<McpServerOption[]>
  removeMcpServer(accountId: AccountId, name: string): Promise<McpServerOption[]>
  /** Shape set by P-3; leave out when P-3 finds no route. */
  mcpLogin(accountId: AccountId, name: string): Promise<void>
  plugins(accountId: AccountId): Promise<AccountPlugin[]>
  marketplaces(accountId: AccountId): Promise<string[]>
  addMarketplace(accountId: AccountId, source: string): Promise<string[]>
  availablePlugins(accountId: AccountId): Promise<AvailablePlugin[]>
  installPlugin(accountId: AccountId, id: string, acceptCommandSha256?: string): Promise<PluginInstallResult>
  uninstallPlugin(accountId: AccountId, id: string): Promise<AccountPlugin[]>
}
```

`McpServerOption.source` for these rows: `'this account'`.

## Files

**Owned:**
- `src/main/mcp/accountServers.ts`
- `src/main/plugins/accountPlugins.ts`
- `src/main/ipc/extensions.ts`
- `src/renderer/src/accounts/ExtensionsCard.tsx`, `ExtensionSheets.tsx`, `extensions.ts`
- `scripts/probe-account-install.ts`
- `tests/accountServers.test.ts`, `tests/accountPlugins.test.ts`, `tests/extensionsIpcInput.test.ts`, `tests/accountExtensionsUi.test.ts`

**Edited:**
- `src/main/setups/options.ts`, `src/main/sessions/manager.ts` (`:439-456`), `src/main/sessions/singleton.ts` (`:64-69`), `src/main/mcp/servers.ts` (export only)
- `src/main/profiles/delete.ts`, `src/main/platform/paths.ts` (`accountMcpFile(id)`), `src/main/ipc/index.ts` (one line), `src/shared/ipc.ts` (`'extensions'`), `src/shared/contracts.ts` (add only)
- `AccountScreen.tsx`, `ProfileScreen.tsx`
- `DECISIONS.md`, `docs/SDK-FACTS.md` (fix `:49`, `:87` after re-verifying; append 19a), `docs/HANDOFF.md:85`, `README.md`, `STATUS.md`
- `17-right-panel.md`, only if slice 17 hasn't started: P-3 answers its `needs-auth` hint and probe P-4 (`:146-147`, `:198`), and `run === null` rows must include account servers

## Tests (Red first; README rule 1; temp dirs and the fake SDK only)

**19b:**
- `accountServers`: file mode 0600 and folder 0700 even with a loose umask; atomic write; name and transport validation table; duplicates refused; corrupt file refused for Add and skipped with a warning for a session; returned data and captured logs hold no secret value.
- `setupsOptions`: account server merged whatever `mcpServerNames` holds; account wins a clash; title and bare runs get none; `.claude.json` `mcpServers` in the account dir stay out.
- `sessionsSetup`: `mcpServersOf` shows the server in the run file (`tests/fakes/sessionsHarness.ts:13-19`).
- `argvSecrets`: passes **unmodified** with an account server holding a secret.
- `profilesDelete`: migrated account's delete trashes `accounts/<id>` too; a profile's delete leaves it; normal account unchanged.
- `archiveCopy`: the file isn't copied.
- `extensionsIpcInput`: bad-input tables as `tests/profilesIpcInput.test.ts`; unknown or deleted account refused; there is no way to target `~/.claude`.

**19c:**
- `accountPlugins` with `FakeCli` (`tests/authFakes.ts:56`): the env's `CLAUDE_CONFIG_DIR` is the account's; the queue serializes per account and not across accounts; a failure doesn't block the queue.
- `confirm-command` is returned without accepting; `--accept-command` only with the sha256 given; `-y` and `--config` never appear in any args.
- A source URL with userinfo is refused before any CLI call.
- `setupsOptions`: account plugins load with `plugins` unshared, dedupe favours the account, disabled or missing-folder ones are skipped, setup plugin stays first.
- A listing test asserts `plugins()` makes no CLI call.

One deliberate mutation per slice, named in the commit body.

## Smoke

`scripts/smoke.sh`: scratch `CLAUNES_HOME`, `--user-data-dir` in scratch, `CLAUNES_TEST_COPY=1`, `CLAUNES_FAKE_SDK=1`, a `Test-*` profile and account, window hidden.

- **19b:** add a fixture stdio server with a dummy secret; start a session; the fake records the server; the dummy secret isn't in the arguments of this test's own pid tree. Never put `ps` output in a report.
- **19c:** install a fixture-marketplace plugin (local path, so no network); start a session; the fake records its `installPath`.
- **Both:** hash `~/.claude/settings.json`, `~/.claude.json` and `~/.claude/plugins/installed_plugins.json` before and after: unchanged.
- Self-hosting: build with `scripts/build-app-copy.sh` and give waldo the `open` command; never touch the running app.
- **Manual, for waldo:** a real marketplace install and a real OAuth login, on a copy he chooses to open.

## Done when

README rules per slice; `STATUS.md` rows 19a, 19b, 19c. Decisions numbered in `DECISIONS.md`. The final report lists the manual checks and what P-3 decided about Authenticate.
