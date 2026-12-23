# Operators

An operator is your own assistant in Dozer: a name, a profile, instructions and conversations of its own.

## What it is

An operator has a free **Name**, an icon, one **Profile** (so one account, with its skills and connectors), a text of **Instructions** and a folder of its own that Dozer keeps. You talk to it in **conversations**: each one is a full session in the operator's folder, on the operator's profile, with the instructions added to what Claude is told at the start. An operator can have as many conversations as you like.

The **Operators** section is the first section of the sidebar. It starts with **Dozer**, the first operator, which is built in: it knows this guide and can start sessions and schedules for you. See the page on the Dozer operator. Your own operators are listed under it, by name.

Each operator row shows its icon and name, a number when conversations wait for you (otherwise a dot when one has something new), and a `!` when it cannot start a conversation: its profile is gone, or its account needs a login. Under the row are its open conversations, then a collapsed **Done (n)** group.

## How to use it

1. Press the **New operator** button in the **Operators** header.
2. Type a **Name** and pick a **Profile**. The **Icon** (one emoji or letter), the **Colour** (or **As the profile**) and the **Instructions** are optional. Press **Create**: the first conversation opens at once, with the header `<profile> · <operator>` and the message box **Message <operator>**.
3. On the operator's row, press the first button (**New conversation with <name>**) for another conversation, or the second one (**Settings of <name>**) to open its screen. Click the name, or the caret, to fold or unfold its conversations.
4. On the screen you can change the **Name**, the **Profile**, the **Icon**, the **Colour** and the **Instructions**, and switch **Show Files and Terminal** on or off. Press **Save**. The line **Folder** reads **Files kept by Dozer**, or the path of the folder you gave it.
5. To let an operator work in a folder you already have, open **Advanced** in the **New operator** dialog, tick **Use an existing folder** and pick the folder with **Browse…**. Leave it off and Dozer keeps the operator's files itself. All sessions in that folder then show under the operator, whatever their profile.
6. To stop using an operator, press **Remove** on its screen and confirm. Its conversations and files stay. It is refused while conversations are open: mark them **Done** first. **Settings** has a **Removed operators** card with a **Restore** button for each.

## Limits

- An operator runs on a Claude or Local model profile, not on a Codex or GitHub Copilot profile.
- One operator per folder. A folder you gave to an operator is not listed under **Spaces**; it comes back there when you remove the operator.
- Instructions reach new conversations. A conversation that is already open keeps the instructions it started with, even after you save new ones. They can be 20,000 characters long.
- A name is 1 to 40 characters and must differ, ignoring case, from the other operators and from **Dozer**.
- The right panel of a conversation has no **Files** and no **Terminal** unless **Show Files and Terminal** is on (it starts on for an existing folder).
- The **Operators** section is hidden while the window shows another Mac.
- An operator cannot be moved to another folder.

## Tips

### One job per operator

Make a separate operator for each kind of work, for example one that reviews code and one that drafts mails. Each keeps its own conversations, so they stay easy to find.

### House rules in the profile, the job in the instructions

Put what holds for all your work in the profile: its account, skills and connectors. Put what is special to this assistant in its **Instructions**, for example:

```
Answer in Dutch. Keep replies short. Ask before you change anything.
```

### Tidy up

Mark a conversation **Done** when you are finished with it. Open the **Done (n)** group to read an old one, or find it later in the **Archive**.
