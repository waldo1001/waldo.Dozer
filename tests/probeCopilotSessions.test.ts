import { describe, expect, it } from 'vitest'
import { SESSION_CHECK_IDS, excludedToolNames, matchingFields, parseOnly, runTurn, shellFacts, signOutFailed } from '../scripts/probe-copilot-sessions'

describe('probe-copilot-sessions: SESSION_CHECK_IDS and parseOnly', () => {
  it('has sixteen ids, S-1 to S-16 in order', () => {
    expect(SESSION_CHECK_IDS).toHaveLength(16)
    expect([...SESSION_CHECK_IDS]).toEqual(Array.from({ length: 16 }, (_, i) => `S-${i + 1}`))
  })

  it('parseOnly(undefined) is all sixteen', () => {
    expect(parseOnly(undefined)).toEqual([...SESSION_CHECK_IDS])
  })

  it('parseOnly sorts by number and drops duplicates', () => {
    expect(parseOnly('S-3,S-1,S-3')).toEqual(['S-1', 'S-3'])
    expect(parseOnly('S-10,S-2')).toEqual(['S-2', 'S-10'])
  })

  it('parseOnly is invalid for an unknown id, an empty value or a stray word', () => {
    expect(parseOnly('S-17')).toBe('invalid')
    expect(parseOnly('x')).toBe('invalid')
    expect(parseOnly('')).toBe('invalid')
    expect(parseOnly('S-1,x')).toBe('invalid')
  })
})

describe('probe-copilot-sessions: shellFacts', () => {
  const bin = '/tmp/S/copilot-bin'
  const stub = ['PATH0=/tmp/S/copilot-bin', '/tmp/S/copilot-bin/gh', 'gh is not available in this session', 'gh exit 127', 'GHTOKEN=0 GITHUBTOKEN=0'].join('\n')

  it('reads the stand-in facts from the sample output', () => {
    expect(shellFacts(stub, bin)).toEqual({ path0IsStub: true, ghIsStub: true, ghExit: 127, helperLines: [], ghTokenLength: 0, githubTokenLength: 0 })
  })

  it('reads a real PATH and a token length', () => {
    const real = ['PATH0=/opt/homebrew/bin', '/opt/homebrew/bin/gh', 'gh exit 0', 'GHTOKEN=40 GITHUBTOKEN=0'].join('\n')
    const facts = shellFacts(real, bin)
    expect(facts.path0IsStub).toBe(false)
    expect(facts.ghIsStub).toBe(false)
    expect(facts.ghTokenLength).toBe(40)
    expect(facts.githubTokenLength).toBe(0)
  })

  it('returns no input line other than the credential helper lines', () => {
    const text = ['PATH0=/tmp/S/copilot-bin', '/tmp/S/copilot-bin/gh', 'Logged in as ghp_secret0123456789', 'gh exit 127', 'osxkeychain', 'GHTOKEN=0 GITHUBTOKEN=0'].join('\n')
    const facts = shellFacts(text, bin)
    expect(facts.helperLines).toEqual(['osxkeychain'])
    expect(JSON.stringify(facts)).not.toContain('ghp_secret')
  })

  it('redacts a token that sits among the helper lines', () => {
    const text = ['PATH0=/tmp/S/copilot-bin', 'gh exit 127', '!f() { echo ghp_abcdef0123456789; }; f', 'GHTOKEN=0 GITHUBTOKEN=0'].join('\n')
    expect(JSON.stringify(shellFacts(text, bin))).not.toContain('ghp_abcdef')
  })

  it('gives null where the output holds nothing to read', () => {
    expect(shellFacts('', bin)).toEqual({ path0IsStub: false, ghIsStub: false, ghExit: null, helperLines: [], ghTokenLength: null, githubTokenLength: null })
  })
})

describe('probe-copilot-sessions: signOutFailed (retry on a fresh client)', () => {
  it('is false for a normal sign-out and for a home without a user', () => {
    expect(signOutFailed(['L-11 logout answered'])).toBe(false)
    expect(signOutFailed(['L-11 logout answered', 'L-11 logout answered'])).toBe(false)
    expect(signOutFailed(['L-11 logout: no user stored in this home, nothing to sign out'])).toBe(false)
    expect(signOutFailed([])).toBe(false)
  })

  it('is true when getAllUsers or logout failed, or the client could not be used', () => {
    expect(signOutFailed(['L-11 getAllUsers: connection closed', 'L-11 logout: connection closed'])).toBe(true)
    expect(signOutFailed(['L-11 logout answered', 'L-11 logout: Request account.logout failed'])).toBe(true)
    expect(signOutFailed(['L-11 fresh client: spawn failed'])).toBe(true)
    expect(signOutFailed(['L-11 Client not connected'])).toBe(true)
  })
})

describe('probe-copilot-sessions: excludedToolNames', () => {
  it('keeps the names that write, edit, create, run a shell or apply a patch', () => {
    expect(excludedToolNames(['view', 'grep', 'create', 'edit', 'shell', 'Bash', 'write_file', 'apply_patch', 'web_fetch'])).toEqual(['create', 'edit', 'shell', 'Bash', 'write_file', 'apply_patch'])
  })

  it('matches case-insensitively and knows powershell', () => {
    expect(excludedToolNames(['PowerShell', 'Read', 'EDIT'])).toEqual(['PowerShell', 'EDIT'])
  })
})

describe('probe-copilot-sessions: matchingFields', () => {
  it('lists scalar fields whose name holds multiplier, price, billing or cost, with their path', () => {
    const model = { id: 'm1', billing: { multiplier: 1, tokenPrices: { inputPrice: 2.5 } }, name: 'M', capabilities: { limits: { max: 3 } } }
    expect(matchingFields(model)).toEqual(['billing.multiplier=1', 'billing.tokenPrices.inputPrice=2.5'])
  })

  it('is empty when no field matches', () => {
    expect(matchingFields({ id: 'm', policy: { state: 'enabled' } })).toEqual([])
  })
})

/** A session whose `send` plays the given events (one macrotask later), as the SDK's `session.on` would deliver them. */
function fakeSession(events: Array<{ type: string; data?: Record<string, unknown> }>, sendError?: Error): { on: (h: (e: unknown) => void) => () => void; send: (o: unknown) => Promise<string>; sent: unknown[] } {
  const handlers = new Set<(e: unknown) => void>()
  const sent: unknown[] = []
  return {
    sent,
    on: (h) => {
      handlers.add(h)
      return () => handlers.delete(h)
    },
    send: async (o) => {
      sent.push(o)
      if (sendError) throw sendError
      setTimeout(() => events.forEach((e) => handlers.forEach((h) => h(e))), 0)
      return 'm1'
    }
  }
}

describe('probe-copilot-sessions: runTurn', () => {
  it('records the requests, the usage, the errors and the aborted flag of a turn, and waits for session.idle', async () => {
    const session = fakeSession([
      { type: 'permission.requested', data: { requestId: 'r1', permissionRequest: { kind: 'write', fileName: '/x/a.txt', intention: 'i' } } },
      { type: 'user_input.requested', data: { requestId: 'u1', question: 'q' } },
      { type: 'tool.execution_start', data: { toolName: 'bash' } },
      { type: 'tool.shell_output', data: { sequence: 1, output: 'secret' } },
      { type: 'assistant.usage', data: { model: 'm', cost: 1, aiCreditsStatus: 'ok', inputTokens: 3 } },
      { type: 'session.error', data: { errorType: 'auth', errorCode: 'E1', statusCode: 401, message: 'nope' } },
      { type: 'assistant.message', data: { content: 'hello' } },
      { type: 'session.idle', data: { aborted: true } }
    ])
    const turn = await runTurn(session, { prompt: 'x' }, 2000)
    expect(turn.idle).toBe(true)
    expect(turn.aborted).toBe(true)
    expect(turn.text).toBe('hello')
    expect(turn.permissions).toEqual([{ id: 'r1', kind: 'write', fields: ['fileName', 'intention', 'kind'] }])
    expect(turn.userInputIds).toEqual(['u1'])
    expect(turn.firstToolStartAt).not.toBeNull()
    expect(turn.shellOutputFields).toEqual(['output', 'sequence'])
    expect(turn.usageFields).toEqual(['aiCreditsStatus', 'cost', 'inputTokens', 'model'])
    expect(turn.usage).toEqual([{ model: 'm', cost: '1', aiCreditsStatus: 'ok' }])
    expect(turn.errors).toEqual([{ errorType: 'auth', errorCode: 'E1', statusCode: '401', message: 'nope' }])
  })

  it('waits for the number of idles asked for', async () => {
    const session = fakeSession([{ type: 'session.idle', data: {} }, { type: 'user.message', data: {} }, { type: 'session.idle', data: {} }])
    const turn = await runTurn(session, { prompt: 'x' }, 2000, { idles: 2 })
    expect(turn.counts['session.idle']).toBe(2)
    expect(turn.counts['user.message']).toBe(1)
  })

  it('records a send rejection instead of throwing when asked to, and throws otherwise', async () => {
    const turn = await runTurn(fakeSession([], new Error('not signed in')), { prompt: 'x' }, 2000, { catchSend: true })
    expect(turn.sendError).toBe('not signed in')
    expect(turn.idle).toBe(false)
    await expect(runTurn(fakeSession([], new Error('not signed in')), { prompt: 'x' }, 2000)).rejects.toThrow('not signed in')
  })

  it('returns at the limit when no idle comes', async () => {
    const turn = await runTurn(fakeSession([{ type: 'assistant.turn_start', data: {} }]), { prompt: 'x' }, 50)
    expect(turn.idle).toBe(false)
    expect(turn.counts['assistant.turn_start']).toBe(1)
  })
})
