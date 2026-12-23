# Codex (ChatGPT) accounts

Dozer can run OpenAI Codex sessions on a ChatGPT login, next to your Claude sessions, in the same window.

## What it is

Codex is a coding agent from OpenAI. Dozer ships with a pinned version of it. A **Codex (ChatGPT)** account is a ChatGPT login with its own folder: your ChatGPT app is not touched, and Dozer never reads the folder of that app. Sessions and chats on a Codex account work like Claude's: they stream replies, show tool cards and cards that ask permission, and live in **Spaces** and **Chats**. A muted `Codex` tag marks the account and its profiles in Settings, in the Archive and on the account screen.

A Codex session gets your MCP servers (the ticked ones of the profile and the ones of the account), the shared CLAUDE.md as instructions and your skills. In the `/` menu you find the skills Codex reports under **Your skills**, **Project skills** and **Codex skills**; a pick inserts `$name`.

## How to use it

1. Open **Settings**, press **+ Add account**, type a label and choose the type **Codex (ChatGPT)**. Press **Add account**, then **Log in** on the account screen.
2. The Codex login sheet shows a warning. Press **Open the sign-in page**: the sheet then shows the sign-in address with **Copy**. Finish in your browser, then press **That's right** (or **Wrong account, log out**).
3. Make a profile on the account (**+ New profile**) and start sessions as usual: `⌘N` (`Ctrl+N` on Windows), pick the profile and folder. For a chat, `⌘⇧N` (`Ctrl+Shift+N`) and pick the account.
4. The mode menu has **Edit in folder** (edits project files, asks for anything else; commands have no network), **Ask before every change** (read only) and **Plan**.
5. Every MCP tool call shows a card: **Allow once**, **Deny**, **Stop**. A command or file-change card can offer a choice for the session as well.
6. Pictures Codex makes show inline. Click one to enlarge it. You can **Reveal in Finder**, **Save as...** and **Use in next message**.
7. Ask a Codex session to run something on a schedule: you allow it on a card, and each run is a new Codex session in **Edit in folder** or **Ask before every change** (see the page on schedules).
8. The right panel of a Codex session shows **Overview** with Environment (including a `Model <model> · <effort> · <mode>` line), Context as one bar, and Connectors. The account screen has a **Usage** card.

## Limits

- The account screen of a Codex account has the **Login**, **Usage**, **Nested sessions**, **Folder**, **Profiles** and **Delete** cards and always checks the login when you open it.
- The **Reconnect** button does not exist for Codex connectors, and a connector that needs a login says that Dozer cannot log in to it yet.
- A Codex session can read and wait for another session through its link, and start a nested Codex session. Its start card reads `Codex wants to start a nested session "<title>"` with **Allow once**, **Allow for this session** and **Deny**.
- Shell commands run without network in the default modes, as the hints of the mode menu say.
- A Codex profile can be the profile of an operator (see the page on operators): it gets the operator's instructions, memory and tools.

## Tips

### Compare Claude and Codex on one task

1. Start a session on a Claude profile and one on a Codex profile in the same folder.
2. Open them side by side with **Split** and paste the same prompt to both:

```
Find the slowest function in this project, explain why it is slow and propose the smallest fix. Do not edit anything.
```

3. Mark the weaker session **Done**.

### Let Claude and Codex read each other

Copy the link of the Codex session with **Copy link to session** and paste it to a Claude session:

```
Read dozer://session/<id of the Codex session> and tell me if you agree with its plan. List the disagreements first.
```

Links work between Claude, Codex and GitHub Copilot sessions.
