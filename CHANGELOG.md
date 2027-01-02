# What is new in Dozer

## Unreleased

## 1.6.1 (2027-01-02)

- Picking a space from the filter list no longer leaves the Spaces list filtered by a text you cannot see.

## 1.6.0 (2027-01-01)

- A session can now start a nested session on another profile, for example a local model that hands coding to Claude.
- An account can let the sessions of other accounts start and message sessions on it without a card.

## 1.5.0 (2027-01-01)

- Nested sessions of another Mac now show under their parent in the sidebar, as they do on that Mac.
- Sessions can talk across your computers: a session can list, message, read and start sessions on a computer under Remote hosts, and sessions there can reach back. Their links end in @<computer>.
- Operators and Dozer can work on another computer too, and an operator's spaces can include spaces of another computer.
- New in Settings, Remote hosts: "Let sessions on my other computers reach sessions here", on by default.
- The account setting "Start and message sessions without asking" now also covers connected computers, on any account there.

## 1.4.0 (2026-12-31)

- The built-in browser has tabs: keep several web apps open in one session, and open a new one with +. Links and sign-in windows that ask for a new tab now get one.
- Claude can open, switch and close browser tabs, so it can work in several web apps in one task.
- The built-in browser keeps you signed in to websites after you restart Dozer, also on sites that only remember you until the browser closes. Such a login is kept for 30 days.
- The built-in browser shows PDF previews that a web app opens in a new tab, instead of an empty tab.
- A web page in the built-in browser can no longer crash Dozer by going to an address the browser blocks.
- On a Mac, an update no longer leaves old copies of Dozer in the Trash: Dozer keeps only the previous version, in its own folder.
- Copies already in the Trash stay until you delete them; see Updates in the guide.
- The tabs of the right panel fit at its normal width again, without a scrollbar at the bottom of the window.

## 1.3.2 (2026-12-27)

- A session that a session or an operator in Auto starts in one of your spaces now runs in Auto too, instead of asking for each step.
- Message suggestions now also show when you chat in a scheduled run.

## 1.3.1 (2026-12-24)

- Claude sessions run on Agent SDK 0.3.358 (bundled Claude Code 2.1.358).
- Codex sessions run on Codex 0.180.0.

## 1.3.0 (2026-12-24)

- A session can mark the nested and linked sessions it started Done when their work is finished, so finished helpers no longer pile up.
- Operators work like spaces in the sidebar: open conversations always show, with a check mark to mark one Done, and the caret shows or hides the Done ones. Dozer too.
- Fixes for operators: permission cards of Dozer's tools say what they do and name Codex or Copilot in their sessions.
- A conversation of another Mac's operator is listed once, and the schedule's model menu shows latest and fixed like the others.
- A reopened or archived Copilot operator conversation hides note texts and prompts in its tool calls again.
- Operators: reach Dozer with the keyboard, fold a Done group even while one of its conversations is open, and Dozer's Show all in Archive now lists only Dozer's chats.
- Fixed: a session started through a link to an operator's folder now shows under that operator.

## 1.2.0 (2026-12-23)

- Operators now run on Codex and Copilot profiles too, with the same instructions, memory and tools.
- Operators on another Mac: operators that live on a Mac under Remote hosts show in your Operators list. Open their conversations and start new ones from here; switch to that Mac to change them.
- Operators reach into spaces: they start sessions and schedules there behind a card ("Always allow for this space"). Ask one in chat to change its name, instructions, spaces or schedules.
- Operators remember: each keeps notes, a log and an inbox that it reads at the start of every conversation. See and edit them on the Memory tab of the operator, with a map of how the notes link.
- Schedules now work in Codex and Copilot sessions too: ask a session to run something on a schedule, and each run is a new session of that kind.
- New: Operators, your own assistants with a name, a profile, instructions and conversations of their own. The Dozer Assistant is now the operator "Dozer", and the sidebar starts with Operators.
- The right panel of a session has a Schedules tab: it lists the schedules of the session's space with their next and last run, and you can pause, resume or run one from there.

## 1.1.0 (2026-12-22)

- The model menu shows each model family as "latest", for example Opus (latest, now 5.6): pick it and Dozer follows new versions. A version you pick by its number is marked (fixed) and stays.
- On a Local model account, Auto no longer has to ask for every script: press Allow everything for this session on a card, or turn on Run without asking in Auto in the profile.
- Claude sessions run on Agent SDK 0.3.355 (bundled Claude Code 2.1.355).
- Claude Opus 5.6 and Sonnet 5.6: sessions on the Default model, Opus or Sonnet use them. A model you picked as Opus 5.5 or Sonnet 5.5 by its version stays on 5.5.
- Fixed in Claude Code: a resumed session could lose its earlier conversation.
- Fixed in Claude Code: you could be signed out when a session stopped while your login was being renewed.
- The guide was checked against the app and corrected where it was wrong.

## 1.0.2 (2026-12-19)

- Your accounts now use their folder under ~/.dozer. Log in once more to each Claude account after this update; ChatGPT and GitHub Copilot accounts stay logged in.

## 1.0.1 (2026-12-19)

- Fixed: ChatGPT (Codex) and GitHub Copilot accounts could not log in or start sessions after the move to Dozer ("it is not a Codex account").

## 1.0.0 (2026-12-18)

- Claunes Agents is now Dozer, with a new logo. Your accounts, sessions, schedules and archive come along by themselves.
- Your data is now in ~/.dozer. A link named ~/.claunes stays; do not remove it, your Claude logins need it.
- Sign in again to websites in the built-in browser, and add Dozer to your Dock.
- A failed update no longer leaves you without the app: your current version stays and opens again.

## 0.31.0 (2026-12-18)

- New on Windows: your mouse's back and forward side buttons go back and forward between spaces and screens.
- New account type Local model: run sessions on your own Anthropic-compatible server, such as Ollama on a Mac on your network, one account per model.
- Continue on another account now also moves a session between a Claude account and a local model account.
- In Auto mode, an action that cannot be safety-checked, such as running a script on a Local model account, now asks you on a card instead of being refused.
- Claude sessions run on Agent SDK 0.3.349 (bundled Claude Code 2.1.349).
- Read-only shell commands that contain $, brackets, comments or several lines now ask for permission first (a Claude Code safety change).
- New: right-click a link in a reply and choose Copy link to put its address on the clipboard.
- Claunes Agents will be called Dozer from version 1.0.0. This version prepares the switch, so install it before the next one.

## 0.30.0 (2026-12-15)

- A session can now start a fresh linked session in any of your spaces, and scheduled runs can message other sessions.
- Fixed: on Windows a downloaded update is now installed the next time Claunes starts, and when you open Claunes again after closing its window, instead of waiting for a quit that never came.

## 0.29.0 (2026-12-14)

- New: the Agents screen has six tabs: Accounts, Spaces, Timeline, Needs me, Quota and Map.
- New: a scheduled run can start nested sessions, for example one per open pull request. They show under the run in the Scheduled section.
- Fixed: the app now starts on a Windows PC joined to Microsoft Entra ID.
- Schedules in the sidebar are grouped by space. Each space starts folded and remembers its fold; folded, it shows how many runs are open and a ! when a schedule could not run.

## 0.28.0 (2026-12-13)

- New: hide the sidebar with the button left of Back and Forward, and click it again to bring it back.
- The sidebar and the right panel can now be dragged much wider, up to the full window minus room for the chat. In a smaller window the right panel narrows instead of disappearing.

## 0.27.0 (2026-12-11)

- New: seasonal decorations for Christmas, New Year, Sinterklaas, Easter and Halloween, from snow and a Santa hat to a pumpkin. On by default; turn them off in Settings > Seasonal decorations.

## 0.26.0 (2026-12-10)

- New: in the Spaces section, hover a session and click its check mark to mark it Done, as in the Scheduled section.

## 0.25.0 (2026-12-10)

- New: press ↑ in the message box to bring back a message you sent earlier in this chat, ↓ to go forward again. What you were typing comes back after the newest.
- New: Back and Forward buttons take you to the space or screen you were on before: ⌘[ and ⌘], or ⌘← and ⌘→ outside a text field (Alt+Left and Alt+Right on Windows). Hold or right-click for a list.
- New: press Ctrl+R (on Mac and Windows) to find a space by a few letters of its name, pick it with the arrow keys and press Enter to start a session there.
- Enter in the Spaces filter without picking filters the Spaces list.
- In the New session dialog, Enter now starts the session.
- On Windows, Ctrl+R no longer reloads the window; Ctrl+Shift+R still does.
- The session header's Continue on another account, Done and Panel buttons are now icons; hover for their names.
- In the Scheduled section, hover a run and click its check mark to mark it Done, or the check mark on the schedule to mark all its finished runs Done.

## 0.24.1 (2026-12-09)

- Fixed: a link in a question from Claude, or in the description of one of its options, is now clickable and opens in your browser.

## 0.24.0 (2026-12-07)

- The built-in browser is now a choice per profile: No, Standard or Dark Mode, which shows web pages dark. Profiles that had it on are on Standard, profiles that had it off are on No.
- New: the Files tab can edit a text file of the project: press the pencil next to Open, change the text and press Save (⌘S, Ctrl+S on Windows).
- Fixed: signing in to an MCP server with headers (such as Business Central) now works: Copy login commands under the server gives the exact commands to paste in a terminal.

## 0.23.0 (2026-12-04)

- New: the Claunes Assistant (the icon in the Chats header) answers questions about Claunes and can start sessions and schedules for you.
- After an update, a banner offers to show what is new.
- Sessions can answer questions about Claunes itself from the built-in guide.
- A Windows PC can now attach to a Mac that runs Claunes: add the Mac in Remote hosts, see its sessions and open them inline. A PC cannot be a host.
- After Claude answers, the message box can show a likely next message in grey: Tab puts it in the box. The switch is Settings, Message suggestions.

## 0.22.2 (2026-12-04)

- Claunes removes leftover half-downloaded update folders when it starts.

## 0.22.1 (2026-12-04)

- Windows: improved how an update is copied into place.

## 0.22.0 (2026-12-03)

- The built-in browser warns you when a Microsoft sign-in waits for a passkey, which Claunes cannot use, and tells Claude to ask for another sign-in method.
- The built-in browser reads only the page in use and skips earlier pages that apps such as Business Central keep behind it.
- After a click, a key press or typing, Claude is told which field has the focus and which field became invalid. A password is never read.
- A page that asks to stay when it is left is respected: Claude is told, and your own toolbar asks Leave this page or Stay.

## 0.21.0 (2026-12-03)

- The built-in browser reads pages inside frames of the same site and can wait for text to appear.
- Claude can read a whole table of a web app, also the columns scrolled out of view.
- Claude can click, type and scroll on the numbered elements of a page, and the results say what the action caused.
- The Favorites group of Spaces can be folded.

## 0.20.1 (2026-12-02)

- Fixes and internal changes.

## 0.20.0 (2026-12-02)

- You can start a session on another Mac from a space: the "…" menu has "New session on <Mac>…".
- The open chats of another Mac show inside the matching space on this Mac, labelled with the Mac's name.
- In the Remote section, the open chats of a Mac are grouped by folder.
- Windows updates now work from any folder that holds only the app.
- A release now includes a signed build for Intel Macs.

## 0.19.6 (2026-12-01)

- The Remote section of the sidebar can be folded away.

## 0.19.5 (2026-12-01)

- A session of another Mac opens inline from the Remote section, from Needs me, from the quick switcher or from a notification, without switching the whole window.
- Folder names of Windows paths show correctly.

## 0.19.4 (2026-12-01)

- The sidebar has a Remote section with the open sessions of each Mac you added, even while the window shows this Mac.
- A session that needs you on another Mac notifies you, and a click opens it.

## 0.19.3 (2026-11-30)

- A Mac with a very large number of sessions now loads completely when you attach to it.
- While the sessions of another Mac load, the window says so, and a failed load offers Try again.

## Earlier versions

Claunes Agents started on 5 November 2026 as one window for several Claude accounts. Before 0.19.3 it gained accounts and profiles with their own logins, chat-first sessions with permission, plan and question cards, the Needs me queue, spaces with tabs and split panes, a permanent searchable archive with Resume and Export, plain chats, links between sessions, nested sessions and messages between sessions, scheduled prompts, the right panel with files, a terminal, context and usage rings, the built-in browser, connectors and plugins, fourteen themes and custom themes, Codex and GitHub Copilot accounts, the Agents screen, automatic updates, a Windows app, and attaching to sessions on another Mac.
