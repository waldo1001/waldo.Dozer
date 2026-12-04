# Needs me

Needs me is the queue at the top of the sidebar: the sessions that are waiting for you.

## What it is

With many sessions open you should not have to look at each one. **Needs me** lists the sessions that wait for an answer or a permission, oldest first, then the ones that finished and have an unread result. Opening an entry clears it. Next to sessions, it also lists:

- an entry per account whose login is dead, with a **Log in** button that opens the account and its login sheet,
- a session that ran out of usage, with the reason `out of usage · resets at 14:05` (the time of the reset),
- a scheduled run that finished with news (`Scheduled · <summary>`) and a schedule that could not run (`<name> could not run`).

The badges on sessions everywhere: green is working (also an idle session whose subagent or background task still runs), orange is waiting for you, grey is idle, bold is unread, red is an error, and a pause sign is interrupted.

## How to use it

1. Look at **Needs me** at the top of the sidebar. Click an entry to open that session.
2. Press `⌘1` to `⌘9` (`Ctrl+1` to `Ctrl+9` on Windows) to open the nth entry without the mouse. The numbers follow the order of the list.
3. Press `⌘K` (`Ctrl+K`) for the quick switcher: it finds any session by title, folder or profile.
4. Answer the card in the session (permission, question or plan) and the entry leaves the list.
5. Open **Agents** at the bottom of the sidebar, or press `⌘⇧B` (`Ctrl+Shift+B`), for a picture of every open session as a neuron, grouped per account. An amber pill on the **Agents** row counts the sessions that need you. Press `⌘⇧B` again to go back.

On the **Agents** screen a working session pulses, a waiting one throbs amber with `<title> · needs you`, an error flickers red and a session you marked Done stays hollow and fades. A thick line joins a session to its nested session, and a thin line joins a session to one it may read. Hover for a card, click for a panel on the right with that session's chat, where you can answer its cards right there. **Needs me only** dims the rest, and **2D | 3D** switches the view. Scroll or pinch to zoom from 100 % to 600 %.

## Limits

- Notifications: a waiting session shows a banner with sound; a finished one or an error shows a silent banner. There is none for the session you are looking at while the window is focused. The Dock badge counts waiting sessions only.
- **Needs me only** on the Agents screen always starts off.
- Quitting with sessions working asks first. An idle session with a running task is listed in that dialog.
- Sessions of other Macs show with a small label of that Mac's name (see the page on remote hosts).

## Tips

### Clear the queue in the right order

1. Press `⌘1` to open the oldest waiting session.
2. Answer its card, or paste a short instruction:

```
Go on with the plan. If you need to choose between two options, take the simpler one and tell me why.
```

3. Press `⌘1` again for the next one. The oldest always sits first.

### Know who needs you without looking

Keep the **Agents** screen on a second monitor, or watch the amber count on its sidebar row. Turn on **Needs me only** when many sessions work at once: everything that does not wait for you dims.

If you do not want a banner for a kind of event, edit the notification switches in `notifications.json` in the Claunes folder: `{"enabled":true,"waiting":true,"finished":true,"error":true}`. Set one of them to `false`.
