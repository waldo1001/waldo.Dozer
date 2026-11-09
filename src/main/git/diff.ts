import * as nodeFs from 'node:fs'
import { join } from 'node:path'
import type { DiffCommit, DiffFile, DiffStatus, SpaceDiff } from '../../shared/contracts'
import { openRegular } from '../files/regular'
import { runGit, type GitResult } from './run'

/** Slice 57b (B10, P4, P9, P10, P12-P14): what a space's git has to show, as patches. Read-only; never writes to the repo. */
type Deps = { run?: typeof runGit; fs?: typeof nodeFs }

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const MAX_FILES = 500
const MAX_PATCH_LINES = 3000
const MAX_PATCH_BYTES = 1_000_000
const MAX_COMMITS = 50
const SMALL = { timeoutMs: 10_000, maxBytes: 64 * 1024 }
const BIG = { timeoutMs: 30_000, maxBytes: 20 * 1024 * 1024 }
/** Never lets a repo's own config (external diff, textconv, colours, prefixes) change what is read or run. */
const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/']

type StatusEntry = { kind: '1' | '2' | 'u' | '?'; path: string; orig?: string }

/** The entries of `git status --porcelain=v2 -z`: ordinary (`1`), renamed (`2`, followed by the original path), unmerged (`u`), untracked (`?`). */
function parseStatus(text: string): { entries: StatusEntry[]; unborn: boolean } {
  const parts = text.split('\0')
  const entries: StatusEntry[] = []
  let unborn = false
  const after = (line: string, spaces: number): string => {
    let at = -1
    for (let i = 0; i < spaces; i++) at = line.indexOf(' ', at + 1)
    return line.slice(at + 1)
  }
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string
    if (part.startsWith('# branch.oid ')) unborn = part === '# branch.oid (initial)'
    else if (part.startsWith('1 ')) entries.push({ kind: '1', path: after(part, 8) })
    else if (part.startsWith('2 ')) entries.push({ kind: '2', path: after(part, 9), orig: parts[++i] ?? '' })
    else if (part.startsWith('u ')) entries.push({ kind: 'u', path: after(part, 10) })
    else if (part.startsWith('? ')) entries.push({ kind: '?', path: part.slice(2) })
  }
  return { entries, unborn }
}

function lineCount(text: string): number {
  if (text === '') return 0
  const n = text.split('\n').length
  return text.endsWith('\n') ? n - 1 : n
}

const ESCAPES: Record<string, number> = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, '\\': 92, '"': 34 }

/** git C-quotes a name holding `"`, `\`, a control character (or a non-ASCII byte unless core.quotePath=false): `"q\"x.ts"`. Returns the real name. */
function unquote(text: string): string {
  if (!(text.length >= 2 && text.startsWith('"') && text.endsWith('"'))) return text
  const bytes: number[] = []
  const body = text.slice(1, -1)
  for (let i = 0; i < body.length; i++) {
    const ch = body[i] as string
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf8'))
      continue
    }
    const octal = /^[0-7]{1,3}/.exec(body.slice(i + 1, i + 4))?.[0]
    if (octal !== undefined) {
      bytes.push(Number.parseInt(octal, 8) & 0xff)
      i += octal.length
    } else {
      const next = body[++i] ?? ''
      bytes.push(ESCAPES[next] ?? next.charCodeAt(0))
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

/** The end index (exclusive) of the C-quoted token that starts at `start` (a `"`), or -1. */
function quotedEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '"') return i + 1
  }
  return -1
}

/** The file of one `diff --git` chunk: status letter, paths, binary flag and the patch from its first `@@` line (or tooLarge). */
function fileOfChunk(chunk: string): DiffFile {
  const at = chunk.search(/^@@ /m)
  const header = at === -1 ? chunk : chunk.slice(0, at)
  const patch = at === -1 ? '' : chunk.slice(at)
  const firstLine = header.slice(0, header.indexOf('\n') === -1 ? header.length : header.indexOf('\n'))
  const rest = firstLine.slice('diff --git '.length)
  let path: string
  let oldPath: string | undefined
  let status: DiffStatus = 'M'
  const from = /^rename from (.*)$/m.exec(header)?.[1]
  const to = /^rename to (.*)$/m.exec(header)?.[1]
  if (from !== undefined && to !== undefined) {
    status = 'R'
    oldPath = unquote(from)
    path = unquote(to)
  } else {
    if (/^new file mode /m.test(header)) status = 'A'
    else if (/^deleted file mode /m.test(header)) status = 'D'
    // A non-rename header holds the same name twice: `a/<p> b/<p>`.
    const half = Math.floor((rest.length - 5) / 2)
    if (rest.startsWith('"')) {
      // Quoted: `"a/<p>" "b/<p>"`; the second token is the new name.
      const end = quotedEnd(rest, 0)
      const second = end === -1 ? rest : unquote(rest.slice(end + 1))
      path = second.startsWith('b/') ? second.slice(2) : second
    } else path = rest.startsWith('a/') && half > 0 ? rest.slice(2, 2 + half) : rest
  }
  const binary = /^Binary files .* differ$/m.test(header) || /^GIT binary patch$/m.test(header)
  const base: DiffFile = { path, status, binary, tooLarge: null, patch: '' }
  if (oldPath !== undefined) base.oldPath = oldPath
  if (binary) return base
  const lines = lineCount(patch)
  if (lines > MAX_PATCH_LINES || Buffer.byteLength(patch) > MAX_PATCH_BYTES) return { ...base, tooLarge: lines }
  return { ...base, patch }
}

/** Files of a `git diff` / `git log -p` output: split at the `diff --git ` lines. */
function filesOf(text: string): DiffFile[] {
  const files: DiffFile[] = []
  for (const chunk of text.split(/^(?=diff --git )/m)) {
    if (chunk.startsWith('diff --git ')) files.push(fileOfChunk(chunk))
  }
  return files
}

/** P13: an untracked file as added lines; a symlink, FIFO, unreadable or binary one has no patch. */
function untrackedFile(path: string, root: string, fs: typeof nodeFs): DiffFile {
  const binary: DiffFile = { path, status: '?', binary: true, tooLarge: null, patch: '' }
  try {
    const file = openRegular(fs, join(root, path))
    if (file === null) return binary
    try {
      const size = file.stat.size
      const buffer = file.read(Math.min(size, MAX_PATCH_BYTES + 1))
      if (buffer.subarray(0, 8000).includes(0)) return binary
      const text = buffer.toString('utf8')
      const lines = lineCount(text)
      if (size > MAX_PATCH_BYTES || lines > MAX_PATCH_LINES) return { ...binary, binary: false, tooLarge: lines }
      if (lines === 0) return { ...binary, binary: false }
      const body = text.split('\n')
      if (text.endsWith('\n')) body.pop()
      return { ...binary, binary: false, patch: `@@ -0,0 +1,${lines} @@\n${body.map((line) => `+${line}`).join('\n')}\n` }
    } finally {
      file.close()
    }
  } catch {
    return binary
  }
}

function errorOf(result: Exclude<GitResult, { kind: 'ok' }>): { error: string } {
  return { error: result.kind === 'missing' ? 'git not found' : `git failed: ${result.reason}` }
}

/** The uncommitted changes (tracked, against HEAD or the empty tree, then untracked) and the 50 newest commits on no remote. */
export async function spaceDiff(path: string, deps: Deps = {}): Promise<SpaceDiff> {
  const run = deps.run ?? runGit
  const fs = deps.fs ?? nodeFs

  const status = await run(path, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], { timeoutMs: 10_000, maxBytes: 5_000_000 })
  if (status.kind !== 'ok') return errorOf(status)
  const { entries, unborn } = parseStatus(status.stdout.toString('utf8'))
  let truncated = status.truncated

  const remotes = await run(path, ['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes'], SMALL)
  if (remotes.kind !== 'ok') return errorOf(remotes)
  const hasRemote = remotes.stdout.toString('utf8').trim() !== ''

  let budget = MAX_FILES
  const take = (files: DiffFile[]): DiffFile[] => {
    if (files.length > budget) truncated = true
    const kept = files.slice(0, Math.max(0, budget))
    budget -= kept.length
    return kept
  }

  // Uncommitted tracked changes: one list against HEAD, staged and unstaged together (P12).
  const tracked = entries.some((entry) => entry.kind !== '?')
  let trackedFiles: DiffFile[] = []
  if (tracked) {
    const patch = await run(path, ['diff', ...DIFF_FLAGS, '-M', '--patch', unborn ? EMPTY_TREE : 'HEAD'], BIG)
    if (patch.kind !== 'ok') return errorOf(patch)
    if (patch.truncated) truncated = true
    trackedFiles = filesOf(patch.stdout.toString('utf8'))
    const unmerged = new Set(entries.filter((entry) => entry.kind === 'u').map((entry) => entry.path))
    for (const file of trackedFiles) if (unmerged.has(file.path)) file.status = 'U'
    for (const entry of entries) {
      if (entry.kind === 'u' && !trackedFiles.some((file) => file.path === entry.path)) trackedFiles.push({ path: entry.path, status: 'U', binary: false, tooLarge: null, patch: '' })
    }
  }
  const uncommitted = take(trackedFiles)
  for (const entry of entries) {
    if (entry.kind !== '?') continue
    if (budget <= 0) {
      truncated = true
      break
    }
    uncommitted.push(...take([untrackedFile(entry.path, path, fs)]))
  }

  // Not pushed: commits on HEAD that no remote-tracking branch has (P9), newest first.
  let ahead = 0
  let olderNotShown = 0
  const notPushed: DiffCommit[] = []
  if (!unborn && hasRemote) {
    const count = await run(path, ['rev-list', '--count', 'HEAD', '--not', '--remotes'], SMALL)
    if (count.kind !== 'ok') return errorOf(count)
    const n = Number.parseInt(count.stdout.toString('utf8').trim(), 10)
    ahead = Number.isFinite(n) && n > 0 ? n : 0
    olderNotShown = Math.max(0, ahead - MAX_COMMITS)
    if (ahead > 0) {
      const log = await run(path, ['log', ...DIFF_FLAGS, '--no-show-signature', '-M', '--patch', `--max-count=${MAX_COMMITS}`, '--format=%x1e%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1f', 'HEAD', '--not', '--remotes'], BIG)
      if (log.kind !== 'ok') return errorOf(log)
      if (log.truncated) truncated = true
      for (const record of log.stdout.toString('utf8').split('\x1e')) {
        const [hash, short, author, date, subject, rest] = record.split('\x1f')
        if (!hash || short === undefined || author === undefined || date === undefined || subject === undefined) continue
        notPushed.push({ hash, short, author, date, subject, files: take(filesOf(rest ?? '')) })
      }
    }
  }
  return { uncommitted, notPushed, ahead, olderNotShown, truncated }
}
