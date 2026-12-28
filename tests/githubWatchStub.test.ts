import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch, tagMainWhereItWas } from './fakes/tagLikeBranch'

// Slice 187a: `stub open`, `ledger forget-seen` and the flake- name, run against a temp git repo with a bare temp origin and a fake gh.
// The repo holds its own copy of scripts/slice-queue.mjs, so `reserve` writes its registry in the temp repo's git dir, never the real one.
// The helper's git steps use /dev/null config paths (macOS and Linux): the CLI tests do not run on Windows.

const REPO = resolve(__dirname, '..')
const SCRIPT = join(REPO, 'scripts/github-watch.mjs')
const RUN = '2026-12-17T10:00:00.000Z'
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmGitTree(d)
})

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t', GIT_CONFIG_NOSYSTEM: '1' }

function g(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
}

// `pr create` copies its --body-file to body.md and prints a URL; a file named `fail-pr` makes it exit 9.
const FAKE_GH = `import { appendFileSync, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
const a = process.argv.slice(2)
const dir = process.env.FAKE
appendFileSync(join(dir, 'calls.log'), a.join(' ') + '\\n')
if (a[0] + ' ' + a[1] === 'pr create') {
  if (existsSync(join(dir, 'fail-pr'))) { process.stderr.write('pr create refused\\n'); process.exit(9) }
  copyFileSync(a[a.indexOf('--body-file') + 1], join(dir, 'body.md'))
  process.stdout.write('https://github.com/waldo1001/x/pull/' + (100 + a[a.indexOf('--head') + 1].length) + '\\n')
} else { process.stderr.write('unexpected gh ' + a.join(' ') + '\\n'); process.exit(9) }
`

function fixture() {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-watch-')))
  dirs.push(top)
  const origin = join(top, 'origin.git')
  const root = join(top, 'repo')
  const fake = join(top, 'fake')
  mkdirSync(fake)
  g(top, 'init', '--quiet', '--bare', '-b', 'main', origin)
  g(top, 'init', '--quiet', '-b', 'main', root)
  mkdirSync(join(root, 'scripts/lib'), { recursive: true })
  mkdirSync(join(root, 'docs/slices'), { recursive: true })
  copyFileSync(join(REPO, 'scripts/slice-queue.mjs'), join(root, 'scripts/slice-queue.mjs'))
  copyFileSync(join(REPO, 'scripts/lib/sliceQueue.mjs'), join(root, 'scripts/lib/sliceQueue.mjs'))
  writeFileSync(join(root, 'docs/slices/10-seed.md'), '# Slice 10: seed\n')
  g(root, 'add', '.')
  g(root, 'commit', '--quiet', '-m', 'base')
  g(root, 'remote', 'add', 'origin', origin)
  g(root, 'push', '--quiet', 'origin', 'main')
  g(root, 'fetch', '--quiet', 'origin')
  writeFileSync(join(fake, 'gh.mjs'), FAKE_GH)
  return { top, origin, root, fake }
}
type Fx = ReturnType<typeof fixture>

function cli(fx: Fx, args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ELECTRON_RUN_AS_NODE: '1', DOZER_WATCH_ROOT: fx.root, DOZER_WATCH_GH: join(fx.fake, 'gh.mjs'), DOZER_WATCH_SCRATCH: join(fx.top, 'scratch'), FAKE: fx.fake }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

function writeStub(fx: Fx, item: string, text = `# Slice NN: Fix the ${item} problem\n\nBody of ${item}.\n`) {
  mkdirSync(join(fx.root, '.dozer-watch/items', item), { recursive: true })
  writeFileSync(join(fx.root, '.dozer-watch/items', item, 'stub.md'), text)
}

const open = (fx: Fx, item: string, run = RUN) => cli(fx, ['stub', 'open', item, '--run', run, '--source', `https://github.com/waldo1001/x/issues/${item.split('-')[1]}`])
const registry = (fx: Fx) => {
  const dir = join(fx.root, '.git/claunes-slice-numbers') // old name: the registry folder keeps its name
  return existsSync(dir) ? readdirSync(dir).sort() : []
}
const branches = (fx: Fx) => g(fx.origin, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/docs/').split('\n').filter(Boolean)
const calls = (fx: Fx) => (existsSync(join(fx.fake, 'calls.log')) ? readFileSync(join(fx.fake, 'calls.log'), 'utf8') : '')
const ledger = (fx: Fx, name: string) => JSON.parse(cli(fx, ['ledger', 'get', name]).out)

describe.skipIf(process.platform === 'win32')('github-watch stub open (slice 187a)', () => {
  it('opens a stub branch with one new file and one PR, records the ledger, and leaves no worktree', () => {
    const fx = fixture()
    writeStub(fx, 'issue-7')
    const r = open(fx, 'issue-7')
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.slice).toBe('11')
    expect(out.pr).toMatch(/^https:\/\/github\.com\/waldo1001\/x\/pull\/\d+$/)
    expect(branches(fx)).toEqual(['docs/slice-stub-issue-7'])
    expect(g(fx.origin, 'diff', '--name-only', 'main', 'docs/slice-stub-issue-7').trim()).toBe('docs/slices/11-fix-the-issue-7-problem.md')
    const file = g(fx.origin, 'show', 'docs/slice-stub-issue-7:docs/slices/11-fix-the-issue-7-problem.md')
    expect(file.split('\n')[0]).toBe('# Slice 11: Fix the issue-7 problem')
    expect(file).toContain('Body of issue-7.')
    expect(g(fx.origin, 'log', '-1', '--format=%s', 'docs/slice-stub-issue-7').trim()).toBe('Slice 11 spec stub from issue-7 (not approved)')
    const pr = calls(fx).trim().split('\n')
    expect(pr).toHaveLength(1)
    expect(pr[0]).toMatch(
      /^pr create --base main --head docs\/slice-stub-issue-7 --title Slice 11 spec stub from issue-7 \(not approved\) --body-file \S+$/
    )
    expect(readFileSync(join(fx.fake, 'body.md'), 'utf8')).toBe(
      'Spec stub opened by the GitHub watch from https://github.com/waldo1001/x/issues/7. Not approved.\n\n' +
        'waldo grills it with `dozer-spec` before it is approved; until then the dev-loop does not take it (the stub has no frontmatter).\n\n' +
        '🤖 Generated with [Claude Code](https://claude.com/claude-code)\n'
    )
    expect(ledger(fx, 'issue-7')).toEqual({ slice: '11', note: out.pr })
    expect(existsSync(join(fx.root, '.dozer-watch/wt/open-issue-7'))).toBe(false)
    expect(g(fx.root, 'branch', '--list', 'docs/slice-stub-issue-7').trim()).toBe('')
    expect(g(fx.root, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
    expect(JSON.parse(readFileSync(join(fx.root, '.dozer-watch/state.json'), 'utf8')).stubRuns).toEqual({ [RUN]: 1 })
  })

  it('answers already for an item that has a slice, and writes nothing', () => {
    const fx = fixture()
    writeStub(fx, 'issue-7')
    expect(open(fx, 'issue-7').code).toBe(0)
    const stateBefore = readFileSync(join(fx.root, '.dozer-watch/state.json'), 'utf8')
    const originBefore = g(fx.origin, 'for-each-ref')
    const again = open(fx, 'issue-7')
    expect(again.code, again.err).toBe(0)
    expect(JSON.parse(again.out)).toEqual({ slice: '11', already: true })
    expect(calls(fx).match(/pr create/g)).toHaveLength(1)
    expect(g(fx.origin, 'for-each-ref')).toBe(originBefore)
    expect(readFileSync(join(fx.root, '.dozer-watch/state.json'), 'utf8')).toBe(stateBefore)
    expect(registry(fx)).toEqual(['11'])
  })

  it('stops at 3 stubs per run with exit 6 and writes nothing for the fourth', () => {
    const fx = fixture()
    for (const item of ['issue-1', 'issue-2', 'pr-3', 'issue-4']) writeStub(fx, item)
    for (const item of ['issue-1', 'issue-2', 'pr-3']) expect(open(fx, item).code, item).toBe(0)
    const fourth = open(fx, 'issue-4')
    expect(fourth.code).toBe(6)
    expect(fourth.err).toContain('cap of 3 stubs for this run reached')
    expect(branches(fx)).toHaveLength(3)
    expect(registry(fx)).toEqual(['11', '12', '13'])
    expect(calls(fx).match(/pr create/g)).toHaveLength(3)
    expect(ledger(fx, 'issue-4')).toBeNull()
    // Another run has its own count.
    expect(open(fx, 'issue-4', '2026-12-18T10:00:00.000Z').code).toBe(0)
    expect(registry(fx)).toEqual(['11', '12', '13', '14'])
  })

  it('exits 7 when the stub branch is already on origin, reserving nothing', () => {
    const fx = fixture()
    writeStub(fx, 'issue-7')
    g(fx.root, 'push', '--quiet', 'origin', 'main:refs/heads/docs/slice-stub-issue-7')
    const r = open(fx, 'issue-7')
    expect(r.code).toBe(7)
    expect(r.err).toContain('branch docs/slice-stub-issue-7 exists on origin')
    expect(registry(fx)).toEqual([])
    expect(calls(fx)).toBe('')
    expect(ledger(fx, 'issue-7')).toBeNull()
  })

  it('refuses a stub with frontmatter, a missing stub, a bad first line, a bad source and a stub- name, reserving nothing', () => {
    const fx = fixture()
    writeStub(fx, 'issue-7', '---\nslice: 1\n---\n# Slice NN: x\n')
    const fm = open(fx, 'issue-7')
    expect(fm.code).toBe(1)
    expect(fm.err).toContain('stub has frontmatter; the spec session adds it')
    expect(open(fx, 'issue-8').code).toBe(1)
    writeStub(fx, 'issue-9', 'No title line\n')
    expect(open(fx, 'issue-9').code).toBe(1)
    writeStub(fx, 'issue-10')
    expect(cli(fx, ['stub', 'open', 'issue-10', '--run', RUN, '--source', 'http://x']).code).toBe(1)
    expect(cli(fx, ['stub', 'open', 'issue-10', '--run', RUN]).code).toBe(1)
    expect(open(fx, 'stub-3').code).toBe(1)
    expect(open(fx, '../x').code).toBe(1)
    expect(registry(fx)).toEqual([])
    expect(calls(fx)).toBe('')
    expect(branches(fx)).toEqual([])
  })

  it('refuses a --run that is not a date (__proto__ cannot dodge the cap) and writes nothing', () => {
    const fx = fixture()
    writeStub(fx, 'issue-7')
    for (const run of ['__proto__', 'constructor', 'nope']) {
      const r = open(fx, 'issue-7', run)
      expect(r.code, run).toBe(1)
      expect(r.err, run).toContain('--run is not a date')
    }
    expect(registry(fx)).toEqual([])
    expect(calls(fx)).toBe('')
    expect(branches(fx)).toEqual([])
    expect(existsSync(join(fx.root, '.dozer-watch/state.json'))).toBe(false)
  })

  it('cleans up when pr create fails: no open- folder, the number stays used, no slice in the ledger', () => {
    const fx = fixture()
    writeStub(fx, 'issue-7')
    writeFileSync(join(fx.fake, 'fail-pr'), '')
    const r = open(fx, 'issue-7')
    expect(r.code).toBe(1)
    expect(r.err).toContain('pr create refused')
    expect(readdirSync(join(fx.root, '.dozer-watch/wt')).filter((n) => n.startsWith('open-'))).toEqual([])
    expect(g(fx.root, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
    expect(registry(fx)).toEqual(['11'])
    expect(ledger(fx, 'issue-7') ?? {}).not.toHaveProperty('slice')
  })

  it('forgets only seenUpdatedAt of a ledger item', () => {
    const fx = fixture()
    expect(cli(fx, ['ledger', 'set', 'pr-30', '--verdict', 'FIX', '--seen', '2026-12-16T00:00:00Z', '--note', 'n']).code).toBe(0)
    const r = cli(fx, ['ledger', 'forget-seen', 'pr-30'])
    expect(r.code, r.err).toBe(0)
    expect(JSON.parse(r.out)).toEqual({ verdict: 'FIX', note: 'n' })
    expect(ledger(fx, 'pr-30')).toEqual({ verdict: 'FIX', note: 'n' })
    expect(cli(fx, ['ledger', 'forget-seen', '../x']).code).toBe(1)
  })

  it('keeps a flake- name a ledger name only, not a checkout name', () => {
    const fx = fixture()
    for (const sub of ['add', 'test', 'typecheck', 'reset', 'rm']) {
      const r = cli(fx, ['wt', sub, 'flake-0123456789ab'])
      expect(r.code, sub).toBe(1)
      expect(r.err, sub).toContain('not a checkout name')
    }
    expect(cli(fx, ['ledger', 'set', 'flake-0123456789ab', '--slice', '12']).code).toBe(0)
    expect(ledger(fx, 'flake-0123456789ab')).toEqual({ slice: '12' })
  })

  it('opens a stub for a flake- item', () => {
    const fx = fixture()
    writeStub(fx, 'flake-0123456789ab', '# Slice NN: Flaky test tests/a.test.ts > d > t\nTest file: tests/a.test.ts\n')
    const r = cli(fx, ['stub', 'open', 'flake-0123456789ab', '--run', RUN, '--source', 'https://github.com/waldo1001/x/actions/runs/1'])
    expect(r.code, r.err).toBe(0)
    expect(branches(fx)).toEqual(['docs/slice-stub-flake-0123456789ab'])
  })

  // Slice 208a (P12): a flake stub names its test file; a part that is not done and owns it means no stub.
  const FLAKE = 'flake-0123456789ab'
  const flakeStub = (file = 'tests/a.test.ts') => `# Slice NN: Flaky test ${file} > d > t\nTest file: ${file}\n\nBody.\n`
  const openFlake = (fx: Fx) => cli(fx, ['stub', 'open', FLAKE, '--run', RUN, '--source', 'https://github.com/waldo1001/x/actions/runs/1'])
  const ownerOnMain = (fx: Fx, state: string, owns = 'tests/a.test.ts') => {
    writeFileSync(
      join(fx.root, 'docs/slices/301-x.md'),
      `---\nslice: 301\ntitle: X\nparts: 301\ndepends:\nnotWith:\nowns.301: ${owns}\n---\n\n# Slice 301: X\n`
    )
    writeFileSync(join(fx.root, 'docs/slices/STATUS.md'), `# Slice status\n\n| Slice | State | Notes |\n|---|---|---|\n| 301 X | ${state} | n |\n`)
    g(fx.root, 'add', '.')
    g(fx.root, 'commit', '--quiet', '-m', 'owner')
    g(fx.root, 'push', '--quiet', 'origin', 'main')
  }

  it('opens no stub for a flake in a file that a part not done owns: exit 14, nothing reserved, no branch, no ledger', () => {
    const fx = fixture()
    ownerOnMain(fx, 'todo')
    writeStub(fx, FLAKE, flakeStub())
    const before = registry(fx)
    const r = openFlake(fx)
    expect(r.code, r.err).toBe(14)
    expect(JSON.parse(r.out)).toEqual({ covered: '301', state: 'todo' })
    expect(r.err).toContain('github-watch: tests/a.test.ts is owned by slice 301 (todo): no stub')
    expect(branches(fx)).toEqual([])
    expect(registry(fx)).toEqual(before)
    expect(ledger(fx, FLAKE)).toBeNull()
    expect(calls(fx)).toBe('')
  })

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  it('reads the slices of the branch main, not of a tag named origin/main, for the part that owns a flake', () => {
    const fx = fixture()
    const old = g(fx.root, 'rev-parse', 'HEAD').trim()
    ownerOnMain(fx, 'todo')
    tagLikeBranch(fx.root, 'origin/main', old)
    writeStub(fx, FLAKE, flakeStub())
    const r = openFlake(fx)
    expect(r.code, r.err).toBe(14)
    expect(JSON.parse(r.out)).toEqual({ covered: '301', state: 'todo' })
  })

  it('makes the stub branch on the branch main, not on a tag named origin/main', () => {
    const fx = fixture()
    const old = g(fx.root, 'rev-parse', 'HEAD').trim()
    ownerOnMain(fx, 'done (abc1234)')
    tagLikeBranch(fx.root, 'origin/main', old)
    writeStub(fx, 'issue-7')
    const r = open(fx, 'issue-7')
    expect(r.code, r.err).toBe(0)
    expect(g(fx.origin, 'rev-parse', 'docs/slice-stub-issue-7^').trim()).toBe(g(fx.origin, 'rev-parse', 'refs/heads/main').trim())
  })

  // The source of a fetch is a short name too: `git fetch origin main` takes a tag `main` of origin and leaves the branch main as it was.
  it('fetches the branch main, not a tag named main, before it reads which part owns a flake', () => {
    const fx = fixture()
    const old = g(fx.root, 'rev-parse', 'HEAD').trim()
    ownerOnMain(fx, 'todo')
    tagMainWhereItWas(fx.root, old)
    writeStub(fx, FLAKE, flakeStub())
    const r = openFlake(fx)
    expect(r.code, r.err).toBe(14)
    expect(JSON.parse(r.out)).toEqual({ covered: '301', state: 'todo' })
  })

  it('fetches the branch main, not a tag named main, before it makes the stub branch', () => {
    const fx = fixture()
    const old = g(fx.root, 'rev-parse', 'HEAD').trim()
    ownerOnMain(fx, 'done (abc1234)')
    tagMainWhereItWas(fx.root, old)
    writeStub(fx, 'issue-7')
    const r = open(fx, 'issue-7')
    expect(r.code, r.err).toBe(0)
    expect(g(fx.origin, 'rev-parse', 'docs/slice-stub-issue-7^').trim()).toBe(g(fx.origin, 'rev-parse', 'refs/heads/main').trim())
  })

  it('opens the stub when the owning part is done, and when another file is owned', () => {
    const fx = fixture()
    ownerOnMain(fx, 'done (abc1234)')
    writeStub(fx, FLAKE, flakeStub())
    const r = openFlake(fx)
    expect(r.code, r.err).toBe(0)
    expect(branches(fx)).toEqual([`docs/slice-stub-${FLAKE}`])
    const fy = fixture()
    ownerOnMain(fy, 'todo', 'tests/other.test.ts')
    writeStub(fy, FLAKE, flakeStub())
    expect(openFlake(fy).code).toBe(0)
  })

  it('refuses a flake stub without the Test file line, reserving nothing', () => {
    const fx = fixture()
    writeStub(fx, FLAKE, '# Slice NN: Flaky test tests/a.test.ts > d > t\n\nBody.\n')
    const before = registry(fx)
    const r = openFlake(fx)
    expect(r.code).toBe(1)
    expect(r.err).toContain('a flake stub needs a line "Test file: tests/<file>"')
    expect(registry(fx)).toEqual(before)
    expect(branches(fx)).toEqual([])
  })
})
