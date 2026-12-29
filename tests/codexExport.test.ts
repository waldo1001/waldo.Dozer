import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EXPORT_REPLAY_LIMITS, exportMarkdown, saveExport, toMarkdown, type ExportMeta } from '../src/main/archive/export'
import { forgetArchivePictures } from '../src/main/archive/codexReplay'
import { makeSessionsRepo } from '../src/main/db/repositories'
import type { Account, ChatEvent, SessionSummary } from '../src/shared/contracts'
import { claudeAccount, codexAccount, codexHarness } from './fakes/codexHarness'
import { useDb } from './archiveIndex.helpers'

// Slice 79: Markdown export of a Codex session goes through the archive window's read-only Codex route (decisions 829-832).
const db = useDb()
const THREAD = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0079'
const NAME = `rollout-2026-11-16T10-00-00-${THREAD}.jsonl`
const profiles = { get: (id: string) => (id === 'px' ? { name: 'Test-On-Codex' } : undefined) }

let base = ''
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'dozer-79-'))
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

const turn = (id: string, items: Array<Record<string, unknown>>): { id: string; items: Array<Record<string, unknown>> } => ({ id, items })
const user = (id: string, text: string): Record<string, unknown> => ({ type: 'userMessage', id, content: [{ type: 'text', text, text_elements: [] }], startedAtMs: 1000 })
const agent = (id: string, text: string): Record<string, unknown> => ({ type: 'agentMessage', id, text, phase: null, completedAtMs: 2000 })
const picture = (id: string, savedPath: string): Record<string, unknown> => ({ type: 'imageGeneration', id, status: 'completed', revisedPrompt: 'A fox', result: '', savedPath })
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0]), Buffer.from([0, 0, 0, 0])])

const rollout = [
  JSON.stringify({ timestamp: '2026-11-16T10:00:00.000Z', type: 'session_meta', payload: { id: THREAD, cwd: '/work/q' } }),
  JSON.stringify({ timestamp: '2026-11-16T10:00:01.000Z', type: 'event_msg', payload: { type: 'user_message', message: 'what is a quokka' } }),
  JSON.stringify({ timestamp: '2026-11-16T10:00:09.000Z', type: 'event_msg', payload: { type: 'agent_message', message: 'a small marsupial' } })
].join('\n') + '\n'

function summaryOf(id: string, over: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id, profileId: 'px', accountId: 'x1', projectPath: '/work/q', title: 'quokka', titleSource: 'first_message', origin: 'external', status: 'done', waitingKind: null, unread: false,
    needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-16T10:00:00.000Z', endedAt: '2026-11-16T10:05:00.000Z', turns: 1, codexThreadId: THREAD, ...over
  }
}

function setup(accounts: Account[], history: unknown[], archiveRoot: string) {
  const id = `codex-${THREAD}`
  forgetArchivePictures(id)
  const h = codexHarness({ accounts, script: { threadId: THREAD, history: history as never }, extra: { archiveRoot: () => archiveRoot } })
  const row = summaryOf(id)
  makeSessionsRepo(db.cdb()).upsert(row)
  const route = (summary: SessionSummary): Promise<ChatEvent[]> => h.manager.codexArchiveReplay(summary, EXPORT_REPLAY_LIMITS)
  return { h, id, route }
}

describe('Codex Markdown export (slice 79)', () => {
  it('exports the thread as ## You / ## Codex with the Picture line, from thread/read, and stops its process', async () => {
    const home = fresh()
    const archiveRoot = fresh()
    put(join(home, 'generated_images', THREAD, 'fox.png'), PNG)
    const { h, id, route } = setup([{ ...codexAccount, configDir: home }, claudeAccount], [turn('t1', [user('u1', 'draw a fox'), agent('a1', 'Here is the fox'), picture('img-1', join(home, 'generated_images', THREAD, 'fox.png'))])], archiveRoot)
    const text = await exportMarkdown(db.cdb(), id, profiles, route)
    expect(text).toContain('profile: "Test-On-Codex"')
    expect(text).toContain('\n## You\n\ndraw a fox\n')
    expect(text).toContain('\n## Codex\n\nHere is the fox\n')
    expect(text).toContain('\nPicture: A fox\n')
    expect(text).not.toContain('## Claude')
    expect(text).not.toContain('data:image')
    expect(text).not.toContain('fox.png')
    expect(h.fakes).toHaveLength(1)
    expect(h.fakes[0]!.threads.threadReads).toEqual([{ threadId: THREAD, includeTurns: true }])
    expect(h.fakes[0]!.stopped).toBe(true)
  })

  it('has no limit notice for more than 20,000 events, and the limits are Infinity', async () => {
    expect(EXPORT_REPLAY_LIMITS).toEqual({ maxEvents: Infinity, maxToolOutput: Infinity })
    const items = Array.from({ length: 20_002 }, (_, i) => user(`u${i}`, `m${i}`))
    const { id, route } = setup([{ ...codexAccount, configDir: fresh() }, claudeAccount], [turn('t1', items)], fresh())
    const text = await exportMarkdown(db.cdb(), id, profiles, route)
    expect(text).toContain('m20001')
    expect(text).not.toContain('Only the first')
  })

  it('passes the summary of the row to the route and exports what the route returns', async () => {
    const { id } = setup([codexAccount], [], fresh())
    let seen: SessionSummary | undefined
    const text = await exportMarkdown(db.cdb(), id, profiles, async (summary) => {
      seen = summary
      return [{ type: 'user_message', id: 'u', text: 'q', attachments: [], at: 'x' }]
    })
    expect(seen?.codexThreadId).toBe(THREAD)
    expect(text).toContain('## You\n\nq')
    expect(text).not.toContain('## Claude')
  })

  it('the account gone: the archive copy is exported, with its notice as a quoted line', async () => {
    const archiveRoot = fresh()
    put(join(archiveRoot, 'x1', 'codex', 'sessions', '2026', '11', '16', NAME), rollout)
    const { h, id, route } = setup([claudeAccount], [], archiveRoot) // no Codex account any more
    const text = await exportMarkdown(db.cdb(), id, profiles, route)
    expect(text).toContain('\n> Shown from the archive copy: only the messages, without tools or pictures.\n')
    expect(text).toContain('## You\n\nwhat is a quokka')
    expect(text).toContain('## Codex\n\na small marsupial')
    expect(h.fakes).toHaveLength(0)
  })

  it('saveExport takes the same route and writes it', async () => {
    const { id, route } = setup([{ ...codexAccount, configDir: fresh() }, claudeAccount], [turn('t1', [user('u1', 'hi'), agent('a1', 'hello')])], fresh())
    let written = ''
    const result = await saveExport(db.cdb(), id, profiles, route, { pickPath: async () => '/x/out.md', writeFile: async (_p, t) => void (written = t) })
    expect(result).toEqual({ saved: true, path: '/x/out.md' })
    expect(written).toContain('## Codex\n\nhello')
  })

  it('is read only: the archive and the Codex home are unchanged', async () => {
    const home = fresh()
    const archiveRoot = fresh()
    put(join(home, 'sessions', NAME), rollout)
    put(join(archiveRoot, 'x1', 'codex', 'sessions', NAME), rollout)
    const { h, id, route } = setup([{ ...codexAccount, configDir: home }, claudeAccount], [turn('t1', [user('u1', 'hi'), agent('a1', 'hello')])], archiveRoot)
    const before = [snapshot(home), snapshot(archiveRoot)]
    await exportMarkdown(db.cdb(), id, profiles, route)
    expect([snapshot(home), snapshot(archiveRoot)]).toEqual(before)
    expect(h.fakes.every((f) => f.stopped)).toBe(true)
  })

  it('the archive copy with more than 20,000 messages is exported whole: the last message is there and there is no limit notice', async () => {
    const archiveRoot = fresh()
    const lines = [rollout.split('\n')[0]!]
    for (let i = 0; i < 20_002; i++) lines.push(JSON.stringify({ timestamp: '2026-11-16T10:00:01.000Z', type: 'event_msg', payload: { type: 'user_message', message: `copy-m${i}` } }))
    put(join(archiveRoot, 'x1', 'codex', 'sessions', '2026', '11', '16', NAME), lines.join('\n') + '\n')
    const { id, route } = setup([claudeAccount], [], archiveRoot)
    const text = await exportMarkdown(db.cdb(), id, profiles, route)
    expect(text).toContain('copy-m20001')
    expect(text).not.toContain('Only the first')
  })

  it('a Claude row never takes the Codex route', async () => {
    const id = '77777777-7777-4777-8777-777777777777'
    db.cdb().db.prepare(
      `INSERT INTO sessions (id, profile_id, project_path, title, origin, attribution, status, started_at, ended_at, turns)
       VALUES (?, 'px', '/work/demo', 'Claude one', 'import', 'exact', 'idle', '2026-03-01T10:00:00.000Z', '2026-03-01T10:05:00.000Z', 1)`
    ).run(id)
    await expect(exportMarkdown(db.cdb(), id, profiles, async () => { throw new Error('route must not be called') })).rejects.toThrow('This session is not in the archive index (yet).')
  })
})

describe('toMarkdown: the agent name, pictures and notices', () => {
  const meta: ExportMeta = { sessionId: 's', profile: 'p', project: '/w', startedAt: 'a', endedAt: 'b', turns: 1 }
  const at = '2026-11-16T10:00:00.000Z'
  const events: ChatEvent[] = [
    { type: 'notice', level: 'info', text: 'line one\nline two', at },
    { type: 'user_message', id: 'u', text: 'q', attachments: [], at },
    { type: 'assistant_message', messageId: 'm', blocks: [{ type: 'text', text: 'a' }], model: 'x', at, parentToolUseId: null },
    { type: 'codex_picture', itemId: 'i1', bytes: 1, width: 1, height: 1, prompt: 'A fox\nin snow', at },
    { type: 'codex_picture', itemId: 'i2', bytes: 1, width: null, height: null, prompt: null, at }
  ]

  it('uses ## Codex for a Codex export, quotes notices per line, and writes Picture lines', () => {
    const text = toMarkdown(events, meta, 'Codex')
    expect(text).toContain('---\n\n> line one\n> line two\n\n## You\n\nq\n\n## Codex\n\na\n\nPicture: A fox in snow\n\nPicture\n')
    expect(text).not.toContain('## Claude')
  })

  it('a picture prompt or a notice with bare CR, CRLF or other whitespace runs cannot fake a heading or a line', () => {
    const text = toMarkdown(
      [
        { type: 'user_message', id: 'u', text: 'q', attachments: [], at },
        { type: 'codex_picture', itemId: 'i', bytes: 1, width: 1, height: 1, prompt: 'A fox\r## Codex\r\n## You\u2028x', at },
        { type: 'notice', level: 'info', text: 'a\rb\r\nc', at }
      ],
      meta,
      'Codex'
    )
    expect(text).toContain('\nPicture: A fox ## Codex ## You x\n')
    expect(text).toContain('\n> a\n> b\n> c\n')
    expect(text).not.toMatch(/\r/)
  })

  it('stays ## Claude by default', () => {
    expect(toMarkdown(events.slice(1, 3), meta)).toContain('## Claude\n\na')
  })
})
