import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Account, ChatEvent, SessionSummary } from '../src/shared/contracts'
import type { HandoverDeps } from '../src/main/sessions/manager'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { wrapHandover } from '../src/main/handover/copilot'
import { createCopilotRunner } from '../src/main/sessions/copilot/runner'
import type { CopilotHost } from '../src/main/sessions/copilot/host'
import { createFakeCopilotSessions, type FakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 84a: a Copilot session continues on another Copilot account as a NEW session whose first message carries the earlier conversation as
// text, read only from the source's events.jsonl. Fake Copilot client, temp Copilot homes, no real runtime.
let base: string
let home1: string
let home2: string
let home4: string
let archive: string
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'dozer-84a-'))
  home1 = join(base, 'c1', 'copilot')
  home2 = join(base, 'c2', 'copilot')
  home4 = join(base, 'c4', 'copilot')
  archive = join(base, 'archive')
  for (const dir of [home1, home2, home4, archive]) mkdirSync(dir, { recursive: true })
})
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const t = (n: number): string => `2026-11-17T10:00:${String(n).padStart(2, '0')}.000Z`
const line = (n: number, type: string, data: Record<string, unknown>): string => JSON.stringify({ id: `e${n}`, parentId: null, timestamp: t(n), type, data })
const conversation = (id: string): string =>
  [
    line(0, 'session.start', { sessionId: id, startTime: t(0), selectedModel: 'm1', context: { cwd: '/tmp/p' } }),
    line(1, 'user.message', { content: 'find the PELICAN', messageId: 'u1' }),
    line(2, 'tool.execution_start', { toolCallId: 'tc1', toolName: 'bash', arguments: { command: 'ls' }, shellToolInfo: { displayCommand: 'ls' } }),
    line(3, 'tool.execution_complete', { toolCallId: 'tc1', success: true, result: { content: 'pelican.txt\n' } }),
    line(4, 'assistant.message', { messageId: 'm1', content: 'PELICAN found' })
  ].join('\n') + '\n'

function walk(dir: string, prefix = ''): string[] {
  const out: string[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const rel = join(prefix, entry.name)
    out.push(rel)
    if (entry.isDirectory()) out.push(...walk(join(dir, entry.name), rel))
  }
  return out.sort()
}

function rig(options: { failFirstCreate?: boolean } = {}) {
  const c1: Account = makeAccount({ id: 'c1', label: 'Test-Copilot-A', configDir: '', provider: 'copilot', lastAuthState: 'logged_in' })
  const c2: Account = makeAccount({ id: 'c2', label: 'Test-Copilot-B', configDir: '', provider: 'copilot', lastAuthState: 'logged_in' })
  const c3: Account = makeAccount({ id: 'c3', label: 'Test-Copilot-Out', configDir: join(base, 'c3', 'copilot'), provider: 'copilot', lastAuthState: 'needs_login' })
  const cl: Account = makeAccount({ id: 'cl', label: 'Test-Claude', configDir: join(base, 'cl', 'claude'), lastAuthState: 'logged_in' })
  c1.configDir = home1
  c2.configDir = home2
  const c4: Account = makeAccount({ id: 'c4', label: 'Test-Copilot-C', configDir: home4, provider: 'copilot', lastAuthState: 'logged_in' })
  const accounts = [c1, c2, c3, cl, c4]
  const profiles = [
    makeProfile({ id: 'p1', name: 'Test-Copilot-A-Profile', accountId: 'c1' }),
    makeProfile({ id: 'p1b', name: 'Test-Copilot-A-Other', accountId: 'c1' }),
    makeProfile({ id: 'p2', name: 'Test-Copilot-B-Profile', accountId: 'c2' }),
    makeProfile({ id: 'p3', name: 'Test-Copilot-Out-Profile', accountId: 'c3' }),
    makeProfile({ id: 'pl', name: 'Test-Claude-Profile', accountId: 'cl' }),
    makeProfile({ id: 'p4', name: 'Test-Copilot-C-Profile', accountId: 'c4' })
  ]
  const fakeOptions = { hold: false } // flipped by a test once the source has run: `send` then never ends the turn by itself
  const fake: FakeCopilotSessions = createFakeCopilotSessions(fakeOptions)
  if (options.failFirstCreate) {
    const original = fake.client.createSession.bind(fake.client)
    let failed = false
    ;(fake.client as unknown as { createSession: unknown }).createSession = async (config: Record<string, unknown>) => {
      if (!failed) {
        failed = true
        throw new Error('create refused')
      }
      return original(config)
    }
  }
  const copies: unknown[] = []
  const locates: unknown[] = []
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async (summary) => {
      locates.push(summary)
      return undefined
    },
    copy: async (...args) => {
      copies.push(args)
      throw new Error('the Claude copy must never run for a Copilot session')
    }
  }
  const h = createHarness(profiles, accounts, { openCopilot: fake.open, handover, archiveRoot: () => archive, chatFolder: () => join(base, 'chat-cwd') })
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  /** A started Copilot session on c1 (model m1, effort high, mode plan) with the events file Copilot would have written for it. */
  async function source(): Promise<SessionSummary> {
    const started = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'find the PELICAN', copilotMode: 'plan', model: 'm1', effort: 'high' })
    await until(() => current(started.id).status === 'idle' && current(started.id).turns === 1, 'the end of the first turn')
    const id = h.repository.get(started.id)!.copilotSessionId!
    mkdirSync(join(home1, 'session-state', id), { recursive: true })
    writeFileSync(eventsPath(id), conversation(id))
    return current(started.id)
  }
  const eventsPath = (id: string): string => join(home1, 'session-state', id, 'events.jsonl')
  const sourceId = (summary: SessionSummary): string => h.repository.get(summary.id)!.copilotSessionId!
  return { ...h, fake, fakeOptions, current, source, eventsPath, sourceId, copies, locates, c1, c2 }
}

describe('B2: the preview of a Copilot session', () => {
  it('reads the events file of the account: source, size, no block, the Copilot targets only', async () => {
    const h = rig()
    const src = await h.source()
    const preview = await h.manager.handoverPreview(src.id)
    expect(preview).toEqual({
      targets: [
        { profileId: 'p2', accountId: 'c2' }, // the other profile on c1 is the same account, the logged-out Copilot account and the Claude account are no targets
        { profileId: 'p4', accountId: 'c4' }
      ],
      source: 'account',
      transcriptBytes: statSync(h.eventsPath(h.sourceId(src))).size,
      blockedReason: null
    })
    expect(h.copies).toEqual([])
    expect(h.locates).toEqual([]) // the Claude locate is not used for a Copilot session
  })

  it('without the events file and without an archive copy the transcript is gone, for the preview and for the handover', async () => {
    const h = rig()
    const src = await h.source()
    rmSync(h.eventsPath(h.sourceId(src)))
    const reason = 'The transcript of this session is gone from its account and the archive has no copy, so it cannot be continued elsewhere.'
    expect(await h.manager.handoverPreview(src.id)).toMatchObject({ source: null, transcriptBytes: null, blockedReason: reason })
    await expect(h.manager.continueOnAccount(src.id, 'p2')).rejects.toThrow(reason)
    expect(h.current(src.id).status).not.toBe('done')
  })

  it('the archive copy is used when the account no longer has the file', async () => {
    const h = rig()
    const src = await h.source()
    const id = h.sourceId(src)
    const dir = join(archive, 'c1', 'copilot', 'session-state', id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'events.jsonl'), conversation(id))
    rmSync(h.eventsPath(id))
    expect(await h.manager.handoverPreview(src.id)).toMatchObject({ source: 'archive', blockedReason: null })
  })

  it('a started session without a Copilot session id says so', async () => {
    const h = rig({ failFirstCreate: true })
    const started = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'hello' })
    await until(() => h.current(started.id).status === 'error', 'the failed first turn')
    expect(h.repository.get(started.id)!.copilotSessionId).toBeUndefined()
    const reason = 'This Copilot conversation has no Copilot session to continue.'
    expect(await h.manager.handoverPreview(started.id)).toMatchObject({ blockedReason: reason })
    await expect(h.manager.continueOnAccount(started.id, 'p2')).rejects.toThrow(reason)
  })

  it('a session that has not run yet is blocked with the Claude text', async () => {
    const h = rig()
    const empty = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/p' })
    expect(await h.manager.handoverPreview(empty.id)).toMatchObject({ blockedReason: 'This session has no conversation yet. Start a new session on the other profile instead.' })
  })

  it('a Copilot chat lists accounts, not profiles', async () => {
    const h = rig()
    const chat = await h.manager.startChat({ accountId: 'c1', firstMessage: 'hi chat' })
    await until(() => h.current(chat.id).turns === 1, 'the chat turn')
    const id = h.repository.get(chat.id)!.copilotSessionId!
    mkdirSync(join(home1, 'session-state', id), { recursive: true })
    writeFileSync(h.eventsPath(id), conversation(id))
    expect(await h.manager.handoverPreview(chat.id)).toMatchObject({ targets: [], accountTargets: ['c2', 'c4'], source: 'account', blockedReason: null })
    const continued = await h.manager.continueChatOnAccount(chat.id, 'c2')
    expect(continued).toMatchObject({ accountId: 'c2', profileId: '', continuedFromId: chat.id })
  })
})

describe('B3: continuing', () => {
  it('returns a new session on the target account, linked, empty, with the source settings, and marks the source Done; nothing is written into a Copilot home', async () => {
    const h = rig()
    const src = await h.source()
    const before2 = walk(home2)
    const before1 = walk(home1)
    const continued = await h.manager.continueOnAccount(src.id, 'p2')
    expect(continued).toMatchObject({ accountId: 'c2', profileId: 'p2', continuedFromId: src.id, started: false, model: 'm1', effort: 'high', copilotMode: 'plan', status: 'idle', turns: 0 })
    expect(continued.copilotSessionId).toBeUndefined()
    expect(h.current(src.id).status).toBe('done')
    expect(h.events(src.id).some((e) => e.type === 'notice' && e.text === 'Continued on Test-Copilot-B as a new session.')).toBe(true)
    const notice = h.events(continued.id).find((e): e is Extract<ChatEvent, { type: 'notice' }> => e.type === 'notice')!
    expect(notice.text.startsWith('Continued from “')).toBe(true)
    expect(notice.text).toContain('on Test-Copilot-A. Copilot cannot move a session between accounts, so your first message here carries the earlier conversation as text (2 messages, ')
    expect(notice.text).toContain('from the account). That first message costs more than a normal one.')
    expect(notice.text).not.toContain('left out')
    expect(walk(home2)).toEqual(before2)
    expect(walk(home1)).toEqual(before1)
    expect(h.copies).toEqual([]) // the Claude copy is never called
    expect(h.fake.sessions).toHaveLength(1) // nothing started on the target yet
    expect(h.fake.opened).toBe(1) // only the source's own client
  })

  it('the source Copilot client is stopped before the conversation is read', async () => {
    const h = rig()
    const src = await h.source()
    await h.manager.continueOnAccount(src.id, 'p2')
    expect(h.fake.sessions[0]!.disconnected).toBe(true)
  })

  it('refuses a Claude target, the same account and a logged-out Copilot account, and the source stays', async () => {
    const h = rig()
    const src = await h.source()
    await expect(h.manager.continueOnAccount(src.id, 'pl')).rejects.toThrow('A Copilot session can only continue on another Copilot account.')
    await expect(h.manager.continueOnAccount(src.id, 'p1b')).rejects.toThrow('Pick a profile on another account: this one uses the same account as the session.')
    await expect(h.manager.continueOnAccount(src.id, 'p3')).rejects.toThrow('Test-Copilot-Out is not logged in. Log in to it first.')
    expect(h.current(src.id).status).toBe('idle')
    expect(h.fake.sessions[0]!.disconnected).toBe(false) // refused before anything was stopped
    expect(h.manager.list().filter((s) => s.continuedFromId === src.id)).toEqual([])
  })

  it('refuses a Claude account for a chat as well', async () => {
    const h = rig()
    const chat = await h.manager.startChat({ accountId: 'c1', firstMessage: 'hi chat' })
    await until(() => h.current(chat.id).turns === 1, 'the chat turn')
    await expect(h.manager.continueChatOnAccount(chat.id, 'cl')).rejects.toThrow('A Copilot session can only continue on another Copilot account.')
  })
})

describe('B4: the first message of the continuation', () => {
  it('carries the earlier conversation as text with the user text as displayPrompt, once; a second send is plain', async () => {
    const h = rig()
    const src = await h.source()
    const cont = await h.manager.continueOnAccount(src.id, 'p2')
    await h.manager.send(cont.id, 'go on')
    await until(() => h.fake.sessions[1]?.sent.length === 1, 'the first send on the target')
    const sent = h.fake.sessions[1]!.sent[0]!
    expect(sent['displayPrompt']).toBe('go on')
    const prompt = String(sent['prompt'])
    expect(prompt.startsWith('<dozer-handover>')).toBe(true)
    expect(prompt).toContain('find the PELICAN')
    expect(prompt).toContain('PELICAN found')
    expect(prompt.endsWith('\n\ngo on')).toBe(true)
    await until(() => h.current(cont.id).turns === 1, 'the end of the first turn')
    expect(h.events(cont.id).find((e) => e.type === 'user_message')).toMatchObject({ text: 'go on' }) // the window shows what was typed
    expect(h.repository.get(cont.id)!.copilotSessionId).toBe(h.fake.sessions[1]!.sessionId)
    await h.manager.send(cont.id, 'next')
    await until(() => h.fake.sessions[1]!.sent.length === 2, 'the second send')
    expect(h.fake.sessions[1]!.sent[1]!['prompt']).toBe('next')
    expect(h.fake.sessions[1]!.sent[1]).not.toHaveProperty('displayPrompt')
  })

  it('a refused create keeps the block for the next send', async () => {
    const h = rig()
    const src = await h.source()
    const cont = await h.manager.continueOnAccount(src.id, 'p2')
    const original = h.fake.client.createSession.bind(h.fake.client)
    let failed = false
    ;(h.fake.client as unknown as { createSession: unknown }).createSession = async (config: Record<string, unknown>) => {
      if (!failed) {
        failed = true
        throw new Error('create refused')
      }
      return original(config)
    }
    await h.manager.send(cont.id, 'go on')
    await until(() => h.current(cont.id).status === 'error', 'the failed turn')
    expect(h.repository.get(cont.id)!.copilotSessionId).toBeUndefined()
    await h.manager.send(cont.id, 'again')
    await until(() => h.fake.sessions.some((s) => s.sent.length > 0 && s !== h.fake.sessions[0]), 'the send of the second try')
    const sent = h.fake.sessions.at(-1)!.sent[0]!
    expect(sent['displayPrompt']).toBe('again')
    expect(String(sent['prompt'])).toContain('PELICAN found')
  })

  it('when the source conversation cannot be read at the first send, the message goes without it and a warning says so', async () => {
    const h = rig()
    const src = await h.source()
    const cont = await h.manager.continueOnAccount(src.id, 'p2')
    renameSync(h.eventsPath(h.sourceId(src)), join(base, 'moved.jsonl'))
    await h.manager.send(cont.id, 'go on')
    await until(() => h.fake.sessions[1]?.sent.length === 1, 'the send')
    expect(h.fake.sessions[1]!.sent[0]).toMatchObject({ prompt: 'go on' })
    expect(h.fake.sessions[1]!.sent[0]).not.toHaveProperty('displayPrompt')
    const warning = h.events(cont.id).find((e) => e.type === 'notice' && e.level === 'warning')
    expect(warning).toMatchObject({ text: expect.stringContaining('The earlier conversation could not be read (') })
    expect(warning).toMatchObject({ text: expect.stringContaining('This message goes without it.') })
  })
})

describe('review round 1: one carry per continuation, and a chain carries the last session only', () => {
  it('a second send while the first message is still starting goes plain as steering; the block is built once', async () => {
    const h = rig()
    const src = await h.source()
    h.fakeOptions.hold = true
    const cont = await h.manager.continueOnAccount(src.id, 'p2')
    let reads = 0
    const original = h.manager.copilotArchiveReplay.bind(h.manager)
    h.manager.copilotArchiveReplay = (...args: Parameters<typeof original>) => {
      reads += 1
      return original(...args)
    }
    const first = h.manager.send(cont.id, 'go on')
    const second = h.manager.send(cont.id, 'next')
    await Promise.all([first, second])
    await until(() => (h.fake.sessions[1]?.sent.length ?? 0) === 2, 'both sends')
    const [one, two] = h.fake.sessions[1]!.sent
    expect(one).toMatchObject({ displayPrompt: 'go on' })
    expect(String(one!['prompt'])).toContain('PELICAN found')
    expect(two).toMatchObject({ prompt: 'next', mode: 'immediate' })
    expect(two).not.toHaveProperty('displayPrompt')
    expect(reads).toBe(1)
  })

  it('A to B to C carries only B\'s own conversation, and the notice says earlier sessions are not carried', async () => {
    const h = rig()
    const a = await h.source()
    const b = await h.manager.continueOnAccount(a.id, 'p2')
    expect(h.events(b.id).find((e) => e.type === 'notice' && e.text.includes('Earlier sessions'))).toBeUndefined() // A was no continuation
    await h.manager.send(b.id, 'go on')
    await until(() => h.current(b.id).turns === 1, 'the end of the turn on B')
    const bId = h.repository.get(b.id)!.copilotSessionId!
    mkdirSync(join(home2, 'session-state', bId), { recursive: true })
    writeFileSync(join(home2, 'session-state', bId, 'events.jsonl'), conversation(bId).replace('find the PELICAN', 'go on').replace('PELICAN found', 'Fake Copilot reply to: go on'))
    const c = await h.manager.continueOnAccount(b.id, 'p4')
    const notice = h.events(c.id).find((e): e is Extract<ChatEvent, { type: 'notice' }> => e.type === 'notice')!
    expect(notice.text).toContain('Earlier sessions it continued from are not carried; open them through “Continued from”.')
    await h.manager.send(c.id, 'and on')
    await until(() => h.fake.sessions.at(-1)!.sent.length === 1, 'the first send on C')
    const prompt = String(h.fake.sessions.at(-1)!.sent[0]!['prompt'])
    expect(prompt).toContain('go on')
    expect(prompt).not.toContain('PELICAN found') // A's reply is not carried (the title still names the session)
  })
})

describe('B4.5: the runner passes displayPrompt', () => {
  it('runner.send(prompt, [], displayPrompt) sends displayPrompt; without it the object has no such key', async () => {
    const fake = createFakeCopilotSessions()
    const summary = { id: 's1', profileId: 'p1', accountId: 'c1', projectPath: join(base, 'project'), title: 't', titleSource: 'first_message', origin: 'dozer', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '', endedAt: null, turns: 0, effort: null, copilotMode: 'ask' } as SessionSummary
    const results: unknown[] = []
    const host: CopilotHost = {
      summary: () => summary,
      append: () => undefined,
      turnResult: (event) => results.push(event),
      apply: () => undefined,
      notice: () => undefined,
      update: (changes) => {
        Object.assign(summary, changes)
      },
      requestPermission: () => Promise.resolve({ kind: 'allow_once' }),
      authFailed: () => undefined,
      setTitle: () => undefined
    }
    const account = { id: 'c1', label: 'Test-Copilot-A', configDir: home1, provider: 'copilot' } as Account
    const runner = createCopilotRunner({ host, account, open: fake.open, folder: join(base, 'project'), run: () => 'ask', now: () => new Date('2026-11-17T10:00:00.000Z') })
    await runner.send('p', [], 'd')
    await until(() => results.length === 1, 'turn one')
    await runner.send('p', [])
    await until(() => results.length === 2, 'turn two')
    const sent = fake.sessions[0]!.sent
    expect(sent[0]).toMatchObject({ prompt: 'p', displayPrompt: 'd' })
    expect(sent[1]).toMatchObject({ prompt: 'p' })
    expect(sent[1]).not.toHaveProperty('displayPrompt')
  })
})

describe('B7.1: the dev fake answers a carried first message', () => {
  it('replies with the size of the whole prompt and the start of the user text; the stored user text is the display text; a plain send is unchanged', async () => {
    const account = { id: 'c2', label: 'Test-Copilot-B', configDir: home2, provider: 'copilot' } as Account
    const client = createDevFakeCopilot({ env: { DOZER_HOME: base } }).open(account) as unknown as { createSession(config: Record<string, unknown>): Promise<{ send(m: unknown): Promise<string>; on(h: (e: { type: string; data?: Record<string, unknown> }) => void): () => void }> }
    const session = await client.createSession({ workingDirectory: base })
    const seen: Array<{ type: string; data?: Record<string, unknown> }> = []
    session.on((event) => seen.push(event))
    const prompt = wrapHandover('The earlier conversation.', 'go on')
    await session.send({ prompt, displayPrompt: 'go on' })
    await until(() => seen.filter((e) => e.type === 'session.idle').length === 1, 'the first idle')
    expect(seen.find((e) => e.type === 'user.message')?.data).toMatchObject({ content: 'go on' })
    expect(seen.find((e) => e.type === 'assistant.message')?.data).toMatchObject({ content: `Fake Copilot reply with the earlier conversation (${prompt.length} characters) to: go on` })
    await session.send({ prompt: 'next' })
    await until(() => seen.filter((e) => e.type === 'session.idle').length === 2, 'the second idle')
    expect(seen.filter((e) => e.type === 'assistant.message')[1]?.data).toMatchObject({ content: 'Fake Copilot reply to: next' })
  })
})
