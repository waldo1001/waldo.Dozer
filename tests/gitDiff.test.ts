import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { rmGitTree } from './fakes/rmGitTree'
import type { DiffFile, SpaceDiff } from '../src/shared/contracts'

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined }, BrowserWindow: { getAllWindows: () => [] } }))
import { spaceDiff } from '../src/main/git/diff'
import { runGit } from '../src/main/git/run'

const dirs: string[] = []
function temp(): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-gitdiff-')))
  dirs.push(d)
  return d
}
afterAll(() => {
  for (const d of dirs) rmGitTree(d)
})

const ID = ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid']
function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', [...ID, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}
function repo(): string {
  const d = temp()
  git(d, 'init', '-q', '-b', 'main')
  writeFileSync(join(d, 'a.ts'), 'a\n')
  writeFileSync(join(d, 'b.ts'), 'b\n')
  git(d, 'add', '.')
  git(d, 'commit', '-qm', 'one')
  return d
}
/** A clone of a repo: its commits are on a remote-tracking branch. */
function clone(): string {
  const origin = repo()
  const d = temp()
  git(d, 'clone', '-q', origin, 'c')
  return join(d, 'c')
}
function commit(d: string, file: string, text: string, message = `edit ${file}`): void {
  writeFileSync(join(d, file), text)
  git(d, 'add', file)
  git(d, 'commit', '-qm', message)
}
// The tests pass the PATH explicitly: they never start the login shell.
const run: typeof runGit = (cwd, args, opts) => runGit(cwd, args, opts, { path: process.env['PATH'] })
const deps = { run }
type Ok = Exclude<SpaceDiff, { error: string }>
async function diff(d: string): Promise<Ok> {
  const result = await spaceDiff(d, deps)
  if ('error' in result) throw new Error(result.error)
  return result
}
const byPath = (files: DiffFile[], path: string): DiffFile => files.find((f) => f.path === path) as DiffFile

describe('spaceDiff uncommitted', () => {
  it('D1 modified, deleted, untracked with their statuses and patches', async () => {
    const d = repo()
    writeFileSync(join(d, 'a.ts'), 'a\nmore\n')
    unlinkSync(join(d, 'b.ts'))
    writeFileSync(join(d, 'c.ts'), 'one\ntwo\n')
    const result = await diff(d)
    expect(result.uncommitted.map((f) => [f.path, f.status]).sort()).toEqual([['a.ts', 'M'], ['b.ts', 'D'], ['c.ts', '?']])
    expect(byPath(result.uncommitted, 'c.ts').patch).toBe('@@ -0,0 +1,2 @@\n+one\n+two\n')
    expect(byPath(result.uncommitted, 'a.ts').patch.startsWith('@@ ')).toBe(true)
    expect(byPath(result.uncommitted, 'a.ts').patch).toContain('+more')
    expect(result.notPushed).toEqual([])
    expect(result.truncated).toBe(false)
  })

  it('D1b a rename is one R entry with its old path', async () => {
    const d = repo()
    git(d, 'mv', 'a.ts', 'z.ts')
    const result = await diff(d)
    expect(result.uncommitted).toHaveLength(1)
    expect(result.uncommitted[0]).toMatchObject({ path: 'z.ts', oldPath: 'a.ts', status: 'R' })
  })

  it('D2 binary files carry no patch', async () => {
    const d = repo()
    writeFileSync(join(d, 'bin.dat'), Buffer.from([1, 0, 2, 0]))
    git(d, 'add', 'bin.dat')
    git(d, 'commit', '-qm', 'bin')
    writeFileSync(join(d, 'bin.dat'), Buffer.from([9, 0, 8, 0, 7]))
    writeFileSync(join(d, 'new.dat'), Buffer.from([0, 1, 2]))
    const result = await diff(d)
    for (const path of ['bin.dat', 'new.dat']) {
      const file = byPath(result.uncommitted, path)
      expect(file.binary).toBe(true)
      expect(file.patch).toBe('')
    }
  })

  it('D3 a file over 3,000 patch lines is too large and has no patch', async () => {
    const d = repo()
    writeFileSync(join(d, 'a.ts'), Array.from({ length: 3001 }, (_, i) => `line ${i}`).join('\n') + '\n')
    const file = byPath((await diff(d)).uncommitted, 'a.ts')
    expect(file.tooLarge).toBeGreaterThan(3000)
    expect(file.patch).toBe('')
    expect(file.binary).toBe(false)
  })

  it('D3b a file with a normal patch has tooLarge null', async () => {
    const d = repo()
    writeFileSync(join(d, 'a.ts'), 'x\n')
    expect(byPath((await diff(d)).uncommitted, 'a.ts').tooLarge).toBeNull()
  })

  it('D4 501 untracked files are cut at 500 and flagged truncated', async () => {
    const d = repo()
    for (let i = 0; i < 501; i++) writeFileSync(join(d, `f${String(i).padStart(3, '0')}.txt`), 'x\n')
    const result = await diff(d)
    expect(result.uncommitted).toHaveLength(500)
    expect(result.truncated).toBe(true)
  })

  it('D6 unborn repo: a staged file diffs against the empty tree as A', async () => {
    const d = temp()
    git(d, 'init', '-q', '-b', 'main')
    writeFileSync(join(d, 's.ts'), 's\n')
    git(d, 'add', 's.ts')
    const result = await diff(d)
    expect(result.uncommitted.map((f) => [f.path, f.status])).toEqual([['s.ts', 'A']])
    expect(byPath(result.uncommitted, 's.ts').patch).toContain('+s')
    expect(result.notPushed).toEqual([])
    expect(result.ahead).toBe(0)
  })
})

describe('spaceDiff not pushed', () => {
  it('D5 52 local commits: the 50 newest, newest first, 2 older not shown', async () => {
    const d = clone()
    for (let i = 1; i <= 52; i++) commit(d, `f${i}.ts`, `${i}\n`, `commit ${i}`)
    const result = await diff(d)
    expect(result.ahead).toBe(52)
    expect(result.notPushed).toHaveLength(50)
    expect(result.olderNotShown).toBe(2)
    const first = result.notPushed[0]
    expect(first?.subject).toBe('commit 52')
    expect(first?.short.length).toBeGreaterThan(3)
    expect(first?.hash).toMatch(/^[0-9a-f]{40}$/)
    expect(first?.author).toBe('T')
    expect(first?.date).toMatch(/^\d{4}-\d\d-\d\dT/)
    expect(first?.files.map((f) => [f.path, f.status])).toEqual([['f52.ts', 'A']])
    expect(first?.files[0]?.patch).toContain('+52')
    expect(result.notPushed[49]?.subject).toBe('commit 3')
    // 52 sequential `git commit` calls: a slow git start-up (Windows, antivirus on the runner's work folder) can exceed the default 30 s.
  }, 120_000)

  it('D6b no remote: no Not pushed section', async () => {
    const d = repo()
    commit(d, 'a.ts', 'new\n')
    const result = await diff(d)
    expect(result.notPushed).toEqual([])
    expect(result.ahead).toBe(0)
    expect(result.olderNotShown).toBe(0)
  })
})

describe('spaceDiff hardening', () => {
  it('D7 neither diff.external nor a textconv runs', async () => {
    const d = repo()
    const marker = join(temp(), 'ext-ran')
    const marker2 = join(temp(), 'textconv-ran')
    const script = (name: string, file: string): string => {
      const path = join(temp(), name)
      writeFileSync(path, `#!/bin/sh\ntouch '${file}'\ncat "$1"\n`)
      chmodSync(path, 0o755)
      return path
    }
    commit(d, 'doc.txt', 'one\n')
    writeFileSync(join(d, '.gitattributes'), '*.txt diff=x\n')
    git(d, 'config', 'diff.external', script('ext.sh', marker))
    git(d, 'config', 'diff.x.textconv', script('conv.sh', marker2))
    writeFileSync(join(d, 'doc.txt'), 'two\n')
    writeFileSync(join(d, 'a.ts'), 'changed\n')
    const result = await diff(d)
    expect(result.uncommitted.map((f) => f.path).sort()).toEqual(['.gitattributes', 'a.ts', 'doc.txt'])
    expect(existsSync(marker)).toBe(false)
    expect(existsSync(marker2)).toBe(false)
  })
})

describe('spaceDiff hardening of git log', () => {
  it('D7b a signed unpushed commit never runs gpg.program (log.showSignature)', async () => {
    const d = clone()
    commit(d, 'f.ts', 'x\n', 'to sign')
    // Hand-made gpgsig header: the commit text of HEAD with a fake signature after the committer line.
    const text = git(d, 'cat-file', 'commit', 'HEAD')
    const at = text.indexOf('\n\n')
    const signed = `${text.slice(0, at)}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n fake\n -----END PGP SIGNATURE-----${text.slice(at)}`
    const sha = execFileSync('git', ['hash-object', '-t', 'commit', '-w', '--stdin'], { cwd: d, input: signed, encoding: 'utf8' }).trim()
    git(d, 'update-ref', 'HEAD', sha)
    const marker = join(temp(), 'gpg-ran')
    const script = join(temp(), 'gpg.sh')
    writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\nexit 1\n`)
    chmodSync(script, 0o755)
    git(d, 'config', 'log.showSignature', 'true')
    git(d, 'config', 'gpg.program', script)
    const result = await diff(d)
    expect(result.notPushed.map((c) => c.subject)).toEqual(['to sign'])
    expect(existsSync(marker)).toBe(false)
  })
})

describe('spaceDiff quoted names', () => {
  // Windows forbids a double quote, a backslash and a tab in file names
  it.skipIf(process.platform === 'win32')('D9 a file name with a double quote, a backslash or a tab is listed with its real name', async () => {
    const d = repo()
    const names = ['q"x.ts', 'back\\slash.ts', 'tab\tname.ts']
    for (const n of names) {
      writeFileSync(join(d, n), 'one\n')
    }
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'names')
    for (const n of names) writeFileSync(join(d, n), 'two\n')
    const result = await diff(d)
    expect(result.uncommitted.map((f) => f.path).sort()).toEqual([...names].sort())
    for (const f of result.uncommitted) expect(f.patch).toContain('+two')
  })

  it.skipIf(process.platform === 'win32')('D9b a renamed file with a quote in both names, and one in a commit', async () => {
    const d = clone()
    writeFileSync(join(d, 'old"a.ts'), 'content that is long enough to be a rename\nline 2\nline 3\n')
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'add')
    git(d, 'mv', 'old"a.ts', 'new"b.ts')
    const result = await diff(d)
    expect(result.uncommitted).toHaveLength(1)
    expect(result.uncommitted[0]).toMatchObject({ path: 'new"b.ts', oldPath: 'old"a.ts', status: 'R' })
    expect(result.notPushed[0]?.files.map((f) => f.path)).toEqual(['old"a.ts'])
  })

  it('D9c non-ASCII names stay readable', async () => {
    const d = repo()
    writeFileSync(join(d, 'é.ts'), 'one\n')
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'accent')
    writeFileSync(join(d, 'é.ts'), 'two\n')
    expect((await diff(d)).uncommitted.map((f) => f.path)).toEqual(['é.ts'])
  })
})

describe('spaceDiff errors', () => {
  it('D8 not a repo, and git missing', async () => {
    const result = await spaceDiff(temp(), deps)
    expect(result).toMatchObject({ error: expect.stringMatching(/^git failed: .*not a git repository/i) })
    const missing = await spaceDiff(temp(), { run: async () => ({ kind: 'missing' }) })
    expect(missing).toEqual({ error: 'git not found' })
  })
})
