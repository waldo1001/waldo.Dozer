import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { findGit, HARDEN, runGit } from '../src/main/git/run'

const dirs: string[] = []
function temp(): string {
  const d = mkdtempSync(join(tmpdir(), 'claunes-gitrun-'))
  dirs.push(d)
  return d
}
function script(body: string): string {
  const file = join(temp(), 'fake-git')
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const OPTS = { timeoutMs: 10_000, maxBytes: 1_000_000 }
const PATH = process.env['PATH']

// R3-R6 use a /bin/sh script as the fake git (and /dev/zero, /usr/bin/env): not runnable on Windows
const itSh = it.skipIf(process.platform === 'win32')

describe('runGit', () => {
  it('R1 runs the real git', async () => {
    const result = await runGit(temp(), ['--version'], OPTS, { path: PATH })
    expect(result.kind).toBe('ok')
    if (result.kind === 'ok') expect(result.stdout.toString('utf8').startsWith('git version')).toBe(true)
  })

  it('R2 a missing executable is missing', async () => {
    expect(await runGit(temp(), ['status'], OPTS, { git: join(temp(), 'nope') })).toEqual({ kind: 'missing' })
    expect(await runGit(temp(), ['status'], OPTS, { path: temp() })).toEqual({ kind: 'missing' })
  })

  itSh('R3 a timeout kills and fails with "timed out"', async () => {
    const started = Date.now()
    const result = await runGit(temp(), ['status'], { timeoutMs: 200, maxBytes: 1000 }, { git: script('exec sleep 5') })
    expect(result).toEqual({ kind: 'failed', reason: 'timed out' })
    expect(Date.now() - started).toBeLessThan(1000)
  })

  itSh('R4 output past maxBytes is cut and flagged', async () => {
    const result = await runGit(temp(), ['status'], { timeoutMs: 10_000, maxBytes: 1000 }, { git: script('exec head -c 100000 /dev/zero') })
    expect(result.kind).toBe('ok')
    if (result.kind === 'ok') {
      expect(result.truncated).toBe(true)
      expect(result.stdout.length).toBeLessThanOrEqual(1000 + 65_536)
    }
  })

  itSh('R5 argv starts with HARDEN; the env is minimal and carries no secret', async () => {
    const out = join(temp(), 'out.txt')
    const envOut = join(temp(), 'env.txt')
    process.env['CLAUNES_TEST_SECRET'] = 'sekret'
    try {
      const git = script(`printf '%s\\n' "$@" > '${out}'\n/usr/bin/env > '${envOut}'`)
      const result = await runGit(temp(), ['status', '--short'], OPTS, { git })
      expect(result.kind).toBe('ok')
    } finally {
      delete process.env['CLAUNES_TEST_SECRET']
    }
    const argv = readFileSync(out, 'utf8').split('\n').slice(0, -1)
    expect(argv.slice(0, HARDEN.length)).toEqual([...HARDEN])
    expect(argv.slice(HARDEN.length)).toEqual(['status', '--short'])
    const names = readFileSync(envOut, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.slice(0, line.indexOf('=')))
      .filter((name) => !['PWD', 'SHLVL', '_', 'OLDPWD'].includes(name)) // added by the shell that runs the script
    const allowed = new Set(['PATH', 'HOME', 'USER', 'LANG', 'TMPDIR', 'GIT_TERMINAL_PROMPT', 'GIT_OPTIONAL_LOCKS', 'GIT_PAGER', 'LC_ALL'])
    for (const name of names) expect(allowed.has(name), name).toBe(true)
    expect(names).not.toContain('CLAUNES_TEST_SECRET')
    expect(names).toEqual(expect.arrayContaining(['GIT_TERMINAL_PROMPT', 'GIT_OPTIONAL_LOCKS', 'GIT_PAGER', 'LC_ALL']))
  })

  itSh('R6 a failing exit keeps the first stderr line and the code', async () => {
    const result = await runGit(temp(), ['status'], OPTS, { git: script(`printf '\\nboom\\nmore' >&2\nexit 3`) })
    expect(result).toEqual({ kind: 'failed', reason: 'boom', exitCode: 3 })
  })
})

describe('findGit', () => {
  const GIT_DIR = String.raw`C:\Program Files\Git\cmd`
  it('F1 Windows: PATH splits on ; (drive letters survive) and the file is git.exe', () => {
    const seen: string[] = []
    const found = findGit(String.raw`C:\Windows;${GIT_DIR};D:\tools`, 'win32', (file) => {
      seen.push(file)
      return file === `${GIT_DIR}\\git.exe`
    })
    expect(found).toBe(`${GIT_DIR}\\git.exe`)
    expect(seen).toEqual([String.raw`C:\Windows\git.exe`, `${GIT_DIR}\\git.exe`])
  })
  it('F2 POSIX keeps : and the plain git name', () => {
    expect(findGit('/usr/bin:/opt/git/bin', 'darwin', (file) => file === '/opt/git/bin/git')).toBe('/opt/git/bin/git')
  })
  it('F3 nothing on PATH, or no PATH, is undefined', () => {
    expect(findGit(String.raw`C:\a;C:\b`, 'win32', () => false)).toBeUndefined()
    expect(findGit(undefined, 'win32', () => true)).toBeUndefined()
  })
})
