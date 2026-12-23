import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Account, AccountStatus, ArchiveHit, AssistantStatus, SessionSummary } from '../src/shared/contracts'
import { archiveFolderLabel } from '../src/renderer/src/archive/model'
import { chatRowSub, chatRowTitle, chatsOf } from '../src/renderer/src/chats/model'
import { assistantAccounts, assistantOpening, assistantPreselect, assistantSub, isAssistantHit, openAssistantFlow, questionDraft, type OpenFlowDeps } from '../src/renderer/src/assistant/model'
import { createDraftStore } from '../src/renderer/src/chat/drafts'
import { handoverShown } from '../src/renderer/src/handover/model'
import { makeAccount } from './authFakes'

// Slice 152e (E3, E4, E5, E6, E7): the pure rules of the Assistant's window.

const FOLDER = '/home/chat-cwd'
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', lastAuthState: 'logged_in' })
const claude2 = makeAccount({ id: 'c2', label: 'Test-Another', lastAuthState: 'needs_login' })
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', provider: 'codex' })
const copilot = makeAccount({ id: 'p1', label: 'Test-Copilot', provider: 'copilot' })
const gone = makeAccount({ id: 'd1', label: 'Test-Gone', deletedAt: '2026-11-06T00:00:00.000Z' })
const accounts: Account[] = [claude, claude2, codex, copilot, gone]
const auth: Record<string, AccountStatus> = {}

const chat = (id: string, over: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id, profileId: '', accountId: 'c1', projectPath: FOLDER, title: id, titleSource: 'manual', origin: 'dozer', status: 'idle', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-01T10:00:00.000Z', endedAt: null, turns: 1, ...over }) as SessionSummary

describe('assistantAccounts (E4)', () => {
  it('leaves out Codex, Copilot and deleted accounts and marks one that needs a login', () => {
    const options = assistantAccounts(accounts, auth)
    expect(options.map((o) => o.id)).toEqual(['c2', 'c1'])
    expect(options.find((o) => o.id === 'c2')).toMatchObject({ text: 'Test-Another (needs login)', needsLogin: true })
    expect(options.find((o) => o.id === 'c1')).toMatchObject({ text: 'Test-Claude', needsLogin: false })
  })
  it('the live status outranks the stored one', () => {
    const live: Record<string, AccountStatus> = { c2: { state: 'logged_in', email: null, organization: null, subscriptionType: null, checkedAt: 'x', accountChanged: false, warnings: [] } }
    expect(assistantAccounts(accounts, live).find((o) => o.id === 'c2')!.needsLogin).toBe(false)
  })
  it('assistantPreselect takes the stored account, else the first', () => {
    const options = assistantAccounts(accounts, auth)
    expect(assistantPreselect(options, 'c1')).toBe('c1')
    expect(assistantPreselect(options, 'x1')).toBe('c2')
    expect(assistantPreselect(options, null)).toBe('c2')
    expect(assistantPreselect([], null)).toBeNull()
  })
})

describe('assistantOpening (E3)', () => {
  const status = (over: Partial<AssistantStatus>): AssistantStatus => ({ accountId: null, openId: null, ...over })
  it('an open Assistant chat is selected', () => {
    expect(assistantOpening(status({ openId: 's1', accountId: null }), accounts, auth)).toBe('select')
  })
  it('a stored account that needs no login starts the chat', () => {
    expect(assistantOpening(status({ accountId: 'c1' }), accounts, auth)).toBe('start')
  })
  it('a stored account that needs a login, an unknown one, a Codex one, and no account all open the dialog', () => {
    expect(assistantOpening(status({ accountId: 'c2' }), accounts, auth)).toBe('dialog')
    expect(assistantOpening(status({ accountId: 'zz' }), accounts, auth)).toBe('dialog')
    expect(assistantOpening(status({ accountId: 'x1' }), accounts, auth)).toBe('dialog')
    expect(assistantOpening(status({}), accounts, auth)).toBe('dialog')
  })
})

describe('archiveFolderLabel and chatsOf (E5, E7)', () => {
  it('the Assistant is labelled Assistant, a chat Chat', () => {
    expect(archiveFolderLabel(FOLDER, FOLDER, true)).toBe('Assistant')
    expect(archiveFolderLabel(FOLDER, FOLDER, false)).toBe('Chat')
    expect(archiveFolderLabel(FOLDER, FOLDER)).toBe('Chat')
    expect(archiveFolderLabel('/work/alpha', FOLDER, true)).toBe('alpha')
  })
  it('chatsOf leaves an Assistant chat out: it shows under the operator Dozer (slice 210c)', () => {
    const { live } = chatsOf([chat('a1', { assistant: true }), chat('c1')], FOLDER)
    expect(live.map((s) => s.id)).toEqual(['c1'])
  })
  it('isAssistantHit looks the marker up by the hit id', () => {
    const hit = { sessionId: 'a1' } as ArchiveHit
    expect(isAssistantHit(hit, [chat('a1', { assistant: true })])).toBe(true)
    expect(isAssistantHit(hit, [chat('a1')])).toBe(false)
    expect(isAssistantHit(hit, [])).toBe(false)
  })
})

describe('the row and the header (E5, E6)', () => {
  it('the row text is Dozer whatever the stored title', () => {
    expect(chatRowTitle(chat('a1', { assistant: true, title: 'Something else' }))).toBe('Dozer')
    expect(chatRowTitle(chat('c1', { title: 'My chat' }))).toBe('My chat')
    expect(chatRowTitle(chat('c1', { title: '' }))).toBe('Untitled')
  })
  it('the header and the Needs me line read Assistant, not Chat', () => {
    expect(assistantSub('Test-Claude')).toBe('Test-Claude · Assistant')
    expect(chatRowSub(chat('a1', { assistant: true }), accounts)).toBe('Test-Claude · Assistant')
    expect(chatRowSub(chat('c1'), accounts)).toBe('Test-Claude · Chat')
  })
  it('no Continue on another account for an Assistant chat', () => {
    expect(handoverShown(chat('a1', { assistant: true }), claude)).toBe(false)
  })
})

describe('questionDraft (E3.2, P33)', () => {
  it('puts the question in the box only when it was not sent and the draft is empty', () => {
    expect(questionDraft('What is new?', false, '')).toBe('What is new?')
    expect(questionDraft('What is new?', false, '  ')).toBe('What is new?')
    expect(questionDraft('What is new?', false, 'typing')).toBeNull()
    expect(questionDraft('What is new?', true, '')).toBeNull()
    expect(questionDraft(undefined, false, '')).toBeNull()
  })
})

describe('openAssistantFlow (E3)', () => {
  function rig(status: AssistantStatus | Error, opened: { sent: boolean } = { sent: true }, openFails?: Error) {
    const drafts = createDraftStore()
    const select = vi.fn()
    const showDialog = vi.fn()
    const sessions = {
      assistantStatus: vi.fn(async () => {
        if (status instanceof Error) throw status
        return status
      }),
      openAssistant: vi.fn(async () => {
        if (openFails) throw openFails
        return { summary: chat('a1', { assistant: true }), sent: opened.sent }
      })
    }
    const deps: OpenFlowDeps = { sessions, accounts, authByAccount: auth, drafts, select, showDialog }
    return { deps, sessions, select, showDialog, drafts }
  }

  it('an open chat is selected through openAssistant({ firstMessage })', async () => {
    const r = rig({ accountId: 'c1', openId: 'a1' })
    await openAssistantFlow(r.deps, 'hi')
    expect(r.sessions.openAssistant).toHaveBeenCalledWith({ firstMessage: 'hi' })
    expect(r.select).toHaveBeenCalledWith('a1')
    expect(r.showDialog).not.toHaveBeenCalled()
  })
  it('without a message the request is empty', async () => {
    const r = rig({ accountId: 'c1', openId: null })
    await openAssistantFlow(r.deps)
    expect(r.sessions.openAssistant).toHaveBeenCalledWith({})
  })
  it('a stored account that needs no login starts a chat without a dialog', async () => {
    const r = rig({ accountId: 'c1', openId: null })
    await openAssistantFlow(r.deps)
    expect(r.select).toHaveBeenCalledWith('a1')
    expect(r.showDialog).not.toHaveBeenCalled()
  })
  it('no account opens the dialog and asks main for nothing', async () => {
    const r = rig({ accountId: null, openId: null })
    await openAssistantFlow(r.deps, 'hi')
    expect(r.sessions.openAssistant).not.toHaveBeenCalled()
    expect(r.showDialog).toHaveBeenCalledWith({ firstMessage: 'hi', storedAccountId: null })
  })
  it('sent false puts the question in the box, and leaves a draft that has text alone', async () => {
    const a = rig({ accountId: 'c1', openId: 'a1' }, { sent: false })
    await openAssistantFlow(a.deps, 'What is new?')
    expect(a.drafts.get('a1').text).toBe('What is new?')
    const b = rig({ accountId: 'c1', openId: 'a1' }, { sent: false })
    b.drafts.setText('a1', 'half typed')
    await openAssistantFlow(b.deps, 'What is new?')
    expect(b.drafts.get('a1').text).toBe('half typed')
  })
  it('an error opens the dialog with the text of the error, the prefix of IPC removed', async () => {
    const r = rig({ accountId: 'c1', openId: null }, undefined, new Error("Error invoking remote method 'sessions:openAssistant': Error: Pick an account for the Assistant first."))
    await openAssistantFlow(r.deps)
    expect(r.showDialog).toHaveBeenCalledWith({ firstMessage: undefined, storedAccountId: 'c1', error: 'Pick an account for the Assistant first.' })
    const s = rig(new Error('boom'))
    await openAssistantFlow(s.deps)
    expect(s.showDialog).toHaveBeenCalledWith({ firstMessage: undefined, storedAccountId: null, error: 'boom' })
  })
})

describe('no shortcut (E2, P36)', () => {
  const read = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8')
  it('the overview shortcuts know nothing of the Assistant and Cmd+Shift+A stays Attach files', () => {
    expect(read('src/renderer/src/overview/shortcuts.ts')).not.toMatch(/assistant/i)
    expect(read('src/renderer/src/chat/Composer.tsx')).toMatch(/Attach/)
  })
  it('no text of the window names a shortcut for the Assistant', () => {
    const dir = join(__dirname, '../src/renderer/src/assistant')
    for (const file of readdirSync(dir)) expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/shortcutLabel|Cmd\+|Ctrl\+|⌘/)
    // Slice 210c: the Assistant icon left the Chats header; the built-in operator Dozer is reached from the Operators section.
    const section = read('src/renderer/src/chats/ChatsSection.tsx')
    expect(section).not.toMatch(/openAssistant|ASSISTANT_TITLE/)
  })
})
