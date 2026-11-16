import { describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, PermissionRequest, SessionSummary } from '../src/shared/contracts'
import { transition } from '../src/shared/sessionState'
import { createCodexRunner } from '../src/main/sessions/codex/runner'
import type { CodexHost } from '../src/main/sessions/codex/host'
import type { UserInput } from '../src/main/sessions/codex/translate'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads } from './fakes/fakeCodexThreads'

// Slice 73a, B4: an MCP tool call asks through `mcpServer/elicitation/request`; the card's answer goes back as accept, decline or cancel.

const account: Account = {
  id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex', lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null,
  createdAt: '2026-11-14T10:00:00.000Z', deletedAt: null
}
const text = (value: string): UserInput[] => [{ type: 'text', text: value, text_elements: [] }]

function rig(chat = false) {
  const summary: SessionSummary = {
    id: 's1', profileId: 'p1', accountId: 'x1', projectPath: '/tmp/project', title: 'T', titleSource: 'first_message', origin: 'claunes', status: 'working',
    waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', ...(chat ? {} : { codexMode: 'workspace' as const }), startedAt: '2026-11-14T10:00:00.000Z', endedAt: null, turns: 0
  }
  const log = {
    notices: [] as Array<{ level: string; text: string }>,
    permissions: [] as Array<{ request: Omit<PermissionRequest, 'id' | 'sessionId' | 'createdAt'>; answer: (a: PermissionAnswer) => void }>,
    appended: [] as ChatEvent[]
  }
  const host: CodexHost = {
    summary: () => summary,
    append: (event) => void log.appended.push(event),
    turnResult: (event) => void (summary.status = transition(summary.status, event.success ? 'turn_finished' : 'turn_failed')),
    apply: (event) => void (summary.status = transition(summary.status, event)),
    notice: (level, noticeText) => void log.notices.push({ level, text: noticeText }),
    update: (changes) => void Object.assign(summary, changes),
    requestPermission: (request) => new Promise<PermissionAnswer>((resolve) => void log.permissions.push({ request, answer: resolve })),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  const fake = createFakeCodex()
  scriptThreads(fake, { hold: true })
  const runner = createCodexRunner({ host, account, version: '9.9.9', connect: () => ({ transport: fake.transport, stop: async () => fake.end('exit 0') }) })
  return { runner, log, fake }
}

const ELICITATION = {
  threadId: 'thr-1', turnId: 'turn-1', serverName: 'fx', mode: 'form', message: 'Allow the fx MCP server to run tool "fx_echo"?', requestedSchema: { type: 'object', properties: {} },
  _meta: { codex_approval_kind: 'mcp_tool_call', persist: ['session'], tool_description: 'Echo a word', tool_name: 'fx_echo', tool_params: { word: 'hi' }, tool_params_display: [{ name: 'word', value: 'hi' }] }
}

async function ask(r: ReturnType<typeof rig>, params: Record<string, unknown> = ELICITATION): Promise<unknown> {
  await r.runner.send(text('x'))
  await new Promise((resolve) => setTimeout(resolve, 10))
  return r.fake.ask('mcpServer/elicitation/request', params)
}
async function cardArrived(r: ReturnType<typeof rig>): Promise<void> {
  for (let i = 0; i < 200 && r.log.permissions.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 5))
}

describe('B4: MCP calls', () => {
  it('an elicitation becomes one CodexMcpCall card', async () => {
    const r = rig()
    void ask(r)
    await cardArrived(r)
    expect(r.log.permissions).toHaveLength(1)
    expect(r.log.permissions[0]?.request).toEqual({
      toolName: 'CodexMcpCall',
      input: { server: 'fx', tool: 'fx_echo', params: [{ name: 'word', value: 'hi' }], description: 'Echo a word', message: 'Allow the fx MCP server to run tool "fx_echo"?' },
      hasSuggestions: false,
      blockedPath: null,
      decisionReason: null
    })
    expect(r.log.notices.some((n) => n.text.includes('connectors come with a later update'))).toBe(false)
    r.log.permissions[0]!.answer({ kind: 'deny' } as PermissionAnswer)
    await r.runner.close()
  })

  it('allow_once answers accept, deny decline, stop cancel (the mapping)', async () => {
    const answers: Array<[PermissionAnswer, unknown]> = [
      [{ kind: 'allow_once' }, { action: 'accept', content: {}, _meta: null }],
      [{ kind: 'deny' }, { action: 'decline', content: null, _meta: null }],
      [{ kind: 'stop' }, { action: 'cancel', content: null, _meta: null }]
    ] as never
    for (const [answer, expected] of answers) {
      const r = rig()
      const answered = ask(r)
      await cardArrived(r)
      r.log.permissions[0]!.answer(answer)
      await expect(answered).resolves.toEqual(expected)
      await r.runner.close()
    }
  })

  it('missing _meta fields are null; params fall back to tool_params', async () => {
    const r = rig()
    void ask(r, { ...ELICITATION, _meta: { tool_name: 'fx_echo', tool_params: { word: 'hi' } } })
    await cardArrived(r)
    expect(r.log.permissions[0]?.request.input).toEqual({ server: 'fx', tool: 'fx_echo', params: { word: 'hi' }, description: null, message: ELICITATION.message })
    r.log.permissions[0]!.answer({ kind: 'deny' } as PermissionAnswer)
    await r.runner.close()
    const bare = rig()
    void ask(bare, { threadId: 'thr-1', turnId: 'turn-1', serverName: 'fx', mode: 'form', message: 'ok?', requestedSchema: {}, _meta: null })
    await cardArrived(bare)
    expect(bare.log.permissions[0]?.request.input).toEqual({ server: 'fx', tool: null, params: null, description: null, message: 'ok?' })
    bare.log.permissions[0]!.answer({ kind: 'deny' } as PermissionAnswer)
    await bare.runner.close()
  })

  it('a chat asks with the same card', async () => {
    const r = rig(true)
    const answered = ask(r)
    await cardArrived(r)
    expect(r.log.permissions[0]?.request.toolName).toBe('CodexMcpCall')
    r.log.permissions[0]!.answer({ kind: 'allow_once' } as PermissionAnswer)
    await expect(answered).resolves.toMatchObject({ action: 'accept' })
    await r.runner.close()
  })

  it('a card answered after Stop answers cancel, whatever it says', async () => {
    const r = rig()
    const answered = ask(r)
    await cardArrived(r)
    const stopping = r.runner.stop()
    r.log.permissions[0]!.answer({ kind: 'allow_once' } as PermissionAnswer)
    await expect(answered).resolves.toEqual({ action: 'cancel', content: null, _meta: null })
    await stopping
    await r.runner.close()
  })
})
