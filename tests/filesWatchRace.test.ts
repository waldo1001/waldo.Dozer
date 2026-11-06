import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFilesService } from '../src/main/files/service'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'

let root: string
let project: string
let outside: string

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-files-race-')))
  project = join(root, 'proj')
  mkdirSync(project, { recursive: true })
  outside = join(root, 'outside.txt')
  writeFileSync(outside, 'x\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('F7: a watch that is still resolving when the session stops watching', () => {
  it('does not start its watcher after a later watch(null)', async () => {
    let release: (events: ChatEvent[]) => void = () => undefined
    const slow = new Promise<ChatEvent[]>((resolve) => (release = resolve))
    const open = new Set<number>()
    let next = 0
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: () => slow },
      accounts: () => [],
      home: join(root, 'home'),
      claunesHome: join(root, 'ch'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => {
        const id = next++
        open.add(id)
        return { close: () => void open.delete(id) }
      },
      emit: () => undefined
    })
    const first = svc.watch('s1', outside).catch(() => undefined)
    await svc.watch('s1', null)
    release([{ type: 'assistant_message', messageId: 'm', blocks: [{ type: 'text', text: `see \`${outside}\`` }], model: 'm', at: '2026-11-06T00:00:00.000Z' }])
    await first
    expect(open.size).toBe(0)
  })
})
