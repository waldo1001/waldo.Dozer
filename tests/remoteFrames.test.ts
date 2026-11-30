import { describe, expect, it, vi } from 'vitest'
import { MAX_FRAME_BYTES, type RemoteFrame } from '../src/shared/remote'
import { createFrameDecoder, encodeFrame } from '../src/main/remote/frames'

const frames: RemoteFrame[] = [
  { t: 'hello', protocol: 1, appVersion: '0.2.0', name: 'mini', testCopy: false },
  { t: 'refused', reason: 'versions differ', appVersion: '0.2.0' },
  { t: 'invoke', id: 7, channel: 'sessions:list', args: [1, 'a', { b: null }] },
  { t: 'result', id: 7, ok: true, value: [{ x: 'line\nbreak' }] },
  { t: 'result', id: 8, ok: false, error: 'boom' },
  { t: 'event', event: 'session:summary', payload: { id: 's', text: 'héllo   wörld' } },
  { t: 'ping' },
  { t: 'bye', reason: 'host quit' }
]

describe('frames (122c, B2.4)', () => {
  it('every frame type survives encodeFrame and a decoder fed in two chunks split inside a line', () => {
    const got: RemoteFrame[] = []
    const bad = vi.fn()
    const decoder = createFrameDecoder((f) => got.push(f), bad)
    const wire = Buffer.from(frames.map(encodeFrame).join(''), 'utf8')
    for (const frame of frames) {
      const line = encodeFrame(frame)
      expect(line.endsWith('\n')).toBe(true)
      expect(line.slice(0, -1)).not.toContain('\n')
    }
    const cut = Math.floor(wire.length / 2) + 3
    decoder.push(wire.subarray(0, cut))
    decoder.push(wire.subarray(cut))
    expect(got).toEqual(frames)
    expect(bad).not.toHaveBeenCalled()
  })

  it('a multi-byte character cut between two chunks is read whole', () => {
    const got: RemoteFrame[] = []
    const decoder = createFrameDecoder((f) => got.push(f), () => undefined)
    const wire = Buffer.from(encodeFrame({ t: 'event', event: 'x', payload: 'é€😀' }), 'utf8')
    const cut = wire.indexOf(0xc3) + 1
    decoder.push(wire.subarray(0, cut))
    decoder.push(wire.subarray(cut))
    expect(got).toEqual([{ t: 'event', event: 'x', payload: 'é€😀' }])
  })

  it('a line of MAX_FRAME_BYTES + 1 bytes is frame too large, and nothing is delivered after', () => {
    const got: RemoteFrame[] = []
    const bad = vi.fn()
    const decoder = createFrameDecoder((f) => got.push(f), bad)
    decoder.push(Buffer.alloc(MAX_FRAME_BYTES + 1, 0x61))
    expect(bad).toHaveBeenCalledWith('frame too large')
    decoder.push(Buffer.from(encodeFrame({ t: 'ping' })))
    expect(got).toEqual([])
    expect(bad).toHaveBeenCalledTimes(1)
  })

  it('a frame of exactly MAX_FRAME_BYTES is accepted', () => {
    const got: RemoteFrame[] = []
    const bad = vi.fn()
    const decoder = createFrameDecoder((f) => got.push(f), bad)
    const head = '{"t":"event","event":"x","payload":"'
    const tail = '"}'
    const body = head + 'a'.repeat(MAX_FRAME_BYTES - head.length - tail.length) + tail
    expect(Buffer.byteLength(body)).toBe(MAX_FRAME_BYTES)
    decoder.push(Buffer.from(body + '\n'))
    expect(bad).not.toHaveBeenCalled()
    expect(got).toHaveLength(1)
  })

  it('an unknown t, a broken line and a frame missing a field are bad frame', () => {
    for (const line of ['{"t":"x"}', 'not json', '[]', '{"t":"invoke","id":"1","channel":"a:b","args":[]}', '{"t":"invoke","id":1,"channel":"a:b"}', '{"t":"hello","protocol":1}', '{"t":"bye","reason":"other"}', '{"t":"refused","reason":"nope","appVersion":"1"}']) {
      const got: RemoteFrame[] = []
      const bad = vi.fn()
      createFrameDecoder((f) => got.push(f), bad).push(Buffer.from(line + '\n'))
      expect(bad, line).toHaveBeenCalledWith('bad frame')
      expect(got).toEqual([])
    }
  })
  it('result-part (126a): a valid part is delivered; seq >= total and a non-string data are bad frame', () => {
    const got: RemoteFrame[] = []
    const bad = vi.fn()
    createFrameDecoder((f) => got.push(f), bad).push(Buffer.from(encodeFrame({ t: 'result-part', id: 3, seq: 1, total: 2, data: 'ab\nc' })))
    expect(got).toEqual([{ t: 'result-part', id: 3, seq: 1, total: 2, data: 'ab\nc' }])
    expect(bad).not.toHaveBeenCalled()
    for (const line of ['{"t":"result-part","id":3,"seq":2,"total":2,"data":"x"}', '{"t":"result-part","id":3,"seq":-1,"total":2,"data":"x"}', '{"t":"result-part","id":3,"seq":0,"total":2,"data":5}']) {
      const none: RemoteFrame[] = []
      const b = vi.fn()
      createFrameDecoder((f) => none.push(f), b).push(Buffer.from(line + '\n'))
      expect(b, line).toHaveBeenCalledWith('bad frame')
      expect(none).toEqual([])
    }
  })
})
