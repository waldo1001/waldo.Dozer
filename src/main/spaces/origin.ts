import * as nodeFs from 'node:fs'
import { join, resolve } from 'node:path'
import { normalizeOrigin } from '../../shared/gitOrigin'
import { openRegular } from '../files/regular'
import { gitDirOf } from './branch'

/** Slice 134a: the config of a repo is small; anything past this is not read. */
const READ_LIMIT = 65536

const ORIGIN_HEADER = /^\s*\[\s*remote\s+"origin"\s*\]\s*$/

/** Slice 134a (P8): the first `url = ` line inside `[remote "origin"]` of a git config; null when there is none. Only `origin` counts. */
export function originUrlOf(configText: string): string | null {
  let inOrigin = false
  for (const line of configText.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) {
      inOrigin = ORIGIN_HEADER.test(line)
      continue
    }
    if (!inOrigin) continue
    const m = /^\s*url\s*=\s*(.*)$/i.exec(line)
    if (m === null) continue
    const value = (m[1] as string).trim().replace(/^"(.*)"$/, '$1').trim()
    return value === '' ? null : value
  }
  return null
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
 * Slice 134a (P5, P7): the normalised origin of the repo a folder belongs to, read from the config FILE (never `git config`: a repo's config can run
 * programs). A worktree reads the config of its common git dir. Never starts a process, never throws, never logs the text or the URL.
 */
export function spaceOriginKey(path: string, fs: typeof nodeFs = nodeFs): string | null {
  try {
    const gitDir = gitDirOf(path, fs)
    if (gitDir === null) return null
    const common = readSmall(fs, join(gitDir, 'commondir'))?.split(/\r?\n/)[0]?.trim()
    const configDir = common ? resolve(gitDir, common) : gitDir
    const text = readSmall(fs, join(configDir, 'config'))
    if (text === undefined) return null
    return normalizeOrigin(originUrlOf(text))
  } catch {
    return null
  }
}
