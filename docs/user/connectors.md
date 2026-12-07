# Connectors

Connectors are the MCP servers and plugins that give your sessions extra tools, such as a mail, calendar or code search server.

## What it is

An MCP server adds tools to a session. Claunes gets them from three places:

- your own `~/.claude` setup, through the **MCP servers** checklist of a profile,
- the account the session runs on, through the **Plugins and MCP servers** card of its screen,
- plugins installed on the account.

Servers and plugins you add to an account reach every profile on that account in new sessions. If the account and `~/.claude` have a server of the same name, the account's server wins. Claunes keeps the account's servers in a file only you can read, in the Claunes folder (never in Claude's own config folder), and hands them to the session in a file that is removed when the session ends, so no secret shows in a command line.

## How to use it

1. **Add an MCP server to an account.** Open the account from **Settings**, find the card **Plugins and MCP servers** and press **Add MCP server**. Give it a name (1 to 64 letters, digits, `_` or `-`), pick the kind (a command with arguments and environment variables, or an http or sse address with headers) and save. Values you type in password fields are never shown again. Removing a server asks you to confirm and only edits the file of Claunes.
2. **Pick servers for one profile.** In the profile form, tick servers in the **MCP servers** checklist. Their names and transport show; a **secrets** flag marks servers whose settings hold secrets.
3. **Install a plugin.** On the same card press **Install plugin**. The sheet lists the marketplaces of this account. **Add marketplace** takes a folder, `owner/repo` or a git or https address; **Show available** lists plugins and **Install** installs one. The sheet warns that a plugin runs code on your machine with your rights. **Uninstall** asks first.
4. **See what a session has.** Open the **Overview** tab of the right panel and look at **Connectors**: the servers of the session by state. A failed one, or one that needs a login, has **Reconnect**.
5. **Permission cards.** A tool of a connector asks first. The card offers **Allow once**, **Allow for this session** and **Always allow on <account>**. Always allow is listed, and removable, in the **Always allowed tools** card of the account screen.

## Limits

- Claunes does not run the sign-in of an MCP server itself. A server that needs a login shows **Needs login** in **Connectors**, with a hint for its kind:
  - A claude.ai connector: press **Open claude.ai**, connect it there with the same account, then press **Reconnect**.
  - A server of the project folder: press **Sign in**. The **Terminal** tab starts `claude` on this account in this folder. Type `/mcp`, choose the server, then **Authenticate** and finish in the browser. Type `/exit`, then press **Reconnect**.
  - A server you added to the account, or one of the profile: press **Copy login commands** (under the row in **Connectors**, or under **Needs a login?** on the account screen), paste them in a terminal and finish the login in the browser. The commands register the server exactly as your sessions get it, headers included, because Claude keeps a login per name, address and headers. Then press **Reconnect**. On Windows this comes later.
  - A server that comes from a plugin cannot be signed in from Claunes yet.
- A URL with a user name or password inside it is refused. A damaged server file is reported by name and the session starts without those servers, with a notice.
- **Allow for this session** lasts until Claunes quits. A tool of the built-in browser, and Claunes' own tools to link sessions never offer **Always allow**.
- **Claude in Chrome** (a switch in the profile form, off by default) only works in the installed app, never in a copy you build yourself, and is not used by chats.
- Codex and GitHub Copilot sessions use your MCP servers too, but they show their own cards and without a **Reconnect** button; see their pages.

## Tips

### Add a server and check it arrived

1. Open the account screen, press **Add MCP server**, and fill in the name and the command of a server you trust.
2. Start a new session (a running session keeps what it started with) and open **Overview** in the right panel.
3. Under **Connectors** the server shows as connected. Ask Claude:

```
List the tools you have from the connector "<name>" and say what each one is for.
```

### Stop being asked for a tool you trust

When a card for a connector tool appears, pick **Always allow on <account>** instead of **Allow once** for a tool you use every day. If you change your mind, open the account and remove it from **Always allowed tools**. Tools that write or delete things deserve **Allow once**.
