---
slice: 149
title: Windows as a remote client
parts: 149a, 149b
depends: 128b
notWith: 134a
owns.149a: tests/probeRemoteWindows.test.ts
edits.149a: scripts/probe-remote-transport.mjs, docs/SDK-FACTS.md, docs/slices/STATUS.md
owns.149b: src/shared/device.ts, src/main/remote/clientPlatform.ts, tests/remoteWindowsClient.test.ts, tests/remoteDeviceWording.test.ts
edits.149b: src/main/remote/ssh.ts, src/main/remote/client.ts, src/main/remote/watch.ts, src/main/remote/inline.ts, src/main/remote/host.ts, src/main/remote/clientInstance.ts, src/main/remote/watchInstance.ts, src/renderer/src/remote/remoteModel.ts, src/renderer/src/remote/RemoteSessionRoute.tsx, src/renderer/src/remote/RemoteHostsCard.tsx, src/renderer/src/remote/RemoteAccessCard.tsx, src/renderer/src/remote/accessModel.ts, tests/remoteClient.test.ts, tests/remoteStartAttached.test.ts, tests/remoteInlineView.test.ts, tests/remoteInlinePromote.test.ts, tests/remoteRoundTrip.test.ts, tests/remoteHost.test.ts, tests/remoteAccessCard.test.ts, docs/slices/99-after-mvp.md, README.md, docs/slices/STATUS.md
---

# Slice 149: Windows as a remote client

`queued`. Depends on: 122, 127, 128 (done). Never beside 134a (both edit `src/main/remote/host.ts`; 134a is done since this spec was written, so the rule no longer holds anything back). Decisions: 80, 136,
1417-1441 (slice 122, in particular 1439 = 122 P23, 1444), 1299, 1302, 1317, 1475, 1478, 1490-1512. Owns: `src/shared/device.ts`,
`src/main/remote/clientPlatform.ts`, `tests/probeRemoteWindows.test.ts`, `tests/remoteWindowsClient.test.ts`, `tests/remoteDeviceWording.test.ts`.

## Goal

A Windows PC running Claunes can do everything a Mac client does against a **Mac** host: add hosts in Settings, attach the window
(122d-f), see the Remote section with its background connections (127), and open a remote session inline (128). It uses Windows' own
OpenSSH and the user's own key login; Claunes still reads no key. The texts a PC shows say `This PC`, and the texts about who may
attach say "computers" instead of "Macs".

Out of scope, by name: **a Windows PC as host** (named pipe, icacls, an ssh server and a PowerShell remote command; it stays in
`docs/slices/99-after-mvp.md`); a fake host or fake ssh on Windows (a Windows test copy still cannot attach); Git for Windows' ssh or any
other ssh on PATH; reading, creating or copying keys; any change to the host's socket, frames, classes or limits; Windows ARM
(decision 1299).

## Verified against the code (2026-12-04, bc34a5b)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| One gate, `remoteSupported()` = `platform === 'darwin'`, serves host and client | `src/main/remote/hostInstance.ts:14-17` | The client gets a gate of its own (`clientPlatform.ts`); the host gate and `hostInstance.ts` stay unchanged (134a edits that file). |
| The client side checks `remoteSupported()` in 5 places | `src/main/remote/clientInstance.ts:19,197,287,291,297,304` | All 5 switch to `remoteClientSupported()`. |
| The background watch and inline are started behind the same gate | `src/main/remote/watchInstance.ts:9,97`; inline is created inside `startRemoteWatch` at `watchInstance.ts:123-124` | Switching `startRemoteWatch` to the client gate turns on 127 and 128 on Windows. |
| The three are started in order in `main()` | `src/main/index.ts:220-224` | No change in `index.ts`. |
| The `Remote hosts` card is hidden by the **host** flag `serving.supported` | `src/renderer/src/remote/RemoteHostsCard.tsx:10-27` | It must follow the client: `useRemote().status.supported` (`remoteStatus()` gives `supported: true` once a client exists, `clientInstance.ts:282-284`). |
| The `Remote access` card is hidden by `serving.supported` | `src/renderer/src/remote/RemoteAccessCard.tsx:34` | It stays hidden on Windows, with no change. |
| The host switch shows only when `status.supported` | `src/renderer/src/remote/remoteModel.ts:37-39` | It shows on Windows once the client gate is open. |
| The ssh command: binary `ssh`, args `-T -o BatchMode=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -- <target> 'exec nc -U "$HOME/.claunes/remote/host.sock"'` | `src/main/remote/ssh.ts:5,15-18,36-40` | The args do not change; the remote command runs on the Mac. Only the binary changes on win32. |
| The ssh env is an allowlist: HOME, USER, SSH_AUTH_SOCK, LANG and PATH (login-shell PATH, else the base PATH) | `src/main/remote/ssh.ts:24-33` | On win32 seven names are added (P2). On Windows the login-shell PATH is `undefined` (`src/main/profiles/loginShell.ts:12`), so the base PATH is used. |
| A test copy attaches only through `CLAUNES_REMOTE_SSH`; `scripts/fake-ssh.sh` is a POSIX `sh` script running `nc -U` | `src/main/remote/ssh.ts:35-40`; `scripts/fake-ssh.sh:1-7` | A Windows test copy cannot attach (P4). `sshBinary` keeps its test-copy branch on every platform. |
| A spawn error with code `ENOENT` reads `ssh was not found on this Mac.` | `src/main/remote/client.ts:438-441` | On win32 it becomes the text of P6. |
| Exit 1, or stderr `No such file or directory` / `Connection refused`, reads `<name> does not accept other Macs. Turn on Remote access in its Settings.`; 255 always reads `Could not reach <name>.` | `src/main/remote/client.ts:442-450`; decision 1444 | The rule stays, and the wording becomes "other computers" (P3). Probe 149a records whether Windows OpenSSH passes exit 1 on and uses 255 (M-W1). |
| Refusal texts `This Mac runs Claunes <a>, <h> runs <b>. Update both to the same version.` and `<h> already has 4 Macs attached.`, in two copies | `src/main/remote/client.ts:273-277`; `src/main/remote/watch.ts:249-253` | `This <device>`; "4 computers" (P3). |
| The This-side group of the Remote section is named `'This Mac'` in main | `src/main/remote/watch.ts:556-560` | `This <device>`. |
| The inline badge name for This side is `THIS_MAC = 'This Mac'` | `src/main/remote/inline.ts:72,89` | `This <device>`, through a new `InlineDeps.device`. |
| The host answers a non-forwarded call with `Not available from another Mac.` | `src/main/remote/host.ts:184` | `Not available from another computer.` (P3). This is the only line of `host.ts` 149b touches. |
| The renderer's own `This Mac` texts | `src/renderer/src/remote/remoteModel.ts:14,26,33,67`; `src/renderer/src/remote/RemoteSessionRoute.tsx:63` | `This <device>` / `this <device>` (P3). |
| Host card texts | `src/renderer/src/remote/RemoteAccessCard.tsx:46,52`; `src/renderer/src/remote/accessModel.ts:7` | New literals (P7). |
| Precedent for the device word on Windows: `const device = pc ? 'PC' : 'Mac'` | `src/renderer/src/shell/SettingsScreen.tsx:86-87` (slice 119) | Same words, one shared helper `src/shared/device.ts`. |
| `isWindowsRenderer()` is false without a navigator (tests) | `src/renderer/src/lib/platformKeys.ts:5-7` | Renderer defaults keep `Mac` in the existing tests. |
| Notifications and the badge of host and watched sessions already run on Windows (taskbar overlay) | `src/main/overview/runtime.ts:83-100`; `src/main/overview/taskbarBadge.ts:11-24` | No change. |
| The hosts file is written with mode 0600 through `chmodSync` | `src/main/remote/hosts.ts:38-44` | On Windows Node maps 0600 to "not read-only", and the private CLAUNES_HOME (decision 1317) keeps it private. No change. |
| Path display of host (POSIX) paths in a Windows renderer: `projectName` splits on both separators on Windows, and `isAbsoluteFolder` accepts `/` everywhere | `src/renderer/src/overview/sessionTree.ts:38-41`; `src/renderer/src/overview/pinDefault.ts:12-14` | Host paths show and validate correctly on a PC. No change. |
| `files:*` openers, the pickers, `browser:*` and logins are class `off` while attached; terminals are `forwarded` | `src/shared/remoteClasses.ts:8-37` | No Mac path reaches a Windows opener. A forwarded terminal is the Mac's shell, with PC keys (slice 119). No change. |
| The Windows zip of a release is added by the optional self-hosted job, under the same `VERSION` | `.github/workflows/release.yml:14-15,184-220` | PC and Mac can run the exact same version, which the host's `versions differ` rule needs (P9). |
| The 33 Remote tests skipped on Windows are skipped for POSIX modes, mkfifo or unix sockets, not because of the gate | `tests/remoteHosts.test.ts:8`, `tests/remoteVariants.test.ts:9`, `tests/remotePickByValue.test.ts:8`, `tests/remoteRoundTrip.test.ts:14`; decision 1475 | They stay skipped. The new tests run on every platform, and the known-failures list does not grow (1302, 1478). |
| The probe's ssh mode spawns `PROBE_SSH_BIN` or `ssh` with **the probe's full env** and the same options as the app | `scripts/probe-remote-transport.mjs:174-224` | 149a adds the app's Windows binary and env on win32 only; the Mac run is unchanged. |
| Nothing about Windows OpenSSH is recorded | `grep -n "OpenSSH\|ssh.exe" docs/SDK-FACTS.md` → none | 149a is the probe. The facts come from Gunter's run (M-W1), not from the coder. |

## Behaviour

### 149a: the Windows mode of the transport probe (`scripts/probe-remote-transport.mjs`)

A1. New exports, pure, used by the ssh mode and by the tests:

- `WINDOWS_SSH_ENV_NAMES = ['SystemRoot', 'windir', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'ProgramData']`.
- `probeSshBinary(env, platform)`: `env.PROBE_SSH_BIN` when set and not empty. Otherwise on `win32`,
  `path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')`, else `'ssh'`.
- `probeSshEnv(env, platform)`: on `win32` only, a new object holding exactly the names `HOME`, `USER`, `SSH_AUTH_SOCK`, `LANG`, `PATH`
  and `WINDOWS_SSH_ENV_NAMES` that are defined in `env`. On every other platform it returns `env` itself, so the Mac run is unchanged.

A2. The ssh mode (`viaSsh`) spawns every ssh child (server, run, failure forms, cleanup) with `probeSshBinary(process.env,
process.platform)` and `{ env: probeSshEnv(process.env, process.platform) }`. `sshRefusal` and the exit code 2 stay as they are, on every
platform.

A3. On `win32` only, the ssh mode adds to `facts`:

- `binary` (the path used) and `envNames` (the sorted keys of the env given to ssh).
- `sshVersion`: the last stderr line of `<binary> -V`.
- `hostKeyUnknown`: `runFailure` with the options plus `-o UserKnownHostsFile=<tmp>\known_hosts -o GlobalKnownHostsFile=<tmp>\known_hosts`,
  where `<tmp>` is a `mkdtempSync(join(os.tmpdir(), 'claunes-t1w-'))` folder holding an empty `known_hosts`, removed in `finally`.
  Expected: exit 255 with a host-key line. That is the first-attach failure of a PC whose user never ran `ssh <target>`.
- `missingBinary`: spawn `<tmp>\no-ssh.exe` and record `error.code` from its `error` event (expected `ENOENT`).
- `quotedCommand`: `true` when the run through `exec nc -U "<dir>/s"` (the app's command form, double quotes included) passed the 1 MiB
  and frames check. That is the existing `bytesEqual && framesOk`, named for Windows' argument quoting.

A4. The usage line and the header comment name the Windows run:
`PROBE_SSH_TARGET=<target> node scripts/probe-remote-transport.mjs` from a normal PowerShell window (not a Claunes terminal tab: `sshRefusal`).

A5. `docs/SDK-FACTS.md`: one bullet under the T1 entries: "T1 on Windows (`probe-remote-transport.mjs` ssh mode on win32, slice 149a)
is **not run**: it needs Gunter's PC with a key login to the Mac mini (M-W1). Not in this file until then: whether
`%SystemRoot%\System32\OpenSSH\ssh.exe` with the env of `WINDOWS_SSH_ENV_NAMES` carries the frames unchanged, its exit codes for a
missing socket (1?) and an unknown host (255?), and the stderr line of an unknown host key." The coder never runs the real ssh.

### 149b: the Windows client

B1. **Device word** (`src/shared/device.ts`, new): `type Device = 'Mac' | 'PC'`, `deviceWord(windows: boolean): Device` returns `'PC'`
for true and `'Mac'` for false. Main uses `deviceWord(process.platform === 'win32')`; the renderer uses `deviceWord(isWindowsRenderer())`.

B2. **Client gate** (`src/main/remote/clientPlatform.ts`, new): `remoteClientSupported(platform = process.platform)` is true for
`'darwin'` and `'win32'`. `clientInstance.ts` (lines 197, 287, 291, 297, 304) and `watchInstance.ts:97` use it instead of
`remoteSupported`. The host keeps `remoteSupported()` in `hostInstance.ts` (darwin only, unchanged), so on Windows the host never
serves and the `Remote access` card stays hidden. The error text `Remote hosts need a Mac.` stays: it is unreachable on both supported
platforms.

B3. **ssh binary** (`src/main/remote/ssh.ts`): `sshBinary(env, testCopy, platform = process.platform)`. A test copy behaves as today on
every platform. A normal copy gets `windowsSshPath(env)` on win32 and `'ssh'` elsewhere. Then
`windowsSshPath(env) = path.win32.join(env['SystemRoot'] || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')`, with no PATH lookup and no
fallback (P5).

B4. **ssh env** (`src/main/remote/ssh.ts`): `WINDOWS_SSH_ENV_NAMES`, with the same 7 names as 149a A1 in the same order, and
`sshEnv(base, loginShellPath, platform = process.platform)`. On win32 it also copies each of those names that is defined in `base`.
Nothing else is copied, on any platform. A token or API key in `base` never reaches the child (decision 80).

B5. **spawnSsh** (`clientInstance.ts:127-136`) passes nothing new: the defaults of B3 and B4 take `process.platform`. The test-copy
`CLAUNES_FAKE_SSH_SOCKET` line stays.

B6. **Texts that name this side**: `device` comes from B1.

| Where | Today | After |
|---|---|---|
| `client.ts` `hostRefusedText`, `watch.ts` `refusedText` | `This Mac runs Claunes <a>, <h> runs <b>. Update both to the same version.` | `This <device> runs Claunes <a>, <h> runs <b>. Update both to the same version.` |
| `client.ts` ENOENT (`onEnded`) | `ssh was not found on this Mac.` | Mac: unchanged. PC: `ssh was not found on this PC. Turn on OpenSSH Client in Settings, System, Optional features.` |
| `watch.ts` `groups()` This-side group | `This Mac` | `This <device>` |
| `inline.ts` `nameOf(null)` | `This Mac` (`THIS_MAC`) | `This <device>`. `THIS_MAC` is removed (only `inline.ts` uses it). |
| `remoteModel.ts` `switchRowText` default, `switchMenu` first label | `This Mac` | `This <device>` |
| `remoteModel.ts` `switchConfirmText(null)` | `Switch to this Mac? The text you are writing is lost.` | `Switch to this <device>? …` |
| `remoteModel.ts` `localWaitingText` | `1 session on this Mac needs you` / `<n> sessions on this Mac need you` | `this <device>` in both |
| `RemoteSessionRoute.tsx:63` | `'This Mac'` | `` `This ${device}` `` |
| `RemoteHostsCard.tsx:47` | `…; this Mac's own sessions keep running.` | `…; this <device>'s own sessions keep running.` (the first sentence `Macs that run Claunes with Remote access on.` stays: hosts are Macs) |

The deps get `device?: Device` (default `'Mac'`) in `RemoteClientDeps` (`client.ts:16`), `RemoteWatchDeps` (`watch.ts:22`) and
`InlineDeps` (`inline.ts:36`). `clientInstance.ts` and `watchInstance.ts` pass `deviceWord(process.platform === 'win32')`. The
renderer functions in `remoteModel.ts` get a last parameter `device: Device = deviceWord(isWindowsRenderer())`.

B7. **Texts about who may attach**, the same on every platform (P3, P7):

| Where | Today | After |
|---|---|---|
| `client.ts` `hostRefusedText`, `watch.ts` `refusedText` | `<h> already has 4 Macs attached.` | `<h> already has 4 computers attached.` |
| `client.ts` `onEnded` | `<h> does not accept other Macs. Turn on Remote access in its Settings.` | `<h> does not accept other computers. Turn on Remote access in its Settings.` |
| `host.ts:184` | `Not available from another Mac.` | `Not available from another computer.` |
| `RemoteAccessCard.tsx:46` | `Lets your other Macs attach to this Mac through your own ssh and work with its sessions. Sessions here keep running when the other Mac sleeps. Needs Remote Login (System Settings, Sharing) on this Mac.` | `Lets your other Macs and Windows PCs attach to this Mac through your own ssh and work with its sessions. Sessions here keep running when the other computer sleeps. Needs Remote Login (System Settings, Sharing) on this Mac.` |
| `RemoteAccessCard.tsx:52` | `Let my other Macs attach to this Mac` | `Let my other computers attach to this Mac` |
| `accessModel.ts:7` | `Attach from another Mac with the target <t>`, `No Mac attached` | `Attach from another computer with the target <t>`, `Nothing attached` |

B8. **The `Remote hosts` card** (`RemoteHostsCard.tsx`): it shows when `useRemote().status.supported` is true. The `api.remote.serving()`
fetch and the `serving` state are removed from this card. On Windows only (`isWindowsRenderer()`), a `muted small` paragraph under the
description reads: `Needs a key login: run ssh <target> once in PowerShell. See the README.` (the text `<target>` literally, P8).

B9. **README**:

- In the 122c and 122d paragraphs (`README.md:689,693`) change the strings of B6 and B7, and "Mac only" for the `Remote hosts` card
  becomes "Mac and Windows".
- A new subsection after the 128b paragraph (`README.md:709`), `### Attach from a Windows PC (slice 149)`, with these PowerShell steps:
  1. OpenSSH Client is on (Settings, System, Optional features).
  2. The agent, in an administrator PowerShell: `Get-Service ssh-agent | Set-Service -StartupType Automatic; Start-Service ssh-agent`.
  3. `ssh-keygen -t ed25519`, then `ssh-add`.
  4. Put the key on the Mac:
     `type $env:USERPROFILE\.ssh\id_ed25519.pub | ssh <target> "mkdir -p ~/.ssh && cat >> ~/.ssh/authorized_keys"`.
  5. `ssh <target>` once, answer `yes` to the host key, and check that it logs in without a password.
  6. Add the host in Settings, `Remote hosts`.

  It also states: Claunes runs `%SystemRoot%\System32\OpenSSH\ssh.exe` and no other ssh. The PC and the Mac must run the same
  Claunes version. A Windows PC cannot be a host.

B10. `docs/slices/99-after-mvp.md:14`: the row becomes "Windows hosts". Its scope keeps the named pipe, icacls, the ssh server and the
PowerShell remote command, adds "A Windows client of a Mac host is slice 149.", and its open point drops "host, client or both".

## Interfaces

```ts
// src/shared/device.ts (new)
export type Device = 'Mac' | 'PC'
export function deviceWord(windows: boolean): Device

// src/main/remote/clientPlatform.ts (new)
export function remoteClientSupported(platform?: NodeJS.Platform): boolean

// src/main/remote/ssh.ts
export const WINDOWS_SSH_ENV_NAMES: readonly ['SystemRoot', 'windir', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'ProgramData']
export function windowsSshPath(env: NodeJS.ProcessEnv): string
export function sshEnv(base: NodeJS.ProcessEnv, loginShellPath: string | undefined, platform?: NodeJS.Platform): NodeJS.ProcessEnv
export function sshBinary(env: NodeJS.ProcessEnv, testCopy: boolean, platform?: NodeJS.Platform): string | null

// src/main/remote/client.ts, watch.ts, inline.ts: one optional dep each
interface RemoteClientDeps { /* … */ device?: Device }
interface RemoteWatchDeps { /* … */ device?: Device }
interface InlineDeps { /* … */ device?: Device }

// src/renderer/src/remote/remoteModel.ts: a trailing parameter on the four text functions
export function switchRowText(status: RemoteStatus, device?: Device): string
export function switchMenu(hosts: RemoteHostEntry[], status: RemoteStatus, device?: Device): Array<{ id: string | null; label: string; checked: boolean }>
export function switchConfirmText(name: string | null, device?: Device): string
export function localWaitingText(count: number, device?: Device): string | null
```

```js
// scripts/probe-remote-transport.mjs (149a)
export const WINDOWS_SSH_ENV_NAMES // the same 7 names
export function probeSshBinary(env, platform) // string
export function probeSshEnv(env, platform)   // object
```

`src/shared/contracts.ts` and `src/shared/remote.ts` do not change.

## Decisions

Followed: 80 (no secret into a child), 136 (Claunes reads no key and no `~/.ssh`), 1417-1441 (slice 122), 1439 (Mac-only, superseded
for the client side by P1 here), 1444 (exit codes), 1299 (x64 only), 1302 and 1478 (the Windows test bar), 1317 (private home on
Windows), 1475, 1490-1512 (127 and 128). New: 1643-1654 (P1-P12 below).

Asked in waldo's spec session, answered by Gunter for waldo, 2026-12-04 (decisions 1643-1654):

- **P1 Scope (decision 1643).** All client modes on Windows (attach, Remote section, inline) behind one new client gate. The host stays Mac-only.
  Not attach only.
- **P2 ssh env (decision 1644).** An allowlist: on win32 the Mac names plus SystemRoot, windir, USERPROFILE, USERNAME, HOMEDRIVE, HOMEPATH and
  ProgramData, proven by a probe. Not the full env minus secrets.
- **P3 Wording (decision 1645).** On Windows the client says `This PC` / `this PC`. Texts about who may attach become neutral ("computers") on every
  platform. The Mac's own client texts keep `Mac`.
- **P4 Proof (decision 1646).** Part a: a Windows mode of the transport probe that uses the app's binary and env. Part b: coded on the Mac with pure
  tests plus the report-only Windows CI job. No fake host on Windows. Gunter runs the real ssh and the real attach.
- **P5 ssh binary (decision 1647).** Always `%SystemRoot%\System32\OpenSSH\ssh.exe` on Windows, never `ssh` from PATH.
- **P6 Missing ssh (decision 1648).** `ssh was not found on this PC. Turn on OpenSSH Client in Settings, System, Optional features.`
- **P7 Host card (decision 1649).** `Lets your other Macs and Windows PCs attach to this Mac…`, `Let my other computers attach to this Mac`,
  `Attach from another computer with the target <t>`, `Nothing attached`.
- **P8 Setup help (decision 1650).** A README subsection with the PowerShell steps, plus one line on the `Remote hosts` card on Windows only.
- **P9 Release (decision 1651).** A release follows 149b, so the mini, the Mac and the PC run the same version for M-W2.
- **P10 Manual steps (decision 1652).** Gunter, recorded "Gunter for waldo", not blocking. If M-W1 contradicts B3, B4 or the exit-code rule, he
  reports it to waldo and a follow-up fixes it.
- **P11 Cut (decision 1653).** Two parts: 149a probe, 149b the whole client (main, renderer, README).
- **P12 Order (decision 1654).** `notWith: 134a` (both edit `host.ts`). 149a may run any time.

## Tests (Red first)

149a, `tests/probeRemoteWindows.test.ts` (pure, every platform; imports the three exports from `scripts/probe-remote-transport.mjs`):

- `probeSshBinary({ SystemRoot: 'D:\\Win' }, 'win32')` → `'D:\\Win\\System32\\OpenSSH\\ssh.exe'`; `probeSshBinary({}, 'win32')` →
  `'C:\\Windows\\System32\\OpenSSH\\ssh.exe'`.
- `probeSshBinary({ PROBE_SSH_BIN: 'X:\\fake.exe', SystemRoot: 'D:\\Win' }, 'win32')` → `'X:\\fake.exe'`; `probeSshBinary({}, 'darwin')` → `'ssh'`.
- `probeSshEnv(e, 'win32')`, with `e` holding all 12 allowed names plus `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `GH_TOKEN` and
  `TEMP` → its keys sorted equal the 12 allowed names sorted, and none of the four others is present.
- `probeSshEnv(e, 'darwin')` returns `e` itself (`toBe`).
- `WINDOWS_SSH_ENV_NAMES` equals the 7 names in the order of A1.

149b, `tests/remoteWindowsClient.test.ts` (pure, every platform):

- `remoteClientSupported('darwin')` and `('win32')` → true; `('linux')` → false. `remoteSupported('win32')` (hostInstance) → false.
- `sshBinary({ SystemRoot: 'D:\\Win' }, false, 'win32')` → `'D:\\Win\\System32\\OpenSSH\\ssh.exe'`;
  `sshBinary({ PATH: 'C:\\Git\\usr\\bin' }, false, 'win32')` → `'C:\\Windows\\System32\\OpenSSH\\ssh.exe'` (PATH not used);
  `sshBinary({}, false, 'darwin')` → `'ssh'`.
- `sshBinary({ CLAUNES_REMOTE_SSH: 'X:\\f.exe' }, true, 'win32')` → `'X:\\f.exe'`; `sshBinary({}, true, 'win32')` → null.
- `sshEnv(e, undefined, 'win32')`, with `e` as in the 149a test → keys equal the 12 names; `ANTHROPIC_API_KEY` absent; `PATH` is `e.PATH`.
- `sshEnv(e, '/login/path', 'darwin')` → keys exactly `HOME, USER, SSH_AUTH_SOCK, LANG, PATH`; `PATH === '/login/path'`; `SystemRoot` absent.
- `WINDOWS_SSH_ENV_NAMES` (ssh.ts) deep-equals `WINDOWS_SSH_ENV_NAMES` of the probe script (one list, two copies, kept equal).
- A client from `createRemoteClient` with the fake child of `tests/remoteFakeChild.ts` and `device: 'PC'`, whose spawn child emits
  `error` `{ code: 'ENOENT' }` → status error `ssh was not found on this PC. Turn on OpenSSH Client in Settings, System, Optional features.`;
  the same with no `device` → `ssh was not found on this Mac.`
- The same client and a `refused` frame `versions differ` → `This PC runs Claunes <a>, Mini runs <b>. Update both to the same version.`
- A watch from `createRemoteWatch` with `device: 'PC'` (the rig of `tests/remoteWatchClient.test.ts`), `sync([host a], null)`, then
  `groups([])` → the first group is `{ hostId: null, name: 'This PC' }`.
- The same watch with `setFull('a')`, whose full child answers a `refused` frame `versions differ` → `onFull` is called with an error
  starting `This PC runs Claunes` (the refusal text reaches the user only through the full connection, `watch.ts:372`).
- `createInline` with `device: 'PC'`, `set({ hostId: null, sessionId: 's' })` → the emitted state's `name` is `This PC`.

149b, `tests/remoteDeviceWording.test.ts` (pure, every platform):

- `deviceWord(true)` → `'PC'`, `deviceWord(false)` → `'Mac'`.
- `switchRowText(detachedStatus, 'PC')` → `This PC`; `switchMenu([], status, 'PC')[0].label` → `This PC`;
  `switchConfirmText(null, 'PC')` → `Switch to this PC? The text you are writing is lost.`; `localWaitingText(2, 'PC')` →
  `2 sessions on this PC need you`; each called without `device` still gives `Mac` (navigator missing).
- `accessLines(serving({ clients: 0 }))` → `['Attach from another computer with the target waldo@mini', 'Nothing attached']`.
- Source checks (read the file as text, as `tests/remoteAccessCard.test.ts:37` does):
  - `RemoteHostsCard.tsx` contains `status.supported`, `Needs a key login: run ssh <target> once in PowerShell. See the README.`,
    `isWindowsRenderer()`, and not `serving.supported`.
  - `RemoteSessionRoute.tsx` does not contain `'This Mac'`.
  - `inline.ts` does not contain `THIS_MAC`.
  - `clientInstance.ts` and `watchInstance.ts` do not contain `remoteSupported(`.
  - `host.ts` contains `Not available from another computer.`

Changed literals in existing tests (149b edits, no new assertions): `tests/remoteClient.test.ts:153,190,201` (4 computers,
other computers), `tests/remoteStartAttached.test.ts:40`, `tests/remoteInlineView.test.ts:225`, `tests/remoteInlinePromote.test.ts:148`,
`tests/remoteRoundTrip.test.ts:95`, `tests/remoteHost.test.ts:148,150`, and `tests/remoteAccessCard.test.ts:12,16,37` (the strings of B7).
`tests/remoteClient.test.ts:179` keeps `ssh was not found on this Mac.`

**Mutation (149b):** in `sshEnv`, change the win32 branch to copy every key of `base` (`return { ...base }` on win32). Then
`tests/remoteWindowsClient.test.ts` "sshEnv(e, undefined, 'win32')" must fail on `ANTHROPIC_API_KEY`. Second, optional: make
`remoteClientSupported` return `platform === 'darwin'`, and the `('win32') → true` test fails.

**Mutation (149a):** make `probeSshEnv` return `env` on win32 too. The "probeSshEnv(e, 'win32')" test fails.

## Smoke

The coder runs on this Mac only: never a real ssh, the running app or `/Applications`. Build once with
`scripts/build-app-copy.sh --adhoc` and use the bundle it prints as `B`.

- 149a: `node scripts/probe-remote-transport.mjs --local` still prints `"ok":true`.
  `PROBE_SSH_TARGET=x CLAUNES_AGENTS_SESSION=1 node scripts/probe-remote-transport.mjs` still exits 2 with the refusal.
- 149b, the Mac is unchanged except the wording: the host copy
  `H=$(mktemp -d); CLAUNES_HOME=$H CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_HOST=1 SMOKE_KEEP=1 SMOKE_APP="$B" scripts/smoke.sh 9341`.
  The client copy:
  `C=$(mktemp -d); CLAUNES_HOME=$C CLAUNES_FAKE_SDK=1 CLAUNES_REMOTE_SSH="$PWD/scripts/fake-ssh.sh" CLAUNES_FAKE_SSH_SOCKET="$H/remote/host.sock" SMOKE_KEEP=1 SMOKE_APP="$B" scripts/smoke.sh 9342`.
  Through port 9342:
  - Settings shows `Remote hosts`.
  - Through port 9341, the host copy's Settings shows `Let my other computers attach to this Mac` and, once attached, `1 attached`.
  - In the client copy, add `Test-Mini` (target `test@mini`) and attach: the sidebar reads `On Test-Mini`, and the switch menu's first
    item reads `This Mac`.
  - Stop each copy by its own pid.

### Manual steps for Gunter (for waldo, not blocking)

- **M-W1** (after 149a lands): on the PC do steps 1-5 of B9 against the Mac mini. Then, from a normal PowerShell (not a Claunes
  terminal tab), run `$env:PROBE_SSH_TARGET='<target>'; node scripts/probe-remote-transport.mjs`. The JSON line goes into
  `docs/SDK-FACTS.md` under T1 on Windows, replacing the "not run" bullet of A5. If `ok` is false, if `envNames` was not enough, or if
  `missingSocket.exitCode` is not 1 or `unknownHost.exitCode` is not 255: report to waldo (P10).
- **M-W2** (after 149b and the release of P9): the same release on the mini and the PC; Remote access on, on the mini.
  - On the PC, Settings shows `Remote hosts` with the key-login line and no `Remote access` card.
  - Add the mini. The switch reads `This PC`; attach, and it reads `On <name>` with the mini's sessions.
  - Start a session on the mini from the PC and answer its permission card. Back on `This PC`, the Remote section lists the mini's
    open sessions. Click one: it opens inline with `● <name>`.
  - Unplug the network for a minute: the badge reads `Reconnecting…` and comes back.
  - Stop the `ssh-agent` service once: attaching reads `Could not reach <name>.` with ssh's last line as its detail.
- **M-W3** (with M-W2, Windows smoke of the cards): `CLAUNES_HOME=<scratch> node scripts/smoke-windows.mjs latest 9341` on a 149b build.
  The window text holds `Remote hosts` and `Needs a key login`, and does not hold `Remote access`.

## Files

Owned: `src/shared/device.ts`, `src/main/remote/clientPlatform.ts` (149b); `tests/probeRemoteWindows.test.ts` (149a);
`tests/remoteWindowsClient.test.ts`, `tests/remoteDeviceWording.test.ts` (149b).

Edited:
- 149a: `scripts/probe-remote-transport.mjs` (A1-A4); `docs/SDK-FACTS.md` (one bullet, A5); `docs/slices/STATUS.md` (its row).
- 149b:
  - `src/main/remote/ssh.ts` (B3, B4).
  - `client.ts`, `watch.ts`, `inline.ts` (the `device` dep and the texts of B6 and B7).
  - `host.ts` (line 184 only).
  - `clientInstance.ts`, `watchInstance.ts` (the gate and passing `device`).
  - The renderer files of B6-B8.
  - The test literals listed under Tests.
  - `README.md` (B9), `docs/slices/99-after-mvp.md` (B10), `docs/slices/STATUS.md` (its row).

Not touched: `src/main/remote/hostInstance.ts`, `src/shared/contracts.ts`, `src/shared/remote.ts`, `src/main/index.ts`,
`tests/windows-known-failures.txt`.

## Done when

`npm test`, `npm run typecheck` and `npm run build` pass on the Mac. The report-only Windows CI job shows the new test files passing.
The smoke passed. README and `STATUS.md` are updated. `claunes-reviewer` returned LAND. Landed through a PR. Then a release (P9).
M-W1 to M-W3 by Gunter do not block landing.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (Windows OpenSSH is unrecorded: 149a is the probe, and 149b depends on nothing it would find except through P10.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
