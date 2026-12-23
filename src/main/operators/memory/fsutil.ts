import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { SUB, type MemoryCtx } from './types'

/**
 * B1.2: the folder with its sub-folders, 0700, made when first needed. Called by every public function of the store; cheap when they exist.
 */
export function ensureDirs(ctx: MemoryCtx): void {
  for (const dir of [ctx.dir, ...Object.values(SUB).map((s) => join(ctx.dir, s))]) {
    if (existsSync(dir)) continue
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (process.platform !== 'win32') chmodSync(dir, 0o700)
  }
}

/** A plain file (not a link, not a folder) at `path`; links are never followed inside the memory folder. */
export function isPlainFile(path: string): boolean {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

/** A file name that stays inside its folder: no separator, not `.` or `..`, no NUL. */
export function isSafeName(name: unknown): name is string {
  return typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && !/[\\/\0]/.test(name)
}

/** The version of a file as the file calls of slice 24 keep it (decision 1750). */
export function versionOf(path: string): string {
  const st = lstatSync(path)
  return `${st.size}:${st.mtimeMs}`
}

/**
 * Writes through a hidden temp file and a rename, 0600: a reader never sees half a note, and no file is ever removed. The temp name has a
 * random suffix and is opened with `wx`, so a planted link or a stale file is never written through; the rename replaces a link itself, not its target.
 */
export function writeAtomic(path: string, content: string): void {
  const temp = join(dirname(path), `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`)
  writeFileSync(temp, content, { mode: 0o600, flag: 'wx' })
  if (process.platform !== 'win32') chmodSync(temp, 0o600)
  renameSync(temp, path)
}

/** `name` with `-2`, `-3`, ... before its extension until `exists` says it is free. */
export function freeName(name: string, exists: (candidate: string) => boolean): string {
  if (!exists(name)) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`
    if (!exists(candidate)) return candidate
  }
}
