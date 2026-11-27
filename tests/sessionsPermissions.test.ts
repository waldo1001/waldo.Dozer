import { describe, expect, it } from 'vitest'
import type { PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import type { PermissionRequest } from '../src/shared/contracts'
import { PermissionBroker, toResult } from '../src/main/sessions/permissions'
import { parseAnswer } from '../src/main/sessions/validate'

const rule = (destination: PermissionUpdate['destination']): PermissionUpdate => ({
  type: 'addRules',
  rules: [{ toolName: 'Bash', ruleContent: 'ls:*' }],
  behavior: 'allow',
  destination
})

describe('toResult', () => {
  const input = { command: 'ls' }

  it('allow_once returns the input unchanged and no permission updates', () => {
    expect(toResult({ kind: 'allow_once' }, input, { suggestions: [rule('session')] })).toEqual({ behavior: 'allow', updatedInput: input })
  })

  it('allow_session keeps only session-destination updates (decision 21)', () => {
    const result = toResult({ kind: 'allow_session' }, input, {
      suggestions: [rule('userSettings'), rule('session'), rule('projectSettings'), rule('localSettings'), rule('cliArg')]
    })
    expect(result).toEqual({ behavior: 'allow', updatedInput: input, updatedPermissions: [rule('session')] })
  })

  it('allow_session without session suggestions sends no updates at all', () => {
    const result = toResult({ kind: 'allow_session' }, input, { suggestions: [rule('userSettings')] })
    expect(result).toEqual({ behavior: 'allow', updatedInput: input })
    expect(toResult({ kind: 'allow_session' }, input, {})).toEqual({ behavior: 'allow', updatedInput: input })
  })

  it('T3: allow_always allows with the input and never sends updatedPermissions (slice 111, B8)', () => {
    const result = toResult({ kind: 'allow_always' }, { q: 1 }, { suggestions: [rule('session')] })
    expect(result).toEqual({ behavior: 'allow', updatedInput: { q: 1 } })
    expect(result).not.toHaveProperty('updatedPermissions')
  })

  it('T5: parseAnswer accepts allow_always (slice 111)', () => {
    expect(parseAnswer({ kind: 'allow_always' })).toEqual({ kind: 'allow_always' })
  })

  it('deny carries the note, or a default message', () => {
    expect(toResult({ kind: 'deny', note: 'not in prod' }, input, {})).toEqual({ behavior: 'deny', message: 'not in prod' })
    expect(toResult({ kind: 'deny' }, input, {})).toEqual({ behavior: 'deny', message: 'Denied by the user' })
  })

  it('answer allows with the updated input', () => {
    const updatedInput = { questions: [], answers: { 'Which color?': 'red' } }
    expect(toResult({ kind: 'answer', updatedInput }, { questions: [] }, {})).toEqual({ behavior: 'allow', updatedInput })
  })
})

describe('PermissionBroker', () => {
  function setup() {
    const requested: PermissionRequest[] = []
    const aborted: PermissionRequest[] = []
    const broker = new PermissionBroker({
      onRequested: (r) => requested.push(r),
      onAborted: (r) => aborted.push(r),
      now: () => new Date('2026-11-05T12:00:00.000Z')
    })
    return { broker, requested, aborted }
  }

  it('creates a request, announces it and resolves when answered', async () => {
    const { broker, requested } = setup()
    const pending = broker.ask('s1', 'Bash', { command: 'ls' }, { signal: new AbortController().signal, suggestions: [rule('session')], blockedPath: '/x', decisionReason: 'why' })
    expect(requested).toHaveLength(1)
    expect(requested[0]).toMatchObject({ sessionId: 's1', toolName: 'Bash', hasSuggestions: true, blockedPath: '/x', decisionReason: 'why', createdAt: '2026-11-05T12:00:00.000Z' })
    expect(broker.pending('s1')).toHaveLength(1)
    broker.answer(requested[0]!.id, { kind: 'allow_session' })
    await expect(pending).resolves.toMatchObject({ behavior: 'allow', updatedPermissions: [rule('session')] })
    expect(broker.pending('s1')).toHaveLength(0)
  })

  it('T4: offersSession for a connector tool, or when the SDK offers a session rule; never for Bash with only a localSettings rule (slice 111, B4)', () => {
    const { broker, requested } = setup()
    const signal = new AbortController().signal
    void broker.ask('s1', 'mcp__a__b', {}, { signal, suggestions: [rule('localSettings')] })
    expect(requested[0]!.offersSession).toBe(true)
    void broker.ask('s1', 'Bash', {}, { signal, suggestions: [rule('localSettings')] })
    expect(requested[1]!.offersSession).toBeUndefined()
    expect(requested[1]!.hasSuggestions).toBe(true)
    void broker.ask('s1', 'Bash', {}, { signal, suggestions: [rule('session')] })
    expect(requested[2]!.offersSession).toBe(true)
  })

  it('alwaysOn comes from the options only (slice 111, B4)', () => {
    const { broker, requested } = setup()
    const signal = new AbortController().signal
    void broker.ask('s1', 'mcp__a__b', {}, { signal, alwaysOn: 'Dynex' })
    void broker.ask('s1', 'mcp__a__b', {}, { signal })
    expect(requested[0]!.alwaysOn).toBe('Dynex')
    expect(requested[1]).not.toHaveProperty('alwaysOn')
  })

  it('answering an unknown or already answered request throws', () => {
    const { broker, requested } = setup()
    expect(() => broker.answer('nope', { kind: 'allow_once' })).toThrow(/Unknown permission request/)
    void broker.ask('s1', 'Bash', {}, { signal: new AbortController().signal })
    broker.answer(requested[0]!.id, { kind: 'allow_once' })
    expect(() => broker.answer(requested[0]!.id, { kind: 'allow_once' })).toThrow(/Unknown permission request/)
  })

  it('an abort signal removes the request and resolves it as a deny', async () => {
    const { broker, requested, aborted } = setup()
    const controller = new AbortController()
    const pending = broker.ask('s1', 'Bash', {}, { signal: controller.signal })
    controller.abort()
    await expect(pending).resolves.toMatchObject({ behavior: 'deny' })
    expect(aborted).toEqual([requested[0]])
    expect(broker.pending('s1')).toHaveLength(0)
  })

  it('an already aborted signal denies without leaving a pending request', async () => {
    const { broker } = setup()
    const controller = new AbortController()
    controller.abort()
    await expect(broker.ask('s1', 'Bash', {}, { signal: controller.signal })).resolves.toMatchObject({ behavior: 'deny' })
    expect(broker.pending('s1')).toHaveLength(0)
  })

  it('cancelAll denies every pending request of one session only', async () => {
    const { broker } = setup()
    const a = broker.ask('s1', 'Bash', {}, { signal: new AbortController().signal })
    const b = broker.ask('s2', 'Bash', {}, { signal: new AbortController().signal })
    const cancelled = broker.cancelAll('s1', 'Interrupted')
    expect(cancelled).toHaveLength(1)
    await expect(a).resolves.toEqual({ behavior: 'deny', message: 'Interrupted', interrupt: true })
    expect(broker.pending('s2')).toHaveLength(1)
    broker.cancelAll('s2', 'x')
    await b
  })
})
