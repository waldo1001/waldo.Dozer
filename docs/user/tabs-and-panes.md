# Tabs and panes

A space shows its live sessions as tabs, and you can split the window to see two sessions side by side.

## What it is

When you click a space's name in the sidebar, the main area shows that folder's live sessions as tabs, oldest first, with **+** and **Split** at the end of the strip (while two panes show, the button reads **Unsplit**). A plain chat has its own workspace in the same way. Tabs, the split, the widths and the last folder are remembered across restarts, and the app reopens the last folder on its session.

## How to use it

1. Click the name of a space. Click a tab to show that session.
2. Press **+** (or `⌘T`, `Ctrl+T` on Windows) to start a new session in this folder. In a chat workspace `⌘T` opens the New chat dialog with that chat's account.
3. Press **Split** (or `⌘⇧D`, `Ctrl+Shift+D` on Windows) to show two sessions side by side, each with its own chat and composer. Drag the divider; it moves between 30 % and 70 %. The tab's **...** menu has **Show on the left** and **Show on the right**.
4. Move between tabs with `Ctrl+Tab` and `Ctrl+Shift+Tab`, or `⌘⇧]` and `⌘⇧[` (`Ctrl+Shift+]` and `Ctrl+Shift+[` on Windows). Focus a pane with `⌘⌥←` and `⌘⌥→` (`Ctrl+Alt+Left` and `Ctrl+Alt+Right` on Windows).
5. Close a tab with its x, or **Mark done** in its **...** menu. A session that is working cannot be closed from the strip; stop it with `⌘.` (`Ctrl+.` on Windows) first.

The sidebar, **Needs me**, `⌘1` to `⌘9` and `⌘K` (`Ctrl+1` to `Ctrl+9` and `Ctrl+K` on Windows) land in the focused pane. `⌘\` (`Ctrl+\` on Windows, the panel) acts in the focused pane only; the state of the right panel is shared.

## Limits

- Two panes need at least 720 px of width in the main area.
- A session from another Mac is never a tab and never a split pane; it opens in its own view.
- On some non-US keyboard layouts (Belgian or French AZERTY, for example), `⌘⇧[`, `⌘⇧]` and `⌘\` need Alt and may not fire. `Ctrl+Tab` always works for tabs, and the **Split** button and the panel button (the window icon) work as well.
- Both panes count as viewed for notifications while the window is focused.

## Tips

### Coder and reviewer next to each other

1. Start two sessions in the same space: one that writes code and one that reviews.
2. Click the space name and press **Split**. Put the coder on the left and the reviewer on the right with **Show on the left** and **Show on the right**.
3. In the reviewer's box paste the link of the coder (right-click the coder's row and choose **Copy link to session**) and ask:

```
Read this session and review what it has done so far. List the risks first.
```

### Two accounts, same question

Start one session on a Work profile and one on a Personal profile in the same folder, split the window, and send the same prompt to both:

```
Explain what this folder does and what you would improve first.
```

Compare the answers side by side, then mark the weaker session **Done**.
