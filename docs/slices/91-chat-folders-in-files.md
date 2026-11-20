---
slice: 91
title: Chat folders and file links in the Files panel
parts: 91a, 91b
depends: 17, 47
owns.91a: tests/filesChatFolders.test.ts
edits.91a: src/shared/chatPaths.ts, src/main/files/boundary.ts, src/main/files/service.ts, src/main/sessions/devFakeSdk.ts, src/shared/contracts.ts, tests/chatPaths.test.ts, tests/filesBoundary.test.ts
owns.91b: src/renderer/src/panel/files/chatRoots.ts, src/renderer/src/chat/docLink.ts, tests/panelChatRoots.test.ts
edits.91b: src/renderer/src/panel/files/FilesTab.tsx, src/renderer/src/chat/Markdown.tsx, src/renderer/src/panel/panel.css, tests/panelMarkdownPath.test.ts
---

# Slice 91: Chat folders and file links in the Files panel

`queued`, released by waldo 2026-11-20 (decisions 1057-1069). Depends on: 17 (Files tab, decisions 133-154), 47 (`files.service` shape). Decisions: 133-137, 151, 153, 154, 238, 1057-1069. Owns: see the frontmatter.

## Goal

A folder path in the chat (`~/alrunner-watch/stability-prompts/merge/`, `src/main/files/`) opens as a folder in the Files tab instead of
"This file no longer exists.", and a `file:///...` link in an agent reply opens its file like a plain path does. A folder outside the project
shows as a root in a new "From the chat" section, browsable below it; a project folder expands in the project tree. Links inside a
previewed Markdown file open in the same panel. Reported by waldo from `claunes://session/6e550a7a-5029-4642-8368-d41ec3db36d6`, entry 1265.

Out of scope: making code spans inside a previewed Markdown file clickable; remembering "From the chat" roots across a panel close or a
restart; `Open in VS Code` for outside folders; any change to which locations decision 136 refuses; whitespace in plain markdown link targets
or code spans; a history for Back.

## Verified against the code (2026-11-20, 3f536fd)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A chat click always opens a preview: `target` → `openPreview(target.ref.path, target.ref.line)` | `src/renderer/src/panel/files/FilesTab.tsx:152-157` | 91b routes the click through a `read` first and branches on the answer. |
| `openRegular` returns `null` on `EISDIR`, so `read` of a folder answers `kind: 'none', reason: 'missing'` | `src/main/files/regular.ts:28`, `src/main/files/service.ts:313-314` | 91a answers a folder with `reason: 'folder'` before the open. |
| The preview shows "This file no longer exists." for every `none` that is not `binary` or `too_large` | `FilesTab.tsx:290` | The text stays for a real missing file. |
| `list` passes `allowGranted = false`, so only project folders can be listed | `service.ts:278` | 91a passes `true`. |
| A grant matches only its exact real path | `src/main/files/boundary.ts:89` (`context.grants.has(realPath)`) | 91a adds `grantRoots` for subtrees. |
| Grants come from `mentionedPaths` of every assistant event, resolved with `resolvePathRef` and `realpathLoose`, cached per assistant-message count | `service.ts:165-177` | Subtree roots are computed in the same pass and cached with it. |
| `refused` is tested before `project` and `granted` | `boundary.ts:86-87` | Decision 136 locks still win below a grant root, with no change. |
| `parsePathRef` rejects every `scheme:`, `file:` included, and any whitespace | `src/shared/chatPaths.ts:23,31-33` | 91a adds a `file://` branch before the scheme test. |
| `mentionedPaths` takes link targets with `/\]\(([^)\s]+)/g` and runs them through `parsePathRef` | `chatPaths.ts:68,86-89` | Once `parsePathRef` takes `file://`, those links are granted with no other change. |
| A Markdown anchor: session link, then `isExternalHref` (http/https only), then `parsePathRef(safeDecode(href))`, else `md-inert` | `src/renderer/src/chat/Markdown.tsx:116-146`, `src/shared/externalUrl.ts:17-21` | 91b passes a `file:` href raw (not `decodeURI`d), and adds the preview-link branch. |
| `resolvePathRef`: `/x` as is, `~/x` against home, anything else against the project | `chatPaths.ts:60-65` | Preview links are made absolute in the renderer against the previewed file's folder. |
| `new URL('file://localhost/Users/x/a.md')` has hostname `''` and pathname `/Users/x/a.md`; `file://server/...` has hostname `server`; a space is re-encoded `%20`; `#L12-L20` is `hash`, `?q=1` is `search`; `FILE:` is lowercased to `file:` | `node -e` run on 2026-11-20 (this session) | `parseFileUrl` uses `URL`, demands an empty hostname and decodes `pathname` with `decodeURIComponent`. |
| The renderer does not know the home folder | `grep -rn "homedir\|home:" src/shared/contracts.ts src/renderer/src`: no match | 91a adds `home?` to `SessionEnvironment`; `panel.environment` returns it. |
| `panel.environment` is `service.environment`, returning `{ projectPath, branch }` | `service.ts:376-380`, `contracts.ts:837` | One field added there. |
| The Files tab stays mounted while hidden and resets when the panel closes (decision 153); `FilesTab` is used only in `SessionView` | `grep -rln FilesTab src/renderer/src` | Roots kept in `FilesTab` state live exactly as long as decision 153 says. |
| A narrow pane already shows `Widen the window to see the panel.` on a path click (decision 151) | `src/renderer/src/overview/SessionView.tsx:124-131` | No change: a folder click goes the same way. |
| The panel's Markdown preview is rendered inside `FilesTab`, outside `ChatPane`'s `OpenPathContext.Provider` | `FilesTab.tsx:273-277`, `src/renderer/src/chat/ChatPane.tsx:67` | Links in a preview are inert today; 91b adds its own context. |
| Vitest runs with `environment: 'node'`; renderer tests use `renderToStaticMarkup` | `vitest.config.*:12`, `tests/panelMarkdownPath.test.ts:1-10` | 91b keeps its logic in pure functions (`chatRoots.ts`) and tests markup only. |
| Files panel styles live in one file | `grep -rln "\.fp-row" src/renderer/src` → `src/renderer/src/panel/panel.css` | 91b appends there. |
| The fake SDK picks its reply from the prompt text; `read file` gives a `Read` card for the 17b smoke | `src/main/sessions/devFakeSdk.ts:3-21,578` | 91a adds an `outside paths` trigger for the smoke. |
| Slice 89 (open) edits `src/main/files/instance.ts` and `src/main/ipc/files.ts`; this slice edits neither | `docs/slices/89-space-menu-reveal-vscode.md:2-7` | No `notWith` needed. |

## Behaviour

### B1. `file://` links are paths (91a, `src/shared/chatPaths.ts`)

1. New `parseFileUrl(text: string): PathRef | null`, called first in `parsePathRef` when `text` matches `/^file:\/\//i`; the existing scheme
   test stays for everything else (`http:`, `mailto:` ... still `null`).
2. `parseFileUrl`: `text.length > 4096` → `null`; `new URL(text)` (a throw → `null`); `url.protocol !== 'file:'` or `url.hostname !== ''`
   → `null` (so `file://localhost/...` passes, `file://server/...` does not).
3. Line: `url.hash` matching `/^#L(\d+)(?:-L\d+)?$/` gives `line` = the first number (not a safe integer → `null` result); any other
   hash, and every `url.search`, is dropped (`line: null`).
4. Path: `decodeURIComponent(url.pathname)` (a throw → `null`). The decoded path is refused (`null`) when it holds `\0`, `\t`, `\n`, `\r`
   or a backtick, is longer than 512 characters, or is `/` alone. Spaces are allowed (P11). The result is `{ path, line }`.
5. Code spans and every other link target keep today's rules, the no-whitespace rule included.
6. `mentionedPaths` is unchanged; it grants `file://` link targets through `parsePathRef` (decisions 134, 154).

### B2. Links inside a previewed Markdown file (91a pure function, 91b wiring)

`resolveDocLink(href: string, fileDir: string): PathRef | null` in `chatPaths.ts`:

1. `/^file:\/\//i` → `parseFileUrl(href)`.
2. Any other `scheme:` (the existing `SCHEME`) → `null`. An empty href or one starting with `#` → `null`.
3. Otherwise cut at the first `?` or `#`; a cut-off `#L<n>` or `#L<n>-L<m>` gives `line` n, anything else `null`. Decode the rest with
   `decodeURIComponent` (a throw → `null`); then whitespace, a backtick, or more than 512 characters → `null`.
4. `/x` and `~/x` are returned as is (main resolves `~/`); `./x`, `../x` and a bare `x` (no `/` needed) become
   `normalizeAbsolute(fileDir + '/' + x)`.

### B3. Reach (91a, `src/main/files/boundary.ts`, `service.ts`)

1. `BoundaryContext` gets `grantRoots?: readonly string[]`: real paths whose whole subtree is granted.
2. `classifyPath`: unchanged order; after `grants.has(realPath)`, `context.grantRoots?.some((root) => isInside(realPath, root))` →
   `'granted'`.
3. `grantsFor` computes `grantRoots` in the same pass: every granted real path `g` except the floor (P3): `g` is not a root when
   `isInside(homeReal, g)`, that is `g` is the home folder itself or any folder above it (`/`, `/Users`). `homeReal = realpathLoose(deps.home)`.
   Those grants still grant themselves: the folder can be listed, and nothing below it can be opened unless it is itself mentioned.
   The cache entry holds `{ assistantMessages, real, roots }`.
4. A mentioned file grants its subtree as well. That is harmless: a file has no children.
5. `list` calls `access(sessionId, dir, true)`. `read`, `open`, `reveal`, `watch` are unchanged apart from seeing `grantRoots`.
6. `list` entries keep `locked` from `isRefused` only (decision 136). Entries out of reach are listed as normal rows (P7); opening one
   answers `not part of this session`, as today.
7. `read`: after `access` and before `openRegular`, `statOf(real)?.isDirectory()` → return
   `{ ...base, size: null, openable: false, openRefusedReason: null, kind: 'none', reason: 'folder' }`.
8. `environment` returns `{ projectPath, branch, home: deps.home }`.

### B4. A chat click (91b, `FilesTab.tsx` with `chatRoots.ts`)

The `target` effect calls `openTarget(ref)` instead of `openPreview`:

1. `api.files.read(sessionId, ref.path)`, then `routeOpen(result, ref.path)` (pure, `chatRoots.ts`) decides:
   - `kind: 'none', reason: 'folder'` → folder `{ path: data.path, outside: data.outsideProject, missing: false }`;
   - `kind: 'none', reason: 'missing'` and `ref.path` ends with `/` → folder `{ path: data.path, outside: data.outsideProject, missing: true }` (P10);
   - anything else, a rejection included → `openPreview(ref.path, ref.line)` exactly as today (one more read; the error text shows as today).
2. Folder inside the project (P2): `closePreview()`; every folder from the project root down to `path` (`chain(projectPath, path)`, the root
   excluded) is added to `expanded` and loaded with `loadDir`; then the row of `path` (`data-path` attribute on `.fp-row`) is scrolled into view
   (`block: 'center'`) and gets the class `fp-flash` for 2000 ms. Missing: no expansion, and `.fp-note.fp-error` with
   `That folder no longer exists.` above the tree, cleared by the next click or Refresh.
3. Folder outside the project (P1, P5): `closePreview()`; `placeChatFolder(chatRoots, path)` gives the new roots, the root that holds `path` and
   `expandTo`; `chain(root, expandTo)` (root included) goes into `expanded` and is loaded; `path`'s row is scrolled into view and flashed as above.
   Missing: the root is still added, and its listing error `Folder not found` is shown under the root as `That folder no longer exists.`
   (only for a root's own listing; nested folders keep today's text). Refresh retries.
4. `placeChatFolder(roots, path)` (P5):
   - `path` equals a root or lies under one (`isInsidePath`) → roots unchanged, `root` = that root, `expandTo = path`;
   - otherwise `path` goes first (newest on top); every existing root under `path` is removed; `expandTo` = the first removed root in the old
     order (the newest), or `path` when none was removed; `root = path`.
5. Lifetime (P4): `chatRoots` is `FilesTab` state. It survives a tab switch (decision 153), is cleared on panel close, a session switch or a
   restart (the component unmounts), and the row's `×` removes one root and its entries from `expanded`.

### B5. The "From the chat" section (91b)

1. Shown below the project tree only when `chatRoots.length > 0`: a heading `.fp-section` with the text `From the chat`, then one root per entry.
2. A root row (`.fp-row.fp-root`, P9): caret (`▾` / `▸`, toggles like a folder), the label `homeLabel(path, home)` (`home` + `/x` →
   `~/x`, `home` itself → `~`, otherwise the path as is; while `home` is unknown, the path), `title` = the full path, then two `po-button`s:
   `Reveal` (`api.files.reveal(sessionId, path)`, an error into `actionError`) and `×` with `aria-label` and `title`
   `Remove from the list`. Below it, when expanded, `renderDir(path, 1)`.
3. `home` comes from `api.panel.environment(sessionId)` once per mount; a failure leaves it `null`.
4. Refresh reloads the project root, every chat root and every expanded folder.
5. A file opened from a root previews as today; its header shows the absolute path and the `outside project` tag (`outsideProject` is `cls !== 'project'`).

### B6. Links in the panel's Markdown preview (91b, P6)

1. New `src/renderer/src/chat/docLink.ts`: `export const DocLinkContext = createContext<{ fileDir: string; open: (ref: PathRef) => void } | null>(null)`.
2. `FilesTab` wraps the preview's `<Markdown>` in `DocLinkContext.Provider` with `fileDir` = the folder of `data.path` and `open = openTarget`.
3. `Markdown.tsx` anchor, in this order: session link (as today); `isExternalHref` → browser (as today); `DocLinkContext` set and
   `resolveDocLink(href, fileDir)` not null → `<a className="md-path" ...>` whose click calls `open(ref)`; then the existing `OpenPathContext` branch;
   then `md-inert`.
4. In the `OpenPathContext` branch the href goes to `parsePathRef` raw when it matches `/^file:/i`, else `safeDecode(href)` as today.
5. A link out of reach shows `not part of this session` in the preview, as any refused read does. Back returns to the tree, not to the previous file.

## Interfaces

```ts
// src/shared/chatPaths.ts (added exports)
export function parseFileUrl(text: string): PathRef | null
export function resolveDocLink(href: string, fileDir: string): PathRef | null

// src/main/files/boundary.ts
export interface BoundaryContext {
  // ...existing
  /** Slice 91: real paths whose whole subtree is granted (mentioned folders below the home folder). */
  grantRoots?: readonly string[]
}

// src/shared/contracts.ts (add-only)
  | (PreviewBase & { kind: 'none'; reason: 'binary' | 'too_large' | 'missing' | 'folder' })
export interface SessionEnvironment {
  projectPath: string
  branch: string | null
  /** Slice 91: os.homedir(), for the `~` labels of the Files tab. */
  home?: string
}

// src/renderer/src/panel/files/chatRoots.ts (pure)
export function isInsidePath(child: string, parent: string): boolean
export function chain(from: string, to: string): string[] // `from` first, `to` last; [] when `to` is not under `from`
export function homeLabel(path: string, home: string | null): string
export function placeChatFolder(roots: readonly string[], path: string): { roots: string[]; root: string; expandTo: string }
export type OpenRoute = { kind: 'folder'; path: string; outside: boolean; missing: boolean } | { kind: 'preview' }
export function routeOpen(result: FilePreview | Error, asked: string): OpenRoute

// src/renderer/src/chat/docLink.ts
export const DocLinkContext: React.Context<{ fileDir: string; open: (ref: PathRef) => void } | null>
```

## Decisions

Followed: 133 (read-only), 134 (reach; its "project only" for the tree is changed by P1-P3), 135, 136 and 238 (refusals win everywhere), 137,
151 (narrow pane), 153 (lifetime), 154 (grants from the loaded log).

waldo, 2026-11-20:

- **P1** (decision 1057) A folder outside the project clicked in the chat opens as a root in a "From the chat" section below the project tree; several roots
  can coexist, each with `×`.
- **P2** (decision 1058) A folder inside the project clicked in the chat expands in the project tree, is scrolled into view and highlighted; no second root.
- **P3** (decision 1059) A mentioned folder grants its whole subtree, except the home folder itself and every folder above it, which grant only themselves.
  Decision 136 locks stay refused.
- **P4** (decision 1060) "From the chat" roots live until the panel closes (decision 153); not remembered.
- **P5** (decision 1061) A click on a folder that is a root or lies under one reuses that root; a new root goes on top; a new root above existing roots absorbs
  them and opens down to the newest of them.
- **P6** (decision 1062) Links inside a previewed Markdown file work in this slice: relative to the file's own folder, `file://` and absolute too, within reach.
- **P7** (decision 1063) Rows out of reach are normal rows; the click answers `not part of this session`.
- **P8** (decision 1064) `file://` fragments: `#L<n>` and `#L<n>-L<m>` open at line n; other fragments and queries are dropped.
- **P9** (decision 1065) A root row: `~`-shortened path, full path as tooltip, `Reveal` and `×`; no VS Code button.
- **P10** (decision 1066) A missing folder (a path ending in `/`): the root is still added with `That folder no longer exists.`; in the project, the same text as an
  error line above the tree. Without the `/` it stays a missing file.
- **P11** (decision 1067) A decoded `file://` path may contain spaces; code spans and other link targets keep the no-whitespace rule.
- **P12** (decision 1068) Two parts: 91a main and shared, then 91b renderer.
- **P13** (decision 1069) `file:///abs` and `file://localhost/abs` are paths like `/abs`: clickable and granted. Other schemes unchanged.

## Tests (Red first)

### 91a

- `tests/chatPaths.test.ts`: `parsePathRef('file:///Users/x/a.md')` → `{ path: '/Users/x/a.md', line: null }`.
- `tests/chatPaths.test.ts`: `parsePathRef('file://localhost/Users/x/a.md')` → path `/Users/x/a.md`; `parsePathRef('file://server/share/a.md')` → `null`.
- `tests/chatPaths.test.ts`: `parsePathRef('file:///Users/x/a%20b/c.md')` → path `/Users/x/a b/c.md`; `parsePathRef('FILE:///Users/x/a.md')` → path `/Users/x/a.md`.
- `tests/chatPaths.test.ts`: `file:///Users/x/a.ts#L12` → line 12; `#L12-L20` → line 12; `#intro` → line `null`; `file:///Users/x/a.ts?q=1` → path `/Users/x/a.ts`, line `null`.
- `tests/chatPaths.test.ts`: `null` for `file:///Users/x/a%0Ab.md`, `file:///Users/x/a%60b.md`, `file:///`, `file:///Users/x/%E0%A4%A`.
- `tests/chatPaths.test.ts`: unchanged rules: `parsePathRef('a b/c.md')` → `null`, `parsePathRef('https://x/y')` → `null`.
- `tests/chatPaths.test.ts`: `mentionedPaths` of an assistant text `see [R](file:///Users/x/m/README.md)` contains `/Users/x/m/README.md`.
- `tests/chatPaths.test.ts`: `resolveDocLink` with `fileDir` `/u/m`: `WHSESCAN.md` → `/u/m/WHSESCAN.md`; `../a.md` → `/u/a.md`; `./s/b.md#L3` → `/u/m/s/b.md` line 3; `/abs/d.md` → `/abs/d.md`; `~/e.md` → `~/e.md`; `file:///Users/y/c.md` → `/Users/y/c.md`.
- `tests/chatPaths.test.ts`: `resolveDocLink` → `null` for `#top`, `''`, `https://x`, `mailto:a@b`, `a%20b.md`.
- `tests/filesBoundary.test.ts`: `classifyPath('/g/root/sub/f', { projectReal: '/p', grants: new Set(), grantRoots: ['/g/root'], refusedRoots: [] })` → `'granted'`; `/g/rootx/f` → `'outside'`.
- `tests/filesBoundary.test.ts`: a refused root `/g/root/.ssh` with grant root `/g/root`: `/g/root/.ssh/id` → `'refused'`.
- `tests/filesChatFolders.test.ts` (temp root, `home = <root>/home`, project `<root>/proj` holding `src/`, `<home>/watch/merge/{README.md,sub/deep.md}`, `<home>/watch/other.md`, a session whose log mentions `` `<home>/watch/merge/` ``):
  - `list(s1, '<home>/watch/merge')` → entry names `['sub', 'README.md']`;
  - `read(s1, '<home>/watch/merge/sub/deep.md')` → `kind: 'text'`, `outsideProject: true`;
  - `read(s1, '<home>/watch/merge')` → `kind: 'none'`, `reason: 'folder'`;
  - `read(s1, '<home>/watch/other.md')` rejects with `not part of this session`;
  - `read(s1, '<root>/proj/src')` → `reason: 'folder'`, `outsideProject: false`.
- `tests/filesChatFolders.test.ts`, floor: a log mentioning only `` `<home>` ``: `list(s1, '<home>')` resolves; `read(s1, '<home>/watch/merge/README.md')` rejects with `not part of this session`.
- `tests/filesChatFolders.test.ts`, floor above home: a log mentioning only `` `<root>` `` (the parent of home): `read(s1, '<home>/watch/other.md')` rejects.
- `tests/filesChatFolders.test.ts`, locks: `<home>/watch/merge/.credentials.json` exists: `read` of it rejects; `list` of merge marks it `locked: true`.
- `tests/filesChatFolders.test.ts`, link out: `<home>/watch/merge/out` is a symlink to `<root>/elsewhere/x.md`: `read` of it rejects with `not part of this session`.
- `tests/filesChatFolders.test.ts`, file URL: a log with `[r](file://<encodeURI('<home>/sp ace/r.md')>)`: `read(s1, '<home>/sp ace/r.md')` → `kind: 'text'`.
- `tests/filesChatFolders.test.ts`: `environment(s1)` → `home` equals the `home` dep.

**Mutation 91a:** in `grantsFor`, drop the floor test (`isInside(homeReal, g)`) so every grant becomes a root → the floor test (`<home>` mentioned, `README.md` below it read) fails.

### 91b

- `tests/panelChatRoots.test.ts`: `placeChatFolder([], '/a/m')` → `{ roots: ['/a/m'], root: '/a/m', expandTo: '/a/m' }`.
- `tests/panelChatRoots.test.ts`: `placeChatFolder(['/a/m'], '/a/m')` → roots `['/a/m']`, root `/a/m`.
- `tests/panelChatRoots.test.ts`: `placeChatFolder(['/a/m'], '/a/m/s/t')` → roots `['/a/m']`, root `/a/m`, `expandTo` `/a/m/s/t`.
- `tests/panelChatRoots.test.ts`: `placeChatFolder(['/b'], '/a/m')` → roots `['/a/m', '/b']`.
- `tests/panelChatRoots.test.ts`: `placeChatFolder(['/a/m/y', '/b', '/a/m/x'], '/a/m')` → roots `['/a/m', '/b']`, `expandTo` `/a/m/y`.
- `tests/panelChatRoots.test.ts`: `isInsidePath('/a/mx', '/a/m')` → `false`; `chain('/a', '/a/b/c')` → `['/a', '/a/b', '/a/b/c']`; `chain('/a', '/z')` → `[]`.
- `tests/panelChatRoots.test.ts`: `homeLabel('/Users/w/x', '/Users/w')` → `~/x`; `homeLabel('/Users/w', '/Users/w')` → `~`; `homeLabel('/Users/wx', '/Users/w')` → `/Users/wx`; `homeLabel('/x', null)` → `/x`.
- `tests/panelChatRoots.test.ts`: `routeOpen` of a `reason: 'folder'` preview → `{ kind: 'folder', missing: false, outside: <from data> }`; of `reason: 'missing'` asked `/a/m/` → folder, `missing: true`; asked `/a/m` → `{ kind: 'preview' }`; of an `Error` → `{ kind: 'preview' }`; of a `text` preview → `{ kind: 'preview' }`.
- `tests/panelMarkdownPath.test.ts`: with `OpenPathContext`, `[R](file:///Users/x/a.md)` and `[R](file:///Users/x/a%20b.md)` render `class="md-path"` (today `md-inert`).
- `tests/panelMarkdownPath.test.ts`: with `DocLinkContext` `{ fileDir: '/u/m', open }` and no `OpenPathContext`, `[W](WHSESCAN.md)` renders `md-path`; `[t](#top)` renders `md-inert`; `[h](https://a.b)` renders `target="_blank"`.
- `tests/panelMarkdownPath.test.ts`: without either context, `[W](WHSESCAN.md)` renders `md-inert`.

**Mutation 91b:** in `placeChatFolder`, skip removing the roots under the new `path` → the absorb test (`['/a/m/y', '/b', '/a/m/x']`) fails.

## Smoke

Fake SDK, scratch home, `Test-*` only. Never `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app (`CLAUNES_AGENTS_APP`).
Build a copy first with `scripts/build-app-copy.sh --adhoc`. Set `CLAUNES_HOME` on the launch command itself.

91a adds a fake trigger to `src/main/sessions/devFakeSdk.ts` (and its header comment): a prompt that contains `outside paths` gets one
streamed reply, with `<cwd>` the session's folder:

```
Folder: `<cwd>-outside/`
Index: [README](file://<encodeURI(<cwd>-outside/README.md)>#L2)
Spaced: [notes](file://<encodeURI(<cwd>-outside/sub dir/notes.md)>)
In project: `<cwd>/docs/`
```

Smoke (after 91b lands; 91a alone runs S0 only):

```sh
SCRATCH=$(mktemp -d); mkdir -p "$SCRATCH/alpha/docs" "$SCRATCH/alpha-outside/sub dir" "$SCRATCH/alpha-outside/sub"
printf '# Index\n\n[notes](sub/notes.md)\n' > "$SCRATCH/alpha-outside/README.md"
echo notes > "$SCRATCH/alpha-outside/sub dir/notes.md"; echo notes > "$SCRATCH/alpha-outside/sub/notes.md"
CLAUNES_HOME="$SCRATCH" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9347   # prints "app left running, pid N"
E() { node scripts/eval-window.mjs 9347 "$1"; }
E "window.claunes.accounts.create({label:'Test-Files-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Files', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$SCRATCH/alpha'}).then(s => (window.__s = s.id))"
E "window.claunes.sessions.send(window.__s, 'outside paths')"
#   S0: E "window.claunes.files.read(window.__s, '$SCRATCH/alpha-outside/sub dir/notes.md').then(p => p.kind)" prints "text"
# Select that session in the sidebar, wait for the reply, then:
E "[...document.querySelectorAll('code.md-path')].find(c => c.textContent.endsWith('-outside/')).click()"
E "[...document.querySelectorAll('.fp-section, .fp-root')].map(e => e.textContent)"
#   S1: ["From the chat", a text starting with "$SCRATCH/alpha-outside" (or its ~ form) and holding "Reveal"]; rows "sub", "sub dir" and "README.md" below it
E "[...document.querySelectorAll('a.md-path')].find(a => a.textContent === 'README').click()"
E "[document.querySelector('.fp-path').textContent, !!document.querySelector('.fp-md'), document.querySelector('.fp-head').textContent.includes('outside project')]"
#   S2: the README path, true, true
E "[...document.querySelectorAll('.fp-md a.md-path')].find(a => a.textContent === 'notes').click()"
E "document.querySelector('.fp-path').textContent"
#   S3: ends in "alpha-outside/sub/notes.md"
E "[...document.querySelectorAll('.po-button')].find(b => b.textContent === 'Back').click()"
E "[...document.querySelectorAll('code.md-path')].find(c => c.textContent.endsWith('/docs/')).click()"
E "!!document.querySelector('.fp-row.fp-flash[data-path\$=\"/alpha/docs\"]')"
#   S4: true (the project folder flashed in the project tree, no preview)
rm -r "$SCRATCH/alpha-outside"; E "[...document.querySelectorAll('.fp-head .po-button')].find(b => b.textContent === 'Refresh').click()"
E "document.querySelector('.fp-root')?.parentElement?.textContent.includes('That folder no longer exists.')"
#   S5: true
kill <pid>
```

### Manual steps for waldo (not blocking)

- **M1.** In the installed release, in a session whose reply mentions an outside folder as a code span and its files as `file://` links (as in
  `claunes://session/6e550a7a-5029-4642-8368-d41ec3db36d6`, entry 1265): click the folder (it shows under "From the chat"), a file inside it, and
  a link inside a previewed README.

## Files

Part 91a:

- Created: `tests/filesChatFolders.test.ts`.
- `src/shared/chatPaths.ts`: `parseFileUrl`, the `file://` branch in `parsePathRef`, `resolveDocLink`.
- `src/main/files/boundary.ts`: `grantRoots` on `BoundaryContext`, one line in `classifyPath`.
- `src/main/files/service.ts`: `grantsFor` (roots and floor), `context` (roots), `list` (`allowGranted`), `read` (folder answer), `environment` (`home`).
- `src/main/sessions/devFakeSdk.ts`: the `outside paths` trigger and its header line.
- `src/shared/contracts.ts` (add-only): `'folder'` in the preview reason, `home?` on `SessionEnvironment`.
- `tests/chatPaths.test.ts`, `tests/filesBoundary.test.ts`: the additions above.

Part 91b:

- Created: `src/renderer/src/panel/files/chatRoots.ts`, `src/renderer/src/chat/docLink.ts`, `tests/panelChatRoots.test.ts`.
- `src/renderer/src/panel/files/FilesTab.tsx`: `openTarget`, the folder routes, the "From the chat" section, Refresh, `home`, the `DocLinkContext` provider, `data-path` on rows.
- `src/renderer/src/chat/Markdown.tsx`: the `DocLinkContext` branch and the raw `file:` href in the anchor component.
- `src/renderer/src/panel/panel.css`: `.fp-section`, `.fp-root`, `.fp-flash` (appended).
- `tests/panelMarkdownPath.test.ts`: the additions above.

Shared files: `STATUS.md` rows, `DECISIONS.md` on release, `docs/slices/README.md` row.

## Done when

The README rules hold: `npm test`, `npm run typecheck` and `npm run build` pass, the mutation of the part is recorded, smoke S0 (91a) and
S1-S5 (91b) pass, the `STATUS.md` row is done, `claunes-reviewer` returns LAND, then land on main. 91b starts after 91a has landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
