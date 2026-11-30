import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService, type FilesService } from '../src/main/files/service'
import type { SessionSummary } from '../src/shared/contracts'

/**
 * Slice 17b, review round 2 (F3, F4): a FIFO in a project must not block the main process, and `panel.environment` reads through the
 * same gate as `files.read`. A blocked `open()` cannot be interrupted from JavaScript, so each FIFO test starts a helper that opens
 * the FIFO for writing after GUARD_MS: a regression then unblocks late, returns junk and fails on the elapsed time instead of hanging the suite.
 * Everything is a temp dir with a fake home; the helpers are killed in a finally.
 */

// Windows has no mkfifo, no /dev/zero and no `sh` helper: the FIFO and device tests are POSIX-only
const itPosix = it.skipIf(process.platform === 'win32')
// Load-proof (slice 123): the budget and the writer delay are far apart, so a loaded Mac (3.4 s seen) does not fail a healthy read and a real block still shows
const GUARD_MS = 10_000
const QUICK_MS = 5_000
let root: string
let home: string
let project: string
let helpers: ChildProcess[] = []

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-fifo-')))
  home = join(root, 'home')
  project = join(root, 'proj')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(project, '.git'), { recursive: true })
  writeFileSync(join(home, '.claude', '.credentials.json'), 'ref: refs/heads/LEAKED\n')
})
afterAll(() => {
  for (const helper of helpers) helper.kill('SIGKILL')
  rmSync(root, { recursive: true, force: true })
})

function service(): FilesService {
  return createFilesService({
    manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [] },
    accounts: () => [],
    home,
    claunesHome: join(root, 'claunes'),
    shell: { openPath: async () => '', showItemInFolder: () => undefined },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

/** A FIFO at `path`, plus a delayed writer that would unblock an old-style blocking read with a branch name. */
function fifo(path: string): void {
  execFileSync('mkfifo', [path])
  const helper = spawn('sh', ['-c', `sleep ${GUARD_MS / 1000}; printf 'ref: refs/heads/FROM-FIFO\\n' > '${path}'`], { stdio: 'ignore' })
  helpers.push(helper)
}

async function quickly<T>(run: () => Promise<T>): Promise<T> {
  const start = Date.now()
  const result = await run()
  expect(Date.now() - start).toBeLessThan(QUICK_MS)
  return result
}

describe('F3: panel.environment reads through the gate', () => {
  itPosix('a FIFO at .git/HEAD gives no branch and does not block', async () => {
    fifo(join(project, '.git', 'HEAD'))
    expect(await quickly(() => service().environment('s1'))).toMatchObject({ projectPath: project, branch: null })
    expect(GUARD_MS).toBeGreaterThan(QUICK_MS)
  })
  it('a .git/HEAD link to a refused credentials file gives no branch (nothing of it is read)', async () => {
    const dir = join(root, 'proj-link')
    mkdirSync(join(dir, '.git'), { recursive: true })
    symlinkSync(join(home, '.claude', '.credentials.json'), join(dir, '.git', 'HEAD'))
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: dir } as SessionSummary], loadEvents: async () => [] },
      accounts: () => [{ configDir: join(home, '.claude') }],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    expect((await svc.environment('s1')).branch).toBeNull()
  })
  itPosix('a .git file pointing at a directory whose HEAD is a FIFO gives no branch and does not block', async () => {
    const dir = join(root, 'proj-gitdir')
    const gitdir = join(root, 'elsewhere-git')
    mkdirSync(dir, { recursive: true })
    mkdirSync(gitdir, { recursive: true })
    writeFileSync(join(dir, '.git'), `gitdir: ${gitdir}\n`)
    fifo(join(gitdir, 'HEAD'))
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: dir } as SessionSummary], loadEvents: async () => [] },
      accounts: () => [],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    expect(await quickly(() => svc.environment('s1'))).toMatchObject({ branch: null })
  })
  it('a worktree layout (.git file to a gitdir outside the project) still gives the branch', async () => {
    const dir = join(root, 'proj-worktree')
    const gitdir = join(root, 'main', '.git', 'worktrees', 'wt')
    mkdirSync(dir, { recursive: true })
    mkdirSync(gitdir, { recursive: true })
    writeFileSync(join(gitdir, 'HEAD'), 'ref: refs/heads/feat/wt\n')
    writeFileSync(join(dir, '.git'), `gitdir: ${gitdir}\n`)
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: dir } as SessionSummary], loadEvents: async () => [] },
      accounts: () => [],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    expect((await svc.environment('s1')).branch).toBe('feat/wt')
  })
  itPosix('a .git/HEAD link to /dev/zero gives no branch and reads at most a few KB', async () => {
    const dir = join(root, 'proj-zero')
    mkdirSync(join(dir, '.git'), { recursive: true })
    symlinkSync('/dev/zero', join(dir, '.git', 'HEAD'))
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: dir } as SessionSummary], loadEvents: async () => [] },
      accounts: () => [],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    expect(await quickly(() => svc.environment('s1'))).toMatchObject({ branch: null })
  })
})

describe('F4: a FIFO in the project does not block the preview', () => {
  itPosix('read answers "missing" at once, and open and reveal refuse it', async () => {
    fifo(join(project, 'pipe'))
    const svc = service()
    expect(await quickly(() => svc.read('s1', join(project, 'pipe')))).toMatchObject({ kind: 'none', reason: 'missing' })
    await expect(quickly(() => svc.open('s1', join(project, 'pipe')))).rejects.toThrow()
  })
  itPosix('the decision comes from the opened descriptor, not from an earlier stat of the path', async () => {
    const decoy = join(project, 'decoy.txt')
    writeFileSync(decoy, 'decoy\n')
    const pipe = join(project, 'pipe')
    // a path stat that lies (the file was swapped for a FIFO after the check): only fstat on the descriptor tells the truth
    const lying = { ...nodeFs, statSync: ((path: string, ...rest: unknown[]) => (path === pipe ? nodeFs.statSync(decoy) : (nodeFs.statSync as (...a: unknown[]) => unknown)(path, ...rest))) as typeof nodeFs.statSync }
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [] },
      accounts: () => [],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: lying,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    expect(await quickly(() => svc.read('s1', pipe))).toMatchObject({ kind: 'none', reason: 'missing' })
  })
  it('a link swapped in at the last component after the check is not followed (O_NOFOLLOW)', async () => {
    const target = join(root, 'outside-secret.txt')
    writeFileSync(target, 'LEAKED\n')
    const swapped = join(project, 'swapped.txt')
    symlinkSync(target, swapped)
    // realpath that does not resolve: as if the file became a link right after it was classified
    const unresolved = { ...nodeFs, realpathSync: Object.assign((p: string) => p, { native: (p: string) => p }) } as unknown as typeof nodeFs
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [] },
      accounts: () => [],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: unresolved,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    const preview = await svc.read('s1', swapped)
    expect(preview).toMatchObject({ kind: 'none', reason: 'missing' })
    expect(JSON.stringify(preview)).not.toContain('LEAKED')
  })
  itPosix('the tree lists a FIFO without reading it', async () => {
    const listing = await quickly(() => service().list('s1', project))
    expect(listing.entries.find((e) => e.name === 'pipe')).toMatchObject({ kind: 'file', locked: false })
  })
})
