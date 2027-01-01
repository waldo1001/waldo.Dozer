# Local model accounts

Dozer can run Claude Code against your own server, next to your Claude sessions, in the same window.

## What it is

A **Local model** account points Claude Code at an Anthropic-compatible server of your own, today for example Ollama on a Mac on your network. One account is one address plus one model; several models are several accounts. Sessions, chats, schedules, nested sessions and operators, Dozer among them, run on such an account like on a Claude account, without a login and without any traffic to Anthropic. A muted `Local` tag marks the account and its profiles.

The only traffic Dozer makes by itself for such an account goes to the address you typed: it asks the server which models it has when you press **Get models**, and it checks that the server and the model are still there when Dozer starts and every 15 minutes.

## How to use it

1. Open **Settings**, press **+ Add account** and choose the type **Local model**. The sheet asks for an **Address** (for example `http://waldomacmini2:11434`), a **Token** (prefilled `ollama`, which Ollama accepts) and a **Context window (tokens)** (prefilled `65536`).
2. Press **Get models**. The server's models appear, in the server's order. A model without tool support is greyed out with `No tool support: Claude Code cannot use it.`
3. Tick one or more models and press **Add 1 account** or **Add N accounts**. Each account is called `<model> @ <host>`, with ` 2`, ` 3` when that name is taken. You can rename it later.
4. Make a profile on the account with **New profile on this account**, and start sessions as usual. A new profile on a local account starts lean: nothing shared from `~/.claude`, no MCP servers, no built-in browser and **Dozer tools** off. Tick what you want back; every tool description is sent with every turn, and a small model has little room for them.
5. The account screen shows a **Server** card with the model (fixed), the address, the token (hidden until **Show**), the context window, the last check and **Check now**. Change the address, token or context window and press **Save**; sessions that are already running keep their old values until they restart.
6. A profile on a local account has the switch **Dozer tools**: nested sessions, messages between sessions and the Dozer guide. It is off for a local profile and on elsewhere.
7. The Terminal tab of a local session on macOS (zsh and bash) talks to the same server: `claude` there uses the address and model of the account.

If the server answers `403`, use the short name or the IP address of the Mac, for example `http://waldomacmini2:11434`, instead of the full network name. A server that sends you to another address shows as unreachable.

## Limits

- A local account has no login and no usage figures: its screen has no Login or Usage card.
- The model of an account cannot change; add another account for another model.
- There are no generated titles for local sessions (the first message is the title) and no prompt suggestions.
- **Auto** has no safety check on a local server. What Claude Code cannot allow by itself, such as running a script, asks you on a card. **Allow everything for this session** on that card stops the asking for that session, until you leave Auto or quit Dozer. **Run without asking in Auto** in the profile does it for every session and scheduled run of the profile, at once. Those actions then run unchecked. Your own deny and ask rules, questions and the built-in block on large deletes still hold. Without either, a scheduled run waits for its card in **Needs me**.
- The model menu of a local session has only that one model.
- An unreachable server or a missing model shows as a pill on the account, `unreachable` or `model missing`. It never adds to the amber count on Settings and never shows in Needs me.
- Claude Code starts summarizing the conversation at about 85 percent of the context window you set, and it cannot summarize at all below about 20000 tokens. Keep it well above that.
- The Terminal tab does not talk to the server on Windows yet: PowerShell does not pick up the local settings.
- A plain chat on a local account has the built-in browser: a chat has no profile to switch it off.
- A 27B model on your own Mac is not Claude: expect slower turns and more mistakes on large tasks.
- **Continue on another account** works between local accounts. It also works to and from a Claude account.

## Tips

### Use the short name or the IP address

Ollama refuses requests that use a host name it does not know with `HTTP 403`. Typing `http://waldomacmini2:11434` or the IP address of the Mac avoids it.

### Keep few MCP servers and tools

Every MCP server and every Dozer tool adds descriptions to each turn. Start from the lean profile and add one thing at a time; if answers get slow or go wrong, take the last one away.

### Hand the coding to Claude

A session on a local model can hand the coding to Claude: ask it to start a nested session on one of your Claude profiles. Tick the local account under **From other accounts** on that Claude account and it starts without a card.

### Add several models at once

Press **Get models** once, tick every model you want to compare and add them in one go. Start the same prompt in a session on each account, side by side with **Split**.
