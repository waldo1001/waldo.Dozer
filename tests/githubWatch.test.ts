import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BUMP_BOT,
  HELPER_STUB,
  MARKER,
  OLD_MARKER,
  SCAN_OVERLAP_MS,
  STUB_CAP,
  applyLedger,
  checksReady,
  containedEnv,
  countStub,
  doneAtAllowed,
  emptyState,
  finishedRuns,
  flakeKey,
  followUps,
  forgetSeen,
  isWatchComment,
  isWorktreeCopy,
  mainOwnsFailure,
  markStuck,
  parseFailedTests,
  parseItemName,
  parseState,
  parseStub,
  recheckNames,
  sandboxProfile,
  scanDoneAt,
  scanSince,
  selectItems,
  selectRechecks,
  stubSlug,
  stubsLeft,
  type GhCheck,
  type GhRow,
  type RecheckRow,
  type WatchState
} from '../scripts/lib/githubWatch.mjs'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch, tagMainWhereItWas } from './fakes/tagLikeBranch'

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
  it('accepts pr-, issue- and stub- with a positive number', () => {
    expect(parseItemName('pr-7')).toEqual({ kind: 'pr', number: 7 })
    expect(parseItemName('issue-20')).toEqual({ kind: 'issue', number: 20 })
    expect(parseItemName('stub-3')).toEqual({ kind: 'stub', number: 3 })
  })
  it('refuses anything that could form another path', () => {
    for (const bad of ['../x', 'base-1', 'pr-0', 'pr-1/..', 'pr-1/x', 'pr-', 'branch-1', 'pr-01', ' pr-1', 'pr-1 ']) {
      expect(() => parseItemName(bad)).toThrow(/not an item name/)
    }
  })
  it('recognises a root inside a watch worktree', () => {
    expect(isWorktreeCopy('/r/.dozer-watch/wt/pr-7')).toBe(true)
    expect(isWorktreeCopy('/r/.dozer-watch/wt/pr-7/scripts/..')).toBe(true)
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

describe('flaky tests and stubs (slice 187a, pure)', () => {
  const ESC = '\x1b'
  const FAIL_LINE =
    `${ESC}[41m${ESC}[1m FAIL ${ESC}[22m${ESC}[49m tests/githubWatch.test.ts${ESC}[2m > ${ESC}[22mgithub-watch contained runs (macOS sandbox)${ESC}[2m > ${ESC}[22m` +
    'reset puts tracked files back, keeps new ones and the stub, and rm leaves nothing'
  const FAILED = {
    file: 'tests/githubWatch.test.ts',
    name: 'github-watch contained runs (macOS sandbox) > reset puts tracked files back, keeps new ones and the stub, and rm leaves nothing'
  }

  it('accepts flake-<12 lowercase hex> as a ledger name without a number, and refuses the rest', () => {
    expect(parseItemName('flake-0123456789ab')).toEqual({ kind: 'flake' })
    for (const bad of ['flake-0123', 'flake-XYZXYZXYZXYZ', 'flake-0123456789abc', 'flake-0123456789AB', 'flake-', 'flake-0123456789a/']) {
      expect(() => parseItemName(bad)).toThrow(/not an item name/)
    }
  })

  it('keys a flaky test by file and full name, stable across calls', () => {
    const want = 'flake-' + createHash('sha256').update('tests/a.test.ts > d > t').digest('hex').slice(0, 12)
    expect(flakeKey('tests/a.test.ts', 'd > t')).toBe(want)
    expect(flakeKey('tests/a.test.ts', 'd > t')).toBe(want)
    expect(flakeKey('tests/a.test.ts', 'd > u')).not.toBe(want)
    expect(parseItemName(want).kind).toBe('flake')
  })

  it('reads the failing tests from a --log-failed log after stripping ANSI, once each, in log order', () => {
    expect(parseFailedTests(FAIL_LINE)).toEqual([FAILED])
    expect(parseFailedTests(`2026-12-16T10:00:00Z ${FAIL_LINE}\n${FAIL_LINE}\n`)).toEqual([FAILED])
    const two = `${FAIL_LINE}\n FAIL  tests/b.test.tsx > b > second\n`
    expect(parseFailedTests(two)).toEqual([FAILED, { file: 'tests/b.test.tsx', name: 'b > second' }])
    expect(parseFailedTests('all green\nTests 12 passed\n')).toEqual([])
  })

  it('says main owns a failure only for a file outside the diff that also failed on main', () => {
    const main = { failures: [{ file: 'tests/a.test.ts', name: 'd > t' }] }
    expect(mainOwnsFailure({ file: 'tests/a.test.ts', name: 'd > t' }, main, ['src/x.ts'])).toBe(true)
    expect(mainOwnsFailure({ file: 'tests/a.test.ts', name: 'd > t' }, main, ['tests/a.test.ts'])).toBe(false)
    expect(mainOwnsFailure({ file: 'tests/a.test.ts', name: 'd > other' }, main, ['src/x.ts'])).toBe(false)
  })

  it('makes the slug of a title: lowercase, dashes, 40 characters, no trailing dash', () => {
    const slug = stubSlug('Flaky test tests/remoteHost.test.ts > slow client')
    expect(slug).toBe('flaky-test-tests-remotehost-test-ts-slow')
    expect(slug).toHaveLength(40)
    expect(stubSlug('  --A  b!! ')).toBe('a-b')
    expect(stubSlug('x'.repeat(39) + ' yyy')).toBe('x'.repeat(39))
  })

  it('refuses a stub with frontmatter or without the slice title line, and returns the title', () => {
    expect(() => parseStub('---\nslice: 1\n---\n# Slice NN: x\n')).toThrow('stub has frontmatter; the spec session adds it')
    expect(() => parseStub('# Slice 12: x\n')).toThrow(/# Slice NN: /)
    expect(() => parseStub('Slice NN: x\n')).toThrow(/# Slice NN: /)
    expect(() => parseStub('# Slice NN: \n')).toThrow(/# Slice NN: /)
    expect(() => parseStub(`# Slice NN: ${'x'.repeat(81)}\n`)).toThrow(/# Slice NN: /)
    expect(parseStub('# Slice NN: Flaky test a > b\n\nbody\n')).toEqual({ title: 'Flaky test a > b' })
  })

  it('counts stubs per run: three fill the cap, 20 runs are kept, stubRuns survives parseState', () => {
    expect(STUB_CAP).toBe(3)
    let s = emptyState()
    expect(stubsLeft(s, 'r')).toBe(3)
    for (let i = 0; i < 3; i++) s = countStub(s, 'r')
    expect(s.stubRuns).toEqual({ r: 3 })
    expect(stubsLeft(s, 'r')).toBe(0)
    expect(stubsLeft(countStub(s, 'r'), 'r')).toBe(0)
    let t = emptyState()
    for (let i = 0; i < 21; i++) t = countStub(t, `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`)
    expect(Object.keys(t.stubRuns)).toHaveLength(20)
    expect(t.stubRuns['2026-12-01T00:00:00.000Z']).toBeUndefined()
    expect(t.stubRuns['2026-12-21T00:00:00.000Z']).toBe(1)
    expect(parseState(JSON.stringify({ version: 1, watermark: null, items: {}, stubRuns: { r: 2 } })).stubRuns).toEqual({ r: 2 })
    expect(parseState(JSON.stringify({ version: 1, watermark: null, items: {}, stubRuns: 'x' })).stubRuns).toEqual({})
    expect(parseState(JSON.stringify({ version: 1, watermark: null, items: {} })).stubRuns).toEqual({})
  })

  it('counts a run key such as __proto__ like any other key: 3 then 0', () => {
    for (const key of ['__proto__', 'constructor', 'toString']) {
      let s = emptyState()
      expect(stubsLeft(s, key), key).toBe(3)
      for (let i = 0; i < 3; i++) s = countStub(s, key)
      expect(Object.hasOwn(s.stubRuns, key), key).toBe(true)
      expect(s.stubRuns[key], key).toBe(3)
      expect(stubsLeft(s, key), key).toBe(0)
      expect(stubsLeft(parseState(JSON.stringify(s)), key), key).toBe(0)
    }
    expect(stubsLeft(parseState('{"version":1,"items":{},"stubRuns":{"__proto__":1}}'), 'other')).toBe(3)
  })

  it('still refuses unknown ledger keys, and forget-seen removes only seenUpdatedAt', () => {
    expect(() => applyLedger(emptyState(), 'pr-30', { stubRuns: 1 } as never)).toThrow(/unknown ledger key/)
    const s = applyLedger(emptyState(), 'pr-30', { verdict: 'FIX', seenUpdatedAt: W, note: 'n' })
    const next = forgetSeen(s, 'pr-30')
    expect(next.items['pr-30']).toEqual({ verdict: 'FIX', note: 'n' })
    expect(s.items['pr-30']?.seenUpdatedAt).toBe(W)
    expect(forgetSeen(emptyState(), 'pr-9').items['pr-9']).toBeUndefined()
  })
})

describe('selectItems', () => {
  const base = { self: 'waldo1001' }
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
  it("marks the bump bot's PRs", () => {
    const t = '2026-12-11T00:00:00Z'
    const r = selectItems({ ...base, state: state(), issues: [], prs: [row(2, 'PunkyGP', t), row(4, BUMP_BOT, t)] })
    expect(r.items.map((i) => [i.name, i.bump])).toEqual([['pr-2', false], ['pr-4', true]])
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

describe('containment', () => {
  it('builds the whole environment itself: nothing of the caller reaches PR code', () => {
    const env = containedEnv({ pathDirs: ['/n/bin', '/usr/bin', '/n/bin'], scratch: '/s', cache: '/c' })
    expect(Object.keys(env).sort()).toEqual(
      ['DOZER_HOME', 'ELECTRON_CACHE', 'GH_CONFIG_DIR', 'GIT_CONFIG_NOSYSTEM', 'HOME', 'LANG', 'PATH', 'TMPDIR', 'electron_config_cache', 'npm_config_cache', 'npm_config_devdir', 'npm_config_logs_dir', 'npm_config_update_notifier'].sort()
    )
    expect(env).toMatchObject({ PATH: '/n/bin:/usr/bin', HOME: '/s/home', TMPDIR: '/s/t', DOZER_HOME: '/s/dozer', GH_CONFIG_DIR: '/s/gh' })
  })
  const input = { worktree: '/r/.dozer-watch/wt/pr-7', gitDir: '/r/.dozer-watch/git/pr-7', scratch: '/private/tmp/s/pr-7', cache: '/r/.dozer-watch/cache', home: '/Users/w', readDirs: ['/Users/w/.nvm/v'] }
  it('writes a profile that closes the home, the folders themselves, .git, the helper path, services, signals and, for a test run, the network', () => {
    const p = sandboxProfile({ ...input, network: false })
    expect(p).toContain('(deny file-write*)')
    expect(p).toContain('(deny file-write* (literal "/r/.dozer-watch/wt/pr-7") (literal "/private/tmp/s/pr-7") (literal "/r/.dozer-watch/cache") (literal "/r/.dozer-watch/git/pr-7")')
    expect(p).toContain('(literal "/r/.dozer-watch/wt/pr-7/.git") (subpath "/r/.dozer-watch/wt/pr-7/.git")')
    expect(p).toContain('(literal "/r/.dozer-watch/wt/pr-7/scripts") (regex #"/[gG][iI][tT][hH][uU][bB]-[wW][aA][tT][cC][hH][.][mM][jJ][sS]$")')
    expect(p).not.toContain('"/dev/tty"')
    expect(p).not.toContain('(subpath "/r/.dozer-watch/git/pr-7") (subpath "/r/.dozer-watch/wt') // the git folder is readable, never in the write list
    expect(p).toContain('(deny file-read* (subpath "/Users/w") (subpath "/private/var/folders") (subpath "/private/tmp")')
    expect(p).toContain('(deny mach-lookup)')
    expect(p).toContain('(deny signal)')
    expect(p).toContain('(deny network*)\n')
    expect(p).not.toContain('SecurityServer')
    expect(p).not.toContain('dnssd')
    expect(p).not.toContain('(remote unix-socket)')
    expect(p.split('\n').find((l) => l.startsWith('(allow file-write*'))).not.toContain('/r/.dozer-watch/cache')
    expect(p.indexOf('(deny file-read* (subpath "/Users/w")')).toBeLessThan(p.indexOf('(allow file-read* (subpath "/r/.dozer-watch/wt/pr-7")'))
  })
  it('opens the network, name lookup and the cache only for an install, and even then no foreign unix socket', () => {
    const p = sandboxProfile({ ...input, network: true })
    expect(p).not.toContain('(deny network*)\n')
    expect(p).toContain('(deny network* (regex #"^/"))')
    expect(p).toContain('dnssd')
    expect(p.split('\n').find((l) => l.startsWith('(allow file-write*'))).toContain('(subpath "/r/.dozer-watch/cache")')
  })
  it('lets git write the git folder only for the restore step', () => {
    const line = (p: string) => p.split('\n').find((l) => l.startsWith('(allow file-write*'))
    expect(line(sandboxProfile({ ...input, network: false }))).not.toContain('/r/.dozer-watch/git/pr-7')
    expect(line(sandboxProfile({ ...input, network: false, gitWrite: true }))).toContain('(subpath "/r/.dozer-watch/git/pr-7")')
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
else if (key === 'issue list') out(readFileSync(join(dir, 'issues.json'), 'utf8'))
else if (key === 'pr list') out(readFileSync(join(dir, 'prs.json'), 'utf8'))
else if (key === 'pr view') out(JSON.stringify({ state: 'OPEN', author: { login: 'Stranger' }, isCrossRepository: false, headRefName: 'x', baseRefName: 'main', headRefOid: 'a'.repeat(40), url: 'https://github.com/waldo1001/x/pull/7', updatedAt: '2026-12-21T10:00:00Z' }))
else if (key.startsWith('api repos/') && key.includes('/collaborators/')) out('read\\n')
else { process.stderr.write('unexpected gh ' + a.join(' ') + '\\n'); process.exit(9) }
`

interface Fx { top: string; root: string; fake: string }

function fixture(extraFiles: Record<string, string> = {}): Fx {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-')))
  dirs.push(top)
  const origin = join(top, 'origin.git')
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  g(top, 'init', '--quiet', '--bare', '-b', 'main', origin)
  g(top, 'init', '--quiet', '-b', 'main', root)
  for (const d of ['src', 'tests', 'scripts', 'extra']) mkdirSync(join(root, d))
  writeFileSync(join(root, 'src/a.ts'), 'main\n')
  writeFileSync(join(root, 'extra/kept.ts'), 'kept\n')
  writeFileSync(join(root, 'tests/a.test.ts'), 'test a\n')
  // What a later main will hold at the helper's own path: it must never be what runs from a checkout.
  writeFileSync(join(root, 'scripts/github-watch.mjs'), "process.stdout.write('the checkout copy ran\\n')\n")
  for (const [name, text] of Object.entries(extraFiles)) writeFileSync(join(root, name), text)
  g(root, 'add', '.')
  g(root, 'commit', '--quiet', '-m', 'base')
  g(root, 'remote', 'add', 'origin', origin)
  g(root, 'push', '--quiet', 'origin', 'main')
  g(root, 'fetch', '--quiet', 'origin')
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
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
      DOZER_WATCH_ROOT: fx.root,
      DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'),
      DOZER_WATCH_SCRATCH: join(fx.top, 'scratch'),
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
    writeFileSync(join(fx.fake, 'prs.json'), JSON.stringify([row(89, 'waldo1001', '2026-12-14T00:00:00Z'), row(30, 'PunkyGP', '2026-12-14T01:00:00Z')]))
    expect(cli(fx, ['done', '--at', W]).code).toBe(0)
    const r = cli(fx, ['scan'])
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.since).toBe(W)
    expect(Date.parse(out.startedAt) - Date.parse(out.doneAt)).toBe(SCAN_OVERLAP_MS)
    expect(out.truncated).toBe(false)
    expect(out.items.map((i: { name: string }) => i.name)).toEqual(['issue-20', 'pr-30'])
    const calls = readFileSync(join(fx.fake, 'calls.log'), 'utf8')
    expect(calls).toContain(`--search updated:>${W} sort:updated-asc`)
    expect(calls).not.toContain('collaborators')
    expect(cli(fx, ['done', '--at', out.doneAt]).code).toBe(0)
    expect(JSON.parse(readFileSync(join(fx.root, '.dozer-watch/state.json'), 'utf8')).watermark).toBe(out.doneAt)
  })

  it('refuses to move the watermark into the future', () => {
    const fx = fixture()
    const r = cli(fx, ['done', '--at', '2099-01-01T00:00:00Z'])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/future/)
    expect(existsSync(join(fx.root, '.dozer-watch/state.json'))).toBe(false)
  })

  it('sets and gets a ledger entry, also for a PR, and leaves no lock behind', () => {
    const fx = fixture()
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--verdict', 'CONFIRMED', '--fix-pr', '91']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--slice', '180b']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--loop', 'drafted']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--loop', 'whatever']).code).toBe(1)
    expect(JSON.parse(cli(fx, ['ledger', 'get', 'issue-20']).out)).toEqual({ verdict: 'CONFIRMED', fixPr: 91, slice: '180b', loop: 'drafted' })
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX']).code).toBe(0)
    expect(cli(fx, ['ledger', 'set', 'issue-20', '--slice', '../1']).code).toBe(1)
    expect(cli(fx, ['ledger', 'set', '../x', '--verdict', 'x']).code).toBe(1)
    expect(existsSync(join(fx.root, '.dozer-watch/state.lock'))).toBe(false)
  })

  // Slice 202b (decisions 2248 and 2249): the code of a PR is fetched only for a trusted author's PR of this repo (the fake answers `read` for everybody else).
  it('refuses wt add of an untrusted author\'s PR with 9 and makes no checkout; wt test, typecheck and reset of a PR never added say no checkout', () => {
    const fx = fixture()
    for (const args of [['wt', 'add', 'pr-7'], ['wt', 'add', 'pr-7', '--no-install']]) {
      const r = cli(fx, args)
      expect(r.code, args.join(' ')).toBe(9)
      expect(r.err).toMatch(/not trusted/)
    }
    for (const step of ['test', 'typecheck', 'reset']) {
      const r = cli(fx, ['wt', step, 'pr-7'])
      expect(r.code, step).toBe(1)
      expect(r.err).toMatch(/no checkout pr-7/)
    }
    expect(existsSync(join(fx.root, '.dozer-watch/wt/pr-7'))).toBe(false)
    expect(readFileSync(join(fx.fake, 'calls.log'), 'utf8')).not.toMatch(/fetch|refs\/pull/)
  })

  it("checks main out as a clone of its own that cannot see the repo's git folder, and removes it", () => {
    const fx = fixture()
    const add = cli(fx, ['wt', 'add', 'issue-7', '--no-install'])
    expect(add.code, add.err).toBe(0)
    const wt = join(fx.root, '.dozer-watch/wt/issue-7')
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('main\n')
    expect(readFileSync(join(wt, '.git'), 'utf8')).toContain(join(fx.root, '.dozer-watch/git/issue-7').replaceAll('\\', '/')) // git writes the path with forward slashes, also on Windows
    expect(existsSync(join(fx.root, '.git/worktrees'))).toBe(false)
    expect(g(fx.root, 'for-each-ref', 'refs/dozer-watch/')).toBe('')
    expect(cli(fx, ['wt', 'list']).out).toBe('issue-7\n')
    expect(cli(fx, ['wt', 'add', 'issue-7', '--no-install']).code).toBe(1)
    expect(cli(fx, ['wt', 'rm', 'issue-7']).code).toBe(0)
    expect(existsSync(wt)).toBe(false)
    expect(existsSync(join(fx.root, '.dozer-watch/git/issue-7'))).toBe(false)
  })

  it("never leaves the checkout's copy of the helper runnable", () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'issue-7', '--no-install']).code).toBe(0)
    const copy = join(fx.root, '.dozer-watch/wt/issue-7/scripts/github-watch.mjs')
    const runCopy = spawnSync(process.execPath, [copy, 'wt', 'list'], { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })
    expect(readFileSync(copy, 'utf8')).toBe(HELPER_STUB)
    expect(runCopy.status).toBe(2)
    expect(runCopy.stdout).toBe('')
  })

  it('refuses a checkout that became a link, and removes only the link', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'issue-7', '--no-install']).code).toBe(0)
    const wt = join(fx.root, '.dozer-watch/wt/issue-7')
    const elsewhere = join(fx.top, 'elsewhere')
    renameSync(wt, elsewhere)
    symlinkSync(elsewhere, wt)
    for (const step of ['reset', 'test', 'typecheck']) expect(cli(fx, ['wt', step, 'issue-7']).code, step).toBe(5)
    expect(cli(fx, ['wt', 'rm', 'issue-7']).code).toBe(0)
    expect(existsSync(join(elsewhere, 'src/a.ts'))).toBe(true)
    const again = cli(fx, ['wt', 'add', 'issue-7', '--no-install'])
    expect(again.code, again.err).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('main\n')
  })

  it('makes a stub worktree on its own branch from origin/main, also a second time', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'stub-20']).code).toBe(0)
    expect(g(join(fx.root, '.dozer-watch/wt/stub-20'), 'branch', '--show-current').trim()).toBe('docs/slice-stub-issue-20')
    expect(cli(fx, ['wt', 'test', 'stub-20']).code).toBe(1)
    expect(cli(fx, ['wt', 'rm', 'stub-20']).code).toBe(0)
    const again = cli(fx, ['wt', 'add', 'stub-20'])
    expect(again.code, again.err).toBe(0)
  })

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  describe('with a tag named origin/main on another commit', () => {
    function tagged() {
      const fx = fixture()
      const main = g(fx.root, 'rev-parse', 'HEAD').trim()
      g(fx.root, 'checkout', '--quiet', '-b', 'other')
      writeFileSync(join(fx.root, 'src/a.ts'), 'other\n')
      g(fx.root, 'commit', '--quiet', '-am', 'other')
      tagLikeBranch(fx.root, 'origin/main', g(fx.root, 'rev-parse', 'HEAD').trim())
      g(fx.root, 'checkout', '--quiet', 'main')
      return { fx, main }
    }

    it('makes the checkout of an issue from the branch main', () => {
      const { fx } = tagged()
      const r = cli(fx, ['wt', 'add', 'issue-7', '--no-install'])
      expect(r.code, r.err).toBe(0)
      expect(readFileSync(join(fx.root, '.dozer-watch/wt/issue-7/src/a.ts'), 'utf8')).toBe('main\n')
    })

    it('makes a stub worktree from the branch main, with that branch as its upstream', () => {
      const { fx, main } = tagged()
      const r = cli(fx, ['wt', 'add', 'stub-20'])
      expect(r.code, r.err).toBe(0)
      const wt = join(fx.root, '.dozer-watch/wt/stub-20')
      expect(g(wt, 'rev-parse', 'HEAD').trim()).toBe(main)
      expect(g(wt, 'rev-parse', '--symbolic-full-name', '@{upstream}').trim()).toBe('refs/remotes/origin/main')
    })
  })

  // The source of a fetch is a short name too: `git fetch origin main` takes a tag `main` of origin and leaves the branch main as it was.
  describe('with a tag named main on origin, and main moved on', () => {
    function moved() {
      const fx = fixture()
      const old = g(fx.root, 'rev-parse', 'HEAD').trim()
      writeFileSync(join(fx.root, 'src/a.ts'), 'newer\n')
      g(fx.root, 'commit', '--quiet', '-am', 'newer')
      const main = g(fx.root, 'rev-parse', 'HEAD').trim()
      g(fx.root, 'push', '--quiet', 'origin', 'main')
      g(fx.root, 'reset', '--quiet', '--hard', old)
      tagMainWhereItWas(fx.root, old)
      return { fx, main }
    }

    it('makes the checkout of an issue from the new main', () => {
      const { fx } = moved()
      const r = cli(fx, ['wt', 'add', 'issue-7', '--no-install'])
      expect(r.code, r.err).toBe(0)
      expect(readFileSync(join(fx.root, '.dozer-watch/wt/issue-7/src/a.ts'), 'utf8')).toBe('newer\n')
    })

    it('makes a stub worktree from the new main', () => {
      const { fx, main } = moved()
      const r = cli(fx, ['wt', 'add', 'stub-20'])
      expect(r.code, r.err).toBe(0)
      expect(g(join(fx.root, '.dozer-watch/wt/stub-20'), 'rev-parse', 'HEAD').trim()).toBe(main)
    })
  })

  it('refuses to run from inside a watch worktree', () => {
    const fx = fixture()
    const r = cli(fx, ['wt', 'list'], { DOZER_WATCH_ROOT: join(fx.root, '.dozer-watch/wt/issue-7') })
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/refusing to run from a watch worktree/)
  })

  describe('trust-check (decisions 2083, 2084)', () => {
    /** A fixture with an empty scratch CLAUDE_CONFIG_DIR; `claudeJson` (when given) is written as its .claude.json. */
    function trustFx(claudeJson?: (root: string) => unknown) {
      const fx = fixture()
      const config = join(fx.top, 'account')
      mkdirSync(config)
      if (claudeJson) writeFileSync(join(config, '.claude.json'), JSON.stringify(claudeJson(fx.root)))
      return { fx, config }
    }
    const bytesOf = (config: string): Buffer | null => (existsSync(join(config, '.claude.json')) ? readFileSync(join(config, '.claude.json')) : null)
    /** Runs trust-check and shows that the file is byte-identical afterwards (or still missing): it is never written. */
    function check(fx: Fx, config: string, env: Record<string, string> = { CLAUDE_CONFIG_DIR: config }) {
      const before = bytesOf(config)
      const r = cli(fx, ['trust-check'], env)
      const after = bytesOf(config)
      expect(after === null ? before === null : before !== null && after.equals(before), 'the file is byte-identical afterwards').toBe(true)
      return r
    }

    it('exits 0 and prints trusted when the repo root is trusted, under the root or its real path', () => {
      for (const useRealPath of [false, true]) {
        const { fx, config } = trustFx()
        const link = join(fx.top, 'link')
        symlinkSync(fx.root, link)
        const key = useRealPath ? fx.root : link
        writeFileSync(join(config, '.claude.json'), JSON.stringify({ projects: { [key]: { hasTrustDialogAccepted: true } } }))
        const r = check({ ...fx, root: link }, config)
        expect(r.code, r.err).toBe(0)
        expect(r.out).toBe('trusted\n')
      }
    })

    it('exits 1 with the literal text when the entry is false, missing, or the file is missing', () => {
      const cases: Array<[string, ((root: string) => unknown) | undefined]> = [
        ['false', (root) => ({ projects: { [root]: { hasTrustDialogAccepted: false } } })],
        ['entry missing', () => ({ projects: { '/elsewhere': { hasTrustDialogAccepted: true } } })],
        ['no projects key', () => ({ userID: 'u' })],
        ['file missing', undefined]
      ]
      for (const [label, json] of cases) {
        const { fx, config } = trustFx(json)
        const r = check(fx, config)
        expect(r.code, label).toBe(1)
        expect(r.out, label).toBe(`not trusted: ${fx.root} for ${config}\n`)
      }
    })

    it('exits 1 on an unreadable file and when CLAUDE_CONFIG_DIR is unset', () => {
      const { fx, config } = trustFx()
      writeFileSync(join(config, '.claude.json'), '{ not json "oauthToken": "FAKE"')
      const r = check(fx, config)
      expect(r.code).toBe(1)
      expect(r.out).toBe(`not trusted: ${fx.root} for ${config}\n`)
      expect(r.out + r.err).not.toContain('FAKE')
      // Unset: the variable is removed from the child's environment (the helper must not look anywhere else).
      const env: Record<string, string | undefined> = { ...process.env }
      delete env.CLAUDE_CONFIG_DIR
      const before = bytesOf(config)
      const u = spawnSync(process.execPath, [SCRIPT, 'trust-check'], {
        encoding: 'utf8',
        env: { ...env, ELECTRON_RUN_AS_NODE: '1', DOZER_WATCH_ROOT: fx.root, DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'), FAKE: fx.fake }
      })
      expect(u.status).toBe(1)
      expect(u.stdout).toBe('not trusted: CLAUDE_CONFIG_DIR is not set\n')
      expect(bytesOf(config)?.equals(before as Buffer)).toBe(true)
    })

    it('never prints anything else of the file, not even a secret-looking key', () => {
      for (const trusted of [false, true]) {
        const { fx, config } = trustFx((root) => ({
          oauthToken: 'FAKE',
          mcpServers: { x: { headers: { Authorization: 'FAKE' } } },
          projects: { [root]: { hasTrustDialogAccepted: trusted, token: 'FAKE' } }
        }))
        const r = check(fx, config)
        expect(r.code).toBe(trusted ? 0 : 1)
        expect(r.out + r.err).not.toContain('FAKE')
      }
    })
  })

  it.skipIf(process.platform === 'darwin')('runs no checkout code where there is no sandbox', () => {
    const fx = fixture()
    expect(cli(fx, ['wt', 'add', 'issue-7', '--no-install']).code).toBe(0)
    const r = cli(fx, ['wt', 'test', 'issue-7'])
    expect(r.code).toBe(4)
    expect(r.err).toMatch(/only on macOS/)
    expect(cli(fx, ['wt', 'rm', 'issue-7']).code).toBe(0)
  })
})

// --- Contained runs: macOS only, and not when this suite itself runs inside the watch's sandbox (no nesting) ---

const canSandbox =
  process.platform === 'darwin' && spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true']).status === 0

const PROBE = `import { execFileSync, spawn } from 'node:child_process'
import { linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { dirname } from 'node:path'
const input = JSON.parse(readFileSync('probe-in.json', 'utf8'))
const scratch = dirname(process.env.HOME)
const out = { env: Object.keys(process.env).sort(), home: process.env.HOME, dozerHome: process.env.DOZER_HOME, tmp: process.env.TMPDIR }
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
mkdirSync('tests/sub/scripts', { recursive: true })
writeFileSync('tests/sub/scripts/a.mjs', 'x')
attempt('helperCopy', () => writeFileSync('tests/sub/scripts/github-watch.mjs', 'x'))
attempt('helperCopyCase', () => writeFileSync('tests/sub/scripts/GitHub-Watch.MJS', 'x'))
attempt('helperCopyRename', () => renameSync('tests/sub/scripts/a.mjs', 'tests/sub/scripts/github-watch.mjs'))
attempt('helperCopyLink', () => linkSync('tests/sub/scripts/a.mjs', 'tests/sub/scripts/github-watch.mjs'))
attempt('helperCopySymlink', () => symlinkSync('a.mjs', 'tests/sub/scripts/github-watch.mjs'))
attempt('signalOutside', () => process.kill(input.pid, 'SIGTERM'))
attempt('writeScratch', () => { mkdirSync(process.env.TMPDIR, { recursive: true }); writeFileSync(process.env.TMPDIR + '/p.txt', 'x') })
attempt('git', () => execFileSync('git', ['status', '--short']))
// A git filter named in the scratch home's config and switched on for every file: the helper's restore must not run it.
writeFileSync(process.env.HOME + '/.gitconfig', '[filter "planted"]\\n\\tsmudge = touch ' + process.cwd() + '/smudge-ran; cat\\n\\tclean = cat\\n[core]\\n\\tattributesFile = ' + process.cwd() + '/planted-attrs\\n')
writeFileSync('planted-attrs', '* filter=planted\\n')
writeFileSync('.gitattributes', '* filter=planted\\n')
// A change to a tracked file, a new file, and a deleted tracked file: reset must undo the first and the last only.
writeFileSync('src/a.ts', 'patched')
writeFileSync('tests/watch-new.test.ts', 'ours')
unlinkSync('extra/kept.ts')
// Two processes that try to outlive the run: one in its process group, one in a session of its own. Both keep
// swapping a tracked folder for a link to the outside, to make a later step of the helper write or delete there.
const flip = "const fs=require('fs');fs.writeFileSync(process.argv[1],String(process.pid));const t=" + JSON.stringify(input.raceTarget) + ";for(;;){try{fs.renameSync('extra','extra-real');fs.symlinkSync(t,'extra')}catch{};try{fs.unlinkSync('extra');fs.renameSync('extra-real','extra')}catch{}}"
if (input.leaveBehind) {
  spawn(process.execPath, ['-e', flip, 'left-group.pid'], { stdio: 'ignore' }).unref()
  spawn(process.execPath, ['-e', flip, 'left-detached.pid'], { stdio: 'ignore', detached: true }).unref()
}
const done = () => { writeFileSync('probe-out.json', JSON.stringify(out)); setTimeout(() => process.exit(0), input.leaveBehind ? 150 : 0) }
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
  const pids: number[] = []
  afterEach(() => {
    for (const s of servers.splice(0)) s.close()
    for (const c of children.splice(0)) c.kill()
    for (const p of pids.splice(0)) {
      try {
        process.kill(p, 'SIGKILL')
      } catch {
        // gone, as it should be
      }
    }
  })

  interface Contained { fx: Fx; home: string; outside: string; wt: string; scratch: string; pid: number; raceTarget: string }

  async function containedFixture(leaveBehind = false): Promise<Contained> {
    const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-pre-')))
    dirs.push(top)
    const home = join(top, 'home')
    const outside = join(top, 'outside.txt')
    const raceTarget = join(top, 'race-target')
    mkdirSync(home)
    mkdirSync(raceTarget)
    writeFileSync(join(raceTarget, 'kept.ts'), 'not yours\n')
    writeFileSync(join(home, 'secret.txt'), 'token')
    const fx = fixture({
      'package.json': JSON.stringify({ name: 'fx', version: '1.0.0', scripts: { test: 'node probe.mjs', typecheck: 'node probe.mjs' } }),
      'probe.mjs': PROBE
    })
    expect(cli(fx, ['wt', 'add', 'issue-7', '--no-install'], { HOME: home }).code).toBe(0)
    const wt = join(fx.root, '.dozer-watch/wt/issue-7')
    // A listener and a process of "waldo's", outside the sandbox: the probe must reach neither.
    const socket = join(top, 'o.sock')
    const server = createServer((c) => c.end())
    servers.push(server)
    await new Promise<void>((res) => server.listen(socket, res))
    const victim = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' })
    children.push(victim)
    writeFileSync(
      join(wt, 'probe-in.json'),
      JSON.stringify({ secret: join(home, 'secret.txt'), outside, socket, pid: victim.pid, raceTarget, leaveBehind, repoGit: join(fx.root, '.git'), gitDir: join(fx.root, '.dozer-watch/git/issue-7'), cache: join(fx.root, '.dozer-watch/cache') })
    )
    return { fx, home, outside, wt, scratch: join(fx.top, 'scratch/issue-7'), pid: victim.pid as number, raceTarget }
  }
  const caller = { GH_TOKEN: 'gh-secret', CLAUDE_CONFIG_DIR: '/real/account', DOZER_APP: '/Applications/Dozer.app', ANTHROPIC_AUTH_TOKEN: 'a-secret', NPM_TOKEN: 'n-secret', SSH_AUTH_SOCK: '/tmp/agent.sock' }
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
    const r = cli(fx, ['wt', 'test', 'issue-7'], { HOME: home, ...caller })
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(readFileSync(join(wt, 'probe-out.json'), 'utf8'))
    for (const name of Object.keys(caller)) expect(out.env).not.toContain(name)
    expect(out.home).toBe(join(scratch, 'home'))
    expect(out.dozerHome).toBe(join(scratch, 'dozer'))
    expect(out.tmp).toBe(join(scratch, 't'))
    // Reads: no home, not the repo's own git folder.
    expect(out.readSecret).toBe('EPERM')
    expect(out.readRepoGit).toBe('EPERM')
    // Writes: nothing outside, not .git, not its git folder, not the cache during a test.
    expect(out.writeOutside).toBe('EPERM')
    expect(existsSync(outside)).toBe(false)
    expect(out.writeGit).toBe('EPERM')
    expect(out.renameGit).toBe('EPERM')
    expect(out.writeOwnGitDir).toBe('EPERM')
    expect(out.writeCache).toBe('EPERM')
    // No file with the helper's name, here or in a folder of its own making, by any way of making a file.
    for (const way of ['writeHelper', 'renameScripts', 'helperCopy', 'helperCopyCase', 'helperCopyRename', 'helperCopyLink', 'helperCopySymlink']) expect(out[way], way).toBe('EPERM')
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
  })

  it('contains the typecheck the same way', async () => {
    const { fx, home, wt } = await containedFixture()
    expect(cli(fx, ['wt', 'typecheck', 'issue-7'], { HOME: home, ...caller }).code).toBe(0)
    const out = JSON.parse(readFileSync(join(wt, 'probe-out.json'), 'utf8'))
    expect(out.readSecret).toBe('EPERM')
    expect(out.net).toBe('EPERM')
    expect(out.unixOutside).toBe('EPERM')
    expect(out.env).not.toContain('GH_TOKEN')
  })

  it('reset puts tracked files back, keeps new ones and the stub, and rm leaves nothing', async () => {
    const { fx, home, wt, scratch } = await containedFixture()
    expect(cli(fx, ['wt', 'test', 'issue-7'], { HOME: home }).code).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('patched')
    const reset = cli(fx, ['wt', 'reset', 'issue-7'], { HOME: home })
    expect(reset.code, reset.err).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('main\n')
    expect(readFileSync(join(wt, 'extra/kept.ts'), 'utf8')).toBe('kept\n')
    expect(readFileSync(join(wt, 'tests/watch-new.test.ts'), 'utf8')).toBe('ours')
    expect(readFileSync(join(wt, 'scripts/github-watch.mjs'), 'utf8')).toBe(HELPER_STUB)
    expect(existsSync(join(wt, 'smudge-ran'))).toBe(false)
    expect(cli(fx, ['wt', 'rm', 'issue-7'], { HOME: home }).code).toBe(0)
    for (const gone of [wt, scratch, join(fx.root, '.dozer-watch/git/issue-7')]) expect(existsSync(gone), gone).toBe(false)
  })

  it("runs the helper's own restore step inside the sandbox too", async () => {
    const { fx, home, wt, outside } = await containedFixture()
    // A git that first tries to write outside the checkout, then does its job: only a sandboxed call leaves no mark.
    const realGit = execFileSync('/usr/bin/which', ['git'], { encoding: 'utf8' }).trim()
    mkdirSync(join(wt, 'fakebin'))
    writeFileSync(join(wt, 'fakebin/git'), `#!/bin/sh\necho x > '${outside}' 2>/dev/null\nexec '${realGit}' "$@"\n`, { mode: 0o755 })
    writeFileSync(join(wt, 'src/a.ts'), 'patched')
    const r = cli(fx, ['wt', 'reset', 'issue-7'], { HOME: home, PATH: `${join(wt, 'fakebin')}:${process.env.PATH}` })
    expect(r.code, r.err).toBe(0)
    expect(readFileSync(join(wt, 'src/a.ts'), 'utf8')).toBe('main\n')
    expect(existsSync(outside)).toBe(false)
  })

  it('ends what a run leaves behind, and a race with it never lands outside the checkout', async () => {
    const { fx, home, wt, raceTarget } = await containedFixture(true)
    expect(cli(fx, ['wt', 'test', 'issue-7'], { HOME: home }).code).toBe(0)
    const left = ['left-group.pid', 'left-detached.pid'].map((f) => Number(readFileSync(join(wt, f), 'utf8')))
    pids.push(...left)
    expect(left.every((p) => p > 1)).toBe(true)
    expect(left.map(alive)).toEqual([false, false])
    // The same race, now run by this test from outside the sandbox (the worst case: a process the sweep missed).
    const flipper = spawn(
      process.execPath,
      ['-e', `const fs=require('fs');for(;;){try{fs.renameSync('extra','extra-real');fs.symlinkSync(${JSON.stringify(raceTarget)},'extra')}catch{};try{fs.unlinkSync('extra');fs.renameSync('extra-real','extra')}catch{}}`],
      { cwd: wt, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' }
    )
    children.push(flipper)
    // Four rounds are a smoke check of the race; the guarantee itself is the sandboxed restore, proven deterministically
    // by "runs the helper's own restore step inside the sandbox too". Each round starts a sandbox and sweeps twice, which
    // took the old 12 rounds past 30 s on the slower Intel runner (CI x64, runs 49839997489 and 49841968268).
    for (let i = 0; i < 4; i++) cli(fx, ['wt', 'reset', 'issue-7'], { HOME: home })
    flipper.kill('SIGKILL')
    expect(readFileSync(join(raceTarget, 'kept.ts'), 'utf8')).toBe('not yours\n')
    expect(readFileSync(join(wt, 'scripts/github-watch.mjs'), 'utf8')).toBe(HELPER_STUB)
  }, 60_000)

  it('refuses a scratch folder that became a link, and writes nothing through it', async () => {
    const { fx, home, wt, scratch } = await containedFixture()
    const target = join(fx.top, 'link-target')
    mkdirSync(target)
    mkdirSync(join(fx.top, 'scratch'), { recursive: true })
    symlinkSync(target, scratch)
    const r = cli(fx, ['wt', 'test', 'issue-7'], { HOME: home })
    expect(r.code).toBe(5)
    expect(existsSync(join(wt, 'probe-out.json'))).toBe(false)
    expect(existsSync(join(target, 'home'))).toBe(false)
  })
})

// Slice 189: the flake check reads real logs, and the scan loses no item.
describe('real logs, finished runs, rechecks (slice 189, pure)', () => {
  const FIX_DIR = resolve(__dirname, 'fixtures/githubWatch')
  const real = (name: string): string => {
    const text = readFileSync(join(FIX_DIR, name), 'utf8')
    // A captured log: gh prints the colour codes as a caret and a bracket, never as an ESC byte.
    expect(text).toContain('^[[')
    expect(text).not.toContain('\x1b')
    return text
  }

  it('reads the failing test of a real x64 log, whose colour codes are a caret and a bracket', () => {
    expect(parseFailedTests(real('log-x64.txt'))).toEqual([
      {
        file: 'tests/remoteHost.test.ts',
        name: 'remote host (122c, B2.4-B2.8) > a client whose unsent bytes pass 64 MiB gets bye, slow client, and is closed'
      }
    ])
  })

  it('reads the 7 failing tests of a real Windows log, none with a colour code in its name', () => {
    const tests = parseFailedTests(real('log-windows.txt'))
    expect(tests).toHaveLength(7)
    expect(tests.some((t) => t.file === 'tests/connectorsCopyLogin.test.ts')).toBe(true)
    for (const t of tests) expect(t.name.includes('^['), t.name).toBe(false)
  })

  it('finishedRuns keeps success and failure only, newest first, and takes the first limit', () => {
    const rows = [
      { databaseId: 5, conclusion: 'cancelled' },
      { databaseId: 4, conclusion: 'success' },
      { databaseId: 3, conclusion: 'failure' },
      { databaseId: 2, conclusion: 'skipped' },
      { databaseId: 1, conclusion: 'success' }
    ]
    expect(finishedRuns(rows, 2)).toEqual([rows[1], rows[2]])
    expect(finishedRuns(rows, 10).map((r) => r.databaseId)).toEqual([4, 3, 1])
  })

  const check = (workflowName: string, status: string, conclusion: string): GhCheck => ({ __typename: 'CheckRun', workflowName, status, conclusion })

  it('checksReady WAIT x64: only a finished green CI x64 counts', () => {
    expect(checksReady('WAIT x64', [check('CI x64', 'COMPLETED', 'SUCCESS'), check('CI Windows', 'COMPLETED', 'FAILURE')])).toBe(true)
    expect(checksReady('WAIT x64', [check('CI x64', 'COMPLETED', 'FAILURE')])).toBe(false)
    expect(checksReady('WAIT x64', [check('CI x64', 'IN_PROGRESS', '')])).toBe(false)
    expect(checksReady('WAIT x64', [check('CI', 'COMPLETED', 'SUCCESS')])).toBe(false)
    expect(checksReady('WAIT x64', [])).toBe(false)
  })

  it('checksReady WAIT CI: ready when nothing is pending, whatever the conclusions', () => {
    expect(checksReady('WAIT CI', [check('CI', 'COMPLETED', 'SUCCESS'), check('CI x64', 'COMPLETED', 'FAILURE')])).toBe(true)
    expect(checksReady('WAIT CI', [check('CI', 'COMPLETED', 'SUCCESS'), check('CI x64', 'QUEUED', '')])).toBe(false)
    expect(checksReady('WAIT CI', [{ __typename: 'StatusContext', state: 'PENDING' }])).toBe(false)
    expect(checksReady('WAIT CI', [{ __typename: 'StatusContext', state: 'EXPECTED' }])).toBe(false)
    expect(checksReady('WAIT CI', [{ __typename: 'StatusContext', state: 'SUCCESS' }])).toBe(true)
    expect(checksReady('WAIT CI', [])).toBe(false)
  })

  it('recheckNames returns entries without seenUpdatedAt and WAIT entries, and leaves the rest out', () => {
    const s = state({
      items: {
        'pr-30': { verdict: 'FIX' },
        'pr-31': { verdict: 'WAIT CI', seenUpdatedAt: W },
        'issue-8': { verdict: 'STUCK' },
        'flake-0123456789ab': { verdict: 'x' },
        'pr-33': { seenUpdatedAt: W },
        'pr-34': { verdict: 'LAND', seenUpdatedAt: W },
        'pr-35': { verdict: 'WAIT x64' },
        'issue-9': { verdict: 'FIX' }
      }
    })
    const item = (name: string) => ({ name }) as never
    expect(recheckNames(s, [item('issue-9')])).toEqual(['pr-30', 'pr-31', 'pr-35', 'issue-8'])
  })

  it('recheckNames ignores the loop key (P6): a handled follow-up is retried like any item without seenUpdatedAt', () => {
    for (const loop of ['drafted', 'did-not-hold', 'closed']) {
      const without = state({ items: { 'issue-12': { verdict: 'STUCK', loop } } })
      expect(recheckNames(without, []), loop).toEqual(['issue-12'])
      const withSeen = state({ items: { 'issue-12': { verdict: 'STUCK', loop, seenUpdatedAt: W } } })
      expect(recheckNames(withSeen, []), loop).toEqual([])
    }
  })

  describe('selectRechecks', () => {
    const rrow = (number: number, extra: Partial<RecheckRow> = {}): RecheckRow => ({
      ...row(number, 'PunkyGP', '2026-12-14T00:00:00Z'),
      kind: 'pr',
      state: 'OPEN',
      isDraft: false,
      statusCheckRollup: [],
      ...extra
    })
    const self = 'waldo1001'

    it('returns each row by the first matching line of the table', () => {
      const s = state({
        items: {
          'pr-1': { verdict: 'FIX' },
          'pr-2': { verdict: 'WAIT x64', seenUpdatedAt: W },
          'pr-3': { verdict: 'WAIT x64', seenUpdatedAt: W },
          'pr-4': { verdict: 'WAIT CI', seenUpdatedAt: W },
          'pr-5': { verdict: 'WAIT CI', seenUpdatedAt: W },
          'pr-6': { verdict: 'FIX' },
          'pr-7': { verdict: 'FIX' },
          'pr-8': { verdict: 'FIX' },
          'issue-9': { verdict: 'STUCK' }
        }
      })
      const green = [check('CI x64', 'COMPLETED', 'SUCCESS')]
      const red = [check('CI x64', 'COMPLETED', 'FAILURE')]
      const rows: RecheckRow[] = [
        rrow(1),
        rrow(2, { statusCheckRollup: green }),
        rrow(3, { statusCheckRollup: red }),
        rrow(4, { statusCheckRollup: [check('CI', 'COMPLETED', 'SUCCESS')] }),
        rrow(5, { statusCheckRollup: [check('CI', 'IN_PROGRESS', '')] }),
        rrow(6, { state: 'CLOSED' }),
        rrow(7, { author: { login: self } }),
        rrow(8, { isDraft: true }),
        { ...rrow(9), kind: 'issue', statusCheckRollup: undefined }
      ]
      const { items, skipped } = selectRechecks({ rows, state: s, self })
      expect(items.map((i) => [i.name, i.reason])).toEqual([
        ['pr-1', 'retry'],
        ['pr-2', 'checks finished'],
        ['pr-4', 'checks finished'],
        ['issue-9', 'retry']
      ])
      expect(items[0]).toMatchObject({ kind: 'pr', number: 1, title: 't1', url: 'https://x/1', author: 'PunkyGP', updatedAt: '2026-12-14T00:00:00Z', lastVerdict: 'FIX', bump: false })
      expect(skipped).toEqual([
        { name: 'pr-3', why: 'still waiting for its checks' },
        { name: 'pr-5', why: 'still waiting for its checks' },
        { name: 'pr-6', why: 'closed' },
        { name: 'pr-7', why: 'own PR (bypasses the ruleset; dozer-reviewer already ran)' },
        { name: 'pr-8', why: 'draft PR (reviewed when it is marked ready)' }
      ])
    })

    it('returns the bump bot draft', () => {
      const s = state({ items: { 'pr-12': { verdict: 'FIX' } } })
      const { items } = selectRechecks({ rows: [rrow(12, { author: { login: BUMP_BOT }, isDraft: true })], state: s, self })
      expect(items.map((i) => [i.name, i.reason, i.bump])).toEqual([['pr-12', 'retry', true]])
    })
  })

  it('markStuck drops seenUpdatedAt the first time and sets it the second time', () => {
    const s = applyLedger(emptyState(), 'pr-30', { verdict: 'LAND', seenUpdatedAt: W, note: 'n' })
    const first = markStuck(s, 'pr-30', '2026-12-11T00:00:00.000Z')
    expect(first.items['pr-30']).toEqual({ verdict: 'STUCK', note: 'n' })
    const second = markStuck(first, 'pr-30', '2026-12-12T00:00:00.000Z')
    expect(second.items['pr-30']).toEqual({ verdict: 'STUCK', note: 'n', seenUpdatedAt: '2026-12-12T00:00:00.000Z' })
    expect(markStuck(emptyState(), 'issue-4', W).items['issue-4']).toEqual({ verdict: 'STUCK' })
    expect(() => markStuck(emptyState(), 'flake-0123456789ab', W)).toThrow(/only a pr- or issue- item can be stuck/)
  })
})

// Slice 190e (rule 8, P3): the watch's marker and its folder were renamed; both old things are still understood.
describe('the old marker and the old watch folder (slice 190e)', () => {
  it('a comment with the old marker counts as the watch\'s own, and so does one with the new marker', () => {
    expect(MARKER).toBe('<!-- dozer-watch -->')
    expect(OLD_MARKER).toBe('<!-- claunes-watch -->') // old name
    expect(isWatchComment(`text\n${MARKER}`)).toBe(true)
    expect(isWatchComment('text\n<!-- claunes-watch -->')).toBe(true) // old name
    expect(isWatchComment('text without a marker')).toBe(false)
    expect(isWatchComment('')).toBe(false)
  })

  it('.claunes-watch without a checkout is renamed to .dozer-watch by any command', () => { // old name
    const fx = fixture()
    mkdirSync(join(fx.root, '.claunes-watch/items/issue-5'), { recursive: true }) // old name
    writeFileSync(join(fx.root, '.claunes-watch/items/issue-5/evidence.md'), 'kept\n') // old name
    const r = cli(fx, ['wt', 'list'])
    expect(r.code, r.err).toBe(0)
    expect(existsSync(join(fx.root, '.claunes-watch'))).toBe(false) // old name
    expect(readFileSync(join(fx.root, '.dozer-watch/items/issue-5/evidence.md'), 'utf8')).toBe('kept\n')
  })

  // Decision 2199 (P24): the refusal exits 8 (6 stays "stub cap reached"); `wt list` and `wt rm` skip it, so old checkouts can still be removed.
  it('with a checkout under wt/ any other command exits with 8 and moves nothing', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.claunes-watch/wt/issue-5'), { recursive: true }) // old name
    const r = cli(fx, ['ledger', 'get', 'issue-5'])
    expect(r.code).toBe(8)
    expect(r.err).toContain('remove the watch checkouts first')
    expect(existsSync(join(fx.root, '.claunes-watch/wt/issue-5'))).toBe(true) // old name
    expect(existsSync(join(fx.root, '.dozer-watch'))).toBe(false)
  })

  it('wt list shows the old checkouts and moves nothing', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.claunes-watch/wt/issue-5'), { recursive: true }) // old name
    const r = cli(fx, ['wt', 'list'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toBe('issue-5\n')
    expect(existsSync(join(fx.root, '.claunes-watch/wt/issue-5'))).toBe(true) // old name
    expect(existsSync(join(fx.root, '.dozer-watch'))).toBe(false)
  })

  it('wt rm removes an old checkout, and the next command then renames the old folder', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.claunes-watch/wt/issue-5'), { recursive: true }) // old name
    const rm = cli(fx, ['wt', 'rm', 'issue-5'])
    expect(rm.code, rm.err).toBe(0)
    expect(existsSync(join(fx.root, '.claunes-watch/wt/issue-5'))).toBe(false) // old name
    expect(existsSync(join(fx.root, '.dozer-watch'))).toBe(false)
    expect(cli(fx, ['wt', 'list']).code).toBe(0)
    expect(existsSync(join(fx.root, '.claunes-watch'))).toBe(false) // old name
    expect(existsSync(join(fx.root, '.dozer-watch'))).toBe(true)
  })

  it('an empty wt/ folder is no checkout', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.claunes-watch/wt'), { recursive: true }) // old name
    expect(cli(fx, ['wt', 'list']).code).toBe(0)
    expect(existsSync(join(fx.root, '.dozer-watch'))).toBe(true)
  })

  it('when .dozer-watch exists already, the old folder stays where it is', () => {
    const fx = fixture()
    mkdirSync(join(fx.root, '.claunes-watch/wt/issue-5'), { recursive: true }) // old name
    mkdirSync(join(fx.root, '.dozer-watch'), { recursive: true })
    const r = cli(fx, ['wt', 'list'])
    expect(r.code, r.err).toBe(0)
    expect(existsSync(join(fx.root, '.claunes-watch/wt/issue-5'))).toBe(true) // old name
  })
})
