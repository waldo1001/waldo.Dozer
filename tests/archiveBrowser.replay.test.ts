import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { findArchivedTranscript, linesToEvents, replayEvents } from '../src/main/archive/replay'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { SESSION, assistantLine, sampleTranscript, toolResultLine, toolUse, useDb, userLine, writeLines } from './archiveIndex.helpers'

const kinds = (events: ChatEvent[]): string[] => events.map((e) => e.type)

describe('linesToEvents', () => {
  it('maps user, assistant and tool result lines in order and ignores everything else', () => {
    const events = linesToEvents(sampleTranscript())
    expect(kinds(events)).toEqual(['user_message', 'assistant_message', 'tool_result', 'assistant_message'])
    const [user, first, result, second] = events as [
      Extract<ChatEvent, { type: 'user_message' }>,
      Extract<ChatEvent, { type: 'assistant_message' }>,
      Extract<ChatEvent, { type: 'tool_result' }>,
      Extract<ChatEvent, { type: 'assistant_message' }>
    ]
    expect(user.text).toBe('please fix the zebra parser')
    expect(user.at).toBe('2026-03-01T10:00:00.000Z')
    expect(first.blocks.map((b) => b.type)).toEqual(['thinking', 'text', 'tool_use'])
    expect(first.model).toBe('claude-test-1')
    expect(result.toolUseId).toBe('t1')
    expect(result.content).toBe('contents with the rare word xylophonic inside')
    expect(result.at).toBe('2026-03-01T10:00:09.000Z')
    expect(second.blocks.map((b) => b.type)).toEqual(['tool_use', 'tool_use'])
  })

  it('lets the chat renderer attach a tool result to its tool call', () => {
    const view = reduceEvents(linesToEvents(sampleTranscript()))
    const assistants = view.items.filter((i) => i.kind === 'assistant')
    const tool = assistants.flatMap((a) => (a.kind === 'assistant' ? a.blocks : [])).find((b) => b.type === 'tool' && b.id === 't1')
    expect(tool && tool.type === 'tool' ? tool.result : null).toEqual({ content: 'contents with the rare word xylophonic inside', isError: false })
  })

  it('keeps an error flag and joins text blocks of a tool result', () => {
    const lines = [
      assistantLine([toolUse('Bash', { command: 'false' }, 'b1')], { message: { id: 'm1', role: 'assistant', model: 'x', content: [toolUse('Bash', { command: 'false' }, 'b1')] } }),
      JSON.stringify({
        type: 'user', uuid: 'r1', timestamp: '2026-03-01T10:00:09.000Z', isSidechain: false,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'b1', is_error: true, content: [{ type: 'text', text: 'one' }, { type: 'text', text: 'two' }] }] }
      })
    ]
    const result = linesToEvents(lines).find((e) => e.type === 'tool_result') as Extract<ChatEvent, { type: 'tool_result' }>
    expect(result).toMatchObject({ toolUseId: 'b1', isError: true, content: 'one\ntwo' })
  })

  it('skips sidechain lines, meta lines, bad JSON and a partial last line', () => {
    const events = linesToEvents([
      userLine('visible'),
      userLine('side', { isSidechain: true }),
      userLine('caveat', { isMeta: true }),
      'not json at all',
      '{"type":"user","message":{"role":"user","content":"cut off',
      ''
    ])
    expect(events.map((e) => (e.type === 'user_message' ? e.text : e.type))).toEqual(['visible'])
  })

  it('reads text and image blocks of a user message', () => {
    const line = userLine('', { message: { role: 'user', content: [{ type: 'text', text: 'look at this' }, { type: 'image', source: { type: 'base64', data: 'AAAA' } }] } })
    const [event] = linesToEvents([line]) as [Extract<ChatEvent, { type: 'user_message' }>]
    expect(event.text).toBe('look at this\n[image]')
    expect(event.attachments).toEqual([])
  })

  it('falls back to the line uuid when an assistant message has no id, so two messages stay two', () => {
    const lines = [assistantLine([{ type: 'text', text: 'first' }], { uuid: 'a1' }), assistantLine([{ type: 'text', text: 'second' }], { uuid: 'a2' })]
    const ids = linesToEvents(lines).map((e) => (e.type === 'assistant_message' ? e.messageId : ''))
    expect(ids).toEqual(['a1', 'a2'])
  })

  it('merges the lines of one API message that share an id (one line per block)', () => {
    const body = (block: unknown) => ({ id: 'msg_1', role: 'assistant', model: 'x', content: [block] })
    const lines = [
      assistantLine([], { message: body({ type: 'text', text: 'hello' }) }),
      assistantLine([], { message: body(toolUse('Read', { file_path: '/a' }, 't9')) })
    ]
    const view = reduceEvents(linesToEvents(lines))
    expect(view.items).toHaveLength(1)
    expect(view.items[0]).toMatchObject({ kind: 'assistant', messageId: 'msg_1' })
  })

  it('caps one tool output and says how much was cut; no cap keeps it whole', () => {
    const big = 'y'.repeat(300)
    const lines = [assistantLine([toolUse('Bash', {}, 'c1')]), toolResultLine(big, 'c1')]
    const capped = linesToEvents(lines, { maxToolOutput: 100 }).find((e) => e.type === 'tool_result') as Extract<ChatEvent, { type: 'tool_result' }>
    expect(capped.content.startsWith('y'.repeat(100))).toBe(true)
    expect(capped.content).toContain('200 more characters')
    const whole = linesToEvents(lines, { maxToolOutput: Infinity }).find((e) => e.type === 'tool_result') as Extract<ChatEvent, { type: 'tool_result' }>
    expect(whole.content).toBe(big)
  })

  it('stops at the event cap with a notice', () => {
    const lines = Array.from({ length: 10 }, (_, i) => userLine(`m${i}`, { uuid: `u${i}` }))
    const events = linesToEvents(lines, { maxEvents: 4 })
    expect(events).toHaveLength(5)
    expect(events[4]).toMatchObject({ type: 'notice', level: 'info' })
    expect(events.slice(0, 4).every((e) => e.type === 'user_message')).toBe(true)
  })
})

describe('replayEvents', () => {
  const t = useDb()
  const insertFile = (sourcePath: string, archivePath: string, version: number, sessionId = SESSION, ord = 1): void => {
    t.cdb().db.prepare(
      `INSERT INTO archive_files (session_id, profile_id, source_path, archive_path, version, bytes_copied, source_size, source_mtime, compressed, copied_at)
       VALUES (?, 'p1', ?, ?, ?, 1, 1, '2026-03-01T00:00:00.000Z', 0, '2026-03-01T00:00:00.000Z')`
    ).run(sessionId, sourcePath, archivePath, version)
    t.cdb().db.prepare(
      `INSERT OR REPLACE INTO index_state (source_path, bytes_indexed, indexed_at, session_id, version, scanned_bytes, ord, next_seq)
       VALUES (?, 1, '2026-03-01T00:00:00.000Z', ?, ?, 1, ?, 1)`
    ).run(sourcePath, sessionId, version, ord)
  }

  it('reads the archived transcript of a session', async () => {
    const dir = join(t.dir(), 'a1')
    const archive = join(dir, 'p1', 'projects', 'x', `${SESSION}.jsonl`)
    writeLines(archive, sampleTranscript())
    insertFile('/src/one.jsonl', archive, 1, SESSION, 1)
    expect(await findArchivedTranscript(t.cdb(), SESSION)).toMatchObject({ archivePath: archive, sourcePath: '/src/one.jsonl', version: 1 })
    expect(kinds(await replayEvents(t.cdb(), SESSION))).toEqual(['user_message', 'assistant_message', 'tool_result', 'assistant_message'])
  })

  it('follows the file to its gzip when the plain copy was compressed', async () => {
    const id = '22222222-2222-4222-8222-222222222222'
    const plain = join(t.dir(), 'a2', 'p1', 'projects', 'x', `${id}.jsonl`)
    mkdirSync(join(plain, '..'), { recursive: true })
    writeFileSync(`${plain}.gz`, gzipSync(Buffer.from(sampleTranscript().join('\n') + '\n')))
    insertFile('/src/two.jsonl', plain, 1, id, 2)
    expect(kinds(await replayEvents(t.cdb(), id))).toContain('assistant_message')
  })

  it('replays the newest version of a rewritten source', async () => {
    const id = '33333333-3333-4333-8333-333333333333'
    const v1 = join(t.dir(), 'a3', `${id}.jsonl`)
    const v2 = join(t.dir(), 'a3', `${id}.v2.jsonl`)
    writeLines(v1, [userLine('old text')])
    writeLines(v2, [userLine('new text')])
    insertFile('/src/three.jsonl', v1, 1, id, 3)
    insertFile('/src/three.jsonl', v2, 2, id, 3)
    const [event] = (await replayEvents(t.cdb(), id)) as [Extract<ChatEvent, { type: 'user_message' }>]
    expect(event.text).toBe('new text')
  })

  it('says so when the session or its file is not in the archive', async () => {
    await expect(replayEvents(t.cdb(), 'no-such-session')).rejects.toThrow(/not in the archive/i)
    const id = '44444444-4444-4444-8444-444444444444'
    insertFile('/src/four.jsonl', join(t.dir(), 'a4', 'gone.jsonl'), 1, id, 4)
    await expect(replayEvents(t.cdb(), id)).rejects.toThrow(/archived file/i)
  })
})
