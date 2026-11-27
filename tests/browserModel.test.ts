import { describe, expect, it } from 'vitest'
import { NO_PAGE_TEXT, TOO_NARROW_TEXT, addressStep, bodyKind, createSurfaceSync, nextDot, submitAddress, surfaceHidden, type AddressModel, type SurfaceSyncDeps } from '../src/renderer/src/browser/browserModel'

// Slice 112b, B7: the pure rules of the Browser tab. The repo has no DOM library, so the DOM is a stub with the one method each rule uses.

describe('nextDot (T39, B7.8)', () => {
  it('activity sets the dot and showing the tab clears it', () => {
    expect(nextDot(false, 'activity')).toBe(true)
    expect(nextDot(true, 'activity')).toBe(true)
    expect(nextDot(true, 'shown')).toBe(false)
    expect(nextDot(false, 'shown')).toBe(false)
  })
})

describe('surfaceHidden (T39, B7.6)', () => {
  const doc = (dialog: boolean): Pick<Document, 'querySelector'> => ({ querySelector: (selector: string) => (dialog && selector === '[role="dialog"]' ? ({} as Element) : null) }) as Pick<Document, 'querySelector'>
  it('is true while a [role="dialog"] is in the document and false without', () => {
    expect(surfaceHidden(doc(true) as Document)).toBe(true)
    expect(surfaceHidden(doc(false) as Document)).toBe(false)
  })
})

describe('bodyKind (B7.2)', () => {
  it('no page: the text and no surface; a page: the surface, with the too-narrow text when main said so', () => {
    expect(bodyKind(false, null)).toBe('no-page')
    expect(bodyKind(false, 'shown')).toBe('no-page')
    expect(bodyKind(true, null)).toBe('surface')
    expect(bodyKind(true, 'shown')).toBe('surface')
    expect(bodyKind(true, 'hidden')).toBe('surface')
    expect(bodyKind(true, 'too-narrow')).toBe('too-narrow')
  })
  it('the words are those of the spec', () => {
    expect(NO_PAGE_TEXT).toBe('No page yet. Type an address above, or ask Claude to open one.')
    expect(TOO_NARROW_TEXT).toBe('The panel is too narrow to show the browser. Widen it, or open the browser in a window.')
  })
})

describe('the address field (T43, B7.3)', () => {
  const start: AddressModel = { draft: null, error: null }
  it('submitAddress: an address that is not http or https is the error text, a bare host gets https', () => {
    expect(submitAddress('ftp://x')).toEqual({ error: 'Only http and https addresses can be opened.' })
    expect(submitAddress('')).toEqual({ error: 'Only http and https addresses can be opened.' })
    expect(submitAddress('example.com')).toEqual({ url: 'https://example.com/' })
    expect(submitAddress('127.0.0.1:8765')).toEqual({ url: 'http://127.0.0.1:8765/' })
  })
  it('typing wins over the page address until Enter or blur, and a keystroke clears the error', () => {
    const typed = addressStep(start, { type: 'type', value: 'ftp://x' })
    expect(typed).toEqual({ model: { draft: 'ftp://x', error: null }, navigate: null })
    const refused = addressStep(typed.model, { type: 'submit', shown: 'https://a.example/' })
    expect(refused).toEqual({ model: { draft: 'ftp://x', error: 'Only http and https addresses can be opened.' }, navigate: null })
    expect(addressStep(refused.model, { type: 'type', value: 'ftp://' }).model.error).toBeNull()
    const ok = addressStep(addressStep(start, { type: 'type', value: 'example.com' }).model, { type: 'submit', shown: '' })
    expect(ok).toEqual({ model: { draft: null, error: null }, navigate: 'https://example.com/' })
    expect(addressStep({ draft: 'half', error: null }, { type: 'blur' }).model.draft).toBeNull()
  })
  it('Enter without typing submits the address that is shown', () => {
    expect(addressStep(start, { type: 'submit', shown: 'https://a.example/x' }).navigate).toBe('https://a.example/x')
  })
})

describe('createSurfaceSync (T41, B7.4)', () => {
  function harness(over: Partial<{ visible: boolean; hidden: boolean; rect: { x: number; y: number; width: number; height: number } | null }> = {}) {
    const state = { visible: true, hidden: false, rect: { x: 1, y: 2, width: 640, height: 400 } as { x: number; y: number; width: number; height: number } | null, ...over }
    const sent: Array<unknown> = []
    const frames: Array<() => void> = []
    const deps: SurfaceSyncDeps = {
      measure: () => state.rect,
      visible: () => state.visible,
      hidden: () => state.hidden,
      send: (rect) => void sent.push(rect),
      frame: (callback) => {
        frames.push(callback)
        return () => void frames.splice(frames.indexOf(callback), 1)
      }
    }
    const flush = (): void => void frames.splice(0).forEach((f) => f())
    return { state, sent, frames, flush, sync: createSurfaceSync(deps) }
  }

  it('sends the rect once per animation frame however many times it is asked, and skips an equal one', () => {
    const { sync, sent, flush, frames } = harness()
    sync.request()
    sync.request()
    sync.request()
    expect(frames).toHaveLength(1)
    flush()
    expect(sent).toEqual([{ x: 1, y: 2, width: 640, height: 400 }])
    sync.request()
    flush()
    expect(sent).toHaveLength(1)
  })

  it('sends null while not visible, and again a rect when it becomes visible', () => {
    const { sync, sent, flush, state } = harness({ visible: false })
    sync.request()
    flush()
    expect(sent).toEqual([null])
    state.visible = true
    sync.request()
    flush()
    expect(sent).toEqual([null, { x: 1, y: 2, width: 640, height: 400 }])
  })

  it('a dialog in the document makes the next call null', () => {
    const { sync, sent, flush, state } = harness()
    sync.request()
    flush()
    state.hidden = true
    sync.request()
    flush()
    expect(sent.at(-1)).toBeNull()
  })

  it('dispose sends null even when the last call was null, and drops a pending frame', () => {
    const { sync, sent, flush, frames } = harness({ visible: false })
    sync.request()
    flush()
    sync.request()
    sync.dispose()
    expect(sent).toEqual([null, null])
    expect(frames).toHaveLength(0)
  })
})
