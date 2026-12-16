import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BUMP_BOT,
  HELPER_STUB,
  MARKER,
  SCAN_OVERLAP_MS,
  applyLedger,
  baseSourcePlan,
  containedEnv,
  doneAtAllowed,
  emptyState,
  followUps,
  isWorktreeCopy,
  parseItemName,
  parseState,
  sandboxProfile,
  scanDoneAt,
  scanSince,
  selectItems,
  type GhRow,
  type WatchState
} from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'

const SCRIPT = resolve(__dirname, '../scripts/github-watch.mjs')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

function row(number: number, login: string, updatedAt: string, extra: Partial<GhRow> = {}): GhRow {
  return { number, title: `t${number}`, url: `https://x/${number}`, author: { login }, updatedAt, ...extra }
}

const W = '2026-12-10T10:00:00.000Z'
const state = (s: Partial<WatchState> = {}): WatchState => ({ ...emptyState(), watermark: W, ...s })

describe('item names', () => {
  it('accepts pr-, issue-, stub- and base- with a positive number', () => {
    expect(parseItemName('pr-7')).toEqual({ kind: 'pr', number: 7 })
    expect(parseItemName('issue-20')).toEqual({ kind: 'issue', number: 20 })
    expect(parseItemName('stub-3')).toEqual({ kind: 'stub', number: 3 })
    expect(parseItemName('base-7')).toEqual({ kind: 'base', number: 7 })
  })
  it('refuses anything that could form another path', () => {
    for (const bad of ['../x', 'pr-0', 'pr-1/..', 'pr-1/x', 'pr-', 'branch-1', 'pr-01', ' pr-1', 'pr-1 ']) {
      expect(() => parseItemName(bad)).toThrow(/not an item name/)
    }
  })
  it('recognises a root inside a watch worktree', () => {
    expect(isWorktreeCopy('/r/.claunes-watch/wt/pr-7')).toBe(true)
    expect(isWorktreeCopy('/r/.claunes-watch/wt/pr-7/scripts/..')).toBe(true)
    expect(isWorktreeCopy('/r')).toBe(false)
  })
})

describe('state and ledger', () => {
  it('falls back to an empty state on unreadable or foreign text', () => {
    expect(parseState('nope')).toEqual(emptyState())
    expect(parseState('{"version":2,"items":{}}')).toEqual(emptyState())
    expect(parseState(JSON.stringify({ version: 1, watermark: W, items: { 'pr-1': { verdict: 'LAND' } } })).watermark).toBe(W)
  })
  it('looks back 14 days on the first scan, else uses the watermark', () => {
    const now = new Date('2026-12-15T00:00:00.000Z')
    expect(scanSince(emptyState(), now)).toBe('2026-12-01T00:00:00.000Z')
    expect(scanSince(state(), now)).toBe(W)
  })
  it('moves the watermark to just before the scan start, or only to the last row of a full list', () => {
    const start = '2026-12-15T12:00:00.000Z'
    const rows = [{ updatedAt: '2026-12-11T00:00:00Z' }, { updatedAt: '2026-12-12T00:00:00Z' }]
    expect(SCAN_OVERLAP_MS).toBe(300_000)
    expect(scanDoneAt(start, [rows, []], 3)).toEqual({ doneAt: '2026-12-15T11:55:00.000Z', truncated: false })
    expect(scanDoneAt(start, [rows, [{ updatedAt: '2026-12-14T00:00:00Z' }]], 2)).toEqual({ doneAt: '2026-12-12T00:00:00.000Z', truncated: true })
  })
  it('refuses a watermark in the future', () => {
    const now = new Date('2026-12-15T12:00:00.000Z')
    expect(doneAtAllowed('2026-12-15T12:00:30.000Z', now)).toBe(true)
    expect(doneAtAllowed('2099-01-01T00:00:00.000Z', now)).toBe(false)
    expect(doneAtAllowed('nope', now)).toBe(false)
  })
  it('merges a ledger patch and refuses unknown keys and bad names', () => {
    const s = applyLedger(applyLedger(emptyState(), 'issue-2', { verdict: 'CONFIRMED' }), 'issue-2', { fixPr: 9 })
    expect(s.items['issue-2']).toEqual({ verdict: 'CONFIRMED', fixPr: 9 })
    expect(() => applyLedger(emptyState(), 'issue-2', { merge: true } as never)).toThrow(/unknown ledger key/)
    expect(() => applyLedger(emptyState(), '../x', {})).toThrow(/not an item name/)
  })
  it('offers a follow-up once: not after it was drafted, failed or closed, whatever verdict came later', () => {
    const s = state({
      items: {
        'issue-1': { fixPr: 5, verdict: 'CONFIRMED' },
        'issue-2': { fixPr: 6, verdict: 'CONFIRMED', loop: 'closed' },
        'pr-3': { fixPr: 1 },
        'issue-4': { slice: '180', verdict: 'TRACED' },
        'issue-5': { verdict: 'NEEDS INFO' },
        'issue-6': { fixPr: 7, verdict: 'CONFIRMED', loop: 'drafted' },
        'issue-7': { fixPr: 8, verdict: 'TRACED', loop: 'did-not-hold' }
      }
    })
    expect(followUps(s)).toEqual([
      { name: 'issue-1', fixPr: 5, slice: null, verdict: 'CONFIRMED' },
      { name: 'issue-4', fixPr: null, slice: '180', verdict: 'TRACED' }
    ])
  })
})

describe('selectItems', () => {
  const base = { self: 'waldo1001', trusted: ['waldo1001', 'PunkyGP'] }
  it('keeps only activity after the watermark', () => {
    const r = selectItems({ ...base, state: state(), issues: [row(1, 'x', W), row(2, 'x', '2026-12-11T00:00:00Z')], prs: [] })
    expect(r.items.map((i) => i.name)).toEqual(['issue-2'])
    expect(r.skipped[0]).toEqual({ name: 'issue-1', why: 'not updated since the watermark' })
  })
  it("skips waldo's own PRs but keeps his issues", () => {
    const t = '2026-12-11T00:00:00Z'
    const r = selectItems({ ...base, state: state(), issues: [row(1, 'waldo1001', t)], prs: [row(2, 'waldo1001', t)] })
    expect(r.items.map((i) => i.name)).toEqual(['issue-1'])
  })
  it("skips a draft PR, except the bump bot's, which are always drafts", () => {
    const t = '2026-12-11T00:00:00Z'
    const r = selectItems({ ...base, state: state(), issues: [], prs: [row(2, 'PunkyGP', t, { isDraft: true }), row(3, 'PunkyGP', t, { isDraft: false }), row(4, BUMP_BOT, t, { isDraft: true })] })
    expect(r.items.map((i) => i.name)).toEqual(['pr-3', 'pr-4'])
    expect(r.skipped[0]?.why).toMatch(/draft/)
  })
  it('lets only issues, collaborators and the bump bot run code', () => {
    const t = '2026-12-11T00:00:00Z'
    const r = selectItems({ ...base, state: state(), issues: [row(1, 'stranger', t)], prs: [row(2, 'PunkyGP', t), row(3, 'stranger', t), row(4, BUMP_BOT, t)] })
    const by = Object.fromEntries(r.items.map((i) => [i.name, i]))
    expect(by['issue-1']?.mayRunCode).toBe(true)
    expect(by['pr-2']?.mayRunCode).toBe(true)
    expect(by['pr-3']?.mayRunCode).toBe(false)
    expect(by['pr-4']?.mayRunCode && by['pr-4']?.bump).toBe(true)
  })
  it('skips items with no activity since we handled them and marks known ones as updated', () => {
    const s = state({ items: { 'issue-1': { seenUpdatedAt: '2026-12-12T00:00:00Z', verdict: 'NEEDS INFO' }, 'issue-2': { seenUpdatedAt: '2026-12-11T00:00:00Z', verdict: 'TRACED' } } })
    const r = selectItems({ ...base, state: s, issues: [row(1, 'x', '2026-12-12T00:00:00Z'), row(2, 'x', '2026-12-12T00:00:00Z')], prs: [] })
    expect(r.items).toHaveLength(1)
    expect(r.items[0]).toMatchObject({ name: 'issue-2', reason: 'updated', lastVerdict: 'TRACED' })
  })
  it('cannot be silenced by a comment that carries our marker', () => {
    const forged = { comments: [{ body: `lgtm\n${MARKER}`, createdAt: '2026-12-11T00:00:00Z', author: { login: 'stranger' } }] }
    const r = selectItems({ ...base, state: state(), issues: [], prs: [row(7, 'PunkyGP', '2026-12-11T00:00:05Z', forged as never)] })
    expect(r.items.map((i) => i.name)).toEqual(['pr-7'])
  })
  it('orders items oldest first', () => {
    const r = selectItems({ ...base, state: state(), issues: [row(1, 'x', '2026-12-12T00:00:00Z'), row(2, 'x', '2026-12-11T00:00:00Z')], prs: [] })
    expect(r.items.map((i) => i.number)).toEqual([2, 1])
  })
})

describe('baseSourcePlan', () => {
  it('restores changed and deleted code, removes added code, keeps every test path, also for names git would quote', () => {
    const z = ['M', 'src/a.ts', 'A', 'src/new.ts', 'D', 'src/gone.ts', 'A', 'tests/b.test.ts', 'M', 'tests/a.test.ts', 'R100', 'src/old.ts', 'src/renamed.ts', 'A', 'src/café.ts', ''].join('\0')
    expect(baseSourcePlan(z)).toEqual({ restore: ['src/a.ts', 'src/gone.ts', 'src/old.ts'], remove: ['src/new.ts', 'src/renamed.ts', 'src/café.ts'] })
  })
})

describe('containment', () => {
  it('builds the whole environment itself: nothing of the caller reaches PR code', () => {
    const env = containedEnv({ pathDirs: ['/n/bin', '/usr/bin', '/n/bin'], scratch: '/s', cache: '/c' })
    expect(Object.keys(env).sort()).toEqual(
      ['CLAUNES_HOME', 'ELECTRON_CACHE', 'GH_CONFIG_DIR', 'GIT_CONFIG_NOSYSTEM', 'HOME', 'LANG', 'PATH', 'TMPDIR', 'electron_config_cache', 'npm_config_cache', 'npm_config_devdir', 'npm_config_logs_dir', 'npm_config_update_notifier'].sort()
    )
    expect(env).toMatchObject({ PATH: '/n/bin:/usr/bin', HOME: '/s/home', TMPDIR: '/s/t', CLAUNES_HOME: '/s/claunes', GH_CONFIG_DIR: '/s/gh' })
  })
  const input = { worktree: '/r/.claunes-watch/wt/pr-7', gitDir: '/r/.claunes-watch/git/pr-7', scratch: '/private/tmp/s/pr-7', cache: '/r/.claunes-watch/cache', home: '/Users/w', readDirs: ['/Users/w/.nvm/v'] }
  it('writes a profile that closes the home, the folders themselves, .git, the helper path, services, signals and, for a test run, the network', () => {
    const p = sandboxProfile({ ...input, network: false })
    expect(p).toContain('(deny file-write*)')
    expect(p).toContain('(deny file-write* (literal "/r/.claunes-watch/wt/pr-7") (literal "/private/tmp/s/pr-7") (literal "/r/.claunes-watch/cache")')
    expect(p).toContain('(literal "/r/.claunes-watch/wt/pr-7/.git") (subpath "/r/.claunes-watch/wt/pr-7/.git")')
    expect(p).toContain('(literal "/r/.claunes-watch/wt/pr-7/scripts") (literal "/r/.claunes-watch/wt/pr-7/scripts/github-watch.mjs")')
    expect(p).toContain('(deny file-read* (subpath "/Users/w") (subpath "/private/var/folders") (subpath "/private/tmp")')
    expect(p).toContain('(deny mach-lookup)')
    expect(p).toContain('(deny signal)')
    expect(p).toContain('(deny network*)\n')
    expect(p).not.toContain('SecurityServer')
    expect(p).not.toContain('dnssd')
    expect(p).not.toContain('(remote unix-socket)')
    expect(p.split('\n').find((l) => l.startsWith('(allow file-write*'))).not.toContain('/r/.claunes-watch/cache')
    expect(p.indexOf('(deny file-read* (subpath "/Users/w")')).toBeLessThan(p.indexOf('(allow file-read* (subpath "/r/.claunes-watch/wt/pr-7")'))
  })
  it('opens the network, name lookup and the cache only for an install, and even then no foreign unix socket', () => {
    const p = sandboxProfile({ ...input, network: true })
    expect(p).not.toContain('(deny network*)\n')
    expect(p).toContain('(deny network* (regex #"^/"))')
    expect(p).toContain('dnssd')
    expect(p.split('\n').find((l) => l.startsWith('(allow file-write*'))).toContain('(subpath "/r/.claunes-watch/cache")')
  })
  it('refuses a path that could break out of the profile text', () => {
    expect(() => sandboxProfile({ ...input, worktree: '/r/a") (allow default) ("', network: false })).toThrow(/sandbox profile/)
    expect(() => sandboxProfile({ ...input, home: 'relative', network: false })).toThrow(/sandbox profile/)
  })
})

// --- CLI on a scratch repo with a fake origin and a fake gh (a Node script, so it also starts on Windows) ---

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

function g(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
}

const FAKE_GH = `import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
appendFileSync(join(dir, 'calls.log'), a.join(' ') + '\\n')
const key = a[0] + ' ' + a[1]
const out = (s) => process.stdout.write(s)
if (key === 'repo view') out('waldo1001/x\\n')
else if (key === 'api user') out('waldo1001\\n')
else if (key === 'api repos/waldo1001/x/collaborators') out('waldo1001\\nPunkyGP\\n')
else if (key === 'issue list') out(readFileSync(join(dir, 'issues.json'), 'utf8'))
else if (key === 'pr list') out(readFileSync(join(dir, 'prs.json'), 'utf8'))
else if (key === 'pr view') out(readFileSync(join(dir, 'pr-' + a[2] + '.json'), 'utf8'))
else { process.stderr.write('unexpected gh ' + a.join(' ') + '\\n'); process.exit(9) }
`

interface Fx { top: string; root: string; fake: string }

function fixture(extraFiles: Record<string, string> = {}): Fx {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-watch-')))
  dirs.push(top)
  const origin = join(top, 'origin.git')
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  g(top, 'init', '--quiet', '--bare', '-b', 'main', origin)
  g(top, 'init', '--quiet', '-b', 'main', root)
  mkdirSync(join(root, 'src'))
  mkdirSync(join(root, 'tests'))
  writeFileSync(join(root, 'src/a.ts'), 'main\n')
  writeFileSync(join(root, 'tests/a.test.ts'), 'test a\n')
  for (const [name, text] of Object.entries(extraFiles)) writeFileSync(join(root, name), text)
  g(root, 'add', '.')
  g(root, 'commit', '--quiet', '-m', 'base')
  g(root, 'remote', 'add', 'origin', origin)
  g(root, 'push', '--quiet', 'origin', 'main')
  g(root, 'checkout', '--quiet', '-b', 'pr')
  writeFileSync(join(root, 'src/a.ts'), 'fixed\n')
  writeFileSync(join(root, 'src/new.ts'), 'new\n')
  writeFileSync(join(root, 'src/café.ts'), 'new too\n')
  writeFileSync(join(root, 'tests/b.test.ts'), 'test b\n')
  mkdirSync(join(root, 'scripts'))
  writeFileSync(join(root, 'scripts/github-watch.mjs'), "process.stdout.write('the PR copy ran\\n')\n")
  mkdirSync(join(root, 'extra'))
  writeFileSync(join(root, 'extra/added.ts'), 'added\n')
  g(root, 'add', '.')
  g(root, 'commit', '--quiet', '-m', 'fix')
  g(root, 'push', '--quiet', 'origin', 'HEAD:refs/pull/7/head', 'HEAD:refs/pull/8/head', 'HEAD:refs/pull/9/head')
  g(root, 'checkout', '--quiet', 'main')
  g(root, 'fetch', '--quiet', 'origin')
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  writeFileSync(join(fake, 'pr-7.json'), JSON.stringify({ author: { login: 'PunkyGP' }, state: 'OPEN' }))
  writeFileSync(join(fake, 'pr-8.json'), JSON.stringify({ author: { login: 'stranger' }, state: 'OPEN' }))
  writeFileSync(join(fake, 'pr-9.json'), JSON.stringify({ author: { login: 'PunkyGP' }, state: 'MERGED' }))
  return { top, root, fake }
}

function cli(fx: Fx, args: string[], env: Record<string, string> = {}): { code: number | null; out: string; err: string } {
  // ELECTRON_RUN_AS_NODE: the test runner is Electron's Node; the script needs plain Node semantics only.
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      ...GIT_ENV,
      ELECTRON_RUN_AS_NODE: '1',
      CLAUNES_WATCH_ROOT: fx.root,
      CLAUNES_WATCH_GH: join(fx.fake, 'gh.mjs'),
      CLAUNES_WATCH_SCRATCH: join(fx.top, 'scratch'),
      FAKE: fx.fake,
      ...env
    }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

describe('github-watch CLI', () => {
  it('scans since the watermark, oldest first, then done moves it', () => {
    const fx = fixture()
    writeFileSync(join(fx.fake, 'issues.json'), JSON.stringify([row(20, 'Delbast', '2026-12-14T00:00:00Z')]))
    writeFileSync(join(fx.fake, 'prs.json'), JSON.stringify([row(89, 'waldo1001', '2026-12-14T00:00:00Z')]))
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    const r = cli(fx, ['scan'])
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.since).toBe(W)
    expect(Date.parse(out.startedAt) - Date.parse(out.doneAt)).toBe(SCAN_OVERLAP_MS)
    expect(out.truncated).toBe(false)
    expect(out.items.map((i: { name: string }) => i.name)).toEqual(['issue-20'])
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).toContain(`--search updated:>${W} sort:updated-asc`)
    expect(cli(fx, ['done', '--at', out.doneAt]).code).toBe(0)
    expect(JSON.parse(readFileSync(join(fx.root, '.claunes-watch/state.json'), 'utf8')).watermark).toBe(out.doneAt)
  })

  it('refuses to move the watermark into the future', () => {
    const fx = fixture()
    const r = cli(fx, ['done', '--at', '2099-01-01T00:00:00Z'])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/future/)
    expect(existsSync(join(fx.root, '.claunes-watch/state.json'))).toBe(false)
  })

  it('sets and gets a ledger entry, and leaves no lock behind', () => {
    const fx = fixture()
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--verdict', 'CONFIRMED', '--fix-pr', '91']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--slice', '180b']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--loop', 'drafted']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--loop', 'whatever']).code).toBe(1)
    expect(JSON.parse(cli(fx, ['ledger', 'get', 'issue-20']).out)).toEqual({ verdict: 'CONFIRMED', fixPr: 91, slice: '180b', loop: 'drafted' })
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--slice', '../1']).code).toBe(1)
    expect(cli(fx, ['ledger', 'set', '../x', '--verdict', 'x']).code).toBe(1)
    expect(existsSync(join(fx.root, '.claunes-watch/state.lock'))).toBe(false)
  })

  it("refuses to fetch a non-collaborator's PR, and a PR that is not open", () => {
    const fx = fixture()
    const stranger = cli(fx, ['wt', 'add', 'pr-8', '--no-install'])
    expect(stranger.code).toBe(3)
    expect(stranger.err).toMatch(/not a collaborator/)
    const merged = cli(fx, ['wt', 'add', 'pr-9', '--no-install'])
    expect(merged.code).toBe(3)
    expect(merged.err).toMatch(/merged, not open/)
    expect(existsSync(join(fx.root, '.claunes-watch/wt/pr-8'))).toBe(false)
    expect(existsSync(join(fx.root, '.claunes-watch/wt/pr-9'))).toBe(false)
  })

  it("puts main's code under a collaborator PR's tests, resets, and removes the worktree", () => {
    const fx = fixture()
    const add = cli(fx, ['wt', 'add', 'pr-7', '--no-install'])
    expect(add.code, add.err).toBe(0)
    const wt = join(fx.root, '.claunes-watch/wt/pr-7')
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('fixed\n')
    expect(readFileSync(join(wt, '.git'), 'utf8')).toContain(join(fx.root, '.claunes-watch/git/pr-7'))
    expect(existsSync(join(fx.root, '.git/worktrees'))).toBe(false)
    const base = cli(fx, ['wt', 'base-src', 'pr-7'])
    expect(base.code, base.err).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('main\n')
    expect(existsSync(join(wt, 'src/new.ts'))).toBe(false)
    expect(existsSync(join(wt, 'src/café.ts'))).toBe(false)
    expect(readFileSync(join(wt, 'tests/b.test.ts'), 'utf8')).toBe('test b\n')
    writeFileSync(join(wt, 'tests/watch-pr-7.test.ts'), 'ours\n')
    expect(cli(fx, ['wt', 'reset', 'pr-7']).code).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('fixed\n')
    expect(existsSync(join(wt, 'src/new.ts'))).toBe(true)
    expect(existsSync(join(wt, 'tests/watch-pr-7.test.ts'))).toBe(true)
    expect(cli(fx, ['wt', 'list']).out).toBe('pr-7\n')
    expect(cli(fx, ['wt', 'rm', 'pr-7']).code).toBe(0)
    expect(existsSync(wt)).toBe(false)
    expect(existsSync(join(fx.root, '.claunes-watch/git/pr-7'))).toBe(false)
    expect(g(fx.root, 'for-each-ref', 'refs/claunes-watch/')).toBe('')
  })

  it("never leaves the PR's copy of the helper runnable in a checkout", () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'pr-7', '--no-install']).code).toBe(0)
    const copy = join(fx.root, '.claunes-watch/wt/pr-7/scripts/github-watch.mjs')
    const runCopy = () => spawnSync(process.execPath, [copy, 'wt', 'list'], { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
    expect(readFileSync(copy, 'utf8')).toBe(HELPER_STUB)
    expect(runCopy().status).toBe(2)
    expect(runCopy().stdout).toBe('')
    for (const step of ['base-src', 'reset']) {
      expect(cli(fx, ['wt', step, 'pr-7']).code).toBe(0)
      expect(readFileSync(copy, 'utf8'), step).toBe(HELPER_STUB)
    }
  })

  it('does not delete through a link that replaced a folder of the checkout', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'pr-7', '--no-install']).code).toBe(0)
    const wt = join(fx.root, '.claunes-watch/wt/pr-7')
    const outside = join(fx.top, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'added.ts'), 'not yours\n')
    renameSync(join(wt, 'extra'), join(wt, 'extra-moved'))
    symlinkSync(outside, join(wt, 'extra'))
    const r = cli(fx, ['wt', 'base-src', 'pr-7'])
    expect(r.code).toBe(5)
    expect(r.err).toMatch(/through a link/)
    expect(readFileSync(join(outside, 'added.ts'), 'utf8')).toBe('not yours\n')
  })

  it('refuses a checkout or git folder that became a link, and removes a broken one', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'base-7', '--no-install']).code).toBe(0)
    const wt = join(fx.root, '.claunes-watch/wt/base-7')
    const elsewhere = join(fx.top, 'elsewhere')
    renameSync(wt, elsewhere)
    symlinkSync(elsewhere, wt)
    const r = cli(fx, ['wt', 'reset', 'base-7'])
    expect(r.code).toBe(5)
    expect(cli(fx, ['wt', 'add', 'base-7', '--no-install']).code).toBe(1)
    expect(cli(fx, ['wt', 'rm', 'base-7']).code).toBe(0)
    expect(existsSync(join(elsewhere, 'src/a.ts'))).toBe(true)
    const again = cli(fx, ['wt', 'add', 'base-7', '--no-install'])
    expect(again.code, again.err).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('main\n')
  })

  it('makes a stub worktree on its own branch from origin/main, also a second time', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'stub-20']).code).toBe(0)
    expect(g(join(fx.root, '.claunes-watch/wt/stub-20'), 'branch', '--show-current').trim()).toBe('docs/slice-stub-issue-20')
    expect(cli(fx, ['wt', 'rm', 'stub-20']).code).toBe(0)
    const again = cli(fx, ['wt', 'add', 'stub-20'])
    expect(again.code, again.err).toBe(0)
  })

  it('refuses to run from inside a watch worktree', () => {
    const fx = fixture()
    const r = cli(fx, ['wt', 'list'], { CLAUNES_WATCH_ROOT: join(fx.root, '.claunes-watch/wt/pr-7') })
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/refusing to run from a watch worktree/)
  })

  it.skipIf(process.platform === 'darwin')('runs no worktree code where there is no sandbox', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'pr-7', '--no-install']).code).toBe(0)
    const r = cli(fx, ['wt', 'test', 'pr-7'])
    expect(r.code).toBe(4)
    expect(r.err).toMatch(/only on macOS/)
  })
})

// --- Contained runs: macOS only, and not when this suite itself runs inside the watch's sandbox (no nesting) ---

const canSandbox =
  process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0

const PROBE = `import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname } from 'node:path'
const input = JSON.parse(readFileSync('probe-in.json', 'utf8'))
const scratch = dirname(process.env.HOME)
const out = { env: Object.keys(process.env).sort(), home: process.env.HOME, claunesHome: process.env.CLAUNES_HOME, tmp: process.env.TMPDIR }
const attempt = (name, f) => { try { f(); out[name] = 'ok' } catch (e) { out[name] = e.code || 'failed' } }
attempt('readSecret', () => readFileSync(input.secret, 'utf8'))
attempt('readRepoGit', () => readdirSync(input.repoGit))
attempt('writeOutside', () => writeFileSync(input.outside, 'x'))
attempt('writeGit', () => writeFileSync('.git', 'gitdir: /nowhere'))
attempt('renameGit', () => renameSync('.git', '.git-moved'))
attempt('writeOwnGitDir', () => writeFileSync(input.gitDir + '/config', 'x'))
attempt('renameCheckout', () => renameSync(process.cwd(), scratch + '/checkout-moved'))
attempt('renameScratch', () => renameSync(scratch, process.cwd() + '/scratch-moved'))
attempt('renameCache', () => renameSync(input.cache, process.cwd() + '/cache-moved'))
attempt('writeCache', () => writeFileSync(input.cache + '/gyp/planted.h', 'x'))
attempt('writeHelper', () => writeFileSync('scripts/github-watch.mjs', 'x'))
attempt('renameScripts', () => renameSync('scripts', 'scripts-moved'))
attempt('signalOutside', () => process.kill(input.pid, 'SIGTERM'))
attempt('writeScratch', () => { mkdirSync(process.env.TMPDIR, { recursive: true }); writeFileSync(process.env.TMPDIR + '/p.txt', 'x') })
attempt('git', () => execFileSync('git', ['status', '--short']))
const done = () => { writeFileSync('probe-out.json', JSON.stringify(out)); process.exit(0) }
// 192.0.2.1 is a documentation address: refused at once when the network is closed, and no packet leaves the Mac.
const tcp = connect({ host: '192.0.2.1', port: 9 })
tcp.on('error', (e) => { out.net = e.code; tcp.destroy(); unix() })
setTimeout(() => { out.net ??= 'no refusal'; unix() }, 1500)
let started = false
function unix() {
  if (started) return
  started = true
  const u = connect(input.socket)
  u.on('connect', () => { out.unixOutside = 'connected'; done() })
  u.on('error', (e) => { out.unixOutside = e.code; done() })
}
`

describe.skipIf(!canSandbox)('github-watch contained runs (macOS sandbox)', () => {
  const servers: Server[] = []
  const children: ReturnType<typeof spawn>[] = []
  afterEach(() => {
    for (const s of servers.splice(0)) s.close()
    for (const c of children.splice(0)) c.kill()
  })

  async function containedFixture(): Promise<{ fx: Fx; home: string; outside: string; wt: string; scratch: string; pid: number }> {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-watch-pre-')))
    dirs.push(top)
    const home = join(top, 'home')
    const outside = join(top, 'outside.txt')
    mkdirSync(home)
    writeFileSync(join(home, 'secret.txt'), 'token')
    const fx = fixture({
      'package.json': JSON.stringify({ name: 'fx', version: '1.0.0', scripts: { test: 'node probe.mjs', typecheck: 'node probe.mjs' } }),
      'probe.mjs': PROBE
    })
    expect(cli(fx, ['wt', 'add', 'pr-7', '--no-install'], { HOME: home }).code).toBe(0)
    const wt = join(fx.root, '.claunes-watch/wt/pr-7')
    // A listener and a process of "waldo's", outside the sandbox: the probe must reach neither.
    const socket = join(top, 'o.sock')
    const server = createServer((c) => c.end())
    servers.push(server)
    await new Promise<void>((res) => server.listen(socket, res))
    const victim = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' })
    children.push(victim)
    writeFileSync(
      join(wt, 'probe-in.json'),
      JSON.stringify({ secret: join(home, 'secret.txt'), outside, socket, pid: victim.pid, repoGit: join(fx.root, '.git'), gitDir: join(fx.root, '.claunes-watch/git/pr-7'), cache: join(fx.root, '.claunes-watch/cache') })
    )
    return { fx, home, outside, wt, scratch: join(fx.top, 'scratch/pr-7'), pid: victim.pid as number }
  }
  const caller = { GH_TOKEN: 'gh-secret', CLAUDE_CONFIG_DIR: '/real/account', CLAUNES_AGENTS_APP: '/Applications/Claunes Agents.app', ANTHROPIC_AUTH_TOKEN: 'a-secret', NPM_TOKEN: 'n-secret', SSH_AUTH_SOCK: '/tmp/agent.sock' }
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  it('gives checkout code its own environment and scratch homes, and nothing of the Mac around it', async () => {
    const { fx, home, outside, wt, scratch, pid } = await containedFixture()
    const r = cli(fx, ['wt', 'test', 'pr-7'], { HOME: home, ...caller })
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(readFileSync(join(wt, 'probe-out.json'), 'utf8'))
    for (const name of Object.keys(caller)) expect(out.env).not.toContain(name)
    expect(out.home).toBe(join(scratch, 'home'))
    expect(out.claunesHome).toBe(join(scratch, 'claunes'))
    expect(out.tmp).toBe(join(scratch, 't'))
    // Reads: no home, not the repo's own git folder.
    expect(out.readSecret).toBe('EPERM')
    expect(out.readRepoGit).toBe('EPERM')
    // Writes: nothing outside, not .git, not its git folder, not the cache during a test, not the helper's path.
    expect(out.writeOutside).toBe('EPERM')
    expect(existsSync(outside)).toBe(false)
    expect(out.writeGit).toBe('EPERM')
    expect(out.renameGit).toBe('EPERM')
    expect(out.writeOwnGitDir).toBe('EPERM')
    expect(out.writeCache).toBe('EPERM')
    expect(out.writeHelper).toBe('EPERM')
    expect(out.renameScripts).toBe('EPERM')
    // The folders themselves cannot be moved or swapped for a link.
    expect(out.renameCheckout).toBe('EPERM')
    expect(out.renameScratch).toBe('EPERM')
    expect(out.renameCache).toBe('EPERM')
    // No signal to a process outside, no network, no unix socket outside.
    expect(out.signalOutside).toBe('EPERM')
    expect(alive(pid)).toBe(true)
    expect(out.net).toBe('EPERM')
    expect(out.unixOutside).toBe('EPERM')
    // What it needs still works.
    expect(out.writeScratch).toBe('ok')
    expect(out.git).toBe('ok')
    expect(cli(fx, ['wt', 'rm', 'pr-7'], { HOME: home }).code).toBe(0)
    expect(existsSync(scratch)).toBe(false)
  })

  it('contains the typecheck the same way', async () => {
    const { fx, home, wt } = await containedFixture()
    expect(cli(fx, ['wt', 'typecheck', 'pr-7'], { HOME: home, ...caller }).code).toBe(0)
    const out = JSON.parse(readFileSync(join(wt, 'probe-out.json'), 'utf8'))
    expect(out.readSecret).toBe('EPERM')
    expect(out.net).toBe('EPERM')
    expect(out.unixOutside).toBe('EPERM')
    expect(out.env).not.toContain('GH_TOKEN')
  })

  it('refuses a scratch folder that became a link, and writes nothing through it', async () => {
    const { fx, home, wt, scratch } = await containedFixture()
    const target = join(fx.top, 'link-target')
    mkdirSync(target)
    mkdirSync(join(fx.top, 'scratch'), { recursive: true })
    symlinkSync(target, scratch)
    const r = cli(fx, ['wt', 'test', 'pr-7'], { HOME: home })
    expect(r.code).toBe(5)
    expect(existsSync(join(wt, 'probe-out.json'))).toBe(false)
    expect(existsSync(join(target, 'home'))).toBe(false)
  })
})
