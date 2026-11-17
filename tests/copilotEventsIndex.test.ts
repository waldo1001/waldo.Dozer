import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startArchiveCopy } from '../src/main/archive/copy/service'
import { CopilotEventsParser, EVENTS_FILE, copilotEventLine } from '../src/main/archive/index/copilotEvents'
import { indexFile, type IndexTarget } from '../src/main/archive/index/indexer'
import { search } from '../src/main/archive/index/search'
import { createArchiveIndex, locate } from '../src/main/archive/index/service'
import { makeArchiveFilesRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { write } from './archiveCopy.helpers'
import { useDb, writeLines } from './archiveIndex.helpers'

// Slice 80a, B2: the events.jsonl of a Copilot session is searchable. The line shape is [inferred] (docs/COPILOT-FACTS.md): temp db and files only.
const t = useDb()

const ev = (type: string, data: Record<string, unknown>, at: string, extra: Record<string, unknown> = {}) => JSON.stringify({ id: 'e', parentId: null, timestamp: at, type, data, ...extra })

const START = ev('session.start', { sessionId: 's1', startTime: '2026-11-16T10:00:00.000Z', selectedModel: 'm1', context: { cwd: '/tmp/p' } }, '2026-11-16T10:00:00.000Z')
const USER = ev('user.message', { content: 'please fix the zebra parser' }, '2026-11-16T10:00:01.000Z')
const SKILL = ev('user.message', { content: 'HIDDEN SKILL PROMPT', source: 'skill-pdf' }, '2026-11-16T10:00:02.000Z')
const ASSISTANT = ev('assistant.message', { messageId: 'm', content: 'I fixed the zebra parser' }, '2026-11-16T10:00:03.000Z')
const SHELL = ev('tool.execution_start', { toolCallId: 'c1', toolName: 'bash', arguments: { command: 'ls -la' } }, '2026-11-16T10:00:04.000Z')
const SHELL_DONE = ev('tool.execution_complete', { toolCallId: 'c1', success: true, result: { content: 'short', detailedContent: 'total 8 wombat.txt' } }, '2026-11-16T10:00:05.000Z')
const MCP = ev('tool.execution_start', { toolCallId: 'c2', toolName: 'srv-tl', mcpServerName: 'srv', mcpToolName: 'tl', arguments: { q: 1 } }, '2026-11-16T10:00:06.000Z')
const BINARY = ev('session.binary_asset', { data: 'AAAA' }, '2026-11-16T10:00:07.000Z')

function target(path: string, over: Partial<IndexTarget> = {}): IndexTarget {
  return { archivePath: path, sourcePath: '/h/session-state/s1/events.jsonl', version: 1, profileId: 'p1', accountId: 'p1', attribution: 'exact', sourceMtime: '2026-11-16T10:00:10.000Z', layout: 'copilot', ...over }
}

describe('copilotEventLine', () => {
  it('is null for anything that is not a persisted event object, and the object for a plain line', () => {
    for (const bad of ['not json', '[]', '', '{"type":"user.message"}', ev('user.message', { content: 'x' }, 'a', { ephemeral: true }), ev('user.message', { content: 'x' }, 'a', { checkpoint: true }), '{"type":1,"data":{}}', '{"type":"a","data":[]}']) {
      expect(copilotEventLine(bad), bad).toBeNull()
    }
    expect(copilotEventLine(USER)).toEqual({ type: 'user.message', data: { content: 'please fix the zebra parser' }, timestamp: '2026-11-16T10:00:01.000Z' })
  })
})

describe('CopilotEventsParser', () => {
  it('reads cwd, model, turns and the texts in order; skips the hidden prompt and the picture line', () => {
    const p = new CopilotEventsParser()
    const flags = [START, USER, SKILL, ASSISTANT, SHELL, SHELL_DONE, MCP, BINARY, 'not json', ''].map((l) => p.push(l))
    expect(flags.slice(0, 7)).toEqual([true, true, true, true, true, true, true])
    expect(flags[7]).toBe(false) // the cheap filter never parses a binary asset
    expect(p.pendingTextChars).toBeGreaterThan(0)
    const d = p.take()
    expect(d).toMatchObject({ cwd: '/tmp/p', model: 'm1', turns: 1, firstPrompt: 'please fix the zebra parser', startedAt: '2026-11-16T10:00:00.000Z', endedAt: '2026-11-16T10:00:06.000Z' })
    expect(d.texts.map((x) => x.kind)).toEqual(['user', 'assistant', 'tool_input', 'tool_output', 'tool_input'])
    expect(d.texts[0]!.text).toBe('please fix the zebra parser')
    expect(d.texts[2]!.text).toBe('{"command":"ls -la"}')
    expect(d.texts[3]!.text).toBe('total 8 wombat.txt')
    expect(d.tools).toEqual({ bash: 1, 'mcp:srv/tl': 1 })
    expect(d.texts.some((x) => x.text.includes('HIDDEN'))).toBe(false)
    expect(p.pendingTextChars).toBe(0)
  })

  it('takes the tool output from content, then the error message; skips ephemeral and checkpoint lines', () => {
    const p = new CopilotEventsParser()
    p.push(ev('tool.execution_complete', { toolCallId: 'a', success: true, result: { content: 'only content' } }, '2026-11-16T10:00:01.000Z'))
    p.push(ev('tool.execution_complete', { toolCallId: 'b', success: false, error: { message: 'it broke' } }, '2026-11-16T10:00:02.000Z'))
    p.push(ev('assistant.message', { content: 'ephemeral words' }, '2026-11-16T10:00:03.000Z', { ephemeral: true }))
    p.push(ev('assistant.message', { content: 'checkpoint words' }, '2026-11-16T10:00:03.000Z', { checkpoint: true }))
    p.push(ev('assistant.message', { content: '' }, '2026-11-16T10:00:04.000Z'))
    p.push(ev('session.context_changed', { cwd: '/tmp/later' }, '2026-11-16T10:00:05.000Z'))
    const d = p.take()
    expect(d.texts.map((x) => x.text)).toEqual(['only content', 'it broke'])
    expect(d.cwd).toBe('/tmp/later')
    expect(d.turns).toBe(0)
  })

  it('caps a huge message like the Claude parser (200000 characters)', () => {
    const p = new CopilotEventsParser()
    p.push(ev('user.message', { content: 'a '.repeat(300_000) }, '2026-11-16T10:00:01.000Z'))
    expect(p.take().texts[0]!.text.length).toBeLessThanOrEqual(200_000)
  })
})

describe('EVENTS_FILE and locate for a Copilot copy', () => {
  const arch = '/arch'
  it('EVENTS_FILE takes events, a .v<n> copy and the .gz of either', () => {
    for (const ok of ['events.jsonl', 'events.jsonl.gz', 'events.v2.jsonl', 'events.v12.jsonl.gz']) expect(EVENTS_FILE.test(ok), ok).toBe(true)
    for (const bad of ['events.json', 'workspace.yaml', 'xevents.jsonl', 'events.jsonl.zst', 'events.v2.jsonl.tmp']) expect(EVENTS_FILE.test(bad), bad).toBe(false)
  })

  it('an events copy is main with session copilot-<id>; its sibling files belong to the session and are not main; anything else under copilot/ is undefined', () => {
    expect(locate(arch, '/arch/a/copilot/session-state/s1/events.v2.jsonl.gz')).toMatchObject({ profileId: 'a', main: true, sessionId: 'copilot-s1', copilotSessionId: 's1' })
    expect(locate(arch, '/arch/a/copilot/session-state/s1/events.jsonl')).toMatchObject({ main: true, sessionId: 'copilot-s1' })
    expect(locate(arch, '/arch/a/copilot/session-state/s1/workspace.yaml')).toMatchObject({ profileId: 'a', main: false, sessionId: 'copilot-s1', copilotSessionId: 's1' })
    expect(locate(arch, '/arch/a/copilot/session-state/s1/files/events.jsonl')).toMatchObject({ main: false, sessionId: 'copilot-s1' })
    expect(locate(arch, '/arch/a/copilot/logs/x.log')).toBeUndefined()
    expect(locate(arch, '/arch/a/copilot/session-state/.bad/events.jsonl')).toBeUndefined()
    expect(locate(arch, '/arch/a/copilot/session-state/events.jsonl')).toBeUndefined()
  })

  it('the Claude layout is unchanged', () => {
    expect(locate(arch, '/arch/p1/projects/slug/s1.jsonl')).toMatchObject({ profileId: 'p1', main: true, sessionId: 's1' })
  })
})

describe('indexFile of an events.jsonl', () => {
  it('a copy whose session id is the copilotSessionId of a Claunes session indexes into it and leaves its row unchanged', async () => {
    const id = 'claunes-copilot-1'
    const sessions = makeSessionsRepo(t.cdb())
    const row = {
      id, profileId: 'p-copilot', accountId: 'p1', projectPath: '/work/mine', title: 'My Copilot title', titleSource: 'manual' as const, origin: 'claunes' as const, status: 'working' as const,
      waitingKind: null, unread: false, needsMeSince: null, model: 'gpt-mine', permissionMode: 'default' as const, startedAt: '2026-11-16T09:00:00.000Z', endedAt: null, turns: 4, copilotSessionId: 'sA'
    }
    sessions.upsert(row)
    expect(sessions.findByCopilotSession('sA')).toEqual(row)
    const file = join(t.dir(), 'a', 'p1', 'copilot', 'session-state', 'sA', 'events.jsonl')
    writeLines(file, [START, USER, ASSISTANT.replace('zebra', 'quokka')])
    await indexFile(t.cdb(), target(file, { sourcePath: '/h/session-state/sA/events.jsonl' }))
    expect(sessions.get(id)).toEqual(row)
    expect(sessions.get('copilot-sA')).toBeUndefined()
    expect(search(t.cdb(), { text: 'quokka' }).map((h) => h.sessionId)).toEqual([id])
  })

  it('an unknown session gets an external row copilot-<id> with the cwd, a 60 character title, the account and the id; its assistant text and tool output are searchable', async () => {
    const longAsk = 'please look at the platypus module and then ' + 'x'.repeat(100)
    const file = join(t.dir(), 'b', 'p1', 'copilot', 'session-state', 's2', 'events.jsonl')
    writeLines(file, [START, ev('user.message', { content: longAsk }, '2026-11-16T10:00:01.000Z'), ev('assistant.message', { content: 'the echidna is the culprit' }, '2026-11-16T10:00:03.000Z'), SHELL, SHELL_DONE])
    await indexFile(t.cdb(), target(file, { sourcePath: '/h/session-state/s2/events.jsonl' }))
    const row = makeSessionsRepo(t.cdb()).get('copilot-s2')!
    expect(row).toMatchObject({
      origin: 'external', status: 'done', accountId: 'p1', projectPath: '/tmp/p', copilotSessionId: 's2', turns: 1, model: 'm1',
      startedAt: '2026-11-16T10:00:00.000Z', endedAt: '2026-11-16T10:00:05.000Z'
    })
    expect(row.title).toBe(longAsk.slice(0, 60))
    expect(row.title).toHaveLength(60)
    expect(search(t.cdb(), { text: 'echidna' }).map((h) => h.sessionId)).toEqual(['copilot-s2'])
    expect(search(t.cdb(), { text: 'wombat' }).map((h) => h.sessionId)).toEqual(['copilot-s2'])
    expect(makeSessionsRepo(t.cdb()).findByCopilotSession('s2')?.id).toBe('copilot-s2')
  })

  it('redacts a secret in the text before it is indexed (decision 33)', async () => {
    const file = join(t.dir(), 'c', 'p1', 'copilot', 'session-state', 's3', 'events.jsonl')
    writeLines(file, [START, ev('user.message', { content: 'my key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 ok' }, '2026-11-16T10:00:01.000Z')])
    await indexFile(t.cdb(), target(file, { sourcePath: '/h/session-state/s3/events.jsonl' }))
    expect(search(t.cdb(), { text: 'abcdefghijklmnopqrstuvwxyz0123456789' })).toEqual([])
  })
})

describe('a Copilot home through the copier and the index', () => {
  it('copies the files, indexes events.jsonl, finds its word, mirrors the copies under the Claunes session id, and never indexes workspace.yaml', async () => {
    const base = join(t.dir(), 'wired')
    const home = join(base, 'copilot')
    const src = join(home, 'session-state', 'sW', 'events.jsonl')
    write(src, [START, USER, ev('assistant.message', { content: 'the bilby replied' }, '2026-11-16T10:00:03.000Z')].join('\n') + '\n')
    write(join(home, 'session-state', 'sW', 'workspace.yaml'), 'id: sW\n')
    write(join(home, 'session-state', 'sW', 'session.db'), 'SQLite')
    write(join(home, 'config.json'), 'SECRET')
    makeSessionsRepo(t.cdb()).upsert({
      id: 'claunes-copilot-2', profileId: 'p', accountId: 'p9', projectPath: '/w', title: 't', titleSource: 'manual', origin: 'claunes', status: 'done', waitingKind: null, unread: false,
      needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-16T09:00:00.000Z', endedAt: null, turns: 1, copilotSessionId: 'sW'
    })
    const archive = join(base, 'archive')
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive, accountIds: () => ['p9'] })
    const handle = await startArchiveCopy({
      roots: () => [{ profileId: 'p9', configDir: home, layout: 'copilot' }], archiveRoot: archive, onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass
    })
    await handle.background
    await index.idle()
    expect(search(t.cdb(), { text: 'bilby' }).map((h) => [h.sessionId, h.accountId])).toEqual([['claunes-copilot-2', 'p9']])
    const mirrored = makeArchiveFilesRepo(t.cdb()).bySource(src)
    expect(mirrored).toHaveLength(1)
    expect(mirrored[0]).toMatchObject({ sessionId: 'claunes-copilot-2', accountId: 'p9' })
    expect(makeArchiveFilesRepo(t.cdb()).bySource(join(home, 'session-state', 'sW', 'workspace.yaml'))[0]).toMatchObject({ sessionId: 'claunes-copilot-2' })
    expect(t.cdb().db.prepare('SELECT COUNT(*) AS n FROM index_state WHERE source_path LIKE ?').get('%workspace.yaml') as { n: number }).toEqual({ n: 0 })
    await handle.stop()
    await index.stop()
  })
})
