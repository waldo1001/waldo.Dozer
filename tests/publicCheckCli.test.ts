import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'

// Slice 196: scripts/public-check.mjs on a temp git repo with an origin, the fake gh of tests/fakes/fakeGhPublic.mjs, no GitHub.
// Skipped on Windows: the fake gh is a script with a shebang that the script runs as the gh binary.
const SCRIPT = resolve(__dirname, '../scripts/public-check.mjs')
const FAKE_GH = resolve(__dirname, 'fakes/fakeGhPublic.mjs')
const REPO = 'o/r'
const TOKEN = 'ghp_' + 'A'.repeat(36)

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
beforeAll(() => {
  if (process.platform !== 'win32') chmodSync(FAKE_GH, 0o755)
})

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_SYSTEM: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_AUTHOR_NAME: 'Tester',
  GIT_AUTHOR_EMAIL: 'tester@users.noreply.github.com',
  GIT_COMMITTER_NAME: 'Tester',
  GIT_COMMITTER_EMAIL: 'tester@users.noreply.github.com'
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

interface World {
  repo: string
  outDir: string
  out: string
  gh: string
  ghLog: string
}

function world(): World {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-public-check-')))
  dirs.push(base)
  const origin = join(base, 'origin.git')
  const repo = join(base, 'repo')
  mkdirSync(origin)
  mkdirSync(repo)
  git(origin, 'init', '--bare', '-b', 'main')
  git(repo, 'init', '-b', 'main')
  git(repo, 'remote', 'add', 'origin', origin)
  writeFileSync(join(repo, 'README.txt'), 'hello\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'first')
  git(repo, 'push', 'origin', 'main')
  const outDir = join(base, 'out')
  mkdirSync(outDir)
  return { repo, outDir, out: join(outDir, 'report.md'), gh: FAKE_GH, ghLog: join(base, 'gh.log') }
}

function run(w: World, args: string[], env: Record<string, string> = {}) {
  // ELECTRON_RUN_AS_NODE: the test runner is Electron's Node; the script needs plain Node semantics only.
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: w.repo,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DOZER_PUBLIC_CHECK_GH: w.gh, FAKE_GH_LOG: w.ghLog, ...env }
  })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

const scan = (w: World, extra: string[] = [], env: Record<string, string> = {}) =>
  run(w, ['--out', w.out, '--repo', REPO, ...extra], env)
const report = (w: World) => readFileSync(w.out, 'utf8')
function section(text: string, name: string): string {
  const m = new RegExp(`^## ${name}(?: \\(\\d+\\))?\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(text)
  if (!m) throw new Error(`no section ${name} in:\n${text}`)
  return m[1] ?? ''
}
const api = (table: Record<string, unknown>) => ({ FAKE_GH_API: JSON.stringify({ ...table }) })
function termFile(w: World, ...terms: string[]): string {
  const f = join(w.outDir, 'terms.txt')
  writeFileSync(f, `# private words\n${terms.join('\n')}\n`)
  return f
}

describe.skipIf(process.platform === 'win32')('public-check: arguments and refusals', () => {
  it('refuses an --out inside the repository: exit 4, no file', () => {
    const w = world()
    const r = run(w, ['--out', join(w.repo, 'report.md'), '--repo', REPO])
    expect(r.code).toBe(4)
    expect(r.err).toContain('public-check: --out must be outside the repository')
    expect(existsSync(join(w.repo, 'report.md'))).toBe(false)
  })

  it('refuses an --out that reaches the repository through a symlinked folder', () => {
    const w = world()
    const link = join(w.outDir, 'link')
    symlinkSync(w.repo, link)
    const r = run(w, ['--out', join(link, 'report.md'), '--repo', REPO])
    expect(r.code).toBe(4)
    expect(existsSync(join(w.repo, 'report.md'))).toBe(false)
  })

  it('refuses an --out that is a dangling symlink into the repository: exit 4, nothing written there', () => {
    const w = world()
    const link = join(w.outDir, 'out.md')
    symlinkSync(join(w.repo, 'leak.md'), link)
    const r = run(w, ['--out', link, '--repo', REPO])
    expect(r.code).toBe(4)
    expect(r.err).toContain('public-check: --out must be outside the repository')
    expect(existsSync(join(w.repo, 'leak.md'))).toBe(false)
  })

  it('follows a chain of symlinks to the repository, and writes through one that leaves it', () => {
    const w = world()
    const hop = join(w.outDir, 'hop.md')
    symlinkSync(join(w.repo, 'deep', 'leak.md'), hop)
    const chain = join(w.outDir, 'chain.md')
    symlinkSync(hop, chain)
    expect(run(w, ['--out', chain, '--repo', REPO]).code).toBe(4)
    const real = join(w.outDir, 'real.md')
    const fine = join(w.outDir, 'fine.md')
    symlinkSync(real, fine)
    expect(run(w, ['--out', fine, '--repo', REPO]).code).toBe(0)
    expect(existsSync(real)).toBe(true)
  })

  it('exits 2 with the usage when --out is missing', () => {
    const r = run(world(), ['--repo', REPO])
    expect(r.code).toBe(2)
    expect(r.err.startsWith('public-check: usage:')).toBe(true)
  })

  it('exits 2 for an unknown flag', () => {
    const w = world()
    const r = run(w, ['--out', w.out, '--nope'])
    expect(r.code).toBe(2)
    expect(r.err.startsWith('public-check: usage:')).toBe(true)
  })

  it('exits 2 when the term file cannot be read', () => {
    const w = world()
    const r = scan(w, ['--terms', join(w.outDir, 'missing.txt')])
    expect(r.code).toBe(2)
    expect(r.err).toContain('public-check: cannot read the term file')
  })

  it('exits 3 when gh is not logged in', () => {
    const w = world()
    const r = scan(w, [], { FAKE_GH_AUTH_FAIL: '1' })
    expect(r.code).toBe(3)
    expect(r.err).toContain('public-check: gh is not installed or not logged in')
    expect(existsSync(w.out)).toBe(false)
  })

  it('exits 3 when gh is missing', () => {
    const w = world()
    const r = scan({ ...w, gh: join(w.outDir, 'no-such-gh') })
    expect(r.code).toBe(3)
    expect(r.err).toContain('public-check: gh is not installed or not logged in')
  })
})

describe.skipIf(process.platform === 'win32')('public-check: what it reads', () => {
  it('reports a deleted file held by the history, masked, and never the term text', () => {
    const w = world()
    writeFileSync(join(w.repo, 'notes.txt'), 'customer Acmecorp is secret\n')
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'add notes')
    git(w.repo, 'rm', 'notes.txt')
    git(w.repo, 'commit', '-m', 'remove notes')
    git(w.repo, 'push', 'origin', 'main')
    const terms = termFile(w, 'Acmecorp')
    const r = scan(w, ['--terms', terms])
    expect(r.code).toBe(1)
    const text = report(w)
    expect(section(text, 'History')).toMatch(/term #1.*Acm\*\*\*.*1 commit/)
    expect(section(text, 'Files')).not.toContain('term #1')
    expect(text).not.toContain('Acmecorp')
    expect(text).not.toContain(terms)
  })

  it('reports a finding in a tracked file with its path and line', () => {
    const w = world()
    writeFileSync(join(w.repo, 'a.txt'), 'x\n/Users/alice/src\n')
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'file')
    git(w.repo, 'push', 'origin', 'main')
    const r = scan(w)
    expect(r.code).toBe(1)
    expect(section(report(w), 'Files')).toContain('a.txt:2')
    expect(report(w)).not.toContain('/Users/alice')
  })

  it('skips a binary tracked file', () => {
    const w = world()
    writeFileSync(join(w.repo, 'b.bin'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from('/Users/alice/x')]))
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'bin')
    git(w.repo, 'push', 'origin', 'main')
    const r = scan(w)
    expect(r.code).toBe(0)
    expect(report(w)).not.toContain('b.bin')
  })

  it('does not report a commit that is only on a local branch', () => {
    const w = world()
    git(w.repo, 'checkout', '-b', 'local-only')
    writeFileSync(join(w.repo, 'secret.txt'), `${TOKEN}\n`)
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'local token')
    git(w.repo, 'checkout', 'main')
    const r = scan(w)
    expect(r.code).toBe(0)
    expect(report(w)).not.toContain('github-token')
  })

  it('reads a tag that origin holds', () => {
    const w = world()
    git(w.repo, 'checkout', '-b', 'topic')
    writeFileSync(join(w.repo, 'secret.txt'), `${TOKEN}\n`)
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'tagged token')
    git(w.repo, 'tag', 'v9')
    git(w.repo, 'push', 'origin', 'v9')
    git(w.repo, 'checkout', 'main')
    git(w.repo, 'branch', '-D', 'topic')
    const r = scan(w)
    expect(r.code).toBe(1)
    expect(section(report(w), 'History')).toContain('github-token')
  })

  it('reports a finding in a commit message', () => {
    const w = world()
    git(w.repo, 'commit', '--allow-empty', '-m', 'see /Users/alice/notes')
    git(w.repo, 'push', 'origin', 'main')
    scan(w)
    expect(section(report(w), 'History')).toContain('home-path')
  })

  it('reads a later line of a commit message and an added line that starts with ++', () => {
    const w = world()
    writeFileSync(join(w.repo, 'c.txt'), '++ /Users/bob/x\n')
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'subject', '-m', 'body line\nsee 192.168.4.4 here')
    git(w.repo, 'push', 'origin', 'main')
    scan(w)
    const h = section(report(w), 'History')
    expect(h).toContain('private-ip')
    expect(h).toContain('home-path')
  })

  it('lists the distinct commit authors, masked, whether or not they match', () => {
    const w = world()
    const r = scan(w)
    expect(r.code).toBe(0)
    const authors = section(report(w), 'Commit authors')
    expect(authors).toContain('tes***')
    expect(authors).not.toContain('tester@')
  })

  it('lists a GitHub comment with an address by its url', () => {
    const w = world()
    const url = 'https://github.com/o/r/pull/7#issuecomment-1'
    const r = scan(w, [], api({ 'repos/o/r/issues/comments': [{ html_url: url, body: 'mail me@private.example' }] }))
    expect(r.code).toBe(1)
    expect(section(report(w), 'GitHub text')).toContain(url)
    expect(report(w)).not.toContain('me@private.example')
  })

  it('reads issues, review comments, reviews of every PR and releases', () => {
    const w = world()
    const mail = 'me@private.example'
    scan(
      w,
      [],
      api({
        'repos/o/r/issues': [
          { html_url: 'https://github.com/o/r/issues/1', title: 'issue', body: mail },
          { html_url: 'https://github.com/o/r/pull/7', number: 7, pull_request: {}, title: 'pr', body: null }
        ],
        'repos/o/r/pulls/comments': [{ html_url: 'https://github.com/o/r/pull/7#c2', body: mail }],
        'repos/o/r/pulls/7/reviews': [{ html_url: 'https://github.com/o/r/pull/7#r3', body: mail }],
        'repos/o/r/releases': [{ html_url: 'https://github.com/o/r/releases/tag/v1', name: mail, body: '' }]
      })
    )
    const text = section(report(w), 'GitHub text')
    for (const u of ['issues/1', 'pull/7#c2', 'pull/7#r3', 'releases/tag/v1']) expect(text).toContain(u)
  })

  it('accepts several JSON pages that gh --paginate prints one after the other', () => {
    const w = world()
    const url = 'https://github.com/o/r/issues/2'
    const pages = `${JSON.stringify([{ html_url: 'x', body: 'clean' }])}\n${JSON.stringify([{ html_url: url, body: 'me@private.example' }])}`
    const r = scan(w, [], api({ 'repos/o/r/issues': pages }))
    expect(r.code).toBe(1)
    expect(section(report(w), 'GitHub text')).toContain(url)
  })
})

describe.skipIf(process.platform === 'win32')('public-check: CI logs', () => {
  const runs = { 'repos/o/r/actions/runs': { workflow_runs: [{ id: 11, name: 'CI', created_at: '2026-01-02T03:04:05Z' }, { id: 12, name: 'Release', created_at: '2026-01-03T00:00:00Z' }] } }

  it('lists only the run with a finding and one gh run delete line for it', () => {
    const w = world()
    const r = scan(w, [], {
      ...api(runs),
      FAKE_GH_RUNLOGS: JSON.stringify({ 11: 'build\n/Users/alice/work\n', 12: 'all fine\n' })
    })
    expect(r.code).toBe(1)
    const text = report(w)
    const ci = section(text, 'CI logs')
    expect(ci).toContain('11')
    expect(ci).toContain('CI')
    expect(ci).not.toMatch(/\b12\b/)
    const del = section(text, 'Runs to delete')
    expect(del.trim()).toBe('```sh\ngh run delete 11 -R o/r\n```')
  })

  it('counts a run whose log is gone and does not change the exit code', () => {
    const w = world()
    const r = scan(w, [], { ...api(runs), FAKE_GH_RUNFAIL: JSON.stringify({ 11: 'log not found', 12: 'HTTP 410: Gone' }) })
    expect(r.code).toBe(0)
    expect(report(w)).toMatch(/^## Log gone \(2\)$/m)
    expect(section(report(w), 'Runs not read')).not.toMatch(/\b1[12]\b/)
  })

  it('lists a run that failed another way under Runs not read and goes on', () => {
    const w = world()
    const r = scan(w, [], {
      ...api(runs),
      FAKE_GH_RUNFAIL: JSON.stringify({ 11: 'HTTP 500: boom' }),
      FAKE_GH_RUNLOGS: JSON.stringify({ 12: '/Users/alice/x' })
    })
    expect(r.code).toBe(1)
    expect(section(report(w), 'Runs not read')).toContain('11')
    expect(section(report(w), 'Runs not read')).toContain('HTTP 500: boom')
    expect(section(report(w), 'CI logs')).toContain('12')
  })

  it('reads no log with --skip-ci-logs', () => {
    const w = world()
    scan(w, ['--skip-ci-logs'], { ...api(runs), FAKE_GH_RUNLOGS: JSON.stringify({ 11: '/Users/alice/x' }) })
    expect(readFileSync(w.ghLog, 'utf8')).not.toContain('run view')
    expect(readFileSync(w.ghLog, 'utf8')).not.toContain('actions/runs')
  })
})

describe.skipIf(process.platform === 'win32')('public-check: exit codes and read-only', () => {
  it('exits 0 with the sections in their order when nothing is found', () => {
    const w = world()
    const r = scan(w)
    expect(r.code).toBe(0)
    const heads = [...report(w).matchAll(/^#{1,2} (.*)$/gm)].map((m) => (m[1] ?? '').replace(/ \(\d+\)$/, ''))
    expect(heads[0]).toMatch(/^Public check o\/r \d{4}-\d{2}-\d{2}/)
    expect(heads.slice(1)).toEqual(['Summary', 'Files', 'History', 'Commit authors', 'GitHub text', 'CI logs', 'Runs to delete', 'Runs not read', 'Log gone'])
  })

  it('exits 1 with one finding and overwrites an existing report', () => {
    const w = world()
    writeFileSync(w.out, 'old report\n')
    const r = scan(w, [], api({ 'repos/o/r/issues/comments': [{ html_url: 'u', body: '10.0.0.5' }] }))
    expect(r.code).toBe(1)
    expect(report(w)).not.toContain('old report')
  })

  it('runs only reads and leaves the repository unchanged', () => {
    const w = world()
    writeFileSync(join(w.repo, 'a.txt'), '/Users/alice/x\n')
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'file')
    git(w.repo, 'push', 'origin', 'main')
    const before = git(w.repo, 'status', '--porcelain')
    const heads = git(w.repo, 'for-each-ref')
    scan(w, [], {
      ...api({
        'repos/o/r/issues': [{ html_url: 'u', number: 3, pull_request: {}, title: 't', body: 'b' }],
        'repos/o/r/actions/runs': { workflow_runs: [{ id: 5, name: 'CI', created_at: '2026-01-01T00:00:00Z' }] }
      })
    })
    expect(git(w.repo, 'status', '--porcelain')).toBe(before)
    expect(git(w.repo, 'for-each-ref')).toBe(heads)
    const lines = readFileSync(w.ghLog, 'utf8').trim().split('\n')
    expect(lines.length).toBeGreaterThan(3)
    for (const l of lines) {
      const ok = l === 'auth status' || /^api \S+/.test(l) || /^run view \d+ .*--log$/.test(l)
      expect(ok, l).toBe(true)
      expect(l).not.toMatch(/(^| )(-X|--method|-f|-F)( |$)/)
    }
    expect(lines).toContain('run view 5 -R o/r --log')
    expect(lines.some((l) => l.startsWith('api repos/o/r/pulls/3/reviews'))).toBe(true)
  })

  it('never writes the term file path into the report', () => {
    const w = world()
    const terms = termFile(w, 'zzz-nothing')
    scan(w, ['--terms', terms])
    expect(report(w)).not.toContain(terms)
    expect(report(w)).not.toContain('zzz-nothing')
  })
})

describe.skipIf(process.platform === 'win32')('public-check: an incomplete scan is never clean', () => {
  it('marks the history as not read when origin has no refs, and exits 1', () => {
    const w = world()
    git(w.repo, 'remote', 'rename', 'origin', 'upstream')
    const r = scan(w)
    expect(r.code).toBe(1)
    expect(r.err).toContain('INCOMPLETE, not read: history')
    expect(section(report(w), 'Summary')).toMatch(/INCOMPLETE, not read: history \(.+\)/)
  })

  // A git that fails on one subcommand: a shim first on PATH that passes everything else to the real git.
  function failingGit(w: World, sub: string): Record<string, string> {
    const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim()
    const dir = join(w.outDir, 'shim')
    mkdirSync(dir)
    const shim = join(dir, 'git')
    writeFileSync(shim, `#!/bin/sh\nif [ "$1" = "${sub}" ]; then echo "fatal: boom ${sub}" >&2; exit 128; fi\nexec "${real}" "$@"\n`)
    chmodSync(shim, 0o755)
    return { PATH: `${dir}:${process.env.PATH ?? ''}` }
  }

  it.each([
    ['log', 'history'],
    ['ls-files', 'files'],
    ['cat-file', 'files'],
    ['rev-list', 'history']
  ])('marks %s that fails as %s not read, and exits 1', (sub, what) => {
    const w = world()
    const r = scan(w, [], failingGit(w, sub))
    expect(r.code).toBe(1)
    expect(r.err).toContain(`INCOMPLETE, not read: ${what}`)
    expect(section(report(w), 'Summary')).toMatch(new RegExp(`INCOMPLETE, not read: ${what} \\(.*boom ${sub}`))
  })

  it('exits 1 when every gh api call answers HTTP 502', () => {
    const w = world()
    const r = scan(w, [], { FAKE_GH_API_FAIL: '1' })
    expect(r.code).toBe(1)
    expect(section(report(w), 'Summary')).toContain('INCOMPLETE, not read: repos/o/r/issues')
  })

  it('exits 1 when one run could not be read and nothing else was found', () => {
    const w = world()
    const runs = { 'repos/o/r/actions/runs': { workflow_runs: [{ id: 11, name: 'CI', created_at: '2026-01-02T03:04:05Z' }] } }
    const r = scan(w, [], { ...api(runs), FAKE_GH_RUNFAIL: JSON.stringify({ 11: 'HTTP 500: boom' }) })
    expect(r.code).toBe(1)
    expect(section(report(w), 'Runs not read')).toContain('11')
  })
})

describe.skipIf(process.platform === 'win32')('public-check: everything public on GitHub', () => {
  it('reads commit comments', () => {
    const w = world()
    const url = 'https://github.com/o/r/commit/abc#commitcomment-1'
    const r = scan(w, [], api({ 'repos/o/r/comments': [{ html_url: url, body: 'call me@private.example' }] }))
    expect(r.code).toBe(1)
    expect(section(report(w), 'GitHub text')).toContain(url)
  })

  it('reads the logs of earlier attempts of a run, counted under the same run', () => {
    const w = world()
    const runs = { 'repos/o/r/actions/runs': { workflow_runs: [{ id: 11, name: 'CI', run_attempt: 3, created_at: '2026-01-02T03:04:05Z' }] } }
    const r = scan(w, [], {
      ...api(runs),
      FAKE_GH_RUNLOGS: JSON.stringify({ 11: 'clean', '11@1': '/Users/alice/a', '11@2': 'clean' })
    })
    expect(r.code).toBe(1)
    const lines = readFileSync(w.ghLog, 'utf8').split('\n')
    expect(lines).toContain('run view 11 -R o/r --attempt 1 --log')
    expect(lines).toContain('run view 11 -R o/r --attempt 2 --log')
    expect(lines).toContain('run view 11 -R o/r --log')
    expect(lines.some((l) => l.includes('--attempt 3'))).toBe(false)
    expect(section(report(w), 'CI logs').match(/run 11/g)).toHaveLength(1)
    expect(section(report(w), 'Runs to delete').trim()).toBe('```sh\ngh run delete 11 -R o/r\n```')
  })

  it('reads a pull request head commit that is only under refs/remotes/origin/pr/7', () => {
    const w = world()
    git(w.repo, 'checkout', '-b', 'prbranch')
    writeFileSync(join(w.repo, 'secret.txt'), `${TOKEN}\n`)
    git(w.repo, 'add', '.')
    git(w.repo, 'commit', '-m', 'pr head')
    git(w.repo, 'update-ref', 'refs/remotes/origin/pr/7', 'HEAD')
    git(w.repo, 'checkout', 'main')
    git(w.repo, 'branch', '-D', 'prbranch')
    const r = scan(w)
    expect(r.code).toBe(1)
    expect(section(report(w), 'History')).toContain('github-token')
  })
})
