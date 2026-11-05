# Slice 14: Accounts and profiles (decisions 62 to 67)

Three parts. 14a and 14b run in parallel; 14c starts after 14a has landed. Read decisions 62-67 first: they replace
the old model where a profile was a config dir with its own login and symlinks.

Target model:
- **Account** (`Account` in contracts): one login in `~/.claunes/accounts/<id>/claude`. Bare: Claunes writes nothing
  into it except what `claude` itself writes (login through `claude auth login`, transcripts, `.claude.json`).
- **Profile**: name, color, icon, `accountId`, `sharedItems` (from `~/.claude`), `mcpServerNames`, defaults,
  telemetry. Several profiles may share one account and run sessions at the same time.
- **`~/.claude`**: the setup source (decision 65). Never a session or login target.
- **Session**: started from a profile; runs with the account's config dir and the profile's setup injected (decision 63).

## 14a: Store, accounts, auth, archive roots

Owns `src/main/profiles/**` except `env.ts`, `src/main/auth/**`, `src/main/mcp/**`, `src/main/ipc/{profiles,auth,mcp,accounts}.ts`,
`src/main/archive/copy/roots.ts`, `src/main/sessions/busy.ts`, `src/main/index.ts` wiring, `src/shared/sourceOnly.ts`. Do NOT edit
`src/main/sessions/manager.ts` or `src/main/setups/**` (14b).

1. **Store v2** in `profiles.json`: `{ version: 2, accounts: Account[], profiles: Profile[] }`. Methods: `listAccounts`,
   `getAccount`, `createAccount({label})` (id `randomUUID()`, configDir `paths.home()/accounts/<id>/claude`, created on disk,
   empty), `updateAccount`, `markAccountDeleted`, plus the profile methods. Profiles: `accountId` must reference a live
   account (or be null while unattached; sessions refuse an unattached profile); `mcpServerNames` strings only.
   Profile `configDir` stays in the type for now but is set to the attached account's configDir on read (compatibility for
   code 14b replaces); never used to write. Atomic save as today. `sourceOnly.ts` and `ensureDefault` go: there is no
   profile for `~/.claude` any more. Keep a read-only `sourceDir()` = `paths.defaultClaudeDir()`.
2. **Migration v1 → v2** (decision 66) on load, then saved once: each live non-default profile becomes an account (label =
   profile name, configDir = its old configDir, auth fields moved) plus the same profile attached to it; old symlinks of
   the shared items inside that configDir are removed with the existing `applyLinks` unlink rule (symlinks only, never real
   files); the default `~/.claude` profile record is dropped. Tests with fixture v1 files, including a real file where a
   link was expected (must stay).
3. **Accounts IPC** `src/main/ipc/accounts.ts` for `api.accounts.*` (contracts), validating input. `status`/`login`/`logout`
   /`acknowledgeAccountChange` move from profiles to accounts in the auth service and monitor (same behaviour, keyed by
   account; events `account:auth` and `account:auth-output`). Remove the `auth` group handlers and the `profile:auth*`
   events from main, and remove `auth` from `API_GROUPS` and contracts in the same commit; 14c switches the renderer.
   Until 14c lands, the renderer's old calls fail: that is expected and noted in your report.
4. **Deletes**: account delete refuses while any profile is attached or any of its sessions runs, then moves the config dir
   to the Trash. Profile delete refuses while its sessions run, then moves `paths.home()/profiles/<id>` to the Trash (14b
   builds the setup there). `busy.ts` exports `isAccountBusy` and `isProfileBusy`, both from session summaries
   (`accountId` on the summary, which 14b sets).
5. **MCP**: replace drift and sync with `accounts.mcpServers()`: names, source file, transport and `hasSecrets` read
   from `~/.claude.json` and `~/.claude/.claude.json` (values never leave main). Delete the sync code, its IPC and tests;
   remove the `mcp` group from `API_GROUPS` and contracts. Export `readMcpServerConfigs(names): Record<string, unknown>` for 14b.
6. **Archive roots**: every live account's configDir, plus `~/.claude` (when `CLAUNES_HOME` is unset, as today). Sessions
   in an account dir are attributed `exact` to that account; the index stores the account id where it stored the profile
   id before (add an `account_id` column in a new migration if needed; keep `profile_id`).
7. Cleanup offer (decision 31): applies to `~/.claude` never; to account dirs it does not apply either (their user settings
   are not read, decision 63). Remove the offer UI hooks' main side, or make `cleanupOffers()` return `[]`, with a test.

Tests first for store v2, migration, validation, account deletes, auth per account, mcpServers listing, roots.

## 14b: Setup injection and the session manager

Owns `src/main/setups/**` (new), `src/main/sessions/**` except `busy.ts`, `src/main/overview/titles.ts`, `src/main/profiles/env.ts`.

1. `src/main/setups/build.ts`: `ensureSetupDir(profile, sourceDir)` creates `paths.home()/profiles/<id>/setup/` with
   `.claude-plugin/plugin.json` `{ "name": "shared", "version": "1.0.0", "description": "Shared from ~/.claude" }` and, per
   shared item, a symlink: `skills`, `agents`, `commands` → `<sourceDir>/<item>` (only when that exists), `CLAUDE.md` →
   `<sourceDir>/CLAUDE.md`. Unshared items: no link (remove an existing symlink, never a real file). Idempotent.
2. `src/main/setups/options.ts`, pure and fully tested: `sessionSetupOptions({ profile, account, sourceDir, readJson,
   mcpConfigs, setupDir }) → Partial<Options>`:
   - `env` from `buildSessionEnv` with `CLAUDE_CONFIG_DIR = account.configDir`, plus
     `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1` when `CLAUDE.md` is shared (allow exactly that name in `assertScrubbed`).
   - `settingSources: ['project', 'local']`.
   - `settings`: the parsed `<sourceDir>/settings.json` when `settings.json` is shared, else `{}`, deep-merged with
     `sessionSettingsOverride(profile)` (telemetry). Invalid JSON → refuse to start with a clear message.
   - `plugins`: `[{ type: 'local', path: setupDir }]`, plus, when `plugins` is shared, every plugin that is `true` in the source
     settings' `enabledPlugins` and present in `<sourceDir>/plugins/installed_plugins.json`, as `{ type: 'local', path: installPath }`
     (skip missing paths with a logged warning).
   - `mcpServers`: `mcpConfigs(profile.mcpServerNames)`.
   - `additionalDirectories: [setupDir]` when `CLAUDE.md` is shared.
   Verify each SDK field against `sdk.d.ts` before use; the spike scripts `scripts/probe-setups*.mjs` show working shapes.
3. **Manager**: every start, resume and title generation gets its options from `sessionSetupOptions` instead of the
   profile's `configDir`. Inject `getAccount(id)` and `readMcpServerConfigs`; until 14a lands, provide an adapter in
   `singleton.ts` that derives an account from the profile (`{ id: profile.id, configDir: profile.configDir, ... }`) and an
   empty MCP reader, each with a one-line TODO naming 14a. The second of 14a/14b to land replaces the adapter with the
   store's `getAccount` and 14a's `readMcpServerConfigs`.
   - Refuse to start or resume a profile without a live account.
   - Set `accountId` on every summary and in the sqlite repository (add the column in a migration if 14a has not).
   - Resume uses the summary's `accountId`: the transcript only exists in that account's dir. If the profile was deleted,
     resume with the account and no setup, with a notice.
   - Model cache (`supportedModels`) is per account, not per profile.
4. **Fake SDK**: `devFakeSdk` records the options it was given; add a way (log line at debug level) to see the plugins,
   settingSources and mcp names in a smoke run.

Tests first: options for every shared-item combination, telemetry merge, invalid settings, missing installPath, MCP pass-through,
env never containing credentials, two profiles on one account producing the same `CLAUDE_CONFIG_DIR` and different setups,
resume under the account.

## 14c: Renderer (after 14a has landed)

Owns `src/renderer/**`.

1. Sidebar: **Profiles** (each row: icon, name, and the account label with a login badge) and **Accounts** (label, email if
   reported, plan, state badge). "+" on each.
2. Account screen: label, account card (as today's), Log in / Log out / Check now, the login sheet (decision 17) streaming
   `account:auth-output`, the sticky account-change banner, profiles attached to it, Delete (with the refusal reasons).
3. Profile screen and form: name, color, icon, **Account** select (required; "Add account…" inline), shared items from
   `~/.claude` (all on by default, decision 9), **MCP servers** checklist from `accounts.mcpServers()` with a secrets marker,
   defaults, telemetry. Remove the old MCP drift section and the "Share from" select.
4. Onboarding: with no accounts, the home card is "Add your first account" (label, then log in); with an account but no
   profile, "Create your first profile" with that account preselected. No names in code (decision 61).
5. New-session dialog and Cmd+K: rows read "Profile · account label · plan". Needs me: "account needs login" entries per account.
6. Session header: profile chip plus the account label.
7. Archive filters: by account and by profile.

Tests for pure helpers (labels, onboarding state, form validation with account). Smoke in fake mode, with
`--user-data-dir` in scratch: add two accounts, two profiles on the first and one on the second, run fake sessions on all
three at once, and describe a screenshot.

## Safety for all three

Never start a real session, never log in or out, never touch `~/.clauth`, never write into `~/.claude` or the real
`~/.claunes`, always a scratch `CLAUNES_HOME` and `--user-data-dir`. A real copy of the app may be running from
`dist/`: never quit it.
