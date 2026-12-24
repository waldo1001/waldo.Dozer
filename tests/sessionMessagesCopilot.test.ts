import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { translateCopilotEvent } from '../src/main/sessions/copilot/translate'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { nestedHeader } from '../src/shared/nestedSessions'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 121b (B11): the message tools for a Copilot sender, on the dev fake Copilot. Fakes and temp folders only.
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

let dir: string
let cdb: DozerDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-session-messages-copilot-')))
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

function setup() {
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => [copilot, claude], locate: async () => undefined, copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never }
  const dev = createDevFakeCopilot({ loginMs: 1, env: { DOZER_HOME: join(dir, 'home') } })
  const h = createHarness(profiles.map((p) => ({ ...p })), [copilot, claude], {
    sessionLinks: links,
    handover,
    archiveRoot: () => join(dir, 'archive'),
    chatFolder: () => '/tmp/dozer-test/chat-cwd',
    openCopilot: ((account: never) => dev.open(account)) as never
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  const said = (id: string): string => h.events(id).flatMap((e: ChatEvent) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
  return { ...h, current, said }
}

describe('a Copilot session and the message tools (B11)', () => {
  it('T28: call-send raises CopilotSendToSession; allowed, the Claude receiver gets the message from peer', async () => {
    const h = setup()
    const receiver = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: `call-send ${sessionLinkOf(receiver.id)} hello there friend` })
    await until(() => h.requests(s.id).length > 0, 'the send card')
    const card = h.requests(s.id).at(-1)!
    expect(card.toolName).toBe('CopilotSendToSession')
    expect(card.input).toMatchObject({ link: sessionLinkOf(receiver.id), title: 'claude task', message: 'hello there friend' })
    expect(card.offersSession).toBeUndefined() // another account: the broker leaves the flag out (permissions.ts:75)
    await h.manager.answer(s.id, card.id, { kind: 'allow_once' })
    await until(() => h.said(s.id).includes('(tool: Sent to'), 'the reply with the answer')
    expect(h.said(s.id)).toContain(`Sent to "claude task": ${sessionLinkOf(receiver.id)}.`)
    const last = h.events(receiver.id).flatMap((e) => (e.type === 'user_message' ? [e] : [])).at(-1)!
    expect(last.from).toMatchObject({ direction: 'peer', sessionId: s.id })
    expect(last.text).toBe(`${nestedHeader({ direction: 'peer', sessionId: s.id, title: h.current(s.id).title })}\nhello there friend`)
    expect(h.events(s.id).some((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.name === 'DozerLink' && (b.input as { tool?: string }).tool === 'send_to_session'))).toBe(true)
  })

  it('T29: call-list answers the B9 text', async () => {
    const h = setup()
    const other = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'claude task' })
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'call-list' })
    await until(() => h.said(s.id).includes('(tool:'), 'the reply with the list')
    expect(h.said(s.id)).toContain('(tool: Open Dozer sessions (1). Listing them gives no access to read them.')
    expect(h.said(s.id)).toContain(`- "claude task" ${sessionLinkOf(other.id)}`)
    expect(h.requests(s.id)).toHaveLength(0) // listing raises no card
  })

  it('list-tools names the seven tools of a folder session', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'list-tools' })
    await until(() => h.said(s.id).includes('(tool:'), 'the reply with the tool names')
    expect(h.said(s.id)).toContain('read_session, wait_for_session, start_session, list_spaces, list_profiles, mark_session_done, send_to_session, list_sessions')
  })

  it('a chat on Copilot has no message tools', async () => {
    const h = setup()
    const s = await h.manager.startChat({ accountId: 'k1', firstMessage: 'list-tools' })
    await until(() => h.said(s.id).includes('(tool:'), 'the reply with the tool names')
    expect(h.said(s.id)).toContain('(tool: read_session, wait_for_session)')
  })

  it('a scheduled run on Copilot gets the start and message tools too (slice 175b: the scheduleId check of codexLinks is gone)', async () => {
    const h = setup()
    const run = await h.manager.startScheduledRun(
      { id: 'sch1', name: 'Watch', prompt: 'say hi', cron: '0 8 * * *', permissionMode: 'default', model: null, profileId: 'pk', projectPath: '/tmp/project', sourceSessionId: null, paused: false, deletedAt: null, lastSlotAt: null, attention: null, createdAt: '2026-11-18T00:00:00.000Z', updatedAt: '2026-11-18T00:00:00.000Z' },
      null,
      new Date(2026, 10, 18, 10, 7)
    )
    await until(() => h.said(run.id).includes('Fake Copilot reply'), 'the first reply')
    await until(() => h.current(run.id).status === 'idle', 'idle')
    await h.manager.send(run.id, 'list-tools')
    await until(() => h.said(run.id).includes('(tool:'), 'the reply with the tool names')
    expect(h.said(run.id)).toContain('(tool: read_session, wait_for_session, start_session, list_spaces, list_profiles, mark_session_done, send_to_session, list_sessions)')
  })
})

describe('what the chat shows of a message tool call (B11.4)', () => {
  const start = (toolName: string, args: Record<string, unknown>) =>
    translateCopilotEvent({ type: 'tool.execution_start', data: { toolCallId: 't1', toolName, arguments: args } }, { model: null, now: () => new Date('2026-11-27T10:00:00Z') })

  it('send_to_session shows the link (cut at 300 characters), never the message; list_sessions shows only its name', () => {
    const [sent] = start('send_to_session', { link: 'x'.repeat(400), message: 'a secret message' })
    expect(sent).toMatchObject({ type: 'assistant_message' })
    const block = (sent as Extract<ChatEvent, { type: 'assistant_message' }>).blocks[0]
    expect(block).toEqual({ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'send_to_session', link: 'x'.repeat(300) } })
    const [listed] = start('list_sessions', {})
    expect((listed as Extract<ChatEvent, { type: 'assistant_message' }>).blocks[0]).toEqual({ type: 'tool_use', id: 't1', name: 'DozerLink', input: { tool: 'list_sessions' } })
  })
})

describe('a Copilot receiver that asks while the delivery awaits (121b review, the Copilot copy of F1c)', () => {
  it('F1c-copilot: the message is queued after all, then delivered into the turn when the card is answered', async () => {
    const h = setup()
    const internals = h.manager as unknown as { sessions: Map<string, { history?: Promise<void>; pendingMessages: unknown[] }>; broker: { ask(id: string, tool: string, input: Record<string, unknown>, opts: { signal: AbortSignal }): Promise<unknown>; pending(id: string): Array<{ id: string }> } }
    const users = (id: string) => h.events(id).flatMap((e) => (e.type === 'user_message' ? [e] : []))

    const receiver = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: 'count-live' })
    await until(() => h.current(receiver.id).status === 'working', 'the working Copilot turn')
    const sender = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'sender task' })
    let release!: () => void
    internals.sessions.get(receiver.id)!.history = new Promise<void>((resolve) => (release = resolve))
    const before = users(receiver.id).length

    const sending = h.manager.sendToSession(sender.id, { link: sessionLinkOf(receiver.id), message: 'while you ask' })
    await until(() => h.requests(sender.id).length > 0, 'the send card')
    await h.manager.answer(sender.id, h.requests(sender.id).at(-1)!.id, { kind: 'allow_once' })
    await new Promise((resolve) => setTimeout(resolve, 30)) // the delivery now awaits the held history
    void internals.broker.ask(receiver.id, 'AskUserQuestion', { questions: [{ question: 'Which branch?' }] }, { signal: new AbortController().signal })
    await until(() => h.current(receiver.id).status === 'waiting', 'the receiver waiting')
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
