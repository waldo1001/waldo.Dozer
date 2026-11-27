import { lstatSync, mkdirSync, realpathSync, renameSync, rmdirSync } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { SessionSummary, Space, SpaceDeleteState } from '../../shared/contracts'
import { log } from '../platform/log'
import { resolveDeep } from '../platform/homeGuard'
import { assertFolder } from './service'

export const OPEN_SESSIONS = 'Mark its open sessions Done first'
const SCHEDULE_HERE = 'A schedule runs here: delete it first'
const NOTHING_TO_TRASH = 'Nothing to move to the Trash'
const REASON_MAX = 200

export interface DeleteSpaceDeps {
  spaces: { list(): Space[] }
  sessions: { inFolder(path: string): SessionSummary[]; setTrashed(ids: string[], at: string): void }
  projects: { setRemoved(path: string, at: string): void; setRemovedInside(path: string, at: string): void }
  schedules: () => { projectPath: string; deletedAt: string | null }[]
  archiveFilesOf: (sessionId: string) => string[]
  transaction: (fn: () => void) => void
  archiveRoot: string
  stagingRoot: string
  refusal: (path: string) => string | null
  moveToTrash: (path: string) => Promise<void>
  now?: () => Date
}

const insideOf = (child: string, parent: string): boolean => child === parent || child.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`)

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

const pad = (n: number): string => String(n).padStart(2, '0')
/** Local time, `2026-11-20 1405`. */
function stamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`
}

function isRegularFile(path: string): boolean {
  try {
    return lstatSync(path).isFile()
  } catch {
    return false
  }
}

/**
 * Slice 90 (decisions 1040-1056): Remove and Trash for the rows under "Hidden spaces". Remove changes nothing on disk. Trash moves the folder, then the
 * archive copies of the folder's sessions (staged in one folder under `stagingRoot`), to the macOS Trash and flags those sessions; no row is deleted.
 */
export function createDeleteSpace(deps: DeleteSpaceDeps) {
  const now = (): Date => (deps.now ?? (() => new Date()))()

  function hiddenSpace(path: string): { folder: string; space: Space } {
    const folder = assertFolder(path)
    const space = deps.spaces.list().find((s) => s.path === folder && s.hidden)
    if (!space) throw new Error('Hide the space first')
    return { folder, space }
  }

  async function stateOf(space: Space): Promise<SpaceDeleteState> {
    const inFolder = deps.sessions.inFolder(space.path)
    const folderExists = await exists(space.path)
    const removeBlock = space.active.length > 0 ? OPEN_SESSIONS : null
    let trashBlock: string | null = deps.refusal(space.path)
    if (trashBlock === null && inFolder.some((s) => s.origin === 'claunes' && s.status !== 'done')) trashBlock = OPEN_SESSIONS
    if (trashBlock === null && deps.schedules().some((s) => s.deletedAt === null && insideOf(s.projectPath, space.path))) trashBlock = SCHEDULE_HERE
    if (trashBlock === null && !folderExists && inFolder.length === 0) trashBlock = NOTHING_TO_TRASH
    return { sessions: inFolder.length, folderExists, removeBlock, trashBlock }
  }

  /** B8.6: the regular files of a session's archive copies, each once; `outside` counts the ones that lie outside the archive. */
  function archiveFiles(ids: string[]): { files: { from: string; rel: string }[]; outside: number } {
    const real = (p: string): string => resolveDeep(p, realpathSync.native)
    const root = real(deps.archiveRoot)
    const seen = new Set<string>()
    const files: { from: string; rel: string }[] = []
    let outside = 0
    for (const id of ids) {
      for (const stored of deps.archiveFilesOf(id)) {
        const plain = stored.endsWith('.gz') ? stored.slice(0, -3) : stored
        for (const candidate of new Set([stored, plain, `${plain}.gz`])) {
          if (seen.has(candidate) || !isRegularFile(candidate)) continue
          seen.add(candidate)
          const resolved = real(candidate)
          const rel = relative(root, resolved)
          if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) outside += 1
          else files.push({ from: candidate, rel })
        }
      }
    }
    return { files, outside }
  }

  /** B8.7: a new folder under `stagingRoot` named `<name> chat history <date time>`, ` 2`, ` 3` when taken. */
  function makeStaging(name: string): string {
    mkdirSync(deps.stagingRoot, { recursive: true, mode: 0o700 })
    const base = `${name} chat history ${stamp(now())}`
    for (let n = 1; ; n += 1) {
      const folder = join(deps.stagingRoot, n === 1 ? base : `${base} ${n}`)
      try {
        mkdirSync(folder, { mode: 0o700 })
        return folder
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }

  function removeEmptyFolders(staging: string, folders: Set<string>): void {
    for (const folder of [...folders].sort((a, b) => b.length - a.length)) {
      try {
        rmdirSync(folder) // fails on a folder that holds something; that one stays
      } catch {
        // left in place
      }
    }
    try {
      rmdirSync(staging)
    } catch {
      // left in place
    }
  }

  return {
    /** B5: the rows' states, for hidden spaces only. */
    async states(): Promise<Record<string, SpaceDeleteState>> {
      const out: Record<string, SpaceDeleteState> = {}
      for (const space of deps.spaces.list()) {
        if (space.hidden) out[space.path] = await stateOf(space)
      }
      return out
    },

    /** B7: forgets a hidden space. Nothing on disk, nothing else in the database changes. */
    async remove(path: string): Promise<void> {
      const { folder, space } = hiddenSpace(path)
      const block = (await stateOf(space)).removeBlock
      if (block !== null) throw new Error(block)
      deps.projects.setRemoved(folder, now().toISOString())
    },

    /** B8: the folder first (a failure changes nothing), then the history as one Trash item, then the database. */
    async trash(path: string): Promise<{ failedHistoryFiles: number }> {
      const { folder, space } = hiddenSpace(path)
      const state = await stateOf(space)
      if (state.trashBlock !== null) throw new Error(state.trashBlock)
      const name = basename(folder)
      const ids = deps.sessions.inFolder(folder).map((s) => s.id)

      if (state.folderExists) {
        try {
          await deps.moveToTrash(folder)
        } catch (error) {
          const reason = String(error instanceof Error ? error.message : error).slice(0, REASON_MAX)
          throw new Error(`Could not move ${name} to the Trash: ${reason}`)
        }
      }

      const { files, outside } = archiveFiles(ids)
      let failed = outside
      if (files.length > 0) {
        const staging = makeStaging(name)
        const staged: { from: string; to: string }[] = []
        const folders = new Set<string>()
        for (const file of files) {
          const to = join(staging, file.rel)
          try {
            for (let dir = dirname(to); dir !== staging && !folders.has(dir); dir = dirname(dir)) folders.add(dir)
            mkdirSync(dirname(to), { recursive: true, mode: 0o700 })
            renameSync(file.from, to)
            staged.push({ from: file.from, to })
          } catch {
            failed += 1
          }
        }
        if (staged.length > 0) {
          try {
            await deps.moveToTrash(staging)
          } catch (error) {
            log('warn', 'spaces', 'history could not be moved to the Trash', { folder: name, error: String(error instanceof Error ? error.message : error).slice(0, REASON_MAX) })
            for (const file of staged) {
              try {
                renameSync(file.to, file.from)
              } catch {
                // stays in staging; counted as failed all the same
              }
            }
            failed += staged.length
            removeEmptyFolders(staging, folders)
          }
        } else {
          removeEmptyFolders(staging, folders)
        }
      }

      const at = now().toISOString()
      deps.transaction(() => {
        deps.sessions.setTrashed(ids, at)
        deps.projects.setRemoved(folder, at)
        deps.projects.setRemovedInside(folder, at)
      })
      log('info', 'spaces', 'space moved to the Trash', { folder: name, sessions: ids.length, historyFiles: files.length, failedHistoryFiles: failed })
      return { failedHistoryFiles: failed }
    }
  }
}

export type DeleteSpace = ReturnType<typeof createDeleteSpace>
