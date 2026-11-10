import * as nodeFs from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { readBranch } from '../files/git'
import { openRegular } from '../files/regular'

/** Slice 56: the same cap as 17b's environment reader. */
const READ_LIMIT = 4096

/**
 * Slice 56 (decisions 485-487): the git branch of a space folder, read from `.git/HEAD` (or the `.git` pointer) as a regular file,
 * at most 4096 bytes. Never starts a process, never throws.
 */
export function spaceBranch(path: string, fs: typeof nodeFs = nodeFs): string | null {
  try {
    return readBranch(path, { readFile: (p) => readSmall(fs, p) })
  } catch {
    return null
  }
}

function readSmall(fs: typeof nodeFs, p: string): string | undefined {
  try {
    const file = openRegular(fs, p)
    if (file === null) return undefined
    try {
      return file.read(Math.min(file.stat.size, READ_LIMIT)).toString('utf8')
    } finally {
      file.close()
    }
  } catch {
    return undefined
  }
}

/**
 * Slice 57 (B4): the git directory of a space, resolved like `readBranch` does: `<path>/.git` when it is a real directory (not a link), else the
 * `gitdir:` target of a regular `.git` file (relative targets against `path`), else null. Never throws.
 */
export function gitDirOf(path: string, fs: typeof nodeFs = nodeFs): string | null {
  try {
    const dotGit = join(path, '.git')
    const stat = fs.lstatSync(dotGit)
    if (stat.isDirectory()) return dotGit
    if (!stat.isFile()) return null
    const target = /^gitdir:\s*(.+)$/m.exec(readSmall(fs, dotGit) ?? '')?.[1]?.trim()
    if (!target) return null
    return isAbsolute(target) ? target : resolve(path, target)
  } catch {
    return null
  }
}
