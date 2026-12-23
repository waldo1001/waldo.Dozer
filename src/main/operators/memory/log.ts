import { appendFileSync, existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { LOG_LINE_MAX, logLine, logText } from '../../../shared/operatorMemory'
import { ensureDirs } from './fsutil'
import { SUB, fail, type MemoryCtx, type Res } from './types'

/** Slice 211 (B1.4, B2.6): `log/<YYYY-MM>.md`, one line per entry. */
export function addLog(ctx: MemoryCtx, text: unknown): Res {
  ensureDirs(ctx)
  const clean = typeof text === 'string' ? logText(text) : ''
  if (clean === '') return fail('Say what happened.')
  if ([...clean].length > LOG_LINE_MAX) return fail(`A log line can be ${LOG_LINE_MAX} characters at most.`)
  const now = ctx.now()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const file = join(ctx.dir, SUB.log, `${month}.md`)
  // Never append through a link: the month file is a plain file or not there yet.
  try {
    if (!lstatSync(file).isFile()) return fail('The log cannot be written.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return fail('The log cannot be written.')
  }
  appendFileSync(file, `${logLine(clean, now)}\n`, { mode: 0o600 })
  return { ok: true }
}

/** The newest `limit` lines, newest first: the month files from the latest back, each read from its end. */
export function readLog(ctx: MemoryCtx, limit: number): string[] {
  ensureDirs(ctx)
  const dir = join(ctx.dir, SUB.log)
  if (!existsSync(dir)) return []
  const files = readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}\.md$/.test(f))
    .sort()
    .reverse()
  const out: string[] = []
  for (const file of files) {
    const lines = readFileSync(join(dir, file), 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '')
      .reverse()
    for (const line of lines) {
      if (out.length >= limit) return out
      out.push(line)
    }
  }
  return out
}
