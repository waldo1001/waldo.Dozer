import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHarness, flush } from './fakes/sessionsHarness'

let dir = ''
const at = (name: string): string => join(dir, name)
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-sess-attach-'))
  writeFileSync(at('notes.md'), '# hi')
  writeFileSync(at('a.zip'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const files = () => [
  { path: at('notes.md'), name: 'notes.md', kind: 'text' as const },
  { path: at('a.zip'), name: 'a.zip', kind: 'other' as const }
]

describe('attachments in the session manager (decision 79)', () => {
  it('the first send of an empty session with attachments starts the run with the blocks (decision 76)', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a' })
    await h.manager.send(s.id, 'Look at these', files())
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.sessionId).toBe(s.id)
    expect(h.runs[0]!.sentPrompts[0]!.message.content).toEqual([
      { type: 'text', text: `Look at these\n\nAttached file: ${at('a.zip')}` },
      { type: 'text', text: 'File: notes.md\n\n# hi' }
    ])
    const event = h.manager.events(s.id).find((e) => e.type === 'user_message')
    expect(event).toMatchObject({
      type: 'user_message',
      text: 'Look at these',
      attachments: [],
      files: [
        { name: 'notes.md', kind: 'text', delivery: 'inline' },
        { name: 'a.zip', kind: 'other', delivery: 'path' }
      ]
    })
    const now = h.manager.list().find((x) => x.id === s.id)!
    expect(now.title).toBe('Look at these')
    expect(now.started).not.toBe(false)
  })

  it('a skipped file becomes a warning notice and the message still goes', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a' })
    await h.manager.send(s.id, 'x', [{ path: at('gone.txt'), name: 'gone.txt', kind: 'text' }, ...files()])
    await flush()
    const events = h.manager.events(s.id)
    expect(events.some((e) => e.type === 'notice' && e.level === 'warning' && e.text.includes('gone.txt was not found.'))).toBe(true)
    expect(h.runs[0]!.sentPrompts).toHaveLength(1)
  })

  it('start with a first message and attachments builds the same way', async () => {
    const h = createHarness()
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a', firstMessage: 'go', attachments: files() })
    await flush()
    expect((h.runs[0]!.sentPrompts[0]!.message.content as Array<{ type: string }>).map((b) => b.type)).toEqual(['text', 'text'])
  })

  it('old string attachments still travel as before', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/a' })
    await h.manager.send(s.id, 'look', ['data:image/png;base64,AAAA'])
    await flush()
    expect(h.manager.events(s.id).find((e) => e.type === 'user_message')).toMatchObject({ attachments: ['data:image/png;base64,AAAA'] })
  })
})

describe('the fake SDK describes what it received (smoke aid)', () => {
  it('lists block types and sizes only, never content', async () => {
    const { describeBlocks } = await import('../src/main/sessions/devFakeSdk')
    const message = {
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: 'secret words' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAAAAAA' } },
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AAAA' } }
        ]
      },
      parent_tool_use_id: null,
      session_id: 's'
    } as never
    const described = describeBlocks(message)
    expect(described).toEqual(['text 12 chars', 'image 6 bytes', 'document 3 bytes'])
    expect(JSON.stringify(described)).not.toContain('secret')
  })
})
