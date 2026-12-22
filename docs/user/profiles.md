# Profiles

A profile is a named setup on one account: what a session on it can use and how it starts.

## What it is

A profile has a name, a color, an icon, one **Account**, and the setup that every session on it gets: the items shared from your own `~/.claude` folder, the MCP servers you tick, a default model and a default permission mode. Several profiles can sit on one account, for example one with all your skills and one with none.

The six items you can share from `~/.claude` are `skills`, `agents`, `commands`, `CLAUDE.md`, `plugins` and `settings.json`. In a session they show up with the prefix `shared:`, for example `/shared:my-skill`. Nothing is linked into the account folder: Dozer hands the setup to each session when it starts.

## How to use it

1. Open **Settings**, find the **Profiles** card and press **+ New profile**. A profile row shows its icon, name, the label of its account and that account's login badge.
2. Fill in the form:
   - **Name**, **Color** and **Icon** (one emoji or letter).
   - **Account**: pick one. The last entry, **Add account…**, adds an account right there and selects it.
   - **Shared from ~/.claude**: tick the items this profile shares. All six are on for a new profile.
   - **MCP servers**: tick the servers your sessions should have. A **secrets** flag marks a server whose settings hold secrets; the values never reach the window.
   - **Export telemetry**, **Claude in Chrome**, **Built-in browser**, **Dozer tools**, **Default model** and **Default permission mode**.
   - Pick a model family (latest) as the **Default model** to follow new versions; a version marked (fixed) stays on that version.
   - **Dozer tools** (Claude and Local model accounts) gives sessions the nested sessions, the messages between sessions and the Dozer guide. It is on for a Claude profile and off for a profile on a Local model account, which also starts with nothing shared and no MCP servers.
   - **Run without asking in Auto** (Local model accounts only, off by default) lets sessions of this profile in Auto run actions that cannot be safety-checked, without a card. It takes effect at once, also in running sessions.
3. Press **Create profile**. To change a profile later, click its row, press **Edit**, change the form and press **Save**.
4. **Delete profile…** on the profile screen removes the profile. It refuses while sessions of it run.

A profile can be the default of a project folder: in the New session dialog tick **Make this the default for this folder**.

## Limits

- A profile without an account cannot start sessions.
- **Built-in browser** is Standard by default; choose Dark Mode for dark pages or No to turn it off. No takes effect when a session starts. **Claude in Chrome** is off by default and only works in the installed app.
- A profile on a Codex, GitHub Copilot or Local model account hides the settings that do not apply to it.
- A session reads its setup when it starts. Change a profile, then start a new session (or resume one) to see the change.

## Tips

### One account, two profiles

Make a lean profile (nothing shared, no MCP servers) for quick questions and a full one for your daily project work. Both use the same login. Pick the lean one in **New session** when you want Claude without your usual skills.

### Pin a profile to a folder

If you alternate between accounts in one folder, press **…** next to the space in the sidebar, open **Default profile** and pick one. Later **+** on that space starts with that profile already chosen. With `⌘N` (`Ctrl+N` on Windows) the profile is chosen as soon as that folder is the one in the New session dialog. Pick **Last used (automatic)** to let Dozer remember the last one instead.

In the New session dialog the checkbox **Make this the default for this folder** does the same: starting with it ticked pins the profile, starting with it unticked clears a pin that was on the profile you chose.
