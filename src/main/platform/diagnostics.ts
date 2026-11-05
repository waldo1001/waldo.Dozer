import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import Database from 'better-sqlite3'
import type { CheckResult } from '../../shared/diagnostics'
import { resolveBundledBinary } from './bundledBinary'

const run = promisify(execFile)
const require = createRequire(__filename)

function failure(error: unknown): CheckResult {
  return { ok: false, detail: error instanceof Error ? error.message : String(error) }
}

export function checkSqlite(): CheckResult {
  try {
    const db = new Database(':memory:')
    db.exec('CREATE VIRTUAL TABLE probe USING fts5(body)')
    const { version } = db.prepare('SELECT sqlite_version() AS version').get() as { version: string }
    db.close()
    return { ok: true, detail: `SQLite ${version} with FTS5` }
  } catch (error) {
    return failure(error)
  }
}

/** Asks only for the version, with an empty environment, so no account or config dir is involved. */
export async function checkClaudeBinary(): Promise<CheckResult> {
  try {
    const path = resolveBundledBinary((request) => require.resolve(request))
    const { stdout } = await run(path, ['--version'], { env: {}, timeout: 30_000 })
    return { ok: true, detail: stdout.trim() }
  } catch (error) {
    return failure(error)
  }
}
