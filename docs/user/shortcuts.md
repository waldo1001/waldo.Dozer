# Keyboard shortcuts

Every shortcut of Claunes in one place, for macOS, with the Windows form.

## What it is

On macOS the main key is `⌘` (Command). On Windows it is `Ctrl`, and Shift and Alt keep their names: `⌘⇧N` becomes `Ctrl+Shift+N` on Windows. `⌘K` is `Ctrl+K`, `⌘⌥←` is `Ctrl+Alt+Left`, and so on. Most shortcuts work from anywhere in the window.

## How to use it

Sessions and navigation:

| Shortcut | What it does |
|---|---|
| `⌘N` | New session: pick a profile and a folder |
| `⌘⇧N` | New chat: pick an account |
| `⌘⇧A` | Open the Claunes Assistant (the same open chat if there is one) |
| `⌘K` | Quick switcher: find a session by title, folder or profile |
| `⌘1` to `⌘9` | Open the nth entry of **Needs me** |
| `⌘.` | Stop the open session |
| `⌘⇧B` | Open **Agents**; press it again to go back |

Tabs and panes (in a space):

| Shortcut | What it does |
|---|---|
| `⌘T` | New session in this folder (in a chat workspace: New chat with that chat's account) |
| `⌘⇧D` | Split into two panes, or back to one |
| `Ctrl+Tab`, `Ctrl+Shift+Tab` | Next and previous tab |
| `⌘⇧]`, `⌘⇧[` | Next and previous tab |
| `⌘⌥←`, `⌘⌥→` | Focus the left or right pane |
| `⌘\` | Show or hide the right panel of the focused pane |

In the message box:

| Shortcut | What it does |
|---|---|
| `Enter` | Send |
| `Shift+Enter` | New line |
| `/` at the start | Commands, skills and MCP prompts of this session; arrows move, `Enter` or `Tab` inserts, `Esc` closes |
| `Tab` | Put the grey suggestion for your next message in the box |
| `Esc` | Drop the suggestion |
| `⌘⇧V` | Paste as plain text, without the addresses of links |
| `⌘Enter` | Send from inside a fenced code block (`Enter` adds a line there) |

## Limits

- On some non-US layouts (for example Belgian or French AZERTY) `⌘⇧[`, `⌘⇧]` and `⌘\` need Alt and may not fire. Use `Ctrl+Tab` for tabs and the **Split** and **Panel** buttons instead.
- `⌘`-combinations go to the app, not to the shell, when you are in the **Terminal** tab: `⌘K`, `⌘\`, copy and paste work as everywhere.
- The Claunes Assistant shortcut and the icon are hidden while the window shows another Mac.
- Shortcuts that change a session act on the session in view. In a split, that is the focused pane.
- Windows keeps `Ctrl+Tab` as it is; everything else uses `Ctrl` in place of `⌘`.

## Tips

### Work without the mouse

1. `⌘N` to start a session, type the prompt, `Enter`.
2. `⌘N` again for a second session in another folder.
3. `⌘1` to jump to whichever one waits for you first, and answer. `⌘.` stops one that goes the wrong way.

### Ask a question about Claunes from the keyboard

Press `⌘⇧A`, and type for example:

```
Which shortcut splits the window into two panes?
```

The Assistant answers from this guide. Press `⌘⇧A` again later to return to the same chat.
