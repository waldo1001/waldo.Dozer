# Linking sessions

Sessions can read each other, start nested sessions and send each other messages, so several agents can work on one task.

## What it is

Every project session has a few extra tools next to Claude's own. Three ideas make sessions work together:

- **A link.** Every session has a link like `dozer://session/<id>`. A session that gets a link can read the other session's status and conversation, or wait until it finishes. This is read-only, and works across accounts.
- **A nested session.** A session can start a child session for a task. The child opens under its parent in the sidebar, indented with a `↳`. When the child ends, the parent gets a notice.
- **A message.** A session can list the open sessions and send one a message. It arrives like a message you typed, under the header `From session "<title>" dozer://session/<id>`.

A plain chat can read and wait for a linked session, but it cannot start nested sessions or send messages. A scheduled run can read, wait for and start nested sessions, start linked sessions and message other sessions.

## How to use it

1. **Copy a link.** Right-click a session row in the sidebar (or open a tab's **...** menu) and choose **Copy link to session**. The item reads `Copied`.
2. **Paste it** into another session and ask it to read or wait. A link in Claude's reply is clickable: it selects that session, or opens it in the history when it is Done.
3. **Start a nested session.** Ask a session to do something in a nested session. A card asks you to allow the start. **Allow for this session** lets later starts of that parent go through without a card until Dozer quits.
4. **Start a linked session in another space.** Ask a session to start a fresh session in one of your spaces with a prompt. It shows up as its own session in that space, with a block saying which session started it. It runs in Auto when the starting session is in Auto, and else in default mode; the card says which. The card shows the space, profile and account. The starting session gets no message when it ends; it can read it or wait for it when you ask.
5. **Mark a started session Done.** When a nested or linked session it started has finished, a session can mark it Done itself, without a card. A session that is still working or waits for you is left alone. The marked session shows a line saying which session marked it Done.
6. **Skip the cards for an account.** On the account screen the **Nested sessions** card has the checkbox **Start and message sessions without asking**. It covers nested starts and messages between sessions of that account. The card then says `Allowed by the account setting`.
7. **Send a message.** Ask a session to list your open sessions and send one a message. A card reads `Claude wants to send a message to "<title>"` with the message in it, and offers **Allow once**, **Allow for this session** and **Deny**. After an allowed send, the sender may read the receiver.
8. When the turn that the message started ends, the sender gets a notice `The turn after your message finished.` with the last reply. An idle sender wakes up for it.

## Limits

- A session can have at most 5 open nested or linked sessions together, a scheduled run at most 5 nested sessions working at once; a run's linked sessions do not count.
- A session can mark Done only the nested and linked sessions it started, also after either of them was continued on another account. It cannot mark itself, its parent or another session Done.
- A message to a session of **another account** always asks. **Allow for this session** is not offered for it.
- After 5 messages in a row went through to one receiver without a card, the card shows again. The count restarts when you type in either session or allow a card.
- A working receiver takes the message into its running turn; an idle, stopped or failed one starts a turn; one that waits on a question or permission keeps the message until you answered. A Done session is refused, and a message to a receiver that was stopped or Done meanwhile is dropped, with a line for the sender.
- A plain chat cannot receive messages.
- A link gives read-only access: the reader sees the status, your messages, the replies, and the tool calls and results in short.
- A Done parent with an open child stays in the open list, dimmed, and opens read-only.
- Links also work between Claude, Codex and GitHub Copilot sessions.

## Tips

### A reviewer that reads a coder

1. In the coder session, right-click its row and choose **Copy link to session**.
2. Start a second session, the reviewer, and paste:

```
Read this session: dozer://session/<paste the id here>

Review what it has changed so far. List bugs first, then missing tests. Do not edit anything.
```

3. Ask the reviewer to wait for the coder when the coder is still working:

```
Wait for dozer://session/<id> to finish, then give me your review.
```

### A session that starts a nested session and waits for it

```
Start a nested session called "Check the migrations" that reads the files in db/migrations and lists any that are not idempotent. Wait for it to finish, then summarize its findings in three lines.
```

Allow the card. The child shows under your session with a `↳`. When it ends, the parent receives a notice with its result.

### A session that messages another one

Ask the first session to list the open ones, then:

```
List my open sessions, find the one called "API review", and send it this message with send_to_session: "The schema changed in the last commit. Please re-run your checks and tell me what breaks."
```

Allow the card. The receiver sees the message under `From session "<title>" dozer://session/<id>`, and you get a notice in the sender when the receiver's turn is done.
