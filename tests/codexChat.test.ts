import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { codexHarness, until } from './fakes/codexHarness'

// Slice 68b, P13: a plain chat on a Codex account, read-only and without approvals, in the shared chat folder; attachments of B7.3 through the manager.
let dir: string
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-codex-chat-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const chatHarness = () => codexHarness({ extra: { chatFolder: () => '/tmp/claunes-test/chats' } })
const attach = (name: string, content: Buffer | string): { name: string; kind: 'other'; path: string } => {
  const path = join(dir, name)
  writeFileSync(path, content)
  return { name, kind: 'other', path }
}

describe('a chat on a Codex account', () => {
  it('startChat then send calls thread/start with the chat folder, a read-only sandbox and approvals never', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'x1' })
    expect(h.fakes).toHaveLength(0)
    await h.manager.send(chat.id, 'hello')
    await until(() => h.current(chat.id).status === 'idle', 'the end of the turn')
    expect(h.fakes[0]!.threads.threadStarts[0]).toMatchObject({ cwd: '/tmp/claunes-test/chats', sandbox: 'read-only', approvalPolicy: 'never' })
    expect(h.fakes[0]!.threads.turnStarts[0]).toMatchObject({ approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly', networkAccess: false }, collaborationMode: { mode: 'default' } })
    expect(h.sessionEvents(chat.id)).toContainEqual(expect.objectContaining({ type: 'assistant_message', blocks: [{ type: 'text', text: 'Fake Codex reply to: hello' }] }))
    expect(h.current(chat.id).codexMode).toBeUndefined()
  })

  it('setCodexMode on a chat throws; setEffort works and the next turn carries it', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'x1' })
    await expect(h.manager.setCodexMode(chat.id, 'plan')).rejects.toThrow('A chat always runs read-only.')
    await h.manager.setEffort(chat.id, 'high')
    await h.manager.send(chat.id, 'think')
    await until(() => h.current(chat.id).status === 'idle', 'the turn')
    expect(h.fakes[0]!.threads.turnStarts[0]).toMatchObject({ effort: 'high' })
  })

  it('a chat starts with the model and effort of the request', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'x1', firstMessage: 'hi', model: 'fake-codex-small', effort: 'low' })
    await until(() => h.fakes[0]?.threads.turnStarts.length === 1, 'the turn')
    expect(h.fakes[0]!.threads.threadStarts[0]).toMatchObject({ model: 'fake-codex-small' })
    expect(h.fakes[0]!.threads.turnStarts[0]).toMatchObject({ model: 'fake-codex-small', effort: 'low' })
    expect(chat).toMatchObject({ model: 'fake-codex-small', effort: 'low' })
  })

  it('attaching a .pdf is refused before anything is sent, and the chat stays idle', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'x1' })
    await expect(h.manager.send(chat.id, 'see', [attach('paper.pdf', '%PDF-1.4 x')])).rejects.toThrow('A Codex chat takes images and text files only.')
    expect(h.fakes).toHaveLength(0)
    expect(h.current(chat.id).status).toBe('idle')
    expect(h.sessionEvents(chat.id).some((e) => e.type === 'user_message')).toBe(false)
    await expect(h.manager.startChat({ accountId: 'x1', firstMessage: 'see', attachments: [attach('p2.pdf', '%PDF-1.4 x')] })).rejects.toThrow('A Codex chat takes images and text files only.')
  })

  it('a picture and a text file go into the turn input and show as chips on the message', async () => {
    const h = chatHarness()
    const chat = await h.manager.startChat({ accountId: 'x1' })
    const png = attach('shot.png', PNG)
    const note = attach('note.txt', 'remember')
    await h.manager.send(chat.id, 'look', [png, note])
    await until(() => h.current(chat.id).status === 'idle', 'the turn')
    expect(h.fakes[0]!.threads.turnStarts[0]!['input']).toEqual([
      { type: 'text', text: 'look\n\n--- note.txt ---\nremember', text_elements: [] },
      { type: 'localImage', path: png.path }
    ])
    const message = h.sessionEvents(chat.id).find((e) => e.type === 'user_message')
    expect(message).toMatchObject({ text: 'look', files: [{ name: 'shot.png', kind: 'image', delivery: 'inline' }, { name: 'note.txt', kind: 'text', delivery: 'inline' }] })
  })
})

describe('attachments in a Codex session', () => {
  it('a .pdf goes as an Attached file line, with the first message and with a later one', async () => {
    const h = codexHarness()
    const pdf = attach('paper.pdf', '%PDF-1.4 x')
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'first', attachments: [pdf] })
    await until(() => h.current(s.id).status === 'idle', 'the first turn')
    expect(h.fakes[0]!.threads.turnStarts[0]!['input']).toEqual([{ type: 'text', text: `first\n\nAttached file: ${pdf.path}`, text_elements: [] }])
    await h.manager.send(s.id, 'second', [pdf])
    await until(() => h.fakes[0]!.threads.turnStarts.length === 2 && h.current(s.id).status === 'idle', 'the second turn')
    expect(h.fakes[0]!.threads.turnStarts[1]!['input']).toEqual([{ type: 'text', text: `second\n\nAttached file: ${pdf.path}`, text_elements: [] }])
    expect(h.sessionEvents(s.id).filter((e) => e.type === 'user_message')[0]).toMatchObject({ files: [{ name: 'paper.pdf', kind: 'pdf', delivery: 'path' }] })
  })

  it('a missing file fails the send and nothing starts', async () => {
    const h = codexHarness()
    await expect(h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'x', attachments: [{ name: 'gone.txt', kind: 'text', path: join(dir, 'gone.txt') }] })).rejects.toThrow('gone.txt was not found.')
    expect(h.fakes).toHaveLength(0)
    expect(h.manager.list()).toHaveLength(0)
  })
})
