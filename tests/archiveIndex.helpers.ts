import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'

/** Every value here is synthetic. No real transcript text or token is used in tests. */

export function useDb(): { cdb: () => ClaunesDb; dir: () => string } {
  let dir = ''
  let cdb: ClaunesDb | undefined
  let previous: string | undefined
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'claunes-index-test-'))
    previous = process.env['CLAUNES_HOME']
    process.env['CLAUNES_HOME'] = join(dir, 'home')
    cdb = openDatabase(join(dir, 'test.db'))
  })
  afterAll(() => {
    cdb?.close()
    if (previous === undefined) delete process.env['CLAUNES_HOME']
    else process.env['CLAUNES_HOME'] = previous
    rmSync(dir, { recursive: true, force: true })
  })
  return { cdb: () => cdb!, dir: () => dir }
}

export const SESSION = '11111111-2222-4333-8444-555555555555'

export function userLine(text: string, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'user', uuid: 'u', sessionId: SESSION, timestamp: '2026-03-01T10:00:00.000Z', cwd: '/work/demo', isSidechain: false,
    message: { role: 'user', content: text }, ...over
  })
}

export function assistantLine(blocks: unknown[], over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant', uuid: 'a', sessionId: SESSION, timestamp: '2026-03-01T10:00:05.000Z', cwd: '/work/demo', isSidechain: false,
    message: { role: 'assistant', model: 'claude-test-1', content: blocks }, ...over
  })
}

export function toolUse(name: string, input: Record<string, unknown>, id = 't1'): unknown {
  return { type: 'tool_use', id, name, input }
}

export function toolResultLine(text: string | unknown[], id = 't1', over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'user', uuid: 'r', sessionId: SESSION, timestamp: '2026-03-01T10:00:09.000Z', cwd: '/work/demo', isSidechain: false,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] }, ...over
  })
}

export function writeLines(path: string, lines: string[], opts: { gzip?: boolean; trailingNewline?: boolean } = {}): void {
  mkdirSync(join(path, '..'), { recursive: true })
  const text = lines.join('\n') + (opts.trailingNewline === false ? '' : '\n')
  writeFileSync(path, opts.gzip ? gzipSync(Buffer.from(text)) : text)
}

/** A small but complete transcript: title, prompt, assistant with tool_use, tool result, unknown line types. */
export function sampleTranscript(): string[] {
  return [
    JSON.stringify({ type: 'queue-operation', operation: 'enqueue', sessionId: SESSION }),
    userLine('please fix the zebra parser'),
    assistantLine([
      { type: 'thinking', thinking: 'private musings about quokkas' },
      { type: 'text', text: 'I will read the file first.' },
      toolUse('Read', { file_path: '/work/demo/src/zebra.ts' }, 't1')
    ]),
    toolResultLine('contents with the rare word xylophonic inside', 't1', { toolUseResult: { stdout: 'contents with the rare word xylophonic inside' } }),
    assistantLine([toolUse('Edit', { file_path: '/work/demo/src/zebra.ts', old_string: 'a', new_string: 'b' }, 't2'), toolUse('Read', { file_path: '/work/demo/README.md' }, 't3')]),
    JSON.stringify({ type: 'custom-title', customTitle: 'Zebra fix', sessionId: SESSION }),
    JSON.stringify({ type: 'attachment', attachment: { type: 'file', content: 'ignored' }, sessionId: SESSION }),
    JSON.stringify({ type: 'something-from-the-future', payload: 1 })
  ]
}
