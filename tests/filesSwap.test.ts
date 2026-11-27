import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createFilesService, type FilesService } from '../src/main/files/service'
import type { SessionSummary } from '../src/shared/contracts'

/**
 * Slice 17b, FIX round 1 (F4): a folder on the way swapped for a link between the check and the open. `O_NOFOLLOW` covers only the last
 * component, so the service compares the open file with the path again, after the open and after the read. The swap here is a hook on
 * the injected `fs` (deterministic, no timing, no second process); a FAKE home and temp dirs only, never a real ~/.ssh.
 *
 * Residual, stated plainly: Node has no `openat`, so a swap out and back that lands inside the window between the recheck and the end of
 * the read stays possible; and `shell.openPath` takes a path, so a swap after the recheck opens whatever is there.
 */

let root: string
let home: string
let project: string
let calls: string[]
let swapped: boolean

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-swap-')))
  home = join(root, 'home')
  project = join(root, 'proj')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

beforeEach(() => {
  rmSync(project, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
  mkdirSync(join(project, 'dir1'), { recursive: true })
  mkdirSync(join(project, '.git'), { recursive: true })
  mkdirSync(join(home, '.ssh', 'sub'), { recursive: true })
  mkdirSync(join(home, '.ssh', 'gitsub'), { recursive: true })
  writeFileSync(join(project, 'dir1', 'f.txt'), 'DECOY\n')
  writeFileSync(join(home, '.ssh', 'sub', 'f.txt'), 'KEY-SUB\n')
  writeFileSync(join(home, '.ssh', 'gitsub', 'HEAD'), 'ref: refs/heads/KEY-SUB\n')
  writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n')
  calls = []
  swapped = false
})

/** Replaces `<project>/<name>` by a link to `target` (the folder moves aside), and back. */
function swapOut(name: string, target: string): void {
  renameSync(join(project, name), join(project, `${name}.orig`))
  symlinkSync(target, join(project, name))
}
function swapBack(name: string): void {
  rmSync(join(project, name), { force: true })
  renameSync(join(project, `${name}.orig`), join(project, name))
}

type Hooks = { beforeOpen?: (path: string) => void; afterOpen?: (path: string) => void; afterRead?: () => void }

function service(hooks: Hooks): FilesService {
  const hooked = {
    ...nodeFs,
    openSync: ((path: string, ...rest: unknown[]) => {
      if (!swapped) hooks.beforeOpen?.(path)
      const fd = (nodeFs.openSync as (...a: unknown[]) => number)(path, ...rest)
      if (!swapped) hooks.afterOpen?.(path)
      return fd
    }) as typeof nodeFs.openSync,
    readSync: ((...args: unknown[]) => {
      const n = (nodeFs.readSync as (...a: unknown[]) => number)(...args)
      hooks.afterRead?.()
      return n
    }) as typeof nodeFs.readSync
  }
  return createFilesService({
    manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [] },
    accounts: () => [],
    home,
    claunesHome: join(root, 'claunes'),
    shell: { openPath: async (p) => (calls.push(`open:${p}`), ''), showItemInFolder: (p) => void calls.push(`reveal:${p}`) },
    fs: hooked,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

const NOT_PART = 'not part of this session'
const file = () => join(project, 'dir1', 'f.txt')
const toRefused = () => {
  swapped = true
  swapOut('dir1', join(home, '.ssh', 'sub'))
}

describe('F4: an intermediate folder swapped for a link between the check and the open', () => {
  it('read: a folder on the way becomes a link to a refused folder at the moment of the open: refused, nothing returned', async () => {
    const preview = service({ beforeOpen: (p) => p.endsWith('f.txt') && toRefused() }).read('s1', file())
    await expect(preview).rejects.toThrow(NOT_PART)
  })
  it('read: swapped out for the open and back at once (the path looks fine again): the identity of the open file gives it away', async () => {
    const preview = service({
      beforeOpen: (p) => p.endsWith('f.txt') && toRefused(),
      afterOpen: (p) => p.endsWith('f.txt') && swapBack('dir1')
    }).read('s1', file())
    await expect(preview).rejects.toThrow(NOT_PART)
  })
  // Windows cannot rename a folder while a file inside it is open (EPERM), so this swap cannot happen there
  it.skipIf(process.platform === 'win32')('read: swapped after the bytes were read: the content is discarded', async () => {
    let reads = 0
    const preview = service({ afterRead: () => (reads++ === 0 ? toRefused() : undefined) }).read('s1', file())
    await expect(preview).rejects.toThrow(NOT_PART)
  })
  it('read: no swap, the same file reads as before', async () => {
    expect(await service({}).read('s1', file())).toMatchObject({ kind: 'text', text: 'DECOY\n' })
  })
  it('open: the same swap refuses and the shell is never called', async () => {
    const opening = service({ beforeOpen: (p) => p.endsWith('f.txt') && toRefused() }).open('s1', file())
    await expect(opening).rejects.toThrow(NOT_PART)
    expect(calls).toEqual([])
  })
  it('open: no swap, the shell is called once', async () => {
    await service({}).open('s1', file())
    expect(calls).toEqual([`open:${file()}`])
  })
  it('environment: .git swapped for a link to a refused folder at the open gives no branch', async () => {
    const env = await service({
      beforeOpen: (p) => {
        if (!p.endsWith('HEAD')) return
        swapped = true
        swapOut('.git', join(home, '.ssh', 'gitsub'))
      }
    }).environment('s1')
    expect(env.branch).toBeNull()
  })
  it('environment: no swap still gives the branch', async () => {
    expect((await service({}).environment('s1')).branch).toBe('main')
  })
})
