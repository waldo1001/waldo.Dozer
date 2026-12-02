---
slice: 135
title: Start a session on another Mac from a space
parts: 135a, 135b
depends: 134b
owns.135a: src/main/db/migrations/017_space_remote_folder.ts, src/main/remote/startDialog.ts, tests/spaceLinksDb.test.ts, tests/remoteStartDialog.test.ts
edits.135a: src/main/db/migrations/index.ts, src/main/db/repositories.ts, src/main/remote/inline.ts, src/main/remote/watchInstance.ts, src/main/ipc/remote.ts, src/shared/contracts.ts, docs/slices/STATUS.md
owns.135b: src/renderer/src/remote/StartOnHostDialog.tsx, src/renderer/src/remote/startOnHostModel.ts, src/renderer/src/remote/useSpaceLinks.ts, tests/startOnHostModel.test.ts, tests/startOnHostView.test.ts
edits.135b: src/renderer/src/remote/spaceMatch.ts, src/renderer/src/remote/RemoteFolderPicker.tsx, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/remote/RemoteSection.tsx, src/renderer/src/remote/remote.css, tests/spaceMatch.test.ts, README.md, docs/slices/STATUS.md
---

# Slice 135: Start a session on another Mac from a space

`queued`. Depends on: 134b (done). Decisions: 77, 78, 88, 1421, 1497, 1502-1512, 1551-1565; P1-P12 below are decisions 1567-1578. Changes decision 1511 (P1).
Two parts, strictly in order (P12): 135a (main), 135b (renderer).

## Goal

In a window that shows This Mac, the `…` menu of a local space offers `New session on MacMini1…`. A small dialog finds the matching folder
on the mini (remembered, else matched like slice 134, else picked), lets you pick one of the mini's profiles, and Start creates the session
there and opens it inline, empty, so you type the first message as in a local new session. The folder used is remembered per space and Mac.

Out of scope, by name: a first message in the dialog (P6); a `Run on` choice in the New session dialog (P1); items while attached (P10);
starting on This Mac from an attached window; chats (`sessions:startChat`), schedules or handovers on another Mac; removing a remembered
folder (no hard deletes; a new pick replaces it).

## Verified against the code (2026-12-02, commit 44d1a82)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A new local session is `api.sessions.start({ profileId, projectPath })`, the first message comes after | `src/renderer/src/overview/NewSessionDialog.tsx:80` | The remote start calls the same `sessions:start` on the mini |
| `sessions:start`, `sessions:spaces`, `sessions:listFolders`, `profiles:list`, `accounts:list` are class `forwarded` | `src/shared/remoteClasses.ts:22-25` | A full client may invoke them; no host change |
| A watch client may invoke only `sessions:listOpen` | `src/main/remote/host.ts:40, 164`; decision 1497 | The dialog uses a full connection (P5); 1497 unchanged |
| The watch holds one full connection: `setFull(hostId \| null)` swaps the host's connection kind; `invoke(hostId, …)` rejects with `Not connected to <name>.` unless that host's full connection is live | `src/main/remote/watch.ts:613-622, 624-631` | `startDialog` drives `setFull` and calls `invoke` |
| `onFull(host, state, error)`: `open` when the full connection is live, `reconnecting`, `failed` after 4 failed tries (`<name> is not reachable.`) or on a refusal; `swap` clears the dedupe so `open` is told again after a switch; a demoted host gets no event | `src/main/remote/watch.ts:17, 159-170, 236-246, 485, 518-520` | The dialog waits for `open` or `failed`, no timer of its own; the demoted inline host needs `inline.suspend()` |
| `watchInstance` passes `onFull` to `inlineInstance()?.onFull` only | `src/main/remote/watchInstance.ts:96` | 135a forwards it to the start dialog too |
| `inline.set(target)` promotes the target's host; setting the same target again only re-emits | `src/main/remote/inline.ts:101-123` | After Start the renderer awaits `remote.setInline` before `remote.dialogEnd` |
| The `remote` IPC group is class `local` (`remote:*`) | `src/main/ipc/remote.ts:7-36`; `src/shared/remoteClasses.ts:9` | New methods go in that group, never forwarded |
| `projects` rows are never deleted; removal flags them | `src/main/db/repositories.ts:313-326`; `src/main/spaces/deleteSpace.ts:55`; CLAUDE.md "No hard deletes" | The link table is upsert only; no delete path |
| Migrations end at 016 | `ls src/main/db/migrations` (`016_space_favorite.ts`, `index.ts:17, 36`) | New `017_space_remote_folder.ts` |
| Since 134a the mini's `sessions:spaces` carries `originKey` per space | `src/main/spaces/service.ts` (134a, decisions 1555, 1557) | The dialog matches the local space against the mini's spaces with 134's `matchSpace` |
| `matchSpace(spaces, remoteFolder, originKey)` and `mergeRemote(spaces, groups, attached)` | `src/renderer/src/remote/spaceMatch.ts:30, 45` | Reused; `mergeRemote` gets an optional `links` argument (P11) |
| `RemoteFolderPicker` lists through `api.sessions.listFolders(target)` (routed to the host only while attached) | `src/renderer/src/remote/RemoteFolderPicker.tsx:13-31` | It gets an optional `list` prop for a host the window does not show |
| `startableProfiles(profiles, accounts)` is the local dialog's profile rule | `src/renderer/src/overview/profileFilters.ts:4` | Applied to the mini's profiles and accounts |
| The space menu has `FolderActionItem`s with a `disabledTitle` | `src/renderer/src/spaces/SpacesSection.tsx:107-108` | The new items follow that pattern |
| A remote row opens with `openRemoteRow(target, status, select)`; `useRemoteOpen()` must not be called twice | `src/renderer/src/remote/inlineModel.ts:38`; slice 134 verification table | The dialog uses `openRemoteRow` |

## Behaviour

### Part 135a (main)

1. **Table** (`017_space_remote_folder.ts`): `CREATE TABLE IF NOT EXISTS space_remote_folders (space_path TEXT NOT NULL, host_id TEXT NOT NULL,
   remote_path TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (space_path, host_id))`. Idempotent like 016.
2. **Repository** (`repositories.ts`, `spaceLinks`): `list(): SpaceLink[]` (ordered by `space_path`, `host_id`) and
   `set(spacePath, hostId, remotePath, at)` as `INSERT … ON CONFLICT(space_path, host_id) DO UPDATE SET remote_path, updated_at`. No delete.
3. **Start dialog** (`src/main/remote/startDialog.ts`, `createStartDialog(deps)`, pure of Electron; deps: `watch: Pick<RemoteWatch,
   'setFull' | 'invoke'>`, `inline: Pick<Inline, 'target' | 'suspend'>`, `hostName(id)`, `links: { set(...) }`, `now()`):
   - `open(hostId)`: remembers `dialogHost = hostId`; if the inline target is on another host (non-null, `!== hostId`), `inline.suspend()`
     (P9); `watch.setFull(hostId)`. Resolves when `onFull(host, 'open')` arrives for `hostId` (or at once when the last state seen for it is
     `open` and the inline target is on `hostId`); rejects with the `failed` error text. A second `open` while one waits rejects the first with
     `Cancelled.`.
   - `onFull(host, state, error)`: records the last state per host; settles a waiting `open`.
   - `call(hostId, channel, args)`: rejects with `Not connected to <name>.` unless `dialogHost === hostId`; else `watch.invoke(hostId, …)`.
   - `start(hostId, input: { spacePath, profileId, projectPath })`: `call(hostId, 'sessions:start', [{ profileId, projectPath }])`; on
     success `links.set(spacePath, hostId, projectPath, now())` and returns the summary; on failure rejects with the mini's error text and
     stores nothing.
   - `end()`: `dialogHost = null`; `watch.setFull(t && t.hostId !== null ? t.hostId : null)` with `t = inline.target()`.
4. **Inline** (`inline.ts`): `suspend()`: when the current target is on a host, `emit('reconnecting', hostId, null)`; else nothing. A later
   `onFull(host, 'open')` of that host (after `end`) emits `open` as today.
5. **IPC** (`ipc/remote.ts`, all class `local`), each validates its arguments (`Unknown host.` for a non-string id):
   `dialogOpen(hostId)`, `dialogEnd()`, `hostSpaces(hostId)` (`sessions:spaces`), `hostProfiles(hostId)` (`{ profiles, accounts }` from
   `profiles:list` and `accounts:list`), `hostFolders(hostId, path)` (`sessions:listFolders`), `startOnHost(hostId, input)`, `spaceLinks()`.
   `watchInstance.ts` builds the start dialog beside the inline registry and forwards `onFull` to both.

### Part 135b (renderer)

6. **Menu items** (`SpacesSection.tsx`, space menu, after `Open in VS Code`), only while `useRemote().status.showsHost === false` (P10): one
   item per configured host, label `New session on <name>…`. Enabled when that host's Remote group (`useOverview().remoteGroups`) has
   `state === 'open'`; else disabled with title `<name> is not reachable.` (`unreachable`) or `Connecting to <name>…` (`connecting`) (P8).
   Click: close the menu, open `StartOnHostDialog` for `{ space, hostId, hostName }`.
7. **Dialog** (`StartOnHostDialog.tsx`), title `New session on <name>`, buttons `Cancel` and `Start`:
   1. On mount `api.remote.dialogOpen(hostId)`, showing `Connecting to <name>…`. A rejection shows its text (e.g. `<name> is not
      reachable.`) and only `Close`.
   2. Then `hostSpaces`, `hostProfiles` and `useSpaceLinks()` in parallel; `resolveFolder` (rule 8) gives the folder or opens the picker.
   3. Line `Folder on <name>: <path>` with button `Change…` (opens `RemoteFolderPicker` with `list={(p) => api.remote.hostFolders(hostId, p)}`).
   4. `Profile` select over `startableProfiles(profiles, accounts)` of the mini, preselected by rule 9. None startable:
      `No profile on <name> can start a session.` and `Start` disabled. `Start` is also disabled without a folder or a profile.
   5. `Start`: `api.remote.startOnHost(hostId, { spacePath: space.path, profileId, projectPath: folder })` → `await
      api.remote.setInline({ hostId, sessionId: summary.id })` → `openRemoteRow({ hostId, sessionId: summary.id }, status, select)` →
      `useSpaceLinks().refresh()` → close → `api.remote.dialogEnd()`. A failure shows the error text under the buttons; the dialog stays.
   6. `Cancel`, Escape or `Close`: close → `api.remote.dialogEnd()`.
8. **Folder** (`startOnHostModel.ts`, `resolveFolder(space, hostId, links, miniSpaces, folderExists)`), in order (P2):
   1. A link for `(space.path, hostId)`: when `folderExists(remotePath)` it is used; else the picker opens with the note
      `<remotePath> is no longer on <name>.` (P7).
   2. `matchSpace(miniSpaces, space.path, space.originKey ?? null)` (slice 134's rules, the mini's spaces as candidates): a path is used.
   3. Else the picker opens at the mini's home (`start = null`), no note.
   `folderExists(p)`: `hostFolders(hostId, parent of p)` lists an entry named `folderName(p)`; a rejection counts as missing.
9. **Profile** (`startOnHostModel.ts`, `preselectProfile(folder, miniSpaces, startable)`): the mini space with `path === folder`: its
   `defaultProfileId`, else its `lastProfileId`, when that id is in `startable`; else `null` (P3).
10. **Links in the merge** (P11, `spaceMatch.ts`): `mergeRemote(spaces, groups, attached, links = [])`. Before `matchSpace`, a link with
    `hostId === group.hostId` and `folderKey(link.remotePath) === folderKey(session.projectPath)` whose space is not hidden wins.
    `SpacesSection` and `RemoteSection` pass `useSpaceLinks().links`.
11. **Links store** (`useSpaceLinks.ts`): module-level list loaded once with `api.remote.spaceLinks()`, `refresh()` reloads it, every user
    re-renders.
12. **Picker** (`RemoteFolderPicker.tsx`): optional prop `list?: (path: string | null) => Promise<RemoteFolderList>`; default
    `api.sessions.listFolders`. Nothing else changes.
13. **CSS** (`remote.css`): `.soh-note` (muted, 12px) for the folder note and the error line. No other rule.

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
/** Slice 135 (P2, P4): the folder on another Mac remembered for a local space. */
export interface SpaceLink { spacePath: string; hostId: string; remotePath: string; updatedAt: IsoDate }
// in api.remote:
    /** Slice 135 (P5): holds a full connection to this host for the start dialog; resolves when it is live, rejects with the reason. */
    dialogOpen(hostId: string): Promise<void>
    /** Slice 135: ends the dialog's hold; the full connection goes back to the inline session's Mac (or none). */
    dialogEnd(): Promise<void>
    hostSpaces(hostId: string): Promise<Space[]>
    hostProfiles(hostId: string): Promise<{ profiles: Profile[]; accounts: Account[] }>
    hostFolders(hostId: string, path: string | null): Promise<RemoteFolderList>
    /** Slice 135: `sessions:start` on that Mac; on success the folder is remembered for `spacePath`. */
    startOnHost(hostId: string, input: { spacePath: string; profileId: ProfileId; projectPath: string }): Promise<SessionSummary>
    spaceLinks(): Promise<SpaceLink[]>

// src/main/remote/startDialog.ts
export interface StartDialog {
  open(hostId: string): Promise<void>
  end(): void
  onFull(host: RemoteHostEntry, state: FullState, error: string | null): void
  call(hostId: string, channel: string, args: unknown[]): Promise<unknown>
  start(hostId: string, input: { spacePath: string; profileId: string; projectPath: string }): Promise<SessionSummary>
}
export function createStartDialog(deps: StartDialogDeps): StartDialog

// src/main/remote/inline.ts, in Inline
  /** Slice 135 (P9): the start dialog took the full connection to another Mac: the inline view shows Reconnecting. */
  suspend(): void

// src/renderer/src/remote/startOnHostModel.ts
export type FolderResult = { kind: 'folder'; path: string } | { kind: 'pick'; note: string | null }
export function resolveFolder(space: Space, hostId: string, hostName: string, links: readonly SpaceLink[], miniSpaces: readonly Space[], folderExists: (path: string) => Promise<boolean>): Promise<FolderResult>
export function preselectProfile(folder: string, miniSpaces: readonly Space[], startable: readonly Profile[]): ProfileId | null
export function menuItemState(group: RemoteOpenGroup | undefined, name: string): { enabled: boolean; title: string | null }

// src/renderer/src/remote/spaceMatch.ts
export function mergeRemote(spaces: readonly Space[], groups: readonly RemoteOpenGroup[], attached: boolean, links?: readonly SpaceLink[]): RemoteMerge
```

## Decisions

Follows 77, 78 (spaces), 88 (default profile, local only), 1421 (one Mac per window), 1497 (watch channels unchanged), 1502-1510 (inline),
1551-1565 (slice 134). New, asked of waldo on 2026-12-02 (released as decisions 1567-1578):

- **P1** (decision 1567) Starting on another Mac is an item `New session on <name>…` per configured Mac in a local space's `…` menu, opening its own dialog; the local `+` stays This Mac. Changes decision 1511. waldo: as recommended.
- **P2** (decision 1568) The folder on the Mac: the remembered one, else the Mac's own spaces matched with slice 134's rules, else the remote folder picker; the folder used is remembered per space and Mac. For every space, not only favorites. waldo: as recommended.
- **P3** (decision 1569) The profile list is the Mac's startable profiles, preselected with the Mac space's default profile, else its last used one, else none. waldo: as recommended.
- **P4** (decision 1570) Remembered folders are stored in Claunes' own database (space path, Mac id, folder). waldo: as recommended.
- **P5** (decision 1571) While the dialog is open it holds a full connection to that Mac (as an inline session does) and gives it back when it closes; decision 1497 stays. waldo: as recommended.
- **P6** (decision 1572) The dialog has a folder line with `Change…`, a profile select and Start; Start creates the session and opens it inline, empty. waldo: as recommended.
- **P7** (decision 1573) A remembered folder that is gone opens the picker with `<path> is no longer on <name>.`; the new pick replaces it. waldo: as recommended.
- **P8** (decision 1574) While the Mac is not reachable the item is disabled with the reason as tooltip. waldo: as recommended.
- **P9** (decision 1575) The dialog takes the one full connection; an inline chat of another Mac shows `Reconnecting…` until the dialog closes. waldo: as recommended.
- **P10** (decision 1576) No `New session on …` items while the window is attached. waldo: as recommended.
- **P11** (decision 1577) A remembered folder counts as a match for that space and Mac in slice 134's merge, before the origin and name rules. waldo: as recommended.
- **P12** (decision 1578) Two parts in order: 135a (main) then 135b (renderer). waldo: as recommended.

## Tests (Red first)

### 135a

- `tests/spaceLinksDb.test.ts` L1: temp db, migrate: table `space_remote_folders` exists; migrating twice does not throw.
- L2: `set('/l/x','h1','/r/x','t1')` then `set('/l/x','h1','/r/y','t2')` → `list()` is one row `{ spacePath:'/l/x', hostId:'h1', remotePath:'/r/y', updatedAt:'t2' }`.
- L3: rows for two hosts of one space are both listed, ordered by host id.
- `tests/remoteStartDialog.test.ts` (fake watch recording `setFull`, fake inline) D1: `open('h1')` calls `setFull('h1')`; `onFull(h1,'open')` resolves it.
- D2: `onFull(h1,'failed','MacMini1 is not reachable.')` rejects `open('h1')` with that text.
- D3: inline target `{hostId:'h2'}`, `open('h1')` → `inline.suspend()` called once; inline target on `h1` → not called.
- D4: inline target on `h1`, last seen `open` for `h1`: `open('h1')` resolves without a new `onFull`.
- D5: `call('h2', …)` while the dialog holds `h1` → rejects `Not connected to MacMini2.`.
- D6: `start('h1', {spacePath:'/l/x', profileId:'p', projectPath:'/r/x'})` with `invoke` resolving a summary → `links.set('/l/x','h1','/r/x', now)` called, summary returned; `invoke` rejecting `boom` → rejects `boom`, `links.set` not called.
- D7: `end()` with inline target `{hostId:'h2'}` → `setFull('h2')`; with target `{hostId:null}` or none → `setFull(null)`.
- D8: a second `open('h1')` while the first waits → the first rejects `Cancelled.`.
- D9: `inline.suspend()` (real `createInline`) with a host target emits `{ state:'reconnecting', hostId }`; with a This Mac target emits nothing.

**Mutation 135a:** in `startDialog.start`, call `links.set` before `invoke` resolves; D6's failure case must fail.

### 135b

- `tests/startOnHostModel.test.ts` S1: link `/r/x` exists → `{kind:'folder', path:'/r/x'}`.
- S2: link `/r/x` missing (`folderExists` false) → `{kind:'pick', note:'/r/x is no longer on MacMini1.'}`.
- S3: no link, mini space with the same `originKey` → that path.
- S4: no link, no origin match, one mini space with the same name → that path; two → `{kind:'pick', note:null}`.
- S5: `preselectProfile('/r/x', [{path:'/r/x', defaultProfileId:'p2', lastProfileId:'p1'}], [p1,p2])` → `'p2'`; default not startable → `'p1'`; neither → `null`.
- S6: `menuItemState({state:'open'}, 'MacMini1')` → enabled; `unreachable` → `{enabled:false, title:'MacMini1 is not reachable.'}`; `connecting` → `'Connecting to MacMini1…'`; `undefined` → disabled, `'MacMini1 is not reachable.'`.
- `tests/spaceMatch.test.ts` (edit) K1: a link `('/l/a','h1','/r/z')` and a session in `/r/z` with no origin or name match → in `bySpace['/l/a']`; the same link with space `/l/a` hidden → leftover.
- K2: a link for host `h2` does not apply to a session of `h1`.
- `tests/startOnHostView.test.ts` V1: source of `SpacesSection.tsx` contains `New session on ${` and `showsHost`; and `menuItemState(`.
- V2: source of `StartOnHostDialog.tsx`: `setInline(` appears before `openRemoteRow(`, and `dialogEnd(` appears in the Start path after both; `dialogEnd(` also in the cancel path.
- V3: `RemoteFolderPicker` source: `list ?? api.sessions.listFolders` (or an equivalent default) and the prop `list?:`.

**Mutation 135b:** in `resolveFolder`, skip the `folderExists` check of the link; S2 must fail.

## Smoke

135a and 135b each:

```
CLAUNES_HOME=$(mktemp -d) CLAUNES_FAKE_SDK=1 scripts/smoke.sh
```

A smoke copy has no remote host: it proves the app starts with migration 017 and (135b) that the space menu renders without `New session on`
items. The remote path is covered by D1-D9, S1-S6, K1-K2 and the manual steps. No `~/.claude`, no real account, no `/Applications`, never the
running app.

### Manual steps for waldo (after 135b, both Macs on builds with 135)

1. On the laptop, `…` of a space that is also a repo on the mini → `New session on MacMini1…`: the dialog shows the mini's folder and a
   profile; Start opens the new chat inline; it shows inside that space with `MacMini1`.
2. A space the mini does not have: the picker opens; pick a folder; Start; next time the dialog shows that folder at once.
3. Move that folder on the mini: the dialog opens the picker with `… is no longer on MacMini1.`.
4. Mini off: the item is greyed with `MacMini1 is not reachable.`.
5. Attached to the mini: no `New session on …` items.

## Files

- 135a owned: `src/main/db/migrations/017_space_remote_folder.ts`, `src/main/remote/startDialog.ts`, `tests/spaceLinksDb.test.ts`,
  `tests/remoteStartDialog.test.ts`. Edits: `migrations/index.ts` (one line), `repositories.ts` (`spaceLinks`), `inline.ts` (`suspend`),
  `watchInstance.ts` (build and forward), `ipc/remote.ts` (rule 5), `contracts.ts` (`SpaceLink`, api methods), `STATUS.md`.
- 135b owned: `src/renderer/src/remote/StartOnHostDialog.tsx`, `startOnHostModel.ts`, `useSpaceLinks.ts`, `tests/startOnHostModel.test.ts`,
  `tests/startOnHostView.test.ts`. Edits: `spaceMatch.ts` (links), `RemoteFolderPicker.tsx` (`list`), `SpacesSection.tsx` (items, dialog,
  links), `RemoteSection.tsx` (links), `remote.css` (`.soh-note`), `tests/spaceMatch.test.ts` (K1-K2), `README.md` (one paragraph), `STATUS.md`.

## Done when

Per part: `npm test`, `npm run typecheck`, smoke green; its `STATUS.md` row `done`; `claunes-reviewer` returns LAND; landed through a PR
after `CI` (decision 1535). 135b only after 135a is `done`.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
