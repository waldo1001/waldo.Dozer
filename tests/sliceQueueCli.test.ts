import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, '../scripts/slice-queue.mjs')
const FIXTURE = resolve(__dirname, 'fixtures/slices/basic')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function copyFixture(): string {
  const d = mkdtempSync(join(tmpdir(), 'claunes-queue-cli-'))
  dirs.push(d)
  cpSync(FIXTURE, d, { recursive: true })
  return d
}

function run(...args: string[]): { code: number | null; out: string; err: string } {
  // ELECTRON_RUN_AS_NODE: the test runner is Electron's Node; the script needs plain Node semantics only.
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

describe('slice-queue validate', () => {
  it('prints ok with the counts and exits 0 on the basic fixture', () => {
    const r = run('validate', '--dir', FIXTURE)
    expect(r.code).toBe(0)
    expect(r.out).toBe('ok: 3 specs, 4 parts\n')
  })

  it('prints each error and exits 1 on a broken copy', () => {
    const d = copyFixture()
    writeFileSync(join(d, '31-beta.md'), readFileSync(join(d, '31-beta.md'), 'utf8').replace('depends: 29', 'depends: 77'))
    const r = run('validate', '--dir', d)
    expect(r.code).toBe(1)
    expect(r.out).toContain('31-beta.md: depends on unknown id 77')
  })

  it('without --dir it reads the repo docs/slices (this repo, before the backfill, may fail but never crashes)', () => {
    const r = run('validate')
    expect([0, 1]).toContain(r.code)
    expect(r.err).toBe('')
  })
})

describe('slice-queue next', () => {
  it('prints start and waiting lines', () => {
    const r = run('next', '--parallel', '3', '--dir', FIXTURE)
    expect(r.code).toBe(0)
    expect(r.out).toBe(
      ['start: 30a, 31', 'waiting: 30b: after 30a (todo)', 'waiting: 32: overlaps 30a on src/alpha/**', ''].join('\n')
    )
  })

  it('defaults to one part at a time', () => {
    const r = run('next', '--dir', FIXTURE)
    expect(r.out.split('\n')[0]).toBe('start: 30a')
    expect(r.out).toContain('waiting: 31: limit reached')
  })

  it('--json has the start, waiting and noFrontmatter shape', () => {
    const d = copyFixture()
    writeFileSync(join(d, '33-held.md'), '# Slice 33\n')
    const r = run('next', '--parallel', '3', '--json', '--dir', d)
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toEqual({
      start: ['30a', '31'],
      waiting: [
        { id: '30b', reason: 'after 30a (todo)' },
        { id: '32', reason: 'overlaps 30a on src/alpha/**' }
      ],
      noFrontmatter: ['33-held.md']
    })
  })

  it('prints a skipped line for specs without frontmatter', () => {
    const d = copyFixture()
    writeFileSync(join(d, '33-held.md'), '# Slice 33\n')
    expect(run('next', '--dir', d).out).toContain('skipped (no frontmatter): 33-held.md')
  })

  it('--parallel 9 is clamped to 4 with a line on stderr', () => {
    const r = run('next', '--parallel', '9', '--dir', FIXTURE)
    expect(r.err).toBe('parallel clamped to 4\n')
    expect(r.code).toBe(0)
    expect(run('next', '--parallel', '0', '--dir', FIXTURE).err).toBe('parallel clamped to 1\n')
  })

  it('--running removes started parts and counts against the limit', () => {
    const r = run('next', '--parallel', '2', '--running', '30a', '--dir', FIXTURE)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('start: 31')
  })

  it('exits 2 with "start: none" when nothing can start and nothing runs', () => {
    const d = copyFixture()
    const status = readFileSync(join(d, 'STATUS.md'), 'utf8').replace(/\| todo \|/g, '| blocked (x) |').replace(/\| ready \(M1 done\) \|/, '| blocked (x) |')
    writeFileSync(join(d, 'STATUS.md'), status)
    const r = run('next', '--parallel', '3', '--dir', d)
    expect(r.code).toBe(2)
    expect(r.out).toBe('start: none\n')
  })

  it('exits 0 when nothing can start but something runs', () => {
    const r = run('next', '--parallel', '1', '--running', '30a', '--dir', FIXTURE)
    expect(r.out.split('\n')[0]).toBe('start: none')
    expect(r.code).toBe(0)
  })

  it('validates first: errors are printed and exit 1', () => {
    const d = copyFixture()
    writeFileSync(join(d, '32-gamma.md'), '---\nslice: 32\ntitle: G\nbogus: 1\nowns.32: x\n---\n')
    const r = run('next', '--dir', d)
    expect(r.code).toBe(1)
    expect(r.out).toContain('unknown key "bogus"')
  })
})

describe('slice-queue usage', () => {
  it('an unknown command exits 64 with usage on stderr', () => {
    const r = run('frobnicate')
    expect(r.code).toBe(64)
    expect(r.err).toContain('usage:')
  })
  it('no command exits 64', () => expect(run().code).toBe(64))
  it('an unknown option exits 64', () => expect(run('next', '--bogus').code).toBe(64))
  it('a non-numeric --parallel exits 64', () => expect(run('next', '--parallel', 'x', '--dir', FIXTURE).code).toBe(64))
  it('an option missing its value exits 64', () => expect(run('validate', '--dir').code).toBe(64))
})
