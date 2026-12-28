import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'

// Slice 239b (decisions 2660, 2661): right after a push GitHub can still answer the old PR head; `mark` waits for it, but only when the
// branch itself is at the marked commit. A copy of the script in a scratch checkout whose `origin` is a local bare repo, and a fake `gh`;
// no network, and GIT_ALLOW_PROTOCOL keeps git from reaching one.
const root = resolve(__dirname, '..')
const BRANCH = 'agents/claude-0.3.357'

const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bump-reread-wait-')))
  made.push(dir)
  return dir
}
// The scratch repos hold git objects, which git makes read-only; Windows refuses to unlink those (EPERM).
afterEach(() => {
  for (const dir of made.splice(0)) rmGitTree(dir)
})

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}

/**
 * A checkout with a copy of the script and three commits: `old` is what GitHub still answers, `pushed` is what the re-read pushed and
 * `third` is somebody else's. `origin` holds the PR's branch at `pushed`; `moveBranch` puts it elsewhere.
 */
function setup() {
  const origin = temp()
  git(origin, 'init', '-q', '--bare')
  const checkout = temp()
  git(checkout, 'init', '-q', '-b', 'main')
  for (const file of ['bump-reread.mjs', 'lib/bumpReread.mjs', 'lib/rereadParser.mjs', 'lib/githubWatch.mjs', 'lib/sliceQueue.mjs', 'lib/prHead.mjs']) {
    mkdirSync(dirname(join(checkout, 'scripts', file)), { recursive: true })
    copyFileSync(join(root, 'scripts', file), join(checkout, 'scripts', file))
  }
  const commit = (message: string): string => {
    git(checkout, 'commit', '-q', '--allow-empty', '-m', message)
    return git(checkout, 'rev-parse', 'HEAD')
  }
  const [old, pushed, third] = [commit('old'), commit('pushed'), commit('third')]
  git(checkout, 'remote', 'add', 'origin', origin)
  const moveBranch = (sha: string): void => void git(checkout, 'push', '-q', '--force', 'origin', `${sha}:refs/heads/${BRANCH}`)
  moveBranch(pushed)

  /** `mark 178 <sha> --verdict LAND` with a fake `gh` whose n-th `pr view` answers the n-th of `heads`, the last one from then on. */
  function mark(heads: string[], sha = pushed) {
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
}
`
    )
    const r = spawnSync(process.execPath, [join(checkout, 'scripts', 'bump-reread.mjs'), 'mark', '178', sha, '--verdict', 'LAND'], {
      encoding: 'utf8',
      env: { ...process.env, BUMP_REREAD_GH: gh, BUMP_REREAD_RETRY_MS: '1', GIT_ALLOW_PROTOCOL: 'file' }
    })
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : []
    return {
      status: r.status,
      out: r.stdout,
      err: r.stderr,
      views: calls.filter((c) => c[0] === 'pr'),
      statuses: calls.filter((c) => c[0] === 'api')
    }
  }
  return { old, pushed, third, checkout, moveBranch, mark }
}

const waiting = (old: string, pushed: string, n: number): string =>
  `bump-reread: waiting for GitHub: the PR head is still ${old.slice(0, 7)}, the branch is ${pushed.slice(0, 7)} (${n}/12)`

describe('mark while GitHub is behind', () => {
  it('waits for the PR head to catch up with the branch, then posts one status', () => {
    const { old, pushed, mark } = setup()
    const got = mark([old, old, pushed])
    expect(got).toMatchObject({ status: 0, out: `marked ${pushed}: LAND\n` })
    expect(got.err).toBe(`${waiting(old, pushed, 1)}\n${waiting(old, pushed, 2)}\n`)
    expect(got.views).toHaveLength(3)
    expect(got.statuses).toHaveLength(1)
    expect(got.statuses[0]).toContain(`repos/{owner}/{repo}/statuses/${pushed}`)
  })

  it('gives up after 12 more reads and posts nothing', () => {
    const { old, pushed, mark } = setup()
    const got = mark([old])
    expect(got.status).toBe(5)
    expect(got.err.trimEnd().split('\n')).toEqual([
      ...Array.from({ length: 12 }, (_, i) => waiting(old, pushed, i + 1)),
      `bump-reread: ${pushed} is not the PR head (${old}) after 60 s; GitHub has the branch at ${pushed}`
    ])
    expect(got.views).toHaveLength(13)
    expect(got.statuses).toEqual([])
  })

  it('does not wait when the branch is at another commit: the head really moved', () => {
    const { old, third, pushed, moveBranch, mark } = setup()
    moveBranch(third)
    const got = mark([old])
    expect(got.status).toBe(5)
    expect(got.err).toBe(`bump-reread: ${pushed} is not the PR head (${old}) and not the branch head (${third})\n`)
    expect(got.views).toHaveLength(1)
    expect(got.statuses).toEqual([])
  })

  it('does not wait: exit 5 when the branch is not on GitHub, exit 1 when it cannot be read', () => {
    const { old, pushed, checkout, mark } = setup()
    git(checkout, 'push', '-q', 'origin', `:refs/heads/${BRANCH}`)
    const gone = mark([old])
    expect(gone.status).toBe(5)
    expect(gone.err).toBe(`bump-reread: ${pushed} is not the PR head (${old}) and not the branch head (no such branch)\n`)
    expect(gone.views).toHaveLength(1)

    git(checkout, 'remote', 'set-url', 'origin', join(checkout, 'no-such-repo'))
    const unreadable = mark([old])
    // Not exit 5: that says the head moved and voids the review, but nothing is known about the branch. `mark` can be run again.
    expect(unreadable.status).toBe(1)
    expect(unreadable.err).toMatch(/^bump-reread: /)
    expect(unreadable.err).toContain('no-such-repo') // git's own message, not a refusal of the sha
    expect(unreadable.err).not.toContain('is not the PR head')
    expect(unreadable.views).toHaveLength(1)
    expect([...gone.statuses, ...unreadable.statuses]).toEqual([])
  })
})
