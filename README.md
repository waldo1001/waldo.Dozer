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

Slice 03, main process only, no UI yet: `window.claunes.auth.status(profileId)` runs the bundled
`claude auth status --json` with the profile's own config dir and answers `logged_in`, `needs_login` or `error`, with
health-check warnings (`apiKeyHelper` or credential variables in the profile's `settings.json`). A monitor re-checks
every profile at start and every 15 minutes and emits `profile:auth`. `auth.login(profileId)` runs
`claude auth login --claudeai` (output streams as `profile:auth-output`) and `auth.logout(profileId)` signs out.
Try it: in the app's DevTools console run `await window.claunes.auth.status('<profile id>')`. The results are stored on the profile
(`lastAccountEmail`, `lastAuthState`, `lastAuthCheckedAt`) in `profiles.json`.

## Profiles and sharing links

`window.claunes.profiles.{list,create,update,delete,ensureDefault}` manage `~/.claunes/profiles.json` (`CLAUNES_HOME`
overrides the folder). At start `~/.claude` is adopted once as the source-only default profile **~/.claude** (decision 60,
telemetry off; an existing default profile keeps its name); the app never writes into it for that. A new profile gets its own `profiles/<id>/claude` folder, and `shareFromId` plus
`sharedItems` become symlinks to the source profile's `skills`, `agents`, `commands`, `CLAUDE.md`, `plugins` and
`settings.json`. Login data is never linked. Without a list of items, sharing a profile links all of them; a new
profile's telemetry defaults to on (no override). Items missing in the source are created empty there, so a link is
never dangling. A real file or folder in the way is reported and left alone. Links are re-checked for every profile at
app start.

Deleting refuses the default profile, a profile with running sessions and a profile others still share from; otherwise
the links are removed and `profiles/<id>` goes to the Trash. Try it: `window.claunes.profiles.create({ name: 'Test-A',
color: '#336699', icon: 'A', shareFromId: <default id>, sharedItems: ['skills'] })` in a scratch `CLAUNES_HOME`.

## Chat pane

`src/renderer/src/chat/ChatPane.tsx` renders a `ChatEvent[]` log like a Claude Desktop conversation: streamed markdown with
highlighted code (no raw HTML, no remote images), collapsed tool cards (Edit/Write/MultiEdit show before/after, subagent
steps nest inside their parent), collapsed thinking, permission and question cards, a composer (Enter sends, Shift+Enter
newline) and a Stop button while the session works. Files are attached by dropping or pasting them (5 MB each, sent as
data URLs, decision 47). Props: `events`, `onSend`, `onAnswer`, `onStop`, `readOnly`.

To try it without a session: open Settings and press "Chat fixture" for a canned 30-event log; the permission card at the
bottom can be answered and the composer used. (The `CLAUNES_FIXTURE` environment variable is gone since slice 08.)

## MCP servers across profiles

`window.claunes.mcp.drift()` lists every user-scope MCP server found in any profile's `<configDir>/.claude.json` plus the
plain terminal's `~/.claude.json` (source id `terminal`, read only), with where each is present or missing and whether its
env or headers look like secrets (the UI should warn before copying). `sync(name, fromId, toIds)` copies one server through
`claude mcp add-json <name> <json> --scope user`, run with the target profile's env; it never overwrites a server the
target already has, and `syncDetailed` returns one `{ profileId, ok, message }` per target. No result or log line carries
env values or headers. Try it only against `Test-*` profiles in a scratch `CLAUNES_HOME`.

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
- **cleanupPeriodDays offer** (decision 31): a card per source profile whose `settings.json` has the key absent or below 365. Only
  Apply writes: JSON read, key set, temp file beside the real file, rename; every other key stays, an invalid file is refused, a
  symlinked `settings.json` is written through (the link stays), and a change by someone else during the write aborts it. A profile
  that links its settings gets no offer (apply on the source). "No thanks" and Apply both record `cleanupOfferedAt` on the profile, so
  it is offered once.
- **At session end** a finished turn or session copies its transcript at once (`archive/sessionEnd.ts`, fed by the session summaries),
  and the background import pauses while any session is working.

Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 CLAUNES_ARCHIVE_FIXTURE_ROOT=<copy of a config dir holding projects/> npm run dev`,
wait for the import line to disappear, open Archive and search. The cleanup card is never offered for the `~/.claude` profile (decision 60), so there is nothing to press there.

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
  copy stays. It only reads config dirs. The roots come from `archiveRoots()`: every profile, the default profile
  (`~/.claude`) only while `CLAUNES_HOME` is unset, plus a smoke fixture. Try it with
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
