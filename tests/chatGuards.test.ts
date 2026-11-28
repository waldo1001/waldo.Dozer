import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService, type FilesServiceDeps } from '../src/main/files/service'
import { createTerminalService } from '../src/main/terminal/service'
import type { SessionSummary } from '../src/shared/contracts'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'

/** Slice 45a, B10 (P24, decision 340): main refuses the terminal and the files of a chat, whatever the renderer asks. */

let root: string
let chat: string
let project: string
let configDir: string

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chat-guards-')))
  chat = join(root, 'chat-cwd')
  project = join(root, 'proj')
  configDir = join(root, 'accounts', 'a1', 'claude')
  for (const d of [chat, project, configDir]) mkdirSync(d, { recursive: true })
  writeFileSync(join(chat, 'note.txt'), 'x\n')
  writeFileSync(join(project, 'note.txt'), 'x\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const isChat = (path: string): boolean => path === chat

describe('terminal service', () => {
  function terminal(summaries: SessionSummary[]) {
    const fake = createFakeSpawn()
    const service = createTerminalService({
      platform: 'darwin',
      spawnPty: fake.spawn,
      sessions: () => summaries,
      profileAccountId: () => undefined,
      getAccount: (id) => (id === 'a1' ? makeAccount(configDir) : undefined),
      loginShellPath: async () => '/usr/bin',
      base: { HOME: root, SHELL: '/bin/zsh', PATH: '/usr/bin' },
      initDir: join(root, 'terminal', 'init'),
      emit: () => undefined,
      isChat
    })
    return { service, fake }
  }

  it('attach, run and restart reject for a chat, and no shell is spawned', async () => {
    const { service, fake } = terminal([makeSummary({ id: 'c1', projectPath: chat, profileId: '' })])
    await expect(service.attach('c1')).rejects.toThrow('A chat has no terminal.')
    await expect(service.run('c1', 'ls')).rejects.toThrow('A chat has no terminal.')
    await expect(service.restart('c1')).rejects.toThrow('A chat has no terminal.')
    expect(fake.calls).toHaveLength(0)
  })

  it('an unknown session is still reported first, and a regular session passes the gate', async () => {
    const { service, fake } = terminal([makeSummary({ id: 's1', projectPath: project })])
    await expect(service.attach('nope')).rejects.toThrow('Unknown session')
    await expect(service.attach('s1')).resolves.toMatchObject({ sessionId: 's1', state: 'running' })
    expect(fake.calls).toHaveLength(1)
  })
})

describe('files service', () => {
  function files(summaries: SessionSummary[], over: Partial<FilesServiceDeps> = {}) {
    return createFilesService({
      manager: { list: () => summaries, loadEvents: async () => [] },
      accounts: () => [],
      home: join(root, 'home'),
      claunesHome: join(root, 'ch'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined,
      isChat,
      ...over
    })
  }
  const chatSummary = (): SessionSummary => makeSummary({ id: 'c1', projectPath: chat, profileId: '' })

  it('list, read, open, reveal and watch reject for a chat', async () => {
    const svc = files([chatSummary()])
    await expect(svc.list('c1', chat)).rejects.toThrow('A chat has no files.')
    await expect(svc.read('c1', join(chat, 'note.txt'))).rejects.toThrow('A chat has no files.')
    await expect(svc.open('c1', join(chat, 'note.txt'))).rejects.toThrow('A chat has no files.')
    await expect(svc.reveal('c1', join(chat, 'note.txt'))).rejects.toThrow('A chat has no files.')
    await expect(svc.watch('c1', join(chat, 'note.txt'))).rejects.toThrow('A chat has no files.')
  })

  it('environment stays available for a chat', async () => {
    const svc = files([chatSummary()])
    await expect(svc.environment('c1')).resolves.toMatchObject({ projectPath: chat })
  })

  it('a regular session lists its folder', async () => {
    const svc = files([makeSummary({ id: 's1', projectPath: project })])
    const listing = await svc.list('s1', project)
    expect(listing.entries.map((e) => e.name)).toEqual(['note.txt'])
  })
})
