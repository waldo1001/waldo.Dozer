# Remote hosts

Remote hosts let one Mac running Dozer show and drive the sessions of another Mac running Dozer.

## What it is

You may have a Mac that runs your sessions all day (a Mac mini, say) and a laptop you carry around. With Remote access on, the first Mac (the **host**) lets your other Macs attach to it. On the laptop you then see the host's sessions, spaces, accounts and schedules in your own window, read them, send messages, answer cards and stop them.

The connection goes through your own `ssh`. Dozer reads no key and no file of `~/.ssh`. The host listens on a private socket in its own Dozer folder, never on a network port. Sessions, schedules and shells keep running on the host whether a window is connected or not.

A Mac can be a host. A Mac or a Windows PC can attach to a host; on a PC the texts say `This PC` instead of `This Mac`. A Windows PC cannot be a host. Log in the accounts on the host itself: logins live under the host's own user.

## How to use it

1. **On the host:** open **Settings**, find the **Remote access** card and tick **Let my other computers attach to this Mac**. The card shows `Attach from another computer with the target <user>@<name>` and how many are attached.
2. **On the other Mac:** open **Settings**, find the **Remote hosts** card and add the host: a name and an ssh target such as `me@macmini`. You can add up to 8.
3. At the top of the sidebar a row reads `This Mac`, `Connecting to <name>…`, `On <name>` or `Reconnecting to <name>…`. Click it for a menu with **This Mac**, one item per host and **Manage hosts…**. Choose a host to attach; choose **This Mac** to come back.
4. While attached, the window shows the host's sessions, spaces, accounts and schedules. Calls run on the host; your own settings, updates and quit dialog stay local.
5. Without attaching, the sidebar has a **Remote** section under **Scheduled** when a host exists. It lists the host's open sessions (those that need you first). Click a row to open that session inline, with a badge `● <name>` next to its title. Open sessions of a host that match one of your spaces by repository or folder name appear inside that space, labelled with the Mac. A nested session shows under its parent with a ↳; when the parent is Done or not in the list, it shows as a normal row. Conversations of the host's operators show under the operator in the **Operators** section, not here.
6. In the **…** menu of a space, **New session on <Mac>…** starts a session on another Mac in the folder that matches.
7. **From a Windows PC:** Dozer uses `%SystemRoot%\System32\OpenSSH\ssh.exe` and no other ssh, with your own key login. Set it up once in PowerShell: turn on OpenSSH Client (Settings, System, Optional features); start the agent in an administrator PowerShell with `Get-Service ssh-agent | Set-Service -StartupType Automatic; Start-Service ssh-agent`; run `ssh-keygen -t ed25519`, then `ssh-add`; put the public key on the Mac in `~/.ssh/authorized_keys`; run `ssh <target>` once, answer `yes` to the host key, and check that it logs in without a password. Then add the host in **Remote hosts**.
8. In the New session dialog while attached, **Browse…** lists the folders of the host's disk, and **Choose this folder** fills the field.
9. Sessions can talk across the connection: a session on one computer can list, message, read and start sessions on the other, both ways, and **Let sessions on my other computers reach sessions here** at the bottom of the **Remote hosts** card says whether the other side may. See **Sessions on another computer** on the page on Linking sessions.
10. The operators of your hosts show in the **Operators** section, tagged with the Mac's name, so you can open their conversations and start new ones without attaching. Attached, the **Operators** section is the host's own. See the page on Operators, under Operators on another Mac.

## Limits

- Both Macs must run the same version of Dozer. A refusal reads `This Mac runs Dozer <mine>, <name> runs <theirs>. Update both to the same version.`
- A notice about a message you sent, waiting for a computer that is away, is lost when Dozer quits on the computer that keeps it.
- A host accepts at most 4 attached computers: `<name> already has 4 computers attached.`
- Things that only work on this Mac answer `Not available on <name>.` and are greyed out: opening in Finder or VS Code, the built-in browser, and logging in or out. On a host, log in on the host itself (`Log in on <name> itself.`).
- Attaching asks first if switching would drop text you are writing.
- A lost connection (for example a closed laptop) does not detach you: the row reads `Reconnecting to <name>…`, and the window catches up when it is back. The window retries after 1, 2, 5, 10 and 30 seconds, then every 30 seconds, and at once when the Mac wakes. Drafts survive.
- A host that does not listen reads `<name> does not accept other computers. Turn on Remote access in its Settings.`; anything else is `Could not reach <name>.`

## Tips

### Watch the Mac mini from the couch

1. Add the Mac mini once in **Remote hosts**.
2. Leave the window on **This Mac**, and look at the **Remote** section: a session that starts needing you on the Mac mini notifies as `<title> on <name> needs you`.
3. Click that notification. The session opens inline, and you can answer its card right there:

```
Yes, go on. Run the full test suite once more and tell me the result.
```

### Start a long job on the host

1. Press **…** next to a space and choose **New session on <Mac>…**.
2. Pick the profile and Start. Paste:

```
Run the whole migration on the staging database step by step, and stop for me before the last step.
```

Close your laptop. The session keeps working on the host, and you get a notice when it needs you.
