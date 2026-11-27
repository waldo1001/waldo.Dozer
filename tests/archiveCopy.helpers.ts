import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll } from 'vitest'

/** A scratch dir per test file; CLAUNES_HOME points into it so the logger never writes to ~/.claunes. */
export function useScratch(): { dir: () => string } {
  let dir = ''
  let previous: string | undefined
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-archive-test-'))
    previous = process.env['CLAUNES_HOME']
    process.env['CLAUNES_HOME'] = join(dir, 'home')
  })
  afterAll(() => {
    if (previous === undefined) delete process.env['CLAUNES_HOME']
    else process.env['CLAUNES_HOME'] = previous
    // Windows can still hold a file a test just used (ENOTEMPTY/EBUSY/EPERM); rmSync retries those, and does nothing extra when the first try works.
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  })
  return { dir: () => dir }
}

export function write(path: string, text: string | Buffer): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, text)
}

export function append(path: string, text: string): void {
  appendFileSync(path, text)
}

export function setMtime(path: string, when: Date): void {
  utimesSync(path, when, when)
}

/** A line of fake transcript, long enough that 4 KB windows matter. */
export function line(n: number, pad = 0): string {
  return JSON.stringify({ type: 'user', n, text: 'x'.repeat(pad) }) + '\n'
}

/** Config dir fixture: <dir>/projects/<slug>/<session>.jsonl plus <session>/subagents/agent-1.jsonl and tool-results. */
export function makeConfigDir(base: string, name: string, sessions: number): string {
  const cfg = join(base, name)
  for (let i = 1; i <= sessions; i++) {
    const proj = join(cfg, 'projects', '-Users-test-proj')
    write(join(proj, `s${i}.jsonl`), line(1, 3000) + line(2, 3000) + line(i))
    write(join(proj, `s${i}`, 'subagents', 'agent-1.jsonl'), line(1) + line(2))
    write(join(proj, `s${i}`, 'tool-results', 'out.txt'), `result ${i}\n`)
  }
  return cfg
}
