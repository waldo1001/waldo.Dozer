import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { answerLinkCall, answerToolCall, linkInstruction, linkToolSpecs, type CodexLinks, type LinkToolDeps } from '../src/main/sessions/codex/linkTools'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 121b (B11): the message tools for a Codex sender. Pure tool specs and answers, and a Codex folder session on the dev fake Codex.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-session-messages-codex-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const specNames = (opts: { nest: boolean; message?: boolean }): string[] => linkToolSpecs(opts).map((s) => s.name)

describe('the Codex link tools (B11.1, B11.2)', () => {
  it('T25: send_to_session and list_sessions come with the message flag only', () => {
    expect(specNames({ nest: false, message: true })).toEqual(['read_session', 'wait_for_session', 'send_to_session', 'list_sessions'])
    expect(specNames({ nest: true, message: true })).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'])
    expect(specNames({ nest: false, message: false })).toEqual(['read_session', 'wait_for_session'])
    expect(specNames({ nest: false })).toEqual(['read_session', 'wait_for_session'])
    const send = linkToolSpecs({ nest: false, message: true }).find((s) => s.name === 'send_to_session')!
    expect(send.inputSchema).toEqual({ type: 'object', properties: { link: { type: 'string' }, message: { type: 'string' } }, required: ['link', 'message'], additionalProperties: false })
    expect(send.description).toContain('Send a message into another Dozer session')
    const list = linkToolSpecs({ nest: false, message: true }).find((s) => s.name === 'list_sessions')!
    expect(list.inputSchema).toEqual({ type: 'object', properties: {}, additionalProperties: false })
    expect(list.description).toContain('List the open Dozer sessions on this computer and on every connected computer') // slice 258f
  })

  it('the instruction gets the sentence of B3.4 with the flag only', () => {
    const sentence = ' Use list_sessions to find open sessions and send_to_session to send one a message.'
    expect(linkInstruction({ nest: false, message: true }).endsWith(sentence)).toBe(true)
    expect(linkInstruction({ nest: true, message: true }).endsWith(sentence)).toBe(true)
    expect(linkInstruction({ nest: false, message: false })).not.toContain('send_to_session')
    expect(linkInstruction({ nest: false })).not.toContain('send_to_session')
  })

  it('T26: answerToolCall refuses a send without a message as text; with both it returns what deps.send answers', async () => {
    const calls: Array<[string, string]> = []
    const deps: LinkToolDeps = {
      read: async () => ({ text: 'r', isError: false }),
      wait: async () => ({ text: 'w', isError: false }),
      start: async () => ({ text: 's', isError: false }),
      send: async (link, message) => (calls.push([link, message]), { text: 'Sent to "X".', isError: false }),
      list: async () => ({ text: 'Open Dozer sessions (0).', isError: false })
    }
    const refusal = { contentItems: [{ type: 'inputText', text: 'send_to_session needs a link and a message as text.' }], success: false }
    expect(await answerToolCall({ tool: 'send_to_session', arguments: { link: 'dozer://session/x' } }, deps)).toEqual(refusal)
    expect(await answerToolCall({ tool: 'send_to_session', arguments: { message: 'hi' } }, deps)).toEqual(refusal)
    expect(await answerToolCall({ tool: 'send_to_session', arguments: { link: 'a', message: 5 } }, deps)).toEqual(refusal)
    expect(calls).toHaveLength(0)
    expect(await answerToolCall({ tool: 'send_to_session', arguments: { link: 'dozer://session/x', message: 'hi' } }, deps)).toEqual({ contentItems: [{ type: 'inputText', text: 'Sent to "X".' }], success: true })
    expect(calls).toEqual([['dozer://session/x', 'hi']])
    expect(await answerToolCall({ tool: 'list_sessions', arguments: {} }, deps)).toEqual({ contentItems: [{ type: 'inputText', text: 'Open Dozer sessions (0).' }], success: true })
  })

  it('a session without the message flag gets Dozer has no tool send_to_session (and list_sessions)', async () => {
    const seen: string[] = []
    const links = (message: boolean): CodexLinks => ({ nest: false, message, call: async (tool) => (seen.push(tool), { text: `ok ${tool}`, isError: false }) })
    const off = links(false)
    const noSend = await answerLinkCall({ tool: 'send_to_session', arguments: { link: 'dozer://session/x', message: 'hi' } }, off)
    expect(noSend).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool send_to_session.' }], success: false })
    const noList = await answerLinkCall({ tool: 'list_sessions', arguments: {} }, off)
    expect(noList).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool list_sessions.' }], success: false })
    expect(seen).toEqual([])
    const on = links(true)
    expect((await answerLinkCall({ tool: 'send_to_session', arguments: { link: 'dozer://session/x', message: 'hi' } }, on)).success).toBe(true)
    expect((await answerLinkCall({ tool: 'list_sessions', arguments: {} }, on)).success).toBe(true)
    expect(seen).toEqual(['send_to_session', 'list_sessions'])
  })
})

function setup() {
  const holder: { manager?: SessionManager } = {}
  const grants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => [codex, claude], locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const dev = createDevFakeCodex({ loginMs: 1, slowMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
  const h = createHarness(profiles.map((p) => ({ ...p })), [codex, claude], {
    sessionLinks: links,
    handover,
    archiveRoot: () => join(dir, 'archive'),
    connectCodex: (account) => dev.connect(account)
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  const said = (id: string): string => h.events(id).flatMap((e: ChatEvent) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
  return { ...h, current, said }
}

describe('a Codex session sends a message (B11, T27)', () => {
  it('T27: call-send raises CodexSendToSession; allowed, the Claude receiver gets the message from peer', async () => {
    const h = setup()
    const receiver = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: `call-send ${sessionLinkOf(receiver.id)} hello there friend` })
    await until(() => h.requests(s.id).length > 0, 'the send card')
    const card = h.requests(s.id).at(-1)!
    expect(card.toolName).toBe('CodexSendToSession')
    expect(card.input).toMatchObject({ link: sessionLinkOf(receiver.id), title: 'claude task', message: 'hello there friend' })
    expect(card.offersSession).toBeUndefined() // another account: the broker leaves the flag out (permissions.ts:75)
    await h.manager.answer(s.id, card.id, { kind: 'allow_once' })
    await until(() => h.said(s.id).includes('Fake Codex got:'), 'the reply with the answer')
    expect(h.said(s.id)).toContain(`Sent to "claude task": ${sessionLinkOf(receiver.id)}.`)
    const last = h.events(receiver.id).flatMap((e) => (e.type === 'user_message' ? [e] : [])).at(-1)!
    expect(last.from).toMatchObject({ direction: 'peer', sessionId: s.id })
    expect(last.text).toBe(`${nestedHeader({ direction: 'peer', sessionId: s.id, title: h.current(s.id).title })}\nhello there friend`)
  })
})

describe('thread/start of a Codex session (B2, B11.3)', () => {
  it('a folder session gets the five tools and the sentence; a chat gets read and wait only', async () => {
    const fakes: ThreadsHandle[] = []
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const h = createHarness(profiles.map((p) => ({ ...p })), [codex, claude], {
      sessionLinks: links,
      archiveRoot: () => join(dir, 'archive'),
      chatFolder: () => '/tmp/dozer-test/chat-cwd',
      connectCodex: () => {
        const fake = createFakeCodex()
        fakes.push(scriptThreads(fake, { hold: true }))
        return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
      }
    })
    holder.manager = h.manager
    const names = (p: Record<string, unknown> | undefined): string[] => ((p?.['dynamicTools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
    await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => fakes[0]?.threadStarts.length === 1, 'thread/start')
    expect(names(fakes[0]!.threadStarts[0])).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'])
    expect(String(fakes[0]!.threadStarts[0]!['developerInstructions'])).toContain('Use list_sessions to find open sessions and send_to_session to send one a message.')
    await h.manager.startChat({ accountId: 'x1', firstMessage: 'chat' })
    await until(() => fakes[1]?.threadStarts.length === 1, 'the chat thread/start')
    expect(names(fakes[1]!.threadStarts[0])).toEqual(['read_session', 'wait_for_session'])
    expect(String(fakes[1]!.threadStarts[0]!['developerInstructions'])).not.toContain('send_to_session')
  })

  it('a scheduled run gets the start and message tools too (slice 175b: the scheduleId check of codexLinks is gone)', async () => {
    const fakes: ThreadsHandle[] = []
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const h = createHarness(profiles.map((p) => ({ ...p })), [codex, claude], {
      sessionLinks: links,
      archiveRoot: () => join(dir, 'archive'),
      connectCodex: () => {
        const fake = createFakeCodex()
        fakes.push(scriptThreads(fake, { hold: true }))
        return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
      }
    })
    holder.manager = h.manager
    await h.manager.startScheduledRun(
      { id: 'sch1', name: 'Watch', prompt: 'say hi', cron: '0 8 * * *', permissionMode: 'default', model: null, profileId: 'px', projectPath: '/tmp/project', sourceSessionId: null, paused: false, deletedAt: null, lastSlotAt: null, attention: null, createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z' },
      null,
      new Date(2026, 10, 18, 10, 7)
    )
    await until(() => fakes[0]?.threadStarts.length === 1, 'thread/start of the run')
    const names = ((fakes[0]!.threadStarts[0]!['dynamicTools'] as Array<{ name: string }> | undefined) ?? []).map((t) => t.name)
    expect(names).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'])
    expect(String(fakes[0]!.threadStarts[0]!['developerInstructions'])).toContain('send_to_session')
  })
})

describe('a Codex receiver that asks while the delivery awaits (121a review, finding 1, Codex branch)', () => {
  it('F1c: the message is queued after all, then delivered into the turn when the card is answered', async () => {
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const h = createHarness(profiles.map((p) => ({ ...p })), [codex, claude], {
      sessionLinks: links,
      archiveRoot: () => join(dir, 'archive'),
      connectCodex: () => {
        const fake = createFakeCodex()
        scriptThreads(fake, { hold: true })
        return { transport: fake.transport, stop: async () => void fake.end('exit 0') }
      }
    })
    holder.manager = h.manager
    const internals = h.manager as unknown as { sessions: Map<string, { history?: Promise<void>; pendingMessages: unknown[] }>; broker: { ask(id: string, tool: string, input: Record<string, unknown>, opts: { signal: AbortSignal }): Promise<unknown>; pending(id: string): Array<{ id: string }> } }
    const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
    const users = (id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))

    const receiver = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'go' })
    await until(() => current(receiver.id).status === 'working', 'the working Codex turn')
    const sender = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'sender task' })
    let release!: () => void
    internals.sessions.get(receiver.id)!.history = new Promise<void>((resolve) => (release = resolve))
    const before = users(receiver.id).length

    const sending = h.manager.sendToSession(sender.id, { link: sessionLinkOf(receiver.id), message: 'while you ask' })
    await until(() => h.requests(sender.id).length > 0, 'the send card')
    await h.manager.answer(sender.id, h.requests(sender.id).at(-1)!.id, { kind: 'allow_once' })
    await new Promise((resolve) => setTimeout(resolve, 30)) // the delivery now awaits the held history
    void internals.broker.ask(receiver.id, 'AskUserQuestion', { questions: [{ question: 'Which branch?' }] }, { signal: new AbortController().signal })
    await until(() => current(receiver.id).status === 'waiting', 'the receiver waiting')
    release()
    const out = await sending
    expect(out.isError).toBe(false)
    expect(out.text.startsWith('Queued for "')).toBe(true)
    expect(internals.sessions.get(receiver.id)!.pendingMessages).toHaveLength(1)
    expect(users(receiver.id)).toHaveLength(before)

    await h.manager.answer(receiver.id, internals.broker.pending(receiver.id)[0]!.id, { kind: 'allow_once' })
    await until(() => users(receiver.id).length === before + 1, 'the delivery after the answer')
    expect(users(receiver.id).at(-1)!.from).toMatchObject({ direction: 'peer', sessionId: sender.id })
    expect(users(receiver.id).at(-1)!.text.endsWith('\nwhile you ask')).toBe(true)
    expect(internals.sessions.get(receiver.id)!.pendingMessages).toHaveLength(0)
  })
})
