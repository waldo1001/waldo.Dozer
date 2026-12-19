# Chats

A chat is a plain conversation with Claude on an account, with no project folder and no profile.

## What it is

Use a chat for questions that have nothing to do with a project: a quick explanation, a draft of a mail, a comparison. A chat runs on an account (not a profile), in a folder of its own that never becomes a space. It has web search and web fetch, and it gets the plugins and MCP servers of its account. Connector tools still ask before they run.

The **Chats** section of the sidebar lists your chats, newest first. Finished chats sit in a collapsed **Done (n)** group.

## How to use it

1. Press `⌘⇧N` (`Ctrl+Shift+N` on Windows), or click the chat icon in the **Chats** header. The **New chat** dialog opens.
2. Pick the **Account**. The account of your newest chat is preselected. An account that is logged out reads `(needs login)`; **Start** is disabled and a **Log in** button appears.
3. Press **Start** and type your message. The header reads `<account> · Chat`.
4. The right panel of a chat has the **Overview** tab (with **Context** and **Connectors**), a **Browser** tab (not on a Codex or GitHub Copilot account) and the **Usage** block. There is no Files tab, no Terminal and no Tasks block.
5. Press **Done** (the check mark in the header) when you are finished. Open the **Done (n)** group to read an old chat. It shows the newest 50, then a link **Show all n in Archive**.
6. In the **Archive** a chat shows `Chat` as its folder. **Resume** reopens it as a chat on its account.

To move a chat to another account, press **Continue on another account** (the two arrows) in its header. The dialog lists the other logged-in accounts, copies the conversation to the one you pick and opens it there as a new chat. The old chat says `Continued on <account> as a new chat.`

## Limits

- A chat has a model menu but no mode menu, no `/` menu and no profile or folder.
- A file that could only go by its path (a zip, for example) is left out of a chat with the note `Not attached:`.
- The Terminal and the Files tab refuse a chat.
- With only one logged-in account, **Continue on another account** says `No other account is logged in. Log in to another account first.`
- A chat on a GitHub Copilot account is read-only: it can read in its folder and open web addresses, and writes and commands are refused.

## Tips

### A quick question that should not touch a project

1. Press `⌘⇧N`, pick your personal account and press **Start**.
2. Paste:

```
Explain the difference between a mutex and a semaphore in five sentences, with one example each.
```

### Draft with web search

Ask for something that needs the web, because a chat can search and fetch pages:

```
Search the web for the latest stable version of Node.js and tell me what changed in it. Give me the source link.
```

Use **Continue on another account** when the account you picked runs out of usage: the conversation goes on with its earlier text re-read, without the prompt cache.
