# Linking sessions

Sessions can read each other, start nested sessions and send each other messages, so several agents can work on one task.

## What it is

Every project session has a few extra tools next to Claude's own. Three ideas make sessions work together:

- **A link.** Every session has a link like `dozer://session/<id>`. A session that gets a link can read the other session's status and conversation, or wait until it finishes. This is read-only, and works across accounts.
- **A nested session.** A session can start a child session for a task. The child opens under its parent in the sidebar, indented with a `↳`. When the child ends, the parent gets a notice.
- **A message.** A session can list the open sessions and send one a message. It arrives like a message you typed, under the header `From session "<title>" dozer://session/<id>`.

A plain chat can read and wait for a linked session, but it cannot start nested sessions or send messages. A scheduled run can read, wait for and start nested sessions, start linked sessions and message other sessions.

### Sessions on another computer

The same tools also reach the computers Dozer is connected to: the ones under **Remote hosts** in **Settings**, and the ones connected to yours (your Mac mini sees the laptop that added it under **Remote hosts**). It works both ways: while the laptop is connected, a session on the Mac mini can message one on the laptop too. See the page on Remote hosts for how to connect.

- **A link.** A link to a session on another computer ends in `@<computer>`, such as `dozer://session/<id>@Mac%20mini` (a space in a name is written as `%20`). Ask a session to list your open sessions to get these links: after its own list it shows a block `On <computer>:` for each computer, with at most 50 sessions each. A link from **Copy link to session** has no computer, so it only means something to a session on the same computer. Click a link with a computer to open that session in your window, when that computer is under **Remote hosts**; for any other computer a click does nothing. The window shows only the open sessions the other computer lists, at most 20. A link to one that is not among them, such as a Done one, does not open and says so: switch to that computer at the top of the sidebar to find it. While the computer cannot be reached, it reads `Not connected to <computer>.`
- **A message.** The card names the computer: `Claude wants to send a message to "<title>" on <computer>`. **Allow for this session** and the account setting **Start and message sessions without asking** skip it for any account on the other computer, and after 5 messages in a row without a card it shows again. The message arrives there under the title of your session, `on <your computer>`. The notice about the end of the turn comes back to you.
- **Reading and waiting.** A session can read or wait for a session on another computer after you pasted its link into it, or after it sent that session a message or started it. Dozer, the built-in operator, asks with a card otherwise. A link with a computer in the prompt of a schedule gives every run read access to that session.
- **Starting.** Ask a session which spaces another computer has, then to start a session in one of them. A start there always needs a space: a nested session cannot run on another computer. The card shows the computer, the space, the profile and account there, the prompt and the mode. A start can go without a card: with the account setting, and after **Allow for this session** on any earlier card of that session for a nested or linked start, also one on your own computer. The session can read it, wait for it and mark it Done.
- **Codex and GitHub Copilot** sessions have the same tools.
- **Operators and Dozer.** On an operator's screen **Add a space** also lists the spaces of each connected computer as `<space> · <computer>`, or ask the operator in chat to add one. A start there asks the same way, and **Always allow for this space** holds for that computer only: the same folder path on your own computer is a separate row. Dozer, the built-in operator, can start sessions there too, and always asks. While the window shows another computer, **Add a space** lists only that computer's own spaces.

**What the other computers may do here.** In **Settings**, under **Remote hosts**, the checkbox **Let sessions on my other computers reach sessions here** is on by default. While it is on, sessions on a connected computer can list, message, read and start sessions on this computer. No card here asks whether they may: that card, if there is one, shows on the other computer, in the session that asks, and the settings there can skip it. A message runs in the receiving session's own mode. A started session runs in Auto when the asking one is in Auto, and else in default mode. What the session then does asks here as usual. Turn the checkbox off and sessions on the other computers are refused. Your own sessions can still reach the other computers. The notice for a message a session here sent earlier still arrives and starts a turn (pasting the link of a session on another computer into a session counts like having sent to it). While it is off, any other notice from another computer is only shown as a line, which the agent does not read.

## How to use it

1. **Copy a link.** Right-click a session row in the sidebar (or open a tab's **...** menu) and choose **Copy link to session**. The item reads `Copied`.
2. **Paste it** into another session and ask it to read or wait. A link in Claude's reply is clickable: it selects that session, or opens it in the history when it is Done.
3. **Start a nested session.** Ask a session to do something in a nested session. A card asks you to allow the start. **Allow for this session** lets later starts of that parent go through without a card until Dozer quits. Ask for another profile ("in a nested session on the profile Work") and the child runs on that profile and its account, in the same folder. The card names the profile and the account, and the child's row shows the profile name.
4. **Start a linked session in another space.** Ask a session to start a fresh session in one of your spaces with a prompt. It shows up as its own session in that space, with a block saying which session started it. It runs in Auto when the starting session is in Auto, and else in default mode; the card says which. The card shows the space, profile and account. The starting session gets no message when it ends; it can read it or wait for it when you ask.
5. **Mark a started session Done.** When a nested or linked session it started has finished, a session can mark it Done itself, without a card. A session that is still working or waits for you is left alone. The marked session shows a line saying which session marked it Done.
6. **Skip the cards for an account.** On the account screen the **Nested sessions** card has the checkbox **Start and message sessions without asking**. It covers nested starts and messages between sessions of that account. On another computer it covers messages and starts on any account there. The card then says `Allowed by the account setting`. Under **From other accounts** in the same card you tick the accounts whose sessions may start sessions on this account and message its sessions without a card. The card then says `Allowed by the other account's setting`.
7. **Send a message.** Ask a session to list your open sessions and send one a message. A card reads `Claude wants to send a message to "<title>"` with the message in it, and offers **Allow once**, **Allow for this session** and **Deny**. After an allowed send, the sender may read the receiver.
8. When the turn that the message started ends, the sender gets a notice `The turn after your message finished.` with the last reply. An idle sender wakes up for it.

## Limits

- A session can have at most 5 open nested or linked sessions together, a scheduled run at most 5 nested sessions working at once; a run's linked sessions do not count.
- A session can mark Done only the nested and linked sessions it started, also after either of them was continued on another account. It cannot mark itself, its parent or another session Done.
- A start on or a message to **another account** on this computer asks, unless that account ticked yours under **From other accounts**. **Allow for this session** is not offered for it.
- After 5 messages in a row went through to one receiver without a card, the card shows again. The count restarts when you type in either session or allow a card.
- A working receiver takes the message into its running turn; an idle, stopped or failed one starts a turn; one that waits on a question or permission keeps the message until you answered. A Done session is refused, and a message to a receiver that was stopped or Done meanwhile is dropped, with a line for the sender.
- A plain chat cannot receive messages.
- Both computers must run the same version of Dozer and be connected. A computer under **Remote hosts** that cannot be reached shows as `On <computer>: not connected.`
- A notice for a computer that is away is kept until it connects again. It is lost when Dozer quits on the computer that keeps it, and at most 200 wait for one computer.
- A message grows a little when it holds links and goes to another computer, so one just under 20,000 characters with links in it can be refused.
- What looks like a password or a token is hidden in messages, titles and start prompts: `token=...` arrives on the other computer as `[redacted]`.
- The limit of 5 open nested and linked sessions counts those on every connected computer. A computer also runs at most 10 sessions started from other computers that are working at the same time, and refuses a start above that.
- After a session on another computer was continued on another account, use its new link.
- A schedule runs on the computer where it was made: a session cannot make a schedule on another one.
- Give your computers different names. Of two connected computers with the same name, the one that connected last takes over, and a connected computer with the same name as another one under **Remote hosts** cannot be reached.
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

### Let the laptop ask the Mac mini

Add the Mac mini under **Remote hosts** on the laptop, then ask a session on the laptop:

```
List my open sessions. Send the one called "API review" on Mac mini this message: "Run the tests there and tell me what fails."
```

Allow the card. The Mac mini runs the turn on its own account, and your session gets a notice with the answer.
