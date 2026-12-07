import type * as NodeFs from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { imageMediaType, isPdfBytes, looksLikeText } from '../../shared/attachmentKinds'
import { mentionedPaths, resolvePathRef as resolvePosixPathRef, type PathRef } from '../../shared/chatPaths'
import type { ChatEvent, FileEditInfo, FileEntry, FileListing, FilePreview, FileWriteBase, FileWriteResult, SessionEnvironment, SessionId, SessionSummary } from '../../shared/contracts'
import { detectFormat, toFileText } from '../../shared/editText'
import { classifyPath, isInside, isOpenable, isRefused, type BoundaryContext } from './boundary'
import { readBranch } from './git'
import { openRegular, openRegularForWrite, type OpenedFile } from './regular'
import { createFileWatchers, type WatchHandle } from './watcher'

/**
 * Slice 17b (decisions 133-137, 152-154): the project's files for the right panel, read with Node `fs` in main (never `Query.readFile`, 137),
 * so it works on empty and restored sessions. The renderer is untrusted: every path is resolved here, checked on its real path against the
 * project, the session's chat paths and the refused locations, and nothing else is read. File content is never logged.
 */

/** The shared `resolvePathRef` walks '/' segments; on Windows the same three rules (rooted, `~/`, relative to the project) go through node path. POSIX is unchanged. */
function resolvePathRef(ref: PathRef, projectPath: string, home: string): string {
  if (process.platform !== 'win32') return resolvePosixPathRef(ref, projectPath, home)
  // a `file:///C:/x` target decodes to `/C:/x`: the leading slash is the URL's, not a rooted path
  const path = /^\/[A-Za-z]:[\\/]/.test(ref.path) ? ref.path.slice(1) : ref.path
  if (isAbsolute(path)) return resolve(path)
  if (path.startsWith('~/') || path.startsWith('~\\')) return resolve(home, path.slice(2))
  return resolve(projectPath, path)
}

export interface FilesShell {
  /** `shell.openPath`: resolves to '' or an error message. */
  openPath(path: string): Promise<string>
  showItemInFolder(path: string): void
}

export interface FilesServiceDeps {
  manager: { list(): SessionSummary[]; loadEvents(id: SessionId): Promise<ChatEvent[]> }
  accounts: () => ReadonlyArray<{ configDir: string }>
  /** Slice 45, B10 (P24): whether a folder is the chat folder. A chat has no files; `environment` still answers. */
  isChat?: (path: string) => boolean
  /** `os.homedir()`. */
  home: string
  /** `CLAUNES_HOME` (decision 136 refuses its `accounts` folder). */
  claunesHome: string
  shell: FilesShell
  /** Slice 47: launches VS Code on a folder; rejects with a text for the user. Optional, like `isChat`, so existing test deps stay valid. */
  openFolderInVsCode?: (folder: string) => Promise<void>
  fs: typeof NodeFs
  /** Decision 1779: folders of the running app that a write must never change. Default: `appFolders()` (`CLAUNES_AGENTS_APP` and the bundle or folder of `process.execPath`). */
  appPaths?: () => string[]
  /** `fs.watch` on a file. */
  watch: (path: string, onEvent: (eventType: string) => void) => WatchHandle
  emit: (sessionId: SessionId, path: string, deleted: boolean) => void
}

export interface FilesService {
  list(sessionId: SessionId, dir: string): Promise<FileListing>
  read(sessionId: SessionId, path: string): Promise<FilePreview>
  open(sessionId: SessionId, path: string): Promise<void>
  reveal(sessionId: SessionId, path: string): Promise<void>
  /** Slice 47: opens the session's own project folder in VS Code (decisions 358-365). */
  openInVsCode(sessionId: SessionId): Promise<void>
  watch(sessionId: SessionId, path: string | null): Promise<void>
  /** Slice 153 (decisions 1741-1755): writes the text of a project file in place; project files only. */
  write(sessionId: SessionId, path: string, text: string, base: FileWriteBase): Promise<FileWriteResult>
  environment(sessionId: SessionId): Promise<SessionEnvironment>
  /** For quit: closes every watcher. */
  closeAll(): void
}

const MAX_ENTRIES = 5000
const TEXT_LIMIT = 1024 * 1024
const IMAGE_LIMIT = 10 * 1024 * 1024
const SNIFF_BYTES = 8192
const EDIT_TOO_LARGE = 'This file is larger than 1 MB, so it cannot be edited here.'
const EDIT_NOT_TEXT = 'This file is not text, so it cannot be edited here.'
/** Decision 1779 (slice 153): the reason for a write-only refusal, the pencil's title and the text of a refused `write`. */
const EDIT_PROTECTED = "Claunes does not change its own or Claude's settings files from here."
/** Decision 1779 (slice 153): a file with more than one name (a hard link) is neither edited nor written. */
const EDIT_LINKED = 'This file is linked from more than one place, so it cannot be edited here.'
/** Lower case, as the spec words it. */
const NOT_PART = 'not part of this session'
/** `panel.environment` reads at most this much of a `.git/HEAD` or `.git` file. */
const ENV_READ_LIMIT = 4096
const TEXT_NAMES: ReadonlySet<string> = new Set(['makefile', 'dockerfile', 'gemfile', 'rakefile', 'podfile', 'procfile'])

interface Access {
  summary: SessionSummary
  resolved: string
  real: string
  cls: 'project' | 'granted'
  ctx: BoundaryContext & { refusedIds: ReadonlySet<string> }
}

/** `fs.realpathSync.native` of the longest existing prefix plus the rest, so a deleted file still classifies (and a link anywhere on the way counts). Native: it also returns the case the disk stores. */
function realpathLooseWith(fs: typeof NodeFs, path: string): string {
  try {
    return fs.realpathSync.native(path)
  } catch {
    if (process.platform === 'win32') {
      const parent = dirname(path)
      if (parent === path || path === '') return path
      return join(realpathLooseWith(fs, parent), basename(path))
    }
    if (path === '/' || path === '') return path
    const cut = path.lastIndexOf('/')
    const parent = cut <= 0 ? '/' : path.slice(0, cut)
    return join(realpathLooseWith(fs, parent), path.slice(cut + 1))
  }
}

/**
 * Decision 136 (slice 122e: exported, so the folder picker of a host lists with the same locked places): every root the file panel refuses,
 * each also in its link-free form.
 */
export function refusedRoots(deps: Pick<FilesServiceDeps, 'accounts' | 'home' | 'claunesHome' | 'fs'>): string[] {
  const { home, claunesHome } = deps
  const realpathLoose = (path: string): string => realpathLooseWith(deps.fs, path)
  // Identity (device and inode) sees a hard link only to a root that is itself a file, hence each account's token file is a root of its own.
  // A hard link to any other file inside a refused folder (an `id_rsa`, a run file) is not detected: that would need every file's link
  // count, and refusing `nlink > 1` would break pnpm's node_modules. Residual, decision 238.
  const roots = [
    ...deps.accounts().map((a) => a.configDir),
    ...deps.accounts().map((a) => join(a.configDir, '.credentials.json')),
    join(claunesHome, 'accounts'),
    // Decision 80's run files (settings and MCP configs with secrets); added to the refused locations by decision 238.
    join(claunesHome, 'run'),
    join(home, '.claunes', 'accounts'),
    join(home, '.claunes', 'run'),
    join(home, '.clauth'),
    // Slice 66, B7.6 (decision 660): the ChatGPT app's Codex home holds its login.
    join(home, '.codex'),
    // Slice 70, B7.6 (P9): the Copilot CLI's own home and gh's, which holds a GitHub token.
    join(home, '.copilot'),
    join(home, '.config', 'gh'),
    join(home, '.claude', '.credentials.json'),
    join(home, '.ssh'),
    join(home, 'Library', 'Keychains')
  ]
  return [...new Set(roots.flatMap((root) => [root, realpathLoose(root)]))]
}

/**
 * Decision 1779: the folders of the running app. `CLAUNES_AGENTS_APP` is the `.app` bundle (macOS) or the folder of the exe (Windows), as
 * `appPaths` of the Trash guard in `spaces/instance.ts` takes it; `process.execPath` is the binary inside, so for a write its enclosing `.app`
 * bundle (an Electron.app under `node_modules` when run with `npm run dev`) or else its folder is the root. Changing a file there breaks the
 * signature or the files of a running copy.
 */
export function appFolders(env: NodeJS.ProcessEnv = process.env, execPath: string = process.execPath): string[] {
  const out: string[] = []
  const fromEnv = env['CLAUNES_AGENTS_APP']
  if (typeof fromEnv === 'string' && fromEnv !== '') out.push(fromEnv)
  if (execPath !== '') {
    const bundle = /^(.*\.app)(?=[\\/]|$)/i.exec(execPath)
    out.push(bundle ? bundle[1]! : dirname(execPath))
  }
  return out
}

/**
 * Decision 1779: places the panel reads (decision 65) but never writes: Claude's own folder and settings file, Claunes' own folders and the
 * running app's folders, each also in its link-free form. `protectedDirs` of the Trash guard in `spaces/instance.ts` is inline there; its
 * `.codex`, `.copilot` and `.clauth` are in `refusedRoots` above (reads refuse them too).
 */
export function writeRefusedRoots(deps: Pick<FilesServiceDeps, 'home' | 'claunesHome' | 'fs' | 'appPaths'>): string[] {
  const { home, claunesHome } = deps
  const roots = [claunesHome, join(home, '.claunes'), join(home, '.claude'), join(home, '.claude.json'), ...(deps.appPaths ?? appFolders)()]
  return [...new Set(roots.flatMap((root) => [root, realpathLooseWith(deps.fs, root)]))]
}

export function createFilesService(deps: FilesServiceDeps): FilesService {
  const { fs } = deps
  const watchers = createFileWatchers({
    watch: deps.watch,
    exists: (path) => fs.existsSync(path),
    emit: deps.emit
  })
  const grantCache = new Map<SessionId, { assistantMessages: number; real: Set<string>; roots: string[] }>()
  const watchGeneration = new Map<SessionId, number>()

  const realpathLoose = (path: string): string => realpathLooseWith(fs, path)

  /** `dev:ino` of a path, `null` when it does not exist; any other error throws (the boundary then fails closed). */
  function idOf(path: string): string | null {
    try {
      const st = fs.statSync(path, { bigint: true })
      return `${st.dev}:${st.ino}`
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return null
      throw error
    }
  }

  /**
   * `O_NOFOLLOW` covers only the last component, so a folder on the way can be swapped for a link between the gate and the open. After the
   * open (and again after the read) the path must still be its own real path and name the very file that is open; otherwise the content is
   * thrown away. Residual, plainly: Node has no `openat`, so a swap out and back inside the window between this check and the end of the
   * read stays possible, and `shell.openPath` takes a path, so a swap after the last check opens whatever is there.
   */
  function assertSameFile(real: string, file: OpenedFile): void {
    let now: string
    let id: string | null
    try {
      now = fs.realpathSync.native(real)
      id = idOf(real)
    } catch {
      throw new Error(NOT_PART)
    }
    if (now !== real || id !== file.id) throw new Error(NOT_PART)
  }

  const refusedRootsNow = (): string[] => refusedRoots(deps)

  /** Decision 1779: true when the open file is one of `writeRefusedRoots` or inside one, by name (case-folded) and by identity (`dev:ino`, also of its folders). */
  function writeProtected(real: string, file: OpenedFile): boolean {
    const roots = writeRefusedRoots(deps)
    const ids = new Set<string>()
    for (const root of roots) {
      try {
        const id = idOf(root)
        if (id !== null) ids.add(id)
      } catch {
        // a root that cannot be examined still matches by name
      }
    }
    if (ids.has(file.id)) return true
    return isRefused(real, { projectReal: '', grants: new Set(), refusedRoots: roots, refusedIds: ids, idOf })
  }

  function sessionOf(sessionId: SessionId): SessionSummary {
    const summary = deps.manager.list().find((s) => s.id === sessionId)
    if (!summary) throw new Error('Unknown session')
    return summary
  }

  /** B10: `list`, `read`, `open`, `reveal` and `watch` refuse a chat before anything else is looked at. */
  function assertNotChat(sessionId: SessionId): void {
    if (deps.isChat?.(sessionOf(sessionId).projectPath)) throw new Error('A chat has no files.')
  }

  function checkRaw(raw: string): void {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096 || raw.includes('\0')) throw new Error('Invalid path')
  }

  async function grantsFor(summary: SessionSummary): Promise<{ real: Set<string>; roots: string[] }> {
    const events = await deps.manager.loadEvents(summary.id)
    // Keyed on the assistant messages, not the log length: a final message replaces its streamed deltas, so the length can repeat.
    const assistantMessages = events.reduce((n, event) => n + (event.type === 'assistant_message' ? 1 : 0), 0)
    const cached = grantCache.get(summary.id)
    if (cached && cached.assistantMessages === assistantMessages) return cached
    const real = new Set<string>()
    for (const event of events) {
      for (const mention of mentionedPaths(event)) real.add(realpathLoose(resolvePathRef({ path: mention, line: null }, summary.projectPath, deps.home)))
    }
    // Slice 91 (P3): a mentioned folder grants its subtree, except the home folder and every folder above it, which grant only themselves.
    const homeReal = realpathLoose(deps.home)
    const roots = [...real].filter((g) => !isInside(homeReal, g))
    const entry = { assistantMessages, real, roots }
    grantCache.set(summary.id, entry)
    return entry
  }

  /** The one boundary context: refused roots by name and by identity (device and inode), the project and the grants. */
  function context(summary: SessionSummary, grants: ReadonlySet<string>, grantRoots: readonly string[] = []): Access['ctx'] {
    const roots = refusedRootsNow()
    const refusedIds = new Set<string>()
    for (const root of roots) {
      try {
        const id = idOf(root)
        if (id !== null) refusedIds.add(id)
      } catch {
        // a root that cannot be examined still matches by name
      }
    }
    return { projectReal: realpathLoose(summary.projectPath), grants, grantRoots, refusedRoots: roots, refusedIds, idOf }
  }

  /** The one gate: project or chat-mentioned (`allowGranted`), never a refused location. Throws `not part of this session` otherwise. */
  async function access(sessionId: SessionId, raw: string, allowGranted: boolean): Promise<Access> {
    checkRaw(raw)
    const summary = sessionOf(sessionId)
    const resolved = resolvePathRef({ path: raw, line: null }, summary.projectPath, deps.home)
    const real = realpathLoose(resolved)
    let ctx = context(summary, new Set())
    let cls = classifyPath(real, ctx)
    if (cls === 'outside' && allowGranted) {
      const granted = await grantsFor(summary)
      ctx = context(summary, granted.real, granted.roots)
      cls = classifyPath(real, ctx)
    }
    if (cls !== 'project' && !(allowGranted && cls === 'granted')) throw new Error(NOT_PART)
    return { summary, resolved, real, cls, ctx }
  }

  const statOf = (path: string): NodeFs.Stats | null => {
    try {
      return fs.statSync(path)
    } catch {
      return null
    }
  }

  /** A file for `panel.environment`: through the same gate, a regular file only; of a larger file only the first 4 KB are read (the first line is all that is used). `undefined` for anything else. */
  function readSmall(summary: SessionSummary): (path: string) => string | undefined {
    const ctx = context(summary, new Set())
    return (path) => {
      try {
        const real = realpathLoose(path)
        if (isRefused(real, ctx)) return undefined
        const file = openRegular(fs, real)
        if (!file) return undefined
        try {
          if (ctx.refusedIds.has(file.id)) return undefined
          assertSameFile(real, file)
          const text = file.read(Math.min(file.stat.size, ENV_READ_LIMIT)).toString('utf8')
          assertSameFile(real, file)
          return text
        } finally {
          file.close()
        }
      } catch {
        return undefined
      }
    }
  }

  function languageOf(name: string): string | null {
    const lower = name.toLowerCase()
    const ext = extname(lower).slice(1)
    if (ext === 'md' || ext === 'markdown') return 'markdown'
    if (ext) return ext
    return TEXT_NAMES.has(lower) ? lower : null
  }

  /** The preview of an open file, all from its descriptor. */
  function readPreview(file: OpenedFile, real: string, base: { path: string; outsideProject: boolean }): FilePreview {
    const st = file.stat
    const name = basename(real)
    const opening = isOpenable(st, name)
    const common = { ...base, size: st.size, openable: opening.openable, openRefusedReason: opening.reason }
    const head = file.read(Math.min(st.size, SNIFF_BYTES))
    const mediaType = imageMediaType(head)
    const svg = extname(name).toLowerCase() === '.svg' && looksLikeText(head)
    // The bytes decide, not the extension (F6): an image by its signature, a PDF as binary, anything else that reads as text is text.
    if (mediaType || svg) {
      if (st.size > IMAGE_LIMIT) return { ...common, kind: 'none', reason: 'too_large' }
      return { ...common, kind: 'image', dataUrl: `data:${mediaType ?? 'image/svg+xml'};base64,${file.read(st.size).toString('base64')}` }
    }
    if (isPdfBytes(head) || !looksLikeText(head)) return { ...common, kind: 'none', reason: 'binary' }
    let buffer = file.read(Math.min(st.size, TEXT_LIMIT))
    let truncated = false
    if (st.size > TEXT_LIMIT) {
      truncated = true
      const cut = buffer.lastIndexOf(0x0a)
      if (cut >= 0) buffer = buffer.subarray(0, cut + 1)
    }
    return { ...common, kind: 'text', text: buffer.toString('utf8'), truncated, language: languageOf(name), edit: editInfo(file, real, base.outsideProject, truncated ? undefined : buffer) }
  }

  /** Slice 153: whether a text file can be edited here, the first rule that applies decides (spec 153, `Which file can be edited`). */
  function editInfo(file: OpenedFile, real: string, outsideProject: boolean, whole?: Buffer): FileEditInfo {
    const st = file.stat
    if (outsideProject) return { editable: false, reason: 'Only files of the project can be edited here.' }
    if (writeProtected(real, file)) return { editable: false, reason: EDIT_PROTECTED }
    if (st.nlink > 1) return { editable: false, reason: EDIT_LINKED }
    if (st.size > TEXT_LIMIT) return { editable: false, reason: EDIT_TOO_LARGE }
    // `readPreview` already holds the whole file when it was not truncated
    const bytes = whole ?? file.read(st.size)
    if (bytes.includes(0)) return { editable: false, reason: EDIT_NOT_TEXT }
    let text: string
    try {
      // ignoreBOM: keep a leading U+FEFF in the text, `detectFormat` reads it
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    } catch {
      return { editable: false, reason: 'This file is not valid UTF-8, so editing it here could damage it.' }
    }
    const format = detectFormat(text)
    if (format.loneCr) return { editable: false, reason: 'This file has old Mac line endings (CR only), so it cannot be edited here.' }
    return { editable: true, version: versionOf(st), eol: format.eol, bom: format.bom }
  }

  const versionOf = (st: { size: number; mtimeMs: number }): string => `${st.size}:${st.mtimeMs}`

  /** The text for the user of a failed write: a permission or disk problem in words, anything else as it is. */
  function writeFailure(error: unknown): Error {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return new Error('You do not have permission to write this file.')
    if (code === 'ENOSPC') return new Error('The disk is full.')
    return new Error(error instanceof Error ? error.message : String(error))
  }

  return {
    async list(sessionId, dir) {
      assertNotChat(sessionId)
      const { resolved, real, ctx } = await access(sessionId, dir, true)
      const st = statOf(real)
      if (!st) throw new Error('Folder not found')
      if (!st.isDirectory()) throw new Error('Not a directory')
      const dirents = fs.readdirSync(real, { withFileTypes: true }).filter((d) => d.name !== '.git')
      const kindOf = (d: NodeFs.Dirent): FileEntry['kind'] => (d.isSymbolicLink() ? 'link' : d.isDirectory() ? 'dir' : 'file')
      const sorted = dirents
        .map((d) => ({ name: d.name, kind: kindOf(d) }))
        .sort((a, b) => {
          const group = (a.kind === 'dir' ? 0 : 1) - (b.kind === 'dir' ? 0 : 1)
          if (group !== 0) return group
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
        })
      const entries = sorted.slice(0, MAX_ENTRIES).map((d): FileEntry => {
        const path = join(resolved, d.name)
        // The folder itself passed the gate, so a plain entry needs only its own check; a link is judged by its target and that target's ancestors.
        const realChild = d.kind === 'link' ? realpathLoose(path) : join(real, d.name)
        let size: number | null = null
        if (d.kind === 'file') {
          try {
            size = fs.lstatSync(path).size
          } catch {
            size = null
          }
        }
        return { name: d.name, path, kind: d.kind, size, locked: isRefused(realChild, ctx, d.kind !== 'link') }
      })
      return { entries, truncated: sorted.length > MAX_ENTRIES, total: sorted.length }
    },

    async read(sessionId, path) {
      assertNotChat(sessionId)
      const { resolved, real, cls, ctx } = await access(sessionId, path, true)
      const base = { path: resolved, outsideProject: cls !== 'project' }
      // Slice 91: a folder answers as a folder, before any open.
      if (statOf(real)?.isDirectory()) return { ...base, size: null, openable: false, openRefusedReason: null, kind: 'none', reason: 'folder' }
      // One open, then kind, size, mode and bytes from that descriptor; the path is compared with the open file after the open and after the read (assertSameFile).
      const file = openRegular(fs, real)
      if (!file) return { ...base, size: null, openable: false, openRefusedReason: null, kind: 'none', reason: 'missing' }
      try {
        if (ctx.refusedIds.has(file.id)) throw new Error(NOT_PART)
        assertSameFile(real, file)
        const result = readPreview(file, real, base)
        assertSameFile(real, file)
        return result
      } finally {
        file.close()
      }
    },


    async open(sessionId, path) {
      assertNotChat(sessionId)
      const { real, ctx } = await access(sessionId, path, true)
      const file = openRegular(fs, real)
      if (!file) throw new Error('That is not a file that can be opened')
      let opening: ReturnType<typeof isOpenable>
      try {
        if (ctx.refusedIds.has(file.id)) throw new Error(NOT_PART)
        opening = isOpenable(file.stat, basename(real))
        if (!opening.openable) throw new Error(opening.reason ?? 'This file cannot be opened')
        // The last look before the path goes to the shell, which takes a path, not a descriptor: a swap after this line opens whatever is there.
        assertSameFile(real, file)
      } finally {
        file.close()
      }
      const failure = await deps.shell.openPath(real)
      if (failure) throw new Error(failure)
    },

    async reveal(sessionId, path) {
      assertNotChat(sessionId)
      const { real } = await access(sessionId, path, true)
      if (!fs.existsSync(real)) throw new Error('That file no longer exists')
      deps.shell.showItemInFolder(real)
    },

    /** Slice 47: the path is always the session's own project path (the renderer sends none), through the same gate as `reveal` without the chat grants. */
    async openInVsCode(sessionId) {
      assertNotChat(sessionId)
      const { real } = await access(sessionId, sessionOf(sessionId).projectPath, false)
      if (!statOf(real)?.isDirectory()) throw new Error('That folder no longer exists')
      if (!deps.openFolderInVsCode) throw new Error('VS Code could not be opened.')
      await deps.openFolderInVsCode(real)
    },

    async watch(sessionId, path) {
      assertNotChat(sessionId)
      // Every call, also a stop, takes the next number first: a watch that is still resolving when a later call comes in must not start (F7).
      const generation = (watchGeneration.get(sessionId) ?? 0) + 1
      watchGeneration.set(sessionId, generation)
      if (path === null) {
        watchers.watch(sessionId, null, null)
        return
      }
      const { resolved, real } = await access(sessionId, path, true)
      if (watchGeneration.get(sessionId) !== generation) return
      watchers.watch(sessionId, resolved, real)
    },

    async write(sessionId, path, text, base) {
      assertNotChat(sessionId)
      const { real, ctx } = await access(sessionId, path, false)
      const bytes = Buffer.from(toFileText(text, { eol: base.eol, bom: base.bom }), 'utf8')
      if (bytes.length > TEXT_LIMIT) throw new Error('This file would be larger than 1 MB, so it cannot be saved here.')
      let file: ReturnType<typeof openRegularForWrite>
      try {
        file = openRegularForWrite(fs, real)
      } catch (error) {
        throw writeFailure(error)
      }
      if (!file) return { ok: false, reason: 'missing' }
      try {
        if (ctx.refusedIds.has(file.id)) throw new Error(NOT_PART)
        assertSameFile(real, file)
        // Decision 1779: before any byte changes, on the open descriptor.
        if (writeProtected(real, file)) throw new Error(EDIT_PROTECTED)
        if (file.statNow().nlink > 1) throw new Error(EDIT_LINKED)
        if (!base.overwrite && versionOf(file.statNow()) !== base.version) return { ok: false, reason: 'changed' }
        // The write is in place (decision 1750): same inode, owner, mode and links. A failure puts the old bytes back once.
        const current = file.statNow().size
        const original = current <= TEXT_LIMIT ? file.read(current) : null
        try {
          file.replace(bytes)
        } catch (error) {
          if (original) {
            try {
              file.replace(original)
            } catch {
              // the first error is the one the user gets
            }
          }
          throw writeFailure(error)
        }
        return { ok: true, version: versionOf(file.statNow()) }
      } finally {
        file.close()
      }
    },

    async environment(sessionId) {
      const summary = sessionOf(sessionId)
      // F3: `.git/HEAD` and a `.git` pointer are untrusted files of the project: read through the gate, regular files only, 4 KB at most.
      return { projectPath: summary.projectPath, branch: readBranch(summary.projectPath, { readFile: readSmall(summary) }), home: deps.home }
    },

    closeAll() {
      watchers.closeAll()
    }
  }
}
