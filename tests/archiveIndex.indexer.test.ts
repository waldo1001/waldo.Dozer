import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { indexFile, resetIndex, sessionIdFor, type IndexTarget } from '../src/main/archive/index/indexer'
import { search } from '../src/main/archive/index/search'
import { makeSessionsRepo } from '../src/main/db/repositories'
import { assistantLine, sampleTranscript, SESSION, toolResultLine, toolUse, useDb, userLine, writeLines } from './archiveIndex.helpers'

const t = useDb()

function target(path: string, over: Partial<IndexTarget> = {}): IndexTarget {
  return { archivePath: path, sourcePath: `/cfg/projects/-work-demo/${SESSION}.jsonl`, version: 1, profileId: 'p1', attribution: 'exact', sourceMtime: '2026-03-01T10:00:00.000Z', ...over }
}
const count = (sql: string, ...args: unknown[]): number => (t.cdb().db.prepare(sql).get(...args) as { n: number }).n
const hits = (text: string, extra = {}) => search(t.cdb(), { text, ...extra })

describe('sessionIdFor', () => {
  it('strips the extension, .gz and the .v<n> version suffix', () => {
    expect(sessionIdFor('/a/b/abc.jsonl')).toBe('abc')
    expect(sessionIdFor('/a/b/abc.jsonl.gz')).toBe('abc')
    expect(sessionIdFor('/a/b/abc.v3.jsonl')).toBe('abc')
    expect(sessionIdFor('/a/b/abc.v12.jsonl.gz')).toBe('abc')
  })
})

describe('indexFile', () => {
  it('indexes a file: session row, tools, files and searchable text of every kind', async () => {
    const file = join(t.dir(), 'a', `${SESSION}.jsonl`)
    writeLines(file, sampleTranscript())
    const result = await indexFile(t.cdb(), target(file))
    expect(result.status).toBe('indexed')

    const s = makeSessionsRepo(t.cdb()).get(SESSION)!
    expect(s).toMatchObject({
      profileId: 'p1', projectPath: '/work/demo', title: 'Zebra fix', titleSource: 'manual', origin: 'external', status: 'done',
      startedAt: '2026-03-01T10:00:00.000Z', endedAt: '2026-03-01T10:00:09.000Z', turns: 1, model: 'claude-test-1'
    })
    expect(count('SELECT COUNT(*) AS n FROM session_tools WHERE session_id = ?', SESSION)).toBe(2)
    expect(count('SELECT COUNT(*) AS n FROM session_files WHERE session_id = ?', SESSION)).toBe(2)
    // a word that appears only in a tool output
    expect(hits('xylophonic').map((h) => h.sessionId)).toEqual([SESSION])
    expect(hits('zebra')[0]!.snippet).toMatch(/\[\[.*\]\]/i)
    expect(count("SELECT COUNT(*) AS n FROM session_fts WHERE kind = 'title'")).toBe(1)
  })

  it('marks pre-install transcripts as import and later ones as external; keeps the live manager row alone', async () => {
    const file = join(t.dir(), 'b', 'aaaaaaaa-0000-4000-8000-000000000001.jsonl')
    writeLines(file, [userLine('hello mixed world', { sessionId: 'aaaaaaaa-0000-4000-8000-000000000001' })])
    await indexFile(t.cdb(), target(file, { sourcePath: '/cfg/projects/x/aaaaaaaa-0000-4000-8000-000000000001.jsonl', attribution: 'mixed' }))
    expect(makeSessionsRepo(t.cdb()).get('aaaaaaaa-0000-4000-8000-000000000001')).toMatchObject({ origin: 'import' })

    const live = 'bbbbbbbb-0000-4000-8000-000000000002'
    makeSessionsRepo(t.cdb()).upsert({
      id: live, profileId: 'p1', projectPath: '/work/live', title: 'My own title', titleSource: 'manual', origin: 'claunes', status: 'working',
      waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-03-02T00:00:00.000Z', endedAt: null, turns: 7
    })
    const lf = join(t.dir(), 'b', `${live}.jsonl`)
    writeLines(lf, [userLine('gazelle gazelle', { sessionId: live })])
    await indexFile(t.cdb(), target(lf, { sourcePath: `/cfg/projects/x/${live}.jsonl` }))
    expect(makeSessionsRepo(t.cdb()).get(live)).toMatchObject({ origin: 'claunes', status: 'working', title: 'My own title', turns: 7 })
    expect(hits('gazelle')[0]!.sessionId).toBe(live)
    expect(hits('own title')[0]!.sessionId).toBe(live)
  })

  it('re-indexes only the new bytes after growth and keeps one set of rows', async () => {
    const id = 'cccccccc-0000-4000-8000-000000000003'
    const file = join(t.dir(), 'c', `${id}.jsonl`)
    const src = `/cfg/projects/x/${id}.jsonl`
    writeLines(file, [userLine('first okapi question', { sessionId: id }), assistantLine([toolUse('Read', { file_path: '/f1' })], { sessionId: id })])
    const first = await indexFile(t.cdb(), target(file, { sourcePath: src }))
    const rowsBefore = count('SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ?', id)

    // unchanged: nothing to do
    expect((await indexFile(t.cdb(), target(file, { sourcePath: src, size: first.scannedBytes }))).status).toBe('unchanged')

    appendFileSync(file, userLine('second narwhal question', { sessionId: id, timestamp: '2026-03-01T11:00:00.000Z' }) + '\n')
    appendFileSync(file, assistantLine([toolUse('Read', { file_path: '/f1' })], { sessionId: id, timestamp: '2026-03-01T11:00:05.000Z' }) + '\n')
    const second = await indexFile(t.cdb(), target(file, { sourcePath: src }))
    expect(second.status).toBe('indexed')
    expect(second.bytesRead).toBeLessThan(first.bytesRead + 100) // read the appended part, not the file again
    expect(second.linesParsed).toBe(2)
    expect(count('SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ?', id)).toBe(rowsBefore + 2)
    const s = makeSessionsRepo(t.cdb()).get(id)!
    expect(s.turns).toBe(2)
    expect(s.endedAt).toBe('2026-03-01T11:00:05.000Z')
    expect(s.title).toBe('first okapi question')
    expect(count("SELECT count AS n FROM session_tools WHERE session_id = ? AND tool = 'Read'", id)).toBe(2)
    expect(count("SELECT count AS n FROM session_files WHERE session_id = ? AND path = '/f1'", id)).toBe(2)
    expect(hits('narwhal')).toHaveLength(1)
    expect(hits('okapi')).toHaveLength(1)
  })

  it('leaves a partial last line for the next pass and indexes it once complete', async () => {
    const id = 'dddddddd-0000-4000-8000-000000000004'
    const file = join(t.dir(), 'd', `${id}.jsonl`)
    const src = `/cfg/projects/x/${id}.jsonl`
    const full = userLine('complete line about wombats', { sessionId: id })
    const next = userLine('half written pangolin', { sessionId: id, timestamp: '2026-03-01T12:00:00.000Z' })
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, full + '\n' + next.slice(0, 40))
    const one = await indexFile(t.cdb(), target(file, { sourcePath: src }))
    expect(one.linesParsed).toBe(1)
    expect(hits('wombats')).toHaveLength(1)
    expect(hits('pangolin')).toHaveLength(0)
    const state = t.cdb().db.prepare('SELECT bytes_indexed, scanned_bytes FROM index_state WHERE source_path = ?').get(src) as { bytes_indexed: number; scanned_bytes: number }
    expect(state.bytes_indexed).toBe(Buffer.byteLength(full) + 1) // resume at the start of the unfinished line
    expect(state.scanned_bytes).toBe(Buffer.byteLength(full) + 1 + 40)

    appendFileSync(file, next.slice(40) + '\n')
    const two = await indexFile(t.cdb(), target(file, { sourcePath: src }))
    expect(two.linesParsed).toBe(1)
    expect(hits('pangolin')).toHaveLength(1)
    expect(makeSessionsRepo(t.cdb()).get(id)!.turns).toBe(2)
  })

  it('reads gzipped archives, and a gzipped copy of an already indexed file adds nothing', async () => {
    const id = 'eeeeeeee-0000-4000-8000-000000000005'
    const plain = join(t.dir(), 'e', `${id}.jsonl`)
    const gz = `${plain}.gz`
    const src = `/cfg/projects/x/${id}.jsonl`
    const lines = [userLine('compressed lemur story', { sessionId: id }), assistantLine([{ type: 'text', text: 'ok' }], { sessionId: id })]
    writeLines(plain, lines)
    const a = await indexFile(t.cdb(), target(plain, { sourcePath: src }))
    const before = count('SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ?', id)
    writeLines(gz, lines, { gzip: true })
    const b = await indexFile(t.cdb(), target(gz, { sourcePath: src, size: a.scannedBytes }))
    expect(b.status).toBe('unchanged')
    expect(count('SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ?', id)).toBe(before)

    // and a gz file indexed from scratch, then grown as a new gz of the longer content, resumes after the old offset
    const id2 = 'eeeeeeee-0000-4000-8000-000000000006'
    const gz2 = join(t.dir(), 'e', `${id2}.jsonl.gz`)
    const src2 = `/cfg/projects/x/${id2}.jsonl`
    const l1 = [userLine('gz only ibex', { sessionId: id2 })]
    writeLines(gz2, l1, { gzip: true })
    await indexFile(t.cdb(), target(gz2, { sourcePath: src2 }))
    writeLines(gz2, [...l1, userLine('gz grown heron', { sessionId: id2, timestamp: '2026-03-01T13:00:00.000Z' })], { gzip: true })
    const grown = await indexFile(t.cdb(), target(gz2, { sourcePath: src2 }))
    expect(grown.linesParsed).toBe(1)
    expect(hits('ibex')).toHaveLength(1)
    expect(hits('heron')).toHaveLength(1)
  })

  it('replaces all rows when the copier made a new version', async () => {
    const id = 'ffffffff-0000-4000-8000-000000000007'
    const v1 = join(t.dir(), 'f', `${id}.jsonl`)
    const v2 = join(t.dir(), 'f', `${id}.v2.jsonl`)
    const src = `/cfg/projects/x/${id}.jsonl`
    writeLines(v1, [userLine('old content about tapirs', { sessionId: id }), assistantLine([toolUse('Read', { file_path: '/old' })], { sessionId: id })])
    await indexFile(t.cdb(), target(v1, { sourcePath: src }))
    expect(hits('tapirs')).toHaveLength(1)
    writeLines(v2, [userLine('rewritten content about civets', { sessionId: id })])
    await indexFile(t.cdb(), target(v2, { sourcePath: src, version: 2 }))
    expect(hits('tapirs')).toHaveLength(0)
    expect(hits('civets')).toHaveLength(1)
    expect(count('SELECT COUNT(*) AS n FROM session_files WHERE session_id = ?', id)).toBe(0)
    expect(makeSessionsRepo(t.cdb()).get(id)!.turns).toBe(1)
    expect(count('SELECT COUNT(*) AS n FROM index_state WHERE session_id = ?', id)).toBe(1)
  })

  it('masks secrets before they reach the index: the token is not findable, its prefix is', async () => {
    const id = 'abababab-0000-4000-8000-000000000008'
    const file = join(t.dir(), 'g', `${id}.jsonl`)
    const token = 'ghp_' + 'Qz9'.repeat(12)
    const jwt = 'eyJ' + 'abcdefghij'.repeat(2) + '.eyJ' + 'klmnopqrst'.repeat(2) + '.' + 'uvwxyzabcd'.repeat(3)
    writeLines(file, [
      userLine(`my title-ish thing with ${token}`, { sessionId: id }),
      assistantLine([toolUse('Bash', { command: `curl -H "Authorization: Bearer ${'k9'.repeat(15)}" https://x` })], { sessionId: id }),
      toolResultLine(`out: password=${'sw0rd'.repeat(4)} and ${jwt}`, 't1', { sessionId: id }),
      JSON.stringify({ type: 'custom-title', customTitle: `Key ${token} rotation`, sessionId: id })
    ])
    const before = readFileSync(file)
    await indexFile(t.cdb(), target(file, { sourcePath: `/cfg/projects/x/${id}.jsonl` }))
    expect(readFileSync(file).equals(before)).toBe(true) // the archive copy stays byte-exact, secrets included
    expect(readFileSync(file, 'utf8')).toContain(token)
    const everything = (t.cdb().db.prepare('SELECT text FROM session_fts WHERE session_id = ?').all(id) as { text: string }[]).map((r) => r.text).join('\n')
    expect(everything).not.toContain('Qz9Qz9')
    expect(everything).not.toContain('k9k9k9')
    expect(everything).not.toContain('sw0rdsw0rd')
    expect(everything).not.toContain('abcdefghijabcdefghij')
    expect(everything).toContain('ghp_[redacted]')
    expect(hits('Qz9Qz9Qz9')).toHaveLength(0)
    expect(hits('ghp_').map((h) => h.sessionId)).toContain(id) // the prefix survives
    // the session title column is masked as well
    expect(makeSessionsRepo(t.cdb()).get(id)!.title).not.toContain('Qz9')
  })

  it('updates the title row in place when a later custom-title arrives', async () => {
    const id = 'cdcdcdcd-0000-4000-8000-000000000009'
    const file = join(t.dir(), 'h', `${id}.jsonl`)
    const src = `/cfg/projects/x/${id}.jsonl`
    writeLines(file, [userLine('opening words', { sessionId: id })])
    await indexFile(t.cdb(), target(file, { sourcePath: src }))
    expect(hits('opening')).toHaveLength(1)
    appendFileSync(file, JSON.stringify({ type: 'custom-title', customTitle: 'Renamed marmot', sessionId: id }) + '\n')
    await indexFile(t.cdb(), target(file, { sourcePath: src }))
    expect(makeSessionsRepo(t.cdb()).get(id)).toMatchObject({ title: 'Renamed marmot', titleSource: 'manual' })
    expect(count("SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ? AND kind = 'title'", id)).toBe(1)
    expect(hits('marmot')[0]!.sessionId).toBe(id)
  })

  it('cuts the first prompt to 80 characters for the title', async () => {
    const id = 'dededede-0000-4000-8000-000000000010'
    const file = join(t.dir(), 'i', `${id}.jsonl`)
    writeLines(file, [userLine('x'.repeat(200), { sessionId: id })])
    await indexFile(t.cdb(), target(file, { sourcePath: `/cfg/projects/x/${id}.jsonl` }))
    const s = makeSessionsRepo(t.cdb()).get(id)!
    expect(s.title).toHaveLength(80)
    expect(s.titleSource).toBe('first_message')
  })

  it('caps tool output at 20 kB per block and skips a line that is too large', async () => {
    const id = 'efefefef-0000-4000-8000-000000000011'
    const file = join(t.dir(), 'j', `${id}.jsonl`)
    writeLines(file, [
      userLine('start', { sessionId: id }),
      toolResultLine('needle-early ' + 'filler '.repeat(8000) + ' needle-late', 't1', { sessionId: id }),
      userLine('after the monster', { sessionId: id, padding: 'z'.repeat(3000) })
    ])
    const r = await indexFile(t.cdb(), target(file, { sourcePath: `/cfg/projects/x/${id}.jsonl` }), { maxLineBytes: 100_000 })
    expect(hits('needle')).toHaveLength(1)
    expect(hits('needlelate')).toHaveLength(0)
    expect(hits('after')).toHaveLength(1)
    const big = join(t.dir(), 'j', 'big.jsonl')
    const id2 = 'efefefef-0000-4000-8000-000000000012'
    writeLines(big, [userLine('before huge', { sessionId: id2 }), userLine('monster', { sessionId: id2, padding: 'y'.repeat(200_000) }), userLine('after huge', { sessionId: id2 })])
    const r2 = await indexFile(t.cdb(), target(big, { sourcePath: `/cfg/projects/x/${id2}.jsonl` }), { maxLineBytes: 100_000 })
    expect(r2.skippedLines).toBe(1)
    expect(hits('huge').length).toBe(1)
    expect(r.skippedLines).toBe(0)
  })

  it('yields to the event loop between slices of a big file', async () => {
    const id = 'f0f0f0f0-0000-4000-8000-000000000013'
    const file = join(t.dir(), 'k', `${id}.jsonl`)
    const lines: string[] = []
    for (let i = 0; i < 800; i++) lines.push(userLine(`message number ${i} about capybaras`, { sessionId: id }))
    writeLines(file, lines)
    let yields = 0
    await indexFile(t.cdb(), target(file, { sourcePath: `/cfg/projects/x/${id}.jsonl` }), {
      sliceMs: 0, // every line ends a slice
      yield: async () => {
        yields++
        await new Promise((r) => setImmediate(r))
      }
    })
    expect(yields).toBeGreaterThan(100)
    expect(count('SELECT COUNT(*) AS n FROM session_fts WHERE session_id = ?', id)).toBe(801) // 800 messages + title
  })

  it('resetIndex drops the index; indexing again from zero does not double the counters', async () => {
    const file = join(t.dir(), 'l', `${SESSION}.jsonl`)
    const src = `/cfg/projects/-work-demo/${SESSION}.jsonl`
    writeLines(file, sampleTranscript())
    await indexFile(t.cdb(), target(file, { sourcePath: src }))
    const tools = count('SELECT SUM(count) AS n FROM session_tools WHERE session_id = ?', SESSION)
    resetIndex(t.cdb())
    expect(count('SELECT COUNT(*) AS n FROM session_fts')).toBe(0)
    expect(count('SELECT COUNT(*) AS n FROM index_state')).toBe(0)
    await indexFile(t.cdb(), target(file, { sourcePath: src }))
    expect(count('SELECT SUM(count) AS n FROM session_tools WHERE session_id = ?', SESSION)).toBe(tools)
    expect(makeSessionsRepo(t.cdb()).get(SESSION)!.turns).toBe(1)
    expect(hits('xylophonic')).toHaveLength(1)
  })
})
