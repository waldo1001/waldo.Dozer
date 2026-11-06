import type * as NodeFs from 'node:fs'
import { basename, extname, join } from 'node:path'
import { detectKind, imageMediaType, looksLikeText } from '../../shared/attachmentKinds'
import { mentionedPaths, resolvePathRef } from '../../shared/chatPaths'
import type { ChatEvent, FileEntry, FileListing, FilePreview, SessionEnvironment, SessionId, SessionSummary } from '../../shared/contracts'
import { classifyPath, isOpenable, type BoundaryContext, type PathClass } from './boundary'
import { readBranch } from './git'
import { createFileWatchers, type WatchHandle } from './watcher'

/**
 * Slice 17b (decisions 133-137, 152-154): the project's files for the right panel, read with Node `fs` in main (never `Query.readFile`, 137),
 * so it works on empty and restored sessions. The renderer is untrusted: every path is resolved here, checked on its real path against the
 * project, the session's chat paths and the refused locations, and nothing else is read. File content is never logged.
 */

export interface FilesShell {
  /** `shell.openPath`: resolves to '' or an error message. */
  openPath(path: string): Promise<string>
  showItemInFolder(path: string): void
}

export interface FilesServiceDeps {
  manager: { list(): SessionSummary[]; loadEvents(id: SessionId): Promise<ChatEvent[]> }
  accounts: () => ReadonlyArray<{ configDir: string }>
  /** `os.homedir()`. */
  home: string
  /** `CLAUNES_HOME` (decision 136 refuses its `accounts` folder). */
  claunesHome: string
  shell: FilesShell
  fs: typeof NodeFs
  /** `fs.watch` on a file. */
  watch: (path: string, onEvent: (eventType: string) => void) => WatchHandle
  emit: (sessionId: SessionId, path: string, deleted: boolean) => void
}

export interface FilesService {
  list(sessionId: SessionId, dir: string): Promise<FileListing>
  read(sessionId: SessionId, path: string): Promise<FilePreview>
  open(sessionId: SessionId, path: string): Promise<void>
  reveal(sessionId: SessionId, path: string): Promise<void>
  watch(sessionId: SessionId, path: string | null): Promise<void>
  environment(sessionId: SessionId): Promise<SessionEnvironment>
  /** For quit: closes every watcher. */
  closeAll(): void
}

const MAX_ENTRIES = 5000
const TEXT_LIMIT = 1024 * 1024
const IMAGE_LIMIT = 10 * 1024 * 1024
const SNIFF_BYTES = 8192
const NOT_PART = 'Not part of this session'
const TEXT_NAMES: ReadonlySet<string> = new Set(['makefile', 'dockerfile', 'gemfile', 'rakefile', 'podfile', 'procfile'])

interface Access {
  summary: SessionSummary
  resolved: string
  real: string
  cls: 'project' | 'granted'
}

export function createFilesService(deps: FilesServiceDeps): FilesService {
  const { fs } = deps
  const watchers = createFileWatchers({
    watch: deps.watch,
    exists: (path) => fs.existsSync(path),
    emit: deps.emit
  })
  const grantCache = new Map<SessionId, { length: number; real: Set<string> }>()

  /** `fs.realpath` of the longest existing prefix plus the rest, so a deleted file still classifies (and a link anywhere on the way counts). */
  function realpathLoose(path: string): string {
    try {
      return fs.realpathSync(path)
    } catch {
      if (path === '/' || path === '') return path
      const cut = path.lastIndexOf('/')
      const parent = cut <= 0 ? '/' : path.slice(0, cut)
      return join(realpathLoose(parent), path.slice(cut + 1))
    }
  }

  function refusedRoots(): string[] {
    const { home, claunesHome } = deps
    const roots = [
      ...deps.accounts().map((a) => a.configDir),
      join(claunesHome, 'accounts'),
      join(home, '.claunes', 'accounts'),
      join(home, '.clauth'),
      join(home, '.claude', '.credentials.json'),
      join(home, '.ssh'),
      join(home, 'Library', 'Keychains')
    ]
    return [...new Set(roots.flatMap((root) => [root, realpathLoose(root)]))]
  }

  function sessionOf(sessionId: SessionId): SessionSummary {
    const summary = deps.manager.list().find((s) => s.id === sessionId)
    if (!summary) throw new Error('Unknown session')
    return summary
  }

  function checkRaw(raw: string): void {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096 || raw.includes('\0')) throw new Error('Invalid path')
  }

  async function grantsFor(summary: SessionSummary): Promise<Set<string>> {
    const events = await deps.manager.loadEvents(summary.id)
    const cached = grantCache.get(summary.id)
    if (cached && cached.length === events.length) return cached.real
    const real = new Set<string>()
    for (const event of events) {
      for (const mention of mentionedPaths(event)) real.add(realpathLoose(resolvePathRef({ path: mention, line: null }, summary.projectPath, deps.home)))
    }
    grantCache.set(summary.id, { length: events.length, real })
    return real
  }

  function context(summary: SessionSummary, grants: ReadonlySet<string>): BoundaryContext {
    return { projectReal: realpathLoose(summary.projectPath), grants, refusedRoots: refusedRoots() }
  }

  function classifyResolved(summary: SessionSummary, resolved: string, grants: ReadonlySet<string>): { real: string; cls: PathClass } {
    const real = realpathLoose(resolved)
    return { real, cls: classifyPath(real, context(summary, grants)) }
  }

  /** The one gate: project or chat-mentioned (`allowGranted`), never a refused location. Throws `Not part of this session` otherwise. */
  async function access(sessionId: SessionId, raw: string, allowGranted: boolean): Promise<Access> {
    checkRaw(raw)
    const summary = sessionOf(sessionId)
    const resolved = resolvePathRef({ path: raw, line: null }, summary.projectPath, deps.home)
    let { real, cls } = classifyResolved(summary, resolved, new Set())
    if (cls === 'outside' && allowGranted) ({ real, cls } = classifyResolved(summary, resolved, await grantsFor(summary)))
    if (cls !== 'project' && !(allowGranted && cls === 'granted')) throw new Error(NOT_PART)
    return { summary, resolved, real, cls }
  }

  const statOf = (path: string): NodeFs.Stats | null => {
    try {
      return fs.statSync(path)
    } catch {
      return null
    }
  }

  function readHead(path: string, size: number): Buffer {
    const fd = fs.openSync(path, 'r')
    try {
      const buffer = Buffer.alloc(Math.min(size, SNIFF_BYTES))
      const read = fs.readSync(fd, buffer, 0, buffer.length, 0)
      return buffer.subarray(0, read)
    } finally {
      fs.closeSync(fd)
    }
  }

  function readFirst(path: string, length: number): Buffer {
    const fd = fs.openSync(path, 'r')
    try {
      const buffer = Buffer.alloc(length)
      const read = fs.readSync(fd, buffer, 0, length, 0)
      return buffer.subarray(0, read)
    } finally {
      fs.closeSync(fd)
    }
  }

  function languageOf(name: string): string | null {
    const lower = name.toLowerCase()
    const ext = extname(lower).slice(1)
    if (ext === 'md' || ext === 'markdown') return 'markdown'
    if (ext) return ext
    return TEXT_NAMES.has(lower) ? lower : null
  }

  return {
    async list(sessionId, dir) {
      const { summary, resolved, real } = await access(sessionId, dir, false)
      const st = statOf(real)
      if (!st) throw new Error('Folder not found')
      if (!st.isDirectory()) throw new Error('Not a directory')
      const ctx = context(summary, new Set())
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
        const realChild = d.kind === 'link' ? realpathLoose(path) : join(real, d.name)
        let size: number | null = null
        if (d.kind === 'file') {
          try {
            size = fs.lstatSync(path).size
          } catch {
            size = null
          }
        }
        return { name: d.name, path, kind: d.kind, size, locked: classifyPath(realChild, ctx) === 'refused' }
      })
      return { entries, truncated: sorted.length > MAX_ENTRIES, total: sorted.length }
    },

    async read(sessionId, path) {
      const { resolved, real, cls } = await access(sessionId, path, true)
      const outsideProject = cls !== 'project'
      const base = { path: resolved, outsideProject }
      const st = statOf(real)
      if (!st || !st.isFile()) return { ...base, size: null, openable: false, openRefusedReason: null, kind: 'none', reason: 'missing' }
      const name = basename(real)
      const opening = isOpenable(st, name)
      const common = { ...base, size: st.size, openable: opening.openable, openRefusedReason: opening.reason }
      const head = readHead(real, st.size)
      const ext = extname(name).toLowerCase()
      if (ext === '.svg' && looksLikeText(head)) {
        if (st.size > IMAGE_LIMIT) return { ...common, kind: 'none', reason: 'too_large' }
        return { ...common, kind: 'image', dataUrl: `data:image/svg+xml;base64,${fs.readFileSync(real).toString('base64')}` }
      }
      const kind = detectKind(name, head)
      if (kind === 'image') {
        if (st.size > IMAGE_LIMIT) return { ...common, kind: 'none', reason: 'too_large' }
        const type = imageMediaType(head) ?? 'image/png'
        return { ...common, kind: 'image', dataUrl: `data:${type};base64,${fs.readFileSync(real).toString('base64')}` }
      }
      if (kind !== 'text') return { ...common, kind: 'none', reason: 'binary' }
      let buffer = readFirst(real, Math.min(st.size, TEXT_LIMIT))
      let truncated = false
      if (st.size > TEXT_LIMIT) {
        truncated = true
        const cut = buffer.lastIndexOf(0x0a)
        if (cut >= 0) buffer = buffer.subarray(0, cut + 1)
      }
      return { ...common, kind: 'text', text: buffer.toString('utf8'), truncated, language: languageOf(name) }
    },

    async open(sessionId, path) {
      const { real } = await access(sessionId, path, true)
      const st = statOf(real)
      if (!st || !st.isFile()) throw new Error('That file no longer exists')
      const opening = isOpenable(st, basename(real))
      if (!opening.openable) throw new Error(opening.reason ?? 'This file cannot be opened')
      const failure = await deps.shell.openPath(real)
      if (failure) throw new Error(failure)
    },

    async reveal(sessionId, path) {
      const { real } = await access(sessionId, path, true)
      if (!fs.existsSync(real)) throw new Error('That file no longer exists')
      deps.shell.showItemInFolder(real)
    },

    async watch(sessionId, path) {
      if (path === null) {
        watchers.watch(sessionId, null, null)
        return
      }
      const { resolved, real } = await access(sessionId, path, true)
      watchers.watch(sessionId, resolved, real)
    },

    async environment(sessionId) {
      const summary = sessionOf(sessionId)
      const branch = readBranch(summary.projectPath, {
        readFile: (p) => {
          try {
            return fs.readFileSync(p, 'utf8')
          } catch {
            return undefined
          }
        }
      })
      return { projectPath: summary.projectPath, branch }
    },

    closeAll() {
      watchers.closeAll()
    }
  }
}
