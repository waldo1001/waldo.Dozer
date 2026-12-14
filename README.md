# waldo.Claunes.Agents

Personal Mac app: one window for several Claude accounts, chat-first Claude Code sessions, a Needs me queue and a
permanent searchable archive. Private and not for distribution (see `DECISIONS.md`, decision 38).

Status: the window has a sidebar (Needs me, session tree, footer; Profiles and Accounts live under Settings since slice 103) and a detail area that shows a profile or account screen, settings, the archive or the chat of the selected session (slices 05, 08, 14c).

## Setup injection and the session manager (slice 14b, decisions 62-64)

Every session now runs on an **account** config dir and carries its **profile's setup**, without linking anything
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
No secret reaches a command line (decision 80): the shared settings and the MCP configs go to the `claude` process as owner-only
files in `<CLAUNES_HOME>/run/<sessionId>/` (0700 folder, 0600 files), removed when the process ends and at app start and quit;
plugins go over the initialize request. `scripts/probe-argv-secrets.ts` (header has the commands) proves it on fixtures: the
command line of its own child has a FAKE secret before and none after.
Check it without a login: `scripts/probe-setup-options.ts` (header has the two commands) runs the real options through the SDK on
fixtures and prints PASS/FAIL per check. With `CLAUNES_FAKE_SDK=1` every run writes a `fake-sdk: run started` debug line to
`<CLAUNES_HOME>/logs/` with its config dir, setup plugins, setting sources and MCP server names.
## Accounts (slice 14a, decisions 62 to 66)

An **account** is one Claude login in its own
config dir `~/.claunes/accounts/<id>/claude` (created empty; `claude` itself writes the login, transcripts and
`.claude.json` there, Claunes writes nothing else). A **profile** is a named setup attached to one account
(`Profile.accountId`); several profiles may share an account. `~/.claude` is only the read-only setup source.

- `window.claunes.accounts.{list,create,update,delete,status,login,cancelLogin,submitLoginCode,logout,acknowledgeAccountChange,mcpServers}`.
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
Try it: `CLAUNES_HOME=<scratch> CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9365`, and in its DevTools (port 9365) run
`await window.claunes.accounts.create({ label: 'Test-A' })`.

## Accounts and profiles in the window (slice 14c, decisions 61 to 64, 73 to 75)

Since slice 103a the Profiles and Accounts sections are not in the sidebar: **Settings** opens with two cards, Profiles and Accounts.
**Profiles**: icon, name, the label of its account and that account's login badge, "+ New profile". **Accounts**: label, email and
plan when reported, a state badge (green dot, orange "needs login", "changed" while an account change waits for you), "+ Add account".
A row opens its screen, which has a "‹ Settings" link back; the Settings row stays highlighted there and carries an amber count
pill when an account needs a login or its check failed. Drag the sidebar edge to resize (200..400 px, remembered).

- **Account screen**: Log in / Log out / Check now, the login sheet (a hint about the browser session, the streamed
  `account:auth-output`, then "Signed in as" with "That's right" or "Wrong account, log out"), a sticky banner when the login behind the
  account changed (until Dismiss), the profiles on it ("New profile on this account"), Rename, and Delete. Delete says why it cannot
  go before you try (profiles still on it, sessions running); main stays the authority and its message shows if it refuses.
- **Profile form**: name, color, icon, a required **Account** select (the last entry, "Add account…", opens a one-line form right there
  and selects the new account), six shared items from `~/.claude` (all on, decision 9), an **MCP servers** checklist from
  `accounts.mcpServers()` (names and transport; "secrets" marks servers whose config holds secrets, values never reach the window),
  telemetry, default model and permission mode. The profile screen shows the same, plus once the note that skills, agents and commands
  from `~/.claude` appear in sessions with the `shared:` prefix (decision 64), for example `/shared:my-skill`.
- **Onboarding** (decision 61, no names in code): with no account the home card is "Add your first account" (label, then straight to
  the login sheet); with an account but no profile it is "Create your first profile" with that account preselected and telemetry off.
- **Sessions**: the new-session dialog and Cmd+K read "Profile · account label · plan" (the plan is the live plan of a logged-in
  account); Needs me has one "account needs login" entry per account with a Log in button that opens the account and its login sheet;
  the session header shows the profile chip and the account label.
- **Archive**: filters for account and profile; Resume runs under the hit's account (decision 73).

Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`, add an account with "+" (not "Add and log in": that really starts a login),
create profiles, press Cmd+N.

## Login: one at a time, cancel, pasted code (fix/login-flow)

- One login per account: while `claude auth login --claudeai` runs for an account, `accounts.login(id)` returns that same promise and starts
  nothing. The login sheet can be closed or cancelled: **Cancel** (or closing the sheet) kills the process (`accounts.cancelLogin(id)`, SIGTERM,
  SIGKILL after 3 s) and the sheet goes back to the start with "Login cancelled."; the account keeps the state it had. Quitting the app kills
  a running login too (`will-quit`, and `exit`), so a restart never leaves a login behind that makes a second browser tab.
- The sheet shows the **sign-in address** from the CLI output as a line with a Copy button (open it in another browser), and always a
  **Paste code** field (`accounts.submitLoginCode(id, code)`, at most 512 characters, no control characters): only needed when claude.ai
  shows a code instead of returning to the app. Details of what the CLI prints and reads: `docs/SDK-FACTS.md`, "Login output and stdin".
- Try it without a real login: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 npm run dev`; Log in then runs a local script
  (prints a URL and the prompt, exits when it reads a line). `pgrep -f claunes-fake-login` shows it.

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
newline) and a Stop button while the session works. Props: `events`, `onSend`, `onAnswer`, `onStop`, `readOnly`.

When Claude asks a question (an `AskUserQuestion` card) you can type a message and send it instead of answering: the card reads Skipped and your message goes into the same turn (slice 59). A permission or plan card still blocks the composer.

Type / at the start of a message for the commands, skills and MCP prompts of this session; ↑↓ move, Enter or Tab inserts, Esc closes. /clear is not available yet: start a new session with ⌘T.

The right panel ends in a usage section with the plan limits of the session's account (5-hour, weekly, per model, with the time to reset), foldable with a click on its heading; with the panel out of sight, a dot on the Panel button warns from 70 %. Settings → Usage meter turns it off. (Slices 27 and 33, decisions 104 and 106 and the decisions of slice 33: built from the SDK's experimental usage call, at most one call per account per minute, hidden for API-key accounts and when no process of the account runs. Try it with the fake SDK: `CLAUNES_FAKE_SDK=1` shows 5-hour 24 %, Weekly 60 %, Fable 0 %, and `please hit the usage limit` turns the 5-hour bar red with "Limit reached".)

Opening a logged-in account, or a profile with an account, shows the same rows in a `Usage` card (under Login, under the Account card), also when no session runs: main asks on open with a short process that has no prompt, `Refresh` asks again (at most once a minute), `Updated 14:32` shows when the figures came in, and `Refresh failed.` keeps the old rows. No card for a signed-out account or with the meter off. (Slice 49.)

While a session or subagent works, Claunes keeps the Mac from idle sleep (Settings, Keep Mac awake; on by default). The screen still turns off, and a closed lid can still put it to sleep.

The installed copy in `/Applications` finds a new release by itself with your own `gh` (first check 60 s after start, then every 6 h), verifies and stages it. The sidebar footer then says `Update 0.7.3 ready` with `Restart now` (it also installs at your next quit, without reopening); Settings has an `Updates` card with the version, the switch, `Check now` and the state line. Test copies and `builds/` copies show `Updates only for the copy in /Applications.` and never run `gh`. (Slice 50; try it with the `CLAUNES_UPDATE_*` seams of `docs/slices/50-auto-update.md`, a fake `gh` and a scratch target.)

**Right panel: Overview and Files tabs (slice 17b, decisions 133 to 155 and 238).** The panel of a live session now has three tabs: Overview (an Environment section with the folder, branch, profile and account), Files and Terminal. Files shows the project tree with a preview (text, images, PDF, markdown; a text file of the project can be edited since slice 153), refreshes on changes, and offers "Open" in the file's own app; paths in a tool card or in the chat's markdown open in the same preview. Files outside the project open only when the chat mentioned them, and secrets, other accounts' config dirs and `<CLAUNES_HOME>/run` are always refused. To try it: start a session on a `Test-*` profile, press Cmd+\ and click Files. The Folder row of the Overview tab has Reveal and, since slice 47, **VS Code**, which opens the project folder in VS Code (stable VS Code only, brought to the front; `VS Code is not installed.` when it is missing).

**Right panel: Context, Connectors and Tasks (slice 17c, decisions 133 to 155 and 196).** The Overview tab continues with three more sections. Context shows how full the window is (a stacked bar by category, the tokens left before auto-compact, MCP tools per server and memory files) and keeps the last numbers, marked "as of", while a turn runs; a thin "Context compacted" divider appears in the chat after a compaction. Connectors lists the session's MCP servers by state with a Reconnect on a failed or login-needing one (there is no login button: Claunes cannot log in to an MCP server yet, so the row says so). Tasks shows the subagents and background shells of the turn as a tree with their usage, a Stop on each running one, and a click on a row jumps to its tool card in the chat, opening the nested cards on the way. To try it with the fake SDK (`CLAUNES_FAKE_SDK=1`): send `subagent tree` and open the panel on Overview (four task rows, one with no card: "Not in this chat."); send `compact` for the divider; send `read file` for a Read card whose path opens the Files tab.

**Tasks pinned in the panel (slice 60a, decisions 550 to 570).** Tasks left the Overview tab: they are their own block above Usage, visible on every tab of a session's panel (not in a plain chat, and not drawn while there are no tasks). It starts folded to one line (`▸ Tasks   2 running · 5 finished`), remembers its fold, never opens by itself, and shows up to 3 rows before it scrolls. A task with subtasks has a caret of its own (all collapsed; the meta line says `4 subtasks · 1 running`); the finished trees keep their closed `N finished` fold. To try it with the fake SDK: send `subagent tree`, open the panel and click the Tasks head, then the caret of the first row.

**Usage as rings (slice 60b, decisions 563 to 570).** The open Usage block in the right panel shows one small ring per limit side by side instead of a bar per row: the short label (`5h`, `7d`, the model name) in the ring, the percent and the time to reset (`4h 48m`) under it; four or more rings wrap to a next line. The arc takes the theme's accent, turns amber from 70 % and red from 90 %; `Almost out` and `Limit reached` and the reset date are in the hover text. The folded head and the Usage card on the account and profile screens keep their old look. To try it with the fake SDK: open the panel (shows 5h 24 %, 7d 60 %, Fable 0 %), send `please hit the usage limit` and the 5h ring turns red.

**Attaching files (decision 79).** The paperclip in the composer (or Cmd+Shift+A) opens the native file picker (several
files); dropping or pasting files works too. Images and PDFs reach Claude as content blocks, text and code files as text
with their name, and everything else (zip, office files, big files) as its absolute path in the message, so Claude reads
it with its tools. Chips show name, size and kind and can be removed; a calm note says when a file goes as a path. Dropped
files are limited to 5 MB and to images, PDFs and text (the renderer has no file path); use the paperclip for the rest.
To try it with the fake SDK: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_PICK=/abs/a.png,/abs/b.zip` makes the paperclip pick those
files without a dialog, and the fake reply lists the block types it received.

Your own messages sit in a warm accent-tinted bubble, and Skill cards (violet) and MCP cards (teal) stand out in the transcript with the real name in bold: `Skill claunes-spec`, `bc-code-atlas · bcatlas_diff` (slice 35, decisions 183-195; the colours are three variables at the top of `chat.css`). Every other tool card stays grey.

Your prompt stays pinned at the top of the transcript while you read its reply (slice 52, decisions 433-443): once your message has scrolled off, a 2-line copy sticks under the top edge, each turn pins its own prompt, and a click on it scrolls back to the full message. Try it in a test copy: Settings, Chat fixture, scroll down.

Copy from the app pastes clean into mail: structure kept, no fonts or colours (slice 38, decisions 239-248). Select text anywhere (a reply, a table, a code block) and press Cmd+C; the HTML on the clipboard has paragraphs, bold, lists, headings, code, links and tables with thin borders only, the plain text is unchanged, and text fields and the terminal keep their own copy. Hidden panes, collapsed sections and empty leftovers stay out of it. Spaces inside formatting and non-breaking spaces stay.

Your own messages show backticks as Claude's answers do (slice 43a, decisions 295-312): `` `code` `` becomes inline code, and a fenced block (three backticks, an optional language) becomes a code block with syntax colours and a Copy button, also in restored sessions and the Archive. Everything else stays literal text; the text that is sent does not change. In the composer (slice 43b) `` `code` `` and a fenced block show behind your text with the backticks dimmed; inside a block Enter adds a line and Cmd or Ctrl+Enter sends (Enter sends again from the line under the closing fence), and a hint line says so. Try: type three backticks, press Enter, type a line, then Cmd+Enter.

Message history (slice 159): in a chat's message box, Arrow Up on the first line brings back the messages you sent earlier in this chat (newest first), Arrow Down on the last line goes forward, and Down past the newest brings back what you were typing; after a send of a recalled message that draft comes back. Try it in a test copy: send two messages on the fake SDK, type a draft, then press Up, Up, Down, Down. Slice 162: the first and last line check measures the text without a scrollbar that takes space (Windows, or macOS with "Show scroll bars: Always"), so Up on the second line moves the caret instead of recalling. Slice 163: the row check also measures a caret at a soft-wrap point or in the middle of a word that wrapped as a whole as the next row, so Up there moves the caret instead of recalling (try it in a test copy: a long wrapped message, click at the start of the second line, press Up).

Plain chats (slice 45a, decisions 317-344; the main process only, the window follows in 45b): `sessions.startChat({ accountId })` starts a chat on an account with no profile and no folder of yours. It runs in `<CLAUNES_HOME>/chat-cwd` (0700; a session is a chat exactly when its folder is that one, so the folder never becomes a space or a recent project), with only `WebSearch`, `WebFetch` and `ToolSearch` built in, a short fixed system prompt, no setting sources (so no `CLAUDE.md`), hooks off, and the account's own plugins and MCP servers. Connector tools still ask first; a file that would go by path is left out with `Not attached:`; the terminal and the Files tab refuse a chat. Try it in a test copy: `window.claunes.sessions.startChat({accountId})`, then `send`. The probe of what the CLI does with those options is `scripts/probe-chat-options.ts` (results in `docs/SDK-FACTS.md`, "Plain chat").

Plain chats in the window (slice 45b): ⌘⇧N or the chat icon (in the Chats header above Spaces) opens a small dialog with an account picker (the account of your newest chat preselected; a logged-out account says `(needs login)`, disables Start and offers Log in). The chat opens in its own workspace (tabs and two panes as for a space; ⌘T there opens the dialog with that chat's account). Its header reads `<account> · Chat`, with the model picker but no mode picker, no `/` menu and no profile or folder; its right panel has Context, Connectors and usage only (no Files, Terminal, Environment, Tasks or Run). Done chats sit in a collapsed `Done (n)` group (newest 50, then a link to the Archive). In the Archive a chat shows `Chat` as its folder and Resume reopens it as a chat on its account. Try it in a test copy: press ⌘⇧N, Start, type a message.

Continue a chat on another account (slice 45c): a chat's header has `Continue on another account…` like a session. The dialog lists the other logged-in accounts (not profiles; a chat has none), copies the chat's transcript to the one you pick and opens it there as a new chat in the Chats section; the first message re-reads the conversation without the prompt cache. The old chat is marked Done and says `Continued on <account> as a new chat.` Try it in a test copy with two logged-in accounts; with one, the dialog says `No other account is logged in. Log in to another account first.` Behind it: `sessions.continueChatOnAccount(id, accountId)`; `continueOnAccount` on a chat answers `Pick an account: a chat has no profile.`

Session links (slice 48): right-click a session row in the sidebar (or open a tab's `...` menu) and choose `Copy link to session`; the item reads `Copied` and the menu closes. Paste the link into another session, on any account, and that session can read the first one's status and conversation or wait for it (read-only, 48a); a link in Claude's reply is clickable and selects that session, or opens it in history when it is Done. Try it in a test copy: right-click a row, then send `say link claunes://session/<id>` to a session on the fake SDK.

Nested sessions (slice 62): ask a session to do something in a nested session; a card asks you to allow the start, and the child opens under its parent in the sidebar, indented with a `↳`, in start order. A Done parent with an open child stays in the open list, dimmed, and opens read-only. The parent's prompt in the child and the done notice in the parent show as their own block with a left border, `From parent session` or `From nested session`, the title being a link that opens that session. Try it in a test copy (`CLAUNES_FAKE_SDK=1`): send `nest Fix tests|run the tests` to a session, allow the card, and look under the parent. Nested start without asking (slice 100, decisions 1162-1171): the start card of a Claude, Codex or Copilot session offers `Allow for this session` (`PermissionRequest.offersSession`; slice 100b: the button on all three start cards): later starts of that parent go through without a card until Claunes quits (memory only, kept when the permission mode changes, not copied to a handover continuation), and an account switch `Account.nestWithoutAsking` (`accounts.setNestWithoutAsking(id, on)`, default off, stored in `profiles.json` only, never in a config dir) skips the card for every session of that account; slice 100b shows it as the `Nested sessions` card right after Usage on every account screen, checkbox `Start and message sessions without asking` (slice 121c renamed it; it also covers messages between sessions on the same account), with the resolved lines `Allowed for this session` and `Allowed by the account setting`. A start without a card leaves a resolved line (`permission_request` with `autoAllowed` `session` or `account`, then `permission_resolved`); the 5-open-children cap still applies. Try it in a test copy: `nest One|x`, answer `{ kind: 'allow_session' }`, then `nest Two|x` shows no card; or turn the account switch on and `nest One|x` shows none.

Messages between sessions (slice 121a, main process, decisions 1381-1398): every project session (Claude, nested ones included; not a plain chat, not a scheduled run) gets two more `claunes-links` tools: `list_sessions` (the open sessions of every account, newest activity first, at most 50, with title, link, status, account, provider and folder; it gives no access to read them) and `send_to_session` (a message into another project session, arriving like a typed message under the header `From session "<title>" claunes://session/<id>`; `From parent session` and `From nested session` when the two are related). A card asks first (`Allow once`, `Allow for this session`, `Deny`); `Account.nestWithoutAsking` or `Allow for this session` skip it inside one account and leave a resolved line, until five messages in a row went through to one receiver without a card, when it shows again (the count restarts when you type in either session or allow a card); a message to another account always asks. An allowed send lets the sender read the receiver. A working receiver takes it into its running turn, an idle, stopped or failed one starts a turn, one that waits on a question or permission keeps it in memory until you answered (dropped, with a line for the sender, if it is stopped, failed or marked Done); a Done session is refused. The text is masked with `redact()`. When the turn the message started ends, the sender gets a notice `The turn after your message finished.` with the last reply, and an idle sender wakes. Codex and Copilot senders (121b) use the same tools (`CodexSendToSession`, `CopilotSendToSession` cards). The renderer (121c): the Claude card reads `Claude wants to send a message to "<title>"` with the message in the block (`Codex` and `Copilot` likewise), `Allow for this session` only when the card offers it (never for another account), the received block reads `From session` with a left border, and the account switch is renamed `Start and message sessions without asking`. Try it in a test copy (`CLAUNES_FAKE_SDK=1`, two `Test-*` sessions in one folder): send `list sessions` to one, then `tell <link of the other>|please say hello`, answer the card.

Permissions that last (slice 111, decisions 1259-1269): a permission card for a connector tool (`mcp__*`, not Claunes's own `claunes-links` tools) on a Claude session or chat offers `Allow once`, `Allow for this session` and `Always allow on <account>`. "Allow for this session" now really holds, by exact tool name, in memory until Claunes quits (kept when the session stops and restarts), and answering one card resolves the other waiting cards of that tool. "Always allow" stores the tool name in `Account.alwaysAllowedTools` in `profiles.json` (never in a config dir, nothing sent to the CLI's settings), applies to every session and chat of that account, and is listed and removable in the `Always allowed tools` card right after `Nested sessions` on a Claude account screen. A granted call shows no card, only its normal tool card. Codex, Copilot, Bash, Edit and Write are unchanged; "Allow for this session" shows on those only when the SDK offers a session rule. Try it in a test copy (`CLAUNES_FAKE_SDK=1`): send `search the connector please`, answer `Allow for this session`, send it again: no card; or answer `Always allow on <account>` and look at the account screen.

Built-in browser, main process (slice 112a, decisions 1270-1291): every Claude session and plain chat gets a page of its own inside Claunes (a sandboxed Electron view of 1280x800 with no preload, parked in a hidden window), driven by the model through twelve tools of the in-process server `claunes-browser` (`navigate`, `go_back`, `go_forward`, `reload`, `screenshot`, `read_page`, `click`, `type`, `press_key`, `scroll`, `run_javascript`, `read_console`). Website logins are kept per profile (per account for chats) in Electron's own storage (`Partitions/claunes-browser-*`), so two chats on two subscriptions work in a browser at the same time with no Claude login, no Chrome extension and no Chrome. Only http and https addresses open (localhost and LAN included); site permissions (camera, location and so on) are denied; the page reports itself as plain Chrome. The three read tools never ask; the nine action tools ask like a connector tool with `Allow once`, `Allow for this session` and `Deny`, never `Always allow`. A download waits for the user's answer (the save bar comes with 112b), is capped at 500 MB and is refused in a chat. While it waits its file sits in `<userData>/browser-downloads/<uuid>/` (decision 1292: `pause()` does not hold a small or fast download, so nothing is written to a project folder before the answer); Save moves it to `<session folder>/downloads/` and takes it off the list, Refuse, a cancel or the close of the page removes the staged file, and the folder is emptied at app start. The page is made at the first tool call and closed when the session is marked Done (or continued on another account) or Claunes quits. A profile has a switch `browserEnabled` (on by default; the form comes with 112b); a session with the browser no longer gets the Claude in Chrome off note. The Browser tab comes with 112b, the window with 112c. Since slice 138 the tools live in `src/main/browser/toolset/`, one file each (`tools.ts` only re-exports), and the dev fake SDK has one generic verb, `browser call <tool> <json>`, that calls any tool by name. Apps in frames: element numbers, wait_for, console-mode scripts; issue #20 (slice 143: the server instructions of every session and chat tell the model to use element numbers and `wait_for`). Since slice 141 `click`, `type` and `scroll` take the number of an element from the last `read_page` (`src/main/browser/elements.ts`): the element is brought into view first, also inside a frame of the same site, a click on a covered element is refused with what covers it, and `scroll` turns the wheel over an element, a point or the middle of the page and says what scrolled, where it is now and whether it is at an end. Since slice 142a the read-only tool `read_table` (`src/main/browser/table.ts`) answers a grid of the last `read_page` by its number as tab-separated text with every column, also the ones scrolled out of view (`columns` picks some by name; 200 rows, cells cut at 80, 20,000 characters; `, only the drawn rows` when the grid's `aria-rowcount` says it holds more). Since slice 142b `click`, `type` and `press_key` say what they caused on the lines after their own answer (`src/main/browser/settle.ts`, `toolset/effects.ts`): `Address: <new address>` alone when the page moved, `Dialog opened: "<text>"` with each button and its coordinates, `Dialog closed.`, `Checked: true -> false` or `Value: "100" -> "1007"` (the field's value is never read when it is a password). Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` profile): send `browse http://127.0.0.1:8765/` (a page of your own server); the session shows `claunes-browser: navigate` and `read_page`, and `await window.claunes.browser.state('<session id>')` gives `exists: true`.

Built-in browser, reads inside frames (slice 139, issue #20): `read_page` now reads the page and every frame of the same site (5 deep, 20 frames; a frame of another site is listed as a box, not readable): a `Sign-in:` line, open dialogs first with their buttons, the text per frame, up to 300 numbered links, buttons, fields and checkboxes with state, row label and page coordinates (`(frame 1)`, `(off screen)`), and one numbered line per grid. A page that asks for a sign-in (a password field, or a Microsoft, Google or GitHub login address) says so in `read_page` and after every `navigate`, `go_back`, `go_forward` and `reload`. Try it in a test copy: `browse http://127.0.0.1:8765/` with `scripts/fixtures/browser-frames` served there, then `browser call read_page {}`.

Built-in browser, waiting (slice 140a): there is a thirteenth tool, `wait_for` (read-only, no approval, skips the queue): `wait_for { text }` waits until a text is on the page or its same-site frames, `{ gone }` until it is no longer there (`timeoutMs` 1,000 to 30,000, 10,000 by default; a timeout is a line like `Not found after 10 s: "..."`, not an error), and `navigate` takes `waitFor` (text, at most 10 s) so a page that draws after it loaded is read when it is there. Try it in a test copy: `browser call navigate {"url":"http://127.0.0.1:8765/","waitFor":"USER.J"}` answers `Found "USER.J" after 1.6 s.` (fixture `scripts/fixtures/browser-frames/`).
Built-in browser, console-mode scripts (slice 140b): `run_javascript` works like the DevTools console, so a second `const d = ...` no longer fails, `await` works at the top level and an object or a promise comes back as its value; `frame` (the number from the last `read_page`) runs the code inside a frame of the same site, and a frame of another site answers `Frame <n> is not readable.`. Try it in a test copy: `browser call run_javascript {"code":"const d = 1; d"}` twice answers `1` both times, and after the seed of slice 138's contract C4 `{"code":"document.title","frame":1}` answers `"Inner app"`.
Built-in browser, the page in use (slice 147a, decisions 1622-1630): `read_page` numbers only what can be used. An app that keeps an earlier page in the DOM behind the page in use (Business Central does, as `inert` views) no longer fills the 300 numbers: elements, grids, dialogs, frames and text of an `inert` part are left out and counted in one line (`(3 elements of a part of the page that is switched off were left out)`), and `aria-hidden` elements get no number. A name comes from `aria-labelledby` first (`checkbox "Register Time (Blank)"`), a field shows `value "3"` (never a password's), the row label reads the values of fields and is left out in a header, and a field the page marks `aria-invalid="true"` is listed in an `Invalid fields:` block with its message. Above 300 elements the ones in view come first (`(300 of 326 elements listed, the ones in view first)`). The helpers live in `src/main/browser/label.ts`. Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` profile, `python3 -m http.server 8765 --bind 127.0.0.1 --directory scripts/fixtures/browser-frames`): `browser call navigate {"url":"http://127.0.0.1:8765/layers.html","waitFor":"USER.A"}`, then `browser call read_page {}` lists `checkbox "Register Time (Blank)" in row "USER.A" [unchecked]` and no line of the inert part.

Built-in browser, focus and invalid fields in action results (slice 147b): the answer of `click`, `type` and `press_key` says which field has the focus and which field became invalid. Without an element number, a moved focus prints one line (`Focus: input "Quantity" value "3" in row "USER.A"`), `Value:` or `Checked:` only appears when the same field changed (a Tab no longer prints the value of whatever had the focus), a click by x/y watches the element under the point (`Checked: false -> true`), and a field that became `aria-invalid="true"` prints `Invalid: <field and message>` (at most 5). A password's value is never printed. The snapshot lives in `src/main/browser/settle.ts`. Try it in a test copy (as above): after `read_page` on `layers.html`, `browser call click {"x":321,"y":51}` answers `Focus: input "Quantity" value "3" in row "USER.A"`, `browser call type {"text":"abc"}` answers `Value: "3" -> "3abc"`, and `browser call press_key {"key":"Tab"}` answers `Focus: button "After"` and an `Invalid: input "Quantity Your entry of ...` line.

Built-in browser, passkey hint (slice 146, decisions 1636-1641): when Entra's sign-in waits for a passkey (`login.microsoft.com`, a path with `/bridge/fido`), the Browser tab and the browser window show a bar `This sign-in asks for a passkey. Claunes cannot use passkeys for this site. Choose "Sign in another way".` with a `Dismiss` button (the next load of such a page shows it again), and `read_page` and the answer of `navigate`, `go_back`, `go_forward` and `reload` carry a `Passkey:` line that tells the model to ask the user for another sign-in method. `login.microsoft.com` now counts as a sign-in page (`Sign-in:` line). A URL rule only: no script runs in the page, and passkeys themselves still do not work in the built-in browser. Try it in a test copy: only the real Entra page shows the bar (the rule is the host); `state.passkeyHint` of `await window.claunes.browser.state('<session id>')` is `false` on a page of your own server, also on a path with `/bridge/fido`.

Built-in browser, the Browser tab (slice 112b, decisions 1270-1297): the right panel has a fourth tab `Browser` for Claude sessions whose profile has the switch on and for Claude chats. It has a toolbar (Back, Forward, Reload, an address field: `example.com` gets `https://`, `localhost` and `127.0.0.1` get `http://`, other schemes show `Only http and https addresses can be opened.`), a bar with `Save` and `Refuse` for the oldest waiting download, and the page itself, which the main process lays over the tab and scales to fit (always laid out at 1280x800; under 320 px wide the tab says the panel is too narrow). The page steps aside while a dialog is open. The first browser tool call of a session in view opens the panel on the tab; a call while the tab is not shown lights a dot on its label. The profile form has the switch `Built-in browser` (on by default, takes effect when a session starts, hidden for Codex and Copilot) and the profile screen a row for it. Two pages of one profile share Electron's zoom per site, so every tool action now waits for its turn on the jar (one action at a time per profile, give up after 20 s with `The browser is busy with another session on this profile. Try again.`), puts its own page's zoom back first and gives the other shown pages of the jar theirs back after it (`read_console` skips both). Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` profile, the panel widened): select the session, send `browse http://127.0.0.1:8765/`; the panel is on the Browser tab with the address in the field, and typing `127.0.0.1:8765` and Enter loads it.

Built-in browser, the window (slice 112c, decisions 1315-1316): the toolbar of the Browser tab has `Open in window`: the page of the session moves into a window of its own (`Browser - <session title>`, 1280x872, minimum 360x300, one per session) with the same toolbar, where `Back to panel` puts it back; the tab then says `The browser of this session is open in its own window.` with a button `Bring back`. Closing the window by its close button brings the page back, and ending the session closes the window. To try it: open a session of a profile with the built-in browser, ask Claude to open a page, press `Open in window`, click in the page, press `Back to panel`. Zoom re-applies that come from the page's own events (a load that finishes after a tool action) no longer upset the page of another session on the same profile: they wait while that page holds the browser, and the shown pages get their zoom back when the action ends.

Built-in browser, fills the frame (slice 120a, decisions 1369-1380): the page is now always 1280 CSS px wide, zoomed to the width of the Browser tab or of the browser window, and its height follows the frame (400 to 1600; taller or lower frames leave an empty strip below or at the right; under 320 px wide the tab still says it is too narrow). A hidden page keeps the height it was last shown at. The model hears the size in every result (`Size: 1280x<h>` in `read_page`, the screenshot line, the click error), and `screenshot` now captures the whole view resized to 1280 x the page height, so the PNG has no black area. Try it in a test copy: widen the panel, `browse http://127.0.0.1:8765/`, then `node scripts/eval-window.mjs <port> 'innerWidth+"x"+innerHeight' 8765` gives `1280x<panel height / (panel width / 1280)>`.

Built-in browser, visible pointer (slice 120b): every click of the model on a shown page (panel or window) glides an arrow in the theme's accent colour (outline in the text colour) to the point in 300 ms, pulses a ring there, and fades after 2 s; a click on a hidden page shows nothing, and `screenshot` removes the pointer first so the model never sees it. The colours follow the theme at the next click. Try it in a test copy: with the Browser tab shown, send `browser click 100 100`; `node scripts/eval-window.mjs <port> 'Boolean(window[Symbol.for("claunes.pointer")])' 8765` is `true` while it runs and `false` 3 s later.

Built-in browser, a page that asks to stay (slice 148): a page can ask to stay when it is left (`beforeunload`; Business Central does while a card is open). The model's `navigate`, `go_back`, `go_forward` and `reload` then answer an error ("The page asks to stay ...") instead of `Opened <old address>`, and `leave: true` on those four tools leaves anyway (the answer ends with "The page asked to stay and was left."). Any other action of the model that makes the page ask (a click, a key) gets the note "The page asked to stay, so it was not left. ..." on its result. waldo's own toolbar (address, back, forward, reload) shows a `Leave this page?` dialog (Leave or Stay, default Stay) that does not block the main process; Stay keeps the page, Leave repeats the action. A link clicked inside the page just stays. A test copy never shows the dialog: it answers Stay, or Leave with `CLAUNES_BROWSER_LEAVE=leave`. Try it (test copy, `scripts/fixtures/browser-frames` served on 127.0.0.1): `browser call navigate {"url":"http://127.0.0.1:8765/stay.html"}`, `browser call read_page {}`, `browser call click {"element":<N of Arm>}`, then `browser call navigate {"url":"http://127.0.0.1:8765/index.html"}` answers the stay error and `run_javascript {"code":"document.title"}` is `"Stay fixture (armed)"`. Probe: `npx electron scripts/probe-browser-unload.mjs --user-data-dir=$(mktemp -d)`; facts in `docs/SDK-FACTS.md`.

Built-in browser, dark mode (slice 155, decisions 1772-1777): the profile option **Built-in browser** is now No / Standard / Dark Mode (`browserMode`; a stored `browserEnabled` is read as Standard or No and dropped at the next save). Dark Mode sends `prefers-color-scheme: dark` and switches Chromium's page darkening on for the profile's pages over CDP (`APPEARANCE_CDP` in `src/shared/browser.ts`); saving the profile changes the open pages at once, both ways, without reloading them (`BrowserPages.refreshAppearance`, `src/main/browser/appearance.ts`). Plain chats stay Standard. Standard follows the OS, so on a Mac in dark mode a Standard page already reads the dark preference and is only not darkened. Probe: `npx electron scripts/probe-browser-dark.mjs --user-data-dir=$(mktemp -d)`; facts in `docs/SDK-FACTS.md`. Try it in a test copy (`CLAUNES_FAKE_SDK=1`, `Test-*` profiles, `python3 -m http.server 8766 --bind 127.0.0.1 --directory scripts/fixtures/browser-dark`): a session on a Dark Mode profile runs `browser call navigate {"url":"http://127.0.0.1:8766/plain.html"}` and the page reads (18,18,18) at its middle pixel, a Standard one (255,255,255).

Claude in Chrome (slice 63): a profile has a `chromeEnabled` setting (off by default), switched with "Claude in Chrome" in the profile form, right after "Export telemetry"; the profile screen shows it as a row. With it on, every real session of that profile, in the app in /Applications only, starts `claude` with `--chrome` and gets the browser tools of the Claude in Chrome extension; chats, the command list, titles and usage runs never do. A copy that is not the installed app logs `chrome skipped: not the installed app` and says so once in the chat. After the first turn of a launch, a chat notice says when Chrome is not connected; Connectors in the right panel shows the state. Each `--chrome` start points the one global Chrome manifest at that session's binary (last start wins). `scripts/probe-chrome.ts` is the probe (`--fixture` without a login, `--live` for waldo). Try it in the installed app: switch it on, start a session, ask "list my open Chrome tabs" and watch for the approval card (decision 617).

Chrome off note (slice 64): a real session whose profile has Claude in Chrome off, or whose copy skipped it, is told so in the instructions of its `claunes-links` server, with the way to turn it on (the switch in the profile form) and the request not to start `claude --chrome` from Bash on its own unless you ask for it. Nested sessions get it too; chats and sessions with Chrome on do not. A resumed conversation keeps the note it started with until it is compacted. Try it: in a profile with the switch off, ask a session to open a web page; it should say the switch is off (decisions 618-622, for review).

What you type in a chat's composer, and the files you attached, stay with that chat while the app runs, also when you move to another session or screen; they clear on send, come back when a send is refused, and are gone after quitting or closing the window.

To try it without a session: open Settings and press "Chat fixture" for a canned 30-event log; the permission card at the
bottom can be answered and the composer used. (The `CLAUNES_FIXTURE` environment variable is gone since slice 08.)

## MCP servers

Replaced by `window.claunes.accounts.mcpServers()` (slice 14a, decision 63): names only, no sync, no drift. See "Accounts" above.

### MCP servers on an account (slice 19b, decision 113)

The account's screen has a card "Plugins and MCP servers" (MCP servers here, plugins below). "Add MCP server" takes a name (1 to 64 of
`A-Z a-z 0-9 _ -`), a kind (a command with arguments and environment variables, or an http or sse address with headers; values in password
fields, never shown again) and keeps it in `<CLAUNES_HOME>/accounts/<id>/mcp-servers.json` (0600, folder 0700, written atomically by
Claunes, never in the config dir, never archived, moved to the Trash with the account). Every profile on that account gets the servers in
**new sessions**, whatever its own server list says, through the 0600 run file of decision 80 (so no secret is a command-line argument); the
account's server wins a name clash with `~/.claude` (the sheet says so). A URL with a user name or password is refused; a corrupt file is
reported by file name and the session starts without those servers, with a notice. Remove edits only that file. A profile's screen lists
"From this account" read-only.

Claunes does **not** log in to a server that needs it (no Authenticate yet, waldo's manual check M1 first): an http or sse row has "Needs a
login?" with a **Copy login commands** button (slice 154b; the same button sits under a `needs-auth` row of Connectors), which puts a block on the clipboard that
registers the server on the account exactly as the session gets it (headers included) and runs `claude mcp login`; `claude` runs it and writes `.claude.json`,
not Claunes. Try it in a test copy:
`CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`, add a Test account and profile, open the account, "Add MCP server", start a session
and look for `"mcpServers":["<name>"]` in the `fake-sdk` "run started" line of `$CLAUNES_HOME/logs`.

### Plugins on an account (slice 19c, decision 117)

On the same card, "Install plugin" opens a sheet: the marketplaces of this account (read from its files), "Add marketplace" (a folder, `owner/repo` or a git or
https address; a user name, password or query string in the address is refused, because the address would show in the process list), "Show available" (it may
use the network: the CLI adds its own directory) and Install per plugin. The fixed text says a plugin runs code on this machine with your rights. Claunes
does not install anything itself: it runs `claude plugin ...` with this account's folder as `CLAUDE_CONFIG_DIR`, one command at a time per account, only on a
click, and shows the CLI's own error when one fails. A marketplace that installs a plugin through a command it declares gets a confirmation that shows the whole
command and its sha256; only then does it run. The plugins installed on an account reach **every profile on it in new sessions**, whatever the profile shares
from `~/.claude`; the account's plugin wins a name clash, and two plugins of one name on one account are refused (a session cannot tell them apart). "Options"
saves a plugin's non-sensitive options through stdin and passes them to new sessions in the 0600 run file; a sensitive option shows the terminal command
instead. Uninstall asks first. A profile's screen lists the account's plugins read-only. Try it in a test copy: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`,
a Test account and profile, "Install plugin", add a local marketplace folder, install, start a session and look for the plugin's `installPath` in the `fake-sdk`
"run started" line of `$CLAUNES_HOME/logs`.

## Archive browser

Slice 11. "Archive" at the top of the sidebar opens a search over every archived session (all profiles, and sessions from before
Claunes). Filters: account, profile, project, date range. Each result shows title, profile, project, date and a snippet with the match
highlighted; the right side replays the session read-only with the chat renderer (`archive.replay`, built from the archived file,
gzip or plain, newest version; one tool result is cut at 50,000 characters and 20,000 events, the export has no cut). A calm line
at the top shows "Importing 120 of 3,477" or "Indexing N sessions" while the background work runs. Sub-agent and tool-result files
are archived but not indexed, which the empty-result text says.

- **Resume** runs under the hit's account (a transcript exists only in the config dir it was written to), with the hit's profile for its
  setup or, for an import, the first profile on that account (decision 73), and the message you type as the first turn. It is disabled,
  with the reason, when Claude Code no longer has the transcript, the account is deleted, no profile uses it or it is `~/.claude` history.
  A session Claunes already knows shows "Open session" instead.
- **Export Markdown** (`archive.saveExport`: save dialog, then `## You` / `## Claude` sections, tool calls as collapsed
  `<details>` with their result). A Codex session (slice 79) is exported through the same read-only route as the window (`thread/read`, else the archive copy), without its limits: `## You` / `## Codex`, a picture as a `Picture: <prompt>` line, a notice (the archive-copy one) as a quoted line. The export is faithful, not redacted; the save dialog and the confirmation say it can contain
  secrets from tool output. The file is written owner-only.
- The cleanupPeriodDays offer (decision 31) is gone (slices 14a and 14c).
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
- Codex archive (slice 77a, decisions 808-813): a Codex account's home is an archive root too (`layout: 'codex'`), but only its rollouts
  (`sessions/`, `archived_sessions/`) and pictures (`generated_images/`) are copied, byte-exact, to `<archive>/<account id>/codex/...`
  (`src/main/archive/copy/codexLayout.ts`); the login, SQLite files, locks and `history.jsonl` are never read. A `.zst` rollout is
  copied and neither gzipped nor indexed, and pictures are never gzipped; the archive copier never follows a symlink (any root). The user and agent texts of a rollout are searchable (`codexRollout.ts`, best effort): a
  thread Claunes started indexes into its own session, any other thread becomes an `external` row `codex-<thread id>` with its project
  folder. Try it: run a Codex session in a test copy, then search the Archive for a word of it.
- Copilot archive (slice 80a, decisions 845-856): a Copilot account's home is an archive root too (`layout: 'copilot'`), but only the conversation
  files of `session-state/<id>/` are copied, byte-exact, to `<archive>/<account id>/copilot/session-state/<id>/` (`events.jsonl`, `workspace.yaml`, `plan.md`,
  `checkpoints/`, `files/`, `research/`; `src/main/archive/copy/copilotLayout.ts`); `config.json`, logs, `session-store.db`, `session.db*`, locks and
  holds are never read, and only `events.jsonl` is gzipped. Its user and assistant messages, tool inputs and outputs are searchable (`copilotEvents.ts`,
  [inferred] line shape): a session Claunes started indexes into its own row, any other becomes an `external` row `copilot-<session id>`.
  Slice 80b: the Archive shows a Copilot session read-only from the files, never through a runtime (`src/main/archive/copilotReplay.ts`: the account's own
  `events.jsonl`, else the newest archive copy, through `historyEvents` without its 300-event cap), Export writes `## Copilot` Markdown, the `Copilot` tag sits
  after the account, and Resume keeps the Copilot session id and continues it while its `events.jsonl` is still in the account's home (else: `Copilot no longer
  has this session, so it cannot be resumed.`; nothing is copied back into a Copilot home). Try it: run a Copilot session in a test copy, search the Archive for a
  word of it, open it, export it, resume it.
- Copilot setup (slice 82b): Copilot sessions get your MCP servers, the shared CLAUDE.md and your skills; built-in `/` commands never run. Details in the GitHub Copilot section below.
- Copilot `/` menu (slice 82c): in a Copilot session, typing `/` lists `Your skills`, `Project skills` and `Copilot skills`; a pick inserts `/name `. A Copilot chat has no menu; Claude menus are unchanged.
- Copilot links and nested sessions (slice 83a, main process; the start card comes with 83b): a Claude, Codex or Copilot session reads and waits for a Copilot session through its link (`Copilot:` lines, `(Copilot)` in the cross-account notice, a closed one from its files), and a Copilot session gets `read_session` and `wait_for_session` as SDK tools and `start_session` for a nested Copilot session. Not verified live: waldo's M1 is the first real call.
  Slice 83b: the `CopilotStartSession` card is a Copilot card (`Copilot wants to start a nested session "<title>"`, the child's prompt in a block cut to 4,000 characters, the reason naming the Copilot mode, only `Allow once` and `Deny`). Try it in a test copy with `CLAUNES_FAKE_COPILOT=1`: send `call-start` to a Copilot session.
- Copilot handover (slice 84a, main process; slice 84b, the window: the "Continue on another account…" button is back on a Claunes Copilot session or chat, and its dialog says the conversation goes as text with the first message, with its own archive line, warning, empty-list text and `Starting…`; Claude and Codex dialogs are unchanged, Codex has no button): a Copilot session or chat continues on another Copilot account as a NEW session whose first message carries the earlier conversation as text (`<claunes-handover>`, up to 120,000 characters, read only from the source's `events.jsonl`, else the archive copy); nothing is written into either Copilot home. Claude and Codex handover is unchanged, and a Copilot conversation never goes to a non-Copilot account. `node out/probe/copilot.cjs --live-handover` (H-1 to H-3) is waldo's to run once. To try it with the dev fake: `CLAUNES_FAKE_COPILOT=1`, two Copilot accounts, `sessions.continueOnAccount` through the bridge.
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

## Spaces (decisions 77, 78, 88, 112)

A space is a git repo, or a folder you started a session in from Claunes. The **Spaces** section of the sidebar lists those, open spaces first, then newest activity: the name, its live sessions with their badges and, when expanded, **Done (n)**. Temp clones, `.cache` folders, repo subfolders, parents of repos and repos that no longer exist stay out of the sidebar and remain in the **Archive**; starting a session in such a folder makes it a space. Sessions in a Claude worktree (`<repo>/.claude/worktrees/<name>`) show in the Done group of the repo. Done sessions stay under their space, newest first, with the imported and outside-Claunes ones marked "history". Click one to read it read-only (the archive replay), then Resume it or, for a Done Claunes session, Open session. The group shows the newest 50; "Show all in Archive" opens the archive listing that folder and its worktrees.

- **+** on a space starts a new session there with the folder's default profile preselected (decision 88), else the profile last
  used there (you can pick another). Cmd+N does the same once a folder is chosen. The last used profile is remembered per folder
  on every start.
- **Default profile per folder** (decision 88): **...** > **Default profile ▸** lists "Last used (automatic)" plus one radio item
  per profile; the checked one is the pin and wins over the last used profile. The New session dialog has the same switch as a
  checkbox, "Make this the default for this folder" (checked when the selected profile is the pin): Start with it checked pins
  the selected profile, Start with it unchecked while the selected profile was the pin clears it, anything else leaves the pin
  alone. Useful in a folder where you alternate between accounts.
- **...** (or right-click) hides a space; **Hidden spaces** at the bottom brings it back. Hiding deletes nothing, and starting a
  session in a hidden folder shows it again.
- **...** (or right-click) > **Copy path** puts the space's full folder path on the clipboard; the item reads `Copied` and the menu closes (slice 54).
- **...** (or right-click) > **Reveal in Finder** and **Open in VS Code** act on the space folder; a folder that no longer exists shows `That folder no longer exists` in the item (slice 89).
- Only spaces with an open session show (plus the one you are looking at), the rest sits under **Show all (n more)** until **Show fewer** or a restart; the filter field at the top searches all folders by name. New session and New chat are small icons in the Spaces and Chats headers (the bottom buttons are gone; ⌘N and ⌘⇧N are unchanged; slice 51).
- Favorite spaces (slice 102, decisions 1195-1206): **...** (or right-click) > **Add to favorites** moves a space into a **Favorites** group at the top of Spaces (by name, always listed, also without an open session and in the collapsed list); a filled ★ before its name removes it again, as does **Remove from favorites**. Hiding a space clears its favorite; starting a session keeps it. To try it: right-click a space under **Show all**, Add to favorites, then restart the app.
- Scheduled runs start nested sessions (slice 167a, decisions 1913-1925): a run gets `start_session` (the account switch or a session grant skips the card, else it waits in Needs me), at most 5 children working at once; the run is told to wait for them with `wait_for_session` before `report_run`, never takes a child's notice as a turn (an info line instead), and a child whose first turn ends while the run is open finishes quietly. A run with a working child does not close quietly; marking a run Done (or its quiet close) also marks its idle, failed and stopped children Done; the slot skip and Run now count the previous run's working children; children of a run are in no space. In the Scheduled section (167b) a run's children sit under it as `↳` rows with their own Done check; a closed run with an open child stays listed, dimmed; a run's child opens full width and is never a tab. To try it: a test copy with the fake SDK, a schedule whose prompt is `nest Check A|say done` (create it through the Assistant: `assistant schedule <folder>|Sweep|0 8 * * *|nest Check A|say done`), then **Run now**.
- Agents screen history (slice 169a, main only, nothing visible yet): the app keeps the state changes of every Claunes session for 24 hours (database table `session_states`, pruned at start; `brain.history(since)` and the `brain:state` event) and the usage figures of each account's current window in memory (`usage.samples(accountId)`); settings `brainLens` and `timelineSpan`. The tabs and lenses that read them come with 169b to 173.
- Agents screen tabs (slice 169b, decisions 1930-1959): the Agents screen (`⌘⇧B`) has a tab strip with **Accounts** and **Spaces** (Timeline, Needs me, Quota and Map appear when slices 170-173 land). Press `1` or `2` (top-row digit, Shift is fine, not while typing) or click; the tab is remembered. **Spaces** draws one lobe per space (favorites first, at most 8, then `Other spaces`, then `Chats`) with the account as a coloured ring round each neuron and a `Ring` key at the bottom. Try: open Agents, press `2`, then `1`; click a neuron and type `2` in its composer (the digit lands in the composer). Guide: `docs/user/agents.md`.
- Agents lens Needs me (slice 171): the **Needs me** tab (press `4`) shows a radar and a queue. Each session that waits for you is a dot: the distance from the centre grows with the square root of the minutes it has waited, the sector is its account, and a hover or click opens its row. The queue lists the oldest first with `Allow` / `Deny` for a permission, `Answer` for a question, `Hand over…` for a limit or error, `Open chat` and `Open session`. Try: open Agents, press `4`, let a fake-SDK session ask for a permission, answer it from the queue. Code in `src/renderer/src/brain/lenses/needs/`.
- Agents lens Map (slice 173): the **Map** tab (press `6`) is a treemap of every shown session: account, then space, then session; the area is its tokens (1,000 when none are reported) and the colour its state, a session that needs you pulses. Hover for title, runtime, account, state, space and tokens; click opens the chat panel. Try: open Agents, press `6`, hover a tile, click it, resize the window. Code in `src/renderer/src/brain/lenses/map/`.
- Agents lens Quota (slice 172): the **Quota** tab (press `5`) draws, per account, the first window's usage line from the samples the app keeps (`usage.samples`, it never fetches), a dashed projection over the last 60 minutes (per hour, or to the window's end when the window has no reset time), the sessions that use the most tokens, and a headline that warns when an account is on track to hit its limit before reset. Try: open Agents, press `5`, hover a line. Code in `src/renderer/src/brain/lenses/quota/`.
- Done check marks on Spaces sessions (slice 164, decisions 1861-1867): hover a session row under a space (child rows too, not a Done parent or a row of another Mac) and click the check mark at its right to mark it Done, with the tooltips, disabled rule, busy state and failure note of the Scheduled section (`Could not mark 1 session done: ...` under the space's rows). To try it: hover an idle session in a test copy and click its check; it moves to the space's **Done (n)**.
- Every space shows its git branch (slice 56): `⎇ main` at the right of its tab strip, before `+` (not in the sidebar, decision 495). It is read from `.git/HEAD` (never by running `git`), again on every spaces refresh and when the window gets focus; a detached HEAD shows `⎇ abc1234 (detached)`, a folder that is not a repo shows nothing.
- Changes of a space (slice 57a, decisions 496-512): next to the branch the tab strip shows `● 3` (files with uncommitted changes, staged, unstaged and untracked) and `↑2` (local commits no remote branch contains), each hidden at 0, and `(merging)` / `(rebasing)` during one. Claunes now runs the user's `git` for the open space only (hardened: no fsmonitor, hooks, pager or external diff; minimal environment; 10 s timeout; read-only), refreshed on session status changes and window focus. To try it: start a session in a git folder with a change and open its space.
- The Changes window (slice 57b): click the `⎇ main  ● 3  ↑2` label (also on a clean branch) to open a separate window per space (clicking again focuses it) with every uncommitted change (`Uncommitted (n)`, status M A D R U ?, untracked files as added lines) and the 50 newest unpushed commits (`Not pushed (n)`) as highlighted diffs, unified or `Side by side` (remembered in the app settings as `diffLayout`), and `Open in VS Code` per file. It is read-only; it reloads on window focus and `Refresh`, never by itself. Binary files, files over 3,000 lines or 1 MB and more than 500 files are cut with a note. To try it: click the branch label of a space with changes.
- Try it: start sessions in two folders with different profiles, mark one Done, open it from "Done (1)", pin a default profile
  in one of them from **...** > **Default profile**, then press **+** on that space. Needs me and Cmd+1..9 work as before.

### Tabs and panes (slice 21b, decisions 99, 107)

- Click a space's **name** in the sidebar (the caret still folds its Done list): the detail area shows that folder's live sessions
  as tabs, oldest first, with **+** (new session there) and **Split** at the end. A new session appends a tab, **Mark done** (the x, or
  the tab's ... menu) removes it; a working session cannot be closed from the strip (Cmd+. stops it).
- **Split** (or Cmd+Shift+D) shows two sessions side by side, each with its own chat and composer; the divider moves between 30 % and
  70 %. A tab click shows the session in the focused pane, the ... menu has "Show on the left / right". The sidebar, Needs me, Cmd+1..9
  and Cmd+K land in the focused pane. Two panes need 720 px of detail width.
- Shortcuts: Ctrl+Tab / Ctrl+Shift+Tab or Cmd+Shift+] / [ next and previous tab, Cmd+T new session in this folder, Cmd+Shift+D split,
  Cmd+Alt+Left / Right focus a pane. Cmd+\ (panel) and Cmd+Shift+A (attach) act in the focused pane only; the panel state is shared.
- Tabs, split, widths and the last folder are remembered across restarts (`localStorage` key `claunes.workspaces`, nothing in
  `~/.claunes`); the app reopens the last folder on its session. Both panes count as "viewed" for notifications while the window is focused.
- Try it: start two sessions in one folder, click the folder name, press Split, send a message in each pane, then press Ctrl+Tab.
- Check on a Belgian or French AZERTY Mac layout: Cmd+Shift+[ / ] and Cmd+\ need Alt there, so `event.key` may not match and the shortcut may not fire. Ctrl+Tab is the fallback for tabs; Cmd+Shift+D and the Panel button still work.

## Fold the sidebar (slice 23; the account/profile filter was removed in slice 103b)

- **Chats**, **Scheduled** and **Spaces** each fold away with the caret in their header. The fold is remembered across restarts
  (a layout preference, kept in the window's local storage); the Spaces header's New session icon stays visible when it is folded.
- Since slice 103b there is no account or profile filter on Spaces, Chats or Scheduled (decision 92 revised): clicking an account or a
  profile now happens on the Settings cards and only opens its screen. The Spaces name filter field stays.
- Try it: fold a section, quit and reopen; open Settings and click a profile, then check Spaces shows every space as before and there is no chip.

## Many sessions, Needs me, shortcuts (slice 08)

The sidebar groups sessions by folder (see **Spaces** below); sessions carry badges (🟢 working, 🟠 waiting, ⚪ idle, bold when unread, 🔴 error, ⏸ interrupted).
Done sessions move into their space's Done group. **Needs me** (decision 20) lists waiting sessions oldest first, then unread finished ones; opening one
clears it. A profile whose login is dead (also when a running session hits "Failed to authenticate: OAuth session expired...") shows
a "needs login" badge and an entry with a Log in button; other sessions keep running.

- Shortcuts: Cmd+1..9 open the nth Needs me entry, Cmd+K fuzzy switcher (title, project, profile), Cmd+. stop the open session, Cmd+N new session.
- New session (decision 76): Cmd+N asks for a profile and a folder only; Start opens an empty chat with the cursor in the composer ("What should Claude do?"). Your first prompt there starts the conversation and names the session. No Claude process runs before it, and the model and mode pickers just remember your choice for the first run. An unused empty session stays idle and out of Needs me; mark it Done to tidy it away.
- Notifications (decision 23): waiting = banner with sound, finished and error = silent banner, nothing for the session in view (the
  window must be focused). Optional switches in `<home>/notifications.json`: `{"enabled":true,"waiting":true,"finished":true,"error":true}`.
  The dock badge counts waiting sessions only.
  Slice 21a: `api.sessions.setVisible(ids)` reports every session on screen (at most 8, for the later two-pane view); none of them
  notifies. `setViewed(id)` is the one-session form. No screen uses `setVisible` until slice 21b.
- Out of usage, continue on another account (decision 90, slices 22a and 22b): a `rate_limit_event` with
  `status: 'rejected'` sets `usageLimit` on the session, writes one notice per turn (`Out of usage: 5-hour limit, resets at 14:05. ...`)
  and puts it in Needs me after the waiting ones. `sessions.handoverPreview(id)` and `sessions.continueOnAccount(id, profileId)`
  copy the transcript (new files only) into another logged-in account's config dir and create a linked session that forks it on
  its first message; the source is marked Done. In the window: a banner above the chat (`Out of usage on <account>: 5-hour limit,
  resets at 14:05.`), the Needs me reason `out of usage · resets at 14:05`, and a header button "Continue on another account…"
  (enabled whenever the session has run and is not working) that opens a dialog with the profiles on other logged-in accounts
  (the space's pinned profile preselected). The dialog gives the transcript size as size on disk (an archive copy may be compressed, so the
  notice after the copy can show more). The new session says `Continued from “…”`, the old one `Continued on <account> →`. Try it
  with the fake SDK (`CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1`): send `please hit the usage limit`; with no second logged-in account the dialog says so.
- Quit (Cmd+Q) with working sessions asks first; "Interrupt and quit" marks them `interrupted`. After a crash they also become
  `interrupted` at the next start. Sending a message to an interrupted or done session resumes it.
- Titles: the first message, replaced after the first turn by a generated 3-6 word title (a one-turn haiku query, nothing persisted),
  unless you renamed the session.
- Summaries live in `claunes.db` (SQLite). A session from an earlier run shows its earlier conversation, read from its transcript (or the archive copy), the latest 2,000 transcript lines at most; permission cards and notices of earlier runs are not kept. The text, thinking and tool steps of its subagents come back too, inside their `Agent` card (open it with the card head): from `<session>/subagents/` of the account's own transcript folder, at most the 50 newest subagents, 2,000 lines each and 16 Mi characters together, read-only; a notice says when some were left out or could not be read. Not for a history that came from the archive copy, and not in the Archive browser. While a subagent runs, its text and thinking arrive live in the same card (slice 34b: the session option `forwardSubagentText`, no setting; the text comes once per message, not word by word, per the probe `scripts/probe-subagent-text.ts`); the card stays closed and its step count climbs. To try it without a login: a fake-SDK test copy, prompt `subagent text`.

### Model and mode pickers, plan mode (slice 12)

The session header has two menus: the model (Default plus the models; before a session of a profile has run it is a static list
with the note "from the SDK once a session runs", afterwards `supportedModels()` of the SDK) and the permission mode (Ask, Accept
edits, Plan, Auto, Don't ask; never bypassPermissions). Both act on the live session (`setModel`, `setPermissionMode`) and the
header follows the summary; a "Plan" chip shows in plan mode. `ExitPlanMode` arrives as a plan card: the plan as markdown, "Approve"
or "Keep planning" (with an optional note for Claude). The profile form's default model is the same picker. Telemetry (decision 39)
is a profile switch that passes `settings.env.CLAUDE_CODE_ENABLE_TELEMETRY = '0'` on every start and resume (unit-tested).
Fake SDK: a session in plan mode, or a prompt containing "plan", asks `ExitPlanMode`; `setModel` changes the model of the next
assistant message; `supportedModels()` lists three fake models. Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1`, new session, then type "Plan a README" as the first prompt.

### Fake SDK mode (no login needed)

`CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1` makes every session, and the title call, run on `src/main/sessions/devFakeSdk.ts` instead of Claude Code. No process
is spawned and nothing is read from or written to any config dir. The sidebar shows a "Fake SDK" badge. The prompt text picks the script:
"auth" ends with the authentication failure above, "fail" with an error result, "permission" asks to run `Bash`, "question" asks
`AskUserQuestion`, "script" answers with shell blocks (slice 24b); anything else streams a short markdown reply. Stop works. `CLAUNES_FAKE_STEP_MS` (default 250) slows the streaming.
Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`, then Cmd+N. The module is a separate chunk that is only loaded with the variable set.

## Themes (slices 37a, 37b, 37c and 55, decisions 205-237, 250-252 and 473-484)

Settings → Theme (the first card) changes the whole app at once, with no restart: colours, the code highlighting, the terminal (live, also in
an open Terminal tab) and the right panel. Fourteen themes: **System** (the default; neutral Light or Dark, follows macOS), **Light**, **Dark**
and **Claude** (the earlier warm look, with a serif for Claude's replies; follows macOS), then (slice 55) **iFacto** (the look of ifacto.be, with Poppins and the iFacto logo: near-black, green `#3baf5a`, pill buttons, the wordmark in the sidebar's top strip and on its tile; dark only), then (37b) **High contrast** (7:1, follows macOS),
**Night shift**, **Solarized Light** and **Dark**, **Nord**, **Dracula**, and three character themes with a monospace interface:
**The Matrix** (green on black), **Terminal from the 80's** (amber on black, faint scanlines over the whole window) and **Terminal from
tomorrow** (cyan glass on navy). The character themes add a soft glow on headings, the sidebar and primary buttons, never on chat text
(`src/renderer/src/theme/effects.css`). Moving effects (37c): **The Matrix** rains katakana and digits (15 frames a second) behind the sidebar
and the empty screens (Home, a space without a live session, a chat before its first message), never under chat text; **Terminal from tomorrow**
has a faint grid drifting behind the same places; **Terminal from the 80's** has a slow scanline sweep over the window. They stop when
Settings → Theme → "Theme animations" is off, when macOS Reduce motion is on and when the window is not focused or visible; a still frame stays
(`src/renderer/src/theme/motion.ts`, `matrixRain.ts`, `motion.css`). The choice is kept in
`<CLAUNES_HOME>/app-settings.json` as `"theme"`, the checkbox as `"themeAnimations"`. After this update `System` shows the neutral grey and blue look until you pick Claude. The
window background has the theme's colour from the first frame. Try it: Settings → Theme, click a tile; with the fake SDK open a session, the
panel's Files tab and a code file, and switch themes. The palettes are in `src/shared/themes.ts`, and `tests/themeContrast.test.ts` keeps every
text colour at 4.5:1 or better (7:1 for High contrast).

iFacto: the look of ifacto.be, with Poppins and the iFacto logo (`src/renderer/src/theme/ifacto/`; Poppins and the logo are files inside the app, nothing is loaded from the web).
The iFacto name and logo are trademarks of iFacto, not covered by the MIT licence.
Poppins: SIL Open Font License 1.1, see fonts/OFL.txt.

Every theme is a recipe (slice 58a, decisions 513-538; `src/shared/themeRecipe.ts`): a base palette, an optional accent, three fonts and effect switches. The runtime writes
the switches as `data-fx-*` attributes next to `data-theme` (glow, glass, scanlines, grain, vignette, neon, sweep, corners) and the CSS (`effects.css`, `motion.css`,
`ifacto.css`) keys on them instead of on theme ids; the backdrop (rain, grid, aurora, starfield, constellation, life) comes from the recipe too.

Custom themes (slice 58b, decisions 513-538): Settings → Theme shows your own themes after the built-in tiles (oldest first) and a **New theme** tile; a pencil (✎, on hover or
keyboard focus) on every tile opens the editor below the tiles: name, colours (the palette of any built-in theme), an accent (that theme's own, a swatch of the built-in
accents, or any colour), the interface, reply and code fonts (macOS fonts only), glow, glass cards, scanlines, film grain, a vignette, neon outlines (slice 58c, `src/renderer/src/theme/fx.css`: fixed strengths, never on chat text), corners (sharp, default, pill buttons or round), a background animation (none, Matrix
rain, drifting grid, and from slice 58d Aurora, Starfield, Constellation and Game of Life: `src/renderer/src/theme/backdrops/`, one shared canvas loop, 15 frames a second at most, 4 for
the Game of Life, a still frame when moving effects are off) and the 80s sweep. The whole window previews every change; Cancel, leaving Settings or closing the window drops the draft. Save needs a name
that no built-in or custom theme has and an accent that keeps the contrast of decision 226 (4.5:1, 7:1 on High contrast, on both macOS palettes for a base that follows
macOS); saving makes it the app theme. At most 20 custom themes; Delete asks inline and really removes the entry. They are kept in `<CLAUNES_HOME>/app-settings.json`
(`customThemes`, `customTheme`; `theme` then holds the base so the first frame and older versions fall back to it) and the page address carries the recipe so fonts and
effects are right from the first frame, in the Changes windows too (`src/shared/customThemes.ts`, `themeContrast.ts`, `src/renderer/src/theme/ThemeEditor.tsx`). SF Rounded and
New York are not offered: this Chromium cannot resolve them (`docs/SDK-FACTS.md`, "macOS fonts in Chromium"). Try it: Settings → Theme → New theme.

## Terminal tab and Run on shell blocks (slice 24, decisions 93 to 96)

A live Claunes session has a **Panel** button in its header (also Cmd+\; remembered in `localStorage` key `claunes.panel`, closed by default, 340 px,
resize at its left edge; it hides itself when the window is too narrow for chat plus panel). The panel has one tab, **Terminal**: a real
interactive shell (zsh or bash, node-pty + xterm.js) in the session's folder, on the session's account (`CLAUDE_CONFIG_DIR` of that account,
credentials scrubbed, re-asserted before every prompt). One shell per session, started on first use and reused (cd, env and history persist)
until you quit the app or mark the session Done; you can type in it. Cmd-combinations (Cmd+K, Cmd+\, copy, paste) go to the app, not the shell.
A code block of an assistant message or of a plan card, labelled `bash`, `sh`, `zsh`, `shell`, `console` or not labelled, has a **Run** button: it opens the panel on
Terminal and writes the block into the shell, Enter included. Run is refused (a notice line in the tab) while a command runs in the shell
or it is still starting; it is disabled while the message streams and for blocks with control or invisible characters. A `console` block runs
only its `$ ` or `% ` lines. Run does not exist in archive replay or for Done sessions. A test copy (`CLAUNES_TEST_COPY=1` or the fake SDK) writes no shell history: its shells get `HISTFILE=/dev/null` and `SAVEHIST=0` after your rc files. Restart (toolbar) asks first when a command runs.
Every non-empty code block of an assistant message, a plan card or the Archive also has a **Copy** icon button left of Run that puts the visible text on the clipboard on a click (never on render), disabled while the message streams, and the Files tab preview has none.
Note (P12): a `claude` typed in the terminal is whatever `claude` the login-shell PATH finds, on the session's account folder, **without** the
profile's plugins, shared items, MCP servers or settings (those are injected per SDK query, not into a shell).
Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`, add an account and profile, start a session with the prompt "script", click Run.

## Paste links from mail (slice 95, decisions 1100-1112)

Copy a mail (Outlook, Mail) and paste it in the message field: the text stays what a paste gives, and each web link also gets its address as a Markdown
link, `[text](url)`. Outlook Safe Links are unwrapped to the real address, `mailto:`, `tel:` and other schemes stay plain, a link whose text already shows
its address is left alone, a text is matched as a whole word only (`here` never links the end of `There`), and inside a fenced code block the paste stays plain. Cmd+Z removes the paste in one step. Cmd+Shift+V pastes the plain text
without the addresses. Try it: copy a mail with a link, Cmd+V in a chat, then Cmd+Shift+V.

## Message suggestions (slice 150)

After Claude answers, the empty message box shows a likely next message in grey with a small `Tab` keycap, as Claude Code does in VS Code. Tab puts it in the box
as normal text (nothing is sent; Enter on an empty box still sends nothing), Esc drops it until the next one, and typing hides it (emptying the box brings it back).
Settings, `Message suggestions`, has the switch `Suggest my next message` (default on; unticking hides it in every open chat at once). Claude sessions only (project,
nested, plain chat), not scheduled runs; a suggestion lives in memory only, never on disk or in the archive. A profile's own `promptSuggestionEnabled: false` in its
settings also turns it off. Try it: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 npm run dev`, send "suggest next: Run the tests", look at the message box.

## Run output to the composer (slice 94, decisions 1089-1099, 1113)

After a click on Run on a shell block, the command's output is captured in main (the shell prints an exit-code OSC before its prompt marker). When the command
ends, after 2 minutes, or when the shell goes away, the session's composer gets a draft: the command, `Exit code: N` (or a line saying it was still running or the
shell ended), and the last 20,000 characters of output. A composer that already holds text gets the draft after a blank line. Nothing is sent and nothing is persisted;
the terminal notice says `Output of the run is in the composer.`. Claude, Codex and Copilot sessions alike. Marking the session done drops a pending capture. Try it:
`CLAUNES_FAKE_SDK=1` test copy, send "script", click Run on the first block, look at the composer.

## One instance per data dir (slice 18b, decision 84)

The main process takes `app.requestSingleInstanceLock()` before it opens the database or touches the run files. A second launch
on the same data dir (a double-click, `open`, `deploy.sh`) focuses the running window (restoring it if minimized) and exits at once.
The lock is keyed on Electron's `userData` path, and `--user-data-dir` changes that path (checked in the smoke: a second launch on
the same `--user-data-dir` exited within about a second while the first kept answering; a launch with another `--user-data-dir`
ran next to it), so a test copy never collides with the real app and no `app.setPath` fallback is needed.

## Requirements

a Mac (Apple Silicon or Intel) and Node 24; the scripts build the Mac's own arch, never the other one.

## Run

```sh
npm install
npm run dev        # development window
npm test           # unit tests
npm run typecheck
npm run app        # unsigned dist/mac-arm64/Claunes Agents.app (dist/mac/ on an Intel Mac)
```

Windows x64 (slice 113): install (`node scripts/install-windows.mjs`, no Visual Studio needed), `npm run typecheck`, `npm run build` and `npm test` work; there is no app on Windows yet. The known-failures list `tests/windows-known-failures.txt` is empty: every test file passes there. The plan is in `docs/WINDOWS-ROADMAP.md`.
On Windows (slice 116a) the Terminal tab is PowerShell: 7 when `pwsh.exe` is on PATH, else the built-in 5.1, with your profile, the account put back and credentials scrubbed before every prompt, UTF-8, and Run, Sign in and the busy check by prompt markers ("a command is running").
On Windows (slice 117) build a copy with `node scripts/build-windows.mjs` (unsigned; an unpacked folder and a zip under `builds\<stamp>\`, the newest 3 kept, older ones to the Recycle Bin) and start `builds\<stamp>\win-unpacked\Claunes Agents.exe` (SmartScreen: More info, Run anyway): Claunes icon, native title bar, no menu bar (Alt shows it). `node scripts/smoke-windows.mjs <exe|latest> <port>` smoke-launches a test copy (needs a scratch `CLAUNES_HOME`).
On Windows (slice 118) Claunes updates itself like the Mac, from the GitHub release, with your own `gh` (`winget install GitHub.cli`, then `gh auth login` once). It is unsigned: there is no installer and no publisher check; the trust is the waldo1001 account and your `gh` login, and the app checks the zip's SHA-256 and that the exe's version is the release's. First install: `gh release download -R waldo1001/waldo.Claunes.Agents -p "*-win.zip" -D %TEMP%\claunes`, then `Expand-Archive %TEMP%\claunes\*-win.zip -DestinationPath %LOCALAPPDATA%\Programs` (the folder `Claunes Agents` appears there) and start `%LOCALAPPDATA%\Programs\Claunes Agents\Claunes Agents.exe`; if Windows shows a SmartScreen prompt (Mark of the Web, probe M3), run `Get-ChildItem -Recurse "%LOCALAPPDATA%\Programs\Claunes Agents" | Unblock-File` once. Any folder works: the example above, another drive, or C:\Program Files (which asks for administrator permission through UAC at each update); the folder must hold only the app, and builds (a folder named win-unpacked), a drive root and a network folder never update. Settings > Updates says why a copy does not. When an update is ready the sidebar says `Update X ready`; after Claunes quits, a hidden PowerShell helper copies the new one in next to it first (so the old app is untouched until the copy is whole), then swaps the two folders with renames (rolling back if that fails), sends the old one and the stage to the Recycle Bin and, after Restart now, reopens the app through Explorer (with your normal environment); if the log ends with `failed (rollback)`, rename `<folder>.previous` back to `<folder>`; its log is `<Claunes home>\logs\update-helper.log`. Each update downloads about 417 MB and needs about three times the app size free on the disk while it installs (the stage, `<folder>.new` and the old app exist at the same time); on a full disk the copy fails and the old app stays untouched. Slice 130b: the helper works on any folder name; it refuses a folder that holds anything but the app's own files (`foreign entry: <name>` in the log); when the folder may not be written (`C:\Program Files`) it asks once for administrator permission (UAC) and the elevated run does the swap; if you refuse the prompt the result is `failed (elevate)`, the old app reopens and the update stays ready.
On Windows (slice 114a) the Claunes folder (`CLAUNES_HOME`) and the app data folder (Electron's userData, with the built-in browser's cookies) are made private to you, SYSTEM and Administrators at every start (icacls); when that fails Claunes shows a dialog and exits with code 78 without starting.

Build a copy beside a running app (self-hosting, never touches `dist/` or `dist-next/`):

```sh
scripts/build-app-copy.sh            # Developer ID signed, into builds/<YYYYMMDD-HHMMSS>/mac-arm64/ (mac/ on an Intel Mac)
scripts/build-app-copy.sh --adhoc    # ad-hoc signed, no keychain needed (both first make sure node_modules/electron/dist exists, downloading Electron when missing)
```

It prints the `open` command for the new copy, refuses to build into a folder a copy runs from, retries the
electron-builder step up to 3 times (the Electron download sometimes answers 504), keeps the newest 3 builds and moves older
ones to the Trash through Finder. `builds/` is ignored by git. Switch builds by quitting the running app and opening the new
one; sessions resume.

**Slice queue (slice 26a).** `node scripts/slice-queue.mjs reserve "<title>"` claims the next free slice number (decision 118); `validate` checks the frontmatter of `docs/slices/*.md` against `STATUS.md` and fails on an id used twice; `node scripts/slice-queue.mjs next --parallel 3` prints which slice parts can start now and why the others wait (exit 2: nothing can start and nothing runs). Plain Node, no dependency, `--dir <folder>` for a fixture; try `--dir tests/fixtures/slices/basic`. Slice 132a adds `claim <id> --branch <b>` and `release <id> [--blocked "<why>"]`: one dated STATUS line (`in progress (since YYYY-MM-DD, user@host, branch b)`) pushed to `origin/main` is the lock (exit 0 claimed, 3 taken); a claim 2 days old is free again and `next` lists it as `stale claim`. Try it only with `--repo <scratch clone>` of a scratch bare origin. Slice 132b puts it in the workflow text: `/dev-loop`, `claunes-slice` and `claunes-coder` claim first, park with `release --blocked`, and land through a pull request that carries the review and merges (`gh pr merge --rebase --delete-branch`) after the `CI` check on the PR is green.

**Test copies.** A copy started with `CLAUNES_TEST_COPY=1` (`scripts/smoke.sh` does this) or `CLAUNES_FAKE_SDK=1` titles its
window "Claunes Agents — TEST COPY" and shows a yellow banner "Test copy — not your real app" at the top of the sidebar, so it
is never mistaken for the real app. `scripts/smoke.sh` also hides the window and stops only its own pid; `SMOKE_APP=<path to
.app>` launches a copy built by `build-app-copy.sh` instead of building `dist/`. Every session Claunes starts carries
`CLAUNES_AGENTS_SESSION=1` and `CLAUNES_AGENTS_APP=<running .app>` so a session knows it runs inside the app it is changing
(`CLAUDE.md`, "Working on Claunes from inside Claunes"). Without a safe `CLAUNES_HOME` such a copy, or a launch from an agent session, refuses to start and exits with code 78.

## CI/CD (slice 18a, decisions 81, 83, 85)

**CI** (`.github/workflows/ci.yml`, on every push to `main`, every pull request and by hand with `gh workflow run ci.yml --ref <branch>`):
`npm ci`, typecheck, tests, build; then `scripts/build-app-copy.sh --adhoc` (an ad-hoc bundle under `builds/`), a bundle check (plist,
executable, `codesign --verify`, the bundled `claude --version` against the SDK's `claudeCodeVersion`, `CFBundleShortVersionString`
equals `VERSION`), a launch on the fake SDK through `scripts/smoke.sh` that must show the "Test copy — not your real app" banner and the
Fake SDK badge. It keeps no artifact (decision 494). Nothing there signs with a real identity or reads a secret.

**Release** (`.github/workflows/release.yml`): pushing the tag `v$(cat VERSION)` runs typecheck and tests, imports the Developer ID
certificate into a throwaway keychain, runs `scripts/release.sh` (sign, notarize, staple), verifies it and publishes a GitHub Release
with `waldo.Claunes.Agents-X.Y.Z.zip` and its `.sha256`. An existing tag is re-released with
`gh workflow run release.yml -f tag=vX.Y.Z` (the assets are replaced). The `claunes-release` skill drives it. Repository secrets
(the same certificate and App Store Connect API key as waldo.Claunes, team `92A2K3Q7NH`): `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`,
`NOTARY_KEY_P8`, `NOTARY_KEY_ID`, `NOTARY_ISSUER`. waldo puts them there once with
`scripts/setup-release-secrets.sh <issuer-id> <AuthKey_KEYID.p8>` (it reads the login keychain, validates the key against the notary
service and uploads with `gh secret set`; no session runs it).

**Version** (decision 85): `scripts/bump-version.sh X.Y.Z` writes `VERSION`, `package.json` and `package-lock.json` together, refuses
uncommitted changes to them and prints the commit (`Release X.Y.Z`) and tag (`vX.Y.Z`) commands. `tests/version.test.ts` fails when the
three differ.

**Deploy (slice 18b, decisions 81, 82).** `scripts/deploy.sh` installs the signed release into `/Applications/Claunes Agents.app`
(latest, `--version X.Y.Z`, a local `--zip`, or `--local`). It downloads with `gh` (the repo is private), checks the SHA-256, the
Developer ID team (`92A2K3Q7NH`), `codesign` and Gatekeeper, stages the verified bundle under `builds/release-<version>/` and only
then installs; the previous install goes to the Trash through Finder, and older `release-*` stages are pruned. It never kills a
process and never overwrites a running bundle: when a copy runs from the target it exits 3 and tells you to quit (Cmd+Q) and rerun.
`--quit` asks the app politely once and waits up to 60 s; it is refused inside a Claunes session (`CLAUNES_AGENTS_SESSION=1`), where
the script stages, prints the `open` command and leaves the switch to you. `--dry-run` prints the plan. The `claunes-deploy` skill
drives it. Try it on a scratch folder: `scripts/deploy.sh --zip <zip> --dest <scratch> --builds-dir <scratch>/builds --no-launch --dry-run`.

Signed local build, notarized when credentials are given:

```sh
scripts/release.sh "Developer ID Application: Dynex (92A2K3Q7NH)" [notarytool-keychain-profile]
```

## Codex (slice 65, decisions 623-653)

Claunes now bundles a pinned OpenAI Codex binary next to the Claude one: `@openai/codex-darwin-arm64` 0.169.0, the whole package
unpacked from the asar (about 376 MB; the app grows to about 1 GB). Nothing is visible in the app yet: no Codex accounts, login or
sessions. What exists is the foundation in `src/main/codex/`: `binary.ts` (the pinned path), `env.ts` (`buildCodexEnv`: its own
`CODEX_HOME`, credentials scrubbed, the real `~/.codex` and `~/.claude` refused), `startArgs.ts` (the fixed, secret-free arguments of
`codex app-server`), `rpc.ts` (a JSON-RPC peer over stdio) and `process.ts` (the child process), plus the fake `tests/fakes/fakeCodex.ts`.
CI and `scripts/release.sh` run the bundled `codex --version` on a fresh `CODEX_HOME`. Verified Codex facts: `docs/CODEX-FACTS.md`;
the cut of the series: `docs/CODEX-ROADMAP.md`.

Slice 66a (decisions 654-669): a Codex account (`Account.provider: 'codex'`, its Codex home `accounts/<id>/codex`) can be created, checked, logged
in through the browser and logged out by the main process (`src/main/codex/{connection,auth,devFakeCodex}.ts`, a short `codex app-server` per
job); it cannot run anything yet: a session or chat on it is refused, it is no handover target, no plugin or usage run starts on it, the archive
skips it and `~/.codex` is locked in the file panel. Smoke with `CLAUNES_FAKE_CODEX=1` (no process, browser or port).

Slice 66b is the window for it: Add account asks the Type (`Claude` or `Codex (ChatGPT)`; the profile form's inline `Add account…` too), a Codex account
or a profile on one carries a muted `Codex` tag (sidebar, account screen), its screen has only the Login, Folder, Profiles and Delete cards and always
checks on open, and `Log in` opens the Codex sheet (warning, address with Copy, then confirm `That's right` / `Wrong account, log out`). The profile form
hides telemetry, Chrome, model and mode on a Codex account (until 68c, which shows them again for Codex). In the New session and New chat dialogs a Codex row was listed but disabled until 68c, with
`Codex sessions are not available yet.` / `Codex chats are not available yet.`. To try it: run a test copy with `CLAUNES_FAKE_CODEX=1`, add an account of type Codex.

Codex sessions and chats run in Claunes; pictures, setup and usage follow.

The probe `scripts/probe-codex.ts` (part 65b) checks what the pinned Codex does without a login (default mode, results in
`docs/CODEX-FACTS.md`) and has a live mode that waldo runs once on his ChatGPT login. Both run on a scratch `HOME` and `CODEX_HOME`:

```
node_modules/.bin/rolldown scripts/probe-codex.ts --platform node --format cjs --file out/probe/codex.cjs
S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs "$S"           # default mode, no login
S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs --live "$S"     # live mode (M1), from a normal Terminal
```

Session probe (slice 67, waldo runs it once from a normal Terminal): `S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs --live-sessions "$S"` (`--only S-7,S-8` reruns single checks; output in `$S/probe-codex-sessions.txt`).

Setup probe (slice 71, waldo runs it once from a normal Terminal): `S=$(mktemp -d /tmp/claunes-codex-probe.XXXXXX) && node out/probe/codex.cjs --live-setup "$S"` (ten checks X-1 to X-10 on MCP elicitations, granular approvals, skills, instructions and an HTTP MCP server; `--only X-1,X-10` reruns single checks; output in `$S/probe-codex-setup.txt`).

Codex sessions get your MCP servers, CLAUDE.md and skills (slice 73): the profile's ticked servers and the account's servers (stdio and HTTP; SSE is left out with a notice) go into `thread/start`, the shared `CLAUDE.md` becomes the developer instructions (cut at 64 KiB with a notice), the project's `CLAUDE.md` is read where there is no `AGENTS.md`, and `~/.claude/skills` is a skill root; every MCP tool call shows a card (Allow once, Deny, Stop). In the window, `/` in a Codex session lists the skills Codex reports under Your skills, Project skills and Codex skills, and a pick inserts `$name`.

Codex pictures appear inline in the chat; Save as, Reveal in Finder and Use in next message.

Codex usage and panel, main side (slice 76a, decisions 799-807): a Codex account's usage is read with `account/rateLimits/read` (one short `codex app-server`, Go: one Monthly window) and a running session feeds the meter from `account/rateLimits/updated` (`UsageMeter.ingest`); a Codex session's `panel.context` is the last turn's token total against the model's context window and `panel.connectors` is `mcpServerStatus/list` (`codex_apps` as ChatGPT). The window shows them with 76b.

Codex usage and panel, the window (slice 76b): the Codex account screen shows the Usage card (a Monthly window on Go); a Codex session's Overview shows Environment (with a `Model <model> · <effort> · <mode>` line), Context (one bar) and Connectors (your MCP servers and `codex_apps` as ChatGPT, no Reconnect); a Codex chat shows Context and Connectors. To try it: a test copy with `CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1`, a Codex account, one message, then the Panel button.

Codex links and nested sessions, main side (slice 78a, decisions 818-827): session links work both ways. A Claude session reads a Codex session (`Codex:` lines, a `Provider:` header, `Picture:` lines; the cross-account notice names `(Codex)` or `(Claude)`), and a Codex session reads and waits for any session it was given a link to, through Claunes' own tools sent as dynamic tools on `thread/start` (a chat and a nested session get read and wait only; if Codex refuses them the thread starts without and says so). A Codex session can start a nested Codex session (a `CodexStartSession` card, then the parent's mode, model and effort); its end notice reaches the Codex parent through the Codex send path. The live call path is built on the generated types and is [not verified live] (`docs/CODEX-FACTS.md`). To try it: a test copy with `CLAUNES_FAKE_CODEX=1`, a message `call-read <link>` or `call-start` in a Codex session.

Codex nested-session start card (slice 78b): the `CodexStartSession` card is a Codex card now, not the generic Claude one: `Codex wants to start a nested session "<title>"`, the child's prompt in a block (cut to 4,000 characters), the reason line naming the Codex mode, and two buttons, `Allow once` and `Deny` (no Stop, no session button). Try it in a test copy with `CLAUNES_FAKE_CODEX=1`: send `call-start` to a Codex session.

## GitHub Copilot (slice 69)

Claunes now bundles the pinned GitHub Copilot SDK and its runtime next to the Claude and Codex binaries: `@github/copilot-sdk` 1.0.34 and
`@github/copilot-sdk-darwin-arm64` (runtime 1.0.112), the platform package unpacked from the asar (about 193 MB more). GitHub's licence
ships in `Contents/Resources/licenses/`. Nothing is visible in the app yet: no Copilot accounts, login or sessions. What exists is the
foundation in `src/main/copilot/`: `runtime.ts` (the pinned path), `env.ts` (`buildCopilotEnv`: its own `COPILOT_HOME` and cache, plain-text
login, telemetry off, every GitHub credential scrubbed, the real `~/.copilot`, `~/.config/gh` and Copilot cache refused), `args.ts` (the fixed,
secret-free runtime arguments) and `client.ts` (the one place that imports the SDK), plus the fake `tests/fakes/fakeCopilot.ts`. CI and
`scripts/release.sh` start the bundled runtime on scratch folders with `scripts/check-copilot-runtime.mjs` (the runtime has no `--version`).
Verified Copilot facts: `docs/COPILOT-FACTS.md`; the cut of the series: `docs/COPILOT-ROADMAP.md`.

Copilot accounts (slice 70): Add account offers `GitHub Copilot`. Log in opens the sign-in page of github.com in your browser, or `Use a code instead` shows a device code to enter at github.com/login/device; the sheet then shows the GitHub login (`@login`) to confirm. The login lives in the account's own folder `accounts/<id>/copilot`; your own `~/.copilot`, `~/.config/gh` and the keychain are never used. A Copilot account is listed in the sidebar with a muted `Copilot` tag; profiles on it and its New session and New chat rows are listed but disabled until Copilot sessions exist. Try it with a scratch home and `CLAUNES_FAKE_COPILOT=1` (login `test-copilot`, device code `FAKE-0000`).

Probe (slice 69b, `scripts/probe-copilot.ts`): `node_modules/.bin/rolldown scripts/probe-copilot.ts --platform node --format cjs --file out/probe/copilot.cjs --no-codeSplitting`, then
`S=$(mktemp -d /tmp/claunes-copilot-probe.XXXXXX) && node out/probe/copilot.cjs "$S"` (default mode, no login, no prompt) or, from a normal Terminal by waldo
only, `node out/probe/copilot.cjs --live "$S"` (signs a scratch home in, runs a few turns, signs out; output also in `$S/probe-copilot-live.txt`).
Session probe (slice 72, `scripts/probe-copilot-sessions.ts`): from a normal Terminal by waldo only, `node out/probe/copilot.cjs --live-sessions "$S"` signs a
scratch home in, runs sixteen short session checks (approvals, Stop, a message while Copilot works, resume, model switch, cost sources, Autopilot, a question,
an MCP tool, gh and credentials in the shell, the sandbox, live shell output, a read-only chat session, a turn after sign-out; about 20-25 premium requests) and
signs out; `--only S-3,S-7` reruns single checks; output also in `$S/probe-copilot-sessions.txt`. From inside a Claunes session it refuses.
Setup probe (slice 82a, `scripts/probe-copilot-setup.ts`): from a normal Terminal by waldo only, `node out/probe/copilot.cjs --live-setup "$S"` signs a scratch home in,
runs eleven setup checks (MCP servers over stdio and HTTP, an OAuth server, the shared instructions as a system message, project instructions and hooks, skills,
a skill through `commands.invoke` and a typed `/name`, a built-in command, a resume, secrets in files and command lines; about 7-10 premium requests) and signs
out; `--only C-1,C-4` reruns single checks; output also in `$S/probe-copilot-setup.txt`. Every session of it sends `enableConfigDiscovery: false` and never
`trustWorkingDirectory`. From inside a Claunes session it refuses.

Copilot accounts (slice 70a, main process): the main process knows a third account type, `copilot` (its own `COPILOT_HOME` under
`accounts/<id>/copilot`, written by Copilot itself). `src/main/copilot/connection.ts` opens one short runtime per check or login,
`auth.ts` checks the login with `getAuthStatus` (a login that is not the folder's own, or not on github.com, is an error, never
`logged_in`), signs in through the browser or a device code (the consent is answered `allow`, only `https://github.com` addresses are
opened), and signs out every user of the folder; only one Copilot login runs at a time. A Copilot account cannot run anything yet: sessions,
chats, models, plugins, usage, titles, the archive and the Terminal refuse or skip it, and `~/.copilot` and `~/.config/gh` are locked in the
file panel. `CLAUNES_FAKE_COPILOT=1` swaps the runtime for a built-in fake (login `test-copilot`) for smoke runs. The window for it comes with 70b.

Copilot sessions (slice 74a, main process): a session on a profile of a Copilot account, and a chat on a Copilot account, now run through
`src/main/sessions/copilot/` (`runner.ts`: one runtime client and one SDK session per Claunes session, streamed answers, commands and file changes with
live output, approval and question cards, Plan and Autopilot, Stop, a message that steers the running turn, login and limit errors; `approvals.ts`: what
Copilot may do by itself per mode, Autopilot and Accept edits only inside the project folder; `translate.ts`; migration 012 stores `copilot_session_id`
and `copilot_mode`). The window still lists them as unavailable until 74c; try the main process with a scratch home, `CLAUNES_FAKE_COPILOT=1` and
`window.claunes.sessions.start({ profileId, projectPath, firstMessage })` (keywords for the fake: `write-file`, `approve-command`, `ask-question`,
`plan-please`, `count-live`).

Copilot chat, models, history, files and terminal (slice 74b, main process): a chat on a Copilot account runs read-only in the chat folder (reads in the
folder and web addresses pass, writes and commands are refused with a note to Copilot); `sessions.models` and `chatModels` list the account's models from one
short runtime with a cost word each (`low` to `very high`, `auto` varies); a reopened session shows its conversation again (`resumeSession` and `getEvents`,
the newest 300 events); a file goes to a session's Copilot by its path (a dropped file without a path as data when it is a picture or a small text; a chat inlines text files and sends
pictures as data, and refuses other files; a picture is refused for a model that does not read pictures); the Terminal tab opens a shell on the account's own `COPILOT_HOME` where `gh` is Claunes' refusing
stand-in and `claude` says it does not run there; a profile on a Copilot account stores its model, effort and mode. Try it with a scratch home and
`CLAUNES_FAKE_COPILOT=1`: `window.claunes.sessions.chatModels(accountId)`, then `startChat({ accountId, firstMessage: 'write-file please' })`.

Copilot window (slice 74c): a profile of a Copilot account is listed and startable in New session, an account in New chat, and the profile row has its quick
actions again. A Copilot session has a mode menu (`Ask before changes`, `Accept edits`, `Plan`, `Autopilot`), an Effort menu and a model menu whose models end in a cost
word (`Fake Copilot Large · very high`); a chat has no mode menu. A Copilot approval card names what Copilot wants (read, change a file with `Show changes`, run a
command, open a web address, use a connector tool), offers `Allow for the session` only for a file change or a command Copilot offered it for, and `Deny` opens a
note box (`Tell Copilot why (optional)`) whose text reaches Copilot. The right panel's Overview shows Context, Connectors and the model line (slice 81b); there is no
`/` menu, handover button or Tasks block. The profile form on a Copilot account shows Default model (with cost words), Default effort and Default mode. Try it with a
test copy and `CLAUNES_FAKE_COPILOT=1`: log a `Test-Copilot` account in, start a session on its profile, send `approve-command please` and `write-file please`.

Copilot usage and right panel (slice 81a, main process): a Copilot account's plan usage is one window, `Premium requests`, the percent used from `account.getQuota`'s `premium_interactions` (a reset date shows only when it lies more than a minute ahead; `chat` and `completions` are not shown). An idle account is asked by one short Copilot runtime (30 s), a running session asks on its own client when it starts and after each turn, at most once a minute, and feeds the usage meter. A session's `panel.context` is one bar from the last `session.usage_info` (System, Tools, Conversation, Other, Free) with `aiCreditsUsed` from `session.usage_checkpoint`; `panel.connectors` lists the session's MCP servers from `session.mcp.list` with their tools, and is empty before the first message. The window for it comes with 81b. Try it with a scratch home and `CLAUNES_FAKE_COPILOT=1`: log a `Test-Copilot` account in, `usage.fetch(id, 'refresh')` then `usage.status(id)` shows 3 percent; start a session, send `hello`, then `panel.context` has `aiCreditsUsed` 1.25 and `panel.connectors` lists `github` and `fake-broken`.

Copilot usage and right panel (slice 81b, the window): the Copilot account screen shows the Usage card with one row `Premium requests` (the percent and, when GitHub gives a real one, the reset) and the right panel's ring says `Premium`. A Copilot session's or chat's Overview shows Context (one bar: System, Tools, Conversation, Free) with the line `AI credits used in this session: <n>`, and Connectors (the session's MCP servers, their state, source and tools) without a Reconnect button; a session's Environment ends with `Model <model or Copilot default> · <effort or default effort> · <mode>`. Try it with a test copy and `CLAUNES_FAKE_COPILOT=1`: log a `Test-Copilot` account in, open its screen (`Premium requests`, `3%`), start a session on its profile, send `hello` and open the Overview tab of the right panel (`AI credits used in this session: 1.25`, `github` connected, `fake-broken` failed).

Copilot setup (slice 82b, main process, decisions 869-886): Copilot sessions get your MCP servers, the shared CLAUDE.md and your skills; built-in `/` commands never run. A Copilot session starts with the profile's ticked MCP servers and the account's (the account wins a name clash; stdio, HTTP and SSE), sent over the pipe with `createSession` and `resumeSession` and written nowhere (`src/main/sessions/copilot/{setup,mcpTranslate}.ts`); the shared `~/.claude/CLAUDE.md` goes in as appended instructions (64 KiB, cut at a line end with a notice) and `~/.claude/skills` as a skill folder, both by the profile's ticks; a chat gets the account's servers only. Every session sends `enableConfigDiscovery: false` and never `trustWorkingDirectory`, so a cloned repo's `.mcp.json` and hooks are not loaded by Claunes' choice. A server that needs an OAuth login gets a hint (`MCP server <name> needs a login, which Claunes cannot do for Copilot yet; its tools will fail until then.`); tokens stay in memory. The `/` menu data lists the skills Copilot reports (`Your skills`, `Project skills`, `Copilot skills`); typing a listed skill runs it through `commands.invoke`, and Copilot's own commands (`/logout`, `/allow-all`, ... a fixed deny set, always, decision 955) are refused with a notice and never sent. Copilot reads a skill's own files without a card. Try it with a test copy and `CLAUNES_FAKE_COPILOT=1` and a scratch `HOME` holding `.claude/CLAUDE.md` and `.claude/skills/probe-skill/SKILL.md`: send `hello`, read `<CLAUNES_HOME>/fake-copilot/setup-<account id>.json`, then send `/probe-skill go`, `/logout` and `mcp-login`. The window part (the menu itself) is slice 82c.

Copilot pictures (slice 85a, main process, decisions 918-931): image generation is switched on for every Copilot session and chat (`imageGeneration: { enabled: true }`, on create and resume). A picture Copilot makes becomes a `copilot_picture` event; Claunes writes it itself to `<CLAUNES_HOME>/pictures/<account id>/<Copilot session id>/<sha256>.<ext>` (never into a Copilot home), and `sessions.picture`, `revealPicture`, `savePicture` (`copilot-picture-<time>.<ext>`) and `attachPicture` serve it; a reopened session, the archive replay (which writes a missing picture once) and the Markdown export (`Picture: <prompt>`) show it too. The window (slice 85b) shows it like a Codex picture: inline with its prompt as caption and size line, a click to enlarge, Reveal in Finder, Save as and Use in next message (not in the archive view); the alt text says `A picture Copilot made` when there is no prompt. Try it in a test copy with `CLAUNES_FAKE_COPILOT=1`: log a `Test-Copilot` account in, start a session on its profile and send `make-picture` (and `echo-attachment` to see an attached picture is not shown again).

Scheduled prompts (slice 88, decisions 993-1027): tell a Claude project session "run this every day at 8" and it proposes a schedule with the `schedule_prompt` tool; you allow it on a card (name, timing, mode, model, next run). From then on, while Claunes runs, every slot of the 5-field cron timing (local time, at most every 30 minutes) starts a **new** session on that profile and folder with the fixed prompt, whose first message links the previous run so it can read it, and which calls `report_run`: no news and the run closes by itself (no banner, not in Needs me), news and it finishes like any turn with its one-line summary as the banner body and as `Scheduled · <summary>` in Needs me. After a closed laptop or a quit, missed slots give one catch-up run, two minutes after launch or wake. A slot while the previous run is still busy is skipped and recorded; a run that cannot start (profile deleted, account needs login, folder gone) is recorded as Failed, shows a `!` on its row and one `<name> could not run` row in Needs me until you open its screen. The window (slice 88c): a `Scheduled` section between Chats and Spaces (hidden while there is nothing to show) lists each schedule with a `Paused` pill or the `!` warning and, under it, its open runs; the caret left of a schedule's name folds out its closed runs too (decisions 1029, 1031; right-click any run for "Copy link to session", decision 1030); runs never show in Spaces or the tab strip. A click on a schedule opens its screen: name, prompt, timing (with a plain-English line and the next run), mode and model, `Save`, `Pause` or `Resume`, `Run now`, `Delete` (asks first; its runs stay in the Archive) and the newest 20 runs (`News`, `No change`, `Open`, `Closed`, `Skipped`, `Failed: <reason>`, with `(catch-up)` or `(run now)`). Open a closed run from there and a `Reopen` button puts it back to idle. Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` profile): in a session send `schedule Test watch|*/30 * * * *|say hi report quiet`, allow the card, open `Test watch` under Scheduled and press `Run now`; `report news|Found it` in the prompt gives a run that stays and shows `Scheduled · Found it`. Manual (M1): on your real build, ask the AL Runner watch session to schedule itself every 2 hours; check a quiet run closes, a news run notifies, and a run after reopening the laptop is one catch-up run.

Agent Brain, main process (slice 97a, decisions 1127-1148): each session carries `tokens`, input plus output with cache excluded (migration 015; Claude from the result's `modelUsage`, Codex from `thread/tokenUsage/updated`'s `total`, Copilot from every `assistant.usage`), counted as the difference to the last figure of the process and seeded with what a reopened session or a handover continuation already carries, so nothing is counted twice; a zeroed result counts nothing. Every `read_session` and every `wait_for_session` (start and end, also on cancel or error) sends a memory-only `brain:spark`; `brain.snapshot()` gives the grants between open sessions, the oldest pending request of each live session and its last assistant text (160 characters); `brain:changed` is sent at most once a second when a grant, a request or a last output changes; `AppSettings.brain3d` (default false) is saved. The screen (slice 97b): the sidebar footer row `Agents` (an amber pill counts the sessions that need you) or ⌘⇧B opens it, and ⌘⇧B on it goes back to the screen before. Every open Claunes session is a neuron (Claude, Codex or Copilot colour; size from tokens, the smallest when none are reported), grouped in one soft lobe per account whose two arcs show the first two usage windows (`usage unknown` without figures; the brain never asks for usage). Working pulses, waiting for you (also out of usage) throbs amber with the label `<title> · needs you`, an error flickers red, idle and interrupted are dim, a session you marked Done stays hollow and fades over 10 minutes; a blue dot marks an unread result. A thick line runs from a parent to its nested session; a thin line (dotted across accounts) joins a session to one it may read, with a spark per `read_session` and continuous sparks while it waits. Hover shows a card (last output, pending permission or question, tokens, links); a click opens a side panel with the agent's chat (slice 105b). `Needs me only` dims the rest (it always starts off); `2D | 3D` switches to an orbit you can drag (remembered in `brain3d`). Canvas colours follow the theme's light or dark. Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` profile): `window.claunes.sessions.list()` shows `tokens` 200 after a turn, `window.claunes.on('brain:spark', console.log)` then a session told `read link claunes://session/<id>` sends one `read` spark, and `window.claunes.brain.snapshot()` lists the link.

Agents, zoom and detail (slice 105a, decisions 1207-1225): the screen is called `Agents` (route, folder, css classes, `brain:*` channels, `brain3d` and ⌘⇧B keep their names). Pinch (a wheel with ctrl) and the scroll wheel zoom around the pointer from 100% to 600%, the top bar has `−`, the percent (click to reset) and `+` (steps of ×1.25), and in 2D a drag moves the view, stopped at the edges of the zoomed brain (a drag under 4 px is still a click; zoom is not remembered). In 3D the zoom is around the centre, no pan, and the tags of the back half are hidden. From 150% every neuron shows its title under it (`· needs you` in amber when it waits), from 250% also `runtime · account · state · tokens`, from 400% also the kind and the last output or pending request (4 lines). Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` account, two chats): open `Agents`, press `+` until the tags grow, drag, press the percent to reset.

Agents, chat in the side panel (slice 105b, decisions 1207-1225): a click on an agent opens its live chat in a 480 px panel at the right: head (dot, title, close), meta line, `Open session`, then the messages, the permission and question cards (answered right there, so the old Allow and Deny block is gone), the composer (focused, placeholder `Message <title>`, no pickers or slash menu) and Stop. Opening marks the session read. Another click on a neuron switches the panel to that agent; each session keeps its own draft. Escape closes the panel unless the focus is in a text field. Try it in a test copy (`CLAUNES_FAKE_SDK=1`, a `Test-*` profile): start two sessions (one told `permission`), open `Agents`, click a neuron, type `hello`, Enter; click the other neuron and answer its card.

Running tasks keep a session green, main process (slice 98a, decisions 1149-1160): a Claude session that ended its turn while a background task still runs (subagent, background shell, monitor, workflow) stays `idle` and now carries `runningTasks`, the number of running tasks (memory only, set after every task frame and cleared when the run ends; absent means 0). The SDK's own follow-up turn after such a task ends (observed: a fresh init, then top-level `stream_event`/`assistant` frames, then a `result`) moves the session `idle` to `working` on its first top-level assistant output (`turn_started`, from `idle` only, not after a Stop), and its `result` ends it like any turn: unread, Needs me and the Finished notification. The Quit dialog now lists an idle session with running tasks. The badge, tooltip and dialog text follow in 98b. Try it in a test copy: `window.claunes.sessions.list()` shows `runningTasks` on a session with a running subagent; the real follow-up turn needs a real background task.

Running tasks keep a session green, renderer (slice 98b): an `idle` session with running tasks now shows 🟢 in every row, tab, Needs me entry, the quick switcher and the session header (ahead of 🔵 for an unread turn; `error` stays 🔴 and `waiting` 🟠), and its tooltip reads `idle · 1 task running` or `idle (unread) · 2 tasks running`. The Quit dialog says `Quitting interrupts these sessions and stops their running tasks. They resume when you send a message.` and adds ` · N task(s) running` to an idle row. Try it in the installed build: ask a session to start a background subagent and end its turn, the row turns 🟢; when the subagent ends, the follow-up turn shows 🟢 working, then 🔵 and a Finished notification.

Running tasks in the session list (slice 101, bug fix for 98, decisions 1172-1173): `SessionManager.list()` now carries the open session's in-memory `runningTasks` on its row (a copy, nothing is written, a session that is not open is unchanged), so the Spaces sidebar, which re-reads `sessions.spaces()` built from `list()`, shows 🟢 with `idle · N task(s) running`, and the Quit dialog lists an idle session with running tasks. To try: start a session that runs a background subagent and ends its turn; its row in the Spaces sidebar is 🟢.

## Remote hosts (slice 122, decisions 1417-1441)

Part 122c, host mode: Settings has a card `Remote access` (Mac only, after `Keep Mac awake`) with the switch `Let my other computers attach to this Mac`, off by default. On, the app listens on a unix socket, `<CLAUNES_HOME>/remote/host.sock` (the folder `0700`, the socket `0600`, never a TCP port), and answers other Claunes copies that reach it through their own `ssh`. The card shows `Attach from another computer with the target <user>@<name>` and `<n> attached` (`Nothing attached`), or `Remote access is off: <error>`. Frames are one JSON object per line; the first frame must be `hello`, and the host refuses a Mac on another app version (`versions differ`), a test copy against a real copy (`test copy`) and a fifth client (`too many clients`). An attached Mac may call only the methods of class `forwarded` (`src/shared/remoteClasses.ts`: `tests/remoteClassesComplete.test.ts` fails for a new method or event nobody classed); it can never quit or restart the host, open its dialogs or change its settings. Silent clients are closed after 45 s. Sessions, schedules and shells go on with or without a client and a window; a restart of the host still interrupts its sessions (decision 22). The client side (attach, the host switch) comes with parts 122d to 122f.

Logins on a host live under the host's macOS user: log the accounts in on that Mac itself. On `waldomacmini1` the CI jobs of this repo run as the same user (decision 445), so the accounts logged in there sit beside CI (P7).

Part 122d, client mode: Settings has a card `Remote hosts` (Mac and Windows, after `Remote access`) where you add the Macs you can attach to: a name and an ssh target like `waldo@macmini` (at most 8, stored in `<CLAUNES_HOME>/remote-hosts.json`, mode `0600`). At the top of the sidebar, under the test-copy banner, a row reads `This Mac`, `Connecting to <name>…`, `On <name>` or `Reconnecting to <name>…`; a click opens a menu with `This Mac`, one item per host (the shown one checked) and `Manage hosts…`. Choosing a host starts the user's own `ssh -T -o BatchMode=yes ... <target> 'exec nc -U "$HOME/.claunes/remote/host.sock"'` (Claunes reads no key and no `~/.ssh` file; the child gets only `HOME`, `USER`, `PATH`, `SSH_AUTH_SOCK` and `LANG`, and on Windows seven system names more), sends `hello`, waits 15 s, and on success the window closes its other windows and reloads to show the host's sessions, spaces, accounts and schedules; its title says `Claunes Agents: <name>`. While attached, calls of class `forwarded` run on the host and its events arrive here; this Mac's own settings, updates and quit dialog stay local, and what only works on this Mac (Finder, VS Code, the file dialogs, the built-in browser, logins) answers `Not available on <name>.` (the buttons are greyed out by 122e). `This Mac` ends the ssh child (SIGTERM, SIGKILL after 3 s) and reloads the window. A refusal reads `This Mac runs Claunes <mine>, <name> runs <theirs>. Update both to the same version.` (`This PC` on a Windows PC), `<name> already has 4 computers attached.` or `<name> is a test copy.`; a host that does not listen reads `<name> does not accept other computers. Turn on Remote access in its Settings.`; anything else `Could not reach <name>.` A lost connection no longer detaches (part 122f below). If the switch would drop text you are writing, it asks first. A test copy attaches only through `CLAUNES_REMOTE_SSH` (`scripts/fake-ssh.sh`, which connects to the socket in `CLAUNES_FAKE_SSH_SOCKET`) and a normal copy ignores that variable.

Part 122e, what works while attached: in the New session dialog `Browse…` lists the folders of the host's disk (`sessions.listFolders`: sub-folders without a leading dot, sorted, at most 500, a repo marked `repo`, never the locked places of the file panel; it starts at the typed path when that begins with `/`, else at the host's home) and `Choose this folder` fills the field with the host's path. The paperclip picks files on this Mac and sends each one by value (at most 5 MB, `<name> is larger than 5 MB.` otherwise; no path of this Mac ever goes to the host). `Save as…` of a picture and `Export as Markdown` fetch the bytes from the host and save on this Mac; the `Changes` window of a host space opens here and reads the diff from the host. Open, Show in Finder, Open in VS Code, the Codex picture's Reveal and Use in next message and opening a file from the Changes window are disabled with the tooltip `Not available on <name>.`; log in, log in with a code and log out are disabled too, with the line `Log in on <name> itself.`; the Browser tab says `The built-in browser of this session runs on <name>.` (the model's own browser tools keep working on the host).

Part 122f, reconnect and notifications: closing the laptop only drops the connection. The switch reads `Reconnecting to <name>…`, the window does not reload (a draft survives), pending calls reject `The connection to <name> was lost.` and new ones `Not connected to <name>.`; the client tries again after 1, 2, 5, 10 and 30 s, then every 30 s without end, and at once when the Mac wakes or the screen unlocks. A host that answers `refused` (another version, four Macs already, test copy) ends the retries: the window goes back to This Mac and says why; `This Mac` in the switch ends them too. Attached again, the window catches up in place when it last finished loading while attached (one `session:summary` per session, the schedules, the Agent Brain, and the open chat logs take their snapshot again), else it reloads once. At start the window attaches again to the host it showed at quit (Detach is one click). Notifications: this Mac's own sessions notify only while the window shows this Mac and no other Mac is attached to it; while it shows a host, the host's sessions notify through the same rules (with this Mac's viewed set) and the dock badge counts both; after a catch-up one notification says `<n> sessions on <name> need you` (never one per session); while attached, a line under the switch says `<n> sessions on this Mac need you` and a click is the choice `This Mac`.

Slice 126, big answers and the attached view: an answer over 1 MiB crosses the connection in 1 MiB `result-part` frames, written one at a time on `drain`, up to 512 MiB (over that, `The answer is too large.`), so a host with ~95,000 sessions delivers its full `sessions:list` (part 126a). While the window shows a host and the first list is on its way, the switch says `Loading sessions of <name>…` and no session is judged missing; a failed load reads `Could not load the sessions of <name>: <error>` with a `Try again` button, and the list, chat folder and diagnostics are also taken again when the connection reaches `attached` after a failure (part 126b). A notification's session id opens only when it is in the list, and every failed remote call is logged on the client (`warn`, `remote`, `remote call failed`: channel and error, never arguments or results).

Slice 127, remote on demand and the Remote section (decisions 1490-1500): an attached window loads only the sessions it can show: over a remote connection `sessions:list` returns the Claunes-started sessions only (space history keeps its own call, so an imported session still opens from history). While the app runs, this Mac keeps one light background ("watch") connection per host of Settings, started with the same ssh command and the same fake-ssh rules and a `hello` with `role: 'watch'`; it may only ask `sessions:listOpen` (the open Claunes sessions: those that need you first, then working, then the rest by recent activity, at most 20 and a count of the rest) and receives only `session:summary` events of Claunes sessions. It reconnects after 1, 2, 5, 10 and 30 s like an attached one, a refusal ends the retries and marks the host unreachable, a host has 8 watch places of its own (they do not take one of the 4 client places) and no watch connection goes to the host the window shows. Under Scheduled the left panel has a section `Remote` (only when a host exists): one group per host with the same status dot and title as the Chats rows, `and <n> more on <name>` below 20 rows, `Connecting to <name>…`, `<name> is not reachable.` with a `Retry` link (it tries at once) and `Nothing open on <name>.`. While the window shows a host the section shows `This Mac` instead, plus the other hosts. A click on a row switches the window to that Mac (with the draft question of the host switch) and opens the session once the list there has loaded: the target waits in `sessionStorage` (`claunes.openAfterSwitch`) across the reload, and an id that is not listed is dropped silently. A watched session that starts needing you notifies on this Mac as `<title> on <name> needs you` (notification preferences respected, the Dock badge counts it), a click switches and opens it, and the host stays silent on its own screen while a watch or attached client is connected.

Slice 133, folders in the Remote section (decisions 1545-1550): inside each host group the open chats stand under a sub-header per folder (`HomeAssistant`, `waldo.wtf`), also when the host has one folder; folders follow the first chat in the host's urgent-first order, a chat in `<repo>/.claude/worktrees/<name>` stands under its repo, two folders with the same name show `<parent>/<name>`, and hovering a header shows the full path on that Mac (plain text: no click, no fold). `and <n> more on <name>` stays one line below all folders. Try it: with two chats open on another Mac in different folders, the Remote section shows the host, then each folder with its chat.

Part 134b, remote chats in local spaces (slice 134, decisions 1551-1565): while the window shows This Mac, the open chats of another Mac (a host's Remote group) stand inside the matching local space in Spaces, mixed among the local open rows by activity and labelled with the Mac (`MacMini1`); a click opens the chat inline (slice 128), and a right-click on such a row does nothing. A chat matches a space on its repo (the normalised git `origin` the host sends with its summaries, slice 134a), else on the folder name; several spaces of one repo: the one named like the other Mac's folder, else none; different origins never match by name; hidden spaces get no remote rows. A space open only on another Mac shows in the short list and sorts among the open spaces by its newest activity. The Remote section lists only what did not match (its count pill too; a host whose chats all merged is hidden, one with only cut rows shows `and <n> more on <name>`). While the window is attached to a host nothing merges and the Remote section is as in slice 133. Try it: with a chat open on the other Mac in a repo that is also a space here, it shows inside that space labelled with the Mac and no longer under Remote; hide the space and it moves back.

Slice 135, start a session on another Mac from a space (decisions 1567-1578; 135a main, 135b renderer): while the window shows This Mac, the `…` menu of a space has `New session on <Mac>…` for every configured Mac (greyed with `<Mac> is not reachable.` or `Connecting to <Mac>…` until its Remote group is open; absent while attached). The dialog holds a full connection to that Mac while it is open (an inline chat of another Mac shows Reconnecting… meanwhile) and finds the folder there: the one remembered for this space and Mac, else the Mac's own space matched like slice 134 (repo, then name), else the folder picker on the Mac's disk; a remembered folder that is gone opens the picker with `<path> is no longer on <Mac>.`. The profile list is the Mac's startable profiles, preselected with the Mac space's default, else its last used one. Start creates the session on that Mac, opens it inline and empty, and remembers the folder (also as a match for that space in slice 134's merge). Try it: with a Mac configured and reachable, `…` of a space, `New session on <Mac>…`, pick or accept the folder and a profile, Start.

Part 128b, open a remote session inline (slice 128, decisions 1502-1512): a click on a row under Remote, on a row of another Mac in NEEDS ME or the quick switcher (Cmd+K), or on a notification of a session of another Mac opens that session in this window and does not switch: your own sessions, spaces and Remote section stay around it. The session shows a badge next to its title, `● <name>` (`● This Mac` while the window is attached to another Mac and you open one of this Mac's sessions from the Remote section). You can read, send, answer and stop it as while attached; Finder, VS Code, the built-in browser and logins stay off with `Not available on <name>.` (its Browser tab is not offered), and a remote session is never a tab of a space or a split pane. NEEDS ME and the quick switcher also list the needs-you (and live) sessions of every Mac whose Remote group is open, sorted with your own by the NEEDS ME order, each row with a small label with the Mac's name; the rows of the side the window shows have no label, and a remote session never shows in the local session tree or counts as one of your own. When the connection drops the badge reads `● <name> · Reconnecting…`, send, answer, stop and the setters are disabled with the tooltip `Not connected to <name>.`, the draft stays, and when it is back the log catches up in place; if the Mac stays unreachable the badge says `<name> is not reachable.` with `Retry` (or the refusal text, like `<name> already has 4 computers attached.`). The host switch at the top of the sidebar stays for what concerns the other Mac as a whole (new sessions, its spaces, accounts and schedules); the 127c switch-and-open of a Remote row and its draft question are gone. Try it: with a host added and Remote access on, click a session under Remote and answer its permission card from this window.

Try it in a test copy: `H=$(mktemp -d); CLAUNES_HOME=$H CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_HOST=1 SMOKE_KEEP=1 scripts/smoke.sh 9341`, then `ls -ld $H/remote $H/remote/host.sock` and `node scripts/probe-remote-transport.mjs --hello $H/remote/host.sock <version> 1` (a `hello` frame; with `0` a `refused` frame, `test copy`). A test copy serves only with `CLAUNES_REMOTE_HOST=1`, whatever the setting. Then a second test copy as the client: `C=$(mktemp -d); CLAUNES_HOME=$C CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_SSH="$PWD/scripts/fake-ssh.sh" CLAUNES_FAKE_SSH_SOCKET="$H/remote/host.sock" SMOKE_KEEP=1 scripts/smoke.sh 9342`; add the host `Test-Mini` (target `test@mini`) in Settings, choose it in the switch under the yellow banner: it reads `On Test-Mini` and lists the host's sessions.

### Attach from a Windows PC (slice 149)

A Windows PC can attach to a Mac host: add hosts, attach the window, see the Remote section and open a remote session inline, as on a Mac. The texts say `This PC`. Claunes runs `%SystemRoot%\System32\OpenSSH\ssh.exe` and no other ssh, with your own key login; it reads no key. The PC and the Mac must run the same Claunes version. A Windows PC cannot be a host (no `Remote access` card there). Set up, in PowerShell:

1. OpenSSH Client is on (Settings, System, Optional features).
2. The agent, in an administrator PowerShell: `Get-Service ssh-agent | Set-Service -StartupType Automatic; Start-Service ssh-agent`.
3. `ssh-keygen -t ed25519`, then `ssh-add`.
4. Put the key on the Mac: `type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh <target> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"`.
5. `ssh <target>` once, answer `yes` to the host key, and check that it logs in without a password.
6. Add the host in Settings, `Remote hosts`.

## Claunes Assistant (slice 152)

Part 152a (no app code): the user guide `docs/user/` (24 pages in a fixed shape, written for users, checked by `tests/userGuide.test.ts`) and the user-facing `CHANGELOG.md` (`## Unreleased` first, one section per version, checked by `tests/changelog.test.ts`). `scripts/changelog-release.mjs <root> <X.Y.Z> <YYYY-MM-DD>` turns `## Unreleased` into the section of a release and refuses when it is empty; `scripts/bump-version.sh` runs it first (`CLAUNES_CHANGELOG_DATE=YYYY-MM-DD` fixes the date) and includes `CHANGELOG.md` in its dirty check. Every spec has a section `## User guide and changelog`, which the coder carries out and the reviewer checks. Try it in a scratch git repo with the three version files and a `CHANGELOG.md` holding one Unreleased line: `CLAUNES_CHANGELOG_DATE=2026-01-02 scripts/bump-version.sh 9.9.9 --root <scratch>` leaves `## 9.9.9 (2026-01-02)` in it. The parts 152c to 152e bring the Assistant.

Part 152b (the guide inside the app): `docs/user/` and `CHANGELOG.md` ship in the app's resources (`extraResources` of `electron-builder.yml`, `help/user` and `help/CHANGELOG.md`). Every Claude project session (nested ones too; not plain chats, not scheduled runs) gets a second in-process server, `claunes-help`, with three read-only tools that need no card: `search_docs` (keyword search, at most 5 sections with an excerpt), `read_doc` (a page or one section) and `whats_new` (the changelog since a version; by default since the version the app ran before). The app writes `<CLAUNES_HOME>/versions.json` (`current`, `previous`, `bannerSeen`) at every start; the IPC group `help` (`status`, `dismissBanner`) reads it for the banner that 152e shows (never in a test copy, on a first install or after a downgrade). Try it on a test copy: in a project session on a `Test-*` profile send `help search schedule` (the reply holds `schedules >`), `help read schedules|Tips` or `help new` (the fake SDK calls the tools). `CLAUNES_HELP_DIR=<dir>` points the guide at `<dir>/user` and `<dir>/CHANGELOG.md` (tests and smokes).

Part 152c (the Assistant chat in the main process, no window yet): a Claunes Assistant is a chat (it runs in the chat folder) marked with `sessions.assistant` (migration 018; `sessions.started_by_assistant_id` is for 152d). It is named `Claunes Assistant` for good (`rename` refuses, no title is generated), runs only on a Claude account, and can not "Continue on another account". Its launch has one built-in tool (`ToolSearch`), a short system prompt, the `claunes-help` server and the link server; no web, no files, no connectors of the account, no built-in browser. `<CLAUNES_HOME>/assistant.json` holds its account; the IPC calls `sessions.assistantStatus()`, `sessions.setAssistantAccount(accountId)` and `sessions.openAssistant({ accountId?, firstMessage? })` select the open Assistant chat or start one (and send `firstMessage` to an idle one). Try it on a test copy with `scripts/eval-window.mjs`: `api.sessions.openAssistant({ accountId: <Test account id> })` returns a summary with `assistant: true` and the title `Claunes Assistant`; send `help search schedule` in it; call `openAssistant({})` again and get the same id.

Part 152d (the Assistant's actions, no window yet): an Assistant chat gets a second in-process server, `claunes-assistant`, with six tools: `list_spaces` and `list_profiles` (the user's non-hidden spaces and the Claude profiles, so it never names a folder that is not a space), `start_session` (a normal session in a space, in default mode, on the space's profile or one it names, titled by the Assistant, its first message headed `[Claunes] From session "Claunes Assistant" ...`; at most 5 open that it started), `schedule_prompt` (a schedule in a space; mode `default` unless it names `acceptEdits`, `auto` or `dontAsk`), `list_schedules` and `update_schedule` (any schedule: name, prompt, timing, paused). `start_session`, `schedule_prompt` and `update_schedule` each raise a card with the profile, the account and the folder; there is no "Allow for this session" for them. It also gets `list_sessions` and `send_to_session` (every send asks a card, whatever the account switch says), and `read_session` and `wait_for_session` ask one card per session that holds until the chat is Done (a session it started it reads at once). Nothing else is let through: connectors, web, Bash and the other built-in tools stay denied. Try it on a test copy (fake SDK): in the Assistant send `assistant spaces`, then `assistant start <path>|Smoke child|say hi` (allow the card; the session `Smoke child` appears in that space), `assistant schedule <path>|Smoke watch|*/30 * * * *|say hi report quiet` (allow; `Smoke watch` is under Scheduled) and `assistant pause <id>` (allow; the `Paused` pill shows).

Part 152f (claude.ai connectors out of the Assistant's tool list, nothing visible): the Assistant's settings run file (`<CLAUNES_HOME>/run/<id>/settings.json`, 0600) carries `disableClaudeAiConnectors: true`, so the claude.ai login connectors are not fetched into its tool list; a plain chat's file does not have the key. The key goes only through that file (no env variable, no argument, no `strictMcpConfig`). The `canUseTool` deny of 152c stays as the second layer. Try it on a test copy (fake SDK, scratch `CLAUNES_HOME`): open the Assistant on a `Test-*` account and send a first message, then `cat <scratch home>/run/<its id>/settings.json` shows `"disableClaudeAiConnectors":true`; a plain chat's run file does not. Proof that the key is written is `tests/setupsAssistant.test.ts`; that the CLI then really drops the connectors is read in the SDK types, not observed (`docs/SDK-FACTS.md`).

Part 152e (the window): an icon (a speech bubble with a question mark) left of New chat in the Chats header opens the Claunes Assistant: it selects the open Assistant chat, else starts one on the stored Claude account, else a dialog (`Claunes Assistant`, the same frame as New chat) asks for the account first (Start waits for a login, `Log in` beside it). The row reads `Claunes Assistant` with the icon in front, live or Done; its header reads `<account> · Assistant`, its message box `Ask about Claunes`, it has no `Continue on another account…`, and the Archive labels it `Assistant`. Settings has a `Claunes Assistant` card (`Account`, `Not set` first, a change applies to the next chat). After an update a quiet banner at the top of the main area says `Claunes was updated to <version>.` with `See what is new` (opens the Assistant and asks `What is new since <previous>?`; while the Assistant works, the question goes unsent into its message box) and `Dismiss`; it never shows in a test copy, on a first install, after a downgrade or while the window shows another Mac (whose Assistant chats are read-only here). The Assistant has no keyboard shortcut. The rules are in `src/renderer/src/assistant/model.ts`. Try it on a test copy (fake SDK, scratch `CLAUNES_HOME`, a `Test-*` account): click the icon, pick the account, Start; click the icon again and get the same chat; look at the `Claunes Assistant` card in Settings.

## Docs

- `docs/HANDOFF.md`: where the project stands, how to run and switch builds, what was never verified, what is next.
- `DECISIONS.md`: every decision and the spike results.
- `docs/SDK-FACTS.md`: verified Agent SDK, CLI and config-file facts.
- `docs/slices/`: the development slices, their waves and status; `.claude/skills/claunes-slice` is how one gets done.
- `docs/user/`: the user guide, one page per feature; it ships in the app and the Claunes Assistant answers from it.
- `CHANGELOG.md`: what is new for the user, per version.

On Windows (slice 119) every Cmd shortcut is the same shortcut with Ctrl and labels read `Ctrl+Shift+N`; the taskbar button shows a red badge with the number of sessions waiting for you (1-9, 9+).

Slice 156 (done check marks and header icons; 156a sidebar, 156b header): in the session header, **Continue on another account**, **Done** and **Panel** are icon buttons (swap arrows, check in a circle, window with a right column) whose tooltip is their name; a disabled one shows its reason, the Panel icon shows a pressed background while the panel is open and keeps the usage dot as a corner badge, and the banner's handover button keeps its words. In the Scheduled section a hover check on a run marks it Done and one on the schedule marks all its finished runs Done. Try it on a test copy (fake SDK, scratch `CLAUNES_HOME`, `Test-*` profile): open a scheduled run and hover the three header icons, press the panel icon, then press the check icon and see the run leave the Scheduled list.

Slice 157a (Spaces quick pick, renderer; 157b makes Ctrl+R work on Windows): `Filter spaces` opens a dropdown of fuzzy name matches of the visible spaces (favorites first) while you type; Down and Enter, or a click, opens New session for that space, and Start is focused in that dialog from every entry point, so a second Enter starts. Enter without a highlighted row filters the Spaces list, now only on Enter; Escape closes the list, a second Escape clears the filter. Ctrl+R (Mac and Windows, not Cmd+R) focuses the field and does nothing while a dialog is open or inside a terminal. Try it on a test copy (fake SDK, scratch `CLAUNES_HOME`, `Test-*` profile): press Ctrl+R, type a few letters of a space, Down, Enter, Enter.

Slice 157b (Ctrl+R on Windows, main only): on Windows the main window skips the default menu's Reload for a plain Ctrl+R (`src/main/platform/reloadKey.ts`, `before-input-event` + `setIgnoreMenuShortcuts`), so the key reaches the Spaces filter; Ctrl+Shift+R still reloads and the key is never prevented, so a terminal tab still gets it. Nothing changes on macOS. Try it (Windows test copy, manual step M2): press a real Ctrl+R: the filter is focused and the window does not reload; Ctrl+R in a Terminal tab reaches the shell.

Slice 158a (Back and forward, renderer; 158b adds the mouse side buttons and the trackpad swipe): two arrow buttons at the top-left of the detail column go back and forward through the places you opened: a space (tab and pane switches are not steps), a single session, a remote session or a screen. `⌘[` and `⌘]` always, `⌘←` and `⌘→` outside a text field (Windows: `Alt+Left`, `Alt+Right`, `Ctrl+[`, `Ctrl+]`); a new place after going back drops the forward places; gone places are skipped and a button with nothing to go to is greyed out; the history is in memory (50 places). Hold a button 500 ms or right-click it for a list of the last 15 places. While a dialog or a sheet is open, the keys do nothing. Try it on a test copy (fake SDK, scratch `CLAUNES_HOME`, `Test-*` profile): click two spaces and Settings, press `⌘[` twice, then click Forward; right-click Back for the list (manual step M3: the real keys).

Slice 161 (Back and forward leave Alt+arrows to the terminal, renderer): on Windows, Alt+Left and Alt+Right in a Terminal tab go only to the shell (`isTerminalTarget` and a skip in `createNavKeyHandler`); outside a terminal they still go Back and Forward, and every Mac key and Ctrl+[ / Ctrl+] are unchanged. Try it on a Windows test copy (manual step M1): in a Terminal tab press Alt+Left, the space does not change.

Slice 165a (Seasonal decorations: engine and Christmas, renderer plus settings): Claunes decorates itself for the holidays on top of any theme, on by default. `src/shared/seasonal.ts` holds the calendar (five pack ids, windows, `activePack` with the shortest window winning, `easterSunday`, `packDates`); `AppSettings` gains `seasonalDecorations` and `seasonalPacksOff`; `src/renderer/src/seasonal/runtime.ts` sets `data-season`, `--season-symbol` and `--season-snow` on `<html>`, rechecks at local midnight and on focus, and a test copy can fix the date with `CLAUNES_SEASON_DATE` (page query `seasonDate`). Only Christmas has art so far (1 Dec - 6 Jan): a Santa hat on a Claunes mark in the sidebar strip (on the iFacto logo in the iFacto theme), fairy lights on the sidebar edge, falling snow instead of the theme's backdrop, packed snow on the message box, a snowflake instead of the streaming dot, and `Merry Christmas` above the Home heading on 24-26 Dec. Settings > Seasonal decorations has the main switch and one box per holiday. To try it: `CLAUNES_SEASON_DATE=2026-12-25 scripts/smoke.sh` on a test copy. 165b adds New Year, 165c the Dock icon, 165d the other three packs.

Slice 165b (Seasonal decorations: New Year, renderer): the second pack, `src/renderer/src/seasonal/packs/newyear.tsx`, registered in `packs/index.ts`. From 31 Dec to 1 Jan (it wins over Christmas, the shorter window) Claunes shows a blue party hat with a champagne pompom on the mark, fairy lights in champagne, the accent and blue on the sidebar edge, twinkling sparkles behind the content instead of the theme's backdrop, a sparkle instead of the streaming dot, and `Happy New Year` above the Home heading. No gold near the warning yellow (P14). The Settings card gains a `New Year 31 Dec - 1 Jan` box. To try it: `CLAUNES_SEASON_DATE=2026-12-31 scripts/smoke.sh` on a test copy.

Slice 165c (Seasonal decorations: Dock icon, main process, Mac only): `src/main/seasonal/` sets the Dock icon with `app.dock.setIcon` to `resources/seasonal/<id>.png` for the active pack (Christmas, New Year) and back to `default.png` when the holiday ends or the decorations are switched off, only after a seasonal icon was set in that run. It recomputes at local midnight, on window focus and from `settings.update`; a test copy honours `CLAUNES_SEASON_DATE`. `scripts/build-seasonal-icons.sh` renders the PNGs from the SVGs, `electron-builder.yml` ships them as an extra resource, and `scripts/probe-dock-icon.mjs` is the probe (result in `docs/SDK-FACTS.md`). To try it: build a test copy with `scripts/build-app-copy.sh --adhoc` and start it with `CLAUNES_SEASON_DATE=2026-12-25` (the Dock shows the hat; the log has `dock icon set`). 165d adds the other three Dock icons.

Slice 165d (Seasonal decorations: Sinterklaas, Easter, Halloween): the last three packs, `sinterklaas.tsx`, `easter.tsx` and `halloween.tsx` in `src/renderer/src/seasonal/packs/`, all registered, so `availablePacks()` and `DOCK_PACKS` hold the five holidays. Sinterklaas (5 - 6 Dec) has a mitre on the mark, pepernoten behind the content and a staff while Claude writes; Easter (Good Friday to Easter Monday) a painted egg, blossoms and an egg outline; Halloween (31 Oct) a pumpkin, a spider on a thread on the sidebar edge and a spider while Claude writes, and no backdrop of its own so the theme's stays. `resources/seasonal/{sinterklaas,easter,halloween}.svg` and their PNGs are the Dock icons. The Dock honours `CLAUNES_SEASON_DATE` under `isTestCopy()` (`src/main/seasonal/seasonDate.ts`), like the window. To try it: a test copy with `CLAUNES_SEASON_DATE=2027-03-27`, `2027-10-31` or `2027-12-05`; switch Sinterklaas off in Settings > Seasonal decorations and Christmas comes back. Slice 165 is complete.
