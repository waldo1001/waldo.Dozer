import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Slice 190e (P9, rule 7): the notice after the move is shown while `<home>/moved.json` (written by slice 190c, step 8) says `noticeDismissed: false`.
 * A file that is missing, unreadable or of another shape means no notice: a fresh install never shows it.
 */
const FILE = 'moved.json'

function read(home: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(home, FILE), 'utf8'))
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function readMoveNotice(home: string): { show: boolean } {
  return { show: read(home)?.['noticeDismissed'] === false }
}

/** Writes `noticeDismissed: true` and keeps the rest of the file, through a temp file and a rename. Nothing is created when there is no readable file. */
export function dismissMoveNotice(home: string): void {
  const marker = read(home)
  if (marker === null) return
  const file = join(home, FILE)
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify({ ...marker, noticeDismissed: true }))
  renameSync(tmp, file)
}
