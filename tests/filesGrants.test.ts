import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createFilesService } from '../src/main/files/service'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'

let root: string
let project: string
let outsideA: string
let outsideB: string
let vault: string

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-grants-')))
  project = join(root, 'proj')
  mkdirSync(project, { recursive: true })
  mkdirSync(join(root, 'outside'))
  mkdirSync(join(root, 'vault'))
  outsideA = join(root, 'outside', 'a.txt')
  outsideB = join(root, 'outside', 'b.txt')
  vault = join(root, 'vault', 'token')
  writeFileSync(outsideA, 'A-content\n')
  writeFileSync(outsideB, 'B-content\n')
  writeFileSync(vault, 'tok\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const assistant = (text: string): ChatEvent => ({ type: 'assistant_message', messageId: 'm', blocks: [{ type: 'text', text }], model: 'm', at: '2026-11-06T00:00:00.000Z' })

/** A chat mention of a path. Windows: the grant arrives as a Read tool_use. The main process parses a `C:\...` code span since slice 113 (505ad69), so this branch could use the code span too; it was not re-checked on Windows, so it stays. */
const mention = (before: string, path: string): ChatEvent =>
  process.platform === 'win32'
    ? { type: 'assistant_message', messageId: 'm', blocks: [{ type: 'tool_use', id: 't' + Math.random(), name: 'Read', input: { file_path: path } }], model: 'm', at: '2026-11-06T00:00:00.000Z' }
    : assistant(`${before} \`${path}\``)

function service(events: ChatEvent[]) {
  const loadEvents = vi.fn(async () => events)
  const svc = createFilesService({
    manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents },
    accounts: () => [],
    home: join(root, 'home'),
    claunesHome: join(root, 'ch'),
    shell: { openPath: async () => '', showItemInFolder: () => undefined },
    fs: nodeFs,
    watch: () => ({ close: () => undefined }),
    emit: () => undefined
  })
  return { svc, loadEvents }
}

describe('grants from the loaded log (P23)', () => {
  it('a path the chat mentioned reads, another outside path throws not part of this session', async () => {
    const { svc, loadEvents } = service([mention('I changed', outsideA)])
    const preview = await svc.read('s1', outsideA)
    expect(preview).toMatchObject({ kind: 'text', outsideProject: true, path: outsideA })
    await expect(svc.read('s1', outsideB)).rejects.toThrow(/not part of this session/i)
    expect(loadEvents).toHaveBeenCalled()
  })
  it('a Read tool_use grants its file_path', async () => {
    const ev: ChatEvent = { type: 'assistant_message', messageId: 'm', blocks: [{ type: 'tool_use', id: 't', name: 'Read', input: { file_path: outsideB } }], model: 'm', at: '2026-11-06T00:00:00.000Z' }
    const { svc } = service([ev])
    expect(await svc.read('s1', outsideB)).toMatchObject({ kind: 'text' })
  })
  it('a project path needs no log at all', async () => {
    writeFileSync(join(project, 'p.txt'), 'p\n')
    const { svc, loadEvents } = service([])
    expect((await svc.read('s1', join(project, 'p.txt'))).outsideProject).toBe(false)
    expect(loadEvents).not.toHaveBeenCalled()
  })
  it('a granted refused location stays refused', async () => {
    const { svc } = service([mention('token at', vault)])
    const refused = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [mention('token at', vault)] },
      accounts: () => [{ configDir: join(root, 'vault') }],
      home: join(root, 'home'),
      claunesHome: join(root, 'ch'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    await expect(refused.read('s1', vault)).rejects.toThrow(/not part of this session/i)
    expect(await svc.read('s1', vault)).toMatchObject({ kind: 'text' }) // not refused without the account dir: control
  })
  it('a new mention is granted even when the log keeps its length (F7: deltas are replaced by the final message)', async () => {
    let events: ChatEvent[] = [mention('first', outsideA)]
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => events },
      accounts: () => [],
      home: join(root, 'home'),
      claunesHome: join(root, 'ch'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    expect(await svc.read('s1', outsideA)).toMatchObject({ kind: 'text' })
    await expect(svc.read('s1', outsideB)).rejects.toThrow('not part of this session')
    const delta: ChatEvent = { type: 'text_delta', messageId: 'm2', text: 'x' } as ChatEvent
    events = [mention('first', outsideA), delta]
    await expect(svc.read('s1', outsideB)).rejects.toThrow('not part of this session')
    // the delta is replaced by the final message of the same text: the log is as long as before, with one more assistant message
    events = [mention('first', outsideA), mention('and', outsideB)]
    expect(await svc.read('s1', outsideB)).toMatchObject({ kind: 'text' })
  })
  it('the refusal reads "not part of this session", in lower case', async () => {
    const { svc } = service([])
    await expect(svc.read('s1', outsideA)).rejects.toThrow('not part of this session')
  })
  it('a relative mention resolves against the project', async () => {
    writeFileSync(join(project, 'rel.md'), '# hi\n')
    const { svc } = service([assistant('see [it](./rel.md)')])
    expect((await svc.read('s1', './rel.md')).path).toBe(join(project, 'rel.md'))
  })
})
