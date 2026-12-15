# Agents

The Agents screen is a picture of every open session, with six tabs that look at them in different ways.

## What it is

With many sessions open you want one place to see who works, who waits for you and who ran out of usage. The **Agents** screen draws every open Claunes session. It shows the same sessions on every tab, so you can switch tabs without losing track. A session you marked Done stays on screen for ten minutes, hollow and fading.

## How to use it

1. Open **Agents** at the bottom of the sidebar, or press `⌘⇧B` (`Ctrl+Shift+B` on Windows). Press it again to go back.
2. Pick a tab at the top: **Lines**, **Planets**, **Timeline**, **Needs me**, **Quota** or **Map**. Press `1` to `6` on the top row of the keyboard to switch without the mouse (not while you type in a text field). Shift is fine, `⌘`, `Ctrl` and `Alt` are not, so the keys also work on an AZERTY keyboard. With a tab in focus, the arrow keys move to the next tab, and `Home` and `End` go to the first and last.
3. Click a session on any tab to open a panel on the right with that session's chat. You can answer its cards right there, and **Open session** takes you to it.

The app remembers the tab you used last and opens on it the next time. A tab that is not built yet is not shown, and its key does nothing.

The six tabs:

### Lines

Every session in one picture, like a railway map. Each account is a line on the left, each space is a platform along the top, and each session is a train standing on the platform of its space, on the line of its account. A nested session hangs right below its parent, and a dotted line joins a session to one it may read.

A train shows its state by its look and by a word, never by colour alone: a working session has a solid green edge and one small wagon per running task; one that works but did nothing for 10 minutes is dashed and shows the minutes; idle and stopped sessions are grey and say `idle` or `stopped`; a session you marked Done is dashed and fades over ten minutes. A session that waits for you is the brightest thing on the screen: a tall amber train with a signal on a mast beside it, the title, how long it has waited, the command or text, and its buttons. An error is a tall train with a red edge and a cross, and a session that is out of usage is striped grey.

The buttons are the ones of the Needs me tab. **Allow** and **Deny** show for a permission only when the whole command fits on the train's line; for a longer command, or one on several lines, the train offers **Review**, which opens the chat panel so you can read all of it, and **Deny**. A question has **Answer**, an error **Open chat**, and a session that is out of usage **Hand over…**. Click the title of any train to open its chat panel, and hover for a card.

On the right, the track ahead shows how long the usage of each account lasts: a solid track up to the moment it would be full, a buffer stop there, and sleepers without rails until the reset, which is a ring when it is within three hours. Without figures the track is faint and says `usage unknown`. **Needs me only** dims all the other trains. When there are too many rows to fit, the idle, stopped and done sessions of one account on one space gather in a train named `4 parked`; click it to show them again until you leave the screen. With many spaces, a space where nothing works folds to a narrow platform, and a window that is too small scrolls.

### Planets

A star for every account (or every space) with its sessions as planets round it. What a planet does shows in its place: working sessions are on the inner orbit, idle, quiet and stopped ones on the middle orbit, and sessions you marked Done on the outer orbit. Only the planets that work move, one slow lap in about two minutes, each with a short tail and one small moon per running task. A session that waits for you leaves its orbit and stops in front of its star with a card: the title, how long it waits, the command or text and its buttons. An error is a planet with a crack and a cross, and a session that is out of usage is striped. Sessions are never told apart by colour alone: a quiet session has a dashed ring and `quiet 14 min` in its name, a stopped one a small square and `stopped`, and a waiting one a diamond.

The star of an account shows how much of its usage is used, as a ring and a percentage. It has rays when the limit would be reached before the reset, a dashed ring when it is used up, and a `?` when there are no figures. Under the name you read `Claude, full at 14:10`, `Claude, used up, back 15:30`, `Claude, enough until 15:30`, `Claude, Not enough data yet` or `Claude, usage unknown`. A star of a space shows the number of its sessions instead, and a coloured ring round each planet tells you its account; the key at the bottom lists the rings.

The buttons on a card are the ones of the Needs me tab. **Allow** and **Deny** show for a permission only when the whole command fits on the card's line; for a longer command, or one on several lines, the card offers **Review**, which opens the chat panel, and **Deny**. A question has **Answer**, an error **Open chat**, and a session that is out of usage **Hand over…**. When there are too many waiting sessions for one star to hold full cards, they become short lines with the title and the time; click one to open its chat.

Use **Accounts | Spaces** at the top to group by account or by space (the app remembers the choice), **2D | 3D** to switch the view, and `-`, the percentage and `+` to zoom from 100 % to 600 %; scrolling or pinching zooms round the pointer, and dragging moves the picture in 2D above 100 % or turns it in 3D. From 250 % each planet's name gets a second line with its details, and from 400 % also what it did last. Hover a planet and everything stands still while its name, ring and links light up. **Needs me only** dims all the rest, and always starts off. A dotted line joins a session to one it may read, and one spark runs along it for each read.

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

Open the **Planets** tab (press `2`) and switch **Accounts | Spaces** to see the work grouped by project instead of by account, and press `1` to go back to Lines.
