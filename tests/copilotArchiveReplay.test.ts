import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NO_COPILOT_COPY, copilotReplay, copilotSessionFile } from '../src/main/archive/copilotReplay'
import { toMarkdown, exportMarkdown } from '../src/main/archive/export'
import { archiveReplay } from '../src/main/archive/replay'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { historyEvents } from '../src/main/sessions/copilot/history'
import type { Account, ChatEvent, SessionSummary } from '../src/shared/contracts'
import { hitAccount, resumeState } from '../src/renderer/src/archive/model'
import { useDb } from './archiveIndex.helpers'
import { summary as baseSummary } from './overviewHelpers'

// Slice 80b: the archive shows a Copilot conversation from the files (never from a runtime), exports it, and a Copilot hit resumes while its folder exists.
const db = useDb()
const ID = '11111111-2222-4333-8444-555555555555'
const t = (n: number): string => `2026-11-17T10:00:${String(n % 60).padStart(2, '0')}.000Z`

let base = ''
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'dozer-80b-'))
})
// Windows can still hold a file the replay just read (ENOTEMPTY/EBUSY/EPERM); rmSync retries those, and does nothing extra when the first try works.
afterAll(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
let counter = 0
const fresh = (): string => {
  const dir = join(base, `case-${++counter}`)
  mkdirSync(dir, { recursive: true })
  return dir
}
function put(path: string, content: string | Buffer): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, content)
}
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

const line = (n: number, type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}): string => JSON.stringify({ id: `e${n}`, parentId: null, timestamp: t(n), type, data, ...extra })
const conversation = (ask: string, answer: string): string[] => [
  line(0, 'session.start', { sessionId: ID, startTime: t(0), selectedModel: 'm1', context: { cwd: '/tmp/p' } }),
  line(1, 'user.message', { content: ask, messageId: 'u1' }),
  line(2, 'tool.execution_start', { toolCallId: 'tc1', toolName: 'bash', arguments: { command: 'ls' }, shellToolInfo: { displayCommand: 'ls' } }),
  line(3, 'tool.execution_complete', { toolCallId: 'tc1', success: true, result: { content: 'a.txt\n' } }),
  line(4, 'assistant.message', { messageId: 'm1', content: answer }),
  line(5, 'assistant.message_delta', { messageId: 'm1', deltaContent: 'x' }, { ephemeral: true }),
  line(6, 'session.idle', {}, { ephemeral: true })
]
const account = (configDir: string, over: Partial<Account> = {}): Account => ({ id: 'k1', label: 'Test-Copilot', configDir, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt: t(0), deletedAt: null, provider: 'copilot', ...over })
const row = (over: Partial<SessionSummary> = {}): SessionSummary => baseSummary({ id: `copilot-${ID}`, profileId: '', accountId: 'k1', origin: 'external', copilotSessionId: ID, model: 'm1', ...over })
const sessionDir = (root: string, id = ID): string => join(root, 'session-state', id)
const archiveDir = (archive: string, accountId = 'k1', id = ID): string => join(archive, accountId, 'copilot', 'session-state', id)

describe('copilotReplay', () => {
  it('a live Copilot account: the events of its own events.jsonl through historyEvents, and the archive is not read', async () => {
    const home = fresh()
    const archive = fresh() // empty: a read of it would throw
    put(join(sessionDir(home), 'events.jsonl'), conversation('list the files', 'There is one file.').join('\n') + '\n')
    put(join(sessionDir(home), 'inuse.9.lock'), 'x')
    const before = snapshot(home)
    const events = await copilotReplay({ summary: row(), account: account(home), archiveRoot: archive })
    expect(events).toEqual([
      { type: 'user_message', id: 'u1', text: 'list the files', attachments: [], at: t(1) },
      { type: 'assistant_message', messageId: 'tool:tc1', blocks: [{ type: 'tool_use', id: 'tc1', name: 'Bash', input: { command: 'ls' } }], model: 'm1', at: t(2) },
      { type: 'tool_result', toolUseId: 'tc1', content: 'a.txt\n', isError: false, at: t(3) },
      { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'There is one file.' }], model: 'm1', at: t(4) }
    ])
    expect(snapshot(home)).toEqual(before) // read only
    expect(readdirSync(archive)).toEqual([])
  })

  it('no account: the newest archive copy, events.v2.jsonl.gz over events.jsonl; a plain file before its .gz of the same version', async () => {
    const archive = fresh()
    const dir = archiveDir(archive)
    put(join(dir, 'events.jsonl'), conversation('old question', 'old answer').join('\n') + '\n')
    put(join(dir, 'events.v2.jsonl.gz'), gzipSync(conversation('new question', 'new answer').join('\n') + '\n'))
    const events = await copilotReplay({ summary: row(), account: undefined, archiveRoot: archive })
    expect(events.find((e) => e.type === 'user_message')).toMatchObject({ text: 'new question' })
    expect(events.some((e) => e.type === 'notice')).toBe(false)

    const same = fresh()
    put(join(archiveDir(same), 'events.jsonl'), conversation('plain', 'a').join('\n') + '\n')
    put(join(archiveDir(same), 'events.jsonl.gz'), gzipSync(conversation('zipped', 'a').join('\n') + '\n'))
    expect((await copilotReplay({ summary: row(), account: undefined, archiveRoot: same })).find((e) => e.type === 'user_message')).toMatchObject({ text: 'plain' })
  })

  it('a live account without the folder falls back to the archive copy; a symlinked events.jsonl is not followed', async () => {
    const home = fresh()
    const archive = fresh()
    const outside = fresh()
    put(join(outside, 'secret.jsonl'), conversation('SECRET', 'secret').join('\n') + '\n')
    mkdirSync(sessionDir(home), { recursive: true })
    symlinkSync(join(outside, 'secret.jsonl'), join(sessionDir(home), 'events.jsonl'))
    put(join(archiveDir(archive), 'events.jsonl'), conversation('archived', 'a').join('\n') + '\n')
    const events = await copilotReplay({ summary: row(), account: account(home), archiveRoot: archive })
    expect(events.find((e) => e.type === 'user_message')).toMatchObject({ text: 'archived' })
  })

  it('a symlinked session folder (or session-state) is refused: the live read falls back to the archive copy and a resume is refused', async () => {
    const outside = fresh()
    put(join(outside, 'linked', 'events.jsonl'), conversation('SECRET', 'secret').join('\n') + '\n')
    const home = fresh()
    mkdirSync(join(home, 'session-state'), { recursive: true })
    symlinkSync(join(outside, 'linked'), join(sessionDir(home)))
    const archive = fresh()
    put(join(archiveDir(archive), 'events.jsonl'), conversation('archived', 'a').join('\n') + '\n')
    expect(await copilotSessionFile(home, ID)).toBeNull()
    const events = await copilotReplay({ summary: row(), account: account(home), archiveRoot: archive })
    expect(events.find((e) => e.type === 'user_message')).toMatchObject({ text: 'archived' })
    await expect(copilotReplay({ summary: row(), account: account(home), archiveRoot: fresh() })).rejects.toThrow(NO_COPILOT_COPY)
    const linkedState = fresh()
    symlinkSync(outside, join(linkedState, 'session-state'))
    put(join(outside, ID, 'events.jsonl'), conversation('SECRET2', 'secret').join('\n') + '\n')
    expect(await copilotSessionFile(linkedState, ID)).toBeNull()
    const real = fresh()
    put(join(sessionDir(real), 'events.jsonl'), '{}\n')
    expect(await copilotSessionFile(real, ID)).toBe(join(sessionDir(real), 'events.jsonl'))
  })

  it('neither source: the refusal; a row without a Copilot session id; ids that are not plain names never reach a path', async () => {
    const archive = fresh()
    await expect(copilotReplay({ summary: row(), account: undefined, archiveRoot: archive })).rejects.toThrow(NO_COPILOT_COPY)
    expect(NO_COPILOT_COPY).toBe('The archive has no copy of this Copilot session.')
    const { copilotSessionId: _unused, ...without } = row()
    await expect(copilotReplay({ summary: without, account: undefined, archiveRoot: archive })).rejects.toThrow('This session has no Copilot session.')
    const home = fresh()
    put(join(home, 'session-state', 'x', 'events.jsonl'), conversation('q', 'a').join('\n') + '\n')
    await expect(copilotReplay({ summary: row({ copilotSessionId: '../x' }), account: account(home), archiveRoot: archive })).rejects.toThrow(NO_COPILOT_COPY)
    await expect(copilotReplay({ summary: row({ accountId: '../k1' }), account: undefined, archiveRoot: archive })).rejects.toThrow(NO_COPILOT_COPY)
  })

  it('301 events are all returned (no 300 cap); a broken last line, ephemeral and checkpoint lines are skipped', async () => {
    const home = fresh()
    const lines: string[] = []
    for (let i = 0; i < 301; i++) lines.push(line(i, 'user.message', { content: `m${i}`, messageId: `u${i}` }))
    lines.push(line(400, 'user.message', { content: 'checkpointed', messageId: 'ck' }, { checkpoint: true }))
    lines.push(line(401, 'user.message', { content: 'ephemeral', messageId: 'ep' }, { ephemeral: true }))
    lines.push('{"type":"user.message","data":{"content":"cut o')
    put(join(sessionDir(home), 'events.jsonl'), lines.join('\n'))
    const events = await copilotReplay({ summary: row(), account: account(home), archiveRoot: fresh() })
    expect(events).toHaveLength(301)
    expect(events[0]).toMatchObject({ type: 'user_message', text: 'm0' })
    expect(events.some((e) => e.type === 'notice')).toBe(false)
  })

  it('the limits of the window apply after the full read: tool output cut, events past the maximum replaced by one notice', async () => {
    const home = fresh()
    const lines = [line(1, 'tool.execution_start', { toolCallId: 'tc', toolName: 'bash', arguments: { command: 'x' } }), line(2, 'tool.execution_complete', { toolCallId: 'tc', success: true, result: { content: 'y'.repeat(100) } })]
    put(join(sessionDir(home), 'events.jsonl'), lines.join('\n') + '\n')
    const cut = await copilotReplay({ summary: row(), account: account(home), archiveRoot: fresh(), limits: { maxToolOutput: 10 } })
    expect(cut.find((e) => e.type === 'tool_result')).toMatchObject({ content: expect.stringContaining('90 more characters') })
    const few = await copilotReplay({ summary: row(), account: account(home), archiveRoot: fresh(), limits: { maxEvents: 1 } })
    expect(few).toHaveLength(2)
    expect(few[1]).toMatchObject({ type: 'notice' })
  })

  it('a Claude account passed by mistake is never read as a Copilot home', async () => {
    const home = fresh()
    put(join(sessionDir(home), 'events.jsonl'), conversation('from the claude home', 'a').join('\n') + '\n')
    await expect(copilotReplay({ summary: row(), account: account(home, { provider: 'claude' }), archiveRoot: fresh() })).rejects.toThrow(NO_COPILOT_COPY)
  })
})

describe('historyEvents maxEvents', () => {
  it('defaults to 300 with the older notice; Infinity returns everything', () => {
    const events = Array.from({ length: 301 }, (_, i) => ({ type: 'user.message', data: { content: `m${i}`, messageId: `u${i}` }, timestamp: t(i) }))
    expect(historyEvents(events, { model: null }).length).toBe(301) // 300 + the notice
    expect(historyEvents(events, { model: null })[0]).toMatchObject({ type: 'notice' })
    const all = historyEvents(events, { model: null, maxEvents: Infinity })
    expect(all).toHaveLength(301)
    expect(all[0]).toMatchObject({ type: 'user_message', text: 'm0' })
  })
})

describe('archiveReplay and the export', () => {
  const notice: ChatEvent = { type: 'notice', level: 'info', text: 'from copilot', at: t(0) }

  it('a row with copilotSessionId goes to the Copilot route; without a route it refuses; a Codex row stays on the Codex route', async () => {
    makeSessionsRepo(db.cdb()).upsert(row({ id: 'copilot-route' }))
    const routed: string[] = []
    const events = await archiveReplay(db.cdb(), 'copilot-route', async () => [], {}, async (s) => {
      routed.push(s.id)
      return [notice]
    })
    expect(routed).toEqual(['copilot-route'])
    expect(events).toEqual([notice])
    await expect(archiveReplay(db.cdb(), 'copilot-route', async () => [])).rejects.toThrow('Copilot sessions are not readable here.')
    makeSessionsRepo(db.cdb()).upsert(baseSummary({ id: 'codex-route', accountId: 'x1', codexThreadId: 'thr' }))
    const codexRouted: string[] = []
    await archiveReplay(db.cdb(), 'codex-route', async (s) => {
      codexRouted.push(s.id)
      return []
    }, {}, async () => [notice])
    expect(codexRouted).toEqual(['codex-route'])
  })

  it('toMarkdown of a Copilot export has ## You and ## Copilot headings; exportMarkdown names the agent from the row and routes by the row', async () => {
    const events: ChatEvent[] = [
      { type: 'user_message', id: 'u1', text: 'hello', attachments: [], at: t(1) },
      { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'hi there' }], model: 'm1', at: t(2) }
    ]
    const meta = { sessionId: 's', profile: 'p', project: '/p', startedAt: t(0), endedAt: t(2), turns: 1 }
    const md = toMarkdown(events, meta, 'Copilot')
    expect(md).toContain('## You')
    expect(md).toContain('## Copilot')
    expect(md).not.toContain('## Claude')
    makeSessionsRepo(db.cdb()).upsert(row({ id: 'copilot-export' }))
    let seen: unknown
    const text = await exportMarkdown(db.cdb(), 'copilot-export', { get: () => undefined }, async () => [], async (s) => {
      seen = s.copilotSessionId
      return events
    })
    expect(seen).toBe(ID)
    expect(text).toContain('## Copilot')
  })
})

describe('resumeState for a Copilot hit', () => {
  const copilotAccount = account('/tmp/dozer-test/copilot')
  const profiles = [{ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1', deletedAt: null }] as never
  const hit = (resumable: boolean) => ({ sessionId: `copilot-${ID}`, profileId: null, accountId: 'k1', projectPath: '/work/q', title: 't', startedAt: t(0), endedAt: null, turns: 1, snippet: '', attribution: 'exact' as const, resumable })

  it('resumable false gives the Copilot reason, also for a chat; resumable true with a profile on the account is enabled', () => {
    const reason = 'Copilot no longer has this session (its folder was deleted). The archive copy is read-only.'
    expect(resumeState(hit(false), profiles, [copilotAccount], [])).toEqual({ kind: 'disabled', reason })
    expect(resumeState({ ...hit(false), projectPath: '/chat' }, profiles, [copilotAccount], [], '/chat')).toEqual({ kind: 'disabled', reason })
    expect(resumeState(hit(true), profiles, [copilotAccount], [])).toMatchObject({ kind: 'enabled', profileId: 'pk', accountId: 'k1' })
  })
})

describe('the provider tag (P9)', () => {
  it('hitAccount gives the live account of a hit, nothing for ~/.claude history, a deleted or an unknown account', () => {
    const k = account('/tmp/dozer-test/copilot')
    expect(hitAccount({ accountId: 'k1' }, [k])).toBe(k)
    expect(hitAccount({ accountId: 'claude-home' }, [k])).toBeUndefined()
    expect(hitAccount({ accountId: 'k1' }, [{ ...k, deletedAt: t(1) }])).toBeUndefined()
    expect(hitAccount({ accountId: null }, [k])).toBeUndefined()
  })
})
