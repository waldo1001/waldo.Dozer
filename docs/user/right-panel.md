# Right panel

The right panel sits beside a session and shows its folder, files, terminal, browser, context and usage.

## What it is

The panel belongs to the session in view. Its tabs are **Overview**, **Files**, **Terminal**, (when the session has the built-in browser) **Browser**, and **Schedules**. The **Tasks** and **Usage** blocks sit below the tabs and show on every tab. A plain chat has a smaller panel: **Overview** (with **Context** and **Connectors**), a **Browser** tab (not on a Codex or GitHub Copilot account) and the **Usage** block.

- **Overview** has **Environment** (folder, branch, profile and account), **Context** (how full the window is, as a bar by category, with the tokens left before auto-compact) and **Connectors** (the MCP servers of the session; see the page on connectors).
- **Files** shows the project tree with a preview of text, images (up to 10 MB) and markdown. Other files, PDFs included, show no preview. It refreshes on changes, offers **Open** in the file's own app, and lets you edit a text file of the project.
- **Terminal** is a real shell in the session's folder (zsh or bash on a Mac, PowerShell on Windows).
- **Schedules** lists the schedules of the session's space: when each runs next, how its last run ended, and its open runs. **Pause**, **Resume** and **Run now** work from here; click a name for the schedule's screen, or a run to open it. **New schedule** puts "Run this on a schedule: " in your message box so you can finish the sentence. The tab shows a dot while a schedule could not start or a run waits for you. A chat has no Schedules tab.
- **Tasks** shows the subagents and background shells of the turn, with usage and a **Stop** on each running one.
- **Usage** shows the plan limits of the session's account (see the page on usage).

## How to use it

1. Press the panel button in the session header (the window with a right column), or `⌘\` (`Ctrl+\` on Windows). Drag the left edge to resize it. It starts closed and remembers its state.
2. Pick a tab. In **Files**, click a file to preview it. A path in a tool card or in a reply opens in the same preview.
3. To change a text file, open it and press the pencil next to Open. Edit the text and press **Save** (⌘S, Ctrl+S on Windows); **Cancel** or Esc drops your changes. If the file changed on disk meanwhile, a bar offers **Reload** or **Overwrite**.
4. In **Terminal** you can type, and it keeps one shell per session until you mark the session Done or quit. Press **Restart** in the toolbar to restart it; if a command runs, it asks first.
5. A code block in a reply labelled `bash`, `sh`, `zsh`, `shell` or `console` (or not labelled) has a **Run** button. It opens the panel on **Terminal** and writes the block into the shell, Enter included. A `console` block runs only its lines that start with `$ ` or `% `.
6. When the command ends, the output (the command, `Exit code: N` and the last 20,000 characters) is put in your message box as a draft. Nothing is sent. A line in the Terminal tab says `Output of the run is in the composer.`
7. In **Overview**, the **Folder** row has two icon buttons: **Show in Finder** and **Open this folder in VS Code**.
8. **Tasks** starts folded to one line such as `2 running · 5 finished`. Click its head to open it, and click a row to jump to its card in the chat.

## Limits

- The panel hides itself when the window is too narrow for chat plus panel.
- In a narrow panel the tabs do not all fit; scroll the row sideways or make the panel wider.
- **New schedule** is off in a scheduled run. A session of another Mac shown in your window has no Schedules tab.
- **Run** is refused while a command still runs in the shell, and is disabled while a message streams and for blocks with control or invisible characters. It does not exist in the Archive or for Done sessions.
- Only text files of the project, up to 1 MB and in UTF-8, can be edited. Files outside the project, images, binary files and files on another Mac (Remote hosts) stay read-only. Line endings and a leading BOM are kept as they were.
- Leaving an edited file with Back, or opening another file from the chat, asks first; closing the panel does not.
- Files outside the project open only when the chat mentioned them. Secrets and the folders where accounts keep their login are always refused.
- A `claude` typed in the terminal is a plain Claude Code on the account of the session, without the profile's plugins, shared items, MCP servers or settings.
- Credentials are scrubbed from the shell, and the account of the session is put back before every prompt.
- A Codex or GitHub Copilot session and a plain chat have no Tasks block.

## Tips

### Run a command from a reply and have Claude look at it

1. Ask Claude:

```
Give me the command that runs the unit tests of this project, as a bash block.
```

2. Press **Run** on the block. When it ends, the output appears as a draft in your box. Add one line and press Enter:

```
Fix the failing test. Show me the diff before you change anything else.
```

### Watch the context fill up

Open **Overview** while a long session works. When **Context** nears full, ask Claude to wrap up or start a new session with `⌘N` (`Ctrl+N` on Windows). A thin divider `Context compacted` appears in the chat when the window was compacted.
