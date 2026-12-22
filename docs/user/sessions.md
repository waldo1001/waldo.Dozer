# Sessions

A session is one conversation with Claude in a project folder, started on a profile.

## What it is

A session shows Claude's replies as they stream in, with the tools Claude uses collapsed into cards (edits show before and after). The session header shows the profile and account, a model menu and a permission mode menu. The sidebar shows a badge per session: green while it works, orange while it waits for you, grey when idle, blue with a bold title when a finished turn is unread, red on an error, and a pause sign when it was interrupted.

Press `⌘N` (`Ctrl+N` on Windows) to start one. The first message you type starts the conversation and names the session; no process runs before it.

## How to use it

1. Press `⌘N`, pick the **Profile** and the **Project folder**, and press **Start**. Type your message. Enter sends, Shift+Enter starts a new line. ↑ in an empty box (or on its first line) brings back a message you sent earlier in this chat.
2. When Claude wants to run a tool that needs your approval, a card appears with **Allow once**, **Deny**, and often **Allow for this session**. A plan appears as a card with **Approve** or **Keep planning**; add a note if you like. In Auto on a Local model account the card also offers **Allow everything for this session**.
3. When Claude asks a question, answer it on the card, or type a message in the box instead: the card reads Skipped and your message goes into the same turn.
4. Type `/` at the start of a message for the commands, skills and MCP prompts of this session. Arrow keys move, Enter or Tab inserts, Esc closes.
5. Use the two menus in the header: the model (**Default**, each model family as **latest**, for example Opus (latest, now 5.6), and fixed versions marked (fixed)) and the permission mode: **Ask**, **Accept edits**, **Plan**, **Auto** and **Don't ask**. Both act on the live session.
6. Attach files with the paperclip or `⌘⇧A` (`Ctrl+Shift+A` on Windows), by dropping them on the message box or by pasting. Images and PDFs reach Claude as they are, and text and code files as text. Any other kind of file, or a file that is too large, goes as its path, and only through the paperclip: a dropped or pasted file of that kind is refused with a note.
7. Stop a working session with `⌘.` (`Ctrl+.` on Windows). Press **Done** (the check mark in the header) when you are finished: the session leaves the list but stays in the archive.

Press `⌘K` (`Ctrl+K` on Windows) for a quick switcher that finds an open session by title, folder, profile or account.

## Limits

- **Done** is only available when the session is idle, interrupted or in error: not while it works or waits for you.
- Sending a message to an interrupted or Done session resumes it.
- Quitting while sessions work asks first. **Interrupt and quit** marks them interrupted; they resume when you send a message.
- A session that comes back after a restart shows its earlier conversation from its transcript: the latest 2,000 lines, without old permission cards.
- A session keeps your prompt pinned at the top while you read its reply; click the pinned copy to jump back to the full message.
- Your message box keeps what you typed and attached while the app runs, also when you switch to another session. It is gone after you quit.
- A long-running task started by Claude (a subagent or a background shell) keeps the badge green even when the turn ended.
- Read-only shell commands that contain $, unquoted brackets, comments or several lines ask for permission first (a Claude Code safety rule since Agent SDK 0.3.347). An allow rule in the project's .claude/settings.json stops the card for that command, once Claude Code trusts the project folder for that account.

## Tips

### Plan first, then let it run

1. Pick **Plan** in the mode menu before your first message.
2. Paste this:

```
Plan how to add input validation to the signup form. Do not change anything yet.
```

3. Read the plan card, add a note if something is missing, and press **Approve**. Then switch the mode to **Accept edits** so edits no longer ask each time.

### Reuse a code block

Every code block in a reply has a **Copy** button. A block labelled `bash`, `sh`, `zsh`, `shell` or `console`, or a block with no label, also has **Run** (on Windows: `powershell`, `pwsh`, `ps1`, `ps` or `console`), which runs it in the **Terminal** tab of the right panel and puts the output into your message box when the command ends. Nothing is sent until you press Enter.

### Copy a link

Right-click a web link or a session link in a reply and choose **Copy link**. The item reads `Copied` and the address is on your clipboard. Links to files have no such menu.

### Pick up a finished session later

Right-click a session and choose **Copy link to session**. Paste the link in another session so that one can read it (see the page on linking sessions), or find the session again from **Archive**.
