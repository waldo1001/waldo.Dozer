# GitHub Copilot accounts

Dozer can run GitHub Copilot sessions on a GitHub login, next to your Claude sessions, in the same window.

## What it is

GitHub Copilot's runtime ships inside Dozer. A **GitHub Copilot** account is a GitHub login with its own folder: your own Copilot command line tool, your `gh` login and your keychain are never used, read or changed. A muted `Copilot` tag marks the account and its profiles.

A Copilot session gets your MCP servers (the profile's ticked ones and the account's), the shared CLAUDE.md as extra instructions and your skills. It streams answers, shows file changes and commands with live output, and asks permission with cards. A Copilot chat is read-only in its folder.

## How to use it

1. Open **Settings**, press **+ Add account**, type a label and choose the type **GitHub Copilot**. Press **Add account**, then **Log in** on the account screen.
2. The sheet offers **Open the sign-in page**, which opens github.com in your browser. If you prefer, press **Use a code instead**: it shows a device code to enter at github.com/login/device. Then the sheet shows your GitHub login (`@login`) to confirm.
3. Make a profile on the account and start sessions as usual: `⌘N` (`Ctrl+N` on Windows), or a chat with `⌘⇧N` (`Ctrl+Shift+N`).
4. The mode menu has **Ask before changes**, **Accept edits**, **Plan** and **Autopilot**. There is also an **Effort** menu, and the model menu ends each model with a cost word from `low` to `very high` (`auto` varies). A chat has no mode menu.
5. An approval card says what Copilot wants: to read, change a file (with **Show changes**), run a command, open a web address, or use a connector tool. **Allow file changes for the session** or **Allow this command for the session** only appears for a file change or a command when Copilot offers it. **Deny** opens a box, **Tell Copilot why (optional)**, and your text reaches Copilot.
6. In `/`, type the name of a skill and pick it: Copilot runs it. Commands of Copilot itself (such as `/logout` and `/allow-all`) are refused with a notice and never sent.
7. The right panel's **Overview** shows Environment with a `Model <model or Copilot default> · <effort or default effort> · <mode>` line, **Context** as one bar with the line `AI credits used in this session: <n>`, and **Connectors**. The account screen has a **Usage** card with one row, **Premium requests**.
8. Pictures that Copilot makes show inline: click to enlarge, **Reveal in Finder**, **Save as...** and **Use in next message**.
9. Ask a Copilot session to run something on a schedule: you allow it on a card, and each run is a new Copilot session in **Ask before changes**, **Accept edits** or **Autopilot** (see the page on schedules).

## Limits

- A server that needs an OAuth login gets a hint: `MCP server <name> needs a login, which Dozer cannot do for Copilot yet; its tools will fail until then.`
- Dozer never loads a project's own `.mcp.json` or hooks into a Copilot session.
- A Copilot session has no menu of built-in `/` commands and no **Tasks** block. **Continue on another account** (the two arrows) goes only to another Copilot account.
- **Autopilot** and **Accept edits** only work inside the project folder; Copilot asks for anything outside it.
- The shared CLAUDE.md is cut at 64 KiB, at a line end, with a notice.
- A Copilot profile can be the profile of an operator (see the page on operators): it gets the operator's instructions, memory and tools.

## Tips

### Review changes before they land

1. Start a session in the **Ask before changes** mode.
2. Paste:

```
Rename the function parseConfig to loadConfig everywhere in this project. Show me each change before you make it.
```

3. Press **Show changes** on each card, then approve it, or press **Deny** and say why.

### Plan with Copilot, build with Claude

Start a Copilot session in **Plan** mode and ask for a plan:

```
Plan how to split this module into two packages. List the steps and the files each step touches.
```

Copy the link of that session with **Copy link to session**, start a Claude session and paste:

```
Read dozer://session/<id of the Copilot session> and carry out its plan. Ask me before you delete anything.
```
