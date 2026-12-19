# Keyboard shortcuts

The shortcuts of Dozer in one place, for macOS, with the Windows form. A few keys of single screens, such as `⌘S` in the file editor, are explained on the page of that screen.

## What it is

On macOS the main key is `⌘` (Command). On Windows it is `Ctrl`, and Shift and Alt keep their names: `⌘⇧N` becomes `Ctrl+Shift+N` on Windows. `⌘K` is `Ctrl+K`, `⌘⌥←` is `Ctrl+Alt+Left`, and so on. Most shortcuts work from anywhere in the window. Back and forward are Alt+Left and Alt+Right on Windows (and Ctrl+[ and Ctrl+]). In a Terminal tab, Alt+Left and Alt+Right go to the shell.

## How to use it

Sessions and navigation:

| Shortcut | What it does |
|---|---|
| `⌘N` | New session: pick a profile and a folder |
| `⌘⇧N` | New chat: pick an account |
| `⌘K` | Quick switcher: find an open session by title, folder, profile or account |
| Ctrl+R | Find a space and start a session in it (Ctrl+R on Mac too) |
| `⌘1` to `⌘9` | Open the nth entry of **Needs me** |
| `⌘.` | Stop the open session |
| `⌘⇧B` | Open **Agents**; press it again to go back |
| `1` to `6` | Switch tab on the Agents screen (not while typing) |

In the **New session** dialog, Enter starts the session.

On Windows, Ctrl+R no longer reloads the window; Ctrl+Shift+R still does.

Back and forward:

| Shortcut | What it does |
|---|---|
| `⌘[`, `⌘]` | Back and forward to the previous space or screen |
| `⌘←`, `⌘→` | The same, when you are not typing in a text field |
| Mouse back and forward side buttons (Windows) | Back and forward, the same as the keys |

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
| `↑` / `↓` on the first or last line | Step through the messages you sent in this chat; `↓` past the newest brings back what you were typing |
| `/` at the start | Commands, skills and MCP prompts of this session; arrows move, `Enter` or `Tab` inserts, `Esc` closes |
| `Tab` | Put the grey suggestion for your next message in the box |
| `Esc` | Drop the suggestion |
| `⌘⇧A` | Attach files: opens the file picker (several files) |
| `⌘⇧V` | Paste as plain text, without the addresses of links |
| `⌘Enter` | Send from inside a fenced code block (`Enter` adds a line there) |

## Limits

- On some non-US layouts (for example Belgian or French AZERTY) `⌘⇧[`, `⌘⇧]` and `⌘\` need Alt and may not fire. Use `Ctrl+Tab` for tabs and the **Split** button and the panel button (the window icon) instead.
- On a Mac, `⌘`-combinations go to the app, not to the shell, when you are in the **Terminal** tab: `⌘K`, `⌘\`, copy and paste work as everywhere. On Windows only `Ctrl+1` to `Ctrl+9`, `Ctrl+Tab`, `Ctrl+\`, `Ctrl+V`, `Ctrl+C` with a selection and `Ctrl+Shift+N`, `B`, `D`, `[`, `]` and `Tab` go to the app. On both, other Ctrl keys, such as `Ctrl+R`, go to the shell.
- Shortcuts that change a session act on the session in view. In a split, that is the focused pane.
- Windows keeps `Ctrl+Tab` as it is; everything else uses `Ctrl` in place of `⌘` (in the **Terminal** tab see the line above).

## Tips

### Work without the mouse

1. `⌘N` to start a session, type the prompt, `Enter`.
2. `⌘N` again for a second session in another folder.
3. `⌘1` to jump to whichever one waits for you first, and answer. `⌘.` stops one that goes the wrong way.

### Attach files without the mouse

1. Press `⌘⇧A`. Pick the files in the picker.
2. Type what Claude should do with them and press `Enter`:

```
Read the attached files and tell me what they have in common. Then list anything that looks wrong.
```
