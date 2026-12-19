# Dozer

One window for all your Claude Code sessions, across several Claude accounts.

![A chat with the sidebar](docs/images/chat.png)

*A chat with the sidebar: your sessions grouped by project folder, and the sessions that wait for you at the top.*

![The Needs me queue](docs/images/needs-me.png)

*Needs me: two sessions wait for a permission, and one click brings you to the question.*

![Accounts in Settings](docs/images/accounts.png)

*Settings: the accounts, here a Claude account next to a local model account, with the profile that sits on one of them.*

(The pictures show demo data from a scripted fake session, not a real login.)

## Why "Dozer"?

Dozer is one of the crew of the Nebuchadnezzar in The Matrix, the people on the ship who keep watch while the others are jacked in. This app does the same for your Claude sessions: one window, many sessions running, and you keep watch over all of them.

## What it does

- **Sessions and chats**: run Claude Code sessions in your project folders and plain chats with no folder, side by side in tabs or a split view. See [sessions](docs/user/sessions.md), [chats](docs/user/chats.md) and [tabs and panes](docs/user/tabs-and-panes.md).
- **Needs me**: a queue at the top of the sidebar with every session that waits for a permission or an answer. See [Needs me](docs/user/needs-me.md).
- **Several accounts and profiles**: keep every Claude login apart, and make profiles (a named setup on one account) for the way you work. See [accounts](docs/user/accounts.md) and [profiles](docs/user/profiles.md).
- **Spaces**: your project folders in the sidebar, each with its sessions under it. See [spaces](docs/user/spaces.md).
- **Schedules**: run a prompt on a timing, as a new session each time, while Dozer is running. See [schedules](docs/user/schedules.md).
- **Linking sessions**: sessions can read each other, start nested sessions and send each other messages. See [linking sessions](docs/user/linking-sessions.md).
- **A built-in browser**: Claude can open web pages in a browser of its own inside Dozer, and you can use it too. See [the browser](docs/user/browser.md).
- **An archive**: a searchable copy of every session. See [the archive](docs/user/archive.md).
- **Other account types**: run OpenAI Codex sessions on a ChatGPT login, GitHub Copilot sessions on a GitHub login, and Claude Code against your own server. See [Codex](docs/user/codex.md), [Copilot](docs/user/copilot.md) and [local models](docs/user/local-models.md).
- **Usage and limits**: see how much of your plan an account has used, and continue a session on another account when one runs out. See [usage](docs/user/usage.md) and [continuing on another account](docs/user/continue-on-another-account.md).

The whole guide is in [docs/user](docs/user/getting-started.md).

## Requirements

- macOS on Apple Silicon or Intel, or Windows x64.
- A Claude account, or one of the other account types the guide names (ChatGPT, GitHub Copilot, your own server).
- Nothing else for Claude Code: the `claude` command line tool comes with the app, so you do not install it separately.
- `gh`, the GitHub command line tool, installed and logged in (`gh auth login`), for the update check. See [updates](docs/user/updates.md).

## Install

1. Download the zip for your machine from the [Releases page](https://github.com/waldo1001/waldo.Dozer/releases/latest):
   - `waldo.Dozer-X.Y.Z.zip` for a Mac with Apple Silicon,
   - `waldo.Dozer-X.Y.Z-intel.zip` for an Intel Mac,
   - `waldo.Dozer-X.Y.Z-win.zip` for Windows.
2. Check the download against the `.sha256` file next to it on the release page.
3. On a Mac: unzip, and move `Dozer.app` to `/Applications`. The app is signed and notarized.
4. On Windows: unzip anywhere. The app is not signed, so SmartScreen may warn you.
5. Open Dozer and follow [getting started](docs/user/getting-started.md).

## Your data

- Your data stays on your machine, in `~/.dozer` (on Windows `%USERPROFILE%\.dozer`). There is no telemetry.
- Each Claude account logs in with the `claude` command line tool, in its own folder. Dozer never reads or sends your login.
- The only network calls of the app itself are:
  - the update check, which runs your own `gh` against the releases of this repository;
  - the built-in browser, which loads the web pages that a session or you open;
  - Remote access, over your own ssh, when you switch it on;
  - a local model account's own server, at the address you gave it.

Sessions talk to the services of their accounts (for example Claude) as the tools of those services do.

## Status and contributing

A personal project, shared as is, with no support promised. Issues are welcome; open an issue before a pull request, so we can agree on it first.

## How it is built

Dozer is an Electron, React and TypeScript app on the Claude Agent SDK, built slice by slice with Claude. The log of what each slice added is [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md), the slices themselves are described in [docs/slices/README.md](docs/slices/README.md), and the rules behind the choices are in [DECISIONS.md](DECISIONS.md).

## License and trademarks

Dozer is licensed under the MIT License, see [LICENSE](LICENSE). The names and logos are covered by [TRADEMARK.md](TRADEMARK.md).

Dozer is not made, endorsed or supported by Anthropic, OpenAI or GitHub.
