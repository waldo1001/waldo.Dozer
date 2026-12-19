# Accounts

An account is one login. Dozer keeps every account apart, so two logins never mix.

## What it is

Dozer supports four kinds of account: **Claude**, **Codex (ChatGPT)**, **GitHub Copilot** and **Local model**. This page is about Claude accounts; the pages on Codex, GitHub Copilot and local models cover the others. Each account has its own folder for the login and for Claude's own files, so your transcripts and login stay separate per account.

Your own `~/.claude` folder is only a read-only source of skills, agents, commands, settings and your CLAUDE.md. Dozer never logs in on it and never changes it.

## How to use it

1. Open **Settings** and find the **Accounts** card. Each row shows the label, the email and plan when known, and a badge: a green dot for logged in, orange **needs login**, or **changed** while a change of the login behind the account waits for you.
2. Press **+ Add account**, type a **Label** (a name such as `Work` or `Client X`), pick the **Type** and press **Add account**. The Home card **Add your first account** has **Add and log in** instead, which goes straight to the login.
3. On the account screen press **Log in**, then **Open the sign-in page**. The sheet shows a sign-in address with a **Copy** button, so you can open it in another browser. If claude.ai shows you a code instead of returning to the app, paste it in the **Paste code** field.
4. After the login the sheet says "Signed in as". Press **That's right**, or **Wrong account, log out** if it is not the login you meant.
5. Click an account row to open its screen. There you can **Log in**, **Log out**, **Check now**, **Rename** and **Delete account…**. Deleting refuses while a profile still uses the account or while sessions on it run, and the screen says why. The login data goes to the Trash, so you can get it back.

The account screen also has cards for usage, plugins and MCP servers, nested sessions and always allowed tools. They are explained in the pages on usage, connectors and linking sessions.

## Limits

- One login runs at a time per account. Closing the login sheet, or pressing **Cancel**, stops it and the account keeps the state it had.
- Dozer checks every account when it starts and every 15 minutes. A login that died shows **needs login** on the account, as an amber count on the **Settings** row, and as an entry in **Needs me** with a **Log in** button. Other sessions keep running.

## Tips

### Name accounts by purpose

Use short labels you recognize in a list: `Work`, `Personal`, `Client X`. The label shows next to every profile, in the New session dialog and in the Archive, so a good label saves you from starting a session on the wrong subscription.

### Recover from a dead login

1. Open **Needs me** and press **Log in** on the entry of the account, or open the account from **Settings**.
2. Press **Log in**, then **Open the sign-in page**, and finish the sign-in in your browser.
3. Press **That's right**.

If your browser is signed in to a different user than the account should have, press **Copy** on the sheet and open the sign-in address in a private window instead.
