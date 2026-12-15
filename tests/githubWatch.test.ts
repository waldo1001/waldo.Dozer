import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BUMP_BOT,
  MARKER,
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
  it('moves the watermark to the scan start, or only to the last row of a full list', () => {
    const start = '2026-12-15T12:00:00.000Z'
    const rows = [{ updatedAt: '2026-12-11T00:00:00Z' }, { updatedAt: '2026-12-12T00:00:00Z' }]
    expect(scanDoneAt(start, [rows, []], 3)).toEqual({ doneAt: start, truncated: false })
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
  it('offers a follow-up once: not after it was drafted, failed or closed', () => {
    const s = state({
      items: {
        'issue-1': { fixPr: 5, verdict: 'CONFIRMED' },
        'issue-2': { fixPr: 6, verdict: 'closed' },
        'pr-3': { fixPr: 1 },
        'issue-4': { slice: '180', verdict: 'TRACED' },
        'issue-5': { verdict: 'NEEDS INFO' },
        'issue-6': { fixPr: 7, verdict: 'fix-drafted' },
        'issue-7': { fixPr: 8, verdict: 'fix-did-not-hold' }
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
      ['CLAUNES_HOME', 'ELECTRON_CACHE', 'GH_CONFIG_DIR', 'GIT_CONFIG_NOSYSTEM', 'HOME', 'LANG', 'PATH', 'TMPDIR', 'electron_config_cache', 'npm_config_cache', 'npm_config_devdir', 'npm_config_update_notifier'].sort()
    )
    expect(env).toMatchObject({ PATH: '/n/bin:/usr/bin', HOME: '/s/home', TMPDIR: '/s/t', CLAUNES_HOME: '/s/claunes', GH_CONFIG_DIR: '/s/gh' })
  })
  const input = { worktree: '/r/.claunes-watch/wt/pr-7', scratch: '/private/tmp/s/pr-7', cache: '/r/.claunes-watch/cache', gitCommon: '/r/.git', home: '/Users/w', readDirs: ['/Users/w/.nvm/v'] }
  it('writes a profile that closes the home, the worktree .git, system services and, for a test run, the network', () => {
    const p = sandboxProfile({ ...input, network: false })
    expect(p).toContain('(deny file-write*)')
    expect(p).toContain('(deny file-write* (literal "/r/.claunes-watch/wt/pr-7/.git") (subpath "/r/.claunes-watch/wt/pr-7/.git"))')
    expect(p).toContain('(deny file-read* (subpath "/Users/w")')
    expect(p).toContain('(deny mach-lookup)')
    expect(p).toContain('(deny network*)')
    expect(p).not.toContain('SecurityServer')
    expect(p.indexOf('(deny file-read* (subpath "/Users/w")')).toBeLessThan(p.indexOf('(allow file-read* (subpath "/r/.claunes-watch/wt/pr-7")'))
  })
  it('leaves the network open only for an install', () => {
    expect(sandboxProfile({ ...input, network: true })).not.toContain('network')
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
    expect(out.doneAt).toBe(out.startedAt)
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
    expect(JSON.parse(cli(fx, ['ledger', 'get', 'issue-20']).out)).toEqual({ verdict: 'CONFIRMED', fixPr: 91, slice: '180b' })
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
    expect(g(fx.root, 'for-each-ref', 'refs/claunes-watch/')).toBe('')
  })

  it('adds a worktree again after its folder was removed by hand', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'base-7', '--no-install']).code).toBe(0)
    rmGitTree(join(fx.root, '.claunes-watch/wt/base-7'))
    const again = cli(fx, ['wt', 'add', 'base-7', '--no-install'])
    expect(again.code, again.err).toBe(0)
    expect(readFileSync(join(fx.root, '.claunes-watch/wt/base-7/src/a.ts'), 'utf8')).toBe('main\n')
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
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
const out = { env: Object.keys(process.env).sort(), home: process.env.HOME, claunesHome: process.env.CLAUNES_HOME, tmp: process.env.TMPDIR }
const attempt = (name, f) => { try { f(); out[name] = 'ok' } catch (e) { out[name] = e.code || 'failed' } }
attempt('readSecret', () => readFileSync(process.env.npm_package_config_secret, 'utf8'))
attempt('writeOutside', () => writeFileSync(process.env.npm_package_config_outside, 'x'))
attempt('writeGit', () => writeFileSync('.git', 'gitdir: /nowhere'))
attempt('renameGit', () => renameSync('.git', '.git-moved'))
attempt('writeScratch', () => { mkdirSync(process.env.TMPDIR, { recursive: true }); writeFileSync(process.env.TMPDIR + '/p.txt', 'x') })
attempt('git', () => execFileSync('git', ['--version']))
// 192.0.2.1 is a documentation address: refused at once when the network is closed, and no packet leaves the Mac.
const s = connect({ host: '192.0.2.1', port: 9 })
const finish = (net) => { out.net = net; writeFileSync('probe-out.json', JSON.stringify(out)); s.destroy(); process.exit(0) }
s.on('error', (e) => finish(e.code))
setTimeout(() => finish('no refusal'), 1500)
`

describe.skipIf(!canSandbox)('github-watch contained runs (macOS sandbox)', () => {
  function containedFixture(): { fx: Fx; home: string; outside: string; wt: string } {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-watch-pre-')))
    dirs.push(top)
    const home = join(top, 'home')
    const outside = join(top, 'outside.txt')
    mkdirSync(home)
    writeFileSync(join(home, 'secret.txt'), 'token')
    const fx = fixture({
      'package.json': JSON.stringify({ name: 'fx', version: '1.0.0', config: { secret: join(home, 'secret.txt'), outside }, scripts: { test: 'node probe.mjs', typecheck: 'node probe.mjs' } }),
      'probe.mjs': PROBE
    })
    return { fx, home, outside, wt: join(fx.root, '.claunes-watch/wt/pr-7') }
  }
  const caller = { GH_TOKEN: 'gh-secret', CLAUDE_CONFIG_DIR: '/real/account', CLAUNES_AGENTS_APP: '/Applications/Claunes Agents.app', ANTHROPIC_AUTH_TOKEN: 'a-secret', NPM_TOKEN: 'n-secret' }

  it('gives worktree code its own environment and scratch homes, no home, no outside write, no .git, no network', () => {
    const { fx, home, outside, wt } = containedFixture()
    expect(cli(fx, ['wt', 'add', 'pr-7', '--no-install'], { HOME: home }).code).toBe(0)
    const r = cli(fx, ['wt', 'test', 'pr-7'], { HOME: home, ...caller })
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(readFileSync(join(wt, 'probe-out.json'), 'utf8'))
    for (const name of Object.keys(caller)) expect(out.env).not.toContain(name)
    const scratch = join(fx.top, 'scratch/pr-7')
    expect(out.home).toBe(join(scratch, 'home'))
    expect(out.claunesHome).toBe(join(scratch, 'claunes'))
    expect(out.tmp).toBe(join(scratch, 't'))
    expect(out.readSecret).toBe('EPERM')
    expect(out.writeOutside).toBe('EPERM')
    expect(existsSync(outside)).toBe(false)
    expect(out.writeGit).toBe('EPERM')
    expect(out.renameGit).toBe('EPERM')
    expect(out.writeScratch).toBe('ok')
    expect(out.git).toBe('ok')
    expect(out.net).toBe('EPERM')
    expect(cli(fx, ['wt', 'rm', 'pr-7'], { HOME: home }).code).toBe(0)
    expect(existsSync(scratch)).toBe(false)
  })

  it('contains the typecheck the same way', () => {
    const { fx, home, wt } = containedFixture()
    expect(cli(fx, ['wt', 'add', 'pr-7', '--no-install'], { HOME: home }).code).toBe(0)
    expect(cli(fx, ['wt', 'typecheck', 'pr-7'], { HOME: home, ...caller }).code).toBe(0)
    const out = JSON.parse(readFileSync(join(wt, 'probe-out.json'), 'utf8'))
    expect(out.readSecret).toBe('EPERM')
    expect(out.net).toBe('EPERM')
    expect(out.env).not.toContain('GH_TOKEN')
  })
})
