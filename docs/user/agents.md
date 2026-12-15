# Agents

The Agents screen is a picture of every open session, with six tabs that look at them in different ways.

## What it is

With many sessions open you want one place to see who works, who waits for you and who ran out of usage. The **Agents** screen draws every open Claunes session as a neuron. It shows the same sessions on every tab, so you can switch tabs without losing track. A session you marked Done stays on screen for ten minutes, hollow and fading.

## How to use it

1. Open **Agents** at the bottom of the sidebar, or press `⌘⇧B` (`Ctrl+Shift+B` on Windows). Press it again to go back.
2. Pick a tab at the top: **Accounts**, **Spaces**, **Timeline**, **Needs me**, **Quota** or **Map**. Press `1` to `6` on the top row of the keyboard to switch without the mouse (not while you type in a text field). Shift is fine, `⌘`, `Ctrl` and `Alt` are not, so the keys also work on an AZERTY keyboard. With a tab in focus, the arrow keys move to the next tab, and `Home` and `End` go to the first and last.
3. Click a session on any tab to open a panel on the right with that session's chat. You can answer its cards right there, and **Open session** takes you to it.

The app remembers the tab you used last and opens on it the next time. A tab that is not built yet is not shown, and its key does nothing.

The six tabs:

### Accounts

The brain: one lobe per account, with the sessions of that account as neurons inside it. A working session pulses, a waiting one throbs amber with `<title> · needs you`, an error flickers red and a session you marked Done stays hollow and fades. A thick line joins a session to its nested session, and a thin line joins a session to one it may read. The arcs at the edge of a lobe show how much of the account's usage windows is used.

Hover for a card, click for the chat panel. **Needs me only** dims the rest, **2D | 3D** switches the view, and scrolling or pinching zooms from 100 % to 600 %. **Needs me only** always starts off. These controls show on the Accounts and Spaces tabs only.

### Spaces

The same picture with one lobe per space. The colour ring round each neuron tells you the account it runs on; the key at the bottom lists the rings, and every key carries the account name because two colours can look alike. Sessions in a worktree of a space sit in that space's lobe. Plain chats sit in a lobe named **Chats**, and sessions in a folder that is not a space, or in a ninth or later space, sit in **Other spaces**. A lobe's second line reads `3 sessions · 2 working · 1 needs you`. Favorite spaces come first, as in the sidebar, then the others, then hidden spaces.

### Timeline

Rows per session over the last 2, 8 or 24 hours. Amber is waiting on you, and striped grey is out of usage. The history behind it is kept for 24 hours.

### Needs me

A radar and a queue of the sessions that need you, oldest first. Allow or Deny a permission, Answer a question, or Hand over a session that ran out of usage, without leaving the screen.

### Quota

The 5-hour line of each account, where it is heading at the current rate, and the sessions that use the most tokens.

### Map

One tile per session: the area is its tokens, the colour is its state.

## Limits

- The history behind the Timeline is kept for 24 hours.
- Usage figures are collected from the moment the app starts. The screen never asks for usage itself; figures arrive only while sessions start, work and finish, so a quiet account can show old figures.
- Only Claunes sessions are shown, not sessions imported from the archive.

## Tips

### Know who needs you without looking

Keep the **Agents** screen on a second monitor, or watch the amber count on its sidebar row. Turn on **Needs me only** when many sessions work at once: everything that does not wait for you dims.

### See where the work is

Press `2` for the Spaces tab to see the work grouped by project instead of by account, and `1` to go back.
