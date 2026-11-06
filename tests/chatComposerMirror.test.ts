import { createElement, createRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { COMPOSER_PLAIN_ABOVE } from '../src/renderer/src/chat/backticks'
import { Composer } from '../src/renderer/src/chat/Composer'
import { ComposerMirror } from '../src/renderer/src/chat/ComposerMirror'
import { draftStore } from '../src/renderer/src/chat/drafts'
import type { AttachmentsApi } from '../src/renderer/src/chat/useAttachments'

const ZWSP = '​'
const noop = (): void => undefined

function mirror(text: string): string {
  return renderToStaticMarkup(createElement(ComposerMirror, { text, areaRef: createRef<HTMLTextAreaElement>() }))
}

/** The `cm-line` divs of the markup: their class attribute and their inner HTML. */
function lines(html: string): { cls: string; inner: string }[] {
  return [...html.matchAll(/<div class="(cm-line[^"]*)">(.*?)<\/div>/g)].map((m) => ({ cls: m[1]!, inner: m[2]! }))
}
const plain = (inner: string): string => inner.replace(/<[^>]*>/g, '').split(ZWSP).join('')

describe('ComposerMirror (slice 43b)', () => {
  it('T29 the text content equals the input, line by line', () => {
    const input = 'a `b` c\n\n```ts\nx\n```\ny'
    const out = lines(mirror(input))
    expect(out.map((l) => plain(l.inner)).join('\n')).toBe(input)
  })

  it('T30 inline code renders a cm-code with two cm-mark', () => {
    const out = mirror('a `b`')
    expect(out).toContain('class="cm-code"')
    expect(out.match(/class="cm-mark"/g)).toHaveLength(2)
  })

  it('T31 a closed block has cm-open, cm-body, cm-close and cm-last on the third', () => {
    const out = lines(mirror('```\nx\n```'))
    expect(out).toHaveLength(3)
    expect(out[0]!.cls).toContain('cm-open')
    expect(out[1]!.cls).toContain('cm-body')
    expect(out[2]!.cls).toContain('cm-close')
    expect(out.map((l) => l.cls.includes('cm-last'))).toEqual([false, false, true])
  })

  it('T32 an open block has cm-last on the second line', () => {
    const out = lines(mirror('```\nx'))
    expect(out.map((l) => l.cls.includes('cm-last'))).toEqual([false, true])
  })

  it('T33 an empty line holds a zero-width space, and a trailing newline gives a second line', () => {
    const out = lines(mirror('a\n\nb'))
    expect(out).toHaveLength(3)
    expect(out[1]!.inner).toBe(ZWSP)
    expect(lines(mirror('a\n'))).toHaveLength(2)
  })

  it('T34 above 100000 characters the mirror is plain; at exactly 100000 it is not', () => {
    const pair = '`a`'
    const over = pair + 'x'.repeat(COMPOSER_PLAIN_ABOVE + 1 - pair.length)
    const at = pair + 'x'.repeat(COMPOSER_PLAIN_ABOVE - pair.length)
    expect(over.length).toBe(COMPOSER_PLAIN_ABOVE + 1)
    expect(at.length).toBe(COMPOSER_PLAIN_ABOVE)
    const big = mirror(over)
    expect(big).not.toContain('cm-code')
    expect(lines(big)).toHaveLength(1)
    expect(mirror(at)).toContain('cm-code')
  })

  it('T35 the mirror is aria-hidden', () => {
    expect(mirror('a')).toContain('aria-hidden="true"')
  })
})

describe('Composer wraps the textarea in the field (slice 43b)', () => {
  it('T36 a draft of `a` renders composer-field, the mirror and the textarea with the text', () => {
    const key = 'composer-mirror-test-1'
    draftStore.setText(key, '`a`')
    const attachments: AttachmentsApi = { items: [], delivery: [], notes: [], error: null, addFiles: async () => undefined, pick: async () => undefined, remove: noop, clear: noop }
    const out = renderToStaticMarkup(createElement(Composer, { draftKey: key, status: 'idle', waitingKind: null, attachments, onSend: noop, onStop: noop }))
    expect(out).toContain('class="composer-field"')
    expect(out).toContain('class="composer-mirror"')
    expect(out).toContain('aria-label="Message"')
    expect(out).toContain('>`a`</textarea>')
  })
})
