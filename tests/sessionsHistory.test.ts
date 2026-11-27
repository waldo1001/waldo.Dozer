import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import type { ArchiveFileForHandover } from '../src/main/handover/source'
import { historyEvents, loadSessionHistory, readHistory } from '../src/main/sessions/history'

const ID = '11111111-2222-3333-4444-555555555555'
let dir: string
let protectedFile: string | undefined

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-history-'))
})
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 50)) // let a stream that was cut short close its file first: Windows cannot delete an open file
  if (protectedFile) chmodSync(protectedFile, 0o644)
  protectedFile = undefined
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

let counter = 0
function line(type: string, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({ type, uuid: `u-${String(++counter).padStart(6, '0')}`, sessionId: ID, timestamp: '2026-11-05T10:00:00.000Z', isSidechain: false, ...fields })
}
const user = (text: string, fields: Record<string, unknown> = {}): string => line('user', { message: { role: 'user', content: text }, ...fields })
const assistant = (id: string, text: string): string =>
  line('assistant', { message: { id, role: 'assistant', model: 'fake', content: [{ type: 'text', text }] } })
const toolResult = (content: string): string =>
  line('user', { message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content }] } })

const basic = (): string =>
  [user('q1'), assistant('m1', 'a1'), line('file-history-snapshot', { snapshot: {} }), line('api-request', { body: '{"type":"user","note":"not a message"}' })].join('\n') + '\n'

function write(name: string, content: string | Buffer): string {
  const path = join(dir, name)
  writeFileSync(path, content)
  return path
}
const file = (path: string, gz = false) => ({ path, gz, from: 'account' as const })
const types = (events: ChatEvent[]): string[] => events.map((e) => e.type)
function loaded(load: Awaited<ReturnType<typeof readHistory>>) {
  if (load.kind !== 'loaded') throw new Error(`expected loaded, got ${JSON.stringify(load)}`)
  return load
}

describe('readHistory (B2)', () => {
  it('1: keeps user and assistant lines only, not snapshots or api-request blobs', async () => {
    const load = loaded(await readHistory(file(write('a.jsonl', basic()))))
    expect(types(load.events)).toEqual(['user_message', 'assistant_message'])
    expect(load.from).toBe('account')
    expect(load.dropped).toBe(0)
  })

  it('2: skips sidechain and meta lines', async () => {
    const content = [user('side', { isSidechain: true }), user('meta', { isMeta: true }), user('real')].join('\n')
    const load = loaded(await readHistory(file(write('a.jsonl', content))))
    expect(load.events).toHaveLength(1)
    expect(load.events[0]).toMatchObject({ type: 'user_message', text: 'real' })
  })

  it('3: keeps the latest 2,000 lines and counts what it dropped', async () => {
    const content = Array.from({ length: 2005 }, (_, i) => user(`m${i}`)).join('\n')
    const load = loaded(await readHistory(file(write('a.jsonl', content))))
    expect(load.dropped).toBe(5)
    expect(load.events).toHaveLength(2000)
    expect(load.events[0]).toMatchObject({ type: 'user_message', text: 'm5' })
    expect(load.events[1999]).toMatchObject({ type: 'user_message', text: 'm2004' })
  })

  it('4: a character cap drops the oldest lines, a single oversized line is kept alone', async () => {
    // Whole lines of exactly 300 characters: three fit under 1,000, the fourth pushes it over.
    const sized = (digit: number): string => {
      const overhead = user('').length
      return user(String(digit).repeat(300 - overhead))
    }
    const lines = Array.from({ length: 10 }, (_, i) => sized(i))
    expect(lines.every((l) => l.length === 300)).toBe(true)
    const load = loaded(await readHistory(file(write('a.jsonl', lines.join('\n'))), { maxChars: 1000 }))
    expect(load.events).toHaveLength(3)
    expect(load.events[2]).toMatchObject({ type: 'user_message', text: '9'.repeat(300 - user('').length) })
    expect(load.dropped).toBe(7)
    const big = loaded(await readHistory(file(write('b.jsonl', user('x'.repeat(5000)))), { maxChars: 1000 }))
    expect(big.events).toHaveLength(1)
  })

  it('5: a tool result over the limit is cut with a note', async () => {
    const big = 'z'.repeat(60_000)
    const load = loaded(await readHistory(file(write('a.jsonl', [user('q'), toolResult(big)].join('\n')))))
    const result = load.events.find((e) => e.type === 'tool_result')
    expect(result?.type === 'tool_result' && result.content.startsWith('z'.repeat(50_000))).toBe(true)
    expect(result?.type === 'tool_result' && result.content).toContain('more characters not shown here')
  })

  it('6: reads a gzipped archive copy', async () => {
    const load = loaded(await readHistory({ path: write('x.jsonl.gz', gzipSync(basic())), gz: true, from: 'archive' }))
    expect(types(load.events)).toEqual(['user_message', 'assistant_message'])
    expect(load.from).toBe('archive')
  })

  it('7: gives up after the deadline', async () => {
    let t = 0
    const now = (): number => (t += 6000)
    const content = Array.from({ length: 5 }, (_, i) => user(`m${i}`)).join('\n')
    const load = await readHistory(file(write('a.jsonl', content)), { now })
    expect(load).toEqual({ kind: 'failed', reason: 'it took longer than 10 seconds' })
  })

  it('8: a truncated last line is skipped', async () => {
    const load = loaded(await readHistory(file(write('a.jsonl', `${user('q1')}\n{"type":"user","mess`))))
    expect(load.events).toHaveLength(1)
  })
})

describe('loadSessionHistory (B1)', () => {
  const subject = { id: ID, projectPath: '/tmp/p', accountId: 'A' }

  function listing(root: string): string[] {
    const out: string[] = []
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name)
        if (e.isDirectory()) walk(p)
        else out.push(`${p}:${statSync(p).size}:${statSync(p).mtimeMs}`)
      }
    }
    walk(root)
    return out.sort()
  }

  function accountDir(): { configDir: string; transcript: string } {
    const configDir = join(dir, 'account', 'claude')
    mkdirSync(join(configDir, 'projects', '-tmp-p'), { recursive: true })
    const transcript = join(configDir, 'projects', '-tmp-p', `${ID}.jsonl`)
    writeFileSync(transcript, basic())
    return { configDir, transcript }
  }

  function archiveRow(): ArchiveFileForHandover {
    mkdirSync(join(dir, 'archive'), { recursive: true })
    const archivePath = join(dir, 'archive', `${ID}.jsonl.gz`)
    writeFileSync(archivePath, gzipSync(basic()))
    return { sourcePath: `/old/home/projects/-tmp-p/${ID}.jsonl`, archivePath, version: 1, compressed: true, copiedAt: '2026-11-05T10:00:00.000Z' }
  }

  it('9: reads the transcript of the live account and changes nothing in its config dir', async () => {
    const { configDir } = accountDir()
    const before = listing(configDir)
    const archiveFiles = vi.fn(() => [])
    const load = loaded(await loadSessionHistory({ subject, account: { configDir }, archiveFiles }))
    expect(load.from).toBe('account')
    expect(types(load.events)).toEqual(['user_message', 'assistant_message'])
    expect(listing(configDir)).toEqual(before)
    expect(archiveFiles).not.toHaveBeenCalled()
  })

  it('10: falls back to the archive copy when the account has no file', async () => {
    const configDir = join(dir, 'empty', 'claude')
    mkdirSync(configDir, { recursive: true })
    const row = archiveRow()
    const load = loaded(await loadSessionHistory({ subject, account: { configDir }, archiveFiles: () => [row] }))
    expect(load.from).toBe('archive')
    expect(types(load.events)).toEqual(['user_message', 'assistant_message'])
  })

  it('11: a deleted account (undefined) goes straight to the archive', async () => {
    const row = archiveRow()
    const load = loaded(await loadSessionHistory({ subject, account: undefined, archiveFiles: () => [row] }))
    expect(load.from).toBe('archive')
  })

  it('12: neither has it is missing; no account id means the archive is not asked', async () => {
    const configDir = join(dir, 'empty', 'claude')
    mkdirSync(configDir, { recursive: true })
    expect(await loadSessionHistory({ subject, account: { configDir }, archiveFiles: () => [] })).toEqual({ kind: 'missing' })
    const archiveFiles = vi.fn(() => [])
    expect(await loadSessionHistory({ subject: { ...subject, accountId: null }, account: undefined, archiveFiles })).toEqual({ kind: 'missing' })
    expect(archiveFiles).not.toHaveBeenCalled()
  })

  it.skipIf(process.platform === 'win32')('13: an unreadable transcript is a failed load that names the error', async () => {
    const { configDir, transcript } = accountDir()
    chmodSync(transcript, 0o000)
    protectedFile = transcript
    const load = await loadSessionHistory({ subject, account: { configDir }, archiveFiles: () => [] })
    expect(load.kind).toBe('failed')
    expect(load.kind === 'failed' && load.reason).toContain('EACCES')
  })
})

describe('historyEvents (B3)', () => {
  const at = '2026-11-06T09:00:00.000Z'
  const events: ChatEvent[] = [
    { type: 'user_message', id: 'u1', text: 'q1', attachments: [], at },
    { type: 'assistant_message', messageId: 'm1', blocks: [{ type: 'text', text: 'a1' }], model: 'fake', at }
  ]
  const notice = (level: 'info' | 'warning', text: string): ChatEvent => ({ type: 'notice', level, text, at })

  it('older lines left out: the notice comes first, with a thousands separator', () => {
    const out = historyEvents({ kind: 'loaded', events, from: 'account', dropped: 1234 }, { continuation: false, at })
    expect(out[0]).toEqual(notice('info', 'Only the latest part of this session is shown: 1,234 older transcript lines are left out. The Archive has the whole conversation.'))
    expect(out.slice(1, 3)).toEqual(events)
    expect(out).toHaveLength(4)
  })

  it('events from the transcript, then the continue note', () => {
    const out = historyEvents({ kind: 'loaded', events, from: 'account', dropped: 0 }, { continuation: false, at })
    expect(out).toEqual([...events, notice('info', 'The messages above are from an earlier run of this session, read from its transcript. Send a message to continue it.')])
  })

  it('names the archive copy when that is where it was read', () => {
    const out = historyEvents({ kind: 'loaded', events, from: 'archive', dropped: 0 }, { continuation: false, at })
    expect(out[2]).toEqual(notice('info', 'The messages above are from an earlier run of this session, read from its archive copy. Send a message to continue it.'))
  })

  it('no events: the plain resume notice', () => {
    expect(historyEvents({ kind: 'loaded', events: [], from: 'account', dropped: 0 }, { continuation: false, at })).toEqual([
      notice('info', 'This session is from an earlier run. Send a message to resume it.')
    ])
  })

  it('a continuation repeats the no-cache note', () => {
    const out = historyEvents({ kind: 'loaded', events, from: 'account', dropped: 0 }, { continuation: true, at })
    expect(out).toEqual([
      ...events,
      notice('info', "Continued from another account: the conversation above was copied here. Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn.")
    ])
  })

  it('missing is a warning', () => {
    expect(historyEvents({ kind: 'missing' }, { continuation: false, at })).toEqual([
      notice('warning', 'This session is from an earlier run, and its transcript is neither in its account nor in the archive, so its earlier messages cannot be shown.')
    ])
  })

  it('failed is a warning with the reason', () => {
    expect(historyEvents({ kind: 'failed', reason: 'boom' }, { continuation: false, at })).toEqual([
      notice('warning', 'This session is from an earlier run; its transcript could not be read (boom), so its earlier messages are not shown here.')
    ])
  })
})
