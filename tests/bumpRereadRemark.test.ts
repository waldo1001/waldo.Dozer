import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { remarkRefusal } from '../scripts/lib/bumpReread.mjs'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 239c (decisions 2653, 2662-2664): main is merged into a bump after its re-read, and `remark` carries the LAND over that merge when
// the PR's own diff is unchanged. A copy of the script in a scratch checkout whose `origin` is a local bare repo, and a fake `gh`: no
// network, nothing is posted on GitHub, and GIT_ALLOW_PROTOCOL keeps git from reaching one.
const root = resolve(__dirname, '..')
const BRANCH = 'agents/claude-0.3.357'

const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bump-reread-remark-')))
  made.push(dir)
  return dir
}
// The scratch repos hold git objects, which git makes read-only; Windows refuses to unlink those (EPERM). No tree here holds a link.
afterEach(() => {
  for (const dir of made.splice(0)) rmGitTree(dir)
})

describe('remarkRefusal', () => {
  const [tip, main, merge, plain] = ['a', 'b', 'c', 'd'].map((c) => c.repeat(40)) as [string, string, string, string]
  const section = (file: string, line: string): string =>
    `diff --git a/${file} b/${file}\nindex 1111111..2222222 100644\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old\n+${line}\n`
  const diff = section('package-lock.json', 'one') + section('package.json', 'two')
  const input = { commits: [{ sha: merge, parents: [tip, main] }], mainAncestors: new Set([main]), diffBefore: diff, diffAfter: diff }

  it('allows a merge of main that left the diff as it was', () => {
    expect(remarkRefusal(input)).toBeNull()
  })

  it('refuses a commit with one parent', () => {
    const commits = [...input.commits, { sha: plain, parents: [merge] }]
    expect(remarkRefusal({ ...input, commits })).toBe('ddddddd is not a merge of main')
  })

  it('refuses a merge of a commit that is not on main', () => {
    expect(remarkRefusal({ ...input, mainAncestors: new Set([tip]) })).toBe('ccccccc merges a commit that is not on main')
    // A merge of several branches: one of them on main is not enough.
    const commits = [{ sha: merge, parents: [tip, main, plain] }]
    expect(remarkRefusal({ ...input, commits })).toBe('ccccccc merges a commit that is not on main')
  })

  it('names the files whose diff differs', () => {
    const lock = section('package-lock.json', 'other') + section('package.json', 'two')
    expect(remarkRefusal({ ...input, diffAfter: lock })).toBe("the PR's own diff changed: package-lock.json")
    // A file that only one side holds, and one whose name git quotes.
    const more = `${diff}${section('src/x.ts', 'x')}diff --git "a/\\303\\251.md" "b/\\303\\251.md"\nnew file mode 100644\n`
    expect(remarkRefusal({ ...input, diffAfter: more })).toBe("the PR's own diff changed: src/x.ts, \\303\\251.md")
    expect(remarkRefusal({ ...input, diffAfter: section('package.json', 'two') })).toBe("the PR's own diff changed: package-lock.json")
  })
})

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8'
  })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}

type Status = { id: number; context: string; state: string; creator: { login: string } }
const status = (login = 'waldo1001', state = 'success', id = 1): Status => ({ id, context: 'dozer/claude-reread', state, creator: { login } })

/** A lock of ten entries, so the bump and main can change it in different places and still merge. */
const lock = (first: number, last: number): string => [first, 2, 3, 4, 5, 6, 7, 8, 9, last].map((n, i) => `"p${i}": ${n},\n`).join('')

/**
 * `origin` holds main and a bump branch with two commits, the second (`tip`) the re-read's. `work` is where others commit; `checkout` holds
 * a copy of the script and nothing else, so it knows of every commit only what the script fetches.
 */
function setup() {
  const origin = temp()
  git(origin, 'init', '-q', '--bare', '-b', 'main')
  const work = temp()
  git(work, 'init', '-q', '-b', 'main')
  git(work, 'remote', 'add', 'origin', origin)
  const checkout = temp()
  git(checkout, 'init', '-q', '-b', 'main')
  git(checkout, 'remote', 'add', 'origin', origin)
  for (const file of ['bump-reread.mjs', 'lib/bumpReread.mjs', 'lib/bumpMerge.mjs', 'lib/rereadParser.mjs', 'lib/githubWatch.mjs', 'lib/sliceQueue.mjs', 'lib/prHead.mjs']) {
    mkdirSync(dirname(join(checkout, 'scripts', file)), { recursive: true })
    copyFileSync(join(root, 'scripts', file), join(checkout, 'scripts', file))
  }

  const write = (files: Record<string, string>): void => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(work, file)), { recursive: true })
      writeFileSync(join(work, file), text)
      git(work, 'add', file)
    }
  }
  const commit = (files: Record<string, string>, message = 'change'): string => {
    write(files)
    git(work, 'commit', '-q', '-m', message)
    return git(work, 'rev-parse', 'HEAD')
  }
  /** The PR's branch and its pull ref on the commit checked out. */
  const push = (): string => {
    git(work, 'push', '-q', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`, 'HEAD:refs/pull/178/head')
    return git(work, 'rev-parse', 'HEAD')
  }
  /** A commit on main; the bump branch stays checked out. */
  const moveMain = (files: Record<string, string>): string => {
    git(work, 'checkout', '-q', 'main')
    const sha = commit(files, 'main moved')
    git(work, 'push', '-q', 'origin', 'main')
    git(work, 'checkout', '-q', BRANCH)
    return sha
  }
  /** Merges `ref` into the bump and pushes it; `extra` goes into the merge commit itself, and so does a submodule `sub` at `gitlink`. */
  const merge = (ref = 'main', extra: Record<string, string> = {}, gitlink?: string): string => {
    git(work, 'merge', '-q', '--no-ff', '--no-commit', ref)
    write(extra)
    if (gitlink) git(work, 'update-index', '--add', '--cacheinfo', `160000,${gitlink},sub`)
    git(work, 'commit', '-q', '-m', `merge ${ref}`)
    return push()
  }

  const base = commit({ 'package.json': 'sdk 1\n', 'package-lock.json': lock(1, 10), 'other.txt': 'a\n' }, 'main')
  git(work, 'push', '-q', 'origin', 'main')
  git(work, 'checkout', '-q', '-b', BRANCH)
  commit({ 'package.json': 'sdk 2\n', 'package-lock.json': lock(11, 10) }, 'bump')
  const tip = commit({ 'docs/SDK-FACTS.md': 'read\n' }, 're-read')
  push()

  /** `remark 178 ...args` with a fake `gh`: the n-th `pr view` answers the n-th of `heads`, by default the PR's head as it is now. */
  function remark(args: string[], statuses: Record<string, Status[]>, heads = [git(origin, 'rev-parse', 'refs/pull/178/head')]) {
    const dir = temp()
    const gh = join(dir, 'gh.mjs')
    const log = join(dir, 'log')
    const pr = { author: { login: 'app/github-actions' }, headRefName: BRANCH, isCrossRepository: false }
    writeFileSync(
      gh,
      `import { appendFileSync, readFileSync } from 'node:fs'
const a = process.argv.slice(2)
appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n')
if (a[0] === 'pr') {
  const n = readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter((l) => l.startsWith('["pr"')).length
  const heads = ${JSON.stringify(heads)}
  process.stdout.write(JSON.stringify({ ...${JSON.stringify(pr)}, headRefOid: heads[Math.min(n, heads.length) - 1] }))
} else if (!a.includes('POST')) {
  // Newest first, in pages as GitHub gives them: 30 unless asked, all of them only with --paginate. --jq prints one line per status.
  const asked = /^repos\\/\\{owner\\}\\/\\{repo\\}\\/commits\\/([0-9a-f]{40})\\/statuses(?:\\?per_page=(\\d+))?$/.exec(a.find((x) => x.startsWith('repos/')))
  if (!asked) process.exit(1)
  const all = ${JSON.stringify(statuses)}[asked[1]] ?? []
  const items = a.includes('--paginate') ? all : all.slice(0, Number(asked[2] ?? 30))
  const line = (s) => JSON.stringify({ id: s.id, context: s.context, state: s.state, creator: s.creator.login }) + '\\n'
  process.stdout.write(a.includes('--jq') ? items.map(line).join('') : JSON.stringify(items))
}
`
    )
    const r = spawnSync(process.execPath, [join(checkout, 'scripts', 'bump-reread.mjs'), 'remark', '178', ...args], {
      encoding: 'utf8',
      env: { ...process.env, BUMP_REREAD_GH: gh, BUMP_REREAD_RETRY_MS: '1', GIT_ALLOW_PROTOCOL: 'file' }
    })
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : []
    return { status: r.status, out: r.stdout, err: r.stderr, calls, posts: calls.filter((c) => c.includes('POST')) }
  }
  return { origin, work, checkout, base, tip, commit, push, moveMain, merge, remark }
}

const allowed = (from: string, head: string, merges = 1): string =>
  `remark: allowed: carried from ${from} over ${merges} merge(s) of main; the PR's own diff is unchanged\nfrom ${from}\nhead ${head}\n`

const NO_MARK = 'bump-reread: no LAND mark of waldo1001 on this branch\n'
const refused = (reason: string): { status: number; err: string; posts: string[][] } => ({ status: 6, err: `bump-reread: remark refused: ${reason}\n`, posts: [] })

describe('remark', () => {
  it('checks without posting, and with --verdict LAND posts one status on the new head', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    const head = repo.merge()
    const statuses = { [repo.tip]: [status()] }
    expect(repo.remark([], statuses)).toMatchObject({ status: 0, out: allowed(repo.tip, head), err: '', posts: [] })

    const got = repo.remark(['--verdict', 'LAND'], statuses)
    expect(got).toMatchObject({ status: 0, out: `${allowed(repo.tip, head)}marked ${head}: LAND (remark of ${repo.tip})\n`, err: '' })
    expect(got.posts).toEqual([
      [
        'api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${head}`, '-f', 'state=success', '-f', 'context=dozer/claude-reread',
        '-f', `description=LAND by dozer-reviewer (remark of ${repo.tip.slice(0, 7)}: main merged, diff unchanged)`
      ]
    ])
  })

  it('carries the mark over two merges of main, from the newest commit that has it', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    repo.merge()
    repo.moveMain({ 'other.txt': 'c\n' })
    const head = repo.merge()
    expect(repo.remark([], { [repo.tip]: [status()] })).toMatchObject({ status: 0, out: allowed(repo.tip, head, 2) })
  })

  it('takes only a success of waldo1001 that is the newest of its commit, and never one of a commit on main', () => {
    const repo = setup()
    const main = repo.moveMain({ 'other.txt': 'b\n' })
    repo.merge()
    for (const statuses of [
      { [repo.tip]: [status('someone-else')] },
      { [repo.tip]: [status('waldo1001', 'failure', 2), status('waldo1001', 'success', 1)] },
      { [repo.tip]: [status('someone-else', 'success', 2), status('waldo1001', 'success', 1)] },
      { [repo.tip]: [{ ...status(), context: 'other' }] },
      // The mark of an earlier bump sits on main: it says nothing about this PR.
      { [main]: [status()], [repo.base]: [status()] }
    ]) {
      expect(repo.remark(['--verdict', 'LAND'], statuses)).toMatchObject({ status: 6, err: NO_MARK, posts: [] })
    }
  })

  it('never carries an older LAND past a BLOCK or STOP on a newer merge', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    const first = repo.merge()
    repo.moveMain({ 'other.txt': 'c\n' })
    repo.merge()
    const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()], [first]: [status('waldo1001', 'failure')] })
    expect(got).toMatchObject({ status: 6, err: NO_MARK, posts: [] })
  })

  it('never marks over a BLOCK or STOP on the head itself', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    const head = repo.merge()
    const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()], [head]: [status('waldo1001', 'failure')] })
    expect(got).toMatchObject({ status: 6, err: NO_MARK, posts: [] })
  })

  it('is not fooled by another login posting on top of a BLOCK, or instead of a mark', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    const first = repo.merge()
    repo.moveMain({ 'other.txt': 'c\n' })
    repo.merge()
    for (const newer of [
      [status('someone-else', 'success', 2), status('waldo1001', 'failure', 1)],
      [status('someone-else', 'success', 2)]
    ]) {
      const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()], [first]: newer })
      expect(got).toMatchObject({ status: 6, err: NO_MARK, posts: [] })
    }
  })

  it('reads every page of the statuses, so a BLOCK under many others still counts', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    const first = repo.merge()
    repo.moveMain({ 'other.txt': 'c\n' })
    const head = repo.merge()
    const others = Array.from({ length: 120 }, (_, i) => ({ ...status('someone-else', 'success', 121 - i), context: 'other' }))
    const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()], [first]: [...others, status('waldo1001', 'failure', 1)] })
    expect(got).toMatchObject({ status: 6, err: NO_MARK, posts: [] })
    expect(got.calls.find((c) => c[0] === 'api')).toEqual([
      'api', '--paginate', `repos/{owner}/{repo}/commits/${head}/statuses?per_page=100`,
      '--jq', '.[] | {id, context, state, creator: .creator.login} | @json'
    ])
  })

  it('takes the newest mark: a LAND after a BLOCK of an earlier commit or of the same one', () => {
    const repo = setup()
    const before = git(repo.work, 'rev-parse', 'HEAD^')
    repo.moveMain({ 'other.txt': 'b\n' })
    const head = repo.merge()
    const statuses = { [repo.tip]: [status('waldo1001', 'success', 3), status('waldo1001', 'failure', 2)], [before]: [status('waldo1001', 'failure', 1)] }
    expect(repo.remark([], statuses)).toMatchObject({ status: 0, out: allowed(repo.tip, head) })
  })

  it('has nothing to carry when the head already has its mark', () => {
    const repo = setup()
    expect(repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()] })).toMatchObject({
      status: 6,
      err: 'bump-reread: the head already has its mark\n',
      posts: []
    })
  })

  it('refuses a commit that is no merge', () => {
    const repo = setup()
    repo.commit({ 'docs/SDK-FACTS.md': 'read, then changed\n' })
    const head = repo.push()
    expect(repo.remark([], { [repo.tip]: [status()] })).toMatchObject(refused(`${head.slice(0, 7)} is not a merge of main`))
  })

  it('refuses a merge of a branch that is not main', () => {
    const repo = setup()
    git(repo.work, 'checkout', '-q', '-b', 'side', repo.base)
    repo.commit({ 'side.txt': 'x\n' })
    git(repo.work, 'checkout', '-q', BRANCH)
    const head = repo.merge('side')
    expect(repo.remark([], { [repo.tip]: [status()] })).toMatchObject(refused(`${head.slice(0, 7)} merges a commit that is not on main`))
  })

  it('refuses when the merge itself changed something: a regenerated lock, or a file of neither side', () => {
    for (const [file, text] of [['package-lock.json', lock(12, 10)], ['src/x.ts', 'x\n']] as const) {
      const repo = setup()
      repo.moveMain({ 'other.txt': 'b\n' })
      repo.merge('main', { [file]: text })
      expect(repo.remark([], { [repo.tip]: [status()] })).toMatchObject(refused(`the PR's own diff changed: ${file}`))
    }
  })

  // A plain `git fetch origin`, as the autopilot runs, brings the tag along, and git resolves the short name `origin/main` to it.
  it('is not fooled by a tag named origin/main on a branch nobody reviewed', () => {
    const repo = setup()
    git(repo.work, 'checkout', '-q', '-b', 'side', repo.base)
    const side = repo.commit({ 'side.txt': 'x\n' })
    git(repo.work, 'push', '-q', 'origin', `${side}:refs/tags/origin/main`)
    git(repo.work, 'checkout', '-q', BRANCH)
    const head = repo.merge('side')
    git(repo.checkout, 'fetch', '-q', 'origin')
    expect(git(repo.checkout, 'rev-parse', 'refs/tags/origin/main')).toBe(side)
    const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()] })
    expect(got).toMatchObject(refused(`${head.slice(0, 7)} merges a commit that is not on main`))
  })

  it("sees a submodule the merge added, also when the operator's git config hides submodules", () => {
    const repo = setup()
    git(repo.checkout, 'config', 'diff.ignoreSubmodules', 'all')
    repo.moveMain({ 'other.txt': 'b\n' })
    repo.merge('main', {}, repo.base)
    const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()] })
    expect(got).toMatchObject(refused("the PR's own diff changed: sub"))
  })

  // Decision 2663: the text of the diff is compared, so a file main changed too is read again, even where the two changes do not touch.
  it('refuses when main changed another place of a file of the bump', () => {
    const repo = setup()
    repo.moveMain({ 'package-lock.json': lock(1, 20) })
    repo.merge()
    expect(repo.remark([], { [repo.tip]: [status()] })).toMatchObject(refused("the PR's own diff changed: package-lock.json"))
  })

  it('exits 5 and posts nothing when the head moved between the check and the post', () => {
    const repo = setup()
    repo.moveMain({ 'other.txt': 'b\n' })
    const head = repo.merge()
    repo.commit({ 'src/x.ts': 'x\n' })
    const next = git(repo.work, 'rev-parse', 'HEAD')
    git(repo.work, 'push', '-q', 'origin', `HEAD:refs/heads/${BRANCH}`)
    const got = repo.remark(['--verdict', 'LAND'], { [repo.tip]: [status()] }, [head, next])
    expect(got).toMatchObject({ status: 5, err: `bump-reread: ${head} is not the PR head (${next}) and not the branch head (${next})\n`, posts: [] })
  })

  it('exits 64 for any other verdict or option and asks GitHub nothing', () => {
    const repo = setup()
    for (const args of [['--verdict', 'BLOCK'], ['--verdict', 'STOP'], ['--verdict'], ['--reason', 'x'], ['--verdict', 'LAND', 'x']]) {
      const got = repo.remark(args, {})
      expect(got).toMatchObject({ status: 64, calls: [] })
      expect(got.err).toContain('remark <pr> [--verdict LAND]')
    }
  })
})

describe('the skills that run remark', () => {
  const read = (file: string): string => readFileSync(join(root, file), 'utf8').replace(/\s+/g, ' ')

  it('bump-reread step 7: the reviewer first, then remark --verdict LAND; a refusal is the full re-read', () => {
    const step = read('.claude/skills/bump-reread/SKILL.md').split('## 7. Main moved')[1] ?? ''
    const check = step.indexOf('`node scripts/bump-reread.mjs remark <pr>`')
    const review = step.indexOf('`dozer-reviewer` (Opus)')
    const post = step.indexOf('`node scripts/bump-reread.mjs remark <pr> --verdict LAND`')
    expect(check).toBeGreaterThan(-1)
    expect(review).toBeGreaterThan(check)
    expect(post).toBeGreaterThan(review)
    expect(step).toContain('The newest commit of the branch that has a `dozer/claude-reread` status decides')
    expect(step).toContain('a BLOCK or a STOP is never passed by an older LAND or marked over')
    expect(step).toContain('`git diff <from> <head>`')
    expect(step).toContain('the full re-read from step 1')
  })

  it('bump-autopilot 3a: step 7 instead of the re-read when remark exits 0', () => {
    const part = read('.claude/skills/bump-autopilot/SKILL.md').split('### 3a.')[1]?.split('### 3b.')[0] ?? ''
    const instead = part.indexOf('When `remark <pr>` exits 0')
    expect(instead).toBeGreaterThan(part.indexOf('node scripts/bump-merge.mjs verdict --pr <n>'))
    expect(part.indexOf('from step 1 to step 6')).toBeGreaterThan(instead)
    // The skill is named where the sentence sends the reader to its step 7.
    expect(part.slice(instead)).toMatch(/^When `remark <pr>` exits 0 [^.]*, follow step 7 of `\.claude\/skills\/bump-reread\/SKILL\.md` instead/)
  })
})
