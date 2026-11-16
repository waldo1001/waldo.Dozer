import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import { migration011 } from '../src/main/db/migrations/011_codex_session'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { TitleService } from '../src/main/overview/titles'
import { assertCodexScrubbed } from '../src/main/codex/env'
import { LinkService } from '../src/main/sessionLinks/service'
import type { HandoverDeps } from '../src/main/sessions/manager'
import { buildShellEnv } from '../src/main/terminal/shellEnv'
import { parseAnswer, parseCodexMode, parseEffort, parseNewChatRequest, parseNewSessionRequest } from '../src/main/sessions/validate'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createFakeCodex, type FakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { createFakeSdk } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary as baseSummary } from './overviewHelpers'

// Slice 68a, B1, B6, B9: a Codex account in the session manager, and what a Codex session must never reach. Fakes and temp folders only.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function codexHarness(script: Partial<ThreadScript> = {}, extra: Parameters<typeof createHarness>[2] = {}, own: typeof profiles = profiles.map((p) => ({ ...p }))) {
  const fakes: Array<{ fake: FakeCodex; threads: ThreadsHandle; stopped: boolean }> = []
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => [codex, claude],
    locate: async () => undefined,
    copy: async () => ({ bytes: 0, from: 'account', files: [] }) as never
  }
  const h = createHarness(own, [codex, claude], {
    connectCodex: () => {
      const fake = createFakeCodex()
      const entry = { fake, threads: scriptThreads(fake, script), stopped: false }
      fakes.push(entry)
      return {
        transport: fake.transport,
        stop: async () => {
          entry.stopped = true
          fake.end('exit 0')
        }
      }
    },
    handover,
    ...extra
  })
  const sessionEvents = (id: string): ChatEvent[] => h.events(id)
  return { ...h, fakes, sessionEvents, current: (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)! }
}

describe('B1: a Codex account starts sessions through the Codex runner', () => {
  it('start no longer throws: the first message starts a thread and a turn, no Claude process runs, and the id is not the thread id', async () => {
    const h = codexHarness()
    const started = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    expect(h.runs).toHaveLength(0)
    expect(started.id).not.toBe('thr-1')
    expect(started).toMatchObject({ accountId: 'x1', permissionMode: 'default', codexMode: 'workspace', model: null, effort: null })
    await until(() => h.current(started.id).codexThreadId === 'thr-1', 'the thread id')
    await until(() => h.current(started.id).status === 'idle', 'the end of the turn')
    expect(h.fakes[0]!.threads.threadStarts[0]).toMatchObject({ cwd: '/tmp/project' })
    const reply = h.sessionEvents(started.id).find((e) => e.type === 'assistant_message')
    expect(reply).toMatchObject({ blocks: [{ type: 'text', text: 'Fake Codex reply to: hello' }] })
    expect(h.repository.get(started.id)).toMatchObject({ codexThreadId: 'thr-1', codexMode: 'workspace' })
    expect(h.current(started.id)).toMatchObject({ turns: 1, unread: true })
  })

  it('a session starts with the mode, model and effort of the request, then of the profile', async () => {
    const h = codexHarness({ hold: true })
    const a = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', codexMode: 'plan', model: 'fake-codex-small', effort: 'low' })
    expect(a).toMatchObject({ codexMode: 'plan', model: 'fake-codex-small', effort: 'low', started: false })
    const withDefaults = codexHarness({ hold: true }, {}, [makeProfile({ id: 'px', accountId: 'x1', defaultCodexMode: 'readOnly', defaultEffort: 'high', defaultModel: 'fake-codex-model' })])
    const b = await withDefaults.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    expect(b).toMatchObject({ codexMode: 'readOnly', effort: 'high', model: 'fake-codex-model' })
    const bare = codexHarness({ hold: true }, {}, [makeProfile({ id: 'px', accountId: 'x1' })])
    const c = await bare.manager.start({ profileId: 'px', projectPath: '/tmp/other' })
    expect(c).toMatchObject({ codexMode: 'workspace', effort: null, model: null })
  })

  it('an empty session starts nothing; the first send starts the app-server', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    expect(h.fakes).toHaveLength(0)
    await h.manager.send(s.id, 'first words')
    expect(h.fakes).toHaveLength(1)
    expect(h.current(s.id).title).toBe('first words')
    await until(() => h.current(s.id).status === 'idle', 'the end of the turn')
  })

  it('startChat on a Codex account is not refused any more and runs read-only without asking', async () => {
    const h = codexHarness()
    const s = await h.manager.startChat({ accountId: 'x1', firstMessage: 'hi' })
    expect(s.codexMode).toBeUndefined()
    await until(() => h.fakes[0]?.threads.turnStarts.length === 1, 'the turn')
    expect(h.fakes[0]!.threads.threadStarts[0]).toMatchObject({ sandbox: 'read-only', approvalPolicy: 'never' })
  })

  it('a start error fails the turn with the notice and the session stays', async () => {
    const h = codexHarness({}, {
      connectCodex: () => {
        throw new Error('spawn ENOENT')
      }
    })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.current(s.id).status === 'error', 'the failed turn')
    expect(h.sessionEvents(s.id)).toContainEqual(expect.objectContaining({ type: 'notice', level: 'error', text: 'Codex could not start: spawn ENOENT.' }))
  })

  it('a Claude account still starts the Claude way', async () => {
    const h = codexHarness()
    await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hello' })
    expect(h.runs).toHaveLength(1)
    expect(h.fakes).toHaveLength(0)
  })

  it('a message while a turn runs is steered and shown; a pending approval blocks it', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'first' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    await h.manager.send(s.id, 'second')
    expect(h.fakes[0]!.threads.steers).toHaveLength(1)
    expect(h.current(s.id).status).toBe('working')
    expect(h.sessionEvents(s.id).filter((e) => e.type === 'user_message').map((e) => (e as { text: string }).text)).toEqual(['first', 'second'])
    void h.fakes[0]!.threads.approve('command')
    await until(() => h.current(s.id).status === 'waiting', 'the card')
    await expect(h.manager.send(s.id, 'third')).rejects.toThrow('Answer the permission request above first.')
  })
})

describe('B5 through the manager: the cards', () => {
  it('a command approval waits as a card; allow for the session answers acceptForSession and the turn goes on', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'approve-command' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const answered = h.fakes[0]!.threads.approve('command')
    await until(() => h.requests(s.id).length === 1, 'the card')
    expect(h.requests(s.id)[0]).toMatchObject({ toolName: 'CodexCommand', input: { command: 'echo fake' } })
    expect(h.current(s.id)).toMatchObject({ status: 'waiting', waitingKind: 'permission' })
    await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'allow_session' })
    await expect(answered).resolves.toEqual({ decision: 'acceptForSession' })
    expect(h.current(s.id).status).toBe('working')
    h.fakes[0]!.threads.finishTurn()
    await until(() => h.current(s.id).status === 'idle', 'the end of the turn')
  })

  it('a question card is a question; its answer reaches Codex by id', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'ask-question' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const answered = h.fakes[0]!.threads.ask([{ id: 'q1', header: 'H', question: 'Which?', isOther: false, isSecret: false, options: [{ label: 'A', description: '' }] }])
    await until(() => h.requests(s.id).length === 1, 'the card')
    expect(h.current(s.id).waitingKind).toBe('question')
    const request = h.requests(s.id)[0]!
    await h.manager.answer(s.id, request.id, { kind: 'answer', updatedInput: { ...request.input, answers: { 'Which?': 'A' } } })
    await expect(answered).resolves.toEqual({ answers: { q1: { answers: ['A'] } } })
  })

  it('writing a message while only a question waits skips it', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'ask-question' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const answered = h.fakes[0]!.threads.ask([{ id: 'q1', header: 'H', question: 'Which?', isOther: false, isSecret: false, options: null }])
    await until(() => h.requests(s.id).length === 1, 'the card')
    await h.manager.send(s.id, 'never mind')
    await expect(answered).resolves.toEqual({ answers: {} })
  })

  it('Stop interrupts the turn, answers a waiting card cancel and leaves the session idle', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'approve-command' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const answered = h.fakes[0]!.threads.approve('command')
    await until(() => h.requests(s.id).length === 1, 'the card')
    await h.manager.stop(s.id)
    await expect(answered).resolves.toEqual({ decision: 'cancel' })
    expect(h.fakes[0]!.threads.interrupts).toHaveLength(1)
    expect(h.current(s.id).status).toBe('idle')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(h.current(s.id).status).toBe('idle')
    expect(h.current(s.id).turns).toBe(0)
  })

  it('a card answered Stop answers cancel and the turn ends idle', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'approve-command' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const answered = h.fakes[0]!.threads.approve('command')
    await until(() => h.requests(s.id).length === 1, 'the card')
    await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'stop' })
    await expect(answered).resolves.toEqual({ decision: 'cancel' })
    h.fakes[0]!.threads.finishTurn('interrupted')
    await until(() => h.current(s.id).status === 'idle', 'idle after Stop')
  })

  it('Done stops the app-server', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.current(s.id).status === 'idle', 'the end of the turn')
    await h.manager.markDone(s.id)
    await until(() => h.fakes[0]!.stopped, 'the process to stop')
    await h.manager.send(s.id, 'back again') // a Done session can be revived: a new process resumes the thread
    await until(() => h.fakes.length === 2, 'a second process')
    await until(() => h.fakes[1]!.threads.turnStarts.length === 1, 'the turn')
    expect(h.fakes[1]!.threads.threadResumes[0]).toMatchObject({ threadId: 'thr-1' })
  })

  it('quitting interrupts a working turn, marks the session interrupted and stops the process', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'long' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    await h.manager.quitAll()
    expect(h.current(s.id).status).toBe('interrupted')
    expect(h.fakes[0]!.threads.interrupts).toHaveLength(1)
    expect(h.fakes[0]!.stopped).toBe(true)
  })
})

describe('B6.4: model, effort and mode', () => {
  it('setModel clears the effort; setEffort and setCodexMode only change the summary', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', effort: 'high' })
    await h.manager.setModel(s.id, 'fake-codex-small')
    expect(h.current(s.id)).toMatchObject({ model: 'fake-codex-small', effort: null })
    await h.manager.setEffort(s.id, 'medium')
    await h.manager.setCodexMode(s.id, 'readOnly')
    expect(h.current(s.id)).toMatchObject({ effort: 'medium', codexMode: 'readOnly' })
    expect(h.fakes).toHaveLength(0)
    await h.manager.send(s.id, 'now')
    expect(h.fakes[0]!.threads.turnStarts[0]).toMatchObject({ model: 'fake-codex-small', effort: 'medium', sandboxPolicy: { type: 'readOnly' } })
  })

  it('setPermissionMode on a Codex session and setCodexMode on a chat are refused', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    await expect(h.manager.setPermissionMode(s.id, 'plan')).rejects.toThrow('Use the Codex mode for this session.')
    const chat = await h.manager.startChat({ accountId: 'x1' })
    await expect(h.manager.setCodexMode(chat.id, 'plan')).rejects.toThrow('A chat always runs read-only.')
  })

  it('validate: the Codex mode and the effort of a request', () => {
    expect(parseCodexMode('plan')).toBe('plan')
    expect(() => parseCodexMode('full')).toThrow('Unknown Codex mode.')
    expect(parseEffort(null)).toBeNull()
    expect(parseEffort('xhigh')).toBe('xhigh')
    for (const bad of ['', 'High', 'a'.repeat(21), 'x1', 5]) expect(() => parseEffort(bad)).toThrow('Unknown effort.')
    expect(parseNewSessionRequest({ profileId: 'p', projectPath: '/tmp', codexMode: 'plan', effort: 'low' })).toMatchObject({ codexMode: 'plan', effort: 'low' })
    expect(parseNewChatRequest({ accountId: 'x1', effort: 'low' })).toMatchObject({ effort: 'low' })
    expect(parseAnswer({ kind: 'stop' })).toEqual({ kind: 'stop' })
  })
})

describe('B4.5 stays the only login rule of a Codex session (FIX round 1)', () => {
  it('a failed Codex turn whose text looks like a Claude login error shows no Claude notice and calls no onAuthFailure', async () => {
    const calls: string[] = []
    const h = codexHarness({ hold: true }, { onAuthFailure: (profileId) => void calls.push(profileId) })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    h.fakes[0]!.threads.finishTurn('failed', { message: 'Failed to authenticate. Please run /login' })
    await until(() => h.current(s.id).status === 'error', 'the failed turn')
    expect(calls).toEqual([])
    expect(h.sessionEvents(s.id).some((e) => e.type === 'notice' && e.text.includes('has expired'))).toBe(false)
  })
})

describe('live command output in the event log (decision 702)', () => {
  it('the deltas of a command are in the log while it runs and gone when its result arrives', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'count' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const base = { threadId: 'thr-1', turnId: 'turn-1' }
    const fake = h.fakes[0]!.fake
    fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'c1', command: 'count', status: 'inProgress' } })
    fake.notify('item/started', { ...base, startedAtMs: 1, item: { type: 'commandExecution', id: 'c2', command: 'other', status: 'inProgress' } })
    for (const n of ['1', '2', '3']) fake.notify('item/commandExecution/outputDelta', { ...base, itemId: 'c1', delta: `${n}\n` })
    fake.notify('item/commandExecution/outputDelta', { ...base, itemId: 'c2', delta: 'other\n' })
    // One event per command and 100 ms window (c1: 1 2 3 together, c2: its line).
    await until(() => h.manager.events(s.id).filter((e) => e.type === 'tool_output_delta').length === 2, 'the deltas')
    fake.notify('item/completed', { ...base, completedAtMs: 2, item: { type: 'commandExecution', id: 'c1', command: 'count', status: 'completed', exitCode: 0, aggregatedOutput: '1\n2\n3\n' } })
    await until(() => h.manager.events(s.id).some((e) => e.type === 'tool_result' && e.toolUseId === 'c1'), 'the result')
    const log = h.manager.events(s.id)
    expect(log.filter((e) => e.type === 'tool_output_delta' && e.toolUseId === 'c1')).toHaveLength(0)
    expect(log.filter((e) => e.type === 'tool_output_delta' && e.toolUseId === 'c2')).toHaveLength(1) // another command still runs
    // A replace event drops the earlier output of its tool and keeps only itself.
    const tail = (text: string) => ({ type: 'tool_output_delta' as const, toolUseId: 'c2', text, replace: true, at: '2026-11-15T10:00:00.000Z' })
    ;(h.manager as unknown as { append(live: unknown, e: unknown): void }).append((h.manager as unknown as { sessions: Map<string, unknown> }).sessions.get(s.id), tail('only this'))
    const c2 = h.manager.events(s.id).filter((e) => e.type === 'tool_output_delta' && e.toolUseId === 'c2')
    expect(c2).toMatchObject([{ text: 'only this', replace: true }])
    // What the window got live is the same stream: the renderer folds it the same way (chatLiveOutput.test.ts).
    expect(h.sessionEvents(s.id).filter((e) => e.type === 'tool_output_delta' && e.toolUseId === 'c1')).toMatchObject([{ text: '1\n2\n3\n' }])
  })
})

describe('B9: Claude-only features never run for a Codex session', () => {
  it('the / menu answers a note before the first message and starts no process', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    expect(await h.manager.commands(s.id, true)).toEqual({ state: 'ready', commands: [], note: 'Skills appear after the first message.' })
    expect(h.runs).toHaveLength(0)
  })

  it('the panel answers from Codex (slice 76a: Context after a report, Connectors from the thread), Tasks stay empty and no handle is touched', async () => {
    const h = codexHarness({ hold: true })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'x' })
    await expect(h.manager.panelContext(s.id)).resolves.toBeNull() // no token report yet
    await until(() => h.fakes[0]?.threads.threadStarts.length === 1, 'the thread')
    await expect(h.manager.panelConnectors(s.id)).resolves.toMatchObject([{ name: 'fx' }, { name: 'codex_apps', source: 'ChatGPT' }])
    await expect(h.manager.panelTasks(s.id)).resolves.toEqual([])
    await expect(h.manager.panelReconnect(s.id, 'fx')).resolves.toBeUndefined()
    await expect(h.manager.panelStopTask(s.id, 't1')).resolves.toBeUndefined()
    expect(h.runs).toHaveLength(0)
  })

  it('handover is refused for a Codex session and to a Codex account', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    await expect(h.manager.handoverPreview(s.id)).rejects.toThrow('Codex sessions cannot continue on another account.')
    await expect(h.manager.continueOnAccount(s.id, 'pc')).rejects.toThrow('Codex sessions cannot continue on another account.')
    const chat = await h.manager.startChat({ accountId: 'x1' })
    await expect(h.manager.continueChatOnAccount(chat.id, 'c1')).rejects.toThrow('Codex sessions cannot continue on another account.')
    const fromClaude = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project', firstMessage: 'hello' })
    await expect(h.manager.continueOnAccount(fromClaude.id, 'px')).rejects.toThrow('A Codex account cannot take over a session.')
  })

  it('linkSubject is undefined for a Codex session and defined for a Claude one', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    const c = await h.manager.start({ profileId: 'pc', projectPath: '/tmp/project' })
    expect(h.manager.linkSubject(s.id)).toBeUndefined()
    expect(h.manager.linkSubject(c.id)).toBeDefined()
  })

  it('the title service starts no run for a Codex session', async () => {
    const { client, runs } = createFakeSdk()
    const applied: string[] = []
    const service = new TitleService({ sdk: () => client, getProfile: () => profiles[0]!, getAccount: () => codex, claudePath: '/opt/claude', loginShellPath: async () => undefined, apply: (_id, title) => void applied.push(title) })
    service.onTurnFinished({ summary: baseSummary({ accountId: 'x1', titleSource: 'first_message', turns: 1 }), firstMessage: 'Fix it', firstReply: 'Fixed' })
    await flush()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(runs).toHaveLength(0)
    expect(applied).toEqual([])
  })

  it('a title from Codex is applied unless the user renamed the session', async () => {
    const h = codexHarness()
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => h.fakes[0]?.threads.turnStarts.length === 1, 'the turn')
    h.fakes[0]!.fake.notify('thread/name/updated', { threadId: 'thr-1', threadName: 'Codex named it' })
    await until(() => h.current(s.id).title === 'Codex named it', 'the title')
    expect(h.current(s.id).titleSource).toBe('generated')
    await h.manager.rename(s.id, 'Mine')
    h.fakes[0]!.fake.notify('thread/name/updated', { threadId: 'thr-1', threadName: 'Again' })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(h.current(s.id).title).toBe('Mine')
  })
})

describe('B9.4: links to a Codex session', () => {
  it('a read or a wait on one is refused with the later-update text, and never reads its events', async () => {
    let loaded = 0
    const codexId = '11111111-1111-4111-8111-111111111111'
    const goneId = '22222222-2222-4222-8222-222222222222'
    const service = new LinkService({
      grants: { has: () => true } as never,
      subject: () => undefined,
      isCodexSession: (id) => id === codexId,
      chain: (id) => [id],
      loadEvents: async () => {
        loaded += 1
        return []
      },
      readerBusy: () => true,
      now: () => 0,
      sleep: async () => undefined
    })
    const expected = { text: 'Links to Codex sessions come with a later update.', isError: true }
    await expect(service.read('reader', { link: sessionLinkOf(codexId) })).resolves.toEqual(expected)
    await expect(service.wait('reader', { link: sessionLinkOf(codexId) })).resolves.toEqual(expected)
    await expect(service.read('reader', { link: sessionLinkOf(goneId) })).resolves.toMatchObject({ text: 'That session no longer exists in Claunes.' })
    expect(loaded).toBe(0)
  })
})

describe('decision 697: assertCodexScrubbed and the one CLAUDE_CONFIG_DIR it accepts', () => {
  it('accepts exactly the /dev/null value and still refuses any other CLAUDE_CONFIG_DIR', () => {
    const ok = { CODEX_HOME: '/c', CLAUDE_CONFIG_DIR: '/dev/null/claunes-codex-terminal' }
    expect(assertCodexScrubbed(ok)).toBe(ok)
    for (const value of ['/home/x/.claude', '/dev/null/claunes-codex-terminal2', '/dev/null', '', '/dev/null/claunes-codex-terminal/']) {
      expect(() => assertCodexScrubbed({ CODEX_HOME: '/c', CLAUDE_CONFIG_DIR: value })).toThrow('Refusing to start Codex with CLAUDE_CONFIG_DIR in its environment')
    }
    expect(() => assertCodexScrubbed({ CODEX_HOME: '/c', CLAUDE_CONFIG_DIR_OTHER: 'x' })).toThrow()
  })
})

describe('B9.2: the terminal of a Codex account', () => {
  it('has CODEX_HOME of the account and no Claude config dir', () => {
    const env = buildShellEnv({
      base: { PATH: '/usr/bin', HOME: '/home/x', CLAUDE_CONFIG_DIR: '/home/x/.claude', OPENAI_API_KEY: 'sk-leak', CODEX_API_KEY: 'leak' },
      configDir: '/tmp/claunes-test/accounts/x1/codex',
      provider: 'codex',
      loginShellPath: '/opt/bin:/usr/bin',
      initDir: '/tmp/claunes-test/terminal/init',
      shellName: 'zsh'
    })
    expect(env['CODEX_HOME']).toBe('/tmp/claunes-test/accounts/x1/codex')
    expect(env['PATH']).toBe('/opt/bin:/usr/bin')
    expect(env['TERM']).toBe('xterm-256color')
    expect(env['ZDOTDIR']).toBe('/tmp/claunes-test/terminal/init/zsh')
        // Decision 697: CLAUDE_CONFIG_DIR is the dir no claude can use, never the host's own value.
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/dev/null/claunes-codex-terminal')
    expect(env['CLAUNES_CODEX_NO_CLAUDE_DIR']).toBe('/dev/null/claunes-codex-terminal')
    for (const name of ['CLAUNES_CONFIG_DIR', 'OPENAI_API_KEY', 'CODEX_API_KEY']) expect(Object.keys(env)).not.toContain(name)
  })

  it('a Claude account keeps its config dir', () => {
    const env = buildShellEnv({ base: { PATH: '/usr/bin' }, configDir: '/tmp/claunes-test/accounts/c1/claude', initDir: '/tmp/i', shellName: 'bash' })
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/c1/claude')
    expect(Object.keys(env)).not.toContain('CODEX_HOME')
  })
})

describe('B6.1: migration 011 and the repository', () => {
  let dir: string
  let cdb: ClaunesDb
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-codex-session-'))
  })
  afterEach(() => {
    cdb?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const columns = (c: ClaunesDb): string[] => (c.db.prepare('PRAGMA table_info(sessions)').all() as { name: string }[]).map((x) => x.name)

  it('is registered as version 11, adds the three columns to an old database and runs twice', () => {
    expect(ALL_MIGRATIONS.find((m) => m.version === 11)).toMatchObject({ version: 11, name: 'codex_session' })
    const file = join(dir, 'migrate.db')
    const old = openDatabase(file, ALL_MIGRATIONS.filter((m) => m.version < 11))
    expect(columns(old)).not.toContain('codex_thread_id')
    old.db
      .prepare("INSERT INTO sessions (id, project_path, title, title_source, origin, status, permission_mode, started_at) VALUES ('old', '/work/a', 't', 'first_message', 'claunes', 'idle', 'default', '2026-11-05T10:00:00.000Z')")
      .run()
    old.close()
    cdb = openDatabase(file)
    expect(columns(cdb)).toEqual(expect.arrayContaining(['codex_thread_id', 'codex_mode', 'effort']))
    const old2 = makeSessionsRepo(cdb).get('old')!
    expect(old2).not.toHaveProperty('codexThreadId')
    expect(old2).not.toHaveProperty('codexMode')
    expect(old2).not.toHaveProperty('effort')
    migration011.up(cdb.db)
    migration011.up(cdb.db)
    expect(columns(cdb).filter((c) => c === 'effort')).toHaveLength(1)
  })

  it('a summary with the three fields round-trips; without them the fields stay absent', () => {
    cdb = openDatabase(join(dir, 'claunes.db'))
    const repo = makeSessionsRepo(cdb)
    repo.upsert(baseSummary({ id: 'k1', codexThreadId: 'thr-1', codexMode: 'plan', effort: 'high' }))
    repo.upsert(baseSummary({ id: 'k2' }))
    expect(repo.get('k1')).toMatchObject({ codexThreadId: 'thr-1', codexMode: 'plan', effort: 'high' })
    expect(repo.get('k2')).not.toHaveProperty('codexThreadId')
    expect(repo.get('k2')).not.toHaveProperty('effort')
    repo.upsert(baseSummary({ id: 'k1', codexThreadId: 'thr-1', codexMode: 'readOnly', effort: null }))
    expect(repo.get('k1')).toMatchObject({ codexMode: 'readOnly' })
    expect(repo.get('k1')).not.toHaveProperty('effort')
  })
})
