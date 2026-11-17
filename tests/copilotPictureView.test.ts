import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { PictureCard } from '../src/renderer/src/chat/codex/CodexPicture'
import { copilotPictureItem } from '../src/renderer/src/chat/copilot/copilotPicture'
import { pictureItem } from '../src/renderer/src/chat/codex/pictureView'
import { reduceEvents } from '../src/renderer/src/chat/model'

const T = '2026-11-17T10:00:00.000Z'
const ID = 'a'.repeat(64)
const event = (over: Partial<Extract<ChatEvent, { type: 'copilot_picture' }>> = {}): Extract<ChatEvent, { type: 'copilot_picture' }> => ({
  type: 'copilot_picture',
  pictureId: ID,
  bytes: 70,
  width: 16,
  height: 16,
  prompt: 'A small red square',
  at: T,
  ...over
})

describe('copilotPictureItem and the model (slice 85b, B5.1)', () => {
  it('maps the event: itemId is the pictureId and the maker is Copilot', () => {
    expect(copilotPictureItem(event())).toEqual({
      kind: 'picture',
      itemId: ID,
      bytes: 70,
      width: 16,
      height: 16,
      prompt: 'A small red square',
      at: T,
      maker: 'Copilot'
    })
  })
  it('reduceEvents shows a copilot_picture event as one picture item, in order', () => {
    const view = reduceEvents([{ type: 'notice', level: 'info', text: 'before', at: T }, event()])
    expect(view.items.map((i) => i.kind)).toEqual(['notice', 'picture'])
    expect(view.items[1]).toEqual(copilotPictureItem(event()))
  })
  it('a Codex picture item has no maker', () => {
    const codex = pictureItem({ type: 'codex_picture', itemId: 'i', bytes: 1, width: null, height: null, prompt: null, at: T })
    expect('maker' in codex).toBe(false)
  })
})

describe('the card with a Copilot item (static render, B5.2)', () => {
  const noop = (): void => undefined
  const card = (item: Parameters<typeof PictureCard>[0]['item'], replay = false): string =>
    renderToStaticMarkup(
      createElement(PictureCard, { item, state: { kind: 'ready', dataUrl: 'data:image/png;base64,AA==' }, note: null, onOpen: noop, onReveal: noop, onSave: noop, onUse: noop, replay })
    )

  it('no prompt: the alt text is "A picture Copilot made", with the data URL and the three buttons', () => {
    const html = card(copilotPictureItem(event({ prompt: null })))
    expect(html).toContain('alt="A picture Copilot made"')
    expect(html).toContain('src="data:image/png;base64,AA=="')
    expect(html).toContain('16 x 16, 70 B')
    for (const label of ['Reveal in Finder', 'Save as...', 'Use in next message']) expect(html).toContain(label)
  })
  it('a prompt is the alt text and the caption', () => {
    const html = card(copilotPictureItem(event()))
    expect(html).toContain('alt="A small red square"')
    expect(html).toContain('A small red square')
  })
  it('an item without a maker still says "A picture Codex made"', () => {
    const html = card(pictureItem({ type: 'codex_picture', itemId: 'i', bytes: 70, width: 16, height: 16, prompt: null, at: T }))
    expect(html).toContain('alt="A picture Codex made"')
    expect(html).not.toContain('Copilot made')
  })
  it('in a replay there is no "Use in next message"', () => {
    const html = card(copilotPictureItem(event()), true)
    expect(html).not.toContain('Use in next message')
    expect(html).toContain('Reveal in Finder')
  })
})
