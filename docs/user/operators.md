# Operators

An operator is your own assistant in Dozer: a name, a profile, instructions and conversations of its own.

## What it is

An operator has a free **Name**, an icon, one **Profile** (so one account, with its skills and connectors), a text of **Instructions** and a folder of its own that Dozer keeps. You talk to it in **conversations**: each one is a full session in the operator's folder, on the operator's profile, with the instructions added to what Claude is told at the start. An operator can have as many conversations as you like.

The **Operators** section is the first section of the sidebar. It starts with **Dozer**, the first operator, which is built in: it knows this guide and can start sessions and schedules for you. See the page on the Dozer operator. Your own operators are listed under it, by name.

Each operator row shows its icon and name, a number when conversations wait for you (otherwise a dot when one has something new), and a `!` when it cannot start a conversation: its profile is gone, or its account needs a login. Under the row are its open conversations, each with a check mark to mark it **Done**. The caret before the icon shows or hides its Done conversations. You can reach **Dozer** with the Tab key and open it with Enter.

### Memory

An operator keeps notes, a log and an inbox. Dozer shows them to the operator at the start of every conversation and run: the notes up to 40,000 characters (the most recently changed first, the rest by title), the newest 30 log lines and what waits in the inbox. A conversation that is already open keeps what it started with.

The operator writes its memory itself, without asking. Tell it "remember that ..." or drop something in its inbox. Open the **Memory** tab of the operator's screen to see and change it:

- **Notes**: read a note, press **Edit** (the pencil) to change it, **New note** to add one, **Rename** to give it another title (links from other notes follow) and **Remove** to put it away. **Removed notes** at the bottom lists what you removed, each with **Restore**. A note that no longer fits in the 40,000 characters shows **not loaded**. If a note changed while you edited it, the bar **This note changed on disk.** offers **Reload** and **Overwrite**.
- **Log**: the lines the operator wrote about what it finished, newest first.
- **Inbox**: type something or drop a file (at most 5 MB, at most 20 waiting) and press **Add**. The operator files each item into its notes; filed items are under **Filed**.
- **Brainmap**: a map of the notes. Each dot is a note and each line is a link between two notes. A bigger dot is a longer note, a faded one has not changed for a week, and a click on a dot opens that note on **Notes**. Scroll or pinch to zoom, then drag to move the map.

The switch **Keep memory** on the **Settings** tab is always on for an operator whose files Dozer keeps. For an operator on your own folder it is off until you turn it on, and then the memory still lives with Dozer, not in your folder.

### Spaces and schedules

An operator works in its own folder. To get work done in one of your spaces, give it a list of **Spaces**: open the operator's screen and, under **Instructions**, pick a space in **Add a space** and press **Add**. Each row shows the space, a pill **not available** when the space is hidden or gone, the box **Always allow** and **Remove**. These controls act at once; they are not part of **Save**.

In a space on its list the operator can start a session, on that space's own profile, in Auto when the operator's conversation is in Auto and else in default mode, and it may read that session afterwards. It asks first: a card shows the title, the space, the profile and account it would use, and the prompt. **Allow once** starts it just this time. **Always allow for this space** starts it and remembers that choice, so the next session there starts without a card and its line reads **Allowed for this space**; this holds even when that space's profile is on another account. To take it back, clear **Always allow** on the operator's screen, or ask the operator to switch it off. Denying a card starts nothing.

A space can also be on another computer (see the page on Linking sessions). **Add a space** lists the spaces of each connected computer as `<space> · <computer>`, or ask the operator in chat to add one from that computer. Its row shows the computer after the name and reads **not available** while that computer is not connected. A start there asks the same way, with the computer on the card, and **Always allow for this space** holds for that computer only: the same folder path on your own computer is a separate row. "Always allow" for a space on another computer follows the computer's name, and removing that computer under Remote hosts switches it off. Schedules run only on your own computer. Dozer, the built-in operator, can start sessions on another computer too, and always asks. While the window shows another computer, **Add a space** lists only that computer's own spaces.

An operator can also make schedules, in its own folder or in one of its spaces. A new schedule always shows a card, also for a space that is always allowed. The schedule belongs to the operator and to the space: it shows on the operator's **Schedules** tab (each with **In its own folder** or **In <space>**), in the **Scheduled** section with the pill **by <operator>**, and on the **Schedules** tab of a session in that space as **By <operator>**. A run in a space is a plain session of that space; a run in the operator's own folder is a conversation-like session of the operator.

You change an operator by chatting with it. Ask it to change its name, its instructions, its spaces or its schedules. What gives it more reach shows a card: replacing the instructions, adding a space, switching **Always allow** on, making a schedule and starting a session. What takes reach away happens at once: removing a space, switching **Always allow** off and pausing a schedule. A new name needs no card. The profile, icon, colour, **Keep memory** and **Show Files and Terminal** are changed on the screen only.

An operator is told not to change files in your spaces itself, but Dozer does not lock it out: the usual permission cards of the session's mode still decide. Removing a space leaves the operator's schedules there in place. Removing an operator pauses all its schedules, and restoring it does not resume them.

### Operators on another Mac

An operator lives on the Mac where it was made. The operators of every Mac under **Remote hosts** (see the page on Remote hosts) show in your **Operators** list, after your own, each with the name of its Mac: `Tank · Mac mini`. Under such a row are the operator's open conversations; click one to open it right here, or press **New conversation with <name> on <Mac>** to start one on that Mac. A row of a Mac that cannot be reached is dimmed and says so in its tooltip; it comes back when the Mac does.

To change an operator or its memory, click its name: the window switches to that Mac, where the **Operators** section is that Mac's, with its own settings, memory, spaces and schedules, just as on your own Mac. Choose **This Mac** at the top of the sidebar to come back. Dozer, the built-in operator, is not listed for another Mac.

Two things are off while the window shows another Mac: **Use an existing folder** in the **New operator** dialog and dropping a file into the inbox. Both read **Not available on <Mac>.** Typing text into the inbox works. The operator, its memory and its schedules never move or get copied: they stay on their Mac, so that Mac must be on for them to work.

### On Codex and Copilot

An operator can run on a Codex profile and on a GitHub Copilot profile too. In the **New operator** dialog and on the operator's screen the **Profile** list shows every profile, with the kind after its name: `Work · Codex`, `Team · Copilot`, `Home · Local`. A Claude profile has no tag. You can change an operator to a profile of another kind; conversations that are already open stay on the kind they started on.

What is the same: the instructions, the memory (notes, log and inbox), the spaces and the schedules, and the same tools. The operator changes its own name, notes and spaces by chatting, and the same cards ask before it gets more reach.

Two things differ:

- Less memory is shown at the start. On Codex and Copilot an operator sees up to 20,000 characters of notes at the start of a conversation instead of 40,000, the most recently changed first. The **Memory** tab shows the number that applies to the operator's profile.
- On Codex, a conversation that you reopen after it ended does not get the operator's tools back. The operator's screen says so under the profile, and the conversation shows a notice. Start a new conversation to use the tools.

## How to use it

1. Press the **New operator** button in the **Operators** header.
2. Type a **Name** and pick a **Profile**. The **Icon** (one emoji or letter), the **Colour** (or **As the profile**) and the **Instructions** are optional. Press **Create**: the first conversation opens at once, with the header `<profile> · <operator>` and the message box **Message <operator>**.
3. On the operator's row, press the first button (**New conversation with <name>**) for another conversation, or the second one (**Settings of <name>**) to open its screen. Click the name to open its screen, or the caret to show or hide its Done conversations. **Dozer** works the same way, except that clicking its name opens Dozer.
4. On the screen you can change the **Name**, the **Profile**, the **Icon**, the **Colour** and the **Instructions**, and switch **Show Files and Terminal** on or off. Press **Save**. The line **Folder** reads **Files kept by Dozer**, or the path of the folder you gave it.
5. To let an operator work in a folder you already have, open **Advanced** in the **New operator** dialog, tick **Use an existing folder** and pick the folder with **Browse…**. Leave it off and Dozer keeps the operator's files itself. All sessions in that folder then show under the operator, whatever their profile.
6. To stop using an operator, press **Remove** on its screen and confirm. Its conversations and files stay and its schedules are paused. It is refused while conversations are open: mark them **Done** first. **Settings** has a **Removed operators** card with a **Restore** button for each.

## Limits

- One operator per folder. A folder you gave to an operator is not listed under **Spaces**; it comes back there when you remove the operator.
- A Claude worktree (a folder inside .claude/worktrees) cannot be an operator's folder; pick its repo instead.
- Instructions reach new conversations. A conversation that is already open keeps the instructions it started with, even after you save new ones. They can be 20,000 characters long.
- A name is 1 to 40 characters and must differ, ignoring case, from the other operators and from **Dozer**.
- The right panel of a conversation has no **Files** and no **Terminal** unless **Show Files and Terminal** is on (it starts on for an existing folder).
- While the window shows another Mac, the **Operators** section lists that Mac's operators (without Dozer). The limits on the **Operators** card in **Settings** are those of the Mac you are on.
- An operator cannot be moved to another folder.
- An operator has at most 20 spaces, and by default at most 5 open sessions it started and 20 schedules; **Settings** has an **Operators** card for the last two. Mark a session it started **Done** to make room. A schedule made by an operator does not count towards the 20 schedules of the app.
- A session or a schedule that an operator starts in one of your spaces runs on that space's profile, which must be a Claude or Local model profile; a space whose profile runs Codex or GitHub Copilot cannot be used for that yet.
- A note is at most 20,000 characters and a title 60. Do not put passwords, keys or tokens in memory. **Dozer**, the built-in operator, has no memory.

## Tips

### One job per operator

Make a separate operator for each kind of work, for example one that reviews code and one that drafts mails. Each keeps its own conversations, so they stay easy to find.

### House rules in the profile, the job in the instructions

Put what holds for all your work in the profile: its account, skills and connectors. Put what is special to this assistant in its **Instructions**, for example:

```
Answer in Dutch. Keep replies short. Ask before you change anything.
```

### Tidy up

Mark a conversation **Done** when you are finished with it. Open the **Done (n)** group to read an old one, or find it later in the **Archive**. Under **Dozer**, **Show all in Archive** lists only Dozer's chats.
