import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tagLikeBranch } from './fakes/tagLikeBranch'

const SCRIPT = resolve(__dirname, '../scripts/worktree-done.mjs')
const dirs: string[] = []
const children: ChildProcess[] = []

afterEach(() => {
  for (const c of children.splice(0)) c.kill()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

/** A bare origin, a main checkout and one worktree on the branch feat/x; `gh` is a fake that prints `prs` for any call. */
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-wtdone-')))
  dirs.push(root)
  const repo = join(root, 'repo')
  const wt = join(root, 'wt')
  const bin = join(root, 'bin')
  mkdirSync(bin)
  git(root, 'init', '-q', '--bare', '-b', 'main', 'origin.git')
  git(root, 'clone', '-q', 'origin.git', 'repo')
  git(repo, 'checkout', '-q', '-B', 'main')
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\nbuilds/\n*.log\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'first')
  git(repo, 'push', '-q', 'origin', 'main')
  git(repo, 'worktree', 'add', '-q', '-b', 'feat/x', wt, 'origin/main')
  const gh = (prs: unknown, status = 0): void => {
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify(prs)}\nJSON\nexit ${status}\n`)
    chmodSync(join(bin, 'gh'), 0o755)
  }
  gh([])
  const run = (args: string[], cwd = repo) =>
    spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` } })
  const commit = (): string => {
    writeFileSync(join(wt, 'work.txt'), 'work')
    git(wt, 'add', '.')
    git(wt, 'commit', '-qm', 'work')
    return git(wt, 'rev-parse', 'HEAD')
  }
  return { repo, wt, gh, run, commit }
}

const merged = (sha: string) => ({ number: 7, merged_at: '2026-12-28T10:00:00Z', head: { sha }, base: { ref: 'main' } })

// Uses lsof and a /bin/sh fake for gh; the script itself refuses on Windows.
describe.skipIf(process.platform === 'win32')('scripts/worktree-done.mjs', () => {
  it('removes a merged worktree together with its build output', () => {
    const s = setup()
    mkdirSync(join(s.wt, 'builds/20261228-100000'), { recursive: true })
    writeFileSync(join(s.wt, 'builds/20261228-100000/app'), 'x')
    const r = s.run([s.wt])
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(existsSync(s.wt)).toBe(false)
    expect(git(s.repo, 'worktree', 'list')).not.toContain(s.wt)
  })

  it('--check says it can go and removes nothing', () => {
    const s = setup()
    const r = s.run(['--check', s.wt])
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('can go')
    expect(existsSync(s.wt)).toBe(true)
  })

  it('accepts a rebased or squashed merge only when the PR head is this very commit', () => {
    const s = setup()
    const sha = s.commit()
    s.gh([merged('0'.repeat(40))])
    expect(s.run([s.wt]).status).toBe(1)
    s.gh([{ ...merged(sha), merged_at: null }])
    expect(s.run([s.wt]).status).toBe(1)
    s.gh([{ ...merged(sha), base: { ref: 'other' } }])
    expect(s.run([s.wt]).status).toBe(1)
    expect(existsSync(s.wt)).toBe(true)
    s.gh([merged(sha)])
    const r = s.run([s.wt])
    expect(r.stdout).toContain('PR 7')
    expect(existsSync(s.wt)).toBe(false)
  })

  it('refuses when the commits are not merged, also when gh fails', () => {
    const s = setup()
    s.commit()
    expect(s.run([s.wt]).stderr).toContain('not merged')
    s.gh({ message: 'No commit found' }, 1)
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('not merged')
    expect(existsSync(s.wt)).toBe(true)
  })

  // Decision 2694: git takes the short name `origin/main` for a tag of that name before it looks at the branch.
  it('refuses when the commits are only in a tag named origin/main, not in the branch', () => {
    const s = setup()
    tagLikeBranch(s.repo, 'origin/main', s.commit())
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('not merged')
    expect(existsSync(s.wt)).toBe(true)
  })

  it('refuses uncommitted and untracked files, also when git is set to hide untracked ones', () => {
    const s = setup()
    git(s.repo, 'config', 'status.showUntrackedFiles', 'no')
    writeFileSync(join(s.wt, 'new.txt'), 'x')
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('new.txt')
    rmSync(join(s.wt, 'new.txt'))
    writeFileSync(join(s.wt, '.gitignore'), 'node_modules/\nbuilds/\n*.log\n#\n')
    expect(s.run([s.wt]).stderr).toContain('.gitignore')
    expect(existsSync(s.wt)).toBe(true)
  })

  it('refuses ignored files that are not build output', () => {
    const s = setup()
    writeFileSync(join(s.wt, 'notes.log'), 'x')
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('notes.log')
    expect(existsSync(s.wt)).toBe(true)
  })

  it('refuses an ignored folder with a build name that is not at the top of the worktree', () => {
    const s = setup()
    mkdirSync(join(s.wt, 'notes/builds'), { recursive: true })
    writeFileSync(join(s.wt, 'notes/builds/plan.md'), 'x')
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('notes/builds/')
    expect(existsSync(s.wt)).toBe(true)
  })

  it.each(['--skip-worktree', '--assume-unchanged'])('refuses a file whose edits git status hides (%s)', (flag) => {
    const s = setup()
    git(s.wt, 'update-index', flag, '.gitignore')
    writeFileSync(join(s.wt, '.gitignore'), 'edited')
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('.gitignore')
    expect(existsSync(s.wt)).toBe(true)
  })

  it('refuses a path lsof prints in another form', () => {
    const s = setup()
    const odd = join(s.wt, '../wt-\u00e9')
    git(s.repo, 'worktree', 'move', s.wt, odd)
    const r = s.run([odd])
    expect(r.status).toBe(1)
    expect(existsSync(odd)).toBe(true)
  })

  it('refuses while a process works in it', async () => {
    const s = setup()
    const child = spawn('sleep', ['30'], { cwd: s.wt, stdio: 'ignore' })
    children.push(child)
    await new Promise((done) => child.once('spawn', done))
    const r = s.run([s.wt])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(String(child.pid))
    expect(existsSync(s.wt)).toBe(true)
  })

  it('refuses the main checkout, a locked worktree and a folder that is no worktree', () => {
    const s = setup()
    expect(s.run([s.repo]).status).toBe(1)
    expect(s.run([join(s.wt, '..')]).status).toBe(1)
    git(s.repo, 'worktree', 'lock', s.wt)
    expect(s.run([s.wt]).stderr).toContain('locked')
    expect(existsSync(s.wt)).toBe(true)
    expect(s.run([]).status).toBe(64)
  })
})
