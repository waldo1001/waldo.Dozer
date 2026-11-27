import * as nodeFs from 'node:fs'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isOpenable } from '../src/main/files/boundary'
import { createFilesService } from '../src/main/files/service'
import type { SessionSummary } from '../src/shared/contracts'

let root: string
let project: string
let calls: string[]

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-open-')))
  project = join(root, 'proj')
  mkdirSync(project, { recursive: true })
  mkdirSync(join(root, 'vault'))
  writeFileSync(join(project, 'note.txt'), 'hi')
  writeFileSync(join(project, 'run.command'), 'echo')
  writeFileSync(join(project, 'tool.bin'), 'x')
  chmodSync(join(project, 'tool.bin'), 0o755)
  writeFileSync(join(root, 'vault', 'token'), 'tok')
  symlinkSync(join(project, 'run.command'), join(project, 'alias.txt'))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

function svc(openError = '') {
  calls = []
  return createFilesService({
    manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [] },
    accounts: () => [{ configDir: join(root, 'vault') }],
    home: join(root, 'home'),
    claunesHome: join(root, 'ch'),
    shell: { openPath: async (p) => (calls.push(`open:${p}`), openError), showItemInFolder: (p) => void calls.push(`reveal:${p}`) },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
}

describe('isOpenable (P3)', () => {
  const file = (mode: number) => ({ mode: 0o100000 | mode })
  it('plain files open', () => {
    expect(isOpenable(file(0o644), 'a.txt')).toEqual({ openable: true, reason: null })
    expect(isOpenable(file(0o644), 'a.html').openable).toBe(true)
  })
  it('any execute bit refuses', () => {
    expect(isOpenable(file(0o744), 'a.txt').openable).toBe(false)
    expect(isOpenable(file(0o601), 'a.txt').openable).toBe(false)
    expect(isOpenable(file(0o744), 'a.txt').reason).toMatch(/runs|execut/i)
  })
  it.each(['.app', '.command', '.tool', '.terminal', '.sh', '.zsh', '.bash', '.pkg', '.mpkg', '.dmg', '.scpt', '.workflow', '.webloc', '.inetloc', '.fileloc', '.jar', '.url', '.py', '.rb', '.pl', '.php'])('the %s type refuses, any case', (ext) => {
    expect(isOpenable(file(0o644), `x${ext}`).openable).toBe(false)
    expect(isOpenable(file(0o644), `X${ext.toUpperCase()}`).openable).toBe(false)
  })
})

describe('files.open and files.reveal', () => {
  it('a .txt opens once, through the shell, on its real path', async () => {
    const s = svc()
    await s.open('s1', join(project, 'note.txt'))
    expect(calls).toEqual([`open:${join(project, 'note.txt')}`])
  })
  it('a .command file is openable: false, open throws, nothing recorded', async () => {
    const s = svc()
    expect(await s.read('s1', join(project, 'run.command'))).toMatchObject({ openable: false })
    expect((await s.read('s1', join(project, 'run.command'))).openRefusedReason).toBeTruthy()
    await expect(s.open('s1', join(project, 'run.command'))).rejects.toThrow()
    expect(calls).toEqual([])
  })
  // The execute bit does not exist on Windows (Node reports 0o666); the Windows Open guard is slice 115
  it.skipIf(process.platform === 'win32')('an executable is openable: false, open throws, nothing recorded', async () => {
    const s = svc()
    expect(await s.read('s1', join(project, 'tool.bin'))).toMatchObject({ openable: false })
    await expect(s.open('s1', join(project, 'tool.bin'))).rejects.toThrow()
    expect(calls).toEqual([])
  })
  it('a symlink to a .command is judged by its target', async () => {
    const s = svc()
    await expect(s.open('s1', join(project, 'alias.txt'))).rejects.toThrow()
    expect(calls).toEqual([])
  })
  it('reveal of a launchable file still works', async () => {
    const s = svc()
    await s.reveal('s1', join(project, 'run.command'))
    expect(calls).toEqual([`reveal:${join(project, 'run.command')}`])
  })
  it('reveal of the project folder works', async () => {
    const s = svc()
    await s.reveal('s1', project)
    expect(calls).toEqual([`reveal:${project}`])
  })
  it('open and reveal on a refused path throw and record nothing', async () => {
    const s = svc()
    await expect(s.reveal('s1', join(root, 'vault', 'token'))).rejects.toThrow(/not part of this session/i)
    await expect(s.open('s1', join(root, 'vault', 'token'))).rejects.toThrow(/not part of this session/i)
    expect(calls).toEqual([])
  })
  it('open on a missing file or a folder throws', async () => {
    const s = svc()
    await expect(s.open('s1', join(project, 'gone.txt'))).rejects.toThrow()
    await expect(s.open('s1', project)).rejects.toThrow()
    expect(calls).toEqual([])
  })
  it('the shell error text is thrown', async () => {
    await expect(svc('no app for this file').open('s1', join(project, 'note.txt'))).rejects.toThrow('no app for this file')
  })
})
