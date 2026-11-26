import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { archiveRoots, FIXTURE_ROOT_ENV } from '../src/main/archive/copy/roots'
import { startArchiveCopy } from '../src/main/archive/copy/service'
import { createArchiveIndex } from '../src/main/archive/index/service'
import { search } from '../src/main/archive/index/search'
import { makeArchiveFilesRepo, makeSessionsRepo } from '../src/main/db/repositories'
import { append, setMtime, write } from './archiveCopy.helpers'
import { assistantLine, toolResultLine, useDb, userLine } from './archiveIndex.helpers'

const t = useDb()

const S1 = '10000001-0000-4000-8000-000000000001'
const S2 = '10000002-0000-4000-8000-000000000002'
const proj = (cfg: string): string => join(cfg, 'projects', '-Users-test-proj')

function transcript(id: string, word: string): string {
  return [userLine(`start ${word}`, { sessionId: id }), assistantLine([{ type: 'text', text: `answer ${word}` }], { sessionId: id }), toolResultLine(`output ${word}out`, 't1', { sessionId: id })].join('\n') + '\n'
}

describe('archiveRoots and ~/.claude', () => {
  const accounts = () => [{ id: 'test-i', configDir: '/h/accounts/test-i/claude' }]
  it('includes ~/.claude (as claude-home) when CLAUNES_HOME is not set', () => {
    expect(archiveRoots({}, accounts, '/Users/x/.claude')).toEqual([
      { profileId: 'test-i', configDir: '/h/accounts/test-i/claude' },
      { profileId: 'claude-home', configDir: join('/Users/x/.claude') }
    ])
  })
  it('leaves ~/.claude out when CLAUNES_HOME is set, so a scratch home never imports the real folder', () => {
    expect(archiveRoots({ CLAUNES_HOME: '/tmp/scratch' }, accounts, '/Users/x/.claude')).toEqual([{ profileId: 'test-i', configDir: '/h/accounts/test-i/claude' }])
    expect(archiveRoots({ CLAUNES_HOME: '/tmp/scratch', [FIXTURE_ROOT_ENV]: '/tmp/f' }, accounts, '/Users/x/.claude')).toEqual([
      { profileId: 'test-i', configDir: '/h/accounts/test-i/claude' },
      { profileId: 'fixture', configDir: '/tmp/f' }
    ])
  })
})

describe('archive index and accounts (decision 62)', () => {
  const A1 = '10000010-0000-4000-8000-000000000010'
  const A2 = '10000011-0000-4000-8000-000000000011'
  const A3 = '10000012-0000-4000-8000-000000000012'

  it('stores the account id, attributes an account dir exact whatever its age, ~/.claude mixed, and filters by account', async () => {
    const base = join(t.dir(), 'accounts')
    const cfgA = join(base, 'acc-one', 'claude')
    const cfgB = join(base, 'acc-two', 'claude')
    const cfgHome = join(base, 'dot-claude')
    write(join(proj(cfgA), `${A1}.jsonl`), transcript(A1, 'quokka'))
    write(join(proj(cfgB), `${A2}.jsonl`), transcript(A2, 'quokka'))
    write(join(proj(cfgHome), `${A3}.jsonl`), transcript(A3, 'quokka'))
    for (const [cfg, id] of [[cfgA, A1], [cfgB, A2], [cfgHome, A3]] as const) setMtime(join(proj(cfg), `${id}.jsonl`), new Date('2026-01-01T00:00:00Z')) // all predate the install
    const archive = join(base, 'archive')
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive, accountIds: () => ['acc-one', 'acc-two'] })
    const handle = await startArchiveCopy({
      roots: () => [{ profileId: 'acc-one', configDir: cfgA }, { profileId: 'acc-two', configDir: cfgB }, { profileId: 'claude-home', configDir: cfgHome }],
      archiveRoot: archive, onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass
    })
    await handle.background
    await index.idle()

    const sessions = makeSessionsRepo(t.cdb())
    expect(sessions.get(A1)).toMatchObject({ accountId: 'acc-one' })
    expect(sessions.get(A3)).toMatchObject({ accountId: 'claude-home' })
    const all = search(t.cdb(), { text: 'quokkaout' })
    expect(all.map((h) => [h.sessionId, h.accountId, h.attribution]).sort()).toEqual([[A1, 'acc-one', 'exact'], [A2, 'acc-two', 'exact'], [A3, 'claude-home', 'mixed']].sort())
    expect(search(t.cdb(), { text: 'quokkaout', accountIds: ['acc-one'] }).map((h) => h.sessionId)).toEqual([A1])
    expect(search(t.cdb(), { text: 'quokkaout', accountIds: ['acc-two', 'claude-home'] }).map((h) => h.sessionId).sort()).toEqual([A2, A3].sort())
    expect(makeArchiveFilesRepo(t.cdb()).bySource(join(proj(cfgA), `${A1}.jsonl`))[0]).toMatchObject({ accountId: 'acc-one' })

    await handle.stop()
    await index.stop()
  })

  it('a session Claunes started keeps the row the manager wrote (profile and account); the indexer adds only derived data', async () => {
    const base = join(t.dir(), 'accounts-live')
    const cfg = join(base, 'acc-live', 'claude')
    const id = '10000013-0000-4000-8000-000000000013'
    write(join(proj(cfg), `${id}.jsonl`), transcript(id, 'bilby'))
    makeSessionsRepo(t.cdb()).upsert({
      id, profileId: 'profile-xyz', accountId: 'acc-live', projectPath: '/work/demo', title: 'mine', titleSource: 'first_message', origin: 'claunes', status: 'done', waitingKind: null, unread: false,
      needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-03-01T10:00:00.000Z', endedAt: null, turns: 0
    })
    const archive = join(base, 'archive')
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive, accountIds: () => ['acc-live'] })
    const handle = await startArchiveCopy({ roots: () => [{ profileId: 'acc-live', configDir: cfg }], archiveRoot: archive, onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass })
    await handle.background
    await index.idle()
    expect(makeSessionsRepo(t.cdb()).get(id)).toMatchObject({ profileId: 'profile-xyz', accountId: 'acc-live' })
    await handle.stop()
    await index.stop()
  })
})

describe('archive index wired to the copier', () => {
  it('mirrors the manifest, indexes every copy, follows live appends and compression, and reports status', async () => {
    const base = join(t.dir(), 'wired')
    const cfg = join(base, 'cfg')
    write(join(proj(cfg), `${S1}.jsonl`), transcript(S1, 'platypus'))
    write(join(proj(cfg), `${S2}.jsonl`), transcript(S2, 'echidna'))
    write(join(proj(cfg), S1, 'subagents', 'agent-1.jsonl'), transcript(S1, 'subagentword'))
    write(join(proj(cfg), S1, 'tool-results', 'out.txt'), 'plain tool result file')
    setMtime(join(proj(cfg), `${S1}.jsonl`), new Date('2026-01-01T00:00:00Z')) // predates the install and is old enough to gzip
    setMtime(join(proj(cfg), `${S2}.jsonl`), new Date(Date.now() + 3600_000)) // after the install

    const archive = join(base, 'archive')
    const progress: Array<{ importedFiles: number; pendingFiles: number }> = []
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive, emit: (p) => progress.push(p), emitEveryMs: 0 })
    const handle = await startArchiveCopy({
      roots: () => [{ profileId: 'fixture', configDir: cfg }], archiveRoot: archive, debounceMs: 60, rescanMs: 60_000,
      onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass
    })
    await handle.background
    await index.idle()

    const sessions = makeSessionsRepo(t.cdb())
    expect(sessions.get(S1)).toMatchObject({ profileId: 'fixture', origin: 'import', title: 'start platypus', turns: 1 })
    expect(sessions.get(S2)).toMatchObject({ profileId: 'fixture', origin: 'external' })
    expect(search(t.cdb(), { text: 'platypusout' }).map((h) => h.sessionId)).toEqual([S1])
    expect(search(t.cdb(), { text: 'echidna' }).map((h) => h.sessionId)).toEqual([S2])
    expect(search(t.cdb(), { text: 'subagentword' })).toEqual([]) // sub-agent files are archived, not indexed
    expect(search(t.cdb(), { text: 'echidna' })[0]!.attribution).toBe('exact')
    expect(search(t.cdb(), { text: 'platypus' })[0]!.attribution).toBe('mixed')

    // archive_files mirrors every manifest entry, including sub-agent files, with the live path (gz after compression)
    const files = makeArchiveFilesRepo(t.cdb())
    const s1 = files.bySource(join(proj(cfg), `${S1}.jsonl`))
    expect(s1).toHaveLength(1)
    expect(s1[0]).toMatchObject({ sessionId: S1, profileId: 'fixture', version: 1, compressed: true })
    expect(s1[0]!.archivePath.endsWith('.jsonl.gz')).toBe(true)
    expect(files.bySource(join(proj(cfg), S1, 'subagents', 'agent-1.jsonl'))[0]).toMatchObject({ sessionId: S1 })
    expect(files.bySource(join(proj(cfg), `${S2}.jsonl`))[0]).toMatchObject({ compressed: false, version: 1 })

    // live append: the watcher copies it, the index takes only the new line
    append(join(proj(cfg), `${S2}.jsonl`), userLine('second question about wombat', { sessionId: S2 }) + '\n')
    await handle.watcher.ready
    await new Promise((r) => setTimeout(r, 200))
    await handle.flush()
    await index.idle()
    expect(search(t.cdb(), { text: 'wombat' }).map((h) => h.sessionId)).toEqual([S2])
    expect(sessions.get(S2)!.turns).toBe(2)

    const status = await index.status()
    expect(status.importedFiles).toBeGreaterThanOrEqual(4)
    expect(status.pendingFiles).toBe(0)
    expect(status.archiveBytes).toBeGreaterThan(0)
    expect(status.indexBytes).toBeGreaterThan(0)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress[progress.length - 1]).toMatchObject({ importedFiles: status.importedFiles, pendingFiles: 0, indexing: 0 })

    await handle.stop()
    await index.stop()
  })

  it('on a restart indexes files the previous run had copied but not indexed', async () => {
    const base = join(t.dir(), 'restart')
    const cfg = join(base, 'cfg')
    const id = '10000003-0000-4000-8000-000000000003'
    write(join(proj(cfg), `${id}.jsonl`), transcript(id, 'axolotl'))
    const archive = join(base, 'archive')
    // first run copies only (no index hooks)
    const first = await startArchiveCopy({ roots: () => [{ profileId: 'fixture', configDir: cfg }], archiveRoot: archive })
    await first.background
    await first.stop()
    expect(search(t.cdb(), { text: 'axolotl' })).toEqual([])
    // second run: everything is unchanged for the importer, so only the reconcile in onPass can index it
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive })
    const second = await startArchiveCopy({ roots: () => [{ profileId: 'fixture', configDir: cfg }], archiveRoot: archive, onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass })
    await second.background
    await index.idle()
    expect(search(t.cdb(), { text: 'axolotl' }).map((h) => h.sessionId)).toEqual([id])
    await second.stop()
    await index.stop()
  })

  it('reindexAll rebuilds the index from the archive', async () => {
    const base = join(t.dir(), 'reindex')
    const cfg = join(base, 'cfg')
    const id = '10000004-0000-4000-8000-000000000004'
    write(join(proj(cfg), `${id}.jsonl`), transcript(id, 'manatee'))
    const archive = join(base, 'archive')
    const index = createArchiveIndex({ db: () => t.cdb(), archiveRoot: archive })
    const handle = await startArchiveCopy({ roots: () => [{ profileId: 'fixture', configDir: cfg }], archiveRoot: archive, onCopied: index.onCopied, onProgress: index.onImportProgress, onPass: index.onPass })
    await handle.background
    await index.idle()
    expect(search(t.cdb(), { text: 'manateeout' })).toHaveLength(1)
    index.reindexAll()
    await index.idle()
    expect(search(t.cdb(), { text: 'manateeout' })).toHaveLength(1)
    expect(makeSessionsRepo(t.cdb()).get(id)!.turns).toBe(1)
    await handle.stop()
    await index.stop()
  })
})
