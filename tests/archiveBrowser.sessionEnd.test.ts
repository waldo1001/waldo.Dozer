import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import { createSessionEndCopier, findTranscript } from '../src/main/archive/sessionEnd'

function summary(over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: 's1', profileId: 'p1', projectPath: '/work/demo', title: 't', titleSource: 'first_message', origin: 'claunes', status: 'idle',
    waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-03-01T00:00:00.000Z',
    endedAt: null, turns: 0, ...over
  }
}

describe('createSessionEndCopier', () => {
  function setup(paths: Record<string, string | undefined> = { s1: '/cfg/projects/x/s1.jsonl' }) {
    const copied: string[] = []
    const copier = createSessionEndCopier({
      transcriptPath: async (s) => paths[s.id],
      copyNow: async (p) => {
        copied.push(p)
      }
    })
    const flush = () => new Promise<void>((r) => setImmediate(r))
    return { copied, copier, flush }
  }

  it('copies the transcript when a turn ends (working to idle), failed (error) or is interrupted', async () => {
    const { copied, copier, flush } = setup()
    for (const end of ['idle', 'error', 'interrupted'] as const) {
      copier.observe(summary({ status: 'working' }))
      copier.observe(summary({ status: end }))
      await flush()
    }
    expect(copied).toEqual(Array(3).fill('/cfg/projects/x/s1.jsonl'))
  })

  it('copies when the session is marked done, but not for a session first seen idle or a repeated status', async () => {
    const { copied, copier, flush } = setup()
    copier.observe(summary({ status: 'idle' }))
    copier.observe(summary({ status: 'idle', title: 'renamed' }))
    await flush()
    expect(copied).toEqual([])
    copier.observe(summary({ status: 'done' }))
    copier.observe(summary({ status: 'done' }))
    await flush()
    expect(copied).toHaveLength(1)
  })

  it('does not copy while the session works or waits for permission', async () => {
    const { copied, copier, flush } = setup()
    copier.observe(summary({ status: 'working' }))
    copier.observe(summary({ status: 'waiting', waitingKind: 'permission' }))
    copier.observe(summary({ status: 'working' }))
    await flush()
    expect(copied).toEqual([])
  })

  it('ignores sessions whose transcript cannot be located, and survives a failing copy', async () => {
    const { copied, copier, flush } = setup({})
    copier.observe(summary({ status: 'working' }))
    copier.observe(summary({ status: 'idle' }))
    await flush()
    expect(copied).toEqual([])

    const failing = createSessionEndCopier({
      transcriptPath: async () => '/x.jsonl',
      copyNow: async () => {
        throw new Error('disk full')
      }
    })
    failing.observe(summary({ status: 'working' }))
    expect(() => failing.observe(summary({ status: 'idle' }))).not.toThrow()
    await flush()
  })

  it('idle() is false while any session is working, true otherwise', () => {
    const { copier } = setup()
    expect(copier.idle()).toBe(true)
    copier.observe(summary({ id: 'a', status: 'working' }))
    copier.observe(summary({ id: 'b', status: 'working' }))
    expect(copier.idle()).toBe(false)
    copier.observe(summary({ id: 'a', status: 'idle' }))
    expect(copier.idle()).toBe(false)
    copier.observe(summary({ id: 'b', status: 'waiting', waitingKind: 'question' }))
    expect(copier.idle()).toBe(true)
  })
})

describe('findTranscript', () => {
  let dir = ''
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-sessionend-test-'))
    mkdirSync(join(dir, 'projects', '-work-my-demo'), { recursive: true })
    writeFileSync(join(dir, 'projects', '-work-my-demo', 'abc.jsonl'), '{}\n')
    mkdirSync(join(dir, 'projects', '-odd-slug'), { recursive: true })
    writeFileSync(join(dir, 'projects', '-odd-slug', 'def.jsonl'), '{}\n')
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('finds the file by the project slug (slashes and dots become dashes)', async () => {
    expect(await findTranscript(dir, '/work/my.demo', 'abc')).toBe(join(dir, 'projects', '-work-my-demo', 'abc.jsonl'))
  })

  it('falls back to scanning the project folders by session id', async () => {
    expect(await findTranscript(dir, '/somewhere/else', 'def')).toBe(join(dir, 'projects', '-odd-slug', 'def.jsonl'))
  })

  it('returns undefined when there is no such transcript or no projects folder', async () => {
    expect(await findTranscript(dir, '/work/my.demo', 'nope')).toBeUndefined()
    expect(await findTranscript(join(dir, 'missing'), '/work', 'abc')).toBeUndefined()
  })
})
