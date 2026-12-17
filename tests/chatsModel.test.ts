import { describe, expect, it } from 'vitest'
import type { SessionSummary } from '../src/shared/contracts'
import { CHAT_DONE_LIMIT, chatAccountLabel, chatRowSub, chatsOf, dialogAccounts, preselectAccount } from '../src/renderer/src/chats/model'
import { makeAccount } from './authFakes'

const FOLDER = '/home/chat-cwd'
const summary = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => ({
  id, profileId: '', accountId: 'a1', projectPath: FOLDER, title: id, titleSource: 'first-message', origin: 'claunes', status: 'idle', waitingKind: null,
  unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-01T10:00:00.000Z', endedAt: null, turns: 1, ...over
} as SessionSummary)

describe('chatsOf (B14, P18, P19)', () => {
  it('keeps only chats: live newest activity first, a Done chat and an outside session in done, a session in another folder out', () => {
    const list = [
      summary('old', { startedAt: '2026-11-01T10:00:00.000Z' }),
      summary('new', { startedAt: '2026-11-03T10:00:00.000Z' }),
      summary('mid-ended', { startedAt: '2026-11-01T09:00:00.000Z', endedAt: '2026-11-02T10:00:00.000Z' }),
      summary('finished', { status: 'done', endedAt: '2026-11-02T00:00:00.000Z' }),
      summary('imported', { origin: 'import', status: 'done', startedAt: '2026-10-01T00:00:00.000Z' }),
      summary('session', { projectPath: '/work/demo', profileId: 'p1' }),
      summary('slash', { projectPath: `${FOLDER}/`, startedAt: '2026-11-02T08:00:00.000Z' })
    ]
    const { live, done, doneCount } = chatsOf(list, FOLDER)
    expect(live.map((s) => s.id)).toEqual(['new', 'mid-ended', 'slash', 'old'])
    expect(done.map((s) => s.id)).toEqual(['finished', 'imported'])
    expect(doneCount).toBe(2)
  })
  it('an empty chat folder (main did not answer) matches nothing', () => {
    expect(chatsOf([summary('x')], '')).toEqual({ live: [], done: [], doneCount: 0 })
  })
  it('60 Done chats: 50 shown, doneCount 60, newest first', () => {
    const list = Array.from({ length: 60 }, (_, i) => summary(`d${String(i).padStart(2, '0')}`, { status: 'done', startedAt: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`, endedAt: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T11:00:00.000Z` }))
    const { done, doneCount } = chatsOf(list, FOLDER)
    expect(done).toHaveLength(CHAT_DONE_LIMIT)
    expect(CHAT_DONE_LIMIT).toBe(50)
    expect(doneCount).toBe(60)
    expect(done[0]!.endedAt! >= done[49]!.endedAt!).toBe(true)
  })
  it('two live chats and 60 Done chats: live 2, done 50, doneCount 60 (no filter, slice 103b)', () => {
    const live = [summary('l1'), summary('l2')]
    const doneChats = Array.from({ length: 60 }, (_, i) => summary(`d${String(i).padStart(2, '0')}`, { status: 'done', endedAt: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T11:00:00.000Z` }))
    const out = chatsOf([...live, ...doneChats], FOLDER)
    expect(out.live).toHaveLength(2)
    expect(out.done).toHaveLength(50)
    expect(out.doneCount).toBe(60)
  })
})

describe('preselectAccount (B13)', () => {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-B' }), makeAccount({ id: 'a2', label: 'Test-A' }), makeAccount({ id: 'a3', label: 'Test-C', deletedAt: '2026-01-01T00:00:00.000Z' })]
  it('the requested live account wins', () => {
    expect(preselectAccount(accounts, [summary('c', { accountId: 'a1' })], FOLDER, 'a2')).toBe('a2')
  })
  it('a deleted or unknown requested account falls to the account of the newest chat', () => {
    const chats = [summary('older', { accountId: 'a2', startedAt: '2026-11-01T00:00:00.000Z' }), summary('newer', { accountId: 'a1', startedAt: '2026-11-02T00:00:00.000Z' })]
    expect(preselectAccount(accounts, chats, FOLDER, 'a3')).toBe('a1')
    expect(preselectAccount(accounts, chats, FOLDER, 'nobody')).toBe('a1')
  })
  it('the newest chat counts only when it is a chat and its account is live', () => {
    const outside = [summary('s', { accountId: 'a1', projectPath: '/work/demo', startedAt: '2026-11-09T00:00:00.000Z' })]
    expect(preselectAccount(accounts, outside, FOLDER)).toBe('a2')
    expect(preselectAccount(accounts, [summary('c', { accountId: 'a3' })], FOLDER)).toBe('a2')
  })
  it('may return a Codex account: requested, recent or first by label (slice 68c, B12.1)', () => {
    const mixed = [makeAccount({ id: 'c1', label: 'Test-A', provider: 'codex' }), makeAccount({ id: 'a1', label: 'Test-B' }), makeAccount({ id: 'a2', label: 'Test-C' })]
    expect(preselectAccount(mixed, [], FOLDER, 'c1')).toBe('c1')
    expect(preselectAccount(mixed, [summary('c', { accountId: 'c1' })], FOLDER)).toBe('c1')
    expect(preselectAccount(mixed, [], FOLDER)).toBe('c1')
    expect(preselectAccount([makeAccount({ id: 'c1', label: 'Test-A', provider: 'codex' })], [], FOLDER, 'c1')).toBe('c1')
  })
  it('may return a Copilot account: requested, recent or first by label (slice 74c, B12.1)', () => {
    const mixed = [makeAccount({ id: 'k1', label: 'Test-A', provider: 'copilot' }), makeAccount({ id: 'a1', label: 'Test-B' }), makeAccount({ id: 'a2', label: 'Test-C' })]
    expect(preselectAccount(mixed, [], FOLDER, 'k1')).toBe('k1')
    expect(preselectAccount(mixed, [summary('c', { accountId: 'k1' })], FOLDER)).toBe('k1')
    expect(preselectAccount(mixed, [], FOLDER)).toBe('k1')
    expect(preselectAccount([makeAccount({ id: 'k1', label: 'Test-A', provider: 'copilot' })], [], FOLDER, 'k1')).toBe('k1')
  })
  it('no chats gives the first by label; no accounts gives null', () => {
    expect(preselectAccount(accounts, [], FOLDER)).toBe('a2')
    expect(preselectAccount([], [], FOLDER, 'a1')).toBeNull()
  })
})

describe('dialog and row texts (B13, B19)', () => {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-B', lastAuthState: 'logged_in' }), makeAccount({ id: 'a2', label: 'Test-A', lastAuthState: 'needs_login' }), makeAccount({ id: 'a3', label: 'Test-Z', deletedAt: '2026-01-01T00:00:00.000Z' })]
  it('lists live accounts by label, marks needs login from the live status first', () => {
    expect(dialogAccounts(accounts, {})).toEqual([
      { id: 'a2', text: 'Test-A (needs login)', needsLogin: true, disabled: false },
      { id: 'a1', text: 'Test-B', needsLogin: false, disabled: false }
    ])
    const live = { a2: { state: 'logged_in' } } as never
    expect(dialogAccounts(accounts, live)[0]).toEqual({ id: 'a2', text: 'Test-A', needsLogin: false, disabled: false })
  })
  it('a Codex account is listed and selectable, as "<label> · Codex", with no Claude login button (slice 68c, B12.1)', () => {
    const withCodex = [...accounts, makeAccount({ id: 'c1', label: 'Test-Codex', provider: 'codex', lastAuthState: 'needs_login' })]
    expect(dialogAccounts(withCodex, {}).find((o) => o.id === 'c1')).toEqual({ id: 'c1', text: 'Test-Codex · Codex', needsLogin: false, disabled: false })
    expect(dialogAccounts(withCodex, {}).every((o) => !o.disabled)).toBe(true)
  })
  it('a Copilot account is listed and selectable, as "<label> \u00b7 Copilot" (slice 74c, B12.1)', () => {
    const withCopilot = [...accounts, makeAccount({ id: 'k1', label: 'Test-Copilot', provider: 'copilot', lastAuthState: 'needs_login' })]
    expect(dialogAccounts(withCopilot, {}).find((o) => o.id === 'k1')).toEqual({ id: 'k1', text: 'Test-Copilot \u00b7 Copilot', needsLogin: false, disabled: false })
    expect(dialogAccounts(withCopilot, {}).every((o) => !o.disabled)).toBe(true)
  })
  it('a local model account is listed as "<label> \u00b7 Local", never needs login, even with a stale needs_login (slice 186c)', () => {
    const withLocal = [...accounts, makeAccount({ id: 'l1', label: 'test-tools:1b @ 127.0.0.1', provider: 'local', lastAuthState: 'needs_login' })]
    expect(dialogAccounts(withLocal, {}).find((o) => o.id === 'l1')).toEqual({ id: 'l1', text: 'test-tools:1b @ 127.0.0.1 \u00b7 Local', needsLogin: false, disabled: false })
    expect(dialogAccounts(withLocal, { l1: { state: 'needs_login' } as never }).find((o) => o.id === 'l1')?.needsLogin).toBe(false)
  })
  it('names the account of a chat and the sub line "<account> · Chat"', () => {
    expect(chatAccountLabel(summary('c', { accountId: 'a1' }), accounts)).toBe('Test-B')
    expect(chatAccountLabel(summary('c', { accountId: 'a3' }), accounts)).toBe('Unknown account')
    expect(chatRowSub(summary('c', { accountId: 'a1' }), accounts)).toBe('Test-B · Chat')
    expect(chatRowSub(summary('c', { accountId: 'a1' }), accounts, 'needs permission')).toBe('Test-B · Chat · needs permission')
  })
})
