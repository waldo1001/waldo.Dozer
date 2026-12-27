# Settings

Settings is the screen at the bottom of the sidebar with your profiles, accounts and the switches of the app.

## What it is

**Settings** is a column of cards. At the top it reads `Dozer <version>, Electron <version>`. The **Settings** row in the sidebar carries an amber count when an account needs a login or its check failed. Settings that are about one account or one profile live on that account's or profile's own screen, which you reach from here and which has a link back to **Settings**.

The cards, from the top:

- **Profiles**: your profiles with icon, name and account, and **+ New profile**. See the page on profiles.
- **Accounts**: your accounts with their state, and **+ Add account**. See the page on accounts.
- **Theme**: the look of the window and **Theme animations**. See the page on themes.
- **Seasonal decorations**: holiday touches, on by default; switch them all off or one holiday at a time. See the page on themes.
- **Diagnostics**: whether the search database and the Claude Code binary are healthy.
- **Usage meter**: **Show the usage meter** turns the limits in the right panel and on the account screens on or off. See the page on usage.
- **Keep Mac awake** (**Keep PC awake** on Windows): **Keep this Mac awake while sessions work**, on by default. It keeps the computer from sleeping while a session or subagent works, and it may sleep again 30 seconds after everything is done or waiting for you. The screen still turns off, and closing the lid can still put it to sleep.
- **Message suggestions**: **Suggest my next message**, on by default. After Claude answers, a likely next message shows in grey in the box; `Tab` puts it in. It uses a little of your plan, applies to Claude sessions only, scheduled runs included, and is never saved.
- **Dozer Assistant**: the **Account** that Dozer, the built-in operator, runs on, with the first choice **Not set**. A change applies to the next Dozer chat. See the page on Dozer, the built-in operator.
- **Operators**: two limits that hold for every operator: **Open sessions an operator may have started** (1 to 20, default 5) and **Schedules per operator** (1 to 50, default 20). Each saves when you leave the box. Lowering one stops nothing that already runs. See the page on operators.
- **Removed operators** (only when you removed one): each with **Restore**.
- **Remote access** (Mac only) and **Remote hosts**: see the page on remote hosts.
- **Updates**: the version, **Check for updates automatically**, **Check now** and the state line. See the page on updates.
- **Chat fixture**: a button **Open** that shows the chat on a canned conversation, to look at it without a session.

## How to use it

1. Click **Settings** at the bottom of the sidebar.
2. Change a switch: it saves at once. If it cannot be saved, the card says `Could not save the setting: <message>`.
3. To go from an account or profile screen back, click the link back to **Settings**.
4. Drag the right edge of the sidebar to resize it (at least 200 pixels wide, and wide enough to leave room for the screen beside it; Dozer remembers it).
5. Fold **Chats**, **Scheduled** or **Spaces** with the caret in their header. The fold is remembered.

## Limits

- The settings of this screen belong to the app, not to an account: they apply to every session. A profile's own settings (model, mode, shared items) are on the profile.
- The **Remote access** card exists on a Mac only: a Windows PC can attach to a Mac but cannot be a host. **Remote hosts** exists on both.
- While the window shows another Mac, settings, updates and the quit dialog stay those of the Mac you are sitting at.
- Changing Dozer's account does not move an open Dozer chat: it takes effect for the next one.

## Tips

### Give Dozer a home

1. In **Settings**, find the **Dozer Assistant** card and pick your main Claude account under **Account**.
2. Click **Dozer** in the **Operators** section and ask:

```
Which settings can I change in the Settings screen, and what does each one do?
```

### Quiet the window down

1. Untick **Suggest my next message** if the grey suggestion distracts you.
2. In **Theme**, untick **Theme animations**, or pick a plain theme such as **Light** or **Dark**.
3. Untick **Show the usage meter** if you do not want the limits in the right panel. This also stops the usage requests.
