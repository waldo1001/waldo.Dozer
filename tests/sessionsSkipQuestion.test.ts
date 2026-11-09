/** Slice 59 (T1-T8): sending while an AskUserQuestion card waits declines it and keeps the turn. */
import { describe, expect, it, vi } from 'vitest'
import type { ChatEvent, PermissionAnswer } from '../src/shared/contracts'
import { SKIP_NOTE } from '../src/main/sessions/manager'
import { createHarness, flush } from './fakes/sessionsHarness'

// T6 needs `buildUserMessage` to reject: the real one skips unreadable files with a notice, it does not throw for a plain session.
const failBuild = vi.hoisted(() => ({ on: false, gate: null as Promise<void> | null }))
vi.mock('../src/main/sessions/attachments', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/main/sessions/attachments')>()
  return {
    ...original,
    buildUserMessage: async (...args: Parameters<typeof original.buildUserMessage>) => {
      if (failBuild.gate) await failBuild.gate // the test holds the build open (T6b)
      if (failBuild.on) throw new Error('cannot read the picked file')
      return original.buildUserMessage(...args)
    }
  }
})

const QUESTION = { questions: [{ question: 'Which flavour?', header: 'Flavour', options: [{ label: 'Vanilla', description: '' }], multiSelect: false }] }
const PERMISSION_FIRST = 'Answer the permission request above first.'

async function started() {
  const h = createHarness()
  const summary = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go' })
  const run = h.runs[h.runs.length - 1]!
  const current = () => h.manager.list().find((s) => s.id === summary.id)!
  const log = (): ChatEvent[] => h.manager.events(summary.id)
  const userMessages = () => log().filter((e) => e.type === 'user_message')
  return { ...h, id: summary.id, run, current, log, userMessages }
}

describe('send while a question waits', () => {
  it('T1 declines the question without interrupt and moves on to working', async () => {
    const h = await started()
    const pending = h.run.requestPermission('AskUserQuestion', QUESTION)
    await flush()
    expect(h.current()).toMatchObject({ status: 'waiting', waitingKind: 'question' })
    await h.manager.send(h.id, 'other topic')
    const result = await pending
    expect(result).toEqual({ behavior: 'deny', message: SKIP_NOTE })
    expect(result).not.toHaveProperty('interrupt')
    expect(h.current()).toMatchObject({ status: 'working', waitingKind: null, needsMeSince: null })
    expect(h.run.calls).not.toContain('interrupt')
  })

  it('T2 logs the skip before the new user message and queues the message for the run', async () => {
    const h = await started()
    const pending = h.run.requestPermission('AskUserQuestion', QUESTION)
    await flush()
    await h.manager.send(h.id, 'other topic')
    await pending
    await flush()
    const log = h.log()
    const resolved = log.findIndex((e) => e.type === 'permission_resolved')
    const message = log.findIndex((e) => e.type === 'user_message' && e.text === 'other topic')
    expect(resolved).toBeGreaterThan(-1)
    expect(message).toBeGreaterThan(resolved)
    expect((log[resolved] as { answer: PermissionAnswer }).answer).toEqual({ kind: 'deny', note: SKIP_NOTE, skipped: true })
    expect(h.run.sentPrompts).toHaveLength(2)
  })

  it('T3 declines every pending question, with one user message', async () => {
    const h = await started()
    const a = h.run.requestPermission('AskUserQuestion', QUESTION)
    const b = h.run.requestPermission('AskUserQuestion', QUESTION)
    await flush()
    await h.manager.send(h.id, 'other topic')
    await expect(a).resolves.toEqual({ behavior: 'deny', message: SKIP_NOTE })
    await expect(b).resolves.toEqual({ behavior: 'deny', message: SKIP_NOTE })
    expect(h.log().filter((e) => e.type === 'permission_resolved')).toHaveLength(2)
    expect(h.userMessages().filter((e) => e.type === 'user_message' && e.text === 'other topic')).toHaveLength(1)
  })

  it('T4 refuses while a permission waits behind the question, and declines nothing', async () => {
    const h = await started()
    void h.run.requestPermission('AskUserQuestion', QUESTION)
    void h.run.requestPermission('Bash', { command: 'ls' })
    await flush()
    const before = h.userMessages().length
    await expect(h.manager.send(h.id, 'other topic')).rejects.toThrow(PERMISSION_FIRST)
    expect(h.requests(h.id)).toHaveLength(2)
    expect(h.current().status).toBe('waiting')
    expect(h.log().filter((e) => e.type === 'permission_resolved')).toHaveLength(0)
    expect(h.userMessages()).toHaveLength(before)
  })

  it('T5 refuses with the permission text, not InvalidTransition, when only a permission waits', async () => {
    const h = await started()
    void h.run.requestPermission('Bash', { command: 'ls' })
    await flush()
    await expect(h.manager.send(h.id, 'hello?')).rejects.toThrow(PERMISSION_FIRST)
    expect(h.current().status).toBe('waiting')
  })

  it('T6 keeps the question pending when the message cannot be built', async () => {
    const h = await started()
    let settled = false
    const pending = h.run.requestPermission('AskUserQuestion', QUESTION).then((r) => {
      settled = true
      return r
    })
    await flush()
    failBuild.on = true
    try {
      await expect(h.manager.send(h.id, 'other topic')).rejects.toThrow('cannot read the picked file')
    } finally {
      failBuild.on = false
    }
    await flush()
    expect(settled).toBe(false)
    expect(h.current()).toMatchObject({ status: 'waiting', waitingKind: 'question' })
    expect(h.log().filter((e) => e.type === 'permission_resolved')).toHaveLength(0)
    void pending
  })

  it('T6b re-checks after the message is built: a permission that arrived meanwhile refuses, nothing is declined', async () => {
    const h = await started()
    let settled = false
    void h.run.requestPermission('AskUserQuestion', QUESTION).then(() => {
      settled = true
    })
    await flush()
    let release: () => void = () => {}
    failBuild.gate = new Promise<void>((r) => (release = r))
    const sending = h.manager.send(h.id, 'other topic')
    const outcome = sending.then(
      () => 'sent',
      (e: Error) => e.message
    )
    await flush()
    const bash = h.run.requestPermission('Bash', { command: 'ls' }).then(() => {
      settled = true
    })
    await flush()
    failBuild.gate = null
    release()
    expect(await outcome).toBe(PERMISSION_FIRST)
    await flush()
    expect(settled).toBe(false)
    expect(h.requests(h.id)).toHaveLength(2)
    expect(h.current()).toMatchObject({ status: 'waiting', waitingKind: 'question' })
    expect(h.log().filter((e) => e.type === 'permission_resolved')).toHaveLength(0)
    expect(h.userMessages().filter((e) => e.type === 'user_message' && e.text === 'other topic')).toHaveLength(0)
    void bash
  })

  it('T7 refuses /clear and keeps the question pending', async () => {
    const h = await started()
    let settled = false
    void h.run.requestPermission('AskUserQuestion', QUESTION).then(() => {
      settled = true
    })
    await flush()
    await expect(h.manager.send(h.id, '/clear')).rejects.toThrow('does not work here yet')
    await flush()
    expect(settled).toBe(false)
    expect(h.current().status).toBe('waiting')
  })

  it('T8 an idle session sends as before', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    await h.manager.send(s.id, 'hello')
    const log = h.manager.events(s.id)
    expect(log.filter((e) => e.type === 'user_message')).toHaveLength(1)
    expect(h.manager.list().find((x) => x.id === s.id)!.status).toBe('working')
    expect(h.runs[0]!.sentPrompts).toHaveLength(1)
  })
})
