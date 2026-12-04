import { describe, expect, it, vi } from 'vitest'
import { createAssistantService, parseOpenAssistantRequest, type AssistantManagerPort } from '../src/main/assistant/service'
import type { Account, SessionSummary } from '../src/shared/contracts'
import { ASSISTANT_TITLE } from '../src/shared/assistant'

// Slice 152c (C5): the account of the Assistant and the one open Assistant chat, on a fake manager and fake accounts.

const account = (over: Partial<Account> = {}): Account => ({
  id: 'a1',
  label: 'Test-A',
  configDir: '/tmp/x',
  lastAccountEmail: null,
  lastAuthState: 'logged_in',
  lastAuthCheckedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
  ...over
})

const chat = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: 'c1',
  profileId: '',
  accountId: 'a1',
  projectPath: '/home/chat-cwd',
  title: ASSISTANT_TITLE,
  titleSource: 'manual',
  origin: 'claunes',
  status: 'idle',
  waitingKind: null,
  unread: false,
  needsMeSince: null,
  model: null,
  permissionMode: 'default',
  startedAt: '2026-12-04T10:00:00.000Z',
  endedAt: null,
  turns: 0,
  assistant: true,
  ...over
})

function setup(opts: { accounts?: Account[]; stored?: string | null; sessions?: SessionSummary[] } = {}) {
  const accounts = opts.accounts ?? [account()]
  let stored = opts.stored === undefined ? null : opts.stored
  const sessions = opts.sessions ?? []
  const send = vi.fn(async () => undefined)
  const startChat = vi.fn(async (request: { accountId: string; firstMessage?: string }): Promise<SessionSummary> => chat({ id: 'new', accountId: request.accountId }))
  const manager: AssistantManagerPort = { list: () => sessions, send, startChat }
  const writeAccountId = vi.fn((id: string) => {
    stored = id
  })
  const service = createAssistantService({ manager: () => manager, getAccount: (id) => accounts.find((a) => a.id === id), readAccountId: () => stored, writeAccountId })
  return { service, send, startChat, writeAccountId, stored: () => stored }
}

describe('status (C5)', () => {
  it('accountId is null for a stored id that is unknown, deleted or not Claude', () => {
    expect(setup({ stored: 'nope' }).service.status().accountId).toBeNull()
    expect(setup({ stored: 'a1', accounts: [account({ deletedAt: '2026-12-02T00:00:00.000Z' })] }).service.status().accountId).toBeNull()
    expect(setup({ stored: 'a1', accounts: [account({ provider: 'codex' })] }).service.status().accountId).toBeNull()
    expect(setup({ stored: 'a1', accounts: [account({ provider: 'copilot' })] }).service.status().accountId).toBeNull()
    expect(setup({ stored: null }).service.status().accountId).toBeNull()
  })

  it('accountId is the stored id of a live Claude account', () => {
    expect(setup({ stored: 'a1' }).service.status().accountId).toBe('a1')
    expect(setup({ stored: 'a1', accounts: [account({ provider: 'claude' })] }).service.status().accountId).toBe('a1')
  })

  it('openId is the newest open Assistant chat; Done ones, plain chats and sessions of other origins are ignored', () => {
    const s = setup({
      sessions: [
        chat({ id: 'old', startedAt: '2026-12-01T10:00:00.000Z' }),
        chat({ id: 'new', startedAt: '2026-12-02T10:00:00.000Z' }),
        chat({ id: 'done', startedAt: '2026-12-03T10:00:00.000Z', status: 'done', endedAt: '2026-12-03T11:00:00.000Z' }),
        chat({ id: 'plain', startedAt: '2026-12-04T10:00:00.000Z', assistant: undefined }),
        chat({ id: 'archived', startedAt: '2026-12-04T10:00:00.000Z', origin: 'import' })
      ]
    })
    expect(s.service.status().openId).toBe('new')
  })

  it('activity is the later of startedAt and endedAt, ties go to the smaller id', () => {
    const a = setup({ sessions: [chat({ id: 'a', startedAt: '2026-12-01T10:00:00.000Z', endedAt: '2026-12-04T10:00:00.000Z' }), chat({ id: 'b', startedAt: '2026-12-02T10:00:00.000Z' })] })
    expect(a.service.status().openId).toBe('a')
    const tie = setup({ sessions: [chat({ id: 'z', startedAt: '2026-12-02T10:00:00.000Z' }), chat({ id: 'm', startedAt: '2026-12-02T10:00:00.000Z' })] })
    expect(tie.service.status().openId).toBe('m')
  })

  it('openId is null without an open Assistant chat', () => {
    expect(setup().service.status().openId).toBeNull()
    expect(setup({ sessions: [chat({ status: 'done' }), chat({ id: 'p', assistant: undefined })] }).service.status().openId).toBeNull()
  })
})

describe('setAccount (C5)', () => {
  it('refuses an unknown or deleted account and a Codex or Copilot one', () => {
    const s = setup({ accounts: [account(), account({ id: 'gone', deletedAt: '2026-12-02T00:00:00.000Z' }), account({ id: 'cx', provider: 'codex' }), account({ id: 'cp', provider: 'copilot' })] })
    expect(() => s.service.setAccount('nope')).toThrow('Unknown account.')
    expect(() => s.service.setAccount('gone')).toThrow('Unknown account.')
    expect(() => s.service.setAccount('cx')).toThrow('The Assistant runs on a Claude account.')
    expect(() => s.service.setAccount('cp')).toThrow('The Assistant runs on a Claude account.')
    expect(s.writeAccountId).not.toHaveBeenCalled()
  })

  it('stores a Claude account and returns the status', () => {
    const s = setup()
    expect(s.service.setAccount('a1')).toEqual({ accountId: 'a1', openId: null })
    expect(s.stored()).toBe('a1')
  })
})

describe('open (C5)', () => {
  it('without an account it throws', async () => {
    const s = setup()
    await expect(s.service.open({})).rejects.toThrow('Pick an account for the Assistant first.')
    expect(s.startChat).not.toHaveBeenCalled()
  })

  it('with no open chat it starts one with { assistant: true }', async () => {
    const s = setup({ stored: 'a1' })
    const empty = await s.service.open({})
    expect(s.startChat).toHaveBeenCalledWith({ accountId: 'a1' }, { assistant: true })
    expect(empty.sent).toBe(false)
    const withMessage = await s.service.open({ firstMessage: 'What is new?' })
    expect(s.startChat).toHaveBeenLastCalledWith({ accountId: 'a1', firstMessage: 'What is new?' }, { assistant: true })
    expect(withMessage.sent).toBe(true)
    expect(s.send).not.toHaveBeenCalled()
  })

  it('request.accountId is stored first and used', async () => {
    const s = setup()
    const result = await s.service.open({ accountId: 'a1' })
    expect(s.stored()).toBe('a1')
    expect(result.summary.id).toBe('new')
    await expect(setup().service.open({ accountId: 'nope' })).rejects.toThrow('Unknown account.')
  })

  it('an idle open chat gets the first message through send', async () => {
    const s = setup({ stored: 'a1', sessions: [chat({ id: 'c9' })] })
    const result = await s.service.open({ firstMessage: 'hello' })
    expect(s.send).toHaveBeenCalledWith('c9', 'hello')
    expect(result.sent).toBe(true)
    expect(result.summary.id).toBe('c9')
    expect(s.startChat).not.toHaveBeenCalled()
  })

  it('a working open chat is returned and nothing is sent', async () => {
    const s = setup({ stored: 'a1', sessions: [chat({ id: 'c9', status: 'working' })] })
    const result = await s.service.open({ firstMessage: 'hello' })
    expect(s.send).not.toHaveBeenCalled()
    expect(result).toMatchObject({ sent: false, summary: { id: 'c9' } })
  })

  it('an open chat without a message sends nothing, and works even with no account stored', async () => {
    const s = setup({ sessions: [chat({ id: 'c9' })] })
    const result = await s.service.open({})
    expect(result).toMatchObject({ sent: false, summary: { id: 'c9' } })
    expect(s.send).not.toHaveBeenCalled()
  })
})

describe('parseOpenAssistantRequest (C6)', () => {
  it('accepts an empty request, an account, a message, and both', () => {
    expect(parseOpenAssistantRequest({})).toEqual({})
    expect(parseOpenAssistantRequest({ accountId: 'a1' })).toEqual({ accountId: 'a1' })
    expect(parseOpenAssistantRequest({ firstMessage: 'x'.repeat(20_000) })).toEqual({ firstMessage: 'x'.repeat(20_000) })
    expect(parseOpenAssistantRequest({ accountId: 'a1', firstMessage: 'hi' })).toEqual({ accountId: 'a1', firstMessage: 'hi' })
  })

  it('refuses a non-object, an empty or too long message and a non-string account with "Invalid request."', () => {
    for (const bad of [null, 'x', 5, [], { firstMessage: '' }, { firstMessage: 'x'.repeat(20_001) }, { firstMessage: 5 }, { accountId: 5 }, { accountId: null }]) {
      expect(() => parseOpenAssistantRequest(bad), JSON.stringify(bad)?.slice(0, 40)).toThrow('Invalid request.')
    }
  })
})
