# waldo.Claunes.Agents: decisions

Grill session of 2026-11-05. All decisions below were made by waldo, except where noted. New decisions get appended here.

## Stack and app

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 1 | Stack | Electron + React + TypeScript | Official Agent SDK runs directly; rich chat rendering at low effort; Claude Desktop is Electron too. Confirmed a second time after the "extend the Swift app" challenge. | 2026-11-05 |
| 2 | Relation to the Swift app | Separate app in a new repo; Swift app stays as is | Almost no code to share: the Swift code is about bundle cloning and re-signing. Accepted cost: two apps and two profile lists. | 2026-11-05 |
| 3 | Name | waldo.Claunes.Agents, repo `~/SourceCode/Community/waldo.Claunes.Agents`, bundle ID `be.waldo.claunes.agents`, display name "Claunes Agents" | No clash with the released waldo.Claunes. | 2026-11-05 |
| 4 | Repo visibility | Private for now | Personal tool; no fixture or log leak risk. Going public later is one setting. | 2026-11-05 |
| 5 | Process model | SDK in the main process, one `claude` child per session | Simplest; env is set per query. Accepted cost: a main-process bug affects all sessions. | 2026-11-05 |
| 6 | Claude binary | The SDK's bundled binary, pinned per release | SDK and CLI always match; a silent CLI update cannot break sessions. Accepted cost: new features need an SDK update and rebuild. | 2026-11-05 |
| 7 | Signing | Developer ID + notarize, reuse the existing secrets | No Gatekeeper warnings, stable code identity. | 2026-11-05 |

## Profiles

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 8 | Data folder | `~/.claunes/`: `profiles/<id>/claude`, `archive/<id>/`, `retros/`, `logs/`, `claunes.db` | As proposed in the spec; easy to reach and back up. | 2026-11-05 |
| 9 | What a profile is | One account plus its own transcripts. Everything else is shared by default, and items can be turned off per profile. | waldo: "always sync all shit to all shit". | 2026-11-05 |
| 10 | `~/.claude` | Superseded by 60. Adopted as the Dynex profile and as the source for shared items. It cannot be deleted from the app. iFacto gets its own profile under `~/.claunes/profiles/`. | Dynex is waldo's own account; `~/.claude` holds iFacto only because of login switching. The Playbook writes to `~/.claude`, so updates reach all profiles this way. Accepted cost: iFacto rules and customer MCP servers also load in Dynex sessions. | 2026-11-05 |
| 11 | Sharing mechanism | Each profile has an optional "share from" profile plus a list of items, using symlinks: skills, agents, commands, CLAUDE.md, plugins, settings.json. Chains not allowed. | Configurable, no group concept. Login data and `.claude.json` are never linked. | 2026-11-05 |
| 12 | Writes through symlinks | Accepted as a documented exception to "never touch another profile's config dir". Claude Code does the writing, never Claunes. UI marks linked items. | Follows from sharing. | 2026-11-05 |
| 13 | Per-profile defaults | Default model and permission mode are stored by Claunes per profile and passed per session. | settings.json is shared, so it can no longer hold per-profile defaults. Decided by Claude as a direct consequence of 9 and 11. | 2026-11-05 |
| 14 | MCP servers | Offer a copy at profile creation; afterwards show drift across all profiles with one click to sync via the official `claude mcp` command. | They sit next to account state, so can't be linked. Secrets are flagged before copying; OAuth servers re-authorize per account. | 2026-11-05 |
| 15 | Per-project memory | Separate per profile for now; revisit after the week of use. | Sits next to transcripts, which must stay per profile. | 2026-11-05 |
| 16 | Auth type | Subscription only; API-key vars scrubbed from every child process | A stray key can never bill silently. Adding API-key profiles later needs no data migration. | 2026-11-05 |
| 17 | Login flow | Official `claude auth login`; a hint about the browser session first; afterwards show the account from `claude auth status` and ask to confirm; a wrong account gets logout and retry | The default browser decides which account lands in a profile. | 2026-11-05 |
| 18 | Expired login | Check at app start, every 15 minutes and on auth errors; "needs login" badge and an entry in Needs me; running sessions are left alone; one click to log in | Early warning without interrupting work. | 2026-11-05 |
| 19 | Deleting a profile | Confirm, refuse while sessions run, move config dir to Trash, keep the archive searchable | Never lose sessions. One more exception to the config dir rule. | 2026-11-05 |

## Sessions and overview

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 20 | Needs me contents | Waiting sessions first, oldest first; then unread finished turns, which leave when opened | Finished work must not be forgotten. | 2026-11-05 |
| 21 | Default permissions | SDK mode `default` (asks); "Allow always" lasts for the session only; mode pickable per session | Nothing is written to shared settings. | 2026-11-05 |
| 22 | Quitting | Warn with a list of working sessions, then interrupt and mark resumable; resume on demand. Closing the window keeps the app running. | No agent acts unobserved after a restart. | 2026-11-05 |
| 23 | Notifications | Waiting: banner with sound. Finished and error: silent banner. None for the session in view. Configurable. | Urgent stands out; stays calm. | 2026-11-05 |
| 24 | Dock badge | Waiting sessions only | The number means "agents blocked on me". | 2026-11-05 |
| 25 | Titles | First message, replaced by a generated title after the first turn; a manual rename always wins | Readable sidebar and search. Cost: a small model call per session. | 2026-11-05 |
| 26 | Shortcuts | Cmd+1..9 follow Needs me, Cmd+K fuzzy switcher, Cmd+. stop | Numbers on the tree would keep shifting. | 2026-11-05 |
| 27 | Done state | Superseded by 78. Manual; hides from the tree and stays in the archive | Sessions never vanish by themselves. | 2026-11-05 |
| 28 | Sessions from outside Claunes | Archive only, resumable from there; not in the live tree | Status badges stay reliable. Cost: terminal agents are not in the overview. | 2026-11-05 |

## Archive and retrospectives

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 29 | Copy timing | Live with debounce, plus at session end | A crash loses seconds at most. | 2026-11-05 |
| 30 | Existing transcripts and retention | Import all once in the background (3,477 files, 3.8 GB on 2026-11-05), labelled mixed-account; gzip finished ones; keep forever; never auto-delete | Never lose sessions. Old transcripts come from both accounts and can't be attributed reliably. | 2026-11-05 |
| 31 | cleanupPeriodDays | Show the current value, ask, set 365 on approval | Keeps sessions resumable for a year. A deliberate exception to "only reads". | 2026-11-05 |
| 32 | Index contents | All spec metadata, full message text, tool names, file paths, tool inputs and outputs | Finding any error an agent ever saw helps retrospectives. | 2026-11-05 |
| 33 | Secrets in the index | Known secret patterns are masked in the index only; archive copies stay byte-exact | Follows from 32. Accepted cost: unusual secrets slip through; customer data stays searchable. | 2026-11-05 |
| 34 | Retro profile | Profile of the selected sessions, changeable; mixed selections choose and get a warning | Customer work stays under its own account. | 2026-11-05 |
| 35 | Retro notes | Markdown with front matter in `~/.claunes/retros/`, linked in the database | Survives anything; can't be committed by accident. | 2026-11-05 |

## Scope

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 36 | MVP | Phases 1-4, plus model and permission pickers from phase 6 | You can't use plan mode without them. Diffs and slash commands wait for phase 6. | 2026-11-05 |
| 37 | Claude Desktop profiles | After the MVP, as a "Launch Claude Desktop" button calling the installed `claunes` CLI; profiles mapped to Claunes by hand | The Swift app already does the real work. | 2026-11-05 |

## Added during planning

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 38 | Subscription login with the SDK | Subscription stays, repo private, no distribution. waldo confirms with Anthropic. Going public needs approval first. | SDK docs say third-party developers may not offer claude.ai login in their products. This is a personal tool, but the exemption is unconfirmed. | 2026-11-05 |
| 39 | Telemetry per profile | Per-profile switch, off for Dynex, passed as a session-level override with no write to the shared file | Shared settings export prompts, tool content and raw API bodies when enabled. Sessions outside Claunes still use the shared file and keep exporting. | 2026-11-05 |

## Added after phase 0

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 40 | clauth | Side by side. clauth stays untouched, and Claunes profiles under `~/.claunes` have their own logins. The health check flags a change of the `~/.claude` account. | Avoids relying on clauth's private layout and on rotation mid-session. Accepted cost: two account tools and one more login per account. | 2026-11-05 |
| 41 | How the Dynex profile runs | Superseded by 60. With `CLAUDE_CONFIG_DIR=~/.claude`, replacing the plan's "unset". The first-use MCP drift view offers the 10 servers from `~/.claude.json`, added through `claude mcp`. | That is the mode that is logged in, and `clauth switch` keeps working. Accepted cost: duplicated secrets in server configs, per-project trust starts over. | 2026-11-05 |
| 42 | Concurrent writes to shared settings.json | Keep sharing and accept the rare race. | Follows decision 9. It needs two overlapping plugin installs. Fix by re-enabling the plugin. Other settings writes were not tested for this race. | 2026-11-05 |

## Added for the slice workflow

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 43 | How slices land | Commit straight to main, one commit per slice, CI on main. After v1 is in use, switch to a PR per slice. | waldo: fastest result today, nothing to protect yet. | 2026-11-05 |
| 44 | Slice verification | Automated checks plus driving the built app with `CLAUNES_HOME` set to a scratch folder and `Test-*` profiles. Logins and anything touching the real account are manual steps for waldo. | waldo. | 2026-11-05 |
| 45 | Model for slices | Sonnet for every slice; specs spell out files, signatures and tests. | waldo. | 2026-11-05 |
| 46 | Profile storage | `~/.claunes/profiles.json`, not SQLite. Sessions and the archive stay in SQLite. | Decided by Claude so slices 01 and 02 can run in parallel and the profile list has no database dependency; mirrors the Swift app. | 2026-11-05 |
| 47 | Chat attachments (MVP) | Superseded by 79. Drag-and-drop only, sent as data URLs, 5 MB each; a file picker comes later. | Decided by Claude: the preload is frozen for parallel slices and Electron's sandbox gives no file path from the renderer. | 2026-11-05 |

## Added by slice 08

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 48 | Auth failure inside a session | The session manager calls the auth service's `recheck`, then `markNeedsLogin` forces `needs_login` and keeps it across scheduled checks until a login through Claunes succeeds. The session gets an error notice; other sessions are untouched. Needs me shows an entry per such profile with a Log in button. | `claude auth status` can say logged in while the OAuth refresh fails (SDK-FACTS, slice 06). Decided by Claude (conservative, reversible); the sticky part ends at the next Claunes login. | 2026-11-05 |
| 49 | Fake SDK mode | `CLAUNES_FAKE_SDK=1` swaps the SDK client for a scripted fake in the main process; sessions and title generation spawn nothing and touch no config dir; a visible "Fake SDK" badge. | No login is available for checks. Decided by waldo's brief. | 2026-11-05 |
| 50 | Notification settings | Until a settings screen exists, switches live in an optional `<home>/notifications.json`; all on by default. | Decision 23 says configurable. Decided by Claude (conservative, reversible). | 2026-11-05 |
| 51 | New session without a first message | Superseded by 76. The dialog requires a first message. | A session always starts with a turn (`SessionManager.start`). Decided by Claude. | 2026-11-05 |

## Added by the slice sessions and the final check (waiting for waldo's review)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 56 | What the index covers | Top-level session transcripts only. Sub-agent and tool-result files are archived but not searchable. | Decided by slice 10 for a one-file-per-session model. They hold about 54 % of the bytes, so decision 32's "any error an agent ever saw" is only partly met. Easy to extend. | 2026-11-05 |
| 57 | Account of old transcripts | They keep their profile id and get `attribution = mixed`. Transcript `session-owner` lines carry `accountUuid`, which could attribute them exactly; not used yet. | Decided by slice 10; resume needs the owning config dir. | 2026-11-05 |
| 58 | New profile form | Share from the default profile, all items on, by default. | Decided in the final check: follows decision 9; the form had defaulted to nothing. | 2026-11-05 |
| 59 | Default profile login | Resolved by 60 (was OPEN, for waldo). A real session on `~/.claude` failed its token refresh, and `.credentials.json`, clauth's symlink, was gone afterwards. Cause not established. See `docs/HANDOFF.md`. | Decision 40 assumed Claunes and clauth coexist on this folder; that is now in doubt. | 2026-11-05 |

## Added after the login incident

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 60 | `~/.claude` is source-only | The default profile is named "~/.claude" (icon "~", color `#8a8a8a`), still `isDefault`, still `configDir` `~/.claude`, and has `sessionsAllowed: false`. It stays a share-from source (skills, agents, commands, CLAUDE.md, plugins, settings.json), an MCP drift source and a read-only archive root. Claunes never starts, resumes or sends to a session on it, never runs `claude auth status`, `login` or `logout` for it, never syncs MCP servers into it and never applies the cleanupPeriodDays offer to it; enforced in the main process, the renderer cannot change `sessionsAllowed`. Its state stays `unknown` and it is never in Needs me. A default profile still named "Dynex" or "Dynex (default)" is renamed at startup with the same id (a name the user chose is kept). Dynex becomes an ordinary profile that waldo creates, logs in to and shares everything from "~/.claude" (home card "Create your Dynex profile", prefilled with telemetry off per decision 39). Supersedes 10 and 41, resolves 59. | `~/.claude` is shared by the terminal `claude`, whose login the account tool `clauth` rotates, and by Claude Desktop's Code tab, which has its own login but reads settings and skills from there and writes transcripts there. A Claunes session on it failed its token refresh and clauth's credentials symlink disappeared afterwards, so Claunes must not be one more client of that login; "Terminal" would mislead because Desktop uses the folder too. Accepted cost: one more login (Dynex) in Claunes, and no Claunes sessions on `~/.claude` history (resume it in the terminal or Claude Desktop). Open points: the cleanupPeriodDays offer is no longer made for `~/.claude`, and sessions are not resumable from the archive for that profile. | 2026-11-05 |

## Accounts and profiles (redesign, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 62 | Accounts and profiles | An account is one Claude login (one subscription) in its own config dir `~/.claunes/accounts/<id>/claude`. A profile is a named setup (color, icon, shared items, MCP servers, defaults, telemetry) attached to one account; an account can carry several profiles at once. Sessions are started from a profile; the picker shows "Profile · account · plan". | waldo: add accounts, attach an account to a profile, start sessions with a profile, several profiles per account. | 2026-11-05 |
| 63 | How a profile's setup reaches a session | Injected per session, nothing linked into account dirs: the setup folder `~/.claunes/profiles/<id>/setup` is a local plugin whose `skills`, `agents`, `commands` link to `~/.claude`; `settingSources: ['project','local']` so the account's own user settings are not read; `settings` = the content of `~/.claude/settings.json` (when shared) plus the telemetry override; installed marketplace plugins enabled there are passed by their `installPath`; selected MCP servers are read from `~/.claude.json`/`~/.claude/.claude.json` at session start and passed in memory; `CLAUDE.md` through `additionalDirectories` with `CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`. Supersedes 11, 12, 14 and 42 (no links into config dirs, no MCP copies, no shared-settings writes by Claunes) (delivery: see 80). | Spike `scripts/probe-setups*.mjs` on fixtures, SDK 0.3.318: items, MCP, CLAUDE.md, output style from settings and an installed plugin all loaded; the account's own items stayed out. | 2026-11-05 |
| 64 | Skill names | Skills, agents and commands from `~/.claude` appear with the prefix `shared:` (the setup plugin's name), e.g. `/shared:claunes-tdd`. Marketplace plugins keep their own names. | A plugin's items are always namespaced; one fixed short name is predictable. Decided by Claude. | 2026-11-05 |
| 65 | `~/.claude` | The setup source, not a profile and not an account (supersedes 60's profile): read for items, settings, plugins and MCP servers, archived as history, never a session or login target. | Follows 62 and 63. | 2026-11-05 |
| 66 | Existing data | Profiles made before 62 become one account (keeping their config dir, login and transcripts) plus one attached profile with the same name; symlinks Claunes made in those config dirs are removed (symlinks only). The old `~/.claude` profile record is dropped. | Only test homes have such data today. Decided by Claude. | 2026-11-05 |
| 67 | Smoke runs | Every launch of the app for a check passes `--user-data-dir` in the scratch folder. | A smoke run once shared the real app's Chromium data. | 2026-11-05 |

## Added by slice 14a (decided by Claude, conservative and reversible)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 68 | Migrated account ids | A v1 profile becomes an account with the SAME id as the profile (and keeps its config dir), plus the same profile attached to it. A profile that shared from `~/.claude` keeps its item list; one that shared from another Claunes profile shares nothing (the source is `~/.claude` now). | The archive folder `<archive>/<id>`, `sessions.profile_id` and `archive_files.profile_id` stay valid, nothing is copied twice, and migration 003 can backfill `account_id` from `profile_id`. | 2026-11-05 |
| 69 | cleanupPeriodDays offer retired | `archive.cleanupOffers()` returns `[]` and Apply / No thanks are refused. Supersedes 31 and 54. | `~/.claude` is a source only (65) and an account's user settings are not read by sessions (63), so there is nothing to write. | 2026-11-05 |
| 70 | Archive root ids and attribution | Account dirs are archive roots under the account id and attributed `exact` whatever the age; `~/.claude` is the root `claude-home`, always `mixed`, and only while `CLAUNES_HOME` is unset. `ArchiveRoot.profileId` holds this root id. | Follows 30, 62 and 65. | 2026-11-05 |
| 71 | Profile folder on delete | `profiles/<id>` goes to the Trash, except an entry that is or holds a live account's config dir (a migrated account lives in `profiles/<id>/claude`). | A profile delete must never take a login with it. | 2026-11-05 |
| 72 | Removed contract surface | `auth` and `mcp` leave `API_GROUPS` and main, and `profiles.ensureDefault` throws, in 14a; their TypeScript declarations stay marked deprecated so the unchanged renderer still type-checks, and 14c deletes them. `shared/sourceOnly.ts` stays until 14b/14c remove their last imports. | A red `npm run typecheck` cannot land (decision 43). | 2026-11-05 |

## Added by slice 14c (decided by Claude, conservative and reversible)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 73 | Resume from the archive | Always under the hit's account (`NewSessionRequest.accountId`). The setup comes from the hit's own profile when it is a live profile; an import carries no profile, so the first profile (by name) attached to that account carries it, and with none the Resume is disabled with a reason. `~/.claude` history (`claude-home`) is not resumable. | Supersedes the profile part of 52. A transcript exists only in its account's config dir; the setup is injected per session (63), so any profile on that account works. | 2026-11-05 |
| 74 | Where the plan comes from | The plan in "Profile · account · plan" is the live `AccountStatus.subscriptionType` of a logged-in account; nothing stores it. At window load the app asks `accounts.status` once for each account whose stored state is `logged_in`; the others get no CLI call and show no plan. | Keeps `profiles.json` unchanged (14a is closed) and avoids a CLI call per account at every load. | 2026-11-05 |
| 75 | Login entry points | One login sheet for the whole app. The account screen, the Needs me "Log in" button and the "Add your first account" card (label, then "Add and log in") all open it; Needs me also opens the account screen. `profiles.ensureDefault` is removed from the contract and main (it only threw). | Needs me previously fired the login without any visible output. | 2026-11-05 |

## Spaces (waldo's request, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 77 | A space is a project folder | The sidebar groups sessions by project folder ("Spaces"), replacing the Profile > Project > Session tree. Spaces are the distinct project paths of ALL sessions in the database (Claunes sessions, archive imports, sessions from outside) plus the projects table, newest activity (a session's start or end) first. A space remembers the profile last used to start a session there (`projects.last_profile_id`, set on every start, migration 6); without a stored one the newest Claunes session's profile is used, and a deleted or unknown profile reads as none. "+" on a space and Cmd+N with a chosen folder preselect that profile; the user can still pick another (an explicit pick is never overridden). Starting a session in a hidden space shows it again. Hiding a space (`projects.hidden_at`) moves it to a collapsed "Hidden spaces" group and deletes nothing. The sidebar lists the 15 most recent with "Show all" and a name filter that searches all. Supersedes the tree of slice 08 (decision 26 is unchanged: Cmd+1..9 follow Needs me). | Finished work in a folder (waldo.Jarvis) vanished once marked Done; waldo wants an overview of all previous workspaces. The remembered profile follows the folder, not the profile list. Hide-instead-of-delete and unhide-on-start were chosen by Claude (conservative, reversible). | 2026-11-05 |
| 78 | Done collapses into the space's history | Supersedes 27's hiding. Done sessions stay under their space in a collapsed "Done (n)" group, newest first, together with history (archive imports and sessions from outside Claunes, marked "history"). The group holds the newest 50 per space; "Show all in Archive" opens the archive filtered to that folder (an empty search text with a folder lists its sessions). A session in the group opens read-only through the archive replay, with Export and Resume as in the archive browser (a Done Claunes session offers "Open session"). Still never in Needs me. | A Done session is finished work, not a deleted one. Bounding at 50 keeps the sidebar and the IPC payload small for about 300 imported folders. | 2026-11-05 |

## Corrections to the spec

- **Permission modes** in SDK 0.3.318 are `default`, `acceptEdits`, `bypassPermissions`, `plan`, `dontAsk`, `auto`.
- **Auth precedence:** more than API keys outrank the login: cloud provider vars, `ANTHROPIC_AUTH_TOKEN`, `apiKeyHelper`, `CLAUDE_CODE_OAUTH_TOKEN`, named profiles and federation vars. All are scrubbed; `apiKeyHelper` lives in settings, so the health check warns about it.
- **Session APIs** such as `listSessions` and `getSessionMessages` exist in the SDK, which may reduce direct transcript parsing. The archive still copies files.

## Spike results (phase 0)

Results are added below as each probe finishes.

Run on 2026-11-05 with SDK and bundled CLI 2.1.318. Probes used fixture config dirs in scratch space, except where read-only checks of real paths are noted. Real settings and plugin records were hash-checked as unchanged.

| Question | Result | Consequence |
|---|---|---|
| Does the bundled binary run from a signed app? | Yes. Developer ID signed with hardened runtime, it reports 2.1.318, and better-sqlite3 runs FTS5. Not yet notarized. | Packaging approach holds. App is 603 MB, of which the binary is 320 MB. |
| Which symlink forms load? | Whole folders and per-item links both load skills, commands and agents. | Link whole folders. CLAUDE.md loading needs a logged-in check in phase 1. |
| Do writes keep the links? | Yes. All links survived plugin installs, and settings.json was written through its link. | Decision 11 holds. |
| Concurrent plugin installs from two profiles | Both installed and recorded, but only one plugin's `enabledPlugins` entry remained in settings.json. One trial. | A lost update in the shared file, only when two installs overlap. |
| Telemetry override | Local test collector: 2 requests at baseline, 0 with a session-level `CLAUDE_CODE_ENABLE_TELEMETRY=0`. | Decision 39 works. |
| `~/.claude` login | Logged in (Max) with `CLAUDE_CONFIG_DIR=~/.claude`; "not logged in" with it unset, for the installed, Anthropic-signed and Dynex-signed binaries alike. | The planned "run unset" is wrong. |
| `.claude.json` location | Variable set: `~/.claude/.claude.json`, 0 MCP servers, 0 projects. Unset: `~/.claude.json`, 10 MCP servers, 140 projects. | A set-variable Dynex profile starts without those servers. |
| Other account manager | `clauth` is installed, with profiles `dynex`, `ifacto.cons`, `ifacto.dev`. `~/.claude/.credentials.json` is its symlink, and `clauth switch` repoints it. | The `~/.claude` account can change outside Claunes. |
| 30-day cleanup | Unexplained. `.last-cleanup` is from today, no setting raises the period, yet 1,040 transcripts are older than 30 days. | Don't rely on either behaviour. The archive protects them from phase 4. |
| Can the Playbook target another folder? | No sign of it in the installed code, not proven. | Not needed under decisions 9 and 10. |

## Added by slice 11

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 52 | Resume profile | Always the hit's own profile id; no choice for "mixed" imports. Disabled with a reason when the transcript or the profile is gone. | A transcript exists only in the config dir it was written to, and slice 10 keeps the real profile id. Decided by waldo's brief. | 2026-11-05 |
| 53 | Markdown export | Not redacted; the save dialog and the confirmation say it can contain secrets from tool output; the file is written owner-only (0600). | It is the user's own explicit copy. File mode decided by Claude (conservative, reversible). | 2026-11-05 |
| 54 | cleanupPeriodDays offer | One card per source profile (a profile linking `settings.json` gets none). Apply and "No thanks" both set `Profile.cleanupOfferedAt`, so it is asked once. The write is atomic, preserves other keys, refuses invalid JSON, goes through a symlink, and aborts if the file changed meanwhile. Re-serializing normalizes hand-made formatting to the file's indent. | Decision 31 plus waldo's brief. "Declining counts as answered" and the re-serialize trade-off decided by Claude (conservative, reversible: clear `cleanupOfferedAt` to be asked again). | 2026-11-05 |
| 55 | Copy at session end | Observes session summaries: a working/waiting to idle/error/interrupted change, or done, calls the archive handle's `copyNow` for that session's transcript. The import's `idle` is "no session is working". | Decision 29. Observing summaries leaves the session manager untouched. Decided by Claude. | 2026-11-05 |

## Added after the first-run review

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 61 | No account names in the app | No account names in the app. Onboarding is generic; the user names profiles. Telemetry stays off in the first-profile form. The home card reads "Create your first profile" and opens the form with an empty name and icon, the first swatch color, all six items shared from `~/.claude` and telemetry off (switch still editable). The pre-60 rename of a default profile called "Dynex" is removed; a default profile keeps whatever name it has. Earlier decisions keep their wording as history. | An account name belongs in user data, never in the code. Telemetry off stays the safe default for a form that shares settings, per 39. The ordinary New profile form is unchanged. | 2026-11-05 |
| 76 | A new session starts empty | Supersedes 51. The New session dialog asks only for a profile and a folder (Start is enabled with both). Start creates the session record (idle, not unread, no `needsMeSince`, title "New session", `titleSource` `first_message`) and starts no SDK process; the chat opens empty with the composer focused and the placeholder "What should Claude do?". The model and mode pickers work before the first message and only store their value on the summary. The first `send` launches the query with `sessionId` (a new session, not `resume`) and the stored model and mode, and the first message becomes the title by the usual rule. `NewSessionRequest.firstMessage` is optional; with it, `start` behaves as before (archive resume needs it). Whether a session ever ran is persisted as `SessionSummary.started` (sessions column `started`, migration 5): `false` only for a session that never had a process, absent otherwise, so after a restart the first send still starts fresh. An unused empty session is idle and read, so it never shows in Needs me; it can be marked Done, and the app has no delete for sessions. | A first-message field made the dialog a form before the user was in the chat; the composer is where prompts are typed (attachments, plan mode) and the pickers are there. Decided by waldo's request. The `started` flag (rather than `turns === 0`, which also holds for a run that was interrupted or crashed before its first result and does have a transcript) was chosen by Claude. | 2026-11-05 |

## Attachments (waldo's request, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 79 | Attach files with a picker, handle any file type | Supersedes 47. Files are attached with a paperclip button in the composer (also Cmd+Shift+A; native picker, several files) and by drag-and-drop. A picked file travels as its absolute path and main reads it; a dropped file still travels as a data URL (5 MB, 200 KB for text) because the sandboxed renderer has no path and the preload stays frozen, so a drop that needs a path (zip, other types, anything over the drop limit) is declined with a note that points to the paperclip. Main decides the kind itself, by extension and a sniff of the first bytes (a `.png` that is not a PNG is not an image): images (png, jpeg, gif, webp) up to 5 MB become image blocks; PDF up to 30 MB a document block titled with the file name; text and code up to 200 KB a text block `File: <name>` + content; anything else, an empty file, or anything over a limit goes in as a line `Attached file: <absolute path>` appended to the prompt text, so Claude reads it with its tools. All inline files together stay under 20 MB (the API refuses requests over 32 MB and base64 adds a third), the rest goes as paths. Every path must exist, be a regular file (a symlink to a folder is refused) and have been handed out by the picker in this run (`sessions.pickFiles` keeps the list); main reads nothing else. A file that fails these checks is skipped with a warning notice and the message still goes. The chat shows the attached names (and a hint when a file went as a path); file content is never stored in the event log. The old `string[]` of data URLs is still accepted. `CLAUNES_FAKE_PICK=<paths>` replaces the dialog, only with `CLAUNES_FAKE_SDK=1`. | waldo: "I need to be able to attach files as well", any type, sensibly. The 20 MB total budget, the grant list, skipping instead of failing, and keeping drops on data URLs (no preload change) were decided by Claude (conservative, reversible). Open: a one-function preload change (`webUtils.getPathForFile`) would let dropped files travel as paths too, and remove the drop limits. | 2026-11-05 |

## Secrets and process arguments (waldo's report, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 80 | No secrets in process arguments | Supersedes the "in memory" delivery of 63. The SDK turns `mcpServers` into `--mcp-config <json>` and a `settings` object into `--settings <json>` on the command line of the `claude` child, where any local process can read it (`docs/SDK-FACTS.md`, "Command line versus control channel"). So a session's `settings` (shared `settings.json` plus the telemetry override, which can hold an `env` block) and `mcpServers` (configs with their `env` and `headers`) are written to `<CLAUNES_HOME>/run/<sessionId>/settings.json` and `mcp.json`, mode 0600, in folders of mode 0700 (`run/` too, `src/main/setups/runFiles.ts`). The SDK gets `settings: <path>` and `extraArgs: { 'mcp-config': <path> }`; `plugins` go with `pluginDelivery: 'initialize'` (stdin, `--await-initialize`), so the command line holds neither configs nor plugin paths. The title run and the bare resume use the same path, so no inline settings object reaches argv anywhere. The folder is deleted when the session's process ends (stream end, close, quit, a start that failed; a title run after its query) and at app start for everything left by an app that is gone (folders carry the owner pid; a folder of another running app is kept); also at quit. Contents are never logged. This is the one hard delete in the app: the files hold secrets and are not data. `argvExposure(options)` (`src/main/setups/argv.ts`) models the SDK's argument mapping; tests fail on any secret in it, on an unclassified new option and on a different SDK version. Not covered: an MCP server whose own `args` contain a secret (that is the argv of the server process, written by the user), and the `env` of the child (not argv; same user only). | waldo found an Atlassian token in the command line of a session's `claude` process. The SDK has no control-channel delivery for MCP servers or settings (only for plugins, agents and system prompt), so files are the option that works before the first turn; `setMcpServers()` after start would leave a window where the servers are missing and still be a runtime call. Verified with a fixture probe, `scripts/probe-argv-secrets.ts`: secret in argv before, none after, and the MCP server, settings and plugins still load. Deleting on app start/quit, the owner pid and the plugin delivery were chosen by Claude (conservative, reversible). | 2026-11-05 |

## Harness (waldo's grill, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 81 | Release and deploy like waldo.Claunes | A tag `v<VERSION>` makes GitHub build, Developer ID sign, notarize, staple and publish a Release (zip + `.sha256`), re-runnable for an existing tag. The same certificate and App Store Connect API key as waldo.Claunes (team `92A2K3Q7NH`), put into this repo's secrets by a ported `scripts/setup-release-secrets.sh` that waldo runs. `scripts/deploy.sh` installs the verified release (SHA-256, team, Gatekeeper) into `/Applications/Claunes Agents.app`; the previous install goes to the Trash. The repo is private (decision 4), so downloads go through `gh`, never anonymous `curl`. | waldo: "a signed app like Claunes, deployed just like Claunes"; `builds/<stamp>` under the repo is not a Mac install location. | 2026-11-05 |
| 82 | `deploy.sh` never quits, kills or doubles the running copy | It stages the verified bundle under `builds/release-<version>/` and installs only when nothing runs from the target. `--quit` asks the app politely (AppleScript) and waits up to 60 s for the quit guard; it is refused when `CLAUNES_AGENTS_SESSION=1`. Otherwise it prints the quit-and-rerun instruction and exits 3. It never `kill`s, never overwrites a running bundle, and never launches while a copy runs. | A session that deploys from inside the app must not end itself (CLAUDE.md, "Working on Claunes from inside Claunes"); overwriting a running Electron bundle breaks every `claude` child it spawns afterwards; the quit guard (decision 22) can block a scripted quit. Decided by Claude as the only way to honour both waldo's "just like Claunes" and the self-hosting rule. | 2026-11-05 |
| 83 | CI packages and smoke-launches the app | On every push and PR: typecheck, tests, build, an ad-hoc bundle through `scripts/build-app-copy.sh --adhoc`, bundle checks (plist, executable, codesign, the bundled `claude --version`, the version in Info.plist), a launch with the fake SDK through `scripts/smoke.sh` asserting the TEST COPY banner, and an unsigned zip artifact kept 14 days. | waldo: catch a broken bundle before a tag; about three extra minutes per push accepted. | 2026-11-05 |
| 84 | One instance per data dir | `app.requestSingleInstanceLock()` before anything else in the main process; a second launch on the same user-data dir focuses the running window and exits without touching the database or the run files (decision 80). Test copies use their own `--user-data-dir` (decision 67), so they never collide with the real app. | waldo; makes `deploy.sh`, `open` and a double-click safe by construction. | 2026-11-05 |
| 85 | Version bump | `scripts/bump-version.sh X.Y.Z` writes `VERSION`, `package.json` and `package-lock.json` together; a unit test pins their equality; the release commit is `Release X.Y.Z` and the tag `vX.Y.Z`. | `release.sh` and the workflow already refuse a mismatch; the test turns that into a CI failure before a tag. Decided by Claude, reversible. | 2026-11-05 |
| 86 | Roles of the development harness | A spec is written by the `claunes-spec` agent (Fable) (model superseded by 89: Opus) to `docs/slices/TEMPLATE.md`, so that a Sonnet session can code it without guessing. A slice is coded by the `claunes-coder` agent (Sonnet) in its own worktree: Red tests, Green, one named Mutation, smoke on a test copy, then it stops with the branch pushed. The `claunes-reviewer` agent (Opus) reviews the branch against the spec, the decisions, the safety rules and the mutation evidence, and returns `LAND`, `FIX` or `BLOCK`; only `LAND` is followed by the landing on `main` (decision 43). The session that talks to waldo orchestrates the three; agents never spawn each other, and every open choice travels as a `P<n>` in a report. `tests/workflowFiles.test.ts` pins the role files. Refines 45. | waldo: specs by Fable, coder Sonnet, reviewer Opus, spec-driven with tests and mutations. | 2026-11-05 |
| 87 | `deploy.sh` hard-deletes only its own temp folder | `scripts/deploy.sh` hard-deletes exactly one thing, its own `mktemp` download folder (`claunes-deploy.??????`), guarded by name; everything else (previous install, `release-*` stages) goes to the Trash through Finder. The no-hard-delete rule covers app data, config dirs and the archive. | Reviewer verdict on slice 18b; the Swift deploy does the same; 100+ MB into the Trash per deploy would be worse. | 2026-11-05 |

## Default profile per space (waldo's request, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 88 | A space can pin a default profile | `projects.default_profile_id` (migration 7) and `Space.defaultProfileId` (add-only). The New session dialog preselects the pinned profile, else the last used (77), else the newest Claunes session's, else the first startable profile; a deleted or unknown profile reads as none and is skipped. The pin is set in two places: the space's "…" menu ("Default profile ▸": "Last used (automatic)" plus one radio item per startable profile) and a checkbox in the New session dialog ("Make this the default for this folder", checked when the selected profile is the pin). Start with the box checked pins the selected profile; start with it unchecked while the selected profile was the pin clears the pin; otherwise a pick starts that one session and leaves the pin alone. Every start still records the last-used profile (77). Refines 77. | waldo alternates accounts in one folder (waldo.Claunes.Agents: Personal and iFacto.Dev; Temp/iFactoAI: iFacto.Cons and iFacto.Dev), so "last used" flips on every start and he picks again each time. Both places chosen by waldo. (numbered 88 at landing: 87 was taken by slice 18b in parallel). | 2026-11-05 |
| 89 | No Fable in the development harness | `claunes-spec` runs on Opus instead of Fable; the reviewer stays Opus and the coder Sonnet. No agent, skill or setting of the harness uses Fable. `tests/workflowFiles.test.ts` pins `opus`. Supersedes the model part of 86. | waldo: the budget ran out in record time; Fable costs about twice Opus. Opus over Sonnet for specs chosen by Claude: the spec must be Sonnet-codeable, which needs a stronger writer than the coder. | 2026-11-05 |
| 90 | Continue a session on another account | When a session runs out of usage (`rate_limit_event` with `status: 'rejected'`), Claunes offers to continue it on another account by copying the transcript (`<id>.jsonl` plus `<id>/subagents/` and `<id>/tool-results/`) from the source account dir or the archive into the target account's `projects/<slug>/`, then starting it there with `resume` + `forkSession` (new id; the original stays untouched). A narrow exception to 62, 63 and 69: Claunes may add these files, only new files, never overwrite, never anything else in a config dir. Verified by `scripts/probe-account-handover.ts` (`docs/SDK-FACTS.md`): the CLI accepts the other login's transcript and its signed thinking blocks; the fork's `session-owner` lines stay those of the source, so attribution never comes from them. Not chosen: a lossy handoff brief; the SDK `sessionStore` resume (it runs `claude` in a temporary config dir with no Keychain login and copies credentials to `/tmp`, verified in `sdk.mjs` 0.3.318). | waldo: when out of credits, take over with the other subscription, with the full conversation. | 2026-11-05 |
| 91 | How a session continues on another account (slice 22) | The P1-P11 of `docs/slices/22-account-handover.md`, each as recommended there: (P2) "Continue on another account…" is available whenever the session has run and is not working, also before a rejection; (P3) the user picks a profile on another logged-in account (`Profile · account · plan`), the space's pinned profile preselected when it qualifies; (P4) the source is marked Done with links both ways; (P5) no automatic first message, the new session opens with a no-cache cost warning; (P1) usage-limited sessions in Needs me after waiting ones, oldest rejection first, reason `out of usage · resets HH:MM`; (P6) model and mode carried over; (P7) the archive only when the live transcript is missing; (P8) an identical existing file counts as copied, a different one refuses with nothing written; (P9) a failing probe P-A stops the slice; (P10) duplicate search rows accepted for now; (P11) only a top-level `rejected` status triggers, a later successful turn clears it. | waldo chose P2-P5 (all as recommended); P1 and P6-P11 decided by Claude as recommended in the spec, waldo did not object. | 2026-11-05 |

## Sidebar sections and the session filter (waldo's request, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 92 | Foldable sidebar sections and the account/profile filter of Spaces (slice 23) | The P1-P8 of `docs/slices/23-sidebar-collapse-and-account-filter.md`, each as recommended there: (P1) a profile click also filters Spaces (today it only navigates), same mechanism as an account click; (P2) the fold of Profiles, Accounts and Spaces is remembered in `localStorage` key `claunes.sidebar.collapsed`, default all expanded; (P3) the filter is shell state independent of the route, cleared only by the chip's ×, by a deleted target, or replaced by another click; (P4) a session counts for its recorded `SessionSummary.accountId`, else its profile's account, never the union of the account's profiles; (P5) "open sessions" = a space's `active` list, no Done rows while filtered; (P6) the filter is not remembered across restarts; (P7) clicking an account or profile unfolds a folded Spaces section; (P8) a hidden space with a matching open session is listed while filtered and the "Hidden spaces (n)" group is not shown. | waldo chose P1, P3, P4, P5 explicitly as recommended; P2, P6, P7, P8 as recommended, not objected to. | 2026-11-05 |

## Session tabs per space and two panes (waldo's request, 2026-11-05)

| # | Decision | Chosen | Why | Date |
|---|---|---|---|---|
| 97 | Session tabs per space and two panes side by side (slice 21) | The P1-P7 of `docs/slices/21-session-tabs.md`, each as recommended there: (P1) every live Claunes session of the folder (`origin === 'claunes' && status !== 'done'`) is a tab automatically, ordered by `startedAt`; × marks the session Done (disabled while working); Done and history sessions are not tabs and open full-width read-only as today; (P2) a space without live sessions shows the strip with +, "No live session in <name>.", a New session button and the Done count, no automatic dialog; (P3) at most two panes, left and right, divider 0.3..0.7, not below 720 px, a session reaches a pane by clicking a tab in the focused pane or through "Show on the left / right", no drag-and-drop; (P4) option (b): `sessions.setVisible(ids)` (add-only, slice 21a), both visible sessions count as in view (decision 23), no banner or sound for either while the window is focused; (P5) option (b): `localStorage` key `claunes.workspaces` per space (panes, split, ratio, focused, `lastSpace`), the last space reopens at start when it still has a live session; (P6) Ctrl+Tab / Ctrl+Shift+Tab and Cmd+Shift+] / [ next/previous tab, Cmd+T new session in this space, Cmd+Shift+D split, Cmd+Alt+Left / Right focus pane, subject to probe P-1; (P7) the sidebar's session rows stay, the space name becomes clickable and selects the space. | waldo: "tabs of running sessions per space … sessions side by side". Released by waldo with every P as recommended. | 2026-11-05 |
