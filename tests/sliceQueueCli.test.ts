import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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
  const d = mkdtempSync(join(tmpdir(), 'dozer-queue-cli-'))
  dirs.push(d)
  cpSync(FIXTURE, d, { recursive: true })
  return d
}

function run(...args: string[]): { code: number | null; out: string; err: string }
function run(args: string[], cwd: string): { code: number | null; out: string; err: string }
function run(...a: (string | string[])[]): { code: number | null; out: string; err: string } {
  const [args, cwd] = Array.isArray(a[0]) ? [a[0], a[1] as string] : [a as string[], undefined]
  // ELECTRON_RUN_AS_NODE: the test runner is Electron's Node; the script needs plain Node semantics only.
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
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

  it('without --dir it reads this repo docs/slices, wherever the cwd is', () => {
    const repoSlices = resolve(__dirname, '../docs/slices')
    const away = mkdtempSync(join(tmpdir(), 'dozer-queue-cwd-'))
    dirs.push(away)
    // Slice 181: without --dir the claims come from origin/slice-claims; an empty claims file keeps this test off the network and the branch.
    const claims = join(away, 'claims.md')
    writeFileSync(claims, '')
    const fromAway = run(['validate', '--claims', claims], away)
    const explicit = run(['validate', '--dir', repoSlices, '--claims', claims], away)
    expect(fromAway.err).toBe('')
    // The default dir comes from the script's own location: same answer as the explicit repo path
    expect(fromAway.code).toBe(explicit.code)
    expect(fromAway.out).toBe(explicit.out)
    // Not an empty or missing folder: either ok with counts, or errors naming a real spec file
    expect(fromAway.out).toMatch(/^ok: \d+ specs, \d+ parts\n$|\d{2}-[a-z-]+\.md: /)
  })
})

describe('slice-queue next', () => {
  // Decision 2752: without --slice, 32 waits for 30a, which is free but not running.
  it('--slice prints only the parts of that slice', () => {
    const r = run('next', '--slice', '32', '--dir', FIXTURE)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe('start: 32\n')
    const json = run('next', '--slice', '30', '--parallel', '4', '--json', '--dir', FIXTURE)
    expect(JSON.parse(json.out)).toMatchObject({ start: ['30a'], waiting: [{ id: '30b', reason: 'after 30a (todo)' }] })
  })

  it('--slice refuses a part id with exit 64 and a slice without a spec with exit 1', () => {
    const part = run('next', '--slice', '30a', '--dir', FIXTURE)
    expect(part.code).toBe(64)
    expect(part.err).toContain('--slice needs a slice number, got: 30a')
    const unknown = run('next', '--slice', '77', '--dir', FIXTURE)
    expect(unknown.code).toBe(1)
    expect(unknown.out).toBe('')
    expect(unknown.err).toBe('unknown slice: 77\n')
  })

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
      stale: [],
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

describe('slice-queue reserve (decision 118)', () => {
  const registry = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'dozer-queue-reg-'))
    dirs.push(d)
    return join(d, 'numbers')
  }

  it('prints the number and exits 0', () => {
    const r = run('reserve', 'Some title', '--dir', FIXTURE, '--registry', registry())
    expect(r.code).toBe(0)
    expect(r.out).toBe('34\n')
  })

  it('eight sessions at the same moment get eight different numbers', async () => {
    const reg = registry()
    const one = (i: number): Promise<string> =>
      new Promise((done) => {
        const p = spawn(process.execPath, [SCRIPT, 'reserve', `T${i}`, '--dir', FIXTURE, '--registry', reg], {
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
        })
        let out = ''
        p.stdout.on('data', (b) => (out += String(b)))
        p.on('close', () => done(out.trim()))
      })
    const got = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(one))
    expect(new Set(got).size).toBe(8)
    expect(readdirSync(reg).sort()).toEqual([...got].sort())
  }, 30_000)

  it('a title is required: exit 64 and nothing reserved', () => {
    const reg = registry()
    expect(run('reserve', '--dir', FIXTURE, '--registry', reg).code).toBe(64)
    expect(existsSync(reg)).toBe(false)
  })

  it('out of numbers: exit 1 with the reason', () => {
    const d = copyFixture()
    writeFileSync(join(d, '999-last.md'), '# last\n')
    const r = run('reserve', 'T', '--dir', d, '--registry', registry())
    expect(r.code).toBe(1)
    expect(r.err).toBe('no free slice number below 1000\n')
  })

  it('validate catches a duplicate number and exits 1', () => {
    const d = copyFixture()
    writeFileSync(join(d, '31-other.md'), '# Slice 31\n')
    const r = run('validate', '--dir', d)
    expect(r.code).toBe(1)
    expect(r.out).toContain('31-beta.md: slice number 31 is also used by 31-other.md')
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
