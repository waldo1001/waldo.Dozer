import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { RpcError, codexHandshake, createRpcPeer } from '../src/main/codex/rpc'
import { historyEvents } from '../src/main/sessions/codex/history'
import type { Turn } from '../src/main/sessions/codex/translate'
import { InMemorySessionRepository } from '../src/main/sessions/repository'
import { codexHarness, until } from './fakes/codexHarness'

// Slice 68b, B8 (P6): the conversation of a reopened Codex session, rebuilt from `thread/resume` through the pinned binary.
const turn = (id: string, items: Turn['items']): Turn => ({ id, status: 'completed', items, durationMs: 5 })
const user = (id: string, text: string, at = 1000): unknown => ({ type: 'userMessage', id, content: [{ type: 'text', text, text_elements: [] }], startedAtMs: at })
const agent = (id: string, text: string, at = 2000): unknown => ({ type: 'agentMessage', id, text, phase: null, completedAtMs: at })
const command = (id: string, at = 3000): unknown => ({ type: 'commandExecution', id, command: 'ls', status: 'completed', exitCode: 0, aggregatedOutput: 'a.txt', startedAtMs: at - 1, completedAtMs: at })

const twoTurns = (): Turn[] => [turn('t1', [user('u1', 'first question'), agent('a1', 'first answer')] as never), turn('t2', [user('u2', 'second question'), command('c1'), agent('a2', 'second answer')] as never)]

describe('historyEvents', () => {
  it('gives user_message, assistant_message, tool_use and tool_result, oldest first', () => {
    const events = historyEvents(twoTurns(), false, { model: 'm1' })
    expect(events.map((e) => e.type)).toEqual(['user_message', 'assistant_message', 'user_message', 'assistant_message', 'tool_result', 'assistant_message'])
    expect(events[0]).toMatchObject({ type: 'user_message', text: 'first question', attachments: [] })
    expect(events[1]).toMatchObject({ type: 'assistant_message', model: 'm1', blocks: [{ type: 'text', text: 'first answer' }] })
    expect(events[3]).toMatchObject({ type: 'assistant_message', blocks: [{ type: 'tool_use', id: 'c1', name: 'Bash', input: { command: 'ls' } }] })
    expect(events[4]).toMatchObject({ type: 'tool_result', toolUseId: 'c1', content: 'a.txt', isError: false })
  })

  it('takes `at` from completedAtMs, else startedAtMs', () => {
    const events = historyEvents(twoTurns(), false, { model: null })
    expect(events[0]).toMatchObject({ at: new Date(1000).toISOString() })
    expect(events[1]).toMatchObject({ at: new Date(2000).toISOString() })
    expect(events[4]).toMatchObject({ at: new Date(3000).toISOString() })
  })

  it('joins the text inputs of a user message and shows a picture as [image]', () => {
    const item = { type: 'userMessage', id: 'u', content: [{ type: 'text', text: 'look', text_elements: [] }, { type: 'localImage', path: '/tmp/a.png' }] }
    expect(historyEvents([turn('t', [item] as never)], false, { model: null })[0]).toMatchObject({ type: 'user_message', text: 'look\n\n[image]' })
  })

  it('hasOlder puts the notice first', () => {
    const events = historyEvents(twoTurns(), true, { model: null })
    expect(events[0]).toMatchObject({ type: 'notice', level: 'info', text: 'Older messages of this Codex session are not shown.' })
    expect(events).toHaveLength(7)
    expect(historyEvents(twoTurns(), false, { model: null })).toHaveLength(6)
  })

  it('shows the other items as live does (a picture is one notice) and nothing for what live shows nothing for', () => {
    const items = [{ type: 'imageGeneration', id: 'i1' }, { type: 'somethingNew', id: 'n1' }]
    expect(historyEvents([turn('t', items as never)], false, { model: null }).map((e) => e.type)).toEqual(['notice'])
  })
})

describe('a reopened Codex session shows its earlier messages', () => {
  type Setup = NonNullable<Parameters<typeof codexHarness>[0]>['setup']
  const resumeWith = (turnsDesc: Turn[], nextCursor: string | null = null): Setup => (fake, threads) =>
    fake.on('thread/resume', (params) => {
      threads.threadResumes.push(params as Record<string, unknown>)
      return { thread: { id: (params as { threadId: string }).threadId }, model: 'fake-codex-model', reasoningEffort: null, collaborationMode: null, initialTurnsPage: { data: turnsDesc, nextCursor } }
    })

  async function startAndRestart(setup: Parameters<typeof codexHarness>[0] = {}) {
    const repository = new InMemorySessionRepository()
    const before = codexHarness({ extra: { repository } })
    const s = await before.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => before.current(s.id).status === 'idle', 'the end of the first turn')
    const after = codexHarness({ ...setup, extra: { repository } }) // the app was restarted: same database, no live session
    return { s, before, after }
  }

  it('loadEvents resumes the thread with the page request, shows the turns oldest first and keeps that process for the next send', async () => {
    const { s, after } = await startAndRestart({ setup: resumeWith([...twoTurns()].reverse()) })
    const events = await after.manager.loadEvents(s.id)
    expect(after.fakes).toHaveLength(1)
    expect(after.fakes[0]!.threads.threadResumes[0]).toMatchObject({ threadId: 'thr-1', cwd: '/tmp/project', initialTurnsPage: { limit: 30, sortDirection: 'desc' } })
    const texts = events.flatMap((e) => (e.type === 'user_message' ? [e.text] : e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : []))
    expect(texts).toEqual(['first question', 'first answer', 'second question', 'second answer'])
    expect(events[events.length - 1]).toMatchObject({ type: 'status' }) // the history is in front of the status event of the rehydration
    await after.manager.send(s.id, 'and now')
    await until(() => after.current(s.id).status === 'idle', 'the turn')
    expect(after.fakes).toHaveLength(1) // no second process
    expect(after.fakes[0]!.threads.threadResumes).toHaveLength(1)
    expect(after.fakes[0]!.threads.threadStarts).toHaveLength(0)
    expect(after.fakes[0]!.threads.turnStarts).toHaveLength(1)
    const again = await after.manager.loadEvents(s.id)
    expect(again.filter((e) => e.type === 'user_message').map((e) => (e as { text: string }).text)).toEqual(['first question', 'second question', 'and now'])
  })

  it('a next cursor adds the notice before the turns', async () => {
    const { s, after } = await startAndRestart({ setup: resumeWith([...twoTurns()].reverse(), 'more') })
    const events = await after.manager.loadEvents(s.id)
    expect(events[0]).toMatchObject({ type: 'notice', level: 'info', text: 'Older messages of this Codex session are not shown.' })
  })

  it('a resume error leaves the chat empty with the notice, and sending resumes the thread again first', async () => {
    let calls = 0
    const { s, after } = await startAndRestart({
      setup: (fake, threads) => {
        fake.on('thread/resume', (params) => {
          calls += 1
          threads.threadResumes.push(params as Record<string, unknown>)
          if (calls === 1) throw new RpcError(-32600, 'no rollout found')
          return { thread: { id: (params as { threadId: string }).threadId }, model: 'fake-codex-model', reasoningEffort: null, collaborationMode: null, initialTurnsPage: null }
        })
      }
    })
    const events = await after.manager.loadEvents(s.id)
    expect(events.filter((e) => e.type === 'notice')).toEqual([expect.objectContaining({ level: 'warning', text: 'Codex could not load this session: no rollout found.' })])
    expect(events.some((e) => e.type === 'user_message')).toBe(false)
    expect(after.fakes[0]!.stopped).toBe(true)
    await after.manager.send(s.id, 'try again')
    await until(() => after.current(s.id).status === 'idle', 'the turn')
    expect(calls).toBe(2)
    expect(after.fakes).toHaveLength(2)
    expect(after.fakes[1]!.threads.turnStarts).toHaveLength(1)
  })

  it('a session that never sent opens empty and starts no process', async () => {
    const repository = new InMemorySessionRepository()
    const before = codexHarness({ extra: { repository } })
    const s = await before.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    const after = codexHarness({ extra: { repository } })
    const events = await after.manager.loadEvents(s.id)
    expect(events.map((e) => e.type)).toEqual(['status'])
    expect(after.fakes).toHaveLength(0)
  })

  it('a session that is still in memory shows its own log and does not read the thread again', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.current(s.id).status === 'idle', 'the turn')
    const events = await h.manager.loadEvents(s.id)
    expect(events.filter((e) => e.type === 'user_message')).toHaveLength(1)
    expect(h.fakes[0]!.threads.threadResumes).toHaveLength(0)
  })
})

describe('the dev fake Codex remembers its threads for a reopened session (smoke)', () => {
  it('thread/resume with initialTurnsPage answers the turns of an earlier app run, newest first', async () => {
    const root = mkdtempSync(join(tmpdir(), 'claunes-dev-fake-'))
    const claunes = join(root, 'claunes-home') // CLAUNES_HOME of this test, passed through env
    const home = join(root, 'codex-home') // the account's Codex home: the fake must leave it alone
    mkdirSync(claunes)
    mkdirSync(home)
    const env = { CLAUNES_HOME: claunes }
    try {
      const account = { id: 'x9', label: 'Test-Codex', configDir: home, provider: 'codex' as const, lastAccountEmail: null, lastAuthState: 'logged_in' as const, lastAuthCheckedAt: null, createdAt: '2026-11-14T10:00:00.000Z', deletedAt: null }
      const open = async (fake: ReturnType<typeof createDevFakeCodex>) => {
        const connection = fake.connect(account)
        const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: 2000 })
        await codexHandshake(peer, { version: 'test', experimentalApi: true })
        return { connection, peer }
      }
      const first = await open(createDevFakeCodex({ loginMs: 1, slowMs: 1, env }))
      const started = await first.peer.request<{ thread: { id: string } }>('thread/start', { cwd: '/tmp' })
      const completed = new Promise<void>((resolve) => first.peer.onNotification((method) => method === 'turn/completed' && resolve()))
      await first.peer.request('turn/start', { threadId: started.thread.id, input: [{ type: 'text', text: 'hello there', text_elements: [] }] })
      await completed
      await first.connection.stop()
      // Safety (decisions 62, 63, 69): the fake keeps its memory under CLAUNES_HOME and writes nothing into the Codex home.
      expect(readdirSync(home)).toEqual([])
      expect(existsSync(join(claunes, 'fake-codex', 'x9.json'))).toBe(true)
      const second = await open(createDevFakeCodex({ loginMs: 1, slowMs: 1, env })) // the app was restarted: a new fake, the same CLAUNES_HOME
      const resumed = await second.peer.request<{ initialTurnsPage: { data: Turn[]; nextCursor: string | null } }>('thread/resume', { threadId: started.thread.id, initialTurnsPage: { limit: 30, sortDirection: 'desc' } })
      expect(resumed.initialTurnsPage.nextCursor).toBeNull()
      const events = historyEvents([...resumed.initialTurnsPage.data].reverse(), false, { model: null })
      expect(events.map((e) => e.type)).toEqual(['user_message', 'assistant_message'])
      expect(events[0]).toMatchObject({ text: 'hello there' })
      expect(events[1]).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Codex reply to: hello there' }] })
      await second.connection.stop()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('a reopened Codex session asks for the full items (release 0.8.0)', () => {
  const stored = [
    { id: 't1', items: [user('u1', 'make a plan'), { type: 'plan', id: 'p1', text: '1. Look\n2. Change' }, agent('a1', 'OK')] },
    { id: 't2', items: [user('u2', 'run it'), { type: 'agentMessage', id: 'a2', text: 'Running it now.', phase: null, completedAtMs: 2000 }, command('c1'), agent('a3', 'Done.')] }
  ] as never

  it('thread/resume carries itemsView full; the plan, the command and the earlier agent message are all shown', async () => {
    const repository = new InMemorySessionRepository()
    const before = codexHarness({ extra: { repository } })
    const s = await before.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => before.current(s.id).status === 'idle', 'the end of the first turn')
    const after = codexHarness({ script: { history: stored }, extra: { repository } })
    const events = await after.manager.loadEvents(s.id)
    expect(after.fakes[0]!.threads.threadResumes[0]).toMatchObject({ initialTurnsPage: { limit: 30, sortDirection: 'desc', itemsView: 'full' } })
    const texts = events.flatMap((e) => (e.type === 'user_message' ? [e.text] : e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : []))
    expect(texts).toEqual(['make a plan', '1. Look\n2. Change', 'OK', 'run it', 'Running it now.', 'Done.'])
    expect(events.some((e) => e.type === 'assistant_message' && e.blocks.some((b) => b.type === 'tool_use' && b.name === 'Bash'))).toBe(true)
    expect(events.some((e) => e.type === 'tool_result' && e.toolUseId === 'c1')).toBe(true)
  })
})
