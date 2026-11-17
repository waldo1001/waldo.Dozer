import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openDatabase } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { migration012 } from '../src/main/db/migrations/012_copilot_session'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { LinkService } from '../src/main/sessionLinks/service'
import type { HandoverDeps } from '../src/main/sessions/manager'
import { parseCopilotMode, parseNewSessionRequest } from '../src/main/sessions/validate'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary as baseSummary } from './overviewHelpers'

// Slice 74a, B1, B6, B9: a Copilot account in the session manager, and what a Copilot session must never reach. Fakes and temp folders only.
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude', lastAuthState: 'logged_in' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function copilotHarness(options: { hold?: boolean; own?: typeof profiles; extra?: Parameters<typeof createHarness>[2] } = {}) {
  const fake: FakeCopilotSessions = createFakeCopilotSessions({ hold: options.hold })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => [copilot, claude], locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const h = createHarness(options.own ?? profiles.map((p) => ({ ...p })), [copilot, claude], { openCopilot: fake.open, handover, ...options.extra })
  const sessionEvents = (id: string): ChatEvent[] => h.events(id)
  return { ...h, fake, sessionEvents, current: (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)! }
}

describe('B1: a Copilot account starts sessions and chats through the Copilot runner', () => {
  it('start no longer throws: the first message starts a Copilot session and a turn, no Claude process runs, and the id is not Copilot\'s', async () => {
    const h = copilotHarness()
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'hello' })
    expect(h.runs).toHaveLength(0)
    expect(started).toMatchObject({ accountId: 'k1', permissionMode: 'default', copilotMode: 'ask', model: null, effort: null })
    await until(() => h.current(started.id).status === 'idle' && h.current(started.id).turns === 1, 'the end of the turn')
    expect(h.fake.sessions[0]!.config).toMatchObject({ workingDirectory: '/tmp/project', streaming: true })
    expect(started.id).not.toBe(h.fake.sessions[0]!.sessionId)
    expect(h.sessionEvents(started.id).find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Copilot reply to: hello' }] })
    expect(h.repository.get(started.id)).toMatchObject({ copilotSessionId: h.fake.sessions[0]!.sessionId, copilotMode: 'ask' })
    expect(h.current(started.id)).toMatchObject({ turns: 1, unread: true })
  })

  it('startChat no longer throws: a chat runs in the chat folder with no mode, and answers', async () => {
    const h = copilotHarness({ extra: { chatFolder: () => '/tmp/claunes-test/chat-cwd' } })
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'hi chat' })
    expect(chat).toMatchObject({ accountId: 'k1', profileId: '', projectPath: '/tmp/claunes-test/chat-cwd' })
    expect(chat.copilotMode ?? null).toBeNull()
    await until(() => h.current(chat.id).turns === 1, 'the end of the chat turn')
    expect(h.fake.sessions[0]!.config).toMatchObject({ workingDirectory: '/tmp/claunes-test/chat-cwd' })
    expect(h.fake.sessions[0]!.sent[0]).toMatchObject({ agentMode: 'interactive' })
    // a write request is refused by the chat rule, without a card
    expect(await h.fake.sessions[0]!.request('write', { fileName: '/tmp/claunes-test/chat-cwd/a.txt', diff: '', canOfferSessionApproval: false })).toEqual({ kind: 'reject', feedback: 'This is a read-only chat: it does not change files.' })
  })

  it('a session starts with the mode, model and effort of the request, then of the profile', async () => {
    const own = [makeProfile({ id: 'pk', name: 'P', accountId: 'k1', defaultModel: 'gpt-p', defaultEffort: 'low', defaultCopilotMode: 'autopilot' })]
    const h = copilotHarness({ own })
    const a = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    expect(a).toMatchObject({ copilotMode: 'autopilot', model: 'gpt-p', effort: 'low' })
    const b = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', copilotMode: 'plan', model: 'gpt-r', effort: 'high' })
    expect(b).toMatchObject({ copilotMode: 'plan', model: 'gpt-r', effort: 'high' })
  })

  it('an empty session starts nothing; the first send starts the client and the session', async () => {
    const h = copilotHarness()
    const empty = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    expect(h.fake.opened).toBe(0)
    await h.manager.send(empty.id, 'now')
    await until(() => h.current(empty.id).turns === 1, 'the turn')
    expect(h.fake.opened).toBe(1)
    expect(h.current(empty.id).started).toBeUndefined()
  })

  it('a client that cannot start fails the turn with the notice, and the session stays', async () => {
    const h = copilotHarness()
    h.fake.failStart(new Error('no runtime'))
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi' })
    await until(() => h.current(started.id).status === 'error', 'the failed turn')
    expect(h.sessionEvents(started.id).some((e) => e.type === 'notice' && e.text === 'Copilot could not start: no runtime.')).toBe(true)
    expect(h.current(started.id).turns).toBe(1)
  })

  it('without an opener the first message says so and fails the turn', async () => {
    const h = createHarness(profiles.map((p) => ({ ...p })), [copilot, claude])
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi' })
    expect(h.events(started.id).some((e) => e.type === 'notice' && e.text === 'Copilot is not available.')).toBe(true)
  })

  it('resumeSessionId on a Copilot account (slice 80b, B4): refused without a Copilot session, refused without its folder, else kept and resumed', async () => {
    const home = mkdtempSync(join(tmpdir(), 'claunes-80b-home-'))
    try {
      const own = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: home, provider: 'copilot', lastAuthState: 'logged_in' })
      const fake: FakeCopilotSessions = createFakeCopilotSessions()
      const h = createHarness(profiles.map((p) => ({ ...p })), [own, claude], { openCopilot: fake.open, chatFolder: () => '/tmp/claunes-test/chat-cwd' })
      const stored = (over: Partial<SessionSummary>): SessionSummary => baseSummary({ profileId: '', accountId: 'k1', origin: 'external', projectPath: '/tmp/p', ...over })
      h.repository.upsert(stored({ id: 'copilot-s1', copilotSessionId: 's1' }))
      h.repository.upsert(stored({ id: 'copilot-nosession' }))
      h.repository.upsert(stored({ id: 'copilot-chatnosession', projectPath: '/tmp/claunes-test/chat-cwd' }))
      h.repository.upsert(stored({ id: 'copilot-chatgone', copilotSessionId: 'gone', projectPath: '/tmp/claunes-test/chat-cwd' }))
      const nothing = 'This Copilot conversation has no Copilot session to resume.'
      const gone = 'Copilot no longer has this session, so it cannot be resumed. The archive copy stays readable.'
      await expect(h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi', resumeSessionId: 'copilot-nosession' })).rejects.toThrow(nothing)
      await expect(h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi', resumeSessionId: 'unknown' })).rejects.toThrow(nothing)
      await expect(h.manager.startChat({ accountId: 'k1', firstMessage: 'hi', resumeSessionId: 'copilot-chatnosession' })).rejects.toThrow(nothing)
      // without the folder
      await expect(h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi', resumeSessionId: 'copilot-s1' })).rejects.toThrow(gone)
      await expect(h.manager.startChat({ accountId: 'k1', firstMessage: 'hi', resumeSessionId: 'copilot-chatgone' })).rejects.toThrow(gone)
      // a symlinked session folder is not Copilot's folder: refused
      const elsewhere = mkdtempSync(join(tmpdir(), 'claunes-80b-link-'))
      try {
        writeFileSync(join(elsewhere, 'events.jsonl'), '{}\n')
        mkdirSync(join(home, 'session-state'), { recursive: true })
        symlinkSync(elsewhere, join(home, 'session-state', 's1'))
        await expect(h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi', resumeSessionId: 'copilot-s1' })).rejects.toThrow(gone)
        unlinkSync(join(home, 'session-state', 's1'))
      } finally {
        rmSync(elsewhere, { recursive: true, force: true })
      }
      mkdirSync(join(home, 'session-state', 's1'), { recursive: true }) // a folder without events.jsonl is not enough
      await expect(h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi', resumeSessionId: 'copilot-s1' })).rejects.toThrow(gone)
      expect(fake.opened).toBe(0)
      // with it
      writeFileSync(join(home, 'session-state', 's1', 'events.jsonl'), '{}\n')
      const resumed = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'carry on', resumeSessionId: 'copilot-s1' })
      expect(resumed).toMatchObject({ id: 'copilot-s1', accountId: 'k1', copilotSessionId: 's1', origin: 'claunes' })
      await until(() => h.repository.get('copilot-s1')?.turns === 1, 'the end of the turn')
      expect(fake.clientCalls.filter((c) => c === 'resumeSession')).toHaveLength(1)
      expect(fake.sessions.map((s) => s.sessionId)).toEqual(['s1']) // the session Copilot kept, resumed by its id
      expect(fake.clientCalls).not.toContain('createSession')
      expect(h.events('copilot-s1').find((e) => e.type === 'assistant_message')).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Copilot reply to: carry on' }] })
      // a chat follows the same rules
      h.repository.upsert(stored({ id: 'copilot-c1', copilotSessionId: 'c1', projectPath: '/tmp/claunes-test/chat-cwd' }))
      mkdirSync(join(home, 'session-state', 'c1'), { recursive: true })
      writeFileSync(join(home, 'session-state', 'c1', 'events.jsonl'), '{}\n')
      const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'chat on', resumeSessionId: 'copilot-c1' })
      expect(chat).toMatchObject({ id: 'copilot-c1', copilotSessionId: 'c1', profileId: '' })
      await until(() => h.repository.get('copilot-c1')?.turns === 1, 'the end of the chat turn')
      expect(fake.sessions.map((s) => s.sessionId)).toEqual(['s1', 'c1'])
      expect(fake.clientCalls).not.toContain('createSession')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('the earlier conversation is loaded before the first turn of a resume', async () => {
    const home = mkdtempSync(join(tmpdir(), 'claunes-80b-home-'))
    try {
      const own = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: home, provider: 'copilot', lastAuthState: 'logged_in' })
      const fake: FakeCopilotSessions = createFakeCopilotSessions()
      fake.history.set('s9', [{ type: 'user.message', data: { content: 'earlier question', messageId: 'u1' }, timestamp: '2026-11-16T10:00:01.000Z' }])
      const h = createHarness(profiles.map((p) => ({ ...p })), [own, claude], { openCopilot: fake.open })
      h.repository.upsert(baseSummary({ id: 'copilot-s9', profileId: '', accountId: 'k1', origin: 'external', projectPath: '/tmp/p', copilotSessionId: 's9' }))
      mkdirSync(join(home, 'session-state', 's9'), { recursive: true })
      writeFileSync(join(home, 'session-state', 's9', 'events.jsonl'), '{}\n')
      await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'and now', resumeSessionId: 'copilot-s9' })
      const users = (await h.manager.loadEvents('copilot-s9')).filter((e) => e.type === 'user_message')
      expect(users.map((e) => (e as { text: string }).text)).toEqual(['earlier question', 'and now'])
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('a Claude account next to it still starts', async () => {
    const h = copilotHarness()
    await h.manager.start({ profileId: 'pc', projectPath: '/tmp/p', firstMessage: 'hello' })
    expect(h.runs).toHaveLength(1)
  })

  it('a file Copilot cannot be given is refused before anything starts (slice 74b, B11.2 replaces the 74a refusal of every attachment)', async () => {
    const h = copilotHarness()
    await expect(h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi', attachments: [{ name: 'a.png', kind: 'image', dataUrl: 'data:image/png;base64,AAAA' }] })).rejects.toThrow('a.png has no path on disk; save it first and attach the file.')
    expect(h.fake.opened).toBe(0)
  })
})

describe('B4: a message while Copilot works, Stop, answers', () => {
  it('a second message steers the running turn and the session stays working', async () => {
    const h = copilotHarness({ hold: true })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'first' })
    await until(() => h.fake.sessions.length === 1 && h.fake.sessions[0]!.sent.length === 1, 'the first send')
    await h.manager.send(started.id, 'second')
    expect(h.fake.sessions[0]!.sent.map((m) => m['mode'])).toEqual([undefined, 'immediate'])
    expect(h.current(started.id).status).toBe('working')
    expect(h.sessionEvents(started.id).filter((e) => e.type === 'user_message')).toHaveLength(2)
  })

  it('a write in ask mode becomes a permission card; allow once answers approve-once and the reply ends the turn', async () => {
    const h = copilotHarness({ hold: true })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'write-file please' })
    await until(() => h.fake.sessions.length === 1, 'the session')
    const answered = h.fake.sessions[0]!.request('write', { fileName: '/tmp/p/fake.txt', diff: '+x', canOfferSessionApproval: true, intention: 'x' })
    await until(() => h.requests(started.id).length === 1, 'the card')
    expect(h.requests(started.id)[0]).toMatchObject({ toolName: 'CopilotRequest' })
    expect(h.current(started.id)).toMatchObject({ status: 'waiting', waitingKind: 'permission' })
    await h.manager.answer(started.id, h.requests(started.id)[0]!.id, { kind: 'allow_once' })
    await expect(answered).resolves.toEqual({ kind: 'approve-once' })
    h.fake.sessions[0]!.emit('assistant.message', { messageId: 'm', content: 'done' })
    h.fake.sessions[0]!.idle()
    await until(() => h.current(started.id).status === 'idle', 'the end of the turn')
  })

  it('autopilot asks nothing for a write inside the folder; the Copilot mode can be changed and applies to the next send', async () => {
    const h = copilotHarness({ hold: true })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'one' })
    await h.manager.setCopilotMode(started.id, 'autopilot')
    expect(h.current(started.id).copilotMode).toBe('autopilot')
    const answer = await h.fake.sessions[0]!.request('write', { fileName: '/tmp/p/again.txt', diff: '', canOfferSessionApproval: true })
    expect(answer).toEqual({ kind: 'approve-once' })
    expect(h.requests(started.id)).toHaveLength(0)
  })

  it('Stop during a turn aborts and leaves the session idle', async () => {
    const h = copilotHarness({ hold: true })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'count-live' })
    await until(() => h.fake.sessions[0]?.sent.length === 1, 'the send')
    await h.manager.stop(started.id)
    expect(h.fake.sessions[0]!.calls.some((c) => c.method === 'abort')).toBe(true)
    expect(h.current(started.id).status).toBe('idle')
  })

  it('a stop answer is only for Copilot and Codex cards', async () => {
    const h = copilotHarness({ hold: true })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'go' })
    await until(() => h.fake.sessions.length === 1, 'the session')
    void h.fake.sessions[0]!.request('shell', { fullCommandText: 'rm x', commands: [{ identifier: 'rm' }], possiblePaths: [], possibleUrls: [], canOfferSessionApproval: true })
    await until(() => h.requests(started.id).length === 1, 'the card')
    await expect(h.manager.answer(started.id, h.requests(started.id)[0]!.id, { kind: 'stop' })).resolves.toBeUndefined()
  })

  it('Done closes the runner: the session is disconnected and the client stopped', async () => {
    const h = copilotHarness()
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi' })
    await until(() => h.current(started.id).turns === 1, 'the turn')
    await h.manager.markDone(started.id)
    await until(() => h.fake.stopped === 1, 'the client stop')
    expect(h.fake.sessions[0]!.disconnected).toBe(true)
  })

  it('quitAll stops a busy turn and ends the client', async () => {
    const h = copilotHarness({ hold: true })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'long' })
    await until(() => h.fake.sessions[0]?.sent.length === 1, 'the send')
    await h.manager.quitAll()
    expect(h.fake.sessions[0]!.calls.some((c) => c.method === 'abort')).toBe(true)
    expect(h.fake.stopped).toBe(1)
    expect(h.current(started.id).status).toBe('interrupted')
  })
})

describe('B6: modes, model and effort', () => {
  it('setModel makes the effort null, setEffort changes it, and the next send carries both', async () => {
    const h = copilotHarness()
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', model: 'm1', effort: 'high' })
    await h.manager.setModel(started.id, 'm2')
    expect(h.current(started.id)).toMatchObject({ model: 'm2', effort: null })
    await h.manager.setEffort(started.id, 'low')
    expect(h.current(started.id).effort).toBe('low')
    await h.manager.send(started.id, 'go')
    await until(() => h.current(started.id).turns === 1, 'the turn')
    expect(h.fake.sessions[0]!.config).toMatchObject({ model: 'm2', reasoningEffort: 'low' })
  })

  it('setPermissionMode and setCodexMode on a Copilot session reject with the Copilot mode text; setCopilotMode on a chat rejects', async () => {
    const h = copilotHarness({ extra: { chatFolder: () => '/tmp/claunes-test/chat-cwd' } })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    await expect(h.manager.setPermissionMode(started.id, 'plan')).rejects.toThrow('Use the Copilot mode for this session.')
    await expect(h.manager.setCodexMode(started.id, 'readOnly')).rejects.toThrow('Use the Copilot mode for this session.')
    const chat = await h.manager.startChat({ accountId: 'k1' })
    await expect(h.manager.setCopilotMode(chat.id, 'plan')).rejects.toThrow('A Copilot chat always runs read-only.')
    const claudeSession = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/p' })
    await expect(h.manager.setCopilotMode(claudeSession.id, 'plan')).rejects.toThrow('This is not a Copilot session.')
  })

  it('the validators: parseCopilotMode, and the request carries the mode', () => {
    expect(parseCopilotMode('autopilot')).toBe('autopilot')
    expect(() => parseCopilotMode('x')).toThrow('Unknown Copilot mode.')
    expect(parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp/p', copilotMode: 'plan' })).toMatchObject({ copilotMode: 'plan' })
    expect(() => parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp/p', copilotMode: 'nope' })).toThrow('Unknown Copilot mode.')
  })
})

describe('B9: what a Copilot session does not do yet', () => {
  it('the / menu answers the skills note before the first message and the panel is empty', async () => {
    const h = copilotHarness()
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    expect(await h.manager.commands(started.id, true)).toEqual({ state: 'ready', commands: [], note: 'Skills appear after the first message.' })
    expect(await h.manager.panelContext(started.id)).toBeNull()
    expect(await h.manager.panelConnectors(started.id)).toEqual([])
    expect(await h.manager.panelTasks(started.id)).toEqual([])
    expect(h.runs).toHaveLength(0)
  })

  it('a Copilot chat still has no / menu', async () => {
    const h = copilotHarness()
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'hi chat' })
    expect(await h.manager.commands(chat.id, true)).toEqual({ state: 'ready', commands: [] })
  })

  it('handover rejects for a Copilot session (a Copilot account is never a target: tests/copilotAccountGuards.test.ts)', async () => {
    const h = copilotHarness({ extra: { chatFolder: () => '/tmp/claunes-test/chat-cwd' } })
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p', firstMessage: 'hi' })
    await until(() => h.current(started.id).turns === 1, 'the turn')
    await expect(h.manager.handoverPreview(started.id)).rejects.toThrow('Copilot sessions cannot continue on another account yet.')
    await expect(h.manager.continueOnAccount(started.id, 'pc')).rejects.toThrow('Copilot sessions cannot continue on another account yet.')
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'hi' })
    await expect(h.manager.continueChatOnAccount(chat.id, 'c1')).rejects.toThrow('Copilot sessions cannot continue on another account yet.')
  })

  it('a Copilot account is never a handover target: a Claude session or chat is refused before anything is located or copied', async () => {
    const copies: unknown[] = []
    const locates: unknown[] = []
    const handover: HandoverDeps = {
      listProfiles: () => profiles,
      listAccounts: () => [copilot, claude],
      locate: async (summary) => {
        locates.push(summary)
        return undefined
      },
      copy: async (...args) => {
        copies.push(args)
        return { bytes: 0, from: 'account', files: [] } as never
      }
    }
    const h = copilotHarness({ extra: { handover, chatFolder: () => '/tmp/claunes-test/chat-cwd' } })
    const session = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/p', firstMessage: 'hi' })
    const chat = await h.manager.startChat({ accountId: 'c1', firstMessage: 'hi chat' })
    await expect(h.manager.continueOnAccount(session.id, 'pk')).rejects.toThrow('Copilot accounts cannot be a handover target yet.')
    await expect(h.manager.continueChatOnAccount(chat.id, 'k1')).rejects.toThrow('Copilot accounts cannot be a handover target yet.')
    expect(copies).toEqual([])
    expect(locates).toEqual([])
  })

  it('isCopilotSession reads a stored row without opening the session', () => {
    const h = copilotHarness()
    h.repository.upsert({ ...baseSummary({ id: 'stored-k', accountId: 'k1', origin: 'claunes' }) })
    expect(h.manager.isCopilotSession('stored-k')).toBe(true)
    expect(h.manager.isCopilotSession('nobody')).toBe(false)
    expect((h.manager as unknown as { sessions: Map<string, unknown> }).sessions.has('stored-k')).toBe(false)
  })

  it('no link subject, and the link service refuses with the Copilot text', async () => {
    const h = copilotHarness()
    const started = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/p' })
    expect(h.manager.linkSubject(started.id)).toBeUndefined()
    expect(h.manager.isCopilotSession(started.id)).toBe(true)
    const link = `claunes://session/${started.id}`
    const service = new LinkService({
      grants: { has: () => true } as never,
      subject: () => undefined,
      isCopilotSession: (id: string) => id === started.id,
      chain: (id: string) => [id],
      loadEvents: async () => [],
      readerBusy: () => true,
      now: () => 0,
      sleep: async () => undefined
    } as never)
    expect(await service.read('reader', { link })).toEqual({ text: 'Links to Copilot sessions come with a later update.', isError: true })
    expect(await service.wait('reader', { link })).toEqual({ text: 'Links to Copilot sessions come with a later update.', isError: true })
  })
})

describe('B6.2: migration 012 and the repository', () => {
  it('adds the two columns once, guarded, and the repository maps them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-copilot-migration-'))
    try {
      expect(ALL_MIGRATIONS.at(-1)).toBe(migration012)
      expect(migration012).toMatchObject({ version: 12, name: 'copilot_session' })
      const cdb = openDatabase(join(dir, 'claunes.db'))
      migration012.up(cdb.db) // a second run changes nothing
      const columns = (cdb.db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((c) => c.name)
      expect(columns).toContain('copilot_session_id')
      expect(columns).toContain('copilot_mode')
      const repo = makeSessionsRepo(cdb)
      repo.upsert({ ...baseSummary({ id: 's1' }), copilotSessionId: 'cop-1', copilotMode: 'acceptEdits' })
      repo.upsert({ ...baseSummary({ id: 's2' }) })
      expect(repo.get('s1')).toMatchObject({ copilotSessionId: 'cop-1', copilotMode: 'acceptEdits' })
      expect(repo.get('s2')).not.toHaveProperty('copilotSessionId')
      expect(repo.get('s2')).not.toHaveProperty('copilotMode')
      cdb.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
