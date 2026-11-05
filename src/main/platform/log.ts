import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { paths } from './paths'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/**
 * One line per entry in ~/.claunes/logs/claunes-YYYY-MM-DD.log. Never log message text, tool input,
 * file contents or anything from a config dir: ids, paths, counts and error messages only.
 */
export function log(level: LogLevel, scope: string, message: string, data?: Record<string, unknown>): void {
  const line = JSON.stringify({ at: new Date().toISOString(), level, scope, message, ...data })
  try {
    const dir = paths.logs()
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, `claunes-${line.slice(7, 17)}.log`), line + '\n')
  } catch {
    // Logging must never break the app.
  }
  if (level === 'error' || level === 'warn') console[level](`[${scope}] ${message}`)
}
