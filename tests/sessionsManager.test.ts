import { afterEach, describe, expect, it, vi } from 'vitest'
import { InvalidTransition } from '../src/shared/sessionState'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { assistantText, resultError, resultSuccess, systemInit, textDelta } from './fakes/fakeSdk'
import { createHarness, flush, makeProfile, settingsOf } from './fakes/sessionsHarness'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

async function started(harness = createHarness(), message = 'Reply with the single word pong and stop.') {
  const summary = await harness.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: message })
  return { ...harness, summary, id: summary.id, run: harness.runs[harness.runs.length - 1]! }
}

const current = (h: { manager: { list(): SessionSummary[] } }, id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!

afterEach(() => vi.unstubAllEnvs())

describe('start', () => {
  it('passes the scrubbed env, session id, cwd, partial messages, profile defaults and the telemetry override', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-should-not-leak')
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'oauth-should-not-leak')
    const profile = makeProfile({ defaultModel: 'claude-opus-4-7', defaultPermissionMode: 'acceptEdits', telemetryEnabled: false })
    const { summary, run } = await started(createHarness([profile]))
    const o = run.options
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(o.env?.['PATH']).toBe('/opt/test/bin:/usr/bin')
    expect(Object.keys(o.env ?? {})).not.toContain('ANTHROPIC_API_KEY')
    expect(Object.keys(o.env ?? {})).not.toContain('CLAUDE_CODE_OAUTH_TOKEN')
    expect(o.sessionId).toBe(summary.id)
    expect(summary.id).toMatch(UUID)
    expect(o.resume).toBeUndefined()
    expect(o.cwd).toBe('/tmp/project')
    expect(o.includePartialMessages).toBe(true)
    expect(o.permissionMode).toBe('acceptEdits')
    expect(o.model).toBe('claude-opus-4-7')
    expect(settingsOf(o)).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(o.pathToClaudeCodeExecutable).toBe('/opt/test/claude')
    expect(o.canUseTool).toBeTypeOf('function')
    expect(o.abortController).toBeInstanceOf(AbortController)
    expect(summary).toMatchObject({ profileId: 'p1', accountId: 'a1', projectPath: '/tmp/project', status: 'working', origin: 'claunes', permissionMode: 'acceptEdits', model: 'claude-opus-4-7', turns: 0 })
  })

  it('request values beat profile defaults; no model and default settings when nothing is configured', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x', model: 'm-req', permissionMode: 'plan' })
    expect(h.runs[0]!.options).toMatchObject({ model: 'm-req', permissionMode: 'plan' })
    expect(s.model).toBe('m-req')
    const h2 = createHarness()
    await h2.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x' })
    expect(h2.runs[0]!.options.model).toBeUndefined()
    expect(h2.runs[0]!.options.permissionMode).toBe('default')
    expect(settingsOf(h2.runs[0]!.options)).toBeUndefined()
  })

  it('refuses bypassPermissions (Claunes never offers it)', async () => {
    const h = createHarness()
    await expect(h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x', permissionMode: 'bypassPermissions' })).rejects.toThrow(/bypassPermissions/)
    expect(h.runs).toHaveLength(0)
  })

  it('resumes an existing session id with resume instead of sessionId', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'x', resumeSessionId: '11111111-1111-4111-8111-111111111111' })
    expect(s.id).toBe('11111111-1111-4111-8111-111111111111')
    expect(h.runs[0]!.options.resume).toBe(s.id)
    expect(h.runs[0]!.options.sessionId).toBeUndefined()
  })

  it('pushes the first message as a user message on the SDK input stream and logs it', async () => {
    const h = await started()
    await flush()
    expect(h.run.sentPrompts).toHaveLength(1)
    expect(h.run.sentPrompts[0]).toMatchObject({
      type: 'user',
      parent_tool_use_id: null,
      session_id: h.id,
      message: { role: 'user', content: 'Reply with the single word pong and stop.' }
    })
    const log = h.manager.events(h.id)
    expect(log[0]).toMatchObject({ type: 'user_message', text: 'Reply with the single word pong and stop.', attachments: [] })
  })

  it('sends attachments (data URLs) as content blocks next to the text', async () => {
    const h = createHarness()
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'look', attachments: ['data:image/png;base64,AAAA'] })
    await flush()
    expect(h.runs[0]!.sentPrompts[0]!.message.content).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
    ])
  })

  it('titles the session with the first 80 characters of the first message on one line', async () => {
    const long = 'First line\nsecond line ' + 'x'.repeat(200)
    const h = await started(createHarness(), long)
    expect(h.summary.title).toHaveLength(80)
    expect(h.summary.title.startsWith('First line second line ')).toBe(true)
    expect(h.summary.titleSource).toBe('first_message')
  })

  it('stores and emits summaries on every change', async () => {
    const h = await started()
    expect(h.repository.get(h.id)).toMatchObject({ id: h.id, status: 'working' })
    expect(h.summaries(h.id).length).toBeGreaterThan(0)
    expect(h.summaries(h.id)[0]).toMatchObject({ status: 'working' })
  })
})

describe('message handling', () => {
  it('result success: idle, unread, needsMeSince and a turn_result event', async () => {
    const h = await started()
    h.run.emit(systemInit(h.id))
    h.run.emit(assistantText(h.id, 'pong', 'msg_1'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    const s = current(h, h.id)
    expect(s).toMatchObject({ status: 'idle', unread: true, turns: 1 })
    expect(s.needsMeSince).not.toBeNull()
    const types = h.events(h.id).map((e) => e.type)
    expect(types).toContain('session_init')
    expect(types).toContain('assistant_message')
    expect(h.events(h.id).find((e) => e.type === 'turn_result')).toMatchObject({ success: true })
    expect(h.events(h.id).filter((e) => e.type === 'status').map((e) => (e as Extract<ChatEvent, { type: 'status' }>).status)).toEqual(['working', 'idle'])
  })

  it('result error: status error, not unread', async () => {
    const h = await started()
    h.run.emit(resultError(h.id, ['boom']))
    await flush()
    expect(current(h, h.id)).toMatchObject({ status: 'error', unread: false })
    expect(h.events(h.id).find((e) => e.type === 'turn_result')).toMatchObject({ success: false, errors: ['boom'] })
  })

  it('stream end while working: error with a notice', async () => {
    const h = await started()
    h.run.end()
    await flush()
    expect(current(h, h.id).status).toBe('error')
    expect(h.events(h.id).some((e) => e.type === 'notice' && e.level === 'error')).toBe(true)
  })

  it('stream end while idle is normal', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.end()
    await flush()
    expect(current(h, h.id).status).toBe('idle')
  })

  it('every translated event is appended to the log and emitted; deltas are dropped from the log once the message arrives', async () => {
    const h = await started()
    h.run.emit({ type: 'stream_event', session_id: h.id, parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'msg_1' } } } as never)
    h.run.emit(textDelta(h.id, 'po'))
    h.run.emit(textDelta(h.id, 'ng'))
    await flush()
    expect(h.events(h.id).filter((e) => e.type === 'text_delta')).toHaveLength(2)
    expect(h.manager.events(h.id).filter((e) => e.type === 'text_delta')).toHaveLength(2)
    h.run.emit(assistantText(h.id, 'pong', 'msg_1'))
    await flush()
    expect(h.manager.events(h.id).filter((e) => e.type === 'text_delta')).toHaveLength(0)
    expect(h.manager.events(h.id).filter((e) => e.type === 'assistant_message')).toHaveLength(1)
    expect(h.events(h.id).filter((e) => e.type === 'text_delta')).toHaveLength(2)
  })

  it('system/status updates the permission mode in the summary', async () => {
    const h = await started()
    h.run.emit({ type: 'system', subtype: 'status', permissionMode: 'plan', session_id: h.id } as never)
    await flush()
    expect(current(h, h.id).permissionMode).toBe('plan')
  })
})

describe('permissions and questions', () => {
  it('a permission request flips the status to waiting (permission) and emits the request', async () => {
    const h = await started()
    const pending = h.run.requestPermission('Bash', { command: 'ls' }, { suggestions: true })
    await flush()
    const s = current(h, h.id)
    expect(s).toMatchObject({ status: 'waiting', waitingKind: 'permission' })
    expect(s.needsMeSince).not.toBeNull()
    const [request] = h.requests(h.id)
    expect(request).toMatchObject({ sessionId: h.id, toolName: 'Bash', input: { command: 'ls' }, hasSuggestions: true })
    await h.manager.answer(h.id, request!.id, { kind: 'allow_session' })
    await expect(pending).resolves.toMatchObject({ behavior: 'allow', updatedPermissions: [{ destination: 'session' }] })
    expect(current(h, h.id)).toMatchObject({ status: 'working', waitingKind: null, needsMeSince: null })
    expect(h.events(h.id).find((e) => e.type === 'permission_resolved')).toMatchObject({ requestId: request!.id })
  })

  it('AskUserQuestion waits with kind question and the answer returns updatedInput', async () => {
    const h = await started()
    const input = { questions: [{ question: 'Which color?', header: 'Color', options: [{ label: 'red', description: '' }], multiSelect: false }] }
    const pending = h.run.requestPermission('AskUserQuestion', input)
    await flush()
    expect(current(h, h.id)).toMatchObject({ status: 'waiting', waitingKind: 'question' })
    const [request] = h.requests(h.id)
    const updatedInput = { ...input, answers: { 'Which color?': 'red' } }
    await h.manager.answer(h.id, request!.id, { kind: 'answer', updatedInput })
    await expect(pending).resolves.toEqual({ behavior: 'allow', updatedInput })
  })

  it('deny carries the note to the SDK', async () => {
    const h = await started()
    const pending = h.run.requestPermission('Bash', { command: 'rm -rf /' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'deny', note: 'no way' })
    await expect(pending).resolves.toEqual({ behavior: 'deny', message: 'no way' })
  })

  it('stays waiting until the last of several pending requests is answered', async () => {
    const h = await started()
    const a = h.run.requestPermission('Bash', {})
    const b = h.run.requestPermission('Read', {})
    await flush()
    const [first, second] = h.requests(h.id)
    await h.manager.answer(h.id, first!.id, { kind: 'allow_once' })
    expect(current(h, h.id).status).toBe('waiting')
    await h.manager.answer(h.id, second!.id, { kind: 'allow_once' })
    expect(current(h, h.id).status).toBe('working')
    await Promise.all([a, b])
  })

  it('answering a request of another session or an unknown id throws', async () => {
    const h = await started()
    void h.run.requestPermission('Bash', {})
    await flush()
    const req = h.requests(h.id)[0]!
    await expect(h.manager.answer('other', req.id, { kind: 'allow_once' })).rejects.toThrow()
    await expect(h.manager.answer(h.id, 'nope', { kind: 'allow_once' })).rejects.toThrow()
  })

  it('an SDK abort of a pending request returns the session to working', async () => {
    const h = await started()
    const controller = new AbortController()
    const pending = h.run.options.canUseTool!('Bash', {}, { signal: controller.signal, toolUseID: 't', requestId: 'r' } as never)
    await flush()
    expect(current(h, h.id).status).toBe('waiting')
    controller.abort()
    await expect(pending).resolves.toMatchObject({ behavior: 'deny' })
    await flush()
    expect(current(h, h.id).status).toBe('working')
  })

  it('send while a permission waits is refused (slice 59: with its own text) and sends nothing', async () => {
    const h = await started()
    void h.run.requestPermission('Bash', {})
    await flush()
    await expect(h.manager.send(h.id, 'hello?')).rejects.toThrow('Answer the permission request above first.')
    expect(h.run.sentPrompts).toHaveLength(1)
  })
})

describe('stop, done, read, quit', () => {
  it('stop interrupts the run and the status becomes idle', async () => {
    const h = await started()
    await h.manager.stop(h.id)
    expect(h.run.calls).toContain('interrupt')
    expect(current(h, h.id).status).toBe('idle')
  })

  it('stop while waiting denies the pending request and ends in idle', async () => {
    const h = await started()
    const pending = h.run.requestPermission('Bash', {})
    await flush()
    await h.manager.stop(h.id)
    await expect(pending).resolves.toMatchObject({ behavior: 'deny' })
    expect(current(h, h.id)).toMatchObject({ status: 'idle', waitingKind: null })
  })

  it('the aborted turn result after a stop does not flip the session back to error or unread', async () => {
    const h = await started()
    await h.manager.stop(h.id)
    h.run.emit(resultError(h.id, ['interrupted']))
    await flush()
    expect(current(h, h.id)).toMatchObject({ status: 'idle', unread: false })
  })

  it('a stale interrupted result does not end a turn started after the stop', async () => {
    const h = await started()
    await h.manager.stop(h.id)
    await h.manager.send(h.id, 'again')
    h.run.emit(resultError(h.id, ['interrupted']))
    await flush()
    expect(current(h, h.id).status).toBe('working')
    h.run.emit(resultSuccess(h.id))
    await flush()
    expect(current(h, h.id).status).toBe('idle')
  })

  it('markDone refuses while working and while waiting, and works when idle', async () => {
    const h = await started()
    await expect(h.manager.markDone(h.id)).rejects.toBeInstanceOf(InvalidTransition)
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.markDone(h.id)
    expect(current(h, h.id).status).toBe('done')
    expect(current(h, h.id).endedAt).not.toBeNull()
    expect(h.run.closed).toBe(true)
  })

  it('markRead clears unread and needsMeSince, but keeps needsMeSince while waiting', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.markRead(h.id)
    expect(current(h, h.id)).toMatchObject({ unread: false, needsMeSince: null })

    const w = await started()
    w.run.emit(resultSuccess(w.id))
    await flush()
    await w.manager.send(w.id, 'more')
    void w.run.requestPermission('Bash', {})
    await flush()
    await w.manager.markRead(w.id)
    expect(current(w, w.id).status).toBe('waiting')
    expect(current(w, w.id).needsMeSince).not.toBeNull()
  })

  it('rename sets a manual title', async () => {
    const h = await started()
    await h.manager.rename(h.id, 'My title')
    expect(current(h, h.id)).toMatchObject({ title: 'My title', titleSource: 'manual' })
  })

  it('setModel and setPermissionMode reach the live query and the summary', async () => {
    const h = await started()
    await h.manager.setModel(h.id, 'claude-opus-4-7')
    await h.manager.setPermissionMode(h.id, 'plan')
    expect(h.run.calls).toEqual(['setModel:claude-opus-4-7', 'setPermissionMode:plan'])
    expect(current(h, h.id)).toMatchObject({ model: 'claude-opus-4-7', permissionMode: 'plan' })
    await h.manager.setModel(h.id, null)
    expect(h.run.calls).toContain('setModel:')
    expect(current(h, h.id).model).toBeNull()
    await expect(h.manager.setPermissionMode(h.id, 'bypassPermissions')).rejects.toThrow(/bypassPermissions/)
  })

  it('quitAll interrupts every working or waiting session and marks them interrupted', async () => {
    const h = createHarness()
    const a = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'a' })
    const b = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/b', firstMessage: 'b' })
    const c = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/c', firstMessage: 'c' })
    h.runs[2]!.emit(resultSuccess(c.id))
    void h.runs[1]!.requestPermission('Bash', {})
    await flush()
    await h.manager.quitAll()
    expect(current(h, a.id).status).toBe('interrupted')
    expect(current(h, b.id).status).toBe('interrupted')
    expect(current(h, c.id).status).toBe('idle')
    expect(h.runs[0]!.calls).toContain('interrupt')
    expect(h.runs[1]!.calls).toContain('interrupt')
    expect(h.runs[2]!.calls).not.toContain('interrupt')
  })
})

describe('send and resume', () => {
  it('send on an idle session with a live run pushes onto the same stream', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.send(h.id, 'second')
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.run.sentPrompts.map((p) => p.message.content)).toEqual(['Reply with the single word pong and stop.', 'second'])
    expect(current(h, h.id)).toMatchObject({ status: 'working', unread: false, needsMeSince: null })
  })

  it('send after done starts a second SDK run with resume equal to the session id', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.markDone(h.id)
    await h.manager.send(h.id, 'back again')
    await flush()
    expect(h.runs).toHaveLength(2)
    expect(h.runs[1]!.options.resume).toBe(h.id)
    expect(h.runs[1]!.options.sessionId).toBeUndefined()
    expect(h.runs[1]!.options.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/a1/claude')
    expect(h.runs[1]!.sentPrompts[0]).toMatchObject({ message: { content: 'back again' } })
    expect(current(h, h.id)).toMatchObject({ status: 'working', endedAt: null })
  })

  it('send after the run died with an error resumes too, and uses the changed mode and model', async () => {
    const h = await started()
    await h.manager.setPermissionMode(h.id, 'plan')
    await h.manager.setModel(h.id, 'm2')
    h.run.end()
    await flush()
    expect(current(h, h.id).status).toBe('error')
    await h.manager.send(h.id, 'retry')
    expect(h.runs).toHaveLength(2)
    expect(h.runs[1]!.options).toMatchObject({ resume: h.id, permissionMode: 'plan', model: 'm2' })
  })

  it('send to an unknown session throws', async () => {
    const h = createHarness()
    await expect(h.manager.send('nope', 'x')).rejects.toThrow(/Unknown session/)
  })

  it('the old run ending late does not disturb the resumed run', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.markDone(h.id)
    await h.manager.send(h.id, 'again')
    await flush()
    h.run.end() // the first run's stream finishing after close()
    await flush()
    expect(current(h, h.id).status).toBe('working')
  })
})

describe('isProfileBusy', () => {
  it('is true while a session of the profile is working or waiting, and false otherwise', async () => {
    const h = createHarness([makeProfile(), makeProfile({ id: 'p2', name: 'Test-Two' })])
    expect(h.manager.isProfileBusy('p1')).toBe(false)
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'a' })
    expect(h.manager.isProfileBusy('p1')).toBe(true)
    expect(h.manager.isProfileBusy('p2')).toBe(false)
    void h.runs[0]!.requestPermission('Bash', {})
    await flush()
    expect(h.manager.isProfileBusy('p1')).toBe(true)
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'allow_once' }).catch(() => undefined)
    expect(h.manager.isProfileBusy('p1')).toBe(false)
  })
})
