import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gzipSync } from 'node:zlib'
import { ARCHIVE_COPY_NOTICE, NO_ARCHIVE_COPY, archiveCopyPath, archivePictureCandidates, codexReplay, forgetArchivePictures } from '../src/main/archive/codexReplay'
import { archiveReplay } from '../src/main/archive/replay'
import type { CodexConnection } from '../src/main/codex/connection'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { NO_PICTURE } from '../src/main/sessions/codex/pictures'
import type { Account, ChatEvent, SessionSummary } from '../src/shared/contracts'
import { MessageList } from '../src/renderer/src/chat/MessageList'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { resumeState } from '../src/renderer/src/archive/model'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { codexHandshake, createRpcPeer } from '../src/main/codex/rpc'
import { historyEvents } from '../src/main/sessions/codex/history'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { claudeAccount, codexAccount, codexHarness, until } from './fakes/codexHarness'
import { useDb } from './archiveIndex.helpers'
import { indexFile } from '../src/main/archive/index/indexer'

// Slice 77b: the archive shows a Codex conversation (`thread/read`, else the archive copy), a picture of it, and Resume keeps its thread.
const db = useDb()

const THREAD = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0077'
const NAME = `rollout-2026-11-16T10-00-00-${THREAD}.jsonl`

let base = ''
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'dozer-77b-'))
})
// Windows can still hold a file the replay just read (ENOTEMPTY/EBUSY/EPERM); rmSync retries those, and does nothing extra when the first try works.
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
let counter = 0
const fresh = (): string => {
  const dir = join(base, `case-${++counter}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

const turn = (id: string, items: Array<Record<string, unknown>>): { id: string; items: Array<Record<string, unknown>> } => ({ id, items })
const user = (id: string, text: string): Record<string, unknown> => ({ type: 'userMessage', id, content: [{ type: 'text', text, text_elements: [] }], startedAtMs: 1000 })
const agent = (id: string, text: string): Record<string, unknown> => ({ type: 'agentMessage', id, text, phase: null, completedAtMs: 2000 })
const HISTORY = [turn('t1', [user('u1', 'what is a quokka'), agent('a1', 'a small marsupial')])]

const meta = JSON.stringify({ timestamp: '2026-11-16T10:00:00.000Z', type: 'session_meta', payload: { id: THREAD, cwd: '/work/q' } })
const userLine = (message: string): string => JSON.stringify({ timestamp: '2026-11-16T10:00:01.000Z', type: 'event_msg', payload: { type: 'user_message', message } })
const agentLine = (message: string): string => JSON.stringify({ timestamp: '2026-11-16T10:00:09.000Z', type: 'event_msg', payload: { type: 'agent_message', message } })
const toolLine = JSON.stringify({ timestamp: '2026-11-16T10:00:05.000Z', type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"cmd":"ls"}' } })
const rolloutText = (ask: string, answer: string): string => [meta, userLine(ask), toolLine, agentLine(answer)].join('\n') + '\n'

function put(path: string, content: string | Buffer): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}

/** Every file below `dir` with the hash of its bytes: what a replay must leave exactly as it was. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else out[full.slice(dir.length)] = `${statSync(full).mtimeMs}:${createHash('sha256').update(readFileSync(full)).digest('hex')}`
    }
  }
  walk(dir)
  return out
}

function summaryOf(over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: `codex-${THREAD}`, profileId: '', accountId: 'x1', projectPath: '/work/q', title: 'quokka', titleSource: 'first_message', origin: 'external', status: 'done', waitingKind: null, unread: false,
    needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-16T10:00:00.000Z', endedAt: null, turns: 1, codexThreadId: THREAD, ...over
  }
}

function fakeConnect(script: Partial<ThreadScript> = {}): { connect: (a: Account) => CodexConnection; threads: () => ThreadsHandle[]; stopped: () => number; accounts: Account[] } {
  const made: ThreadsHandle[] = []
  const accounts: Account[] = []
  let stopped = 0
  return {
    connect: (account) => {
      accounts.push(account)
      const fake = createFakeCodex()
      made.push(scriptThreads(fake, { threadId: THREAD, ...script }))
      return { transport: fake.transport, stop: async () => void (stopped += 1, fake.end('exit 0')) }
    },
    threads: () => made,
    stopped: () => stopped,
    accounts
  }
}

const textsOf = (events: ChatEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'user_message' ? [`user: ${e.text}`] : e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [`assistant: ${b.text}`] : [])) : e.type === 'notice' ? [`notice: ${e.text}`] : []))

describe('codexReplay: thread/read', () => {
  it('returns the turns of thread/read as events, asks with includeTurns, and stops its process', async () => {
    const f = fakeConnect({ history: HISTORY })
    const archiveRoot = fresh()
    const events = await codexReplay({ summary: summaryOf(), account: { ...codexAccount, configDir: fresh() }, connect: f.connect, archiveRoot })
    expect(textsOf(events)).toEqual(['user: what is a quokka', 'assistant: a small marsupial'])
    expect(f.threads()[0]!.threadReads).toEqual([{ threadId: THREAD, includeTurns: true }])
    expect(f.threads()[0]!.threadResumes).toEqual([]) // a read never resumes (resume would load the thread into a process)
    expect(f.stopped()).toBe(1)
  })
})

describe('codexReplay: the limits of the Claude replay', () => {
  const command = (id: string, output: string): Record<string, unknown> => ({ type: 'commandExecution', id, command: 'ls', status: 'completed', exitCode: 0, aggregatedOutput: output, startedAtMs: 1, completedAtMs: 2 })

  it('cuts a long tool output and keeps only the first events, with the same notice as the Claude replay', async () => {
    const turns = [turn('t1', [user('u1', 'one'), agent('a1', 'two'), user('u2', 'three'), agent('a2', 'four'), user('u3', 'five')])]
    const f = fakeConnect({ history: turns })
    const events = await codexReplay({ summary: summaryOf(), account: codexAccount, connect: f.connect, archiveRoot: fresh(), limits: { maxEvents: 3 } })
    expect(events.map((e) => e.type)).toEqual(['user_message', 'assistant_message', 'user_message', 'notice'])
    expect(events[3]).toMatchObject({ type: 'notice', level: 'info', text: 'Only the first 3 events are shown (2 more). Export the session for the whole transcript.' })

    const tool = fakeConnect({ history: [turn('t1', [command('c1', 'x'.repeat(100))])] })
    const cut = await codexReplay({ summary: summaryOf(), account: codexAccount, connect: tool.connect, archiveRoot: fresh(), limits: { maxToolOutput: 10 } })
    const result = cut.find((e) => e.type === 'tool_result')
    expect(result).toMatchObject({ type: 'tool_result', content: `${'x'.repeat(10)}\n… 90 more characters not shown here (the archive copy has them)` })
  })

  it('applies the default of the Claude replay (20,000 events) when no limits are given', async () => {
    const items = Array.from({ length: 20_001 }, (_, i) => user(`u${i}`, `m${i}`))
    const f = fakeConnect({ history: [turn('t1', items)] })
    const events = await codexReplay({ summary: summaryOf(), account: codexAccount, connect: f.connect, archiveRoot: fresh() })
    expect(events).toHaveLength(20_001)
    expect(events[20_000]).toMatchObject({ type: 'notice', text: 'Only the first 20,000 events are shown (1 more). Export the session for the whole transcript.' })
  })
})

describe('codexReplay: the archive copy', () => {
  it('without the account it shows the messages of the newest archive copy after the notice, without tools', async () => {
    const archiveRoot = fresh()
    const dir = join(archiveRoot, 'x1', 'codex', 'sessions', '2026', '11', '16')
    put(join(dir, NAME), rolloutText('old question', 'old answer'))
    put(join(dir, `rollout-2026-11-16T10-00-00-${THREAD}.v2.jsonl`), rolloutText('what is a quokka', 'a small marsupial'))
    put(join(dir, `rollout-2026-11-16T10-00-00-${THREAD}.v3.jsonl.zst`), 'not text') // never read (decision 810)
    const events = await codexReplay({ summary: summaryOf(), account: undefined, archiveRoot })
    expect(textsOf(events)).toEqual([`notice: ${ARCHIVE_COPY_NOTICE}`, 'user: what is a quokka', 'assistant: a small marsupial'])
    expect(ARCHIVE_COPY_NOTICE).toBe('Shown from the archive copy: only the messages, without tools or pictures.')
    expect(events.map((e) => e.type)).toEqual(['notice', 'user_message', 'assistant_message'])
  })

  it('reads a gzipped copy, also from archived_sessions', async () => {
    const archiveRoot = fresh()
    put(join(archiveRoot, 'x1', 'codex', 'archived_sessions', `${NAME}.gz`), gzipSync(Buffer.from(rolloutText('zipped question', 'zipped answer'))))
    const events = await codexReplay({ summary: summaryOf(), account: undefined, archiveRoot })
    expect(textsOf(events)).toEqual([`notice: ${ARCHIVE_COPY_NOTICE}`, 'user: zipped question', 'assistant: zipped answer'])
  })

  it('falls back to the archive copy when thread/read fails, and when no process can be started; the process is stopped', async () => {
    const archiveRoot = fresh()
    put(join(archiveRoot, 'x1', 'codex', 'sessions', NAME), rolloutText('q', 'a'))
    const failing = fakeConnect({ history: HISTORY, readError: 'no such thread' })
    const first = await codexReplay({ summary: summaryOf(), account: codexAccount, connect: failing.connect, archiveRoot })
    expect(textsOf(first)).toEqual([`notice: ${ARCHIVE_COPY_NOTICE}`, 'user: q', 'assistant: a'])
    expect(failing.stopped()).toBe(1)
    const second = await codexReplay({
      summary: summaryOf(), account: codexAccount, archiveRoot,
      connect: () => {
        throw new Error('the Codex folder of this account is missing')
      }
    })
    expect(textsOf(second)).toEqual([`notice: ${ARCHIVE_COPY_NOTICE}`, 'user: q', 'assistant: a'])
  })

  it('says so when neither Codex nor the archive has the conversation (a .zst copy alone is not read)', async () => {
    const archiveRoot = fresh()
    put(join(archiveRoot, 'x1', 'codex', 'sessions', `${NAME}.zst`), 'zstd bytes')
    await expect(codexReplay({ summary: summaryOf(), account: undefined, archiveRoot })).rejects.toThrow(NO_ARCHIVE_COPY)
    expect(NO_ARCHIVE_COPY).toBe('The archive has no copy of this Codex conversation.')
  })

  it('never writes into the archive or the Codex home', async () => {
    const archiveRoot = fresh()
    const home = fresh()
    put(join(archiveRoot, 'x1', 'codex', 'sessions', NAME), rolloutText('q', 'a'))
    put(join(archiveRoot, 'x1', 'codex', 'generated_images', THREAD, 'p.png'), Buffer.from([1, 2, 3]))
    put(join(home, 'sessions', NAME), rolloutText('q', 'a'))
    const before = { archive: snapshot(archiveRoot), home: snapshot(home) }
    const f = fakeConnect({ history: HISTORY })
    await codexReplay({ summary: summaryOf(), account: { ...codexAccount, configDir: home }, connect: f.connect, archiveRoot })
    await codexReplay({ summary: summaryOf(), account: undefined, archiveRoot })
    expect({ archive: snapshot(archiveRoot), home: snapshot(home) }).toEqual(before)
  })
})

describe('the dev fake Codex answers thread/read (the smoke)', () => {
  it('gives the turns the fake ran, an error for a thread it never saw, and writes nothing into the Codex home', async () => {
    const dozer = fresh()
    const home = fresh()
    const env = { DOZER_HOME: dozer }
    const account: Account = { ...codexAccount, id: 'x8', configDir: home }
    const fake = createDevFakeCodex({ loginMs: 1, slowMs: 1, env })
    const connection = fake.connect(account)
    const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: 2000 })
    await codexHandshake(peer, { version: 'test', experimentalApi: true })
    const started = await peer.request<{ thread: { id: string } }>('thread/start', { cwd: '/tmp' })
    const completed = new Promise<void>((resolve) => peer.onNotification((method) => method === 'turn/completed' && resolve()))
    await peer.request('turn/start', { threadId: started.thread.id, input: [{ type: 'text', text: 'hello there', text_elements: [] }] })
    await completed
    const read = await peer.request<{ thread: { id: string; turns: Array<{ items: unknown[] }> } }>('thread/read', { threadId: started.thread.id, includeTurns: true })
    expect(read.thread.id).toBe(started.thread.id)
    expect(read.thread.turns).toHaveLength(1)
    expect(textsOf(historyEvents(read.thread.turns as never, false, { model: null }))).toEqual(['user: hello there', 'assistant: Fake Codex reply to: hello there'])
    await expect(peer.request('thread/read', { threadId: 'fake-thread-unknown', includeTurns: true })).rejects.toThrow('thread not found')
    expect(readdirSync(home)).toEqual([])
    await connection.stop()
  })
})

describe('archiveReplay routes a Codex session before the Claude path (the 77a review)', () => {
  it('a Dozer session with a thread id and an indexed rollout goes to the Codex route, not through the Claude line filter', async () => {
    const thread = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0078'
    const id = 'dozer-codex-session'
    makeSessionsRepo(db.cdb()).upsert(summaryOf({ id, origin: 'dozer', codexThreadId: thread, accountId: 'x7' }))
    const file = join(db.dir(), 'idx', `rollout-2026-11-16T10-00-00-${thread}.jsonl`)
    put(file, rolloutText('indexed question', 'indexed answer'))
    await indexFile(db.cdb(), { archivePath: file, sourcePath: `/h/sessions/${thread}.jsonl`, version: 1, profileId: 'x7', accountId: 'x7', attribution: 'exact', sourceMtime: '2026-11-16T10:00:10.000Z', layout: 'codex' })
    const routed: string[] = []
    const events = await archiveReplay(db.cdb(), id, async (summary) => {
      routed.push(summary.id)
      return [{ type: 'notice', level: 'info', text: 'from codex', at: '2026-11-16T10:00:00.000Z' }]
    })
    expect(routed).toEqual([id])
    expect(events).toEqual([{ type: 'notice', level: 'info', text: 'from codex', at: '2026-11-16T10:00:00.000Z' }])
  })

  it('a session without a thread id still goes through the Claude replay', async () => {
    const { codexThreadId: _unused, ...withoutThread } = summaryOf({ id: 'plain-claude-session', origin: 'dozer', accountId: 'a1' })
    makeSessionsRepo(db.cdb()).upsert(withoutThread)
    await expect(archiveReplay(db.cdb(), 'plain-claude-session', async () => [])).rejects.toThrow('This session is not in the archive index (yet).')
  })
})

describe('resume from the archive keeps the thread', () => {
  const external = (over: Partial<SessionSummary> = {}): SessionSummary => summaryOf({ projectPath: '/tmp/project', ...over })

  it('an external Codex row resumes under its own id, keeps its thread id, and calls thread/resume (never thread/start) on the first message', async () => {
    const h = codexHarness({ script: { threadId: 'thr-ext', history: HISTORY } })
    h.repository.upsert(external({ id: 'codex-thr-ext', codexThreadId: 'thr-ext' }))
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'carry on', resumeSessionId: 'codex-thr-ext', accountId: 'x1' })
    expect(s).toMatchObject({ id: 'codex-thr-ext', origin: 'dozer', codexThreadId: 'thr-ext', accountId: 'x1' })
    await until(() => h.current(s.id).status === 'idle', 'the end of the turn')
    const threads = h.fakes[0]!.threads
    expect(threads.threadStarts).toEqual([])
    expect(threads.threadResumes[0]).toMatchObject({ threadId: 'thr-ext' })
    expect(threads.turnStarts[0]).toMatchObject({ threadId: 'thr-ext' })
    expect(h.repository.get('codex-thr-ext')).toMatchObject({ origin: 'dozer', codexThreadId: 'thr-ext' }) // one row: nothing is split
    expect(h.repository.list().map((r) => r.id)).toEqual(['codex-thr-ext'])
    const events = await h.manager.loadEvents(s.id)
    expect(textsOf(events).slice(0, 2)).toEqual(['user: what is a quokka', 'assistant: a small marsupial']) // the earlier conversation shows first
  })

  it('a row without a thread id is refused with the clear text, and nothing is created or changed', async () => {
    const h = codexHarness()
    const { codexThreadId: _unused, ...bare } = external({ id: 'codex-bare' })
    h.repository.upsert(bare)
    await expect(h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hi', resumeSessionId: 'codex-bare', accountId: 'x1' })).rejects.toThrow('This Codex conversation has no thread to resume.')
    await expect(h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hi', resumeSessionId: 'unknown-row', accountId: 'x1' })).rejects.toThrow('This Codex conversation has no thread to resume.')
    expect(h.repository.get('codex-bare')?.origin).toBe('external')
    expect(h.fakes).toHaveLength(0)
  })

  it('startChat follows the same rule', async () => {
    const folder = fresh()
    const h = codexHarness({ script: { threadId: 'thr-chat' }, extra: { chatFolder: () => folder } })
    h.repository.upsert(external({ id: 'codex-thr-chat', codexThreadId: 'thr-chat', projectPath: folder }))
    const { codexThreadId: _unused, ...bare } = external({ id: 'codex-bare-chat', projectPath: folder })
    h.repository.upsert(bare)
    await expect(h.manager.startChat({ accountId: 'x1', firstMessage: 'hi', resumeSessionId: 'codex-bare-chat' })).rejects.toThrow('This Codex conversation has no thread to resume.')
    const s = await h.manager.startChat({ accountId: 'x1', firstMessage: 'carry on', resumeSessionId: 'codex-thr-chat' })
    expect(s).toMatchObject({ id: 'codex-thr-chat', origin: 'dozer', codexThreadId: 'thr-chat' })
    await until(() => h.current(s.id).status === 'idle', 'the end of the chat turn')
    expect(h.fakes[0]!.threads.threadStarts).toEqual([])
    expect(h.fakes[0]!.threads.turnStarts[0]).toMatchObject({ threadId: 'thr-chat' })
  })

  it('the archive Resume form is enabled for an external Codex row whose plain rollout is gone', () => {
    const hit = { sessionId: 'codex-x', profileId: null, accountId: 'x1', projectPath: '/work/q', title: 't', startedAt: '2026-11-16T10:00:00.000Z', endedAt: null, turns: 1, snippet: '', attribution: 'exact' as const, resumable: false }
    const profiles = [{ id: 'px', name: 'Test-On-Codex', accountId: 'x1', deletedAt: null }] as never
    expect(resumeState(hit, profiles, [codexAccount], [])).toMatchObject({ kind: 'enabled', profileId: 'px', accountId: 'x1' })
    expect(resumeState(hit, [{ id: 'pc', name: 'Test-On-Claude', accountId: 'c1', deletedAt: null }] as never, [claudeAccount], [])).toMatchObject({ kind: 'disabled' })
  })
})

// A minimal PNG: signature and an IHDR for 2 x 3 pixels (the checks read the signature and the header only).
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0]), Buffer.from([0, 0, 0, 0])])
const picture = (id: string, savedPath: string): Record<string, unknown> => ({ type: 'imageGeneration', id, status: 'completed', revisedPrompt: 'A fox', result: '', savedPath })

describe('pictures of an archive view', () => {
  function setup(savedPath: (home: string) => string) {
    const home = fresh()
    const archiveRoot = fresh()
    const account: Account = { ...codexAccount, configDir: home }
    const id = `codex-${THREAD}`
    forgetArchivePictures(id)
    const h = codexHarness({ accounts: [account, claudeAccount], script: { threadId: THREAD, history: [turn('t1', [user('u1', 'draw a fox'), picture('img-1', savedPath(home))])] }, extra: { archiveRoot: () => archiveRoot } })
    h.repository.upsert(summaryOf({ id, projectPath: '/tmp/project' }))
    return { home, archiveRoot, h, id }
  }

  it('shows a picture that exists only in the archive copy, and a picture event the window can ask for', async () => {
    const { home, archiveRoot, h, id } = setup((home) => join(home, 'generated_images', THREAD, 'fox.png'))
    put(join(archiveRoot, 'x1', 'codex', 'generated_images', THREAD, 'fox.png'), PNG)
    const events = await h.manager.codexArchiveReplay(summaryOf({ id }))
    expect(events.find((e) => e.type === 'codex_picture')).toMatchObject({ itemId: 'img-1', width: 2, height: 3, prompt: 'A fox' })
    const shown = await h.manager.picture(id, 'img-1')
    expect(shown.dataUrl).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
    expect(shown).toMatchObject({ width: 2, height: 3 })
    const file = await h.manager.pictureFile(id, 'img-1')
    expect(file.home).toBe(join(archiveRoot, 'x1', 'codex')) // Reveal and Save work from the archive copy
    expect(file.path.startsWith(join(realpathSync(archiveRoot), 'x1', 'codex', 'generated_images'))).toBe(true) // the real path of the checked file
    expect(home).not.toBe(file.home)
  })

  it('reads the account folder first when the picture is there', async () => {
    const { home, archiveRoot, h, id } = setup((home) => join(home, 'generated_images', THREAD, 'fox.png'))
    put(join(home, 'generated_images', THREAD, 'fox.png'), PNG)
    put(join(archiveRoot, 'x1', 'codex', 'generated_images', THREAD, 'fox.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]))
    await h.manager.codexArchiveReplay(summaryOf({ id }))
    expect((await h.manager.pictureFile(id, 'img-1')).home).toBe(home)
  })

  it('a path outside both roots throws, and so do an unknown item, a link and a file that is not a picture', async () => {
    const outside = fresh()
    put(join(outside, 'secret.png'), PNG)
    const out = setup(() => join(outside, 'secret.png'))
    await out.h.manager.codexArchiveReplay(summaryOf({ id: out.id }))
    await expect(out.h.manager.picture(out.id, 'img-1')).rejects.toThrow(NO_PICTURE)
    await expect(out.h.manager.picture(out.id, 'not-an-item')).rejects.toThrow(NO_PICTURE)

    const dots = setup((home) => `${home}/generated_images/../../escape.png`)
    put(join(dots.archiveRoot, 'x1', 'escape.png'), PNG)
    await dots.h.manager.codexArchiveReplay(summaryOf({ id: dots.id }))
    await expect(dots.h.manager.picture(dots.id, 'img-1')).rejects.toThrow(NO_PICTURE)

    const link = setup((home) => join(home, 'generated_images', THREAD, 'fox.png'))
    mkdirSync(join(link.archiveRoot, 'x1', 'codex', 'generated_images', THREAD), { recursive: true })
    symlinkSync(join(outside, 'secret.png'), join(link.archiveRoot, 'x1', 'codex', 'generated_images', THREAD, 'fox.png'))
    await link.h.manager.codexArchiveReplay(summaryOf({ id: link.id }))
    await expect(link.h.manager.picture(link.id, 'img-1')).rejects.toThrow(NO_PICTURE)

    const text = setup((home) => join(home, 'generated_images', THREAD, 'fox.png'))
    put(join(text.archiveRoot, 'x1', 'codex', 'generated_images', THREAD, 'fox.png'), 'not a picture at all, just words')
    await text.h.manager.codexArchiveReplay(summaryOf({ id: text.id }))
    await expect(text.h.manager.picture(text.id, 'img-1')).rejects.toThrow(NO_PICTURE)
  })

  it('"Use in next message" is not offered for an archive view: attachPicture needs the live route', async () => {
    const { archiveRoot, h, id } = setup((home) => join(home, 'generated_images', THREAD, 'fox.png'))
    put(join(archiveRoot, 'x1', 'codex', 'generated_images', THREAD, 'fox.png'), PNG)
    await h.manager.codexArchiveReplay(summaryOf({ id }))
    await expect(h.manager.attachPicture(id, 'img-1')).rejects.toThrow()
  })

  it('a dozer-origin Codex row whose picture is gone from both roots is refused without starting a second Codex process, also when the memory dropped the session', async () => {
    const { h, id } = setup((home) => join(home, 'generated_images', THREAD, 'fox.png'))
    h.repository.upsert(summaryOf({ id, origin: 'dozer', projectPath: '/tmp/project' }))
    await h.manager.codexArchiveReplay(summaryOf({ id, origin: 'dozer' }))
    const started = h.fakes.length // the replay's own short process
    for (const dropped of [false, true]) {
      if (dropped) forgetArchivePictures(id)
      await expect(h.manager.picture(id, 'img-1')).rejects.toThrow(NO_PICTURE)
      await expect(h.manager.pictureFile(id, 'img-1')).rejects.toThrow(NO_PICTURE)
      await expect(h.manager.attachPicture(id, 'img-1')).rejects.toThrow(NO_PICTURE)
      expect(h.fakes).toHaveLength(started) // an archive view only reads: no rehydrate, no openHistory
    }
  })

  it('a Claude account is never started as Codex and its folder is never a picture candidate', async () => {
    const claudeHome = fresh()
    const archiveRoot = fresh()
    const noConnect = (): CodexConnection => {
      throw new Error('codex must not start on a Claude account')
    }
    put(join(archiveRoot, 'c1', 'codex', 'sessions', NAME), rolloutText('q', 'a'))
    const row = summaryOf({ id: 'row-on-claude', accountId: 'c1' })
    const events = await codexReplay({ summary: row, account: { ...claudeAccount, configDir: claudeHome }, connect: noConnect, archiveRoot })
    expect(textsOf(events)).toEqual([`notice: ${ARCHIVE_COPY_NOTICE}`, 'user: q', 'assistant: a'])
    // the candidates of a remembered picture never name the folder of a Claude account
    const f = fakeConnect({ history: [turn('t1', [picture('img-1', join(claudeHome, 'generated_images', THREAD, 'fox.png'))])] })
    await codexReplay({ summary: summaryOf({ id: 'row-cand', accountId: 'x1' }), account: codexAccount, connect: f.connect, archiveRoot })
    expect(archivePictureCandidates('row-cand', 'img-1', { ...claudeAccount, configDir: claudeHome }).map((c) => c.home)).toEqual([join(archiveRoot, 'x1', 'codex')])
    expect(archivePictureCandidates('row-cand', 'img-1', codexAccount).map((c) => c.home)).toEqual([codexAccount.configDir, join(archiveRoot, 'x1', 'codex')])
  })

  it('the manager passes no Claude account to the replay: no Codex process, no read of its folder', async () => {
    const claudeHome = fresh()
    const archiveRoot = fresh()
    put(join(archiveRoot, 'c1', 'codex', 'sessions', NAME), rolloutText('q', 'a'))
    const h = codexHarness({ accounts: [codexAccount, { ...claudeAccount, configDir: claudeHome }], script: { history: HISTORY }, extra: { archiveRoot: () => archiveRoot } })
    const events = await h.manager.codexArchiveReplay(summaryOf({ id: 'row-on-claude-2', accountId: 'c1' }))
    expect(textsOf(events)).toEqual([`notice: ${ARCHIVE_COPY_NOTICE}`, 'user: q', 'assistant: a'])
    expect(h.fakes).toHaveLength(0)
  })

  it('archiveCopyPath maps a saved path into the archive copy only when it lies below a generated_images folder without dots', () => {
    const home = '/arch/x1/codex'
    expect(archiveCopyPath(home, '/Users/me/.dozer/accounts/x1/codex/generated_images/t1/a.png')).toBe(join('/arch/x1/codex/generated_images/t1/a.png'))
    expect(archiveCopyPath(home, '/x/generated_images/../a.png')).toBeNull()
    expect(archiveCopyPath(home, '/x/other/a.png')).toBeNull()
    expect(archiveCopyPath(home, '/x/generated_images/')).toBeNull()
    expect(archiveCopyPath(home, 'generated_images/t1/a.png')).toBe(join('/arch/x1/codex/generated_images/t1/a.png'))
  })
})

describe('the window: a replay view can ask for pictures but not attach them', () => {
  const event = { type: 'codex_picture' as const, itemId: 'img-1', bytes: 10, width: 2, height: 3, prompt: 'A fox', at: '2026-11-16T10:00:00.000Z' }
  const view = reduceEvents([event])
  const render = (props: { readOnly: boolean; sessionId?: string }): string => renderToStaticMarkup(createElement(MessageList, { view, onAnswer: () => undefined, ...props }))

  it('a replay with a session id asks for the picture and offers Reveal and Save, not "Use in next message"', () => {
    const html = render({ readOnly: true, sessionId: 'codex-x' })
    expect(html).toContain('Loading picture...')
    expect(html).toContain('Reveal in Finder')
    expect(html).toContain('Save as...')
    expect(html).not.toContain('Use in next message')
  })

  it('a live view still offers all three, and a replay without an id still says the picture is gone', () => {
    expect(render({ readOnly: false, sessionId: 's1' })).toContain('Use in next message')
    expect(render({ readOnly: true })).toContain('This picture is no longer available.')
  })
})
