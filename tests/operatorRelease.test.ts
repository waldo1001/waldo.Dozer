import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addUnreleased, changelogLines, judgeCommits, lastReleaseTag, nextPatch, openWork, releaseGate, runState } from '../scripts/lib/operatorRelease.mjs'
import type { Commit, Pull } from '../scripts/lib/operatorRelease.mjs'
import { tagLikeBranch } from './fakes/tagLikeBranch'

// Slice 230a (decisions 2608, 2609, 2619, 2631): no test reaches GitHub or npm; `gh` and `npm` are fakes written into a temp dir.
const SLUG = 'dozer-app'
const REPO = 'waldo1001/waldo.Dozer'
const sha = (c: string): string => c.repeat(40)
const pull = (n: number, at: string, over: Partial<Pull> = {}, branch = 'agents/claude-0.3.357'): Pull => ({
  number: n,
  merged: true,
  merge_commit_sha: at,
  merged_by: { login: `${SLUG}[bot]` },
  user: { login: 'github-actions[bot]' },
  head: { ref: branch, repo: { full_name: REPO } },
  base: { ref: 'main' },
  ...over
})
const commit = (at: string, over: Partial<Pull> = {}, branch?: string): Commit => ({ sha: at, parents: [sha('0')], pulls: [pull(7, at, over, branch)] })
const judge = (commits: Commit[]) => judgeCommits(commits, { slug: SLUG, repo: REPO })
const refusal = (commits: Commit[]): string => {
  const r = judge(commits)
  return r.ok ? '' : r.message
}

describe('which commits are releasable', () => {
  it('all bump merges by the App are releasable, next version 1.2.1 from 1.2.0', () => {
    const r = judge([commit(sha('a'), {}, 'agents/codex-0.180.0'), commit(sha('b')), commit(sha('c'), {}, 'agents/claude-0.3.358')])
    expect(r).toEqual({ ok: true, providers: ['claude', 'codex'] })
    expect(lastReleaseTag(['v1.0.2', 'v1.2.0', 'v1.1.0', 'v1.10.0-rc1', 'nightly'])).toBe('v1.2.0')
    expect(lastReleaseTag(['v1.9.0', 'v1.10.0'])).toBe('v1.10.0')
    expect(nextPatch('1.2.0')).toBe('1.2.1')
  })

  it('a commit merged by waldo1001 or by another bot is not releasable and the message names its sha', () => {
    for (const login of ['waldo1001', 'github-actions[bot]']) {
      expect(refusal([commit(sha('a')), commit(sha('d'), { merged_by: { login } })])).toBe(`${sha('d')} is not a bump merge`)
    }
  })

  it.each([
    ['no PR at all', { sha: sha('d'), parents: [sha('0')], pulls: [] }],
    ['a merge commit', { ...commit(sha('d')), parents: [sha('0'), sha('1')] }],
    ['a PR merged as another commit', commit(sha('d'), { merge_commit_sha: sha('e') })],
    ['an unmerged PR', commit(sha('d'), { merged: false })],
    ['another branch', commit(sha('d'), {}, 'feat/x')],
    ['a release branch', commit(sha('d'), {}, 'release/1.2.1')],
    ['another author', commit(sha('d'), { user: { login: 'someone' } })],
    ['another repository', commit(sha('d'), { head: { ref: 'agents/claude-1.0.0', repo: { full_name: 'x/y' } } })],
    ['another base', commit(sha('d'), { base: { ref: 'dev' } })]
  ])('refuses %s', (_name, bad) => {
    expect(refusal([bad as Commit])).toBe(`${sha('d')} is not a bump merge`)
  })

  it('no commit since the tag: nothing to release', () => {
    expect(refusal([])).toBe('nothing to release')
  })
})

// Decision 2754: waldo releases only when no pull request and no issue is open.
describe('open work', () => {
  it('is null when nothing is open', () => expect(openWork([])).toBeNull())

  it('names every open pull request and issue by number, lowest first', () => {
    expect(openWork([{ number: 300, pull: false }, { number: 143, pull: true }, { number: 20, pull: false }])).toBe(
      'no release while a pull request or an issue is open (decision 2754): issue #20, PR #143, issue #300'
    )
  })
})

describe('the changelog lines of 2619', () => {
  const versions = { claude: { sdk: '0.3.357', cli: '2.1.357' }, codex: '0.180.0', copilot: { sdk: '1.0.35', runtime: '1.0.113' } }

  it('claude names the SDK and the bundled CLI', () => {
    expect(changelogLines(['claude'], versions)).toEqual(['- Claude sessions run on Agent SDK 0.3.357 (bundled Claude Code 2.1.357).'])
  })

  it('codex and copilot, in a fixed order', () => {
    expect(changelogLines(['codex', 'copilot'], versions)).toEqual([
      '- Codex sessions run on Codex 0.180.0.',
      '- Copilot sessions run on the Copilot SDK 1.0.35 (runtime 1.0.113).'
    ])
  })

  it('go into an empty Unreleased and are refused beside lines that are already there', () => {
    const log = '# What is new\n\n## Unreleased\n\n## 1.2.0 (2026-12-23)\n\n- Old.\n'
    expect(addUnreleased(log, ['- A.', '- B.'])).toBe('# What is new\n\n## Unreleased\n\n- A.\n- B.\n\n## 1.2.0 (2026-12-23)\n\n- Old.\n')
    expect(() => addUnreleased(log.replace('## Unreleased\n', '## Unreleased\n\n- Mine.\n'), ['- A.'])).toThrow('Unreleased')
    expect(() => addUnreleased('# What is new\n', ['- A.'])).toThrow('Unreleased')
  })
})

describe('the release PR file gate', () => {
  const lines = ['- Codex sessions run on Codex 0.180.0.']
  const log = '# What is new\n\n## Unreleased\n\n## 1.2.0 (2026-12-23)\n\n- Old.\n'
  const json = (o: unknown): string => `${JSON.stringify(o, null, 2)}\n`
  const pkg = (version: string) => ({ name: 'd', version, dependencies: { a: '1.0.0' } })
  const lock = (version: string) => ({ name: 'd', version, lockfileVersion: 3, packages: { '': { name: 'd', version, dependencies: { a: '1.0.0' } } } })
  const good = () => ({
    version: '1.2.1',
    lines,
    files: ['CHANGELOG.md', 'VERSION', 'package-lock.json', 'package.json'],
    contents: {
      VERSION: { base: '1.2.0\n', head: '1.2.1\n' },
      'package.json': { base: json(pkg('1.2.0')), head: json(pkg('1.2.1')) },
      'package-lock.json': { base: json(lock('1.2.0')), head: json(lock('1.2.1')) },
      'CHANGELOG.md': { base: log, head: log.replace('## Unreleased\n', `## Unreleased\n\n## 1.2.1 (2026-12-24)\n\n${lines[0]}\n`) }
    } as Record<string, { base: string; head: string }>
  })

  it('accepts exactly a version bump and its changelog section', () => {
    expect(releaseGate(good())).toEqual([])
  })

  it('refuses tests/guideLinks.test.ts', () => {
    const facts = good()
    facts.files.push('tests/guideLinks.test.ts')
    expect(releaseGate(facts)).toEqual(['tests/guideLinks.test.ts is not a file a release may change'])
  })

  it('refuses a missing file, another field, another VERSION and another changelog line', () => {
    const cases: [string, (f: ReturnType<typeof good>) => void, RegExp][] = [
      ['missing', (f) => { f.files = f.files.filter((x) => x !== 'VERSION') }, /VERSION is not changed/],
      ['dependency', (f) => { f.contents['package.json']!.head = json({ ...pkg('1.2.1'), dependencies: { a: '2.0.0' } }) }, /package\.json changes more/],
      ['script', (f) => { f.contents['package.json']!.head = json({ ...pkg('1.2.1'), scripts: { postinstall: 'x' } }) }, /package\.json changes more/],
      ['lock', (f) => { f.contents['package-lock.json']!.head = json({ ...lock('1.2.1'), lockfileVersion: 2 }) }, /package-lock\.json changes more/],
      ['wrong version', (f) => { f.contents['package.json']!.head = json(pkg('1.3.0')) }, /package\.json changes more/],
      ['version file', (f) => { f.contents['VERSION']!.head = '1.3.0\n' }, /VERSION is not 1\.2\.1/],
      ['changelog', (f) => { f.contents['CHANGELOG.md']!.head += '- More.\n' }, /CHANGELOG\.md changes more/]
    ]
    for (const [name, edit, reason] of cases) {
      const facts = good()
      edit(facts)
      expect(releaseGate(facts).join('; '), name).toMatch(reason)
    }
  })
})

describe('the state of a CI run', () => {
  const run = { id: 1, path: '.github/workflows/ci.yml', event: 'push', head_branch: 'main', head_sha: sha('a'), status: 'completed', conclusion: 'success' }
  const want = { sha: sha('a'), event: 'push', branch: 'main' }
  const head = { sha: sha('a'), event: 'pull_request', branch: 'release/1.2.1', pr: 9 }
  const headRun = { ...run, event: 'pull_request', head_branch: 'release/1.2.1', pull_requests: [{ number: 9, base: 'main' }], jobs: [{ name: 'ci-mac', status: 'completed', conclusion: 'success' }] }

  it('takes the newest ci.yml run of the commit, event and branch', () => {
    expect(runState([], want)).toBe('pending')
    expect(runState([run], want)).toBe('success')
    expect(runState([{ ...run, status: 'in_progress', conclusion: null }], want)).toBe('pending')
    expect(runState([run, { ...run, id: 2, conclusion: 'cancelled' }], want)).toBe('failure')
    for (const other of [{ path: '.github/workflows/x.yml' }, { head_sha: sha('b') }, { event: 'pull_request' }, { head_branch: 'x' }]) {
      expect(runState([{ ...run, ...other }], want)).toBe('pending')
    }
  })

  it('a pull_request run counts only as a run of the release PR, into main', () => {
    expect(runState([headRun], head, 'ci-mac')).toBe('success')
    for (const pull_requests of [[], [{ number: 11, base: 'dev' }], [{ number: 9, base: 'main' }, { number: 11, base: 'dev' }], [{ number: 11, base: 'main' }]]) {
      expect(runState([{ ...headRun, pull_requests }], head, 'ci-mac'), JSON.stringify(pull_requests)).toBe('pending')
    }
    // The newer green run of the second PR does not hide the release PR's own red one.
    const red = { ...headRun, jobs: [{ name: 'ci-mac', status: 'completed', conclusion: 'failure' }] }
    expect(runState([red, { ...headRun, id: 2, pull_requests: [{ number: 11, base: 'dev' }] }], head, 'ci-mac')).toBe('failure')
  })

  it('action_required is a wait for approval, not a red run', () => {
    expect(runState([{ ...headRun, conclusion: 'action_required', jobs: [] }], head, 'ci-mac')).toBe('action_required')
    expect(runState([{ ...run, conclusion: 'action_required' }], want)).toBe('action_required')
  })

  it('with a job, only that job decides', () => {
    const jobs = (conclusion: string) => [{ name: 'ci-mac', status: 'completed', conclusion }]
    expect(runState([{ ...run, jobs: jobs('success') }], want, 'ci-mac')).toBe('success')
    expect(runState([{ ...run, conclusion: 'failure', jobs: jobs('success') }], want, 'ci-mac')).toBe('success')
    expect(runState([{ ...run, jobs: jobs('skipped') }], want, 'ci-mac')).toBe('failure')
    expect(runState([{ ...run, jobs: [] }], want, 'ci-mac')).toBe('failure')
    expect(runState([{ ...run, status: 'in_progress', conclusion: null, jobs: [] }], want, 'ci-mac')).toBe('pending')
  })
})

// ---------------------------------------------------------------- the script, on a scratch repository with a fake gh and npm

const repoRoot = resolve(__dirname, '..')
const script = join(repoRoot, 'scripts/operator-release.mjs')

function world(options: { extraCommit?: boolean; merger?: string; runs?: object[]; open?: object[] | 'fails' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dozer-oprel-'))
  const root = join(dir, 'work')
  const origin = join(dir, 'origin.git')
  mkdirSync(join(root, 'src/main/codex'), { recursive: true })
  mkdirSync(join(root, 'src/main/copilot'), { recursive: true })
  const git = (...args: string[]): string => execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim()
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', origin])
  execFileSync('git', ['init', '--quiet', '-b', 'main', root])
  git('config', 'core.autocrlf', 'false')
  git('remote', 'add', 'origin', origin)
  const write = (name: string, value: string): void => writeFileSync(join(root, name), value)
  const json = (o: unknown): string => `${JSON.stringify(o, null, 2)}\n`
  const pkg = (sdk: string) => ({ name: 'scratch', version: '1.2.0', dependencies: { '@anthropic-ai/claude-agent-sdk': sdk } })
  write('VERSION', '1.2.0\n')
  write('package.json', json(pkg('0.3.355')))
  write('package-lock.json', json({ name: 'scratch', version: '1.2.0', lockfileVersion: 3, requires: true, packages: { '': pkg('0.3.355') } }))
  write('CHANGELOG.md', '# What is new\n\n## Unreleased\n\n## 1.2.0 (2026-12-23)\n\n- Old.\n')
  write('src/main/codex/binary.ts', "export const PINNED_CODEX_VERSION = '0.178.0'\n")
  write('src/main/copilot/runtime.ts', "export const PINNED_COPILOT_SDK_VERSION = '1.0.34'\nexport const PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'\n")
  git('add', '-A')
  git('commit', '--quiet', '-m', 'Release 1.2.0')
  git('tag', 'v1.2.0')
  write('package.json', json(pkg('0.3.357')))
  git('commit', '--quiet', '-am', 'Agents: Claude 0.3.355 -> 0.3.357 (#7)')
  const bump = git('rev-parse', 'HEAD')
  if (options.extraCommit) {
    write('note.txt', 'x\n')
    git('add', '-A')
    git('commit', '--quiet', '-m', 'By hand')
  }
  const head = git('rev-parse', 'HEAD')
  git('push', '--quiet', 'origin', 'main', 'v1.2.0')
  git('fetch', '--quiet', 'origin')

  const data = { bump, pull: pull(7, bump, options.merger ? { merged_by: { login: options.merger } } : {}), runs: options.runs ?? [], open: options.open ?? [] }
  writeFileSync(join(dir, 'data.json'), JSON.stringify(data))
  const calls = join(dir, 'calls.log')
  const gh = join(dir, 'gh.mjs')
  writeFileSync(gh, `
import { appendFileSync, readFileSync } from 'node:fs'
const args = process.argv.slice(2)
appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n')
const { bump, pull, runs, open } = JSON.parse(readFileSync(${JSON.stringify(join(dir, 'data.json'))}, 'utf8'))
const path = args.find((a) => a.startsWith('repos/') || a.startsWith('users/'))
const out = (v) => console.log(typeof v === 'string' ? v : JSON.stringify(v))
if (args[0] === 'pr' && args[1] === 'create') out('https://github.com/${REPO}/pull/9')
else if (args[0] === 'variable') out('${SLUG}')
else if (path === 'repos/{owner}/{repo}/commits/' + bump + '/pulls') out([pull])
else if (/commits\\/[0-9a-f]{40}\\/pulls$/.test(path ?? '')) out([])
else if (path === 'repos/{owner}/{repo}/pulls/7') out(pull)
else if (path?.startsWith('users/')) out('12345')
else if (path === 'repos/{owner}/{repo}/issues?state=open&per_page=100' && open !== 'fails') for (const o of open) out(o)
else if (path?.includes('/actions/runs?head_sha=')) for (const r of runs) out(r)
else if (/actions\\/runs\\/\\d+\\/jobs/.test(path ?? '')) out('')
else { console.error('fake gh: unexpected ' + args.join(' ')); process.exit(1) }
`)
  const npm = join(dir, 'npm.mjs')
  writeFileSync(npm, "console.log(process.argv[3].endsWith('@0.3.357') ? '2.1.357' : '')\n")
  const output = join(dir, 'output')
  const run = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        OPERATOR_RELEASE_ROOT: root,
        OPERATOR_RELEASE_GH: gh,
        OPERATOR_RELEASE_NPM: npm,
        GITHUB_REPOSITORY: REPO,
        DOZER_APP_SLUG: SLUG,
        GITHUB_OUTPUT: output,
        GITHUB_ACTIONS: 'true',
        DOZER_CHANGELOG_DATE: '2026-12-24',
        ...env
      }
    })
  return { dir, root, origin, git, run, bump, head, output, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8') : '') }
}

describe('operator-release.mjs check', () => {
  it('exit 0 on bump merges only, printing the next version and the lines', () => {
    const w = world()
    const r = w.run(['check'])
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('1.2.1')
    expect(r.stdout).toContain('- Claude sessions run on Agent SDK 0.3.357 (bundled Claude Code 2.1.357).')
  }, 30_000)

  it('exit 1 and the sha of the commit that is not a bump merge', () => {
    const w = world({ extraCommit: true })
    const r = w.run(['check'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`operator-release: ${w.head} is not a bump merge`)
  }, 30_000)

  it('exit 1 when another bot merged the bump', () => {
    const w = world({ merger: 'github-actions[bot]' })
    const r = w.run(['check'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`operator-release: ${w.bump} is not a bump merge`)
  }, 30_000)

  // Decision 2754: a bump-only main is not released either while something is open.
  it('exit 1 while a pull request or an issue is open, a draft included', () => {
    const w = world({ open: [{ number: 143, pull: true }, { number: 20, pull: false }] })
    const r = w.run(['check'])
    expect(r.status).toBe(1)
    expect(r.stdout).toBe('')
    expect(r.stderr).toBe('operator-release: no release while a pull request or an issue is open (decision 2754): issue #20, PR #143\n')
  }, 30_000)

  it('open-work answers alone, whatever is on main, and an answer GitHub does not give is a no', () => {
    const none = world({ extraCommit: true }).run(['open-work'])
    expect([none.status, none.stdout, none.stderr]).toEqual([0, 'no open pull request and no open issue\n', ''])
    const one = world({ open: [{ number: 143, pull: true }] }).run(['open-work'])
    expect([one.status, one.stdout]).toEqual([1, ''])
    expect(one.stderr).toContain('PR #143')
    for (const command of ['open-work', 'check']) {
      const r = world({ open: 'fails' }).run([command])
      expect([r.status, r.stdout]).toEqual([1, ''])
    }
  }, 60_000)

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch, and this command fetches the tags.
  it('reads the branch main, not a tag named origin/main', () => {
    const w = world()
    tagLikeBranch(w.root, 'origin/main', w.git('rev-parse', 'v1.2.0^{commit}'))
    const r = w.run(['check'])
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(r.stdout).toContain(`releasable: 1.2.1 (since v1.2.0, main ${w.head})`)
  }, 30_000)

  it('wait-head says that a run waits for approval', () => {
    const run = { id: 1, path: '.github/workflows/ci.yml', event: 'pull_request', head_branch: 'release/1.2.1', head_sha: sha('a'), status: 'completed', conclusion: 'action_required', pull_requests: [{ number: 9, base: 'main' }] }
    const w = world({ runs: [run] })
    const r = w.run(['wait-head', '--sha', sha('a'), '--version', '1.2.1', '--pr', '9'], { OPERATOR_RELEASE_WAIT_MS: '0' })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`operator-release: ci-mac waits for approval (action_required) on ${sha('a')}\n`)
    expect(w.calls()).toContain('pull_requests: [.pull_requests[] | {number, base: .base.ref}]')
  }, 30_000)

  it('64 on usage', () => {
    expect(world().run(['merge']).status).toBe(64)
  }, 30_000)

  it('prepare and tag only run in GitHub Actions', () => {
    const w = world()
    for (const args of [['prepare'], ['tag', '--version', '1.2.1', '--sha', sha('a'), '--base', sha('b')]]) {
      const r = w.run(args, { GITHUB_ACTIONS: '' })
      expect(r.status).toBe(1)
      expect(r.stderr).toContain('only in GitHub Actions')
    }
    expect(w.calls()).toBe('')
  }, 30_000)
})

// bump-version.sh is zsh.
describe.skipIf(process.platform === 'win32')('operator-release.mjs prepare', () => {
  it('commits Release X.Y.Z as the App on release/X.Y.Z, pushes it and opens the PR', () => {
    const w = world()
    const r = w.run(['prepare'])
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    const originGit = (...args: string[]): string => execFileSync('git', ['-C', w.origin, ...args], { encoding: 'utf8' })
    expect(originGit('log', '-1', '--format=%s|%an|%ae|%P', 'release/1.2.1').trim()).toBe(`Release 1.2.1|${SLUG}[bot]|12345+${SLUG}[bot]@users.noreply.github.com|${w.head}`)
    expect(originGit('diff', '--name-only', 'main', 'release/1.2.1').trim().split('\n')).toEqual(['CHANGELOG.md', 'VERSION', 'package-lock.json', 'package.json'])
    expect(originGit('show', 'release/1.2.1:CHANGELOG.md')).toContain('## 1.2.1 (2026-12-24)\n\n- Claude sessions run on Agent SDK 0.3.357 (bundled Claude Code 2.1.357).\n\n## 1.2.0')
    const out = readFileSync(w.output, 'utf8')
    expect(out).toContain('version=1.2.1\n')
    expect(out).toContain('pr=9\n')
    expect(out).toContain(`base=${w.head}\n`)
    expect(out).toContain(`sha=${originGit('rev-parse', 'release/1.2.1').trim()}\n`)
    expect(w.calls()).toContain('"pr","create","--base","main","--head","release/1.2.1","--title","Release 1.2.1"')
  }, 60_000)

  it('a failure names the step', () => {
    const w = world({ extraCommit: true })
    const r = w.run(['prepare'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('operator-release: open PR failed')
  }, 30_000)
})
