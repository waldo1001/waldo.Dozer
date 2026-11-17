import { describe, expect, it } from 'vitest'
import { historyEvents, OLDER_NOTICE } from '../src/main/sessions/copilot/history'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 74b, B8 (P13): the earlier conversation of a reopened Copilot session, rebuilt from `getEvents()`. Pure; no runtime.
const t = (n: number): string => `2026-11-16T10:00:${String(n).padStart(2, '0')}.000Z`
const ctx = { model: 'fake-copilot-small', now: () => new Date('2026-11-17T00:00:00.000Z') }

describe('historyEvents', () => {
  it('a recorded conversation becomes the chat: the user message, the tool, the answer', () => {
    const events = historyEvents(
      [
        { type: 'session.start', data: { sessionId: 's' }, timestamp: t(0) },
        { type: 'user.message', data: { content: 'list the files', messageId: 'u1' }, timestamp: t(1) },
        { type: 'tool.execution_start', data: { toolCallId: 'tc1', toolName: 'bash', arguments: { command: 'ls' }, shellToolInfo: { displayCommand: 'ls' } }, timestamp: t(2) },
        { type: 'tool.shell_output', data: { toolCallId: 'tc1', text: 'a.txt\n', stream: 'stdout', sequence: 1 }, timestamp: t(3) },
        { type: 'tool.execution_complete', data: { toolCallId: 'tc1', success: true, result: { content: 'a.txt\n' } }, timestamp: t(4) },
        { type: 'assistant.message_delta', data: { messageId: 'm1', deltaContent: 'There is ' }, timestamp: t(5) },
        { type: 'assistant.message', data: { messageId: 'm1', content: 'There is one file.' }, timestamp: t(6) },
        { type: 'session.idle', data: {}, timestamp: t(7) }
      ],
      ctx
    )
    expect(events).toEqual([
      { type: 'user_message', id: 'u1', text: 'list the files', attachments: [], at: t(1) },
      { type: 'assistant_message', messageId: 'tool:tc1', blocks: [{ type: 'tool_use', id: 'tc1', name: 'Bash', input: { command: 'ls' } }], model: 'fake-copilot-small', at: t(2) },
      { type: 'tool_result', toolUseId: 'tc1', content: 'a.txt\n', isError: false, at: t(4) },
      { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'There is one file.' }], model: 'fake-copilot-small', at: t(6) }
    ])
  })

  it('streaming deltas and live output are not replayed: the completed message is the record', () => {
    const events = historyEvents(
      [
        { type: 'assistant.message_delta', data: { messageId: 'm1', deltaContent: 'x' }, timestamp: t(1) },
        { type: 'tool.shell_output', data: { toolCallId: 'tc', text: 'out', stream: 'stdout', sequence: 1 }, timestamp: t(2) },
        { type: 'tool.execution_partial_result', data: { toolCallId: 'tc', partialOutput: 'out' }, timestamp: t(3) }
      ],
      ctx
    )
    expect(events).toEqual([])
  })

  it('notices and the title are kept the way live shows them; usage and other types give nothing', () => {
    const events = historyEvents(
      [
        { type: 'session.compaction_complete', data: {}, timestamp: t(1) },
        { type: 'assistant.usage', data: {}, timestamp: t(2) },
        { type: 'model.call_failure', data: {}, timestamp: t(3) }
      ],
      ctx
    )
    expect(events).toEqual([{ type: 'notice', level: 'info', text: 'Copilot compacted the conversation.', at: t(1) }])
  })

  it('a user message without text, and a user message that Claunes did not type, are left out', () => {
    expect(historyEvents([{ type: 'user.message', data: { content: '' }, timestamp: t(1) }], ctx)).toEqual([])
    expect(historyEvents([{ type: 'user.message', data: { content: 'skill text', source: 'skill-pdf' }, timestamp: t(1) }], ctx)).toEqual([])
    expect(historyEvents([{ type: 'user.message', data: { content: 'auto', isAutopilotContinuation: true }, timestamp: t(1) }], ctx)).toEqual([])
  })

  it('a user message without an id gets a stable one from its position', () => {
    const events = historyEvents([{ type: 'user.message', data: { content: 'hi' }, timestamp: t(1) }], ctx)
    expect(events[0]).toMatchObject({ type: 'user_message', text: 'hi' })
    expect((events[0] as { id: string }).id).not.toBe('')
  })

  it('301 events give the newest 300 after the older notice', () => {
    const many = Array.from({ length: 301 }, (_, i) => ({ type: 'user.message', data: { content: `m${i}`, messageId: `u${i}` }, timestamp: t(i % 60) }))
    const events = historyEvents(many, ctx)
    expect(events).toHaveLength(301) // the notice and 300 messages
    expect(events[0]).toEqual({ type: 'notice', level: 'info', text: 'Older messages of this Copilot session are not shown.', at: '2026-11-17T00:00:00.000Z' })
    expect(OLDER_NOTICE).toBe('Older messages of this Copilot session are not shown.')
    expect((events[1] as { text: string }).text).toBe('m1')
    expect((events[300] as { text: string }).text).toBe('m300')
  })

  it('exactly 300 events have no notice', () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ type: 'user.message', data: { content: `m${i}`, messageId: `u${i}` }, timestamp: t(i % 60) }))
    expect(historyEvents(many, ctx).some((e) => e.type === 'notice')).toBe(false)
  })
})

// ---- the manager: a reopened session reads its conversation from the runtime (B8.1 to B8.3) ----
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-Copilot-Profile', accountId: 'k1' })]
async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

/** A first run that finishes one turn, then a second manager on the same database: the app after a restart. */
async function reopened(options: { events?: Array<{ type: string; data?: unknown; timestamp?: string }> } = {}) {
  const fake = createFakeCopilotSessions()
  const first = createHarness(profiles, [copilot], { openCopilot: fake.open })
  const started = await first.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hello', model: 'fake-copilot-small' })
  await until(() => first.manager.list().find((s) => s.id === started.id)?.turns === 1, 'the first turn')
  const copilotSessionId = first.repository.get(started.id)!.copilotSessionId!
  fake.history.set(
    copilotSessionId,
    options.events ?? [
      { type: 'user.message', data: { content: 'hello', messageId: 'u1' }, timestamp: t(1) },
      { type: 'assistant.message', data: { messageId: 'm1', content: 'Fake Copilot reply to: hello' }, timestamp: t(2) },
      { type: 'session.idle', data: {}, timestamp: t(3) }
    ]
  )
  const clientCallsBefore = fake.clientCalls.length
  const second = createHarness(profiles, [copilot], { openCopilot: fake.open, repository: first.repository })
  return { fake, second, id: started.id, copilotSessionId, clientCallsBefore, sessionsBefore: fake.sessions.length }
}

describe('a Copilot session read from the database', () => {
  it('shows its conversation when it is opened: resumeSession with the stored id, getEvents, translated; the client stays', async () => {
    const r = await reopened()
    const events = await r.second.manager.loadEvents(r.id)
    expect(events.filter((e) => e.type === 'user_message' || e.type === 'assistant_message').map((e) => (e.type === 'user_message' ? ['user', e.text] : ['assistant', e.blocks]))).toEqual([
      ['user', 'hello'],
      ['assistant', [{ type: 'text', text: 'Fake Copilot reply to: hello' }]]
    ])
    expect(r.fake.clientCalls.slice(r.clientCallsBefore).filter((c) => c !== 'getQuota')).toEqual(['start', 'resumeSession']) // slice 81a: the session's quota check is not the subject here
    expect(r.fake.sessions.at(-1)!.sessionId).toBe(r.copilotSessionId)
    expect(r.fake.sessions.at(-1)!.config).toMatchObject({ workingDirectory: '/tmp/p', streaming: true, model: 'fake-copilot-small' })
    // opened twice reads once
    await r.second.manager.loadEvents(r.id)
    expect(r.fake.clientCalls.slice(r.clientCallsBefore).filter((c) => c !== 'getQuota')).toEqual(['start', 'resumeSession']) // slice 81a: the session's quota check is not the subject here
  })

  it('the next message goes into the session that was resumed for the history: no second resume', async () => {
    const r = await reopened()
    await r.second.manager.loadEvents(r.id)
    await r.second.manager.send(r.id, 'and now')
    await until(() => r.second.manager.list().find((s) => s.id === r.id)?.turns === 2, 'the second turn')
    expect(r.fake.clientCalls.slice(r.clientCallsBefore).filter((c) => c !== 'getQuota')).toEqual(['start', 'resumeSession']) // slice 81a: the session's quota check is not the subject here
    expect(r.fake.sessions.at(-1)!.sent).toHaveLength(1)
    const texts = (await r.second.manager.loadEvents(r.id)).flatMap((e) => (e.type === 'user_message' ? [e.text] : []))
    expect(texts).toEqual(['hello', 'and now'])
  })

  it('a send without opening it first reads the history before the new message', async () => {
    const r = await reopened()
    await r.second.manager.send(r.id, 'cold send')
    await until(() => r.second.manager.list().find((s) => s.id === r.id)?.turns === 2, 'the second turn')
    const texts = (await r.second.manager.loadEvents(r.id)).flatMap((e) => (e.type === 'user_message' ? [e.text] : []))
    expect(texts).toEqual(['hello', 'cold send'])
    expect(r.fake.clientCalls.slice(r.clientCallsBefore).filter((c) => c !== 'getQuota')).toEqual(['start', 'resumeSession']) // slice 81a: the session's quota check is not the subject here
  })

  it('a resume error shows the notice, never throws, and the next send tries again (B8.2)', async () => {
    const r = await reopened()
    r.fake.failResume(new Error('session not found'))
    const events = await r.second.manager.loadEvents(r.id)
    expect(events.find((e) => e.type === 'notice')).toMatchObject({ level: 'warning', text: 'Copilot could not load this session: session not found.' })
    expect(r.fake.stopped).toBeGreaterThan(0) // the client of the failed try is stopped
    await r.second.manager.send(r.id, 'try again')
    await until(() => r.second.manager.list().find((s) => s.id === r.id)?.turns === 2, 'the second turn')
    expect(r.fake.clientCalls.filter((c) => c === 'resumeSession')).toHaveLength(2)
    expect(r.fake.sessions.at(-1)!.sent[0]).toMatchObject({ prompt: 'try again' })
  })

  it('never deletes the Copilot session (B8.3): the fake has no delete and the manager never asks for one', async () => {
    const r = await reopened()
    await r.second.manager.loadEvents(r.id)
    const calls = r.fake.sessions.flatMap((s) => s.calls.map((c) => c.method))
    expect(calls.some((m) => /delete/i.test(m))).toBe(false)
    expect(r.fake.clientCalls.some((m) => /delete/i.test(m))).toBe(false)
  })

  it('a session that never sent has nothing to read', async () => {
    const fake = createFakeCopilotSessions()
    const first = createHarness(profiles, [copilot], { openCopilot: fake.open })
    const empty = await first.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    const second = createHarness(profiles, [copilot], { openCopilot: fake.open, repository: first.repository })
    expect((await second.manager.loadEvents(empty.id)).filter((e) => e.type === 'user_message')).toEqual([])
    expect(fake.opened).toBe(0)
  })
})
