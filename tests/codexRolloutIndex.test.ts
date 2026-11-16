import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { startArchiveCopy } from '../src/main/archive/copy/service'
import { rolloutTexts, rolloutThreadId } from '../src/main/archive/index/codexRollout'
import { indexFile, type IndexTarget } from '../src/main/archive/index/indexer'
import { search } from '../src/main/archive/index/search'
import { createArchiveIndex, locate } from '../src/main/archive/index/service'
import { makeArchiveFilesRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { write } from './archiveCopy.helpers'
import { useDb, writeLines } from './archiveIndex.helpers'

// Slice 77a, B2: the rollout of a Codex thread is searchable. The line shape is [inferred] (docs/CODEX-FACTS.md): temp db and files only.
const t = useDb()

const UUID = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000'
const NAME = `rollout-2026-11-16T10-00-00-${UUID}.jsonl`

const meta = (cwd: string) => JSON.stringify({ timestamp: '2026-11-16T10:00:00.000Z', type: 'session_meta', payload: { id: 'x', cwd } })
const user = (message: string, at = '2026-11-16T10:00:01.000Z') => JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'user_message', message } })
const agent = (message: string, at = '2026-11-16T10:00:09.000Z') => JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'agent_message', message } })

function rollout(thread: string, cwd: string, ask: string, answer: string): string[] {
  return [
    meta(cwd),
    JSON.stringify({ timestamp: '2026-11-16T10:00:00.500Z', type: 'turn_context', payload: { cwd, model: 'gpt-x' } }),
    user(ask),
    JSON.stringify({ timestamp: '2026-11-16T10:00:05.000Z', type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"cmd":"ls"}' } }),
    agent(answer),
    JSON.stringify({ timestamp: '2026-11-16T10:00:10.000Z', type: 'event_msg', payload: { type: 'token_count', info: null } })
  ].map((l) => l.replace('"id":"x"', `"id":"${thread}"`))
}

function target(path: string, over: Partial<IndexTarget> = {}): IndexTarget {
  return { archivePath: path, sourcePath: `/h/sessions/2026/11/16/${NAME}`, version: 1, profileId: 'x1', accountId: 'x1', attribution: 'exact', sourceMtime: '2026-11-16T10:00:10.000Z', layout: 'codex', ...over }
}

describe('rolloutThreadId', () => {
  it('is the UUID at the end of a rollout name (also versioned or gzipped), and null for anything else', () => {
    expect(rolloutThreadId('rollout-2026-11-16T10-00-00-0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000.jsonl')).toBe(UUID)
    expect(rolloutThreadId(`${NAME}.gz`)).toBe(UUID)
    expect(rolloutThreadId(`rollout-2026-11-16T10-00-00-${UUID}.v2.jsonl`)).toBe(UUID)
    for (const bad of ['', 'garbage', 'rollout-.jsonl', 'rollout-2026-11-16T10-00-00-nope.jsonl', `${UUID}.jsonl`, `rollout-a-${UUID}.json`, `rollout-a-${UUID}.jsonl.zst`, 'auth.json']) {
      expect(rolloutThreadId(bad), bad).toBeNull()
    }
  })
})

describe('rolloutTexts', () => {
  it('gives the cwd and the user and agent texts; every other line type is skipped', () => {
    const out = rolloutTexts([...rollout(UUID, '/work/demo', 'please fix the zebra parser', 'I fixed the zebra parser'), 'not json', '', '{"type":"event_msg"}'])
    expect(out).toEqual({
      cwd: '/work/demo',
      entries: [{ kind: 'user', text: 'please fix the zebra parser' }, { kind: 'assistant', text: 'I fixed the zebra parser' }]
    })
  })

  it('has no cwd and no entries for a file without those lines', () => {
    expect(rolloutTexts([JSON.stringify({ type: 'compacted', payload: {} })])).toEqual({ cwd: null, entries: [] })
  })

  it('caps a huge message like the Claude parser (200000 characters)', () => {
    const out = rolloutTexts([user('a '.repeat(300_000))])
    expect(out.entries[0]!.text.length).toBeLessThanOrEqual(200_000)
  })
})

describe('locate for a Codex copy', () => {
  const arch = '/arch'
  it('a rollout below sessions or archived_sessions is a main file; the thread id gives the session id', () => {
    expect(locate(arch, `/arch/x1/codex/sessions/2026/11/16/${NAME}`)).toMatchObject({ profileId: 'x1', main: true, sessionId: `codex-${UUID}`, codexThreadId: UUID })
    expect(locate(arch, `/arch/x1/codex/sessions/2026/11/16/${NAME}.gz`)).toMatchObject({ main: true, codexThreadId: UUID })
    expect(locate(arch, `/arch/x1/codex/archived_sessions/${NAME}`)).toMatchObject({ main: true, codexThreadId: UUID })
  })
  it('a .zst rollout and a picture are located but never main', () => {
    expect(locate(arch, `/arch/x1/codex/sessions/2026/11/16/${NAME}.zst`)).toMatchObject({ profileId: 'x1', main: false })
    expect(locate(arch, `/arch/x1/codex/generated_images/${UUID}/a.png`)).toMatchObject({ profileId: 'x1', main: false })
  })
  it('a versioned .zst copy (.jsonl.v2.zst) belongs to its thread and is never main', () => {
    expect(locate(arch, `/arch/x1/codex/sessions/2026/11/16/${NAME}.v2.zst`)).toMatchObject({ profileId: 'x1', main: false, sessionId: `codex-${UUID}`, codexThreadId: UUID })
    expect(locate(arch, `/arch/x1/codex/sessions/2026/11/16/${NAME}.zst`)).toMatchObject({ main: false, sessionId: `codex-${UUID}`, codexThreadId: UUID })
  })
  it('the Claude layout is unchanged', () => {
    expect(locate(arch, '/arch/p1/projects/slug/s1.jsonl')).toMatchObject({ profileId: 'p1', main: true, sessionId: 's1' })
  })
})

describe('indexFile of a rollout', () => {
  it('a thread of a Claunes session indexes into that session and leaves its row unchanged', async () => {
    const thread = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0001'
    const id = 'claunes-session-1'
    const sessions = makeSessionsRepo(t.cdb())
    const row = {
      id, profileId: 'p-codex', accountId: 'x1', projectPath: '/work/mine', title: 'My Codex title', titleSource: 'manual' as const, origin: 'claunes' as const, status: 'working' as const,
      waitingKind: null, unread: false, needsMeSince: null, model: 'gpt-mine', permissionMode: 'default' as const, startedAt: '2026-11-16T09:00:00.000Z', endedAt: null, turns: 4, codexThreadId: thread
    }
    sessions.upsert(row)
    const file = join(t.dir(), 'a', `rollout-2026-11-16T10-00-00-${thread}.jsonl`)
    writeLines(file, rollout(thread, '/work/other', 'ask about the quokka', 'the quokka answer'))
    await indexFile(t.cdb(), target(file, { sourcePath: `/h/sessions/${thread}.jsonl` }))
    expect(sessions.get(id)).toEqual(row)
    expect(sessions.get(`codex-${thread}`)).toBeUndefined()
    expect(search(t.cdb(), { text: 'quokka' }).map((h) => h.sessionId)).toEqual([id])
  })

  it('an unknown thread gets an external row codex-<id> with the cwd, the title, the account and the thread, and its agent text is searchable', async () => {
    const thread = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0002'
    const longAsk = 'please look at the platypus module and then ' + 'x'.repeat(100)
    const file = join(t.dir(), 'b', `rollout-2026-11-16T10-00-00-${thread}.jsonl`)
    writeLines(file, rollout(thread, '/work/outside', longAsk, 'the echidna is the culprit'))
    await indexFile(t.cdb(), target(file, { sourcePath: `/h/sessions/2026/11/16/${thread}.jsonl` }))
    const row = makeSessionsRepo(t.cdb()).get(`codex-${thread}`)!
    expect(row).toMatchObject({
      origin: 'external', status: 'done', accountId: 'x1', projectPath: '/work/outside', codexThreadId: thread, turns: 1,
      startedAt: '2026-11-16T10:00:00.000Z', endedAt: '2026-11-16T10:00:09.000Z'
    })
    expect(row.title).toBe(longAsk.slice(0, 60))
    expect(row.title).toHaveLength(60)
    expect(search(t.cdb(), { text: 'echidna' }).map((h) => h.sessionId)).toEqual([`codex-${thread}`])
    expect(search(t.cdb(), { text: 'platypus' }).some((h) => h.sessionId === `codex-${thread}`)).toBe(true)
  })

  it('redacts a secret in the text before it is indexed (decision 33)', async () => {
    const thread = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0003'
    const file = join(t.dir(), 'c', `rollout-2026-11-16T10-00-00-${thread}.jsonl`)
    writeLines(file, rollout(thread, '/work/s', 'my key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 ok', 'noted'))
    await indexFile(t.cdb(), target(file, { sourcePath: `/h/sessions/2026/11/16/${thread}.jsonl` }))
    expect(search(t.cdb(), { text: 'abcdefghijklmnopqrstuvwxyz0123456789' })).toEqual([])
  })
})

describe('a Codex home through the copier and the index', () => {
  it('copies a rollout, indexes it, finds its word, mirrors it with the Claunes session id, and never indexes the picture', async () => {
    const thread = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0004'
    const base = join(t.dir(), 'wired')
    const home = join(base, 'codex')
    const src = join(home, 'sessions', '2026', '11', '16', `rollout-2026-11-16T10-00-00-${thread}.jsonl`)
    write(src, rollout(thread, '/work/w', 'wombat question', 'the bilby replied').join('\n') + '\n')
    write(join(home, 'generated_images', thread, 'p.png'), Buffer.from([1, 2, 3]))
    write(join(home, 'auth.json'), 'SECRET')
    makeSessionsRepo(t.cdb()).upsert({
      id: 'claunes-session-2', profileId: 'p', accountId: 'x9', projectPath: '/w', title: 't', titleSource: 'manual', origin: 'claunes', status: 'done', waitingKind: null, unread: false,
      needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-16T09:00:00.000Z', endedAt: null, turns: 1, codexThreadId: thread
    })
    const archive = join(base, 'archive')
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive, accountIds: () => ['x9'] })
    const handle = await startArchiveCopy({
      roots: () => [{ profileId: 'x9', configDir: home, layout: 'codex' }], archiveRoot: archive, onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass
    })
    await handle.background
    await index.idle()
    expect(search(t.cdb(), { text: 'bilby' }).map((h) => [h.sessionId, h.accountId])).toEqual([['claunes-session-2', 'x9']])
    const mirrored = makeArchiveFilesRepo(t.cdb()).bySource(src)
    expect(mirrored).toHaveLength(1)
    expect(mirrored[0]).toMatchObject({ sessionId: 'claunes-session-2', accountId: 'x9' })
    expect(makeArchiveFilesRepo(t.cdb()).bySource(join(home, 'generated_images', thread, 'p.png'))[0]).toBeDefined()
    expect(t.cdb().db.prepare('SELECT COUNT(*) AS n FROM index_state WHERE source_path LIKE ?').get('%p.png') as { n: number }).toEqual({ n: 0 })
    await handle.stop()
    await index.stop()
  })
})
