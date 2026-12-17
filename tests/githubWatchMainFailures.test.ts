import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { flakeKey } from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 187a: `main-failures`, the failing tests of main's last push runs of one workflow. A temp repo as CLAUNES_WATCH_ROOT and a fake gh.

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const ESC = '\x1b'
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

// Serves runs.json for `run list` and log-<id>.txt for `run view <id> --log-failed`; a file named `fail` makes every call exit 9.
const FAKE_GH = `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
appendFileSync(join(dir, 'calls.log'), a.join(' ') + '\\n')
if (existsSync(join(dir, 'fail'))) { process.stderr.write('boom from fake gh\\n'); process.exit(9) }
const key = a[0] + ' ' + a[1]
if (key === 'run list') process.stdout.write(readFileSync(join(dir, 'runs.json'), 'utf8'))
else if (key === 'run view') process.stdout.write(readFileSync(join(dir, 'log-' + a[2] + '.txt'), 'utf8'))
else { process.stderr.write('unexpected gh ' + a.join(' ') + '\\n'); process.exit(9) }
`

function fixture() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-watch-')))
  dirs.push(top)
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  execFileSync('git', ['init', '--quiet', '-b', 'main', root], { env: { ...process.env, ...GIT_ENV } })
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  return { top, root, fake }
}
type Fx = ReturnType<typeof fixture>

function cli(fx: Fx, args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ELECTRON_RUN_AS_NODE: '1', CLAUNES_WATCH_ROOT: fx.root, CLAUNES_WATCH_GH: join(fx.fake, 'gh.mjs'), CLAUNES_WATCH_SCRATCH: join(fx.top, 'scratch'), FAKE: fx.fake }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

const failLine = (file: string, name: string) => `${ESC}[41m${ESC}[1m FAIL ${ESC}[22m${ESC}[49m ${file}${ESC}[2m > ${ESC}[22m${name.split(' > ').join(`${ESC}[2m > ${ESC}[22m`)}`

describe('github-watch main-failures (slice 187a)', () => {
  it('lists the failing tests of the finished runs once, with every run id, and views a log for every finished run', () => {
    const fx = fixture()
    // gh lists the newest run first.
    writeFileSync(
      join(fx.fake, 'runs.json'),
      JSON.stringify([
        { databaseId: 303, conclusion: 'failure' },
        { databaseId: 202, conclusion: 'success' },
        { databaseId: 101, conclusion: 'failure' }
      ])
    )
    writeFileSync(join(fx.fake, 'log-202.txt'), '')
    writeFileSync(join(fx.fake, 'log-101.txt'), `x\n${failLine('tests/z.test.ts', 'z > last')}\n${failLine('tests/a.test.ts', 'a > b > c')}\n`)
    writeFileSync(join(fx.fake, 'log-303.txt'), `${failLine('tests/a.test.ts', 'a > b > c')}\n${failLine('tests/a.test.ts', 'a > b > d')}\n`)
    const r = cli(fx, ['main-failures', '--workflow', 'ci-x64.yml'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({
      workflow: 'ci-x64.yml',
      runs: 3,
      failures: [
        { file: 'tests/a.test.ts', name: 'a > b > c', key: flakeKey('tests/a.test.ts', 'a > b > c'), runIds: [101, 303] },
        { file: 'tests/a.test.ts', name: 'a > b > d', key: flakeKey('tests/a.test.ts', 'a > b > d'), runIds: [303] },
        { file: 'tests/z.test.ts', name: 'z > last', key: flakeKey('tests/z.test.ts', 'z > last'), runIds: [101] }
      ]
    })
    const calls = readFileSync(join(fx.fake, 'calls.log'), 'utf8').trim().split('\n')
    expect(calls[0]).toBe('run list --workflow ci-x64.yml --branch main --event push --status completed --limit 100 --json databaseId,conclusion')
    expect(calls.slice(1)).toEqual(['run view 101 --log-failed', 'run view 202 --log-failed', 'run view 303 --log-failed'])
  })

  it('always asks gh for 100 runs, and prints an empty list for a green main', () => {
    const fx = fixture()
    writeFileSync(join(fx.fake, 'runs.json'), JSON.stringify([{ databaseId: 5, conclusion: 'success' }]))
    writeFileSync(join(fx.fake, 'log-5.txt'), '')
    const r = cli(fx, ['main-failures', '--workflow', 'ci-windows.yml', '--limit', '50'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ workflow: 'ci-windows.yml', runs: 1, failures: [] })
    // --limit is the number of finished runs to read, not the number gh lists: gh is always asked for 100.
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).toContain('--limit 100 ')
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).toContain('run view 5 --log-failed')
  })

  it('reads real Windows logs, skips cancelled runs, and counts only finished runs', () => {
    const fx = fixture()
    writeFileSync(
      join(fx.fake, 'runs.json'),
      JSON.stringify([
        { databaseId: 303, conclusion: 'success' },
        { databaseId: 202, conclusion: 'cancelled' },
        { databaseId: 101, conclusion: 'failure' }
      ])
    )
    const real = readFileSync(resolve(__dirname, 'fixtures/githubWatch/log-windows.txt'), 'utf8')
    expect(real).toContain('^[[')
    expect(real).not.toContain(ESC)
    writeFileSync(join(fx.fake, 'log-303.txt'), real)
    writeFileSync(join(fx.fake, 'log-101.txt'), '')
    const r = cli(fx, ['main-failures', '--workflow', 'ci-windows.yml'])
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.runs).toBe(2)
    expect(out.failures).toHaveLength(7)
    expect(out.failures.some((f: { file: string; runIds: number[] }) => f.file === 'tests/connectorsCopyLogin.test.ts' && f.runIds.join() === '303')).toBe(true)
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).not.toContain('run view 202')
  })

  it('takes only the first --limit finished runs, newest first', () => {
    const fx = fixture()
    writeFileSync(
      join(fx.fake, 'runs.json'),
      JSON.stringify([
        { databaseId: 9, conclusion: 'cancelled' },
        { databaseId: 8, conclusion: 'success' },
        { databaseId: 7, conclusion: 'failure' },
        { databaseId: 6, conclusion: 'success' }
      ])
    )
    for (const id of [6, 7, 8]) writeFileSync(join(fx.fake, `log-${id}.txt`), '')
    const r = cli(fx, ['main-failures', '--workflow', 'ci-x64.yml', '--limit', '2'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out).runs).toBe(2)
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8').trim().split('\n').slice(1)).toEqual(['run view 7 --log-failed', 'run view 8 --log-failed'])
  })

  it('refuses a bad workflow or limit without calling gh, and exits 1 when gh fails', () => {
    const fx = fixture()
    for (const args of [
      ['main-failures', '--workflow', '../x.yml'],
      ['main-failures', '--workflow', 'ci.yaml'],
      ['main-failures'],
      ['main-failures', '--workflow', 'ci-x64.yml', '--limit', '51'],
      ['main-failures', '--workflow', 'ci-x64.yml', '--limit', '0'],
      ['main-failures', '--workflow', 'ci-x64.yml', '--limit', 'abc']
    ]) {
      expect(cli(fx, args).code, args.join(' ')).toBe(1)
    }
    expect(existsSync(join(fx.fake, 'calls.log'))).toBe(false)
    writeFileSync(join(fx.fake, 'fail'), '')
    const r = cli(fx, ['main-failures', '--workflow', 'ci-x64.yml'])
    expect(r.code).toBe(1)
    expect(r.err).toContain('boom from fake gh')
  })
})
