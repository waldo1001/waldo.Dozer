# Updates

Claunes finds new versions by itself, downloads them, and installs them when you restart.

## What it is

The installed copy of Claunes checks the GitHub releases of the project with your own `gh` (the GitHub command line tool). The first check runs 60 seconds after the app starts, then every 6 hours. A new version is downloaded, verified and staged. When it is ready, the footer of the sidebar says `Update 0.7.3 ready` (with the real version number) and a **Restart now** button. If you do nothing, it installs at your next quit, without reopening the app.

After an update, a quiet banner at the top of the window reads "Claunes was updated to <version>." with **See what is new** and **Dismiss**. **See what is new** opens the Claunes Assistant and asks what changed. The list of changes per version is the file `CHANGELOG.md` that ships with the app, so you can also ask any session a question like "what is new in Claunes?".

## How to use it

1. Open **Settings** and find the **Updates** card. It shows the version, the switch **Check for updates automatically**, a **Check now** button and a line with the state.
2. Press **Check now** to look right away. While it works the button reads `Checking…`.
3. When the state line says `<version> is ready. It installs when you restart or quit.`, press **Restart now** in the sidebar footer, or just keep working: the update installs at your next quit.
4. If you do not want automatic checks, untick the switch. The state line then says `Automatic checks are off.`

The state line can also read:

- `Up to date · checked 14:32`
- `Downloading <version>…`
- `<version> could not be verified: <why>`: the update is not installed, and the footer says `Update <version> could not be verified`.
- `Could not check: <reason>`
- `gh is not installed. Install it with Homebrew, then run gh auth login.` (on Windows: `winget install GitHub.cli`, then `gh auth login`)

## Limits

- Updates work only for the copy in `/Applications` (on Windows, for the app in a folder that holds only the app). A copy you build yourself shows `Updates only for the copy in /Applications.` and never runs `gh`.
- You need `gh` installed and logged in (`gh auth login`) with access to the repository of Claunes.
- On Windows the app is not signed. Claunes checks the SHA-256 of the downloaded zip and that the version of the app inside is the release's. An update downloads about 417 MB and needs about three times the app size free on the disk while it installs. If the folder may not be written (for example `C:\Program Files`), Windows asks once for administrator permission.
- The banner never shows on a first install or after a downgrade, and not while the window shows another Mac.
- Quitting while sessions work asks first, as always.

## Tips

### Check what you are running

1. Open **Settings**. The header shows `Claunes Agents <version>`.
2. Press **Check now** in the **Updates** card. If a newer version exists, it downloads, and `Update <version> ready` shows in the footer.

### Read what changed after an update

Press **See what is new** in the banner. If you dismissed it, open the Claunes Assistant (the icon in the **Chats** header) and ask:

```
What is new in Claunes since version 0.21.0?
```

Replace the version number with the one you used before. The answer lists the changes per version, newest first.
