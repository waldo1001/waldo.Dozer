import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { allowedPush, argvChangeIsCommentOnly, argvKeys, cleanHeadRefusal, isClaudeBump, markArgs, tripwireStrings } from '../scripts/lib/bumpReread.mjs'
import { rmGitTree } from './fakes/rmGitTree'
import { tagLikeBranch, tagMainWhereItWas } from './fakes/tagLikeBranch'

// Slice 226: the automated re-read of a Claude bump. Temp dirs, scratch git repos and a fake `gh`; no network, no install, no `claude`.
const SCRIPT = resolve(__dirname, '../scripts/bump-reread.mjs')
const made: string[] = []
const temp = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'bump-reread-test-')))
  made.push(dir)
  return dir
}
// The scratch repos hold git objects, which git makes read-only; Windows refuses to unlink those (EPERM), so rmGitTree clears the bit first.
afterEach(() => {
  for (const dir of made.splice(0)) rmGitTree(dir)
})

const OLD = `/**
 * Read for 0.3.355.
 */
// pinned to 0.3.355
const ARGV_KEYS = new Set<string>([
  'settings', // 0.3.355 form
  'model'
])
export const url = 'http://x' // 0.3.355
`
/** A full-context unified diff of one file, as \`git diff -U100000\` prints it: every line of both sides, in one hunk. */
function fullDiff(before: string, after: string): string {
  const dir = temp()
  writeFileSync(join(dir, 'a'), before)
  writeFileSync(join(dir, 'b'), after)
  return spawnSync('git', ['diff', '--no-index', '-U100000', 'a', 'b'], { cwd: dir, encoding: 'utf8' }).stdout
}

describe('allowedPush', () => {
  it('allows the re-read files and lists every other file', () => {
    expect(allowedPush(['docs/SDK-FACTS.md', 'tests/argvSecrets.test.ts'])).toEqual({ ok: true, refused: [] })
    expect(allowedPush(['docs/SDK-FACTS.md', 'src/main/sessions/manager.ts'])).toEqual({ ok: false, refused: ['src/main/sessions/manager.ts'] })
    expect(allowedPush(['src/main/setups/argv.ts', 'docs/CODEX-FACTS.md']).ok).toBe(true)
  })
})

describe('argvChangeIsCommentOnly', () => {
  it('is true for a diff that changes only comments', () => {
    const after = OLD.replaceAll('0.3.355', '0.3.357').replace(' * Read for', ' * Read again (slice 226) for')
    expect(argvChangeIsCommentOnly(fullDiff(OLD, after))).toBe(true)
    expect(argvChangeIsCommentOnly('')).toBe(true)
  })

  it('is false for a changed mapping', () => {
    expect(argvChangeIsCommentOnly(fullDiff(OLD, OLD.replace("'settings',", "'--settings',")))).toBe(false)
  })

  it('is false for code hidden behind a comment marker inside a string or a regex, and for a broken file', () => {
    expect(argvChangeIsCommentOnly(fullDiff(OLD, OLD.replace("'http://x'", "'http://y'")))).toBe(false)
    const re = `${OLD}export const re = /[/*]/\n`
    expect(argvChangeIsCommentOnly(fullDiff(re, re.replace('/[/*]/', '/[/*x]/')))).toBe(false)
    expect(argvChangeIsCommentOnly(fullDiff(OLD, `${OLD}/* never closed\n`))).toBe(false)
  })

  it('is false for a changed code line after a comment with non-ASCII characters', () => {
    // The parser's comment offsets must count like the string's: byte offsets would eat the code behind these comments.
    for (const comment of ['/* é→é→é→é→é→é→ */ ', '// é→é→é→é→é→é→\n']) {
      const before = `${comment}const x = 1\n// é→\nconst y = 2\n`
      expect(argvChangeIsCommentOnly(fullDiff(before, before.replace('x = 1', 'x = 3')))).toBe(false)
      expect(argvChangeIsCommentOnly(fullDiff(before, before.replace('é→é→é→é→é→é→', 'é→')))).toBe(true)
    }
  })

  it('is false for a diff with less than the full file', () => {
    expect(argvChangeIsCommentOnly('@@ -3,1 +3,1 @@\n-// a\n+// b\n')).toBe(false)
  })
})

describe('isClaudeBump', () => {
  const pr = { author: 'app/github-actions', headRefName: 'agents/claude-0.3.357', isCrossRepository: false }
  it('takes the bump bot\'s Claude branch only', () => {
    expect(isClaudeBump(pr)).toBe(true)
    expect(isClaudeBump({ ...pr, isCrossRepository: true })).toBe(false)
    expect(isClaudeBump({ ...pr, headRefName: 'agents/codex-0.180.0' })).toBe(false)
    expect(isClaudeBump({ ...pr, author: 'someone' })).toBe(false)
  })

  it('refuses a head that already holds another file than a bump writes', () => {
    expect(cleanHeadRefusal(['package.json', 'package-lock.json'])).toBeNull()
    expect(cleanHeadRefusal(['package.json', 'src/main/x.ts'])).toContain('src/main/x.ts')
    expect(cleanHeadRefusal([])).not.toBeNull()
  })
})

describe('markArgs', () => {
  const head = 'a'.repeat(40)
  it('throws when the sha is not the PR head', () => {
    expect(() => markArgs({ sha: 'b'.repeat(40), head, verdict: 'LAND' })).toThrow('not the PR head')
  })

  it('posts success for LAND and failure with the reason for BLOCK and STOP', () => {
    expect(markArgs({ sha: head, head, verdict: 'LAND' })).toEqual([
      'api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${head}`, '-f', 'state=success', '-f', 'context=dozer/claude-reread', '-f', 'description=LAND by dozer-reviewer'
    ])
    expect(markArgs({ sha: head, head, verdict: 'BLOCK', reason: 'x'.repeat(200) })).toContain('state=failure')
    expect(markArgs({ sha: head, head, verdict: 'STOP', reason: 'a mapping changed' })).toContain('description=STOP: a mapping changed')
    expect((markArgs({ sha: head, head, verdict: 'BLOCK', reason: 'x'.repeat(200) }).at(-1) ?? '').length).toBeLessThanOrEqual('description='.length + 140)
  })
})

describe('the files of the repo it reads', () => {
  const root = resolve(__dirname, '..')
  it('takes the pinned strings of the tripwire and the keys of ARGV_KEYS', () => {
    const strings = tripwireStrings(readFileSync(join(root, 'tests/argvSecrets.test.ts'), 'utf8'))
    expect(strings.length).toBe(7)
    expect(strings).toContain('settings:b_?void 0:jp')
    const keys = argvKeys(readFileSync(join(root, 'src/main/setups/argv.ts'), 'utf8'))
    expect(keys).toContain('mcpServers')
    expect(keys).toContain('canUseTool')
    expect(keys).not.toContain('cwd')
  })
})

/** A scratch repo on branch `reread` that tracks `origin/agents/claude-0.3.357`, as the skill's worktree tracks the PR branch. */
function scratchRepo(): { dir: string; write: (file: string, text: string) => void; git: (...args: string[]) => string; check: () => { status: number | null; out: string } } {
  const dir = temp()
  const git = (...args: string[]): string => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(r.stderr)
    return r.stdout
  }
  const write = (file: string, text: string): void => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  git('init', '-q', '-b', 'bump')
  write('docs/SDK-FACTS.md', 'facts\n')
  write('src/main/setups/argv.ts', OLD)
  write('package.json', '{}\n')
  git('add', '-A')
  git('commit', '-qm', 'bump')
  git('remote', 'add', 'origin', '.')
  for (const ref of ['agents/claude-0.3.357', 'main']) git('update-ref', `refs/remotes/origin/${ref}`, 'HEAD')
  git('checkout', '-q', '--track', '-b', 'reread', 'origin/agents/claude-0.3.357')
  const check = (): { status: number | null; out: string } => {
    const r = spawnSync(process.execPath, [SCRIPT, 'check-push', dir], { encoding: 'utf8' })
    return { status: r.status, out: r.stdout + r.stderr }
  }
  return { dir, write, git, check }
}

describe('check-push', () => {
  it('allows a committed SDK-FACTS edit and a comment edit of argv.ts', () => {
    const repo = scratchRepo()
    repo.write('docs/SDK-FACTS.md', 'facts\nmore\n')
    repo.write('src/main/setups/argv.ts', OLD.replace('pinned to 0.3.355', 'pinned to 0.3.357'))
    repo.git('commit', '-qam', 're-read')
    expect(repo.check()).toMatchObject({ status: 0 })
  })

  it('exits 4 with one line per refused file: committed, uncommitted and untracked', () => {
    const repo = scratchRepo()
    repo.write('package.json', '{"a":1}\n')
    repo.git('commit', '-qam', 'x')
    repo.write('src/main/setups/argv.ts', OLD.replace("'model'", "'--model'"))
    repo.write('src/new.ts', 'x\n')
    const got = repo.check()
    expect(got.status).toBe(4)
    expect(got.out.trim().split('\n').map((l) => l.split(':')[0]).sort()).toEqual(['package.json', 'src/main/setups/argv.ts', 'src/new.ts'])
  })

  it('sees a committed change that the working folder hides', () => {
    const repo = scratchRepo()
    repo.write('package.json', '{"a":1}\n')
    repo.git('commit', '-qam', 'x')
    repo.write('package.json', '{}\n')
    expect(repo.check().status).toBe(4)
  })

  // Creating a symlink needs a privilege on Windows.
  it.skipIf(process.platform === 'win32')('refuses an allowed path that became a link', () => {
    const repo = scratchRepo()
    rmSync(join(repo.dir, 'docs/SDK-FACTS.md'))
    symlinkSync('../package.json', join(repo.dir, 'docs/SDK-FACTS.md'))
    repo.git('commit', '-qam', 'x')
    expect(repo.check().status).toBe(4)
  })

  it('refuses a branch that tracks main or a local branch, and a local branch named main', () => {
    const repo = scratchRepo()
    repo.write('docs/SDK-FACTS.md', 'facts\nmore\n')
    repo.git('commit', '-qam', 're-read')
    for (const upstream of ['origin/main', 'bump']) {
      repo.git('branch', `--set-upstream-to=${upstream}`)
      expect(repo.check().status).toBe(4)
    }
    repo.git('checkout', '-q', '-B', 'main')
    repo.git('branch', '--set-upstream-to=origin/agents/claude-0.3.357')
    expect(repo.check().status).toBe(4)
  })

  it('refuses a branch that tracks nothing', () => {
    const repo = scratchRepo()
    repo.git('branch', '--unset-upstream')
    expect(repo.check().status).toBe(4)
  })
})

describe('mark', () => {
  const head = 'c'.repeat(40)
  /** A fake `gh`: `pr view` answers the given PR, every call is logged. */
  function run(args: string[], pr: object): { status: number | null; calls: string[][] } {
    const dir = temp()
    const gh = join(dir, 'gh.mjs')
    const log = join(dir, 'log')
    writeFileSync(
      gh,
      `import { appendFileSync } from 'node:fs'\nconst a = process.argv.slice(2)\nappendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n')\nif (a[0] === 'pr') process.stdout.write(${JSON.stringify(JSON.stringify(pr))})\n`
    )
    // Slice 239b: for a sha that is not the head `mark` asks `origin` for the branch. GIT_DIR gives it a bare repo that is its own origin,
    // so it answers "no such branch" (exit 5) and the real remote of this checkout is never asked.
    const origin = join(dir, 'origin.git')
    for (const git of [['init', '-q', '--bare', origin], ['-C', origin, 'remote', 'add', 'origin', origin]]) expect(spawnSync('git', git).status).toBe(0)
    const env = { ...process.env, BUMP_REREAD_GH: gh, GIT_DIR: origin, GIT_ALLOW_PROTOCOL: 'file' }
    const r = spawnSync(process.execPath, [SCRIPT, 'mark', ...args], { encoding: 'utf8', env })
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : []
    return { status: r.status, calls }
  }
  const pr = { author: { login: 'app/github-actions' }, headRefName: 'agents/claude-0.3.357', isCrossRepository: false, headRefOid: head }

  it('posts the status on the head', () => {
    const got = run(['178', head, '--verdict', 'LAND'], pr)
    expect(got.status).toBe(0)
    expect(got.calls.at(-1)).toContain(`repos/{owner}/{repo}/statuses/${head}`)
  })

  it('exits 5 for another sha, 3 for another PR, 64 for an unknown verdict, and posts nothing', () => {
    for (const [args, view, status] of [
      [['178', 'd'.repeat(40), '--verdict', 'LAND'], pr, 5],
      [['178', head, '--verdict', 'LAND'], { ...pr, headRefName: 'feat/x' }, 3],
      [['178', head, '--verdict', 'FIX'], pr, 64]
    ] as const) {
      const got = run([...args], view)
      expect(got.status).toBe(status)
      expect(got.calls.filter((c) => c[0] === 'api')).toEqual([])
    }
  })
})

// The fake npm is a shell script.
describe.skipIf(process.platform === 'win32')('prepare', () => {
  // GIT_DIR points the script's git at a scratch clone of a local origin; the fake npm logs what it is asked to install and stops there.
  function scratch() {
    const dir = temp()
    const origin = join(dir, 'origin.git')
    const work = join(dir, 'work')
    const git = (...args: string[]): string => {
      const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: work, encoding: 'utf8' })
      if (r.status !== 0) throw new Error(r.stderr)
      return r.stdout.trim()
    }
    const pin = (version: string): string => {
      writeFileSync(join(work, 'package.json'), JSON.stringify({ dependencies: { '@anthropic-ai/claude-agent-sdk': version } }))
      writeFileSync(join(work, 'package-lock.json'), JSON.stringify({ packages: {}, version }))
      git('add', '-A')
      git('commit', '-q', '-m', version)
      return git('rev-parse', 'HEAD')
    }
    mkdirSync(work)
    git('init', '-q', '--bare', '-b', 'main', origin)
    git('init', '-q', '-b', 'main')
    git('remote', 'add', 'origin', origin)
    const onMain = (version: string): string => {
      const sha = pin(version)
      git('push', '-q', 'origin', 'main')
      return sha
    }
    const pullRequest = (version: string): string => {
      git('checkout', '-q', '-b', `agents/claude-${version}`)
      const sha = pin(version)
      git('push', '-q', 'origin', 'HEAD:refs/pull/178/head')
      return sha
    }
    return { dir, work, onMain, pullRequest }
  }
  /** What `prepare` asks npm to install first, the old SDK, and what it says. */
  function firstInstall(dir: string, work: string, head: string) {
    const gh = join(dir, 'gh.mjs')
    const pr = { author: { login: 'app/github-actions' }, headRefName: 'agents/claude-0.3.357', isCrossRepository: false, headRefOid: head, files: [{ path: 'package.json' }], state: 'OPEN', baseRefName: 'main' }
    writeFileSync(gh, `process.stdout.write(${JSON.stringify(JSON.stringify(pr))})\n`)
    const bin = join(dir, 'bin')
    const log = join(dir, 'npm.log')
    mkdirSync(bin)
    writeFileSync(join(bin, 'npm'), `#!/bin/sh\necho "$@" >> '${log}'\nexit 1\n`)
    chmodSync(join(bin, 'npm'), 0o755)
    const env = { ...process.env, BUMP_REREAD_GH: gh, GIT_DIR: join(work, '.git'), GIT_ALLOW_PROTOCOL: 'file', TMPDIR: dir, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` }
    const r = spawnSync(process.execPath, [SCRIPT, 'prepare', '178'], { encoding: 'utf8', env })
    return { stderr: r.stderr, install: existsSync(log) ? readFileSync(log, 'utf8') : '' }
  }

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  it('takes the old SDK from the branch main, not from a tag named origin/main', () => {
    const { dir, work, onMain, pullRequest } = scratch()
    onMain('0.3.355')
    const head = pullRequest('0.3.357')
    tagLikeBranch(work, 'origin/main', head)
    const r = firstInstall(dir, work, head)
    expect(r.stderr).not.toContain('does not change @anthropic-ai/claude-agent-sdk')
    expect(r.install).toMatch(/^install .* @anthropic-ai\/claude-agent-sdk@0\.3\.355\n$/)
  })

  // The source of a fetch is a short name too: `git fetch origin main` takes a tag `main` of origin and leaves the branch main as it was.
  it('fetches the branch main, not a tag named main: the old SDK is the one of the new main', () => {
    const { dir, work, onMain, pullRequest } = scratch()
    const old = onMain('0.3.353')
    onMain('0.3.355')
    const head = pullRequest('0.3.357')
    tagMainWhereItWas(work, old)
    expect(firstInstall(dir, work, head).install).toMatch(/^install .* @anthropic-ai\/claude-agent-sdk@0\.3\.355\n$/)
  })
})
