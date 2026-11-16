import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { saveExport, toMarkdown, type ExportMeta } from '../src/main/archive/export'
import { toolSummary } from '../src/shared/toolSummary'
import { assistantLine, useDb, userLine, writeLines } from './archiveIndex.helpers'

const meta: ExportMeta = {
  sessionId: 'sess-1',
  profile: 'Test-Alpha',
  project: '/work/demo',
  startedAt: '2026-03-01T10:00:00.000Z',
  endedAt: '2026-03-01T10:05:00.000Z',
  turns: 2
}

const events: ChatEvent[] = [
  { type: 'user_message', id: 'u1', text: 'Fix the parser', attachments: [], at: '2026-03-01T10:00:00.000Z' },
  {
    type: 'assistant_message', messageId: 'm1', model: 'x', at: '2026-03-01T10:00:05.000Z',
    blocks: [
      { type: 'thinking', text: 'hmm' },
      { type: 'text', text: 'Reading the file.' },
      { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/work/demo/a.ts' } }
    ]
  },
  { type: 'tool_result', toolUseId: 't1', content: 'line one\n```\nfenced\n```', isError: false, at: '2026-03-01T10:00:06.000Z' },
  {
    type: 'assistant_message', messageId: 'm2', model: 'x', at: '2026-03-01T10:00:07.000Z',
    blocks: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'false' } }, { type: 'text', text: 'Done.' }]
  },
  { type: 'tool_result', toolUseId: 't2', content: 'exit 1', isError: true, at: '2026-03-01T10:00:08.000Z' },
  { type: 'user_message', id: 'u2', text: 'Thanks', attachments: [], at: '2026-03-01T10:01:00.000Z' },
  { type: 'assistant_message', messageId: 'm3', model: 'x', at: '2026-03-01T10:01:05.000Z', blocks: [{ type: 'text', text: 'You are welcome.' }] }
]

const GOLDEN = `---
session: "sess-1"
profile: "Test-Alpha"
project: "/work/demo"
started: "2026-03-01T10:00:00.000Z"
ended: "2026-03-01T10:05:00.000Z"
turns: 2
---

## You

Fix the parser

## Claude

<details><summary>Thinking</summary>

hmm

</details>

Reading the file.

<details><summary>Read: /work/demo/a.ts</summary>

Input:

\`\`\`json
{
  "file_path": "/work/demo/a.ts"
}
\`\`\`

Result:

\`\`\`\`
line one
\`\`\`
fenced
\`\`\`
\`\`\`\`

</details>

<details><summary>Bash: false (error)</summary>

Input:

\`\`\`json
{
  "command": "false"
}
\`\`\`

Result:

\`\`\`
exit 1
\`\`\`

</details>

Done.

## You

Thanks

## Claude

You are welcome.
`

describe('toMarkdown', () => {
  it('matches the golden output', () => {
    expect(toMarkdown(events, meta)).toBe(GOLDEN)
  })

  it('does not redact: the export is the user\'s own faithful copy', () => {
    const secret = 'ghp_' + 'a'.repeat(36)
    const md = toMarkdown([{ type: 'user_message', id: 'u', text: `token ${secret}`, attachments: [], at: '2026-03-01T10:00:00.000Z' }], meta)
    expect(md).toContain(secret)
  })

  it('quotes front matter values so odd characters cannot break it', () => {
    const md = toMarkdown([], { ...meta, profile: 'Dev: "main"\nline', project: '/p' })
    expect(md.split('\n')[2]).toBe('profile: "Dev: \\"main\\"\\nline"')
  })
})

describe('toolSummary (shared)', () => {
  it('summarizes like the chat does', () => {
    expect(toolSummary('Read', { file_path: '/a' })).toBe('/a')
    expect(toolSummary('mcp__srv__do', {})).toBe('srv: do')
  })
})

describe('saveExport', () => {
  const t = useDb()
  const profiles = { get: (id: string) => (id === 'p1' ? { name: 'Test-Alpha' } : undefined) }

  let seeded = ''
  function seed(): string {
    if (seeded) return seeded
    const id = '55555555-5555-4555-8555-555555555555'
    const file = join(t.dir(), 'save', `${id}.jsonl`)
    writeLines(file, [userLine('hello archive'), assistantLine([{ type: 'text', text: 'hi there' }])])
    t.cdb().db.prepare(
      `INSERT INTO sessions (id, profile_id, project_path, title, origin, attribution, status, started_at, ended_at, turns)
       VALUES (?, 'p1', '/work/demo', 'Demo: a title!', 'import', 'exact', 'idle', '2026-03-01T10:00:00.000Z', '2026-03-01T10:05:00.000Z', 1)`
    ).run(id)
    t.cdb().db.prepare(
      `INSERT INTO archive_files (session_id, profile_id, source_path, archive_path, version, bytes_copied, source_size, source_mtime, compressed, copied_at)
       VALUES (?, 'p1', '/src/x.jsonl', ?, 1, 1, 1, '2026-03-01T00:00:00.000Z', 0, '2026-03-01T00:00:00.000Z')`
    ).run(id, file)
    t.cdb().db.prepare(
      `INSERT INTO index_state (source_path, bytes_indexed, indexed_at, session_id, version, scanned_bytes, ord, next_seq) VALUES ('/src/x.jsonl', 1, 'x', ?, 1, 1, 77, 1)`
    ).run(id)
    seeded = id
    return id
  }

  it('asks where to save with the secrets warning, then writes the faithful Markdown', async () => {
    const id = seed()
    const target = join(t.dir(), 'out.md')
    const asked: string[] = []
    const result = await saveExport(t.cdb(), id, profiles, async () => [], {
      pickPath: async (name, message) => {
        asked.push(name, message)
        return target
      },
      writeFile: async (path, text) => writeFileSync(path, text)
    })
    expect(result).toEqual({ saved: true, path: target })
    expect(asked[0]).toBe('Demo-a-title.md')
    expect(asked[1]).toMatch(/secrets/i)
    const text = readFileSync(target, 'utf8')
    expect(text).toContain('profile: "Test-Alpha"')
    expect(text).toContain('hello archive')
    expect(text).toContain('hi there')
  })

  it('writes nothing when the dialog is cancelled', async () => {
    const id = seed()
    let wrote = false
    const result = await saveExport(t.cdb(), id, profiles, async () => [], {
      pickPath: async () => undefined,
      writeFile: async () => {
        wrote = true
      }
    })
    expect(result).toEqual({ saved: false, path: null })
    expect(wrote).toBe(false)
  })
})
