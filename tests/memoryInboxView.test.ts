import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: {
    operators: {
      inboxAddText: vi.fn(),
      inboxAddFile: vi.fn(),
      inboxRead: vi.fn()
    },
    on: () => () => undefined
  }
}))

import { InboxPart } from '../src/renderer/src/operators/memory/InboxPart'
import { sendDroppedFile } from '../src/renderer/src/operators/memory/model'

// Slice 211b (B7.7): the inbox box and the size check of a dropped file.
describe('InboxPart (B7.7)', () => {
  it('the box placeholder names the operator and Add is a button', () => {
    const out = renderToStaticMarkup(
      createElement(InboxPart, {
        operatorId: 'o1',
        operatorName: 'Tank',
        inbox: [],
        filed: [],
        filedCount: 0
      })
    )
    expect(out).toContain('placeholder="Drop a file here or type something for Tank"')
    expect(out).toContain('>Add<')
  })
})

describe('sendDroppedFile (B7.7)', () => {
  const file = (size: number): { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> } => ({
    name: 'big.bin',
    size,
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(size))
  })

  it('a file over 5 MB yields the 5 MB text and makes no call', async () => {
    const send = vi.fn()
    const error = await sendDroppedFile(file(5 * 1024 * 1024 + 1), send)
    expect(error).toBe('A file can be 5 MB at most.')
    expect(send).not.toHaveBeenCalled()
  })

  it('a small file goes by value, with its name and bytes', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, name: 'big.bin' })
    expect(await sendDroppedFile(file(4), send)).toBeNull()
    expect(send).toHaveBeenCalledTimes(1)
    const arg = send.mock.calls[0]![0] as { name: string; data: Uint8Array }
    expect(arg.name).toBe('big.bin')
    expect(arg.data).toBeInstanceOf(Uint8Array)
    expect(arg.data.length).toBe(4)
  })

  it('the text of a refusal from main comes back', async () => {
    const send = vi.fn().mockResolvedValue({
      ok: false,
      error: 'The inbox is full. Let the operator file what is waiting first.'
    })
    expect(await sendDroppedFile(file(4), send)).toBe('The inbox is full. Let the operator file what is waiting first.')
  })
})
