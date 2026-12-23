# Dozer, the built-in operator

Dozer is a chat that knows this guide. Ask it how Dozer works, what is new, and let it start sessions and schedules for you.

## What it is

Dozer, the first of your operators (see the page on operators), is a chat on a Claude account of your choice. It answers questions about Dozer from the user guide that ships with the app, in the language you write in, and it uses the labels of the window exactly as this guide writes them. If the guide does not cover something, it says so instead of guessing.

After you allow each action on a card, it can also:

- start a session in one of your spaces,
- create a schedule in one of your spaces, and list and change schedules (name, prompt, timing, paused),
- list your open sessions, read one and send one a message.

Every project session also has three read-only help tools on the same guide, so a question about Dozer is answered right where you ask it. The Assistant is for what only it can do: starting, scheduling and talking to other sessions.

## How to use it

1. Click **Dozer** in the **Operators** section.
2. The first time, a dialog asks you to **Pick the Claude account the Assistant runs on**. Choose an **Account** and press **Start** (an account that needs a login says so and has a **Log in** button; **Start** waits for it). It uses that account's subscription. If no Claude account exists yet, the dialog says so: add one first. You can change the account later in **Settings**, in the **Dozer Assistant** card (it reads **Not set** until you chose one); a change applies to the next Assistant chat.
3. The chat opens as **Dozer** under **Dozer** in the **Operators** section, with the header `<account> · Assistant`. Type your question in the box that says **Ask about Dozer**.
4. To let it act, ask in plain words. Before it changes anything, a card shows what it is about to do: the profile, the account and the folder for a session, or the timing and the next run for a schedule. Press **Allow once** or **Deny**.
5. Click **Dozer** again later: you return to the same open Assistant chat. When you are done, press **Done** (the check mark in the header); **Resume** it from the **Archive** if you need it again.

After an update, a quiet banner at the top of the window reads "Dozer was updated to <version>." with **See what is new** and **Dismiss**. **See what is new** opens the Assistant and asks what changed since your last version.

## Limits

- The Assistant runs on a Claude account or a Local model account, not on a Codex or GitHub Copilot account.
- It has no web search, no web fetch, no connectors and no built-in browser. It cannot read your files or run commands.
- It starts sessions only in your own spaces (not hidden ones), in default mode, on a profile that has a Claude or Local model account. A space without a profile needs one named.
- At most 5 sessions it started can be open at once. Mark one **Done** to free a place. A schedule is limited like any schedule: at most 20, and at most every 30 minutes.
- It cannot delete a schedule, and cannot change a schedule's mode or model. It cannot change a setting of the app.
- Starting a session, creating a schedule, changing a schedule and sending a message each ask first, every time. There is no **Allow for this session** and no **Always allow** for these.
- Reading a session of yours asks once per session: **Allow once** on that card holds until you mark the Assistant chat **Done**. A session the Assistant started itself it may read at once.
- A session it starts is an ordinary session in that space, not a nested one. A new schedule runs in default mode and on the profile's model, unless you ask for **acceptEdits**, **auto** or **dontAsk**; the card shows the mode.
- It keeps its name. It cannot be renamed and does not continue on another account.
- While the window shows another Mac, the **Operators** section and the banner are hidden, and the Assistant chats of that Mac are read-only here.
- There is no banner on a first install or after a downgrade.

## Tips

### Ask it how to do something

```
How do I schedule a prompt that only tells me when there is news?
```

The Assistant searches the guide and answers with numbered steps and a prompt you can paste.

### Let it start and watch a session

```
Start a session in my space "billing-api" that runs the tests and tells me what fails. Then wait for it and summarize the result.
```

Allow the start card. The new session appears in that space, its first message starts with a line that says it came from Dozer, and the Assistant may read it afterwards. To check on it later, ask:

```
What is the session "Run the tests" doing right now?
```

### Create a quiet watch

```
Create a schedule in my space "billing-api" every morning at 8 that checks whether the main build failed overnight and reports only when it did.
```

The card shows the timing in plain words and the next run. See the page on schedules for how a quiet run behaves.
