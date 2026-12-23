# Getting started

Dozer is one window for all your Claude accounts. You add an account, make a profile on it, and start sessions in your project folders.

## What it is

Dozer runs Claude Code sessions for you in one window, on as many Claude accounts as you have (for example Work and Personal). The sidebar groups what is going on:

- **Needs me** lists the sessions that wait for you.
- **Operators** holds your own assistants, each with conversations of its own, starting with the built-in **Dozer**.
- **Spaces** holds your project folders, each with its sessions.
- **Chats** holds plain conversations with no project folder.
- **Scheduled** holds prompts that run on a timing.
- **Agents**, **Archive** and **Settings** sit at the bottom.

Three words come back everywhere. An **account** is one Claude login. A **profile** is a named setup (color, shared skills, MCP servers, default model and mode) that sits on one account. A **session** is a conversation with Claude in a project folder, using a profile.

## How to use it

1. Open **Settings**. In the **Accounts** card press **+ Add account**.
2. Type a label (for example `Work`), keep the type **Claude**, and press **Add account**. The account opens: press **Log in**, then **Open the sign-in page**. Your browser opens the Claude sign-in. When the window shows "Signed in as", press **That's right**. (The Home card **Add your first account** opens the same sheet with the button **Add and log in**, which goes straight to the login.)
3. In the **Profiles** card press **+ New profile**. Give it a name, pick the account, and press **Create profile**. New profiles start with all six items shared from your own `~/.claude` folder switched on.
4. Press `⌘N` (`Ctrl+N` on Windows). Pick the profile and the project folder (type the path or press **Browse…**), then press **Start**.
5. Type your first message. The session gets its title from it.

If you have no account yet, the Home screen offers **Add your first account**. With an account but no profile it offers **Create your first profile**.

## Limits

- A profile belongs to exactly one account. To use another login, make another profile.
- A session runs on one account. If that account runs out of usage, you can continue the conversation on another one (see the page on continuing on another account).
- Dozer never writes into the folder where Claude keeps your login. Claude Code itself does that.

## Tips

### Your first session

1. Press `⌘N`, pick your profile and a folder you know, press **Start**.
2. Paste this as your first message:

```
Look at this folder and tell me in five lines what it is for and how it is organized.
```

3. Watch the badge in the sidebar: green while Claude works, orange when it waits for you.

### Two accounts side by side

Add a second account with **+ Add account**, make a profile on it, and start a session on each profile in the same folder. Both sessions show under the same space in **Spaces**, and **Needs me** lists whichever one waits first.

Open **Agents** at the bottom of the sidebar (`⌘⇧B`, `Ctrl+Shift+B` on Windows) to see every open session as one picture.

### Coming from Claunes Agents

Claunes Agents is now Dozer, with a new logo. The first time you open Dozer it moves your data by itself, and a notice above the chat area says so. Press **Got it** and it does not come back.

What came along:

- Your accounts and their logins, your profiles, sessions, chats, schedules and the archive, all in the folder `~/.dozer` (on Windows `%USERPROFILE%\.dozer`).
- The layout of the window, such as the width of the sidebar.
- Old session links such as `claunes://session/<id>` in earlier messages still open.

What did not:

- Your logins to websites in the built-in browser. Sign in to those sites again.
- Your Dock icon or Start menu entry. Add Dozer to your Dock (on a Mac, drag it from `/Applications`). On Windows the folder of the app keeps its name but the program inside is now `Dozer.exe`, so a Start menu entry, taskbar pin or desktop shortcut for the old program stops working after version 1.0.0: make a new shortcut to `Dozer.exe`.

Keep the link `~/.claunes`. After the move it is a link that points to `~/.dozer` (on Windows a junction), and your plugins and older sessions still use the old name through it. Do not remove it, rename it or put something else there.

From Dozer 1.0.2 your accounts use their folder under `~/.dozer`. A Claude login belongs to the folder's path, so each Claude account asks you to log in once more after that update. ChatGPT and GitHub Copilot accounts stay logged in.

Open Dozer once the old app is closed. If Dozer says the old app is still running, quit it and open Dozer again. If it says both `~/.claunes` and `~/.dozer` exist, move one of them away first: Dozer never merges two data folders.

The old app keeps a small folder of its own, `waldo-claunes-agents` (on a Mac in `~/Library/Application Support`, on Windows in `%APPDATA%`). Dozer never touches it. When everything works in Dozer, you may move that folder, and the old app, to the Trash. Keep `~/.claunes`.
