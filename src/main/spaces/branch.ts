import * as nodeFs from 'node:fs'
import { readBranch } from '../files/git'
import { openRegular } from '../files/regular'

/** Slice 56: the same cap as 17b's environment reader. */
const READ_LIMIT = 4096

/**
 * Slice 56 (decisions 485-487): the git branch of a space folder, read from `.git/HEAD` (or the `.git` pointer) as a regular file,
 * at most 4096 bytes. Never starts a process, never throws.
 */
export function spaceBranch(path: string, fs: typeof nodeFs = nodeFs): string | null {
  const readFile = (p: string): string | undefined => {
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
  try {
    return readBranch(path, { readFile })
  } catch {
    return null
  }
}
