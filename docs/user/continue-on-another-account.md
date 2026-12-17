# Continue on another account

When an account runs out of usage, you can carry a session on to another logged-in account and keep the conversation.

## What it is

A session runs on one account. When that account hits its limit, the session says so: a banner above the chat reads `Out of usage on <account>: 5-hour limit, resets at 14:05.`, the session moves to **Needs me** with the reason `out of usage · resets at 14:05`, and the header offers **Continue on another account** (the two arrows).

Continuing copies the transcript (new files only, the old ones stay) into the config folder of the account you pick and creates a linked session there. The new session forks the conversation on its first message. The old session is marked Done.

## How to use it

1. Press **Continue on another account** in the header of the session (the two arrows) or in the banner. It is enabled whenever the session has run and is not working.
2. The dialog lists the profiles on other logged-in accounts. The profile pinned for the space is preselected. It shows the size of the transcript.
3. Pick a profile and start. The new session says `Continued from “<title>”`, and the old one says `Continued on <account> →`.
4. For a chat, the dialog lists accounts (a chat has no profile). The new chat opens in the **Chats** section, and the old one says `Continued on <account> as a new chat.`

## Limits

- You need at least one other logged-in account. Without one the dialog says so. For chats the text is `No other account is logged in. Log in to another account first.`
- The size shown is the size on disk. The note after the copy can show more, because an archived copy may be compressed.
- On a Claude account, the first message of the new session re-reads the conversation without the prompt cache, so its first turn uses more of the new account's usage.
- A GitHub Copilot conversation goes only to another Copilot account. It goes as text with the first message (up to 120,000 characters), and nothing is written into either Copilot folder.
- A session can also move between a Claude account and a local model account. On a local account a long conversation may not fit in its context window. From a local account to a Claude account the whole conversation goes to Anthropic.

## Tips

### Keep working when the 5-hour limit hits

1. Watch the **Usage** block of the right panel. A session near its limit warns with a dot on the **Panel** button (the window icon at the right of the header) from 70 %.
2. When the banner appears, press **Continue on another account…**, pick your other profile and start.
3. In the new session paste:

```
Continue the task of the previous session. First summarize in five lines where it stood, then carry on with the next step.
```

### Continue a chat

1. In a chat that ran out of usage, press **Continue on another account** (the two arrows) and pick the other account from the list.
2. The new chat opens in **Chats**. Send:

```
Carry on from the conversation above. Answer my last question again, then wait for my next one.
```

The old chat stays under **Done** in **Chats** and in the **Archive**, marked `Continued on <account> as a new chat.`
