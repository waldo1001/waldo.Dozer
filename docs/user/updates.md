# Updates

Dozer finds new versions by itself, downloads them, and installs them when you restart.

## What it is

The installed copy of Dozer checks the GitHub releases of the project with your own `gh` (the GitHub command line tool). The first check runs 60 seconds after the app starts, then every 6 hours. A new version is downloaded, verified and staged. When it is ready, the footer of the sidebar says `Update 0.7.3 ready` (with the real version number) and a **Restart now** button. If you do nothing, it installs at your next quit, without reopening the app. On Windows it also installs the next time Dozer starts, and when you open Dozer again after closing its window while the update is ready; it then reopens by itself.

## How to use it

1. Open **Settings** and find the **Updates** card. It shows the version, the switch **Check for updates automatically**, a **Check now** button and a line with the state.
2. Press **Check now** to look right away. While it works the button reads `Checking…`.
3. When the state line says `<version> is ready. It installs when you restart or quit.`, press **Restart now** in the sidebar footer, or just keep working: the update installs at your next quit. On Windows, closing the window does not quit Dozer: open it again and the update installs, or choose Quit.
   An update is copied beside the running version first and takes its place only when the copy is complete and verified. If the install fails, your current version stays, opens again after Restart now, and Settings > Updates says so; the next check tries again.
   On a Mac, Dozer keeps the version it replaced, one only, in `~/.dozer/updates/previous` (about 1.2 GB). The next update replaces it.
4. If you do not want automatic checks, untick the switch. The automatic checks stop. The state line says `Automatic checks are off.` right away when no check has run since Dozer started, and otherwise after the next start.

The state line can also read:

- `Up to date · checked 14:32`
- `Downloading <version>…`
- `<version> could not be verified: <why>`: the update is not installed, and the footer says `Update <version> could not be verified`.
- `The update to <version> failed. Your current version still works; Check now tries again.`: the footer says `Update <version> failed`.
- `Could not check: <reason>`
- `gh is not installed. Install it with Homebrew, then run gh auth login.` (on Windows: `winget install GitHub.cli`, then `gh auth login`)

## Limits

- Updates work only for the copy in `/Applications` (on Windows, for the app in a folder that holds only the app). A copy you build yourself shows `Updates only for the copy in /Applications.` and never runs `gh`.
- You need `gh` installed and logged in (`gh auth login`) with access to the repository of Dozer.
- On Windows the app is not signed. Dozer checks the SHA-256 of the downloaded zip and that the version of the app inside is the release's. An update downloads about 417 MB and needs about three times the app size free on the disk while it installs. If the folder may not be written (for example `C:\Program Files`), Windows asks once for administrator permission.
- Quitting while sessions work asks first, as always.
- Version 0.31.0 installs Dozer 1.0.0; an older copy cannot find the Dozer release files. On a Mac the update puts Dozer beside the old app in `/Applications` and moves the old app to the Trash once Dozer is in place. If another app named Dozer already sits in `/Applications`, nothing is downloaded and the state line reads `Could not check: Another app named Dozer is in /Applications. Move or remove it, then press Check now.`
- On Windows the update keeps the folder of the app, but the program inside is now `Dozer.exe`. A Start menu entry, a taskbar pin or a desktop shortcut that pointed to the old program stops working after 1.0.0: make a new shortcut to `Dozer.exe`.

## Tips

### Check what you are running

1. Open **Settings**. The header shows `Dozer <version>`.
2. Press **Check now** in the **Updates** card. If a newer version exists, it downloads, and `Update <version> ready` shows in the footer.

### Update on your own schedule

1. Untick **Check for updates automatically** in the **Updates** card when you do not want a new version in the middle of a task.
2. When you are at a good moment to switch, press **Check now**, wait for `Update <version> ready`, and press **Restart now** in the footer.

### Go back to the previous version (Mac)

When the footer shows `Update <version> ready`, quitting Dozer installs that version, and the version you wanted to go back to is replaced.

1. Untick **Check for updates automatically** in the **Updates** card.
2. Quit Dozer.
3. In Finder, choose **Go > Go to Folder** and enter `~/.dozer/updates/previous`.
4. Move the current Dozer out of `/Applications`.
5. Move `Dozer.app.previous` to `/Applications` and rename it to `Dozer.app`.

Your data stays as the newer version left it, so go back only when the new version does not work for you.

### Free the space of old versions (Mac)

Older versions of Dozer left two copies of the app in the Trash at each update. Open the Trash, search for Dozer and for the name the app had before version 1.0.0 (see [Getting started](getting-started.md)), also look for folders named after a version such as 1.3.2, select them and choose **Delete Immediately**. Dozer cannot do this for you: macOS does not let it look in the Trash.
