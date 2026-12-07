import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { log } from '../platform/log'
import { paths } from '../platform/paths'

/**
 * Decision 80: the secrets of a session (MCP server configs with their `env` and `headers`, the shared settings with
 * their `env` block) never travel as command-line arguments of the `claude` process, because any local process can read
 * argv. They are written to files only the user can read, and the process gets their PATH:
 *
 *   <CLAUNES_HOME>/run            0700
 *   <CLAUNES_HOME>/run/<id>       0700   one folder per session (or title run) id
 *   <CLAUNES_HOME>/run/<id>/settings.json   0600   passed as the SDK `settings` option (a path)
 *   <CLAUNES_HOME>/run/<id>/mcp.json        0600   passed as `extraArgs: { 'mcp-config': <path> }`
 *   <CLAUNES_HOME>/run/<id>/owner           0600   pid of the app that wrote the folder
 *
 * These files hold secrets and are not data, so deleting them for good is the one allowed hard delete (CLAUDE.md).
 * They are removed when the process of the session ends, and at app start for everything an app that is gone left behind.
 * Contents are never logged.
 */

export interface RunFileContent {
  /** The settings object (shared settings plus the telemetry override). Omitted or empty: no file. */
  settings?: Record<string, unknown>
  /** MCP server configs by name. Omitted or empty: no file. */
  mcpServers?: Record<string, unknown>
}

export interface RunFilePaths {
  settings?: string
  mcpConfig?: string
}

/** What the session code needs of the run files; the real one is `createRunFiles`, tests may pass a recording fake. */
export interface RunFiles {
  /** Writes the files of one run (replacing an earlier run of the same id) and returns their paths. */
  write(id: string, content: RunFileContent): RunFilePaths
  /** Slice 154 (B4): the `mcpServers` of the run's `mcp.json`; `null` for an unsafe id, a missing or unreadable file, or no object. Optional so fakes compile. Never logs the content. */
  readMcpServers?(id: string): Record<string, unknown> | null
  /** Deletes the folder of one run. Never throws. */
  remove(id: string): void
  /** Deletes the folders of apps that are gone (and anything unrecognisable). Returns how many were removed. */
  sweep(): number
}

export interface RunFilesOptions {
  /** Folder that holds the run folders. Default: `<CLAUNES_HOME>/run`. */
  root?: string
  /** Pid written into every folder. Default: this process. */
  pid?: number
  /** Whether a pid is a running process. Default: `process.kill(pid, 0)`. */
  isAlive?(pid: number): boolean
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/

function defaultIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM' // exists, owned by someone else
  }
}

const nonEmpty = (value: Record<string, unknown> | undefined): value is Record<string, unknown> => value !== undefined && Object.keys(value).length > 0

export function createRunFiles(options: RunFilesOptions = {}): RunFiles {
  const root = (): string => options.root ?? join(paths.home(), 'run')
  const pid = options.pid ?? process.pid
  const isAlive = options.isAlive ?? defaultIsAlive

  const ensurePrivateDir = (dir: string): void => {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700) // mkdir honours the umask and leaves an existing folder alone
  }
  const folder = (id: string): string => {
    if (!SAFE_ID.test(id)) throw new Error('Refusing a run id that is not a plain identifier')
    return join(root(), id)
  }
  const putFile = (dir: string, name: string, data: string): string => {
    const path = join(dir, name)
    writeFileSync(path, data, { mode: 0o600, flag: 'wx' }) // the folder is fresh and 0700, so nobody else could have it
    chmodSync(path, 0o600)
    return path
  }
  const removeFolder = (dir: string): void => {
    rmSync(dir, { recursive: true, force: true })
  }

  return {
    write(id, content) {
      const dir = folder(id)
      removeFolder(dir) // an earlier run of this id (a resume): start from an empty folder
      ensurePrivateDir(root())
      ensurePrivateDir(dir)
      const out: RunFilePaths = {}
      putFile(dir, 'owner', String(pid))
      if (nonEmpty(content.settings)) out.settings = putFile(dir, 'settings.json', JSON.stringify(content.settings))
      if (nonEmpty(content.mcpServers)) out.mcpConfig = putFile(dir, 'mcp.json', JSON.stringify({ mcpServers: content.mcpServers }))
      return out
    },
    readMcpServers(id) {
      try {
        const parsed: unknown = JSON.parse(readFileSync(join(folder(id), 'mcp.json'), 'utf8'))
        const servers = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>)['mcpServers'] : undefined
        return typeof servers === 'object' && servers !== null && !Array.isArray(servers) ? (servers as Record<string, unknown>) : null
      } catch {
        return null // an unsafe id, no file, unreadable JSON: the caller says "not in the setup"; nothing is logged (the file holds secrets)
      }
    },
    remove(id) {
      try {
        removeFolder(folder(id))
      } catch (error) {
        log('warn', 'sessions', 'could not remove the run files of a session', { id, error: error instanceof Error ? error.message : String(error) })
      }
    },
    sweep() {
      const base = root()
      if (!existsSync(base)) return 0
      let removed = 0
      for (const name of readdirSync(base)) {
        const dir = join(base, name)
        let owner: number | undefined
        try {
          const parsed = Number.parseInt(readFileSync(join(dir, 'owner'), 'utf8'), 10)
          owner = Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
        } catch {
          owner = undefined
        }
        // Another running app (a second copy on the same home) keeps its own files; ours from an earlier run, and anything without an owner, go.
        if (owner !== undefined && owner !== pid && isAlive(owner)) continue
        try {
          removeFolder(dir)
          removed += 1
        } catch (error) {
          log('warn', 'sessions', 'could not sweep a run folder', { name, error: error instanceof Error ? error.message : String(error) })
        }
      }
      return removed
    }
  }
}

let shared: RunFiles | undefined

/** The app's one `RunFiles`, on `<CLAUNES_HOME>/run`. */
export function defaultRunFiles(): RunFiles {
  return (shared ??= createRunFiles())
}

/** Sweeps the app's run folders (`start`: leftovers of an earlier run; `quit`: this run's own). Never throws. */
export function sweepRunFiles(when: 'start' | 'quit'): void {
  try {
    const removed = defaultRunFiles().sweep()
    if (removed > 0) log('info', 'sessions', `removed ${removed} run folder(s) with settings and MCP configs`, { when })
  } catch (error) {
    log('warn', 'sessions', 'could not sweep the run folders', { when, error: error instanceof Error ? error.message : String(error) })
  }
}
