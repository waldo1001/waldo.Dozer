import Database from 'better-sqlite3'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

/**
 * Slice 190c (decisions 2137, 2182): moves the data folder `~/.claunes` to `~/.dozer` and leaves a link behind, so the keychain item of a
 * Claude login (keyed to the account folder path) and the absolute paths in installed plugins keep working. NOT CALLED YET: slice 190e
 * switches it on, in `src/main/index.ts`, before the database is opened. Synchronous on purpose: it runs before the app is ready.
 *
 * Every step can run twice without harm, so a move that stopped half-way (a crash, a power cut) is finished by the next start. Nothing is
 * ever copied: the move is one rename on the same volume. `profiles.json`, `source_path` and everything inside an account folder stay as they are.
 */
export type MoveResult = { kind: 'fresh' | 'done' | 'moved' } | { kind: 'refused'; text: string }

/** Test seams (add-only): a throw after a step, and the two calls that cannot be made to fail on a real disk. */
export interface MoveInject {
  /** Called after step `n` (1 to 8) has finished. A throw stops the move there. */
  afterStep?(step: number): void
  rename?(from: string, to: string): void
  symlink?(target: string, path: string, type: 'dir' | 'junction'): void
}

export interface MoveDeps {
  /** `~/.claunes`. */
  oldHome: string
  /** `~/.dozer`. */
  newHome: string
  /** The app data folder of the old app (`waldo-claunes-agents`): its `SingletonLock` names the pid of a running old app. */
  oldAppData: string
  platform: NodeJS.Platform
  /** `process.kill(pid, 0)` in the app; a stub in tests. */
  isAlive(pid: number): boolean
  now(): Date
  inject?: MoveInject
}

const RUNNING = 'Claunes Agents is still running. Quit it, then open Dozer again.'
const BOTH = 'Both ~/.claunes and ~/.dozer exist. Nothing was changed. Move one of them away, then open Dozer again.'
const OTHER_LINK = '~/.claunes is a link to another folder. Nothing was changed.'
const OTHER_DISK = '~/.claunes is on another disk. Nothing was changed.'
/** P18: `~/.claunes` links to a `~/.dozer` that is gone (the Trash, a rename). The text names the folders as the platform writes them. */
const dangling = (platform: NodeJS.Platform): MoveResult =>
  platform === 'win32'
    ? { kind: 'refused', text: 'The data folder could not be moved: %USERPROFILE%\\.claunes links to %USERPROFILE%\\.dozer, which is missing. Put %USERPROFILE%\\.dozer back from the Recycle Bin, then open Dozer again.' }
    : { kind: 'refused', text: 'The data folder could not be moved: ~/.claunes links to ~/.dozer, which is missing. Put ~/.dozer back from the Trash, then open Dozer again.' }
const couldNot = (reason: string): MoveResult => ({ kind: 'refused', text: `The data folder could not be moved: ${reason}. Nothing was changed.` })

type Kind = 'missing' | 'link' | 'dir' | 'other'

function kindOf(path: string): Kind {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) return 'link'
    return stat.isDirectory() ? 'dir' : 'other'
  } catch {
    return 'missing'
  }
}

/** True when `path` (a link) leads to a folder. */
function leadsToFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code

/** Where `path` (a link) points, as an absolute path. */
function linkTarget(path: string): string {
  return resolve(dirname(path), readlinkSync(path))
}

export function moveDataFolder(deps: MoveDeps): MoveResult {
  const { oldHome, newHome } = deps
  const oldKind = kindOf(oldHome)
  const newKind = kindOf(newHome)
  const marker = join(newHome, 'moved.json')

  if (oldKind === 'link') {
    // A link to a place that is not `NEW` is not ours to touch; a link to a `NEW` that is gone or no folder has its own text (P18).
    if (linkTarget(oldHome) !== resolve(newHome)) return { kind: 'refused', text: OTHER_LINK }
    if (newKind !== 'dir') return dangling(deps.platform)
    if (existsSync(marker)) return { kind: 'done' }
    finish(deps)
    return { kind: 'moved' }
  }
  if (oldKind === 'other') return couldNot('~/.claunes is not a folder')
  if (oldKind === 'dir') {
    if (newKind !== 'missing') return { kind: 'refused', text: BOTH }
    return moveAndFinish(deps)
  }
  // `OLD` is missing.
  if (newKind === 'missing') return { kind: 'fresh' }
  // P19: a plain file where the data folder should be; the app would start and fail later.
  if (newKind === 'other') return couldNot('~/.dozer is not a folder')
  // A link at `NEW` is the user's own setup (decision 2194): followed, and `done` only when it leads to a folder.
  if (newKind === 'link') return leadsToFolder(newHome) ? { kind: 'done' } : couldNot('~/.dozer is not a folder')
  if (!interrupted(deps)) return { kind: 'done' }
  // A move that stopped after the rename (step 3): the data is at `NEW`, the link is missing.
  // P20: nothing is renamed back here, the data is already at `NEW`; the next start tries the link again.
  if (makeLink(deps) !== null) {
    return { kind: 'refused', text: 'The data folder could not be linked: your data is in ~/.dozer, but ~/.claunes could not be made to point to it. Nothing was lost; Dozer tries again at the next start.' }
  }
  deps.inject?.afterStep?.(4)
  if (existsSync(marker)) return { kind: 'done' }
  finish(deps)
  return { kind: 'moved' }
}

/**
 * `NEW` is a real folder and `OLD` is gone: was it a move that stopped, or a Dozer that never had old data? The first names `OLD` in
 * `profiles.json` (an account's `configDir`). P1 of this part: a database still called `claunes.db` is the same sign, which also covers
 * an install with no account yet; a Dozer never leaves that name behind.
 */
function interrupted(deps: MoveDeps): boolean {
  if (existsSync(join(deps.newHome, 'claunes.db'))) return true
  try {
    const text = readFileSync(join(deps.newHome, 'profiles.json'), 'utf8')
    // The folder as it stands in JSON text (a Windows path has doubled backslashes).
    const needle = JSON.stringify(deps.oldHome + sep).slice(1, -1)
    return text.includes(needle)
  } catch {
    return false
  }
}

/** Steps 1 to 4, then 5 to 8. */
function moveAndFinish(deps: MoveDeps): MoveResult {
  const { oldHome, newHome } = deps
  const inject = deps.inject

  // Step 1: the old app must not run. A Mac knows it from the lock of its app data folder; Windows learns it from the rename (step 3).
  if (deps.platform !== 'win32') {
    const pid = lockPid(deps.oldAppData)
    if (pid !== null && deps.isAlive(pid)) return { kind: 'refused', text: RUNNING }
  }
  inject?.afterStep?.(1)

  // Step 2: no data may sit in a -wal file, which would not follow the database to its new name.
  const checkpoint = checkpointDatabase(join(oldHome, 'claunes.db'))
  if (checkpoint !== null) return checkpoint
  inject?.afterStep?.(2)

  // Step 3: one rename on the same volume, never a copy.
  try {
    ;(inject?.rename ?? renameSync)(oldHome, newHome)
  } catch (error) {
    const code = codeOf(error)
    if (code === 'EXDEV') return { kind: 'refused', text: OTHER_DISK }
    if (deps.platform === 'win32' && (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')) return { kind: 'refused', text: RUNNING }
    return couldNot(message(error))
  }
  inject?.afterStep?.(3)

  // Step 4: the link. When it cannot be made the folder goes back where it was.
  const failure = makeLink(deps)
  if (failure !== null) {
    renameSync(newHome, oldHome)
    return couldNot(failure)
  }
  inject?.afterStep?.(4)

  finish(deps)
  return { kind: 'moved' }
}

/** The pid in the `SingletonLock` link of an Electron app data folder (`<host>-<pid>`), or null. */
function lockPid(appData: string): number | null {
  try {
    const match = /-(\d+)$/.exec(readlinkSync(join(appData, 'SingletonLock')))
    return match ? Number(match[1]) : null
  } catch {
    return null
  }
}

/** Step 2. Null when the database is checkpointed or there is none; a refusal when the old app still holds it. */
function checkpointDatabase(file: string): MoveResult | null {
  if (!existsSync(file)) return null
  let db: Database.Database | undefined
  try {
    db = new Database(file)
    db.pragma('busy_timeout = 2000')
    const row = (db.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[])[0]
    if (row !== undefined && row.busy !== 0) return { kind: 'refused', text: RUNNING }
    return null
  } catch (error) {
    const code = codeOf(error)
    if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') return { kind: 'refused', text: RUNNING }
    return couldNot(message(error))
  } finally {
    db?.close()
  }
}

/** Step 4. The reason when the link cannot be made, else null. */
function makeLink(deps: MoveDeps): string | null {
  try {
    ;(deps.inject?.symlink ?? ((target, path, type) => symlinkSync(target, path, type)))(deps.newHome, deps.oldHome, deps.platform === 'win32' ? 'junction' : 'dir')
    return null
  } catch (error) {
    return message(error)
  }
}

/** Steps 5 to 8: the parts that can run again. Errors are not caught: the caller sees them, and the next start finishes the job. */
function finish(deps: MoveDeps): void {
  const { oldHome, newHome, inject } = deps
  const oldPrefix = oldHome + sep
  const newPrefix = newHome + sep

  // Step 5: the database takes its new name, when the new name is free. The -wal and -shm files stay: step 2 left them empty.
  const oldDb = join(newHome, 'claunes.db')
  const newDb = join(newHome, 'dozer.db')
  if (existsSync(oldDb) && !existsSync(newDb)) renameSync(oldDb, newDb)
  inject?.afterStep?.(5)

  // Step 6: the absolute paths the database holds.
  const dbFile = existsSync(newDb) ? newDb : existsSync(oldDb) ? oldDb : null
  if (dbFile !== null) rewriteDatabase(dbFile, oldPrefix, newPrefix, join(oldHome, 'chat-cwd'), join(newHome, 'chat-cwd'))
  inject?.afterStep?.(6)

  // Step 7: the same prefix in the archive manifest.
  rewriteManifest(join(newHome, 'archive', 'manifest.json'), oldPrefix, newPrefix)
  inject?.afterStep?.(7)

  // Step 8: the marker. Written once; a later run never resets `noticeDismissed`.
  const marker = join(newHome, 'moved.json')
  if (!existsSync(marker)) {
    const tmp = `${marker}.tmp-${process.pid}`
    writeFileSync(tmp, JSON.stringify({ from: oldHome, at: deps.now().toISOString(), noticeDismissed: false }))
    renameSync(tmp, marker)
  }
  inject?.afterStep?.(8)
}

function rewriteDatabase(file: string, oldPrefix: string, newPrefix: string, oldChat: string, newChat: string): void {
  const db = new Database(file)
  try {
    db.pragma('busy_timeout = 5000')
    const has = (table: string): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !== undefined
    const length = [...oldPrefix].length // SQLite counts characters, not UTF-16 units
    db.transaction(() => {
      const prefixed = (table: string, column: string): void => {
        if (!has(table)) return
        db.prepare(`UPDATE ${table} SET ${column} = @to || substr(${column}, @from) WHERE substr(${column}, 1, @len) = @old`).run({ to: newPrefix, from: length + 1, len: length, old: oldPrefix })
      }
      prefixed('archive_files', 'archive_path')
      prefixed('retros', 'note_path')
      if (has('sessions')) db.prepare('UPDATE sessions SET project_path = ? WHERE project_path = ?').run(newChat, oldChat)
      // P21: a schedule made from a chat keeps its chat folder, so its runs stay chats; a remote folder follows its space.
      if (has('schedules')) db.prepare('UPDATE schedules SET project_path = ? WHERE project_path = ?').run(newChat, oldChat)
      // OR IGNORE: a space that already has a row under the new path keeps it; the old row then stays and is harmless.
      if (has('space_remote_folders')) {
        db.prepare('UPDATE OR IGNORE space_remote_folders SET space_path = @to || substr(space_path, @from) WHERE substr(space_path, 1, @len) = @old').run({ to: newPrefix, from: length + 1, len: length, old: oldPrefix })
        db.prepare('UPDATE OR IGNORE space_remote_folders SET space_path = ? WHERE space_path = ?').run(newChat, oldChat)
      }
      if (has('projects')) {
        if (db.prepare('SELECT 1 FROM projects WHERE path = ?').get(newChat) !== undefined) db.prepare('DELETE FROM projects WHERE path = ?').run(oldChat)
        else db.prepare('UPDATE projects SET path = ? WHERE path = ?').run(newChat, oldChat)
      }
    })()
  } finally {
    db.close()
  }
}

function rewriteManifest(file: string, oldPrefix: string, newPrefix: string): void {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return
  }
  let manifest: { files?: Record<string, { archivePath?: unknown }[]> }
  try {
    manifest = JSON.parse(text) as typeof manifest
  } catch {
    return // the archive code moves an unreadable manifest aside itself
  }
  let changed = false
  for (const entries of Object.values(manifest.files ?? {})) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      if (typeof entry.archivePath === 'string' && entry.archivePath.startsWith(oldPrefix)) {
        entry.archivePath = newPrefix + entry.archivePath.slice(oldPrefix.length)
        changed = true
      }
    }
  }
  if (!changed) return
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(manifest))
  renameSync(tmp, file)
}

/**
 * Slice 190c (P7): before Electron is ready, copies the window layout (`Local Storage`, where `claunes.*` keys sit) from the old app data folder
 * to the new one, when the new one has none. No cookies and nothing else: the website logins do not come along. The old folder is left as it is (P17).
 */
export function copyLayout(oldAppData: string, newAppData: string, inject: { cp?: (from: string, to: string) => void } = {}): 'copied' | 'skipped' {
  const from = join(oldAppData, 'Local Storage')
  const to = join(newAppData, 'Local Storage')
  if (kindOf(from) !== 'dir' || existsSync(to)) return 'skipped'
  const tmp = join(newAppData, `Local Storage.copying-${process.pid}`)
  try {
    mkdirSync(newAppData, { recursive: true })
    ;(inject.cp ?? ((a, b) => cpSync(a, b, { recursive: true })))(from, tmp)
    renameSync(tmp, to)
    return 'copied'
  } catch {
    // The layout is a convenience: a failed copy must not stop the app. The half-made `.copying-<pid>` folder stays (nothing is deleted); `to` does not
    // exist, so the next start copies again, into a new `.copying-<pid>` folder of its own, and renames that into place. The old leftover stays.
    return 'skipped'
  }
}
