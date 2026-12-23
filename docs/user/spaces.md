# Spaces

A space is a project folder in the sidebar, with its sessions under it.

## What it is

A space is a git repository, or a folder you started a session in from Dozer. The **Spaces** section lists them: open spaces first, then by newest activity. Each shows its name, its live sessions with their badges and, when expanded, a **Done (n)** group.

Temporary clones, `.cache` folders, subfolders of a repo, parents of repos and folders that no longer exist stay out of the sidebar. Their sessions remain in the **Archive**. Starting a session in such a folder makes it a space. Sessions in a Claude worktree (`<repo>/.claude/worktrees/<name>`) show in the Done group of their repo. A folder you gave to an operator is not listed here; it shows under that operator.

## How to use it

1. Press the new session icon in the **Spaces** header, or `⌘N` (`Ctrl+N` on Windows), to start a session in any folder. Press **+** next to a space to start one in that space. The profile pinned for the folder is preselected, else the profile you used last there.
2. Click a space's name to open its workspace: its live sessions as tabs. Click the caret to fold or unfold its **Done (n)** list. Hover a session to see a check mark at its right: click it to mark that session **Done**. A session that is still working cannot be marked done. It moves to the space's **Done (n)** list.
3. Click a Done session to read it read-only, then **Resume** it, or press **Open session** for a Done session that Dozer started. The group shows the newest 50. When there are more, a link **Show all n in Archive** opens the archive for that folder and its worktrees.
4. Press **…** next to a space (or right-click it) for its menu:
   - **Add to favorites** (or **Remove from favorites**): a favorite sits in a **Favorites** group at the top and stays listed when the rest is cut by **Show all (n)**. Fold the group with its caret to keep only the favorites that have an open session.
   - **Copy path**, **Reveal in Finder** and **Open in VS Code**.
   - **Default profile** with **Last used (automatic)** or one profile: the pin that wins over the last used profile.
   - **Hide space**. Hiding deletes nothing. **Hidden spaces** at the bottom brings it back, and starting a session in a hidden folder shows it again.
5. Only spaces with an open session show, plus the one you are looking at. The rest sit under **Show all (n)**, where n is how many are hidden, until **Show fewer** or a restart. Press **Ctrl+R** or click the filter field at the top and type a few letters of a folder name: a list of matching spaces opens. Pick one with the arrow keys and press Enter (or click it) to open **New session** for that space; press Enter again to start. Enter without picking filters the Spaces list instead; Escape closes the list, a second Escape clears the filter.
6. **Chats**, **Scheduled** and **Spaces** each fold away with the caret in their header. Dozer remembers the fold.
7. The arrows at the top-left of the window go back and forward between the spaces and screens you opened, as in a browser. Switching tabs inside a space is not a step. Hold an arrow or right-click it for a list of the last places.

Each space shows its git branch at the right of its tab strip, for example `⎇ main`. Next to it, `● 3` counts files with uncommitted changes and `↑2` counts local commits no remote branch contains. Click that label to open the **Changes** window: every uncommitted change and the 50 newest unpushed commits as highlighted diffs, unified or **Side by side**, with **Open in VS Code** per file. It is read-only and reloads when you focus it or press **Refresh**.

## Limits

- Dozer runs your own `git` for the open space only, read-only, with a 10 second timeout (30 seconds for the file changes of the **Changes** window). A folder that is not a repo shows no branch.
- The **Changes** window cuts binary files, files over 3,000 lines or 1 MB, and more than 500 files, with a note.
- A folder that no longer exists shows `That folder no longer exists` in the menu item.
- Done sessions show with a `history` mark when they were imported or started outside Dozer.

## Tips

### Alternate between two accounts in one folder

1. Press **…** next to the space, open **Default profile** and pick the profile you use most.
2. When you need the other account, press `⌘N`, pick the other profile and press **Start**. Leave **Make this the default for this folder** unticked so the pin stays.

### Keep the sidebar short

Hide spaces you no longer work in with **Hide space**, and add the three you use daily to **Favorites**. The filter field at the top finds any space that is not hidden. A hidden space comes back by itself when you start a session in it.

Paste this to a session to see what changed in the folder, next to the numbers on the branch label:

```
Summarize the uncommitted changes in this folder and tell me which ones belong together.
```
