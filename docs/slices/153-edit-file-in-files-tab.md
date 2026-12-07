---
slice: 153
title: Edit a text file in the Files tab
parts: 153a, 153b
depends:
notWith:
owns.153a: src/shared/editText.ts, tests/sharedEditText.test.ts, tests/filesWrite.test.ts
edits.153a: src/main/files/service.ts, src/main/files/regular.ts, src/main/ipc/files.ts, src/shared/remoteClasses.ts, tests/filesIpc.test.ts, tests/remoteClasses.test.ts
owns.153b: src/renderer/src/panel/files/FileEditor.tsx, src/renderer/src/panel/files/editModel.ts, tests/panelEditModel.test.ts, tests/panelFileEditor.test.ts
edits.153b: src/renderer/src/panel/files/FilesTab.tsx, src/renderer/src/panel/files/PreviewHead.tsx, src/renderer/src/panel/panel.css, src/renderer/src/icons/UiIcon.tsx, tests/uiIcon.test.ts, tests/panelIcons.test.ts, docs/user/right-panel.md, CHANGELOG.md
---

# Slice 153: Edit a text file in the Files tab

`queued`, released. Depends on: nothing open (slices 17b, 91b, 93b, 122e are done). Decisions: supersedes 133; follows 134, 135, 136, 152, 153, 238 (see
Decisions). Owns: `src/shared/editText.ts`, `src/renderer/src/panel/files/{FileEditor.tsx,editModel.ts}` and their tests; one-concern edits
listed under Files.

## Goal

In the Files tab, a file of the project that is plain text gets a pencil button next to Open and Show in Finder. It swaps the preview for a
text editor (a monospace textarea with line numbers); **Save** (or ⌘S / Ctrl+S) writes the file on disk at once, in place, and returns to the
preview. Out of scope, by name: files outside the project (stay read-only), files over 1 MB, binary and image files, creating, renaming or
deleting files, syntax colours while editing, search or replace, undo beyond the textarea's own, autosave, editing on a remote host
(slice 122; Save is off there), a second editor window, and a Save As.

## Verified against the code (2026-12-07, commit 98e87fb)

| Fact | Where | Consequence for this slice |
|---|---|---|
| Decision 133: the viewer is read-only, "No editing; Claunes writes nothing into project folders". | `DECISIONS.md:318` | This slice supersedes it for text files of the project (P1). The release step adds the superseding row; the user guide line `read-only preview` changes. |
| `FilesService` has `list`, `read`, `open`, `reveal`, `openInVsCode`, `watch`, `environment`, `closeAll`; no write. | `src/main/files/service.ts:51-62` | Add `write` to the interface and the implementation. |
| One gate for every path: `access(sessionId, raw, allowGranted)` resolves the real path, classifies it (`project`, `granted`, `refused`, `outside`) and throws `not part of this session` unless allowed. `allowGranted = false` accepts `project` only. | `service.ts:223-237`, `boundary.ts:119-126` | `write` calls `access(sessionId, path, false)`: project files only (P1), never a refused location, a link that leaves the project is `outside` and refused. |
| Every operation first refuses a chat: `assertNotChat` throws `A chat has no files.` | `service.ts:181-183` | `write` calls it first. |
| A refused file is also caught by identity (device and inode): `ctx.refusedIds.has(file.id)` after the open. | `service.ts:347`, `service.ts:365` | `write` repeats that check on its open descriptor. |
| Reads open with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`, `fstat` says regular file, and `assertSameFile(real, file)` compares realpath and `dev:ino` of the path with the open file; Windows has no `O_NOFOLLOW`, so it `lstat`s first. | `src/main/files/regular.ts:29-62`, `service.ts:160-170` | A new `openRegularForWrite` in `regular.ts` does the same with `O_RDWR` (no `O_TRUNC`), so nothing is truncated before the checks. |
| The text preview is cut at 1 MiB (`TEXT_LIMIT = 1024 * 1024`) at a line end and flagged `truncated`; the text is `buffer.toString('utf8')`, which keeps a leading U+FEFF (Node does not strip a BOM). | `service.ts:65`, `service.ts:294-301` | An editable file is `size <= TEXT_LIMIT`; the BOM is detected and stripped by `editText.ts`; invalid UTF-8 shows as U+FFFD in the preview only past byte 4096 (before that `looksLikeText` in `src/shared/attachmentKinds.ts` classes the file as binary, kind `none`), so the bytes must be checked with a fatal decoder. |
| `FilePreview` text variant: `{ kind: 'text'; text; truncated; language }` on `PreviewBase { path; size; outsideProject; openable; openRefusedReason }`. | `src/shared/contracts.ts:1185-1197` | Add an optional `edit?: FileEditInfo` to the text variant (add-only). |
| `ClaunesApi.files` lists `list, read, open, reveal, openInVsCode, revealSpace, openSpaceInVsCode, watch`. | `contracts.ts:959-974` | Add `write`. |
| The IPC handlers validate each argument before the service sees it (`parsePath`, `parseId`). `registerGroup` registers every key of the handlers object; the preload is generic (`isApiChannel`), so `files:write` needs no preload change. | `src/main/ipc/files.ts:8-30`, `src/main/ipc/registry.ts:21-23`, `src/preload/index.ts:8-14` | One new handler with its own argument checks; no edit to `preload/` or `shared/ipc.ts`. |
| Remote: every `ClaunesApi` method must be in exactly one list of `remoteClasses.ts` (`tests/remoteClassesComplete.test.ts` fails otherwise); `files:open` and `files:reveal` are `OFF`, `files:list/read/watch` are `FORWARDED`. | `src/shared/remoteClasses.ts:12-30`, `tests/remoteClassesComplete.test.ts:1-30` | `files:write` joins `OFF` (P6). The UI disables the pencil with `offTitle(status)` = `Not available on <host>.` (`remoteModel.ts:62-64`). |
| The watcher re-reads the open preview on `files:changed` (debounced 300 ms; a rename restarts the watch). Our own write will also raise one. | `src/main/files/watcher.ts:41-60`, `FilesTab.tsx:157-165` | The editor compares file versions, so the echo of its own save is not a conflict. |
| `FilesTab` keeps one `preview` state with `token`, re-reads on return to the tab, on `turn_result` and on `files:changed`; Files stays mounted while another tab shows (decision 153); closing the panel resets it. | `FilesTab.tsx:98-165`, `DECISIONS.md:338` | The edit state lives in `FilesTab` next to `preview`; a re-read while editing must not replace the draft. |
| `PreviewHead` renders Back, the path, then icon buttons Open, Show in Finder and (markdown) Source; all disabled by `offTitle`. | `src/renderer/src/panel/files/PreviewHead.tsx:23-51` | The pencil goes after Show in Finder and before Source; while editing the head shows text buttons Save and Cancel instead of the icons. |
| `UiIconName` is a closed union (`unhide, remove, trash, back, open, reveal, source, refresh, vscode`), `tests/uiIcon.test.ts` lists the names. | `src/renderer/src/icons/UiIcon.tsx:3`, `tests/uiIcon.test.ts:7` | Add `'edit'` and one test name. |
| The preview's code block: monospace 12px, `line-height: 1.45`, `tab-size: 4`, `white-space: pre` per line, line numbers by a CSS counter 40px wide in a 52px left padding. | `src/renderer/src/panel/panel.css:187-210` | The editor uses the same font, size, line height, tab size and gutter width so the text does not move when the editor opens. |
| `isOpenable` refuses Open for an execute bit or a launchable type; it does not concern editing. | `src/main/files/boundary.ts:114-136` | Editing is allowed for those files (P8); the file mode is kept because the write is in place. |
| `tests/windows-known-failures.txt` only ever loses lines. | its header | POSIX permission tests use `it.skipIf(process.platform === 'win32')`. |
| `electron` is not needed in the service: `FilesServiceDeps.fs` is injectable (`typeof NodeFs`). | `service.ts:33-49` | Write tests use real temp dirs plus a wrapper over `node:fs` to force one failure. |

## Behaviour

### Which file can be edited (main, `readPreview` in `service.ts`)

`read` adds `edit` to every `kind: 'text'` result. `edit` is computed from the open descriptor's `stat` and the bytes read, in this order; the
first rule that applies decides:

| # | Condition | `edit` |
|---|---|---|
| 1 | `outsideProject` (class `granted`) | `{ editable: false, reason: 'Only files of the project can be edited here.' }` |
| 1a | the real path is, or lies inside, `~/.claude`, `~/.claude.json`, `CLAUNES_HOME`, `~/.claunes` or a folder of the running app (`CLAUNES_AGENTS_APP`; the `.app` bundle or else the folder of `process.execPath`), or the open file's `dev:ino` is that of one of them (decision 1756) | `{ editable: false, reason: "Claunes does not change its own or Claude's settings files from here." }` |
| 1b | `st.nlink > 1` (a hard link, decision 1756) | `{ editable: false, reason: 'This file is linked from more than one place, so it cannot be edited here.' }` |
| 2 | `st.size > 1048576` (the text is truncated) | `{ editable: false, reason: 'This file is larger than 1 MB, so it cannot be edited here.' }` |
| 3 | the whole file (`file.read(st.size)`, at most 1 MiB) is not valid UTF-8 (`new TextDecoder('utf-8', { fatal: true })` throws) or contains a NUL byte | `{ editable: false, reason: 'This file is not valid UTF-8, so editing it here could damage it.' }` for invalid UTF-8; `{ editable: false, reason: 'This file is not text, so it cannot be edited here.' }` for NUL |
| 4 | the text holds a lone `\r` (a `\r` not followed by `\n`) | `{ editable: false, reason: 'This file has old Mac line endings (CR only), so it cannot be edited here.' }` |
| 5 | otherwise | `{ editable: true, version, eol, bom }` |

- `version` is the string `` `${st.size}:${st.mtimeMs}` `` of the descriptor opened for the read.
- `eol` is `'crlf'` when the file has more `\r\n` than bare `\n`, otherwise `'lf'` (a tie, or a file with no line break, is `'lf'`). A mixed file is saved
  with its dominant ending (P11).
- `bom` is true when the text starts with U+FEFF.
- A kind `image` or `none` result has no `edit`: the renderer shows the disabled pencil with `This file is not text, so it cannot be edited here.`
  (and, when `outsideProject`, the rule 1 reason first).
- An executable file, or one of the types Open refuses, is editable (P8).

The pure parts (detect `eol` and `bom`, find a lone CR, turn file text into editor text and back) live in `src/shared/editText.ts`, used by main and
by the renderer.

### `files.write` (main, `service.ts`)

`write(sessionId, path, text, base)`:

1. `assertNotChat(sessionId)`, then `access(sessionId, path, false)` (project files only; a refused or outside path throws `not part of this session`).
2. Build the bytes: `toFileText(text, { eol: base.eol, bom: base.bom })` (LF in the editor becomes CRLF when `eol` is `'crlf'`, the BOM is put back),
   then `Buffer.from(content, 'utf8')`. More than 1,048,576 bytes: throw `This file would be larger than 1 MB, so it cannot be saved here.` before the file is touched.
3. `openRegularForWrite(fs, real)`. `null` (missing, a folder, a link at the last component, a FIFO, a device): resolve `{ ok: false, reason: 'missing' }`.
4. Under `try … finally { file.close() }`: throw `not part of this session` if `ctx.refusedIds.has(file.id)`; `assertSameFile(real, file)`; then, in this order and before any byte changes
   (decision 1756): throw `Claunes does not change its own or Claude's settings files from here.` when the path or the open descriptor is write-protected (rule 1a of the table above); throw `This file is linked from more than one place, so it cannot be edited here.` when `fstat(fd).nlink > 1` (rule 1b).
5. Unless `base.overwrite`: if `` `${stat.size}:${stat.mtimeMs}` !== base.version `` (stat from the open descriptor) resolve `{ ok: false, reason: 'changed' }`; nothing is written.
6. When the file's current size is at most 1 MiB read its bytes as `original`. Then `file.replace(bytes)`: `ftruncate(fd, 0)`, write all bytes at position 0 in a
   loop until done, `fsync`. The write is in place: same inode, owner, mode and hard links; no temp file (P10).
7. If `replace` throws: when `original` exists try `file.replace(original)` once and ignore its error, then throw the mapped message: `EACCES`, `EPERM`, `EROFS` →
   `You do not have permission to write this file.`; `ENOSPC` → `The disk is full.`; anything else → the error's `message`.
   `EACCES` on the open (step 3, a file without write permission) maps the same way.
8. Resolve `{ ok: true, version }` with `version` from a fresh `fstat` of the descriptor after the write.

File content is never logged. Residual, plainly (as the comment at `service.ts:154-158` says for reads): Node has no `openat`, so a folder swapped for a link
between the check at step 4 and the write is not excluded; the write itself goes to the verified descriptor. `mtimeMs` has the file system's resolution, so
two changes of equal size inside one tick are not told apart.

### Editor (renderer, `FilesTab.tsx`, `PreviewHead.tsx`, new `FileEditor.tsx`, `editModel.ts`)

1. **The pencil.** `PreviewHead` shows an icon button `aria-label="Edit"` after Show in Finder (before Source), icon `edit`, title `Edit this file`. It is disabled when:
   the window shows a host (title `offTitle(status)`, i.e. `Not available on <host>.`), or the file is not editable (title = the `reason`, or for an image or
   non-text file `This file is not text, so it cannot be edited here.`, or when `outsideProject` `Only files of the project can be edited here.`). It is shown, never
   hidden, whenever `actions` is true (P7).
2. **Entering edit.** Click on the pencil: `editModel.startEdit(data)` makes the edit state from a text result whose `edit.editable` is true: `base = draft =
   toEditorText(text, edit)` (BOM stripped, CRLF read as LF), `version`, `eol`, `bom`, `conflict: false`, `saving: false`, `error: null`, `scrollTop` = the preview's
   `scrollTop`. The `.fp-scroll` body is replaced by `.fp-editor` (`FileEditor`); markdown shows its source, never the rendered view. Focus goes into the textarea, caret at the start.
3. **The head while editing.** Back, the path (an `unsaved` tag `fp-tag` next to it while dirty), then two text buttons `po-button` **Save** and **Cancel**; the Open,
   Show in Finder, Edit and Source buttons are not shown. Save is disabled while not dirty or while `saving`. `dirty` is `draft !== base`.
4. **The editor.** `FileEditor`: a line-number gutter and a `<textarea>` with `wrap="off"`, `spellCheck={false}`, `autoCapitalize="off"`, `autoCorrect="off"`, `aria-label="File text"`,
   same font, size 12px, `line-height: 1.45` and `tab-size: 4` as `.fp-code`; the gutter is 52px wide, right-aligned numbers in `var(--muted)`, and scrolls with the textarea
   (`onScroll` copies `scrollTop`). The textarea scrolls on its own, both ways. The gutter holds one number per `\n`-separated line (`lineCount(draft)`), recomputed only when that
   count changes. `.fp-editor` fills the space below the head and notes.
5. **Keys** (on the textarea): `⌘S` or `Ctrl+S` → Save (`preventDefault`); `Esc` → Cancel; `Tab` without Shift → insert one `\t` at the caret, replacing the selection (via
   `document.execCommand('insertText', false, '\t')`, so Undo still works; when that returns false, `insertTab(value, start, end)` of `editModel.ts` and `onChange`); `Shift+Tab` is not
   handled, so it moves focus out of the box (P14).
6. **Save.** `api.files.write(sessionId, data.path, draft, { version, eol, bom, overwrite })`. `saving` is true until it answers.
   - `{ ok: true, version }`: the edit state is closed after the preview is re-read (`readPreview(state, scrollTop, after)`: the `after` callback runs once the re-read has set
     the preview, so the old text never flashes), and the preview shows the saved text at the same scroll position (P9). Any pending leave action (rule 8) then runs.
   - `{ ok: false, reason: 'changed' }`: `conflict: true` (rule 7); a pending leave action is dropped.
   - `{ ok: false, reason: 'missing' }`: `error: 'This file no longer exists.'`.
   - rejection: `error: 'Could not save: <message>'` (the message with the `Error invoking remote method` prefix removed, as `message()` of `FilesTab.tsx:41` does); a pending leave action is dropped.
   The error shows as `.fp-note.fp-error` under the head and stays until the next edit, Save, Reload or Cancel.
7. **Changed on disk while editing.** A re-read (`files:changed`, turn result, return to the tab, Reload) that arrives while editing is applied to `preview.data` as always, but the draft is
   never touched. `editModel.afterRead(edit, data)` sets `conflict: true` when `data` is a text result whose `edit.version !== edit.version` of the edit state, or whose `edit.editable` is false.
   The same version (our own save's echo, or an event with no change) leaves everything as it is. While `conflict` is true a bar `.fp-banner` shows under the head:
   `This file changed on disk.` with two buttons: **Reload** (reads the file again; when it is editable the draft and base become its text and `conflict` clears; when it is no longer
   editable the editor closes and the preview shows) and **Overwrite** (Save with `overwrite: true`; on success it behaves like Save). Save is disabled while `conflict` is true, and ⌘S / Ctrl+S then does nothing: the user must choose Reload or Overwrite (or Cancel). `write` also refuses
   a stale version by itself (`{ ok: false, reason: 'changed' }`), which covers a change that raised no event.
8. **Leaving with unsaved changes.** The moves that leave the editor are Back, a chat path that opens another preview (`openTarget`, `FilesTab.tsx:193`), Cancel and Esc. Each goes through
   `requestLeave(run)`: when not dirty `run()` runs at once; when dirty a bar `.fp-banner` `You have unsaved changes.` shows with **Save**, **Discard** and **Keep editing**, and nothing else happens
   until one is chosen. Save runs Save and then `run()` on success; Discard closes the editor and runs `run()`; Keep editing hides the bar and drops `run`. Switching to the Overview, Terminal or Browser
   tab does not leave (Files stays mounted, decision 153); closing the panel, switching sessions in the pane or quitting loses unsaved edits without a question (decision 129 draws the same line for drafts).
9. **A deleted file.** While editing, `files:changed` with `deleted: true` keeps the editor and shows the existing `File no longer exists` note; Save then answers `This file no longer exists.`; Cancel and Back leave.
10. **A host.** While `offTitle(status)` is not null the pencil is disabled and `files:write` is `off` in `remoteClasses.ts` (the call is refused before it reaches a host).

## Interfaces

`src/shared/contracts.ts` (add-only), next to `FilePreview` (line 1185):

```ts
export type FileEditInfo =
  | { editable: true; /** `${size}:${mtimeMs}` of the file as read */ version: string; eol: 'lf' | 'crlf'; bom: boolean }
  | { editable: false; reason: string }
export interface FileWriteBase {
  /** `edit.version` of the read this text started from. */
  version: string
  eol: 'lf' | 'crlf'
  bom: boolean
  /** True: write even when the file changed since `version` (the Overwrite button). */
  overwrite: boolean
}
export type FileWriteResult = { ok: true; version: string } | { ok: false; reason: 'changed' | 'missing' }
// FilePreview, text variant, one optional member added:
//   | (PreviewBase & { kind: 'text'; text: string; truncated: boolean; language: string | null; edit?: FileEditInfo })
// ClaunesApi['files'], one method added:
//   /** Slice 153: writes the text of a project file in place; project files only. Rejects with a text for the user; resolves `{ ok: false }` for a changed or missing file. */
//   write(sessionId: SessionId, path: string, text: string, base: FileWriteBase): Promise<FileWriteResult>
```

`src/shared/editText.ts` (new, pure):

```ts
export interface EditFormat { eol: 'lf' | 'crlf'; bom: boolean }
/** `﻿` first; CRLF when `\r\n` outnumbers bare `\n`, else LF; `loneCr` when a `\r` is not followed by `\n`. */
export function detectFormat(text: string): EditFormat & { loneCr: boolean }
/** File text -> editor text: strips a leading BOM when `format.bom`, turns `\r\n` into `\n`. */
export function toEditorText(text: string, format: EditFormat): string
/** Editor text -> file text: any `\r\n` or `\r` first becomes `\n`, then `\n` becomes `\r\n` when `eol` is 'crlf', then a BOM is put in front when `bom`. */
export function toFileText(text: string, format: EditFormat): string
```

`src/main/files/regular.ts` (one function added):

```ts
export interface WritableFile extends OpenedFile {
  /** `ftruncate(fd, 0)`, then writes every byte of `data` at position 0 and `fsync`s. Throws the fs error. */
  replace(data: Buffer): void
  /** A fresh `fstat` of the open descriptor. */
  statNow(): NodeFs.Stats
}
/** Like `openRegular` (same refusals, `O_NOFOLLOW | O_NONBLOCK`, the Windows `lstat` check) but `O_RDWR`; never truncates on open. `EACCES` and `EPERM` throw. */
export function openRegularForWrite(fs: typeof NodeFs, path: string): WritableFile | null
```

`src/main/files/service.ts`: `FilesService.write(sessionId, path, text, base): Promise<FileWriteResult>` (behaviour above); `readPreview` adds `edit` to the text result.
`src/main/ipc/files.ts` handler:

```ts
write: async (sessionId, path, text, base) => service().write(parseId(sessionId, 'id'), parsePath(path), parseText(text), parseWriteBase(base))
```

`parseText`: a string of at most 1,048,576 characters, else throw `Invalid text`. `parseWriteBase`: an object with `version` a string matching `/^\d+:\d+(\.\d+)?$/` of at most 64 characters, `eol` `'lf'` or `'crlf'`, `bom` and `overwrite` booleans; anything else throws `Invalid write`.

`src/shared/remoteClasses.ts`: `'files:write'` added to `OFF`.

`src/renderer/src/panel/files/editModel.ts` (new, pure, no React):

```ts
export interface EditState {
  token: number          // the preview token it belongs to
  base: string           // editor text as loaded or last saved
  draft: string
  version: string
  eol: 'lf' | 'crlf'
  bom: boolean
  conflict: boolean
  saving: boolean
  error: string | null
  scrollTop: number
}
export function startEdit(data: FilePreview, token: number, scrollTop: number): EditState | null   // null unless a text result with edit.editable
export const isDirty = (e: EditState): boolean => e.draft !== e.base
export function canSave(e: EditState): boolean                 // dirty, not saving, not conflict
export function afterRead(e: EditState, data: FilePreview): EditState   // rule 7
export function afterSave(e: EditState, result: FileWriteResult): { edit: EditState; closed: boolean }   // rule 6
export function editReason(data: FilePreview | null, offText: string | null): string | null              // the disabled-pencil title, null when editable
export function lineCount(text: string): number                // number of '\n'-separated lines, at least 1
export function insertTab(value: string, start: number, end: number): { value: string; caret: number }
```

`FileEditor.tsx`: `export function FileEditor(p: { value: string; scrollTop: number; disabled: boolean; onChange(value: string): void; onScroll(top: number): void; onSave(): void; onCancel(): void }): React.JSX.Element`.
`PreviewHead.tsx` gains props `editing: boolean`, `editReason: string | null` (null = editable), `dirty: boolean`, `canSave: boolean`, `onEdit(): void`, `onSave(): void`, `onCancel(): void`.
`UiIcon.tsx`: `'edit'` with the shape `<path d="M10.5 2.5l3 3L5.5 13.5h-3v-3l8-8zM9 4l3 3" />`.

## Decisions

Decisions already numbered that this spec follows: 134 (project and chat paths: now narrowed to the project for writes), 135 (Open refuses what runs; Edit does not), 136 and 238 (refused locations stay
refused, by name and by identity), 152 (one watcher per session), 153 (Files stays mounted), 129 (no warning for lost drafts), 122 (remote classes). **It supersedes 133** ("read-only; Claunes writes nothing into
project folders"): the Files tab writes a text file of the project when the user presses Save.

Choices asked of waldo in the spec session (2026-12-07), released as decisions 1741-1755 (P1 = 1741 … P15 = 1755):

- **P1** Which files: project files only. A file outside the project that the chat named stays read-only (disabled pencil, `Only files of the project can be edited here.`). Supersedes 133.
- **P2** Editor: a textarea with a line-number gutter; no syntax colours while editing, no new dependency.
- **P3** Saving: Save and Cancel buttons plus ⌘S / Ctrl+S; nothing is written until then; no autosave.
- **P4** Conflict: the draft is kept; a bar says `This file changed on disk.` with Reload and Overwrite; Save is refused while the file's version differs from the one read.
- **P5** Leaving with unsaved changes (Back, a chat path, Cancel, Esc): the bar Save / Discard / Keep editing. Tab switches keep the edit; closing the panel or quitting loses it.
- **P6** A remote host: Edit is off (`files:write` is in `OFF`); the pencil is disabled with `Not available on <host>.`
- **P7** A file that cannot be edited (over 1 MB, binary, image, invalid UTF-8): the pencil stays, disabled, with the reason as its title.
- **P8** Executable files and launchable types are editable; the mode is kept; Open stays refused for them.
- **P9** After a successful Save the editor closes and the preview shows.
- **P10** Write method: in place (open the same file, check it, truncate, write), not a temp file and rename.
- **P11** Line endings and a BOM are kept exactly; a mixed file is saved with its dominant ending.
- **P12** Two parts: 153a main process, 153b renderer.
- **P13** The UI words are exactly those of Behaviour and the changelog line below.
- **P14** Tab inserts a tab character.
- **P15** Cancel and Esc use the same Save / Discard / Keep editing bar when there are unsaved changes.

Consequences the spec session drew from those answers, for waldo to veto at release (not asked separately): (a) Esc is Cancel, so the keyboard exit from the box is **Shift+Tab**, not "Esc then Tab"; (b) a file
with a lone `\r` or a NUL byte is not editable, because a textarea turns a lone `\r` into `\n` and a NUL does not survive it, which would change the file silently (the same reason as P7); (c) Save is disabled
while the text is unchanged; (d) the unsaved changes are kept in memory only (decision 138), never written anywhere.

## Tests (Red first)

### 153a

`tests/sharedEditText.test.ts`:
- `detectFormat('a\nb\n')` is `{ eol: 'lf', bom: false, loneCr: false }`; `detectFormat('a\r\nb\r\n')` is crlf; `detectFormat('﻿a')` has `bom: true`; `detectFormat('a\r\nb\nc\n')` (1 CRLF, 2 bare LF) is `lf`; `detectFormat('a\r\nb\r\nc\n')` is `crlf`; `detectFormat('a\rb')` has `loneCr: true`; `detectFormat('a\r\nb')` has `loneCr: false`; `detectFormat('')` is lf.
- `toEditorText('﻿a\r\nb', { eol: 'crlf', bom: true })` is `'a\nb'`.
- `toFileText('a\nb\n', { eol: 'crlf', bom: true })` is `'﻿a\r\nb\r\n'`; `toFileText('a\r\nb', { eol: 'lf', bom: false })` is `'a\nb'` (stray CR normalised); round trip `toFileText(toEditorText(t, f), f) === t` for a CRLF+BOM file and an LF file.

`tests/filesWrite.test.ts` (real temp dirs under `os.tmpdir()`, the `svc()` pattern of `tests/filesPreview.test.ts:20-30`, `fs: nodeFs`; the project is `proj`, home, claunesHome and an account dir are scratch):
- `read` of `a.txt` (`'one\ntwo\n'`) has `edit` `{ editable: true, eol: 'lf', bom: false, version: '<size>:<mtimeMs>' }` equal to `` `${st.size}:${st.mtimeMs}` `` of `statSync`.
- `write` with that version and `'ONE\ntwo\n'` resolves `{ ok: true, version }`, the file holds `ONE\ntwo\n`, and `version` equals the `edit.version` of a fresh `read`.
- write on a CRLF file: `read` says `eol: 'crlf'`; `write('x\ny\n', { eol: 'crlf', … })` leaves the bytes `x\r\ny\r\n`.
- write on a BOM file: `read` says `bom: true`; after `write` the first three bytes are `ef bb bf` and the rest is the new text.
- a file changed after the read (`writeFileSync` with other text, then `utimesSync` one second later): `write` without `overwrite` resolves `{ ok: false, reason: 'changed' }` and the file still holds the other text; the same call with `overwrite: true` writes and resolves `ok: true`.
- `write` on a deleted file resolves `{ ok: false, reason: 'missing' }` and creates nothing.
- mode and identity kept (skip on win32): `chmodSync(file, 0o755)`, `write`: `statSync(file).mode & 0o777` is still `0o755` and `ino` is unchanged; the project directory listing is the same before and after (no temp file).
- a file with the execute bit is `edit.editable` true (P8).
- refused: a project `.credentials.json` and a file inside an account config dir (`accounts: () => [{ configDir }]`): `write` rejects `not part of this session`, content untouched.
- outside the project: a file outside `proj` that an `assistant_message` mentions (as in `tests/filesRefusal.test.ts:42-52`): `read` gives `edit` `{ editable: false, reason: 'Only files of the project can be edited here.' }`, `write` rejects `not part of this session`, content untouched.
- links: a link in the project to another project file: `write` through it changes the target and the link stays a link (`lstatSync().isSymbolicLink()`); a link in the project to a file outside the project: `write` rejects `not part of this session`, the outside file is untouched (skip on win32 where creating a link needs a privilege).
- a chat session (`isChat: () => true`): `write` rejects `A chat has no files.`
- over the limit: `write` of `'x'.repeat(1_048_577)` rejects `This file would be larger than 1 MB, so it cannot be saved here.` and the file is untouched; a text of exactly 1,048,576 bytes is written.
- `read` reasons: a file of 1,048,577 bytes → rule 2 reason; bytes `61 ff 62` → kind `none`, reason `binary` (no text result, so no edit); 5000 `a` + `ff` + `b` → `This file is not valid UTF-8, so editing it here could damage it.`; text with a NUL after the first 8 KB → `This file is not text, so it cannot be edited here.`; `'a\rb\n'` → the CR reason; an empty file → editable.
- failure restores: `fs` is `{ ...nodeFs, writeSync }` whose first call throws an error with `code: 'ENOSPC'` and then delegates: `write` rejects `The disk is full.` and the file still holds its old text.
- permission (skip on win32): `chmodSync(file, 0o444)`: `write` rejects `You do not have permission to write this file.`; content untouched.

`tests/filesIpc.test.ts` (edit): the service mock gets `write: vi.fn(async () => ({ ok: true, version: '1:1' }))`; `files.write` with `('', '/p', 'x', base)`, `('s1', '', 'x', base)`, `('s1', '/p', 7, base)`, `('s1', '/p', 'x'.repeat(1_048_577), base)`, `('s1', '/p', 'x', null)`, a base with `eol: 'cr'`, a base with `version: 'abc'`, a base with `overwrite: 'yes'` each throws before the service is called; a valid call passes `(id, path, text, base)` through.
`tests/remoteClasses.test.ts` (edit): `classOf('files:write')` is `'off'`; `tests/remoteClassesComplete.test.ts` stays green without edits.

**Mutation (153a):** in `service.ts` write, delete the version comparison of step 5 (always treat the file as unchanged). Test `a file changed after the read … resolves { ok: false, reason: 'changed' }` must fail.

### 153b

`tests/panelEditModel.test.ts` (pure, no DOM):
- `startEdit` of a CRLF+BOM text result gives `base === draft` with no `\r` and no BOM and carries `version`, `eol`, `bom`; of an image result, of a text result with `edit.editable: false` and of a text result without `edit` it gives `null`.
- `isDirty` is false right after `startEdit` and true after the draft changes; `canSave` is false when clean, when `saving`, and when `conflict`.
- `afterRead`: a text result with the same version leaves `conflict` false (the echo of our own save); a text result with another version sets `conflict: true`; a text result with `edit.editable: false` sets `conflict: true`; a `none` result (missing) leaves the state unchanged; the draft is never changed.
- `afterSave`: `{ ok: true, version }` returns `closed: true`; `{ ok: false, reason: 'changed' }` returns `closed: false` with `conflict: true` and `saving: false`; `{ ok: false, reason: 'missing' }` returns `error: 'This file no longer exists.'`.
- `editReason`: a host (`offText = 'Not available on Mac mini.'`) wins and is returned as is; a text result with `edit.editable: false` returns its `reason`; an image result returns `This file is not text, so it cannot be edited here.`; an outside image returns the project reason; an editable text result returns `null`.
- `lineCount('')` is 1, `lineCount('a\nb')` is 2, `lineCount('a\n')` is 2.
- `insertTab('abcd', 1, 3)` is `{ value: 'a\td', caret: 2 }`; `insertTab('', 0, 0)` is `{ value: '\t', caret: 1 }`.

`tests/panelIcons.test.ts` (edit, same `head()` helper at `:19`): with `actions: true`, the head's labels in order are Back, Open, Show in Finder, Edit, Show source; the Edit button's title is `Edit this file` when `editReason: null`; with `editReason: 'This file is larger than 1 MB, so it cannot be edited here.'` the button is `disabled` and that is its title; with `offTitle: 'Not available on Mac mini.'` it is disabled with that title; with `editing: true` the head shows the words `Save` and `Cancel` and none of the Open, Show in Finder, Edit and Source labels; `Save` is `disabled` when `canSave: false`; `dirty: true` renders the `unsaved` tag, `dirty: false` does not.
`tests/uiIcon.test.ts` (edit): `NAMES` gets `'edit'`, which renders an `<svg>` with a `path`.
`tests/panelFileEditor.test.ts`: `renderToStaticMarkup(FileEditor)` with `value: 'a\nb\nc'` has a gutter holding `1`, `2`, `3`, and a `<textarea` with `wrap="off"`, `spellcheck="false"`, `aria-label="File text"` and the text; with `disabled: true` the textarea is `disabled`; `panel.css` (read as text) holds `.fp-editor`, `.fe-gutter` and `.fe-text` rules and `.fe-text` has `white-space: pre` and `tab-size: 4`.

**Mutation (153b):** in `editModel.afterRead`, never set `conflict` for a differing version. The test `afterRead: a text result with another version sets conflict: true` must fail.

## Smoke

Part a (no UI): `npm test`, `npm run typecheck`, `npm run build` green; the unit tests above are the proof.

Part b, on a test copy with the fake SDK:

```
H=$(mktemp -d); P=$(mktemp -d)/Test-Edit; mkdir -p "$P"
printf 'one\ntwo\n' > "$P/a.txt"; printf 'x\r\ny\r\n' > "$P/crlf.txt"; head -c 2000000 /dev/zero | tr '\0' 'a' > "$P/big.txt"; printf '\x89PNG\r\n' > "$P/i.bin"
scripts/build-app-copy.sh --adhoc          # prints the bundle path; use it as SMOKE_APP
CLAUNES_HOME=$H CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<bundle>" scripts/smoke.sh 9342
```

With `scripts/eval-window.mjs` on port 9342, the yellow "Test copy" banner visible, a `Test-Edit` profile, a session started in `$P`, the panel open on Files:
1. Click `a.txt`: the head shows Back, `a.txt`, then the icons Open, Show in Finder and the pencil (`aria-label="Edit"`).
2. Press the pencil: a textarea with `1`, `2` in the gutter replaces the preview, the head shows `Save` (disabled) and `Cancel`; type `X` at the start: `unsaved` appears and Save enables. `Tab` inserts a tab; `⌘Z` removes it.
3. Press `⌘S`: the preview shows `Xone` and `cat "$P/a.txt"` shows the same text; `stat` shows the same inode as before (`ls -i`).
4. Edit again, press Back: the bar `You have unsaved changes.` shows with Save, Discard, Keep editing; Keep editing leaves the text; Discard goes back with the file unchanged.
5. Edit, then change the file from outside (`printf 'other\n' > "$P/a.txt"`): within a second the bar `This file changed on disk.` shows; Save is disabled; Overwrite writes the draft; Reload (do it on a second round) takes `other`.
6. Open `crlf.txt`, change a letter, Save: `od -c "$P/crlf.txt"` shows `\r \n` pairs still.
7. `big.txt` and `i.bin`: the pencil is disabled; its title is the 1 MB reason and the not-text reason.
8. Mention a path outside the project in a message (fake SDK reply with a path of another scratch folder), open it from the chat: the pencil is disabled with `Only files of the project can be edited here.`

Stop only the test copy's own pid. Nothing here touches `~/.claude`, `~/.clauth`, a real account or `/Applications`.

### Manual steps for waldo

- In his real app, after the release: edit a real project file (for example a `.gitignore`) and save it; confirm `git diff` shows only the change he made.
- On a host (slice 122): confirm the pencil is greyed with `Not available on <host>.`

## User guide and changelog

`docs/user/right-panel.md` (153b): the **Files** bullet loses `read-only`: `- **Files** shows the project tree with a preview of text, images, PDFs and markdown. It refreshes on changes, offers **Open** in the file's own app, and lets you edit a text file of the project.`
New step after step 2 of "How to use it": `3. To change a text file, open it and press the pencil next to Open. Edit the text and press **Save** (⌘S, Ctrl+S on Windows); **Cancel** or Esc drops your changes. If the file changed on disk meanwhile, a bar offers **Reload** or **Overwrite**.` (the later steps renumber).
New lines under "Limits": `- Only text files of the project, up to 1 MB and in UTF-8, can be edited. Files outside the project, images, binary files and files on another Mac (Remote hosts) stay read-only. Line endings and a leading BOM are kept as they were.` and `- Leaving an edited file with Back, or opening another file from the chat, asks first; closing the panel does not.`

`CHANGELOG.md`, under `## Unreleased`:
`- New: the Files tab can edit a text file of the project: press the pencil next to Open, change the text and press Save (⌘S, Ctrl+S on Windows).`

## Files

153a owns `src/shared/editText.ts`, `tests/sharedEditText.test.ts`, `tests/filesWrite.test.ts`. One-concern edits: `src/main/files/service.ts` (`FilesService.write`, `edit` in `readPreview`, the doc comment of line 11 stays),
`src/main/files/regular.ts` (`openRegularForWrite`, `WritableFile`), `src/main/ipc/files.ts` (`write`, `parseText`, `parseWriteBase`), `src/shared/remoteClasses.ts` (`'files:write'` in `OFF`), `tests/filesIpc.test.ts`,
`tests/remoteClasses.test.ts`; shared, one block each: `src/shared/contracts.ts` (the types and the `files.write` line above).

153b owns `src/renderer/src/panel/files/FileEditor.tsx`, `src/renderer/src/panel/files/editModel.ts`, `tests/panelEditModel.test.ts`, `tests/panelFileEditor.test.ts`. One-concern edits: `FilesTab.tsx` (edit state, `requestLeave`,
`readPreview(state, keepScroll | number, after)`, `afterRead` on every re-read, the doc comment of line 56 says `a preview you can edit`), `PreviewHead.tsx` (props and the pencil), `panel.css` (`.fp-editor`, `.fe-gutter`, `.fe-text`),
`UiIcon.tsx` (`edit`), `tests/uiIcon.test.ts`, `tests/panelIcons.test.ts`, `docs/user/right-panel.md`, `CHANGELOG.md`.

Shared: one `STATUS.md` row per part, one row in `docs/slices/README.md`. 153b starts after 153a has landed.

## Done when

The README rules hold; each part: `npm test`, `npm run typecheck`, `npm run build` green; its mutation fails its named test and is reverted; the smoke of the part passes on a test copy; the `STATUS.md` row is `done`;
`claunes-reviewer` returns LAND; then land on main. At release the spec session adds the decision row that supersedes 133.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions (the four consequences are listed for his veto).
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record: `execCommand('insertText')` in a Chromium textarea has a fallback (`insertTab`) and step 2 of the smoke checks Undo.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
