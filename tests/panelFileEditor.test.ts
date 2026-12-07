import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FileEditor } from '../src/renderer/src/panel/files/FileEditor'

const props = { value: 'a\nb\nc', scrollTop: 0, disabled: false, onChange: () => {}, onScroll: () => {}, onSave: () => {}, onCancel: () => {} }
const render = (over: Partial<typeof props> = {}): string => renderToStaticMarkup(createElement(FileEditor, { ...props, ...over }))

describe('FileEditor (slice 153b)', () => {
  it('renders a gutter with 1, 2, 3 and a textarea with the text', () => {
    const out = render()
    const gutter = /<div[^>]*class="fe-gutter"[^>]*>([\s\S]*?)<\/div>/.exec(out)?.[1] ?? ''
    expect(gutter.split('\n')).toEqual(['1', '2', '3'])
    const area = /<textarea[^>]*>/.exec(out)?.[0] ?? ''
    expect(area).toContain('wrap="off"')
    expect(area.toLowerCase()).toContain('spellcheck="false"')
    expect(area).toContain('aria-label="File text"')
    expect(out).toMatch(/<textarea[^>]*>a\nb\nc<\/textarea>/)
    expect(area).not.toContain('disabled')
  })
  it('disables the textarea with disabled: true', () => {
    expect(/<textarea[^>]*>/.exec(render({ disabled: true }))?.[0]).toContain('disabled=""')
  })
  it('has .fp-editor, .fe-gutter and .fe-text rules in panel.css; .fe-text keeps white-space: pre and tab-size: 4', () => {
    const css = readFileSync('src/renderer/src/panel/panel.css', 'utf8')
    expect(css).toMatch(/\.fp-editor\s*\{/)
    expect(css).toMatch(/\.fe-gutter\s*\{/)
    const rule = /\.fe-text\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toContain('white-space: pre')
    expect(rule).toContain('tab-size: 4')
  })
})
