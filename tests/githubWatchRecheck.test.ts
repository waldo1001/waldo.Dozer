import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 189: `scan` also returns the items the watermark would lose (a reset ledger entry, a STUCK item, a WAIT bump PR).
// A temp repo as CLAUNES_WATCH_ROOT and a fake gh that serves the lists and `pr view` / `issue view` from files.

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

// issues.json / prs.json for the lists, pr-<n>.json / issue-<n>.json for the views; a file `fail-pr-<n>` makes that view exit 9.
const FAKE_GH = `import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
appendFileSync(join(dir, 'calls.log'), a.join(' ') + '\\n')
const key = a[0] + ' ' + a[1]
const serve = (f) => process.stdout.write(readFileSync(join(dir, f), 'utf8'))
if (key === 'issue list') serve('issues.json')
else if (key === 'pr list') serve('prs.json')
else if (key === 'api user') process.stdout.write('waldo1001\\n')
else if (key === 'pr view' || key === 'issue view') {
  const kind = a[0]
  if (existsSync(join(dir, 'fail-' + kind + '-' + a[2]))) { process.stderr.write('boom from fake gh\\n'); process.exit(9) }
  serve(kind + '-' + a[2] + '.json')
} else { process.stderr.write('unexpected gh ' + a.join(' ') + '\\n'); process.exit(9) }
`

function fixture() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-watch-')))
  dirs.push(top)
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  execFileSync('git', ['init', '--quiet', '-b', 'main', root], { env: { ...process.env, ...GIT_ENV } })
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  writeFileSync(join(fake, 'issues.json'), '[]')
  writeFileSync(join(fake, 'prs.json'), '[]')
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

const W = '2026-12-10T10:00:00.000Z'
const OLD = '2026-12-05T00:00:00Z'
const SEEN = '2026-12-06T00:00:00.000Z'

function pr(number: number, rollup: unknown[] = [], extra: Record<string, unknown> = {}) {
  return { number, title: `t${number}`, url: `https://x/${number}`, author: { login: 'PunkyGP' }, updatedAt: OLD, isDraft: false, state: 'OPEN', statusCheckRollup: rollup, ...extra }
}
const put = (fx: Fx, file: string, data: unknown) => writeFileSync(join(fx.fake, file), JSON.stringify(data))
const check = (workflowName: string, status: string, conclusion: string) => ({ __typename: 'CheckRun', workflowName, status, conclusion })

function scan(fx: Fx) {
  const r = cli(fx, ['scan'])
  expect(r.code, r.err).toBe(0)
  return JSON.parse(r.out) as { items: { name: string; reason: string }[]; skipped: { name: string; why: string }[] }
}

describe('github-watch scan rechecks (slice 189)', () => {
  it('returns an item reset with forget-seen as retry, though the watermark is later than its update', () => {
    const fx = fixture()
    put(fx, 'pr-30.json', pr(30))
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX', '--seen', SEEN]).code).toBe(0)
    expect(scan(fx).items).toEqual([])
    expect(cli(fx, ['ledger', 'forget-seen', 'pr-30']).code).toBe(0)
    const out = scan(fx)
    expect(out.items.map((i) => [i.name, i.reason])).toEqual([['pr-30', 'retry']])
    expect(out.skipped.filter((s) => s.name === 'pr-30')).toEqual([])
  })

  it('drops the watermark skip row of a name that comes back as a recheck item', () => {
    const fx = fixture()
    put(fx, 'pr-30.json', pr(30))
    put(fx, 'prs.json', [{ number: 30, title: 't30', url: 'https://x/30', author: { login: 'PunkyGP' }, updatedAt: OLD, isDraft: false }])
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX']).code).toBe(0)
    const out = scan(fx)
    expect(out.items.map((i) => [i.name, i.reason])).toEqual([['pr-30', 'retry']])
    expect(out.skipped.filter((s) => s.name === 'pr-30')).toEqual([])
  })

  it('brings a WAIT x64 bump PR back only when its CI x64 has passed', () => {
    const fx = fixture()
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-40', '--verdict', 'WAIT x64', '--seen', SEEN]).code).toBe(0)
    put(fx, 'pr-40.json', pr(40, [check('CI x64', 'COMPLETED', 'FAILURE'), check('CI', 'COMPLETED', 'SUCCESS')]))
    const red = scan(fx)
    expect(red.items).toEqual([])
    expect(red.skipped).toContainEqual({ name: 'pr-40', why: 'still waiting for its checks' })
    put(fx, 'pr-40.json', pr(40, [check('CI x64', 'COMPLETED', 'SUCCESS'), check('CI', 'COMPLETED', 'SUCCESS')]))
    const green = scan(fx)
    expect(green.items.map((i) => [i.name, i.reason])).toEqual([['pr-40', 'checks finished']])
    expect(green.skipped.filter((s) => s.name === 'pr-40')).toEqual([])
  })

  it('retries a STUCK item once, and a second stuck keeps it quiet until GitHub activity', () => {
    const fx = fixture()
    put(fx, 'pr-30.json', pr(30))
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'LAND', '--seen', SEEN]).code).toBe(0)
    const first = cli(fx, ['ledger', 'stuck', 'pr-30', '--seen', SEEN])
    expect(first.code, first.err).toBe(0)
    expect(JSON.parse(first.out)).toEqual({ verdict: 'STUCK' })
    expect(scan(fx).items.map((i) => [i.name, i.reason])).toEqual([['pr-30', 'retry']])
    const second = cli(fx, ['ledger', 'stuck', 'pr-30', '--seen', new Date(OLD).toISOString()])
    expect(second.code, second.err).toBe(0)
    expect(JSON.parse(second.out)).toEqual({ verdict: 'STUCK', seenUpdatedAt: new Date(OLD).toISOString() })
    expect(scan(fx).items).toEqual([])
  })

  for (const reset of [['ledger', 'stuck', 'issue-12', '--seen', SEEN], ['ledger', 'forget-seen', 'issue-12']]) {
    it(`retries an issue whose follow-up was handled after ${reset[1]} (P6), and keeps its loop key`, () => {
      const fx = fixture()
      put(fx, 'issue-12.json', { number: 12, title: 't12', url: 'https://x/12', author: { login: 'Delbast' }, updatedAt: OLD, state: 'OPEN' })
      expect(cli(fx, ['done', '--at', W]).code).toBe(0)
      expect(cli(fx, ['ledger', 'set', 'issue-12', '--verdict', 'CONFIRMED', '--fix-pr', '91', '--loop', 'drafted', '--seen', SEEN]).code).toBe(0)
      expect(scan(fx).items).toEqual([])
      const r = cli(fx, reset)
      expect(r.code, r.err).toBe(0)
      const out = cli(fx, ['scan'])
      expect(out.code, out.err).toBe(0)
      const json = JSON.parse(out.out)
      expect(json.items.map((i: { name: string; reason: string }) => [i.name, i.reason])).toEqual([['issue-12', 'retry']])
      expect(json.followUps).toEqual([])
      expect(JSON.parse(cli(fx, ['ledger', 'get', 'issue-12']).out).loop).toBe('drafted')
    })
  }

  it('reads an issue through gh issue view', () => {
    const fx = fixture()
    put(fx, 'issue-8.json', { number: 8, title: 't8', url: 'https://x/8', author: { login: 'Delbast' }, updatedAt: OLD, state: 'OPEN' })
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-8', '--verdict', 'CONFIRMED']).code).toBe(0)
    const out = scan(fx)
    expect(out.items.map((i) => [i.name, i.reason])).toEqual([['issue-8', 'retry']])
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).toContain('issue view 8 --json number,title,url,author,updatedAt,state')
  })

  it('goes on when one name cannot be read: it is skipped with the message, the other one is returned', () => {
    const fx = fixture()
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-31', '--verdict', 'FIX']).code).toBe(0)
    put(fx, 'pr-31.json', pr(31))
    writeFileSync(join(fx.fake, 'fail-pr-30'), '')
    const r = cli(fx, ['scan'])
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.items.map((i: { name: string }) => i.name)).toEqual(['pr-31'])
    const row = out.skipped.find((s: { name: string }) => s.name === 'pr-30')
    expect(row?.why).toMatch(/^could not be read: /)
    expect(row?.why).toContain('boom from fake gh')
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).toContain('pr view 30 --json number,title,url,author,updatedAt,isDraft,state,statusCheckRollup')
  })

  it('sorts the whole list oldest first, rechecks included', () => {
    const fx = fixture()
    put(fx, 'prs.json', [{ number: 50, title: 't50', url: 'https://x/50', author: { login: 'PunkyGP' }, updatedAt: '2026-12-14T00:00:00Z', isDraft: false }])
    put(fx, 'pr-30.json', pr(30))
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX']).code).toBe(0)
    expect(scan(fx).items.map((i) => i.name)).toEqual(['pr-30', 'pr-50'])
  })

  it('ledger stuck refuses a flake name and a missing --seen, and leaves state.json as it was', () => {
    const fx = fixture()
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX', '--seen', SEEN]).code).toBe(0)
    const file = join(fx.root, '.claunes-watch/state.json')
    const before = readFileSync(file, 'utf8')
    const flake = cli(fx, ['ledger', 'stuck', 'flake-0123456789ab', '--seen', SEEN])
    expect(flake.code).toBe(1)
    expect(flake.err).toContain('flake-0123456789ab: only a pr- or issue- item can be stuck')
    const noSeen = cli(fx, ['ledger', 'stuck', 'pr-30'])
    expect(noSeen.code).toBe(1)
    expect(noSeen.err).toContain('ledger stuck needs --seen <iso>')
    expect(existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})
