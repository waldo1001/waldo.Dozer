import { constants, copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'

/** Slice 112 (B6): the file name rules of a download, and the file operations of the staging folder (decision 1292). */

const MAX_NAME = 200
const MAX_EXTENSION = 20

/** Where the extension starts: the last dot, unless the name starts with it. */
const dotOf = (name: string): number => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? dot : name.length
}

/** B6.4: the base name; `/`, `\`, `:` and control characters become `_`; a leading `.` becomes `_`; empty gives `download`; cut at 200 characters keeping the extension. */
export function safeFileName(name: string): string {
  let base = (name.split(/[\\/]/).pop() ?? '').replace(/[:\u0000-\u001f\u007f]/g, '_')
  if (base.startsWith('.')) base = `_${base.slice(1)}`
  if (base === '') return 'download'
  if (base.length <= MAX_NAME) return base
  const dot = dotOf(base)
  const extension = base.length - dot <= MAX_EXTENSION ? base.slice(dot) : ''
  return `${base.slice(0, MAX_NAME - extension.length)}${extension}`
}

/** B6.4: the name, else `<stem> (2)<ext>`, `(3)` and so on up to `(999)`; null after that. */
export function uniqueName(name: string, exists: (name: string) => boolean): string | null {
  if (!exists(name)) return name
  const dot = dotOf(name)
  const stem = name.slice(0, dot)
  const extension = name.slice(dot)
  for (let n = 2; n <= 999; n++) {
    const candidate = `${stem} (${n})${extension}`
    if (!exists(candidate)) return candidate
  }
  return null
}

export interface MoveOps {
  /** Gives the file a second name and fails with EEXIST when the target exists: unlike a rename it never overwrites. */
  link(from: string, to: string): void
  copyFile(from: string, to: string): void
  remove(path: string): void
}

const realMoveOps: MoveOps = {
  link: (from, to) => linkSync(from, to),
  copyFile: (from, to) => copyFileSync(from, to, constants.COPYFILE_EXCL),
  remove: (path) => rmSync(path, { force: true })
}

/**
 * B6.5: the staged file gets its new name by a link and loses the old one, so a file that exists is never overwritten (a rename would). EEXIST is thrown;
 * any other reason a link is impossible (another device, a disk without links) falls back to a copy that also refuses to overwrite, then the staged file is removed.
 */
export function moveFile(from: string, to: string, ops: MoveOps = realMoveOps): void {
  try {
    ops.link(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error
    ops.copyFile(from, to)
  }
  ops.remove(from)
}

/** What `BrowserPages` does on the disk; tests replace parts of it. */
export interface BrowserFs {
  exists(path: string): boolean
  mkdir(path: string): void
  move(from: string, to: string): void
  /** The one deletion of the browser (decision 1292): a staging folder `<userData>/browser-downloads/<uuid>`, app temp data. */
  removeDir(path: string): void
}

export const realBrowserFs: BrowserFs = {
  exists: (path) => existsSync(path),
  mkdir: (path) => void mkdirSync(path, { recursive: true }),
  move: (from, to) => moveFile(from, to),
  removeDir: (path) => rmSync(path, { recursive: true, force: true })
}

/** B6.8: at app start whatever an earlier run left in `<userData>/browser-downloads` goes, like the run files of decision 80. Only a folder of that name. */
export function sweepStaging(root: string): void {
  if (basename(root) !== 'browser-downloads') throw new Error('Not a staging folder.')
  if (!existsSync(root)) return
  for (const name of readdirSync(root)) rmSync(join(root, name), { recursive: true, force: true })
}
