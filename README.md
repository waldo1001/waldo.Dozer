# waldo.Claunes.Agents

Personal Mac app: one window for several Claude accounts, chat-first Claude Code sessions, a Needs me queue and a
permanent searchable archive. Private and not for distribution (see `DECISIONS.md`, decision 38).

Status: the window has a sidebar (Needs me, profiles, session tree) and a detail area that shows a profile screen, settings or the chat of the selected session (slices 05 and 08).

## Setup injection and the session manager (slice 14b, decisions 62-64)

Every session now runs on an **account** config dir and carries its **profile's setup** in memory, without linking anything
into the account dir. `src/main/setups/build.ts` (`ensureSetupDir`) keeps `~/.claunes/profiles/<id>/setup`, a local plugin
named `shared` whose `skills`, `agents`, `commands` and `CLAUDE.md` link to `~/.claude` for the items the profile shares, so
they show up as `shared:<name>` (`/shared:claunes-tdd`). `src/main/setups/options.ts` (`sessionSetupOptions`, pure) turns a
profile and an account into SDK options: `CLAUDE_CONFIG_DIR` of the account, `settingSources: ['project', 'local']` (the
account's own items and settings stay out), `settings` (the shared `~/.claude/settings.json` plus the telemetry override),
the setup plugin plus enabled installed marketplace plugins by `installPath`, the profile's selected MCP servers, and CLAUDE.md
through `additionalDirectories` with `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`. Start, resume and the title query all
use it; resume runs under the account stored on the session (`sessions.account_id`), the model list is cached per account, a
profile without a live account is refused, and sessions never run on `~/.claude`. Until slice 14a lands, a temporary adapter in
`sessions/singleton.ts` treats each stored profile as its own account and reads no MCP servers.
Check it without a login: `scripts/probe-setup-options.ts` (header has the two commands) runs the real options through the SDK on
fixtures and prints PASS/FAIL per check. With `CLAUNES_FAKE_SDK=1` every run writes a `fake-sdk: run started` debug line to
`<CLAUNES_HOME>/logs/` with its config dir, setup plugins, setting sources and MCP server names.
## Accounts (slice 14a, decisions 62 to 66)

**Main process only; the renderer has not been switched yet (slice 14c).** An **account** is one Claude login in its own
config dir `~/.claunes/accounts/<id>/claude` (created empty; `claude` itself writes the login, transcripts and
`.claude.json` there, Claunes writes nothing else). A **profile** is a named setup attached to one account
(`Profile.accountId`); several profiles may share an account. `~/.claude` is only the read-only setup source.

- `window.claunes.accounts.{list,create,update,delete,status,login,logout,acknowledgeAccountChange,mcpServers}`.
  `status` runs `claude auth status --json` with the account's config dir (`needs_login` for a fresh one); login output streams as
  `account:auth-output`, status changes as `account:auth`. A monitor re-checks every account at start and every 15 minutes.
- `profiles.create/update` take `accountId` (null = not attached yet; sessions refuse an unattached profile) and `mcpServerNames`.
  New profiles share all six items from `~/.claude` by default. `Profile.configDir` is the attached account's config dir on read
  (compatibility only, never written); `shareFromId` is ignored and `profiles.ensureDefault` is gone (it throws).
- **Deletes** refuse while sessions run. An account also refuses while a profile uses it; its folder goes to the Trash.
  A profile's `profiles/<id>` folder goes to the Trash (an account migrated from before keeps its `claude` dir there, untouched).
- `accounts.mcpServers()` lists the user-scope MCP servers in `~/.claude.json` and `~/.claude/.claude.json` (name, source file,
  transport, `hasSecrets`; values never leave main). Drift and sync are gone. `readMcpServerConfigs(names)` in
  `src/main/mcp/servers.ts` is what slice 14b passes to sessions.
- `profiles.json` is **version 2** (`accounts` + `profiles`). A version 1 file is migrated on first start (decision 66): every live
  profile becomes an account **with the same id and config dir** plus the same profile attached to it, the old links of shared items
  inside those config dirs are removed (symlinks only, a real file stays), the old `~/.claude` record and deleted profiles are dropped.
- Archive: roots are every live account (attributed `exact`, whatever the age) and `~/.claude` as `claude-home` (always `mixed`),
  the latter only while `CLAUNES_HOME` is unset. `sessions` and `archive_files` have an `account_id` column (migration 003);
  `archive.search({ accountIds })` filters by it and hits carry `accountId`. The cleanupPeriodDays offer (decision 31) is retired:
  `cleanupOffers()` is always empty.
- **Breaking for the renderer until 14c** (old calls fail at runtime, the code still type-checks): `api.auth.*`, `api.mcp.*`,
  `profile:auth` and `profile:auth-output` no longer exist; `profiles.ensureDefault()` throws. Expect the profile screens,
  the login sheet, the MCP section and the archive cleanup card of the current renderer to show errors.

Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run app`, launch the built app with `--remote-debugging-port=9365
--user-data-dir=$CLAUNES_HOME/electron-user-data`, and in its DevTools run `await window.claunes.accounts.create({ label: 'Test-A' })`.

## App shell and profile screens

Slice 05. Sidebar (260 px, drag the edge to resize 200..400, remembered) lists profiles with an auth badge (green dot logged in,
orange "needs login", grey not checked) and a "+" for new ones; Settings sits at the bottom. A profile's screen shows the account
(email, organization, subscription, last check, health warnings; "Account details not reported" when `claude auth status` gives
neither email nor organization), Log in / Log out / Check now, what it shares and from whom, MCP servers across profiles with
"Copy here" for the missing ones (a confirm step when the server holds secrets), and Delete (moves the config folder to the
Trash; not offered for the default profile). Logging in shows a hint about the browser session, the CLI output, then the
resulting account with "That's right" / "Wrong account, log out". When the account behind a profile changes (for example
`clauth switch`), a warning stays on its screen until you dismiss it (`Profile.pendingAccountChange`,
`auth.acknowledgeAccountChange`). Links in chat markdown open in the system browser; the app window never navigates
(`src/shared/externalUrl.ts`, `setWindowOpenHandler` and `will-navigate` in `src/main/index.ts`).
Try it: `CLAUNES_HOME=$(mktemp -d) npm run dev`, click "+", create `Test-Shell` sharing skills from ~/.claude, open its MCP section, delete it.
Settings has a "Chat fixture" button.

## Source-only `~/.claude` and your first profile (decisions 60 and 61)

`~/.claude` is shared by the terminal `claude` (login managed by clauth) and Claude Desktop's Code tab, so Claunes treats it as a
**source only**: the default profile, named "~/.claude", icon "~", grey, muted in the sidebar with a "source" badge. It stays a
share-from source, an MCP drift source and a read-only archive root. Claunes never starts, resumes or sends to a session on it,
never runs `claude auth status`, `login` or `logout` for it, never syncs MCP servers into it and never offers the
cleanupPeriodDays change for it; all of that is refused in the main process (`Profile.sessionsAllowed === false`,
`src/shared/sourceOnly.ts`), and the renderer cannot change the flag. Its screen shows a card instead of the account;
the new-session dialog does not list it; in the archive, Resume for its sessions is disabled ("Resume it in the terminal or
Claude Desktop"), "Open read-only" still works. While no other profile exists, the home view offers **Create your first
profile**: the normal form with an empty name and icon, the first swatch color, sharing everything from ~/.claude, telemetry off.
Create your first profile from the home card, name it after the account (for example Dynex), then log in. The app itself
never contains an account name (decision 61).
Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`.

## Account status and login

Replaced by accounts (slice 14a, see "Accounts" above): `window.claunes.accounts.status(accountId)` and friends, `account:auth`,
`account:auth-output`. The auth results are stored on the account in `profiles.json`.

## Profiles

`window.claunes.profiles.{list,create,update,delete}` manage `~/.claunes/profiles.json` (version 2, `CLAUNES_HOME` overrides the
folder); see "Accounts" above for the model. The symlinks of decision 11 are gone (decision 63): a profile's shared items are
injected per session by slice 14b, and nothing is linked into a config dir. Name, color (`#rrggbb`) and icon (one emoji or letter)
are validated; a profile's telemetry defaults to on (no override).

## Chat pane

`src/renderer/src/chat/ChatPane.tsx` renders a `ChatEvent[]` log like a Claude Desktop conversation: streamed markdown with
highlighted code (no raw HTML, no remote images), collapsed tool cards (Edit/Write/MultiEdit show before/after, subagent
steps nest inside their parent), collapsed thinking, permission and question cards, a composer (Enter sends, Shift+Enter
newline) and a Stop button while the session works. Files are attached by dropping or pasting them (5 MB each, sent as
data URLs, decision 47). Props: `events`, `onSend`, `onAnswer`, `onStop`, `readOnly`.

To try it without a session: open Settings and press "Chat fixture" for a canned 30-event log; the permission card at the
bottom can be answered and the composer used. (The `CLAUNES_FIXTURE` environment variable is gone since slice 08.)

## MCP servers

Replaced by `window.claunes.accounts.mcpServers()` (slice 14a, decision 63): names only, no sync, no drift. See "Accounts" above.

## Archive browser

Slice 11. "Archive" at the top of the sidebar opens a search over every archived session (all profiles, and sessions from before
Claunes). Filters: profile, project, date range. Each result shows title, profile, project, date and a snippet with the match
highlighted; the right side replays the session read-only with the chat renderer (`archive.replay`, built from the archived file,
gzip or plain, newest version; one tool result is cut at 50,000 characters and 20,000 events, the export has no cut). A calm line
at the top shows "Importing 120 of 3,477" or "Indexing N sessions" while the background work runs. Sub-agent and tool-result files
are archived but not indexed, which the empty-result text says.

- **Resume** always runs under the hit's own profile (a transcript exists only in the config dir it was written to; imported "mixed"
  sessions keep their real profile id), with the message you type as the first turn. It is disabled, with the reason, when
  Claude Code no longer has the transcript or the profile is deleted. A session Claunes already knows shows "Open session" instead.
- **Export Markdown** (`archive.saveExport`: save dialog, then `## You` / `## Claude` sections, tool calls as collapsed
  `<details>` with their result). The export is faithful, not redacted; the save dialog and the confirmation say it can contain
  secrets from tool output. The file is written owner-only.
- **cleanupPeriodDays offer** (decision 31): retired in slice 14a (decisions 62 and 63): `archive.cleanupOffers()` is always empty and
  Apply / No thanks are refused, so Claunes writes to no config dir. The card in the renderer goes in 14c.
- **At session end** a finished turn or session copies its transcript at once (`archive/sessionEnd.ts`, fed by the session summaries),
  and the background import pauses while any session is working.

Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 CLAUNES_ARCHIVE_FIXTURE_ROOT=<copy of a config dir holding projects/> npm run dev`,
wait for the import line to disappear, open Archive and search. There is no cleanup card any more (slice 14a).

## What works now

- Database (slice 01): at startup the app opens `claunes.db` under `~/.claunes` (or `CLAUNES_HOME`) in WAL mode and
  applies numbered migrations (`src/main/db/migrations`). Other code reaches it through `getDb()` and the typed
  `sessionsRepo`, `projectsRepo` and `archiveFilesRepo` from `src/main/db`. Try it:
  `CLAUNES_HOME=$(mktemp -d) npm run dev`, then `sqlite3 $CLAUNES_HOME/claunes.db 'select * from schema_migrations'`.
- Archive copy (slice 09): `src/main/archive/copy` copies every transcript under a profile's `<configDir>/projects`
  (including `subagents/` and `tool-results/`) to `<archive>/<profileId>/projects/...`, byte-exact and never
  destructively: a live watcher (3 s debounce, 30 s max wait, 60 s rescan), a one-off background import (oldest first,
  resumable through `<archive>/manifest.json`) and gzip of files whose source is older than 24 h (the only delete: a plain
  copy whose `.gz` was just verified byte-identical). A shrunk or rewritten source becomes `<name>.v2.jsonl`; the old
  copy stays. It only reads config dirs. The roots come from `archiveRoots()`: every live account (root id = account id), `~/.claude`
  (as `claude-home`) only while `CLAUNES_HOME` is unset, plus a smoke fixture. Try it with
  `CLAUNES_HOME=$(mktemp -d) CLAUNES_ARCHIVE_FIXTURE_ROOT=<a copy of a config dir with projects/> npm run dev` and look
  in `$CLAUNES_HOME/archive`. A scratch `CLAUNES_HOME` never imports the real `~/.claude`; the real app does, once, in
  the background, and labels what predates the install `mixed` (decision 30).
- Archive index (slice 10): `src/main/archive/index` mirrors `manifest.json` into `archive_files` and indexes every
  top-level transcript (`<profile>/projects/<slug>/<id>.jsonl[.gz]`) into `sessions`, `session_tools`, `session_files` and
  the FTS5 table `session_fts` (title, user, assistant, tool inputs as pretty JSON, tool outputs capped at 20 kB). Known
  secret patterns (Anthropic, GitHub, Slack and AWS keys, bearer tokens, JWTs, private keys, `password=`/`token=` values,
  `Authorization` headers, `://user:pass@`) are masked as `ghp_[redacted]` before every insert, titles included; the
  archive copies stay byte-exact. Indexing runs in slices of a few ms between yields and resumes from a saved byte
  offset, so a live session only costs its new lines. Sub-agent and tool-result files are archived but not indexed.
  `window.claunes.archive.search({ text: 'word' })` returns one hit per session with a `[[marked]]` snippet;
  `archive.status()` and the `archive:progress` event report imported and pending files and the sizes. `replay` and
  `exportMarkdown` throw until slice 11. Try it: run the fixture command above, then in DevTools
  `await window.claunes.archive.search({ text: 'function' })`.

- Session manager (slice 06): `window.claunes.sessions.*` runs Claude Code sessions in the main process, one SDK query
  per session with the scrubbed env of the profile, and emits `session:event` / `session:summary`. Permissions and
  `AskUserQuestion` come through `sessions.answer`; "allow for this session" forwards session-destination rules only.
  Summaries are in memory (slice 08 swaps in the database). Until slice 02 lands, only the profile id `default`
  (the adopted `~/.claude`) is known (`src/main/sessions/profileLookup.ts`). Try it in a built app with a scratch
  `CLAUNES_HOME`: subscribe with `window.claunes.on('session:event', console.log)`, then
  `await window.claunes.sessions.start({profileId:'default', projectPath:'<a scratch git folder>', firstMessage:'Reply with the single word pong and stop.'})`.

## Many sessions, Needs me, shortcuts (slice 08)

The sidebar shows Profile -> Project -> Session with badges (🟢 working, 🟠 waiting, ⚪ idle, bold when unread, 🔴 error, ⏸ interrupted).
Done sessions leave the tree. **Needs me** (decision 20) lists waiting sessions oldest first, then unread finished ones; opening one
clears it. A profile whose login is dead (also when a running session hits "Failed to authenticate: OAuth session expired...") shows
a "needs login" badge and an entry with a Log in button; other sessions keep running.

- Shortcuts: Cmd+1..9 open the nth Needs me entry, Cmd+K fuzzy switcher (title, project, profile), Cmd+. stop the open session, Cmd+N new session.
- Notifications (decision 23): waiting = banner with sound, finished and error = silent banner, nothing for the session in view (the
  window must be focused). Optional switches in `<home>/notifications.json`: `{"enabled":true,"waiting":true,"finished":true,"error":true}`.
  The dock badge counts waiting sessions only.
- Quit (Cmd+Q) with working sessions asks first; "Interrupt and quit" marks them `interrupted`. After a crash they also become
  `interrupted` at the next start. Sending a message to an interrupted or done session resumes it.
- Titles: the first message, replaced after the first turn by a generated 3-6 word title (a one-turn haiku query, nothing persisted),
  unless you renamed the session.
- Summaries live in `claunes.db` (SQLite). The message log of a session from an earlier run is not kept; it says so in the chat.

### Model and mode pickers, plan mode (slice 12)

The session header has two menus: the model (Default plus the models; before a session of a profile has run it is a static list
with the note "from the SDK once a session runs", afterwards `supportedModels()` of the SDK) and the permission mode (Ask, Accept
edits, Plan, Auto, Don't ask; never bypassPermissions). Both act on the live session (`setModel`, `setPermissionMode`) and the
header follows the summary; a "Plan" chip shows in plan mode. `ExitPlanMode` arrives as a plan card: the plan as markdown, "Approve"
or "Keep planning" (with an optional note for Claude). The profile form's default model is the same picker. Telemetry (decision 39)
is a profile switch that passes `settings.env.CLAUDE_CODE_ENABLE_TELEMETRY = '0'` on every start and resume (unit-tested).
Fake SDK: a session in plan mode, or a prompt containing "plan", asks `ExitPlanMode`; `setModel` changes the model of the next
assistant message; `supportedModels()` lists three fake models. Try it: `CLAUNES_FAKE_SDK=1`, new session, first message "Plan a README".

### Fake SDK mode (no login needed)

`CLAUNES_FAKE_SDK=1` makes every session, and the title call, run on `src/main/sessions/devFakeSdk.ts` instead of Claude Code. No process
is spawned and nothing is read from or written to any config dir. The sidebar shows a "Fake SDK" badge. The prompt text picks the script:
"auth" ends with the authentication failure above, "fail" with an error result, "permission" asks to run `Bash`, "question" asks
`AskUserQuestion`; anything else streams a short markdown reply. Stop works. `CLAUNES_FAKE_STEP_MS` (default 250) slows the streaming.
Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`, then Cmd+N. The module is a separate chunk that is only loaded with the variable set.

## Requirements

Apple Silicon Mac and Node 24.

## Run

```sh
npm install
npm run dev        # development window
npm test           # unit tests
npm run typecheck
npm run app        # unsigned dist/mac-arm64/Claunes Agents.app
```

Signed build, notarized when credentials are given:

```sh
scripts/release.sh "Developer ID Application: Dynex (92A2K3Q7NH)" [notarytool-keychain-profile]
```

Pushing tag `v$(cat VERSION)` builds a GitHub release. It needs these repository secrets: `MACOS_CERT_P12`,
`MACOS_CERT_PASSWORD`, and `NOTARY_KEY_P8` + `NOTARY_KEY_ID` + `NOTARY_ISSUER`.

## Docs

- `docs/HANDOFF.md`: where the MVP stands, what to do first, what was not verified.
- `DECISIONS.md`: every decision and the spike results.
- `docs/SDK-FACTS.md`: verified Agent SDK, CLI and config-file facts.
- `docs/slices/`: the development slices, their waves and status; `.claude/skills/claunes-slice` is how one gets done.
