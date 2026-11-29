---
slice: 122
title: Remote hosts
parts: 122a, 122b, 122c, 122d, 122e, 122f
depends:
notWith:
owns.122a: scripts/probe-remote-transport.mjs, scripts/probe-remote-common.ts, scripts/probe-claude-cloud.ts, scripts/probe-remote-control.ts, scripts/probe-codex-cloud.ts, scripts/probe-copilot-cloud.ts, tests/probeRemote.test.ts
edits.122a: docs/SDK-FACTS.md, docs/CODEX-FACTS.md, docs/COPILOT-FACTS.md, docs/slices/STATUS.md
owns.122b: src/main/ipc/router.ts, tests/ipcRouter.test.ts, tests/ipcRouterEvents.test.ts
edits.122b: src/main/ipc/registry.ts, src/main/ipc/panel.ts, src/main/ipc/browser.ts, src/main/ipc/files.ts, docs/slices/STATUS.md
owns.122c: src/shared/remote.ts, src/shared/remoteClasses.ts, src/main/remote/frames.ts, src/main/remote/host.ts, src/main/remote/hostInstance.ts, src/main/ipc/remote.ts, src/renderer/src/remote/RemoteAccessCard.tsx, src/renderer/src/remote/accessModel.ts, tests/remoteFrames.test.ts, tests/remoteHost.test.ts, tests/remoteHostSocket.test.ts, tests/remoteClasses.test.ts, tests/remoteClassesComplete.test.ts, tests/remoteAccessCard.test.ts, tests/remoteSettings.test.ts
edits.122c: src/shared/contracts.ts, src/shared/ipc.ts, src/main/ipc/index.ts, src/main/appSettings/store.ts, src/main/appSettings/validate.ts, src/main/ipc/settings.ts, src/main/index.ts, src/main/platform/paths.ts, src/renderer/src/shell/SettingsScreen.tsx, CLAUDE.md, README.md, docs/slices/STATUS.md
owns.122d: src/main/remote/client.ts, src/main/remote/ssh.ts, src/main/remote/hosts.ts, src/main/remote/clientInstance.ts, scripts/fake-ssh.sh, src/renderer/src/remote/RemoteHostsCard.tsx, src/renderer/src/remote/HostSwitch.tsx, src/renderer/src/remote/remoteModel.ts, src/renderer/src/remote/useRemote.ts, src/renderer/src/remote/remote.css, tests/remoteClient.test.ts, tests/remoteSsh.test.ts, tests/remoteHosts.test.ts, tests/remoteRoundTrip.test.ts, tests/remoteForwarder.test.ts, tests/remoteModel.test.ts, tests/remoteSwitchView.test.ts, tests/remoteSwitchPark.test.ts
edits.122d: src/shared/contracts.ts, src/shared/remote.ts, src/shared/remoteClasses.ts, src/main/ipc/remote.ts, src/main/index.ts, src/main/platform/paths.ts, src/renderer/src/chat/drafts.ts, src/renderer/src/shell/SettingsScreen.tsx, src/renderer/src/shell/Layout.tsx, README.md, docs/slices/STATUS.md
owns.122e: src/main/remote/variants.ts, src/main/remote/listFolders.ts, src/main/remote/pickByValue.ts, src/renderer/src/remote/RemoteFolderPicker.tsx, src/renderer/src/remote/folderPickerModel.ts, tests/remoteVariants.test.ts, tests/remoteListFolders.test.ts, tests/remotePickByValue.test.ts, tests/remoteFolderPicker.test.ts, tests/remoteOffButtons.test.ts
edits.122e: src/shared/contracts.ts, src/shared/remoteClasses.ts, src/main/ipc/sessions.ts, src/main/remote/clientInstance.ts, src/main/files/service.ts, src/renderer/src/remote/remoteModel.ts, src/renderer/src/overview/NewSessionDialog.tsx, src/renderer/src/chat/useAttachments.ts, src/renderer/src/panel/files/FilesTab.tsx, src/renderer/src/panel/overview/OverviewTab.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/FolderActionItem.tsx, src/renderer/src/diff/DiffApp.tsx, src/renderer/src/chat/codex/pictureView.ts, src/renderer/src/accounts/AccountScreen.tsx, src/renderer/src/accounts/LoginSheet.tsx, src/renderer/src/accounts/CodexLoginSheet.tsx, src/renderer/src/accounts/CopilotLoginSheet.tsx, src/renderer/src/browser/BrowserTab.tsx, README.md, docs/slices/STATUS.md
owns.122f: src/main/remote/reconnect.ts, src/main/remote/remoteNotices.ts, tests/remoteReconnect.test.ts, tests/remoteNotices.test.ts, tests/remoteCatchUp.test.ts, tests/remoteStartAttached.test.ts
edits.122f: src/main/remote/client.ts, src/main/remote/clientInstance.ts, src/main/remote/hostInstance.ts, src/main/overview/runtime.ts, src/renderer/src/chat/useSessionEvents.ts, src/renderer/src/remote/remoteModel.ts, src/renderer/src/remote/HostSwitch.tsx, README.md, docs/slices/STATUS.md
---

# Slice 122: Remote hosts

`queued`. Depends on: nothing open (builds on 06, 08, 24, 29, 32, 46, 50, 57, 88, 112, all done). Decisions: 8, 22, 23, 24, 62, 65, 79,
80, 84, 104, 116, 120, 136, 345-357, 406, 444-446, 1007; P1-P25 below are decisions 1417-1441. Owns: see the frontmatter. Six parts, strictly in order (P25).

## Goal

waldo closes the laptop and his sessions keep working. The same Claunes app runs on an always-on Mac (the Mac mini `waldomacmini1`) and,
with a switch in its Settings, lets his other Macs attach. The laptop's Claunes attaches through waldo's own `ssh`: its window then
shows the host's sessions, spaces, accounts and schedules instead of its own. Closing the lid only drops the connection; the host goes
on, and the laptop catches up when it reopens. This works for every repo and every tool, including the iFacto Azure DevOps repos with
local MCP servers, because the whole main process runs on the host.

The principle: **nothing takes over at lid close.** A running turn cannot move between machines. Work that must survive a closed lid is
started on the host.

Part 122a also lands the probe scripts for the providers' own cloud (Claude, Codex, Copilot), which waldo runs with his logged-in test
accounts. The cloud **features** are a follow-up spec written from the probe results (P12).

Out of scope, by name: provider cloud features (follow-up spec, row in `99-after-mvp.md`); moving a running session to another Mac;
syncing repos, logins or `~/.claunes` between Macs; copying a login (decision 62); local and host sessions mixed in one sidebar (P5); a
host without the app or without Electron (P6); Windows as host or client (P23: on Windows nothing of this slice shows or runs); logging
in to a host account from the client (P9); the host's built-in browser shown on the client (P10); a "clone on host" action (P18);
updating the host from the client (P8); VS Code Remote; Claude's Remote Control as a feature (probed only).

## Verified against the code (2026-11-29, commit 591e951)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| Every session is a child of the Electron main process, behind the `SdkClient` seam | `src/main/sessions/sdkClient.ts:42-48`; `SessionManager.launch` in `src/main/sessions/manager.ts` | Host mode moves the main process. `manager.ts` is not edited by this slice. |
| Keep-awake does not survive a closed lid | `docs/slices/46-keep-mac-awake.md:17`, decision 347 | The laptop cannot run the long work. |
| The preload exposes exactly `invoke(channel, ...args)` and `on(event, handler)` and is frozen | `src/preload/index.ts:8-21`, `src/shared/ipc.ts:20-23` | Forwarding happens in the client's main process. Preload and `createApi` stay untouched. |
| `registerGroup` discards the Electron event and passes plain arguments | `src/main/ipc/registry.ts:12-16` | A second caller (the host socket) can run the same handlers. |
| Three files call `ipcMain.handle` directly | `src/main/ipc/panel.ts:27`, `src/main/ipc/browser.ts:60`, `src/main/ipc/files.ts:40` (`grep -rn "ipcMain\.\(handle\|on\)(" src/main`) | 122b moves them to `registerMethod`. |
| `emitEvent(windows, event, payload)` is the only sender of events; 11 modules call it, some with one window (`() => [window]`) | `src/main/ipc/registry.ts:19-23`; `grep -rln "emitEvent(" src/main`; `src/main/overview/runtime.ts` (`show`, `showDialog`) | One change in `emitEvent` reaches every event; no call site changes. |
| The API has 16 groups; `ClaunesEvents` has 23 events | `src/shared/ipc.ts:4`, `src/shared/contracts.ts:707` and `:971` | `remote` becomes group 17. Every method and event gets a class (B4). |
| Native dialogs and Finder calls sit in the IPC layer | `src/main/ipc/sessions.ts` (`pickFolder`, `pickFiles`, `savePicture`, `revealPicture`), `src/main/ipc/archive.ts:32-40` (`saveExport`) | These get a class other than `forwarded`. |
| A picked file travels as a path that must be in main's grant list; a dropped file travels as a data URL of at most 5 MB | `src/main/sessions/pickFiles.ts:11-22`, `src/shared/contracts.ts:397-418`, `src/renderer/src/chat/attachmentState.ts:11`, `src/main/sessions/validate.ts:7` | A path picked on the laptop means nothing on the host. While attached, picked files go by value through the existing drop route (`addFiles`, `src/renderer/src/chat/useAttachments.ts:50-70`). |
| `git.openDiffWindow` accepts only a path of the local Spaces list | `src/main/ipc/git.ts:41-58` | While attached it needs a variant that asks the host for the space. |
| The diff window and the main window load the same renderer with the same preload | `src/main/git/diffWindow.ts:34-35`, `:69` | Calls from a diff window go through the same router and are forwarded too. |
| The renderer reaches main only through `window.claunesBridge` | `src/renderer/src/lib/api.ts:13`; no `ipcRenderer`, `fetch(`, `WebSocket` in `src/renderer` | No second channel to redirect. |
| Drafts are renderer memory only and `DraftStore` has no "any text" question | `src/renderer/src/chat/drafts.ts:10-40`, `:124` (`draftStore`) | 122d adds `hasText()`. A window reload loses drafts. |
| Notifications and the dock badge come from `startOverview`, which keeps `known` and calls `planNotification(previous, next, viewedId, prefs)` | `src/main/overview/runtime.ts:50-70`, `src/main/overview/dockBadge.ts`, `src/main/overview/viewed.ts` | 122f adds a gate and a second map for the host's sessions there. |
| `useSpaces` and `OverviewProvider` refresh on `session:summary` | `src/renderer/src/spaces/useSpaces.ts:55`, `src/renderer/src/overview/OverviewProvider.tsx:108` | Catch-up sends one `session:summary` per session; lists refresh without a reload. |
| `watchSessionEvents` takes one snapshot and then folds live events | `src/renderer/src/chat/useSessionEvents.ts:14-30` | 122f makes it take the snapshot again after a reconnect. |
| Settings cards read `settings.get()` and follow `settings:changed`; the order ends `UsageMeterCard`, `KeepAwakeCard`, `UpdatesCard` | `src/renderer/src/shell/SettingsScreen.tsx:20-57`, `:135-137` | The two new cards follow that pattern and go after `KeepAwakeCard`. |
| The sidebar column is built in `Layout`: drag strip, test-copy banner, `Sidebar` | `src/renderer/src/shell/Layout.tsx:55-66` | `HostSwitch` goes between the banner and `Sidebar`. |
| App settings: defaults in one constant, read key by key, validated key by key, applied in `settings.update` | `src/main/appSettings/store.ts:10`, `:45-60`; `src/main/appSettings/validate.ts`; `src/main/ipc/settings.ts` | `remoteHost` follows that pattern. |
| One instance per data dir; the lock is keyed on userData | `src/main/index.ts:100` (decision 84) | Host and client test copies on one Mac use two `--user-data-dir` folders (`scripts/smoke.sh` derives it from `CLAUNES_HOME`). |
| Closing the window keeps the app running; a quit interrupts every session; quit steps run on `quit.steps` `will-quit` | `src/main/index.ts:261`, `:127-135`; `src/main/quit/sequence.ts:19` | A host serves with its window closed. Host and client stop in the quit steps, before `closeDb()`. |
| `<CLAUNES_HOME>/run/` is swept at start and quit | `src/main/index.ts:120`, `:134` | The socket lives in `<CLAUNES_HOME>/remote/`, never under `run/`. |
| The app opens no server, socket or port | `grep -rn "\.listen(" src/main` finds nothing | The host socket is the first. `CLAUDE.md` gets a third written exception (P4). |
| A test copy is `CLAUNES_TEST_COPY=1` or `CLAUNES_FAKE_SDK=1` | `src/shared/testCopy.ts:10-12` | `isTestCopy(process.env)` decides P14. |
| The file panel's locked places (decision 136) are built by `refusedRoots()` inside the files service | `src/main/files/service.ts:139`, `src/main/files/boundary.ts:65` (`isRefused`) | 122e exports that list for `listFolders`. |
| Renderer tests run in the `node` environment: pure model tests and tests that read a component's source text | `vitest.config.mts:18`, `tests/settingsAccountsCards.test.ts:5-30` | Every new component gets a pure model file; view tests assert on source text. |
| Probes share `checkFixtureRoot` and `defaultWhere` to refuse real homes | `scripts/probe-panel-common.ts`, `scripts/probe-codex-common.ts:1-17` | `scripts/probe-remote-common.ts` reuses them. |
| The Mac mini runs as `waldo` in a logged-in GUI session; CI jobs can read `/Users/waldo` there | `docs/ci-runner.md:13-38`, decisions 444-446 | The app can run there today. P7 accepts the logins beside CI. |
| The Windows port landed (slices 113-119 done) | `docs/slices/STATUS.md` rows 113-119 | The app also runs on `win32`; this slice must switch itself off there (P23). |

Not in `docs/SDK-FACTS.md` and not run (probes of 122a, step 1): that `ssh -T <target> 'exec nc -U <socket>'` carries the frames
unchanged; everything about `claude --cloud`, `--teleport`, Remote Control, Codex cloud and Copilot cloud.

## Behaviour

Shared rules: everything in this slice exists only when `process.platform === 'darwin'` (`remoteSupported()` in
`src/main/remote/hostInstance.ts`). On another platform the host never listens, `remote.*` answers `supported: false`, attach rejects
`Remote hosts need a Mac.`, and the renderer shows neither card nor the switch. `<name>` below is the host's name as the user typed it.

### B0. Probes (122a)

Scripts only; each prints one JSON line `{"probe","ok","facts"}` and never a secret, a token, an account address in full or a prompt.
`scripts/probe-remote-common.ts` holds `report(result)`, `remoteWhere()` (`defaultWhere()` of `scripts/probe-panel-common.ts` plus
`~/.codex` and `~/.copilot`) and `checkRemoteScratch(path)` (`checkFixtureRoot`): a probe given a real home exits 2 with
`probe: refuses a real home`. No probe runs `claude auth status`, a login or a logout. Run them the way the header of
`scripts/probe-codex.ts` states for that probe.

| Probe | Script | Modes |
|---|---|---|
| T1 transport | `scripts/probe-remote-transport.mjs` | `--local`: starts a unix socket echo server in a `mkdtemp` folder, pipes 1 MiB holding every byte value 4096 times through `nc -U <socket>`, compares, then 1000 frames of 200 bytes and reports the median round trip in ms. `--hello <socket> <appVersion> <testCopy 0 or 1>`: sends one `hello` frame (B2.4) and prints the reply frame. `PROBE_SSH_TARGET=<target>` (waldo, M1): repeats the `--local` run through `ssh -T -o BatchMode=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -- <target> 'exec nc -U "<remote socket>"'` against an echo server it starts over ssh in the remote `mktemp -d`, and records exit code and last stderr line for an unknown host name and for a socket path that does not exist. |
| A1 Claude cloud | `scripts/probe-claude-cloud.ts` | Default (no login): runs the bundled `claude --help` with `CLAUDE_CONFIG_DIR` in scratch and records which of `--cloud`, `--remote`, `--teleport`, `--remote-control` the text names. `--live` (waldo, M2; `PROBE_CONFIG_DIR` = the config dir of a `Test-*` account under a scratch `CLAUNES_HOME`, `PROBE_REPO` = a scratch clone of a GitHub repo): runs `claude --cloud` with the prompt `Reply with the word ok.` on stdin, then once more as an argument, env from `buildSessionEnv()`; records per run the exit code, the count of stdout lines, whether a `claude.ai` URL appears (host only), and the length of any session id. With an id: `claude --teleport <id>` and whether a new `.jsonl` appears under `<config>/projects/`. |
| A2 Remote Control | `scripts/probe-remote-control.ts` | `--live` only (M2): one SDK `query()` through `sessionSetupOptions` with the run-file setting `remoteControlAtStartup: true`, prompt `Reply with the word ok.`; records the `subtype` of every system message and the names (never values) of init fields that contain `remote` or `bridge`. |
| C1 Codex | `scripts/probe-codex-cloud.ts` | Default (no login): `codex --help`, `codex cloud --help`, `codex app-server --help` with a scratch `CODEX_HOME`; records exit codes and the option lines that contain `cloud`, `listen` or `remote`. |
| G1 Copilot | `scripts/probe-copilot-cloud.ts` | Default (no login): prints the declaration text of `cloud` in `SessionConfig` and of `isRemote` in `SessionMetadata` from the pinned Copilot SDK typings. `--live` (M4, scratch `COPILOT_HOME` of a `Test-*` account): one session with `cloud` set as the typing allows, arguments of decision 723 unchanged; records the event type names and `isRemote`. |

The coder runs every default mode and T1 `--local`, and appends what they print to a new section "Remote hosts (slice 122)" in
`docs/SDK-FACTS.md` (T1, A1), `docs/CODEX-FACTS.md` (C1) and `docs/COPILOT-FACTS.md` (G1). The `--live` and `PROBE_SSH_TARGET` modes
are waldo's (M1-M4); the part lands without them (P19).

### B1. Transport seam (122b)

No behaviour change: after this part the app does exactly what it does today.

1. `src/main/ipc/router.ts` holds the one table of handlers. `dispatch(channel, args)` runs the local handler; it rejects
   `Not an API channel: <channel>` when `isApiChannel` is false and `No handler for <channel>` when none is registered. `register`
   throws `Handler registered twice: <channel>` on a second registration.
2. `fromWindow(channel, args)` is what a window's call runs: the forwarder set with `setForwarder` when there is one, else `dispatch`.
   A forwarder returns a promise to take the call, or `undefined` to leave it to `dispatch`.
3. `registerGroup` (`registry.ts`) registers each method in the router and one `ipcMain.handle(channel, (_e, ...args) =>
   apiRouter.fromWindow(channel, args))`. `registerMethod(group, method, handler)` does the same for one method; `ipc/panel.ts:27`,
   `ipc/browser.ts:60` and `ipc/files.ts:40` use it.
4. `emitEvent` keeps its signature. It first calls every sink of `addEventSink` with `(event, payload)`; a sink that throws is logged
   (`warn`, scope `ipc`, `event sink failed`) and the others still run. Then it sends to the given windows unless the gate set with
   `setWindowGate` returns `false` for that event. Without a gate every event is sent, as today.
5. `sendToWindows(event, payload)` sends to every open window directly: no sinks, no gate. It is for events that arrive from a host.

### B2. Host mode (122c)

1. **Setting.** `AppSettings.remoteHost`, default `false` (P6). `parseSettingsChanges` accepts it (`remoteHost must be true or false`);
   `settings.update` calls `setRemoteHostEnabled(next.remoteHost)` when it changed.
2. **When it serves.** A normal copy serves when `remoteHost` is `true`. A test copy (`isTestCopy`) serves only when
   `CLAUNES_REMOTE_HOST=1` is in its environment, whatever the setting; a normal copy ignores that variable (P14). `startRemoteHost()`
   is called in `src/main/index.ts` right after `startSchedules()`; `stopRemoteHost()` runs in the `will-quit` steps before `closeDb()`.
3. **Socket.** `paths.remoteDir()` = `<CLAUNES_HOME>/remote`, `paths.remoteSocket()` = `<CLAUNES_HOME>/remote/host.sock`. The folder is
   made and `chmod` `0700`; the server listens; the socket is `chmod` `0600`; both modes are read back. A wrong mode stops serving with
   the error `The socket could not be made private.` A socket path longer than 103 bytes: `The path of the socket is too long.` An
   existing socket file is removed only after a connect to it failed with `ECONNREFUSED` or `ENOENT`; a connect that succeeds means
   another copy serves: `Another copy already serves on this folder.` No TCP port, ever.
4. **Hello.** Frames are one JSON object per line (`\n`, UTF-8), at most `MAX_FRAME_BYTES` (32 MiB); a longer line or an unknown `t`
   closes the connection. The client's first frame must be `hello`; anything else closes the connection. The host answers, in this order:
   - `refused`, `test copy` when `hello.testCopy` differs from its own;
   - `refused`, `versions differ` when `hello.protocol !== REMOTE_PROTOCOL` or `hello.appVersion !== app.getVersion()` (P8);
   - `refused`, `too many clients` when 4 clients are attached (P13);
   - else its own `hello` (`name` = `os.hostname()` without a trailing `.local`).
   After a `refused` it closes.
5. **Calls.** An `invoke` runs `apiRouter.dispatch(channel, args)` (never `fromWindow`) and answers `result`; a thrown error answers
   `ok: false` with its `message`. A channel whose class (B4) is not `forwarded` answers `ok: false`, `Not available from another Mac.`
   without running anything: a client can never quit the host, restart it, open its dialogs or change its settings.
6. **Events.** The host adds one sink (`addEventSink`): every event of class `forwarded` goes to every attached client as an `event`
   frame. A client whose unsent bytes pass 64 MiB gets `bye`, `slow client`, and is closed.
7. **Alive.** A `ping` is answered with a `ping`. A client that sent nothing for 45 s is closed.
8. **Clients.** At most 4, all with full rights. A client that goes away changes nothing on the host: sessions, schedules and shells go
   on, with or without a client and with or without a window (P11). Permission cards wait. Decision 22 still holds for a restart of the
   host: sessions become interrupted and nothing resumes by itself.
9. **Quit.** `stopRemoteHost()` sends `bye`, `host quit` to every client, closes them and removes the socket file.
10. **The card** `Remote access` (`RemoteAccessCard`, after `KeepAwakeCard`, only when `serving.supported`): text `Lets your other Macs
    attach to this Mac through your own ssh and work with its sessions. Sessions here keep running when the other Mac sleeps. Needs
    Remote Login (System Settings, Sharing) on this Mac.`; the switch `Let my other Macs attach to this Mac`; when listening the lines
    `Attach from another Mac with the target <user>@<name>` and `<n> attached` (`No Mac attached` for 0); an error as `Remote access is
    off: <error>`. In a test copy the switch is disabled with `A test copy serves only when started for it.` It follows `remote:serving`.
11. **Texts.** `CLAUDE.md`, after the second exception of the network rule: `A third exception (slice 122): with Remote access on, the
    app listens on a unix socket in its own data folder (<CLAUNES_HOME>/remote/host.sock, 0600, never a TCP port), and a client reaches
    a host only through the user's own ssh, never reading a key; tests, probes and smokes use scripts/fake-ssh.sh and a socket in
    scratch, and a test copy and a real copy never attach to each other.` `README.md` gets a section "Remote hosts" that 122c starts and
    122d to 122f extend; it states that host logins live under the host's macOS user and that on `waldomacmini1` CI jobs of this repo
    run as that user (P7).

### B3. Client mode (122d)

1. **Hosts file.** `paths.remoteHostsFile()` = `<CLAUNES_HOME>/remote-hosts.json`, mode `0600`, written atomically:
   `{ "version": 1, "hosts": [{ "id", "name", "target" }], "attachedId": null }`. An unreadable file reads as empty. `name`: trimmed, 1
   to 40 characters, unique without regard to case. `target`: trimmed, must match `^[A-Za-z0-9][A-Za-z0-9._@-]{0,252}$`. At most 8.
   Errors, in this order: `Enter a name.`, `A host with this name exists.`, `Enter the ssh target, like waldo@macmini.`,
   `That is not an ssh target.`, `No more than 8 hosts.` `id` is `randomUUID()`.
2. **The card** `Remote hosts` (`RemoteHostsCard`, after `RemoteAccessCard`, only when supported): text `Macs that run Claunes with
   Remote access on. Attaching shows that Mac's sessions in this window; this Mac's own sessions keep running.`; a row per host (name,
   target, `Remove`); `+ Add host` opens two fields `Name` and `ssh target` with `Add` and `Cancel`; `No hosts yet.` when empty.
   Removing the host the window shows detaches first (rule 6).
3. **The ssh child.** `sshArgs(target)` is exactly `['-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o',
   'ServerAliveCountMax=3', '--', target, 'exec nc -U "$HOME/.claunes/remote/host.sock"']`; the remote command is the one constant
   `REMOTE_COMMAND`. A target that fails the pattern throws `That is not an ssh target.` The binary is `ssh`, resolved on the
   login-shell `PATH` (`loginShellPathNow()`); `sshEnv` passes only `HOME`, `USER`, `PATH`, `SSH_AUTH_SOCK` and `LANG`. Claunes reads no
   key, no `~/.ssh` file and no `known_hosts` (decision 136); no secret is in the arguments (decision 80). In a test copy the binary is
   `CLAUNES_REMOTE_SSH`, and without it attach fails with `A test copy attaches only through a fake ssh.`; a normal copy ignores the
   variable (P14).
4. **States** (`RemoteStatus.state`), with `showsHost` telling what the window shows:

   | State | Meaning | `showsHost` |
   |---|---|---|
   | `detached` | this Mac | false |
   | `connecting` | `attach` runs; the window still shows this Mac | false |
   | `failed` | the last `attach` failed; `error` and `detail` say why | false |
   | `attached` | the window shows the host | true |
   | `reconnecting` | the connection was lost; from 122f on (rule 9) | true |

5. **Attach.** `remote.attach(id)`: state `connecting`; spawn; send `hello`; wait at most 15 s for the answer. Outcomes, `detail` being
   the last stderr line of ssh cut to 300 characters:
   - host `hello` → `attached`, `attachedId` saved, the switch of rule 7;
   - `refused`, `versions differ` → `failed`, `This Mac runs Claunes <mine>, <name> runs <theirs>. Update both to the same version.`
   - `refused`, `too many clients` → `failed`, `<name> already has 4 Macs attached.`
   - `refused`, `test copy` → `failed`, `<name> is a test copy.` in a normal copy, `<name> is not a test copy.` in a test copy;
   - spawn error `ENOENT` → `failed`, `ssh was not found on this Mac.`
   - the child ends first and stderr contains `No such file or directory` or `Connection refused` after the login → `failed`,
     `<name> does not accept other Macs. Turn on Remote access in its Settings.`
   - anything else, and the timeout → `failed`, `Could not reach <name>.`
   A second `attach` while `connecting` rejects `Already connecting.` `attach` while `attached` to another host detaches first, without
   the reload of rule 7, then attaches.
6. **Detach.** `remote.detach()`: the child gets SIGTERM and SIGKILL after 3 s, `attachedId` is cleared, state `detached`, the switch
   of rule 7 when `showsHost` was true. From `failed` it only clears the error.
7. **The switch of views.** Whenever `showsHost` changes: every window except the main window is closed, then the main window reloads
   (`webContents.reload()`). Its title is `Claunes Agents: <name>` while `showsHost` (a test copy: its test title, then `: <name>`).
8. **Forwarding** (the forwarder of B1.2, set once by `startRemoteClient()`): while `showsHost` is false it returns `undefined`. While
   true, by class (B4): `local` → `undefined`; `off` → rejects `Not available on <name>.`; `variant` → rejects the same until 122e adds
   the variant; `forwarded` → the client's `invoke` when `attached`, else rejects `Not connected to <name>.` The window gate of B1.4
   returns `event class is 'local'` while `showsHost`, so the laptop's own session events do not reach a window that shows the host;
   events from the host arrive through `sendToWindows`. The laptop's own sessions, schedules and keep-awake keep running unseen.
9. **A lost connection** (the child ends, or no frame for 45 s; the client pings every 15 s): in this part the client detaches (rule 6)
   and the state becomes `failed` with `The connection to <name> was lost.` Every pending call rejects with that text. 122f replaces
   this rule.
10. **HostSwitch** (`Layout.tsx`, between the test-copy banner and `<Sidebar>`; shown when supported and there is a host or the state is
    not `detached`). The row reads `This Mac`, `Connecting to <name>…`, `On <name>` or `Reconnecting to <name>…`; `failed` shows
    `This Mac` with the error on a second line. A click opens a menu: `This Mac`, one item per host (the shown one checked), a
    separator, `Manage hosts…` (opens Settings). Choosing an item calls `attach` or `detach`. When `draftStore.hasText()` is true the
    menu first shows `Switch to <name>? The text you are writing is lost.` (`Switch to this Mac? …` for This Mac) with `Switch` and
    `Cancel` (P17). `On <name>` uses the accent colour.
11. **Quit.** `stopRemoteClient()` in the `will-quit` steps before `closeDb()`: the child gets SIGTERM, SIGKILL after 3 s; `attachedId`
    stays. The quit guard counts only this Mac's own sessions.

### B4. Classes (122c makes the table, 122d and 122e add their methods)

`src/shared/remoteClasses.ts`: `classOf(channel)` and `eventClassOf(event)`. Everything not listed is `forwarded`. `classOf` throws
`No remote class for <channel>` for a channel that is not a method of `ClaunesApi`, and `tests/remoteClassesComplete.test.ts` lists
every method and event from `contracts.ts`, so a later slice must add its method to `FORWARDED`, or to one of the other lists, on purpose.

| Class | Where it runs while the window shows a host | Channels |
|---|---|---|
| `local` | this Mac | `remote:*`, `settings:*`, `updates:*`, `sessions:confirmQuit`, `sessions:cancelQuit`, `sessions:setViewed`, `sessions:setVisible`, `sessions:pickFilesByValue` (122e) |
| `off` | nowhere: rejects `Not available on <name>.` | `files:open`, `files:reveal`, `files:openInVsCode`, `files:revealSpace`, `files:openSpaceInVsCode`, `git:openFile`, `sessions:revealPicture`, `sessions:attachPicture`, `sessions:pickFolder`, `sessions:pickFiles`, every `browser:*`, `accounts:login`, `accounts:loginWithCode`, `accounts:submitLoginCode`, `accounts:cancelLogin`, `accounts:logout` |
| `variant` | this Mac, with data from the host (B5) | `sessions:savePicture`, `archive:saveExport`, `git:openDiffWindow` |
| `forwarded` | the host | all others, `sessions:listFolders` (122e) included |

Events: `local` are `settings:changed`, `updates:status`, `app:quit-requested`, `app:select-session`, `overview:waiting-count`,
`remote:status`, `remote:serving`; `off` are `browser:state`, `browser:activity`; all others `forwarded`. A host sends only `forwarded`
events; a window that shows a host receives this Mac's `local` events and the host's `forwarded` ones.

### B5. What works while attached (122e)

1. **Folder of a new session** (P18). `sessions.listFolders(path)` (class `forwarded`, so it lists the host's disk; it also works
   locally): `path` `null` means the home folder; it resolves the real path, rejects `That folder is not available.` when it is not a
   readable folder or `isRefused` says so (the roots of `refusedRoots()`, exported from `src/main/files/service.ts`), and returns
   `{ path, parent, folders, more }`: the sub-folders whose name does not start with `.`, sorted by `localeCompare` with
   `sensitivity: 'base'`, the first 500 (`more: true` beyond), each `{ path, name, isRepo }` (`isRepo`: holds `.git`); `parent` is
   `null` for `/`. In `NewSessionDialog`, while `showsHost`, `Browse…` opens `RemoteFolderPicker` inside the dialog instead of calling
   `pickFolder`: the current path, a row `..` when `parent` is not null, one row per folder (a repo marked `repo`), `Showing the first
   500 folders.` when `more`, and the buttons `Choose this folder` and `Cancel`. It starts at the typed path when that starts with `/`,
   else at `null`. Typing a path and the recent chips work as before (they are the host's).
2. **Attaching files.** `sessions.pickFilesByValue()` (class `local`): the native dialog of `pickFiles` (title `Attach files`); every
   chosen regular file of at most 5 MiB is returned as `{ name, size, dataUrl }` (`data:application/octet-stream;base64,…`), the others
   as names in `tooLarge`. In `useAttachments.pick`, while `showsHost`: it calls that method, turns each entry into a `File`
   (`atob`, `Uint8Array`), passes them to the existing `addFiles` (which applies the drop rules of `classifyDrop`), and adds
   `<name> is larger than 5 MB.` per `tooLarge` name to the problems. Dropping files is unchanged.
3. **Variants** (`src/main/remote/variants.ts`, called by the forwarder for class `variant`):
   - `sessions:savePicture(id, itemId)`: `sessions:picture` from the host; a save dialog with the default name `picture.<ext>` (`png`,
     `jpg`, `gif`, `webp` from the data URL's type, else `png`); writes the bytes; `{ saved, path }` as today.
   - `archive:saveExport(sessionId)`: `archive:exportMarkdown` from the host; a save dialog with the default name
     `session-<first 8 characters of the id>.md` and the Markdown filter; writes UTF-8; `{ saved, path }`.
   - `git:openDiffWindow(path)`: `sessions:spaces` from the host; no space with that path rejects `Not a space: the path is not in the
     Spaces list`; else the local `openDiffWindow(path, space.name, space.branch ?? null)`.
4. **Off buttons** (P22). `offTitle(status)` in `remoteModel.ts` returns `Not available on <name>.` while `showsHost`, else `null`. Each
   control below is `disabled` with that text as its `title` when it is not `null`: `FilesTab.tsx` (Open, Show in Finder, both places),
   `OverviewTab.tsx` (reveal, Open in VS Code), `SpacesSection.tsx` through a new `disabledTitle` prop of `FolderActionItem` (Reveal in
   Finder, Open in VS Code), `DiffApp.tsx` (opening a file), `chat/codex/pictureView.ts` (reveal and attach of a picture; save stays),
   `AccountScreen.tsx` and the three login sheets (log in, log in with a code, log out), which also show the line `Log in on <name>
   itself.` (P9). `BrowserTab.tsx` renders only `The built-in browser of this session runs on <name>.` (P10); the model's browser
   tools keep working on the host.

### B6. Reconnect, start and notifications (122f)

1. **Lost connection.** Replaces B3.9: the state becomes `reconnecting` (`showsHost` stays true, no reload). Pending calls reject
   `The connection to <name> was lost.`; new `forwarded` calls reject `Not connected to <name>.`
2. **Retries.** After 1, 2, 5, 10 and 30 s, then every 30 s, without end (`retryDelay(attempt)` in `reconnect.ts`). `powerMonitor`
   `resume` and `unlock-screen` retry at once. Each try is the attach of B3.5; a `refused` answer ends the retries: the client
   detaches and the state is `failed` with that answer's text. `Detach` (`This Mac`) ends them too.
3. **At start** (P20). `startRemoteClient()` with a stored `attachedId` of an existing host: the state starts as `reconnecting`, the
   window title and `showsHost` follow before the window is made, and the first try runs at once. An unknown id is cleared.
4. **Reload or catch up.** The client remembers whether the main window last finished loading (`did-finish-load`) while `attached`.
   On becoming `attached`: when it did not, the switch of B3.7 (a reload); when it did, the catch-up of rule 5 and no reload, so a
   draft survives a closed lid (P17).
5. **Catch-up**, in this order: `sessions:list` from the host; the notice of rule 8; one `session:summary` per session through
   `sendToWindows`; `schedules:list`, sent as `schedules:changed`; `brain:changed` with `{}`; then `remote:status`. The host buffers
   nothing for an absent client.
6. **The chat log.** `watchSessionEvents` also listens to `remote:status`: when the state turns `attached` after it was `reconnecting`,
   it takes the `sessions.events(id)` snapshot again and replaces the log, with the same ready and gone rules as the first snapshot.
7. **Notifications** (P15, P16), in `startOverview` with the pure rules of `remoteNotices.ts`:
   - This Mac's own sessions notify only when `showsHost` is false **and** no client is attached to this Mac as a host
     (`localNotifyAllowed`). The `known` map and the badge are kept up to date either way.
   - While `showsHost`, every `session:summary` from the host goes through `planNotification` with a second map for the host's
     sessions and this Mac's viewed set; a click selects the session as today. The map is emptied when `showsHost` turns false.
   - The dock badge counts the waiting sessions of this Mac plus, while `showsHost`, those of the host.
   - `RemoteStatus.localWaiting` is `waitingCount` of this Mac's own sessions; a change emits `remote:status`. While `showsHost` and
     it is above 0, `HostSwitch` shows a second line `1 session on this Mac needs you` or `<n> sessions on this Mac need you`; a click
     is the choice `This Mac` (with the draft question).
8. **One notice after a catch-up.** Sessions of the catch-up list that wait now and did not wait in the host map before count as `n`.
   `n` above 0 shows one notification, title `Claunes Agents`, body `1 session on <name> needs you` or `<n> sessions on <name> need
   you`; a click focuses the window. No per-session notification is made from the catch-up list.

## Interfaces

```ts
// src/main/ipc/router.ts (122b)
export type ApiHandler = (...args: unknown[]) => unknown
export type Forwarder = (channel: string, args: unknown[]) => Promise<unknown> | undefined
export interface ApiRouter {
  register(channel: string, handler: ApiHandler): void
  has(channel: string): boolean
  dispatch(channel: string, args: unknown[]): Promise<unknown>
  fromWindow(channel: string, args: unknown[]): Promise<unknown>
  setForwarder(forwarder: Forwarder | null): void
}
export function createApiRouter(): ApiRouter
export const apiRouter: ApiRouter

// src/main/ipc/registry.ts (122b, added; registerGroup and emitEvent keep their signatures)
export function registerMethod(group: ApiGroup, method: string, handler: ApiHandler): void
export type EventSink = (event: string, payload: unknown) => void
export function addEventSink(sink: EventSink): () => void
export function setWindowGate(gate: ((event: string) => boolean) | null): void
export function sendToWindows(event: string, payload: unknown): void
```

```ts
// src/shared/remote.ts (122c; RemoteHostEntry, RemoteState, RemoteStatus added by 122d)
export const REMOTE_PROTOCOL = 1
export const MAX_FRAME_BYTES = 32 * 1024 * 1024
export const MAX_REMOTE_CLIENTS = 4
export type RefusedReason = 'versions differ' | 'too many clients' | 'test copy'
export type RemoteFrame =
  | { t: 'hello'; protocol: number; appVersion: string; name: string; testCopy: boolean }
  | { t: 'refused'; reason: RefusedReason; appVersion: string }
  | { t: 'invoke'; id: number; channel: string; args: unknown[] }
  | { t: 'result'; id: number; ok: true; value: unknown }
  | { t: 'result'; id: number; ok: false; error: string }
  | { t: 'event'; event: string; payload: unknown }
  | { t: 'ping' }
  | { t: 'bye'; reason: 'host quit' | 'slow client' }
export interface RemoteServing { supported: boolean; on: boolean; listening: boolean; testCopy: boolean; clients: number; error: string | null; target: string }
export interface RemoteHostEntry { id: string; name: string; target: string }
export type RemoteState = 'detached' | 'connecting' | 'attached' | 'reconnecting' | 'failed'
export interface RemoteStatus { supported: boolean; state: RemoteState; showsHost: boolean; hostId: string | null; name: string | null; error: string | null; detail: string | null; localWaiting: number }

// src/shared/remoteClasses.ts (122c)
export type RemoteClass = 'forwarded' | 'local' | 'off' | 'variant'
export type RemoteEventClass = 'forwarded' | 'local' | 'off'
export function classOf(channel: string): RemoteClass
export function eventClassOf(event: string): RemoteEventClass

// src/main/remote/frames.ts (122c)
export function encodeFrame(frame: RemoteFrame): string // one line, ends with '\n'
export function createFrameDecoder(onFrame: (frame: RemoteFrame) => void, onBad: (reason: 'frame too large' | 'bad frame') => void): { push(chunk: Buffer): void }
```

```ts
// src/shared/contracts.ts (add-only)
// 122c: AppSettings.remoteHost: boolean
// 122c: ClaunesEvents['remote:serving']: RemoteServing
// 122c: a new group, 'remote' appended to API_GROUPS in src/shared/ipc.ts
  remote: {
    serving(): Promise<RemoteServing>
    // 122d:
    status(): Promise<RemoteStatus>
    hosts(): Promise<RemoteHostEntry[]>
    addHost(name: string, target: string): Promise<RemoteHostEntry[]>
    removeHost(id: string): Promise<RemoteHostEntry[]>
    attach(id: string): Promise<RemoteStatus>
    detach(): Promise<RemoteStatus>
  }
// 122d: ClaunesEvents['remote:status']: RemoteStatus
// 122e, in sessions:
    listFolders(path: string | null): Promise<RemoteFolderList>
    pickFilesByValue(): Promise<PickedValueFiles>
export interface RemoteFolder { path: string; name: string; isRepo: boolean }
export interface RemoteFolderList { path: string; parent: string | null; folders: RemoteFolder[]; more: boolean }
export interface PickedValueFiles { files: Array<{ name: string; size: number; dataUrl: string }>; tooLarge: string[] }
```

```ts
// src/main/remote/host.ts (122c)
export interface RemoteHostDeps {
  socketPath: string
  appVersion: string
  name: string
  testCopy: boolean
  dispatch(channel: string, args: unknown[]): Promise<unknown>
  classOf(channel: string): RemoteClass
  eventClassOf(event: string): RemoteEventClass
  onClients(count: number): void
  now(): number
}
export interface RemoteHost { start(): Promise<void>; send(event: string, payload: unknown): void; stop(): Promise<void>; clients(): number }
export function createRemoteHost(deps: RemoteHostDeps): RemoteHost
// src/main/remote/hostInstance.ts (122c)
export function remoteSupported(platform?: NodeJS.Platform): boolean
export function shouldServe(settings: { remoteHost: boolean }, env: NodeJS.ProcessEnv, platform?: NodeJS.Platform): boolean
export function startRemoteHost(): void
export function setRemoteHostEnabled(on: boolean): void
export function stopRemoteHost(): Promise<void>
export function remoteServing(): RemoteServing
export function hostClientCount(): number
```

```ts
// src/main/remote/ssh.ts (122d)
export const REMOTE_COMMAND = 'exec nc -U "$HOME/.claunes/remote/host.sock"'
export function isSshTarget(target: string): boolean
export function sshArgs(target: string): string[]
export function sshEnv(base: NodeJS.ProcessEnv, loginShellPath: string | undefined): NodeJS.ProcessEnv
export function sshBinary(env: NodeJS.ProcessEnv, testCopy: boolean): string | null // null: a test copy without CLAUNES_REMOTE_SSH
// src/main/remote/hosts.ts (122d)
export interface HostsFile { hosts: RemoteHostEntry[]; attachedId: string | null }
export function loadHosts(file: string): HostsFile
export function addHost(file: string, name: string, target: string): RemoteHostEntry[]
export function removeHost(file: string, id: string): RemoteHostEntry[]
export function setAttached(file: string, id: string | null): void
// src/main/remote/client.ts (122d)
export interface SshChild { stdin: NodeJS.WritableStream; stdout: NodeJS.ReadableStream; stderr: NodeJS.ReadableStream; kill(signal: NodeJS.Signals): void; on(event: 'exit' | 'error', listener: (arg: unknown) => void): void }
export interface RemoteClientDeps {
  spawn(host: RemoteHostEntry): SshChild // throws the Error of B3.3 or B3.5
  appVersion: string
  name: string
  testCopy: boolean
  onEvent(event: string, payload: unknown): void
  onStatus(status: RemoteStatus): void
  onSwitch(): void // B3.7
  saveAttached(id: string | null): void
  localWaiting(): number
  setTimer(fn: () => void, ms: number): () => void
  now(): number
  // 122f:
  initialHost?: RemoteHostEntry | null // B6.3: the stored host; the client starts in `reconnecting`
  loadedAttached?(): boolean // B6.4: the main window last finished loading while attached
}
export interface RemoteClient { attach(host: RemoteHostEntry): Promise<RemoteStatus>; detach(): Promise<RemoteStatus>; invoke(channel: string, args: unknown[]): Promise<unknown>; status(): RemoteStatus; stop(): Promise<void>; retryNow(): void /* 122f, B6.2 */ }
export function createRemoteClient(deps: RemoteClientDeps): RemoteClient
// src/main/remote/clientInstance.ts (122d)
export function startRemoteClient(): void
export function stopRemoteClient(): Promise<void>
export function forwarderFor(client: RemoteClient, variants?: Record<string, ApiHandler>): Forwarder
// src/renderer/src/chat/drafts.ts (122d, added to DraftStore)
  hasText(): boolean // any entry whose text.trim() is not empty
// src/renderer/src/remote/remoteModel.ts (122d; offTitle by 122e, localWaitingText by 122f)
export function switchRowText(status: RemoteStatus): string
export function switchMenu(hosts: RemoteHostEntry[], status: RemoteStatus): Array<{ id: string | null; label: string; checked: boolean }>
export function switchConfirmText(name: string | null): string
export function switchVisible(hosts: RemoteHostEntry[], status: RemoteStatus): boolean
export function offTitle(status: RemoteStatus | null): string | null
export function localWaitingText(count: number): string | null
```

```ts
// src/main/remote/listFolders.ts, pickByValue.ts, variants.ts (122e)
export function listFolders(path: string | null, deps: { home: string; refusedRoots(): string[] }): Promise<RemoteFolderList>
export function pickByValue(deps: { showOpenDialog(options: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }> }): Promise<PickedValueFiles>
export function createVariants(deps: { host(channel: string, args: unknown[]): Promise<unknown>; saveDialog(defaultName: string, filter: { name: string; extensions: string[] }): Promise<string | undefined>; writeFile(path: string, data: Buffer | string): Promise<void>; openDiffWindow(path: string, name: string, branch: string | null): void }): Record<string, ApiHandler>
// src/main/remote/reconnect.ts, remoteNotices.ts (122f)
export function retryDelay(attempt: number): number // attempt 0.. -> 1000, 2000, 5000, 10000, 30000, 30000, ...
export function localNotifyAllowed(state: { showsHost: boolean; hostClients: number }): boolean
export function badgeCount(local: readonly SessionSummary[], host: readonly SessionSummary[], showsHost: boolean): number
export function catchUpNotice(before: ReadonlyMap<SessionId, SessionSummary>, now: readonly SessionSummary[], name: string): { title: string; body: string } | null
```

## Decisions

Followed: 8, 22 (holds for a restart of the host), 23, 24, 62 and 65 (a login is never copied), 79, 80, 84, 104, 116, 120, 136,
345-357, 406 (the user's own tool as the form of a network exception), 444-446, 1007.

Answered by waldo (2026-11-28 and 2026-11-29); released as decisions 1417-1441 (P<n> is decision 1416 + n):

| P | Choice | Answer |
|---|---|---|
| P1 | Direction | Provider cloud where it fits, plus a Claunes host on the always-on Mac mini with the laptop as client. |
| P2 | Repos that must survive a closed lid | Mixed: GitHub repos and iFacto Azure DevOps repos with local AL tooling. |
| P3 | Deliverable | One detailed spec, probes included, made ready for Sonnet. |
| P4 | Transport and network rule | The user's own `ssh` to a unix socket (0600) on the host; no TCP port, no stored secret; a third written exception in `CLAUDE.md` (B2.11). |
| P5 | Window while attached | One host per window; this Mac's own sessions keep running, hidden. |
| P6 | Form of the host | The normal app in the desktop session, with the switch `Let my other Macs attach to this Mac`, off by default. |
| P7 | Logins on the mini beside CI (decision 445) | Accepted; logged in under `waldo` there, and the README says so. |
| P8 | Versions | Host and client must run the same app version, else attaching is refused; each Mac updates itself as today. |
| P9 | Logging in to a host account | On the host itself; off on the client, with `Log in on <name> itself.` |
| P10 | Built-in browser of a host session | Off on the client with a note; the model's tools keep working on the host. |
| P11 | Decision 22 on a host | A host works unobserved (no window, no client); decision 22 keeps holding for restarts. |
| P12 | Provider cloud features | A follow-up spec after the probes; this slice keeps only the probe scripts. |
| P13 | Clients | Up to 4 at once, all with full rights. |
| P14 | Test copies | A test copy and a real copy never attach to each other; a test copy serves only with `CLAUNES_REMOTE_HOST=1` and attaches only through a fake ssh. |
| P15 | Notifications for host sessions | Only on the attached Mac; the host is silent while a client is attached. |
| P16 | This Mac's own sessions while attached | No notification; a count line in the switch, and the dock badge counts both. |
| P17 | Drafts | A switch of host reloads the window and asks first when a draft exists; a lost connection never reloads. |
| P18 | Repos on the host | waldo clones them there himself; `Browse…` lists the host's folders; work comes back by push. |
| P19 | Probe M1 | Parts land on tests and the fake-ssh smoke; M1 runs before the first real use. |
| P20 | At start | The window attaches again to the host it showed at quit. |
| P21 | Where to switch | A menu at the top of the sidebar; the list of hosts in a Settings card. |
| P22 | Buttons that cannot work while attached | Disabled, with the tooltip `Not available on <name>.` |
| P23 | Platforms | Macs only as host and client; Windows in a later spec. |
| P24 | Wording and limits | As drafted in this spec. |
| P25 | Parts | 122a probes, 122b seam, 122c host, 122d client, 122e what works while attached, 122f reconnect; strictly in order. |

## Tests (Red first)

122a:
- `tests/probeRemote.test.ts`: `checkRemoteScratch(join(homedir(), '.copilot', 'x'))` throws; a `mkdtemp` folder is returned.
- `tests/probeRemote.test.ts`: `report({ probe: 'T1', ok: true, facts: { a: 1 } })` with a captured writer; one line that parses to exactly the keys `probe`, `ok`, `facts`.
- **Mutation M-a:** `remoteWhere()` leaves out `~/.copilot`; the first test fails.

122b:
- `tests/ipcRouter.test.ts`: `createApiRouter()`, register `profiles:list` returning `[1]`; `dispatch('profiles:list', [])` resolves `[1]`.
- `tests/ipcRouter.test.ts`: `dispatch('evil', [])` rejects `Not an API channel: evil`; `dispatch('profiles:nope', [])` rejects `No handler for profiles:nope`.
- `tests/ipcRouter.test.ts`: registering `profiles:list` twice throws `Handler registered twice: profiles:list`.
- `tests/ipcRouter.test.ts`: a forwarder that answers `'far'` for `sessions:list` and `undefined` otherwise; `fromWindow('sessions:list', [])` resolves `'far'`, `fromWindow('profiles:list', [])` the local value, `dispatch('sessions:list', [])` the local value; after `setForwarder(null)` both are local.
- `tests/ipcRouter.test.ts`: source test: `src/main/ipc/panel.ts`, `browser.ts` and `files.ts` do not contain `ipcMain`, and each contains `registerMethod(`.
- `tests/ipcRouterEvents.test.ts`: sinks `a` (throws) and `b`; `emitEvent(() => [w], 'settings:changed', s)` with a fake window `w` calls `b` once with `('settings:changed', s)` and sends once to `w`; after `b`'s unsubscribe it is not called.
- `tests/ipcRouterEvents.test.ts`: `setWindowGate((e) => e !== 'session:summary')`; `emitEvent` of `session:summary` calls the sink and sends nothing to `w`; `sendToWindows('session:summary', s)` is not stopped by the gate.
- **Mutation M-b:** `fromWindow` ignores the forwarder; the fourth test fails.

122c:
- `tests/remoteFrames.test.ts`: every frame type through `encodeFrame`, pushed in two chunks split inside a line; `onFrame` gets equal objects in order.
- `tests/remoteFrames.test.ts`: a line of `MAX_FRAME_BYTES + 1` bytes gives `onBad('frame too large')`; `{"t":"x"}` gives `onBad('bad frame')`.
- `tests/remoteHost.test.ts` (a real host on a socket in `mkdtemp`, clients are `net.connect`): first frame `ping`; the connection closes and `dispatch` was not called.
- `tests/remoteHost.test.ts`: `hello` with `appVersion` `0.1.0` to a host on `0.2.0`; the reply is `refused`, `versions differ`, `0.2.0`, then close.
- `tests/remoteHost.test.ts`: `hello` with `testCopy: true` to a host with `testCopy: false`; the reply is `refused`, `test copy`.
- `tests/remoteHost.test.ts`: after `hello`, `invoke` `updates:restart`; the reply is `ok: false`, `Not available from another Mac.`, `dispatch` not called.
- `tests/remoteHost.test.ts`: after `hello`, `invoke` `sessions:list` with `dispatch` resolving `[1]`, then one rejecting `Error('boom')`; the replies are `ok: true`, `[1]` and `ok: false`, `boom`.
- `tests/remoteHost.test.ts`: five clients say `hello`; the fifth gets `refused`, `too many clients`; `clients()` is 4.
- `tests/remoteHost.test.ts`: `send('session:summary', s)` reaches both attached clients; `send('settings:changed', s)` and `send('browser:state', s)` reach none.
- `tests/remoteHost.test.ts`: fake `now`: a client silent for 45 s is closed; one that pings every 15 s is not, and each ping is answered.
- `tests/remoteHostSocket.test.ts`: after `start()` the folder's mode is `0700` and the socket's `0600`; a second host on the path rejects `Another copy already serves on this folder.`; a leftover plain socket file is replaced; a path of 104 bytes rejects `The path of the socket is too long.`; after `stop()` the file is gone.
- `tests/remoteClasses.test.ts`: `classOf` gives `local` for `updates:restart` and `sessions:setVisible`, `off` for `files:open` and `browser:navigate`, `variant` for `archive:saveExport`, `forwarded` for `sessions:send`; `classOf('nope:x')` throws `No remote class for nope:x`; `eventClassOf('app:select-session')` is `local`.
- `tests/remoteClassesComplete.test.ts`: reads `src/shared/contracts.ts` with the `typescript` compiler API; every `<group>:<method>` of `ClaunesApi` (but `on`) has a class without throwing, every key of `ClaunesEvents` is in one of the three event lists, and no listed name is missing from the contract.
- `tests/remoteSettings.test.ts`: `loadAppSettings` of a file without the key gives `remoteHost: false`; `parseSettingsChanges({ remoteHost: 'yes' })` throws `remoteHost must be true or false`.
- `tests/remoteSettings.test.ts`: `shouldServe({ remoteHost: true }, {}, 'darwin')` is true; with `{ CLAUNES_TEST_COPY: '1' }` false; `shouldServe({ remoteHost: false }, { CLAUNES_TEST_COPY: '1', CLAUNES_REMOTE_HOST: '1' }, 'darwin')` true; `shouldServe({ remoteHost: true }, {}, 'win32')` false.
- `tests/remoteAccessCard.test.ts`: `accessLines({ supported: true, on: true, listening: true, testCopy: false, clients: 2, error: null, target: 'waldo@mini' })` gives `Attach from another Mac with the target waldo@mini` and `2 attached`; `clients: 0` gives `No Mac attached`; an error gives `Remote access is off: <error>`; source test: `SettingsScreen.tsx` has `<RemoteAccessCard />` after `<KeepAwakeCard />`.
- **Mutation M-c:** the host runs `dispatch` without the class check of B2.5; the `updates:restart` test fails.

122d:
- `tests/remoteSsh.test.ts`: `sshArgs('waldo@macmini')` equals the list of B3.3.
- `tests/remoteSsh.test.ts`: `sshArgs('-oProxyCommand=x')`, `sshArgs('a b')` and `sshArgs('')` throw `That is not an ssh target.`
- `tests/remoteSsh.test.ts`: `sshEnv({ HOME: '/h', USER: 'u', SSH_AUTH_SOCK: '/s', LANG: 'C', ANTHROPIC_API_KEY: 'k', GH_TOKEN: 't' }, '/bin')` has exactly the keys `HOME`, `USER`, `PATH`, `SSH_AUTH_SOCK`, `LANG`, with `PATH` `/bin`.
- `tests/remoteSsh.test.ts`: `sshBinary({ CLAUNES_REMOTE_SSH: '/x' }, true)` is `/x`; `sshBinary({}, true)` is `null`; `sshBinary({ CLAUNES_REMOTE_SSH: '/x' }, false)` is `ssh`.
- `tests/remoteHosts.test.ts`: in a temp home: `addHost` `Mini`, then `mini` rejects `A host with this name exists.`; an empty name `Enter a name.`; target `a b` `That is not an ssh target.`; the ninth host `No more than 8 hosts.`; the file's mode is `0600`; `setAttached(id)` then `loadHosts` returns it; a file holding `{` loads as empty.
- `tests/remoteClient.test.ts` (fake child with pass-through streams, fake timers): a child that never answers; `attach` resolves `failed`, `Could not reach Mini.` after 15 s, and the child got SIGTERM.
- `tests/remoteClient.test.ts`: the child answers `refused`, `versions differ`, `0.2.0`; the error is `This Mac runs Claunes 0.1.0, Mini runs 0.2.0. Update both to the same version.`
- `tests/remoteClient.test.ts`: the child answers `hello`; the status is `attached`, `showsHost` true, `saveAttached` got the id and `onSwitch` ran once; `invoke('sessions:list', [])` writes an `invoke` frame and resolves with the `result` value; an `ok: false` result rejects with its text.
- `tests/remoteClient.test.ts`: attached, the child exits; the pending `invoke` rejects `The connection to Mini was lost.`, the status is `failed` with that text, `saveAttached(null)` and `onSwitch` ran.
- `tests/remoteForwarder.test.ts`: `forwarderFor` with a client stub: not `showsHost` returns `undefined`; `showsHost` and `settings:get` `undefined`; `files:open` rejects `Not available on Mini.`; `sessions:list` calls `invoke`; `showsHost` but not `attached` rejects `Not connected to Mini.`
- `tests/remoteRoundTrip.test.ts`: a real `createRemoteHost` on a socket in `mkdtemp` whose `dispatch` is a router holding the `sessions` handlers over `createHarness()` (`tests/fakes/sessionsHarness.ts`); a real `createRemoteClient` whose `spawn` returns a `net` socket wrapped as a child; `invoke('sessions:list', [])` equals the harness's list, and a harness `emit('session:summary', s)` passed to `host.send` arrives at `onEvent`.
- `tests/remoteModel.test.ts`: `switchRowText` gives `This Mac`, `Connecting to Mini…`, `On Mini`, `Reconnecting to Mini…` per state; `switchMenu` checks the shown host; `switchConfirmText(null)` is `Switch to this Mac? The text you are writing is lost.`; `switchVisible([], detached)` is false.
- `tests/remoteSwitchView.test.ts`: source tests: `Layout.tsx` has `<HostSwitch />` after `test-copy-banner` and before `<Sidebar`; `HostSwitch.tsx` contains `Manage hosts…` and `draftStore.hasText()`; `createDraftStore()` with `setText('a', ' x ')` has `hasText()` true, and false after `take('a')`.
- **Mutation M-d:** `sshArgs` drops the `'--'` element; the first `remoteSsh` test fails.

122e:
- `tests/remoteListFolders.test.ts`: a temp folder with `b`, `A`, `.hidden`, a file `f`, and `c` holding `.git`; `listFolders(tmp, deps)` gives names `A`, `b`, `c` in that order, `c` with `isRepo: true`, `parent` the temp folder's parent, `more: false`.
- `tests/remoteListFolders.test.ts`: `refusedRoots: () => [join(tmp, 'A')]`; `listFolders(join(tmp, 'A'), deps)` rejects `That folder is not available.`; so does a path that does not exist; `listFolders(null, deps)` lists `deps.home`.
- `tests/remoteListFolders.test.ts`: 501 folders give 500 entries and `more: true`.
- `tests/remotePickByValue.test.ts`: a dialog stub returning a 10-byte file and a file of 5 MiB + 1; `files` has the first with a data URL that decodes to its bytes, `tooLarge` holds the second name; a cancelled dialog gives two empty lists.
- `tests/remoteVariants.test.ts`: `archive:saveExport` with a host stub answering `# T` for `archive:exportMarkdown` and a dialog stub returning a temp path; the file holds `# T`, the result is `{ saved: true, path }`, and the dialog got the default name `session-12345678.md` for id `12345678-…`; a cancelled dialog gives `{ saved: false, path: null }` and no file.
- `tests/remoteVariants.test.ts`: `sessions:savePicture` with a host stub answering a `data:image/jpeg;base64,…` URL; the default name is `picture.jpg` and the file holds the decoded bytes.
- `tests/remoteVariants.test.ts`: `git:openDiffWindow('/r')` with a host stub whose spaces hold `/r` (name `r`, branch `main`); `openDiffWindow` got `('/r', 'r', 'main')`; `/x` rejects `Not a space: the path is not in the Spaces list`.
- `tests/remoteFolderPicker.test.ts`: `pickerRows({ path: '/a', parent: '/', folders: [{ path: '/a/b', name: 'b', isRepo: true }], more: true })` gives a `..` row, a row `b` marked `repo`, and the note `Showing the first 500 folders.`; `parent: null` gives no `..` row; `pickerStart('/x/y')` is `/x/y`, `pickerStart('rel')` is `null`.
- `tests/remoteOffButtons.test.ts`: `offTitle` of an attached status is `Not available on Mini.`, of a detached one and of `null` it is `null`; source tests: each file named in B5.4 contains `offTitle(`, `BrowserTab.tsx` contains `The built-in browser of this session runs on`, the three login sheets contain `itself.`, `NewSessionDialog.tsx` contains `RemoteFolderPicker`, `useAttachments.ts` contains `pickFilesByValue`.
- **Mutation M-e:** `listFolders` skips the `isRefused` check; the second `remoteListFolders` test fails.

122f:
- `tests/remoteReconnect.test.ts`: `retryDelay(0..6)` is `1000, 2000, 5000, 10000, 30000, 30000, 30000`.
- `tests/remoteReconnect.test.ts` (fake child, fake timers): attached, the child exits; the status is `reconnecting`, `showsHost` true, `onSwitch` not called, and spawns follow after 1, 2 and 5 s while each new child exits at once.
- `tests/remoteReconnect.test.ts`: while waiting 30 s, `client.retryNow()` spawns at once; `detach()` stops every further spawn.
- `tests/remoteReconnect.test.ts`: a retry answered `refused`, `versions differ` ends the retries with the status `failed` and `showsHost` false.
- `tests/remoteCatchUp.test.ts`: a reconnect with `loadedAttached` true and two sessions on the fake host; `onEvent` gets two `session:summary`, then `schedules:changed`, then `brain:changed`, then `onStatus` `attached`, in that order, and `onSwitch` is not called; with `loadedAttached` false `onSwitch` is called once and no summary is sent.
- `tests/remoteStartAttached.test.ts`: `createRemoteClient` started with `initialHost`; the first status is `reconnecting` with `showsHost` true and one spawn happened without a timer.
- `tests/remoteNotices.test.ts`: `localNotifyAllowed` is true only for `{ showsHost: false, hostClients: 0 }`; `badgeCount` of one waiting local and two waiting host sessions is 3 with `showsHost` and 1 without; `catchUpNotice` with three newly waiting sessions has the body `3 sessions on Mini need you`, one gives `1 session on Mini needs you`, none gives `null`, and a session that already waited before is not counted.
- `tests/remoteNotices.test.ts`: `localWaitingText(0)` is `null`, `(1)` is `1 session on this Mac needs you`, `(4)` is `4 sessions on this Mac need you`; source test: `useSessionEvents.ts` contains `remote:status`.
- **Mutation M-f:** the catch-up sends `remote:status` before the summaries; the order test of `remoteCatchUp` fails.

## Smoke

Two test copies on this Mac, each with its own scratch home (so its own `--user-data-dir`), the fake SDK, a fake ssh. Never the running
app, never `/Applications`, never a real host. `scripts/fake-ssh.sh` (122d) ignores its arguments and runs
`exec nc -U "$CLAUNES_FAKE_SSH_SOCKET"`. Build once with `scripts/build-app-copy.sh --adhoc` and use the bundle it prints as `B`.

- 122a: `node scripts/probe-remote-transport.mjs --local` prints `"ok":true`.
- 122b: `CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 SMOKE_APP="$B" scripts/smoke.sh 9341` prints the same window text as before the part.
- 122c: `H=$(mktemp -d); CLAUNES_HOME=$H CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_HOST=1 SMOKE_KEEP=1 SMOKE_APP="$B" scripts/smoke.sh 9341`; then
  `ls -ld $H/remote $H/remote/host.sock` shows `drwx------` and `srw-------`; `node scripts/probe-remote-transport.mjs --hello
  $H/remote/host.sock <version of the build> 1` prints a `hello` frame, and with `0` instead of `1` a `refused` frame with `test copy`.
  A second copy without `CLAUNES_REMOTE_HOST=1` has no `remote` folder. Stop each copy by its own pid.
- 122d: the host copy as above, kept; then `C=$(mktemp -d); CLAUNES_HOME=$C CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_SSH="$PWD/scripts/fake-ssh.sh"
  CLAUNES_FAKE_SSH_SOCKET="$H/remote/host.sock" SMOKE_KEEP=1 SMOKE_APP="$B" scripts/smoke.sh 9342`. Through debug port 9342: add the host
  `Test-Mini` (target `test@mini`) in Settings, choose it in the switch; the sidebar reads `On Test-Mini` under the yellow test banner
  and lists the host's sessions; a session started there on a `Test-*` profile streams its fake turn; `This Mac` shows the client's own
  list again.
- 122e: attached as above: `Browse…` in the New session dialog lists folders of the host's home; Open in the Files tab is disabled
  with the tooltip `Not available on Test-Mini.`
- 122f: attached with a session open: stop the host copy by its pid; the switch reads `Reconnecting to Test-Mini…` and the window did
  not reload (text typed in the composer is still there); start the host copy again on `$H` (`SMOKE_KEEP=1`, same command); within
  35 s the switch reads `On Test-Mini` and the session list is back. Quit and restart the client copy on `$C`: it starts attached.

### Manual steps for waldo

- **M1** (after 122a; before the first real use, P19): turn on Remote Login on the Mac mini, make `ssh waldo@waldomacmini1` work
  without a password prompt, run `PROBE_SSH_TARGET=waldo@waldomacmini1 node scripts/probe-remote-transport.mjs`, and have the result
  added to `docs/SDK-FACTS.md`. If it shows another command form is needed, `REMOTE_COMMAND` is the one line to change.
- **M2** to **M4** (any time; they feed the cloud follow-up spec): the `--live` modes of A1 and A2 (a `Test-*` Claude account, a
  scratch clone of a GitHub repo), of C1 if it has one, and of G1.
- **M5** (after 122f): install the same release on the mini and the laptop; on the mini turn on Remote access, log one account in,
  make a profile, clone one repo; on the laptop add the host and attach, start a long turn, close the lid for ten minutes, reopen:
  the turn went on, the window caught up without a reload, and one notification told how many sessions need you.
- **M6**: during M5 check on the mini that a CI run still passes (`docs/ci-runner.md`) and never touched the app.

## Files

Owned and edited files per part are in the frontmatter. Edits to shared files, one concern each:

- `src/shared/contracts.ts` (add-only): `remoteHost` in `AppSettings`; the `remote` group; `remote:serving`, `remote:status`; `sessions.listFolders`, `sessions.pickFilesByValue` and their types.
- `src/shared/ipc.ts`: `'remote'` appended to `API_GROUPS`.
- `src/main/ipc/index.ts`: the import and call of `registerRemote()`, last.
- `src/main/index.ts`: 122c `startRemoteHost()` after `startSchedules()` and `stopRemoteHost()` in the `will-quit` steps before `closeDb()`; 122d `startRemoteClient()` before `createWindow()`, `stopRemoteClient()` beside `stopRemoteHost()`, and the title of B3.7 in `createWindow`.
- `src/main/platform/paths.ts`: `remoteDir`, `remoteSocket` (122c), `remoteHostsFile` (122d).
- `src/main/appSettings/store.ts` and `validate.ts`: the key `remoteHost`. `src/main/ipc/settings.ts`: the call of B2.1.
- `src/main/files/service.ts` (122e): `refusedRoots` becomes an exported function of the module; nothing else changes.
- `src/main/overview/runtime.ts` (122f): the gate, the host map, the badge and the notice of B6.7 and B6.8.
- `CLAUDE.md`: the sentence of B2.11. `README.md`: the section "Remote hosts", extended per part.
- `docs/slices/99-after-mvp.md`: rows for the cloud follow-up, Windows hosts and clients, and the host's browser on the client.

## Done when

Per part: `npm test`, `npm run typecheck` and `npm run build` pass; the part's smoke passed; the README section and the part's
`STATUS.md` row are updated; `claunes-reviewer` returned LAND. The slice is done when 122f landed; M1 and M5 are waldo's and do not
block the landings (P19).

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (The ssh form is probed by T1 in 122a; P19 lets the later parts land on the fake ssh before M1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
