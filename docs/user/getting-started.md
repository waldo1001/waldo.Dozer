# Getting started

Claunes Agents is one window for all your Claude accounts. You add an account, make a profile on it, and start sessions in your project folders.

## What it is

Claunes Agents runs Claude Code sessions for you in one window, on as many Claude accounts as you have (for example Work and Personal). The sidebar groups what is going on:

- **Needs me** lists the sessions that wait for you.
- **Chats** holds plain conversations with no project folder.
- **Scheduled** holds prompts that run on a timing.
- **Spaces** holds your project folders, each with its sessions.
- **Agents**, **Archive** and **Settings** sit at the bottom.

Three words come back everywhere. An **account** is one Claude login. A **profile** is a named setup (color, shared skills, MCP servers, default model and mode) that sits on one account. A **session** is a conversation with Claude in a project folder, using a profile.

## How to use it

1. Open **Settings**. In the **Accounts** card press **+ Add account**.
2. Type a label (for example `Work`), keep the type **Claude**, and press **Add and log in**. Your browser opens the Claude sign-in. When the window shows "Signed in as", press **That's right**.
3. In the **Profiles** card press **+ New profile**. Give it a name, pick the account, and press **Create profile**. New profiles start with all six items shared from your own `~/.claude` folder switched on.
4. Press `⌘N` (`Ctrl+N` on Windows). Pick the profile and the project folder (type the path or press **Browse…**), then press **Start**.
5. Type your first message. The session gets its title from it.

If you have no account yet, the Home screen offers **Add your first account**. With an account but no profile it offers **Create your first profile**.

## Limits

- A profile belongs to exactly one account. To use another login, make another profile.
- A session runs on one account. If that account runs out of usage, you can continue the conversation on another one (see the page on continuing on another account).
- Claunes never writes into the folder where Claude keeps your login. Claude Code itself does that.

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
