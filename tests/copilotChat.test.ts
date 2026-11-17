import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copilotRunMode } from '../src/main/sessions/copilot/chat'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 74b, B11.1 (decision 337, P4): a plain chat on a Copilot account runs in the shared chat folder, in run mode `chat`, with model and
// effort like a session and no mode picker. Fakes and temp folders only.
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const FOLDER = '/tmp/claunes-test/chat-cwd'

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function chatHarness(options: { hold?: boolean } = {}) {
  const fake = createFakeCopilotSessions({ hold: options.hold })
  const h = createHarness([makeProfile({ id: 'pk', accountId: 'k1' })], [copilot], { openCopilot: fake.open, chatFolder: () => FOLDER })
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  return { ...h, fake, current }
}

describe('copilotRunMode', () => {
  const summary = (copilotMode?: SessionSummary['copilotMode']): Pick<SessionSummary, 'copilotMode'> => ({ copilotMode })
  it('a chat is `chat`; a session is its mode, `ask` when it has none', () => {
    expect(copilotRunMode(summary('autopilot'), true)).toBe('chat')
    expect(copilotRunMode(summary(undefined), true)).toBe('chat')
    expect(copilotRunMode(summary('plan'), false)).toBe('plan')
    expect(copilotRunMode(summary(null), false)).toBe('ask')
    expect(copilotRunMode(summary(undefined), false)).toBe('ask')
  })
})

describe('a Copilot chat', () => {
  it('runs in the chat folder in run mode chat: reads inside and web addresses pass, everything else is denied or asks', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'hi' })
    await until(() => h.current(chat.id).turns === 1, 'the first turn')
    const session = h.fake.sessions[0]!
    expect(session.config).toMatchObject({ workingDirectory: FOLDER, streaming: true })
    expect(session.sent[0]).toMatchObject({ agentMode: 'interactive' })
    expect(chat.copilotMode ?? null).toBeNull()
    expect(await session.request('write', { fileName: `${FOLDER}/a.txt`, diff: '', canOfferSessionApproval: false })).toEqual({ kind: 'reject', feedback: 'This is a read-only chat: it does not change files.' })
    expect(await session.request('shell', { fullCommandText: 'ls', commands: [{ identifier: 'ls' }], possiblePaths: [], possibleUrls: [], canOfferSessionApproval: true })).toEqual({ kind: 'reject', feedback: 'This is a read-only chat: it does not run commands.' })
    expect(await session.request('read', { path: '/etc/hosts' })).toEqual({ kind: 'reject', feedback: 'This is a read-only chat in its own folder.' })
    expect(await session.request('read', { path: `${FOLDER}/notes.md` })).toEqual({ kind: 'approve-once' })
    expect(await session.request('url', { url: 'https://example.com' })).toEqual({ kind: 'approve-once' })
    expect(h.requests(chat.id)).toHaveLength(0) // no card for any of them
  })

  it('takes a model and an effort at start, as a session does, and sends them to Copilot', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'hi', model: 'fake-copilot-small', effort: 'high' })
    expect(chat).toMatchObject({ model: 'fake-copilot-small', effort: 'high' })
    await until(() => h.current(chat.id).turns === 1, 'the turn')
    expect(h.fake.sessions[0]!.config).toMatchObject({ model: 'fake-copilot-small', reasoningEffort: 'high' })
  })

  it('setModel resets the effort, setEffort changes it, and the next send applies both with setModel', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'hi', model: 'fake-copilot-small', effort: 'high' })
    await until(() => h.current(chat.id).turns === 1, 'the first turn')
    await h.manager.setModel(chat.id, 'fake-copilot-large')
    expect(h.current(chat.id)).toMatchObject({ model: 'fake-copilot-large', effort: null })
    await h.manager.setEffort(chat.id, 'low')
    await h.manager.send(chat.id, 'again')
    await until(() => h.current(chat.id).turns === 2, 'the second turn')
    expect(h.fake.sessions[0]!.calls.filter((c) => c.method === 'setModel').map((c) => c.args)).toEqual([['fake-copilot-large', { reasoningEffort: 'low' }]])
  })

  it('has no mode: setCopilotMode refuses, and setPermissionMode points at the Copilot mode', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'k1' })
    await expect(h.manager.setCopilotMode(chat.id, 'plan')).rejects.toThrow('A Copilot chat always runs read-only.')
    await expect(h.manager.setPermissionMode(chat.id, 'plan')).rejects.toThrow('Use the Copilot mode for this session.')
  })

  it('inlines a text file of the chat into the prompt (decision 941), refuses any other file, and refuses a picture for a model that does not read pictures before anything starts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-copilot-chat-'))
    try {
      const note = join(dir, 'note.txt')
      writeFileSync(note, 'plain')
      const h = chatHarness()
      h.fake.models = [{ id: 'blind', name: 'Blind', capabilities: { supports: { vision: false } } }]
      const chat = await h.manager.startChat({ accountId: 'k1', firstMessage: 'see', attachments: [{ name: 'note.txt', kind: 'text', path: note }] })
      await until(() => h.current(chat.id).turns === 1, 'the turn')
      expect(h.fake.sessions[0]!.sent[0]).toMatchObject({ prompt: 'see\n\n--- note.txt ---\nplain' })
      expect(h.fake.sessions[0]!.sent[0]!['attachments']).toBeUndefined()
      expect((h.events(chat.id).find((e): e is Extract<ChatEvent, { type: 'user_message' }> => e.type === 'user_message'))?.files).toEqual([{ name: 'note.txt', kind: 'text', size: 5, delivery: 'inline' }])
      const pdf = join(dir, 'paper.pdf')
      writeFileSync(pdf, '%PDF-1.4 fake')
      await expect(h.manager.send(chat.id, 'read', [{ name: 'paper.pdf', kind: 'pdf', path: pdf }])).rejects.toThrow('A Copilot chat takes images and text files only.')

      await h.manager.setModel(chat.id, 'blind')
      const png = join(dir, 'shot.png')
      writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))
      await expect(h.manager.send(chat.id, 'look', [{ name: 'shot.png', kind: 'image', path: png }])).rejects.toThrow('This model does not read pictures.')
      expect(h.current(chat.id).status).toBe('idle') // the refusal changed nothing
      expect(h.fake.sessions[0]!.sent).toHaveLength(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
