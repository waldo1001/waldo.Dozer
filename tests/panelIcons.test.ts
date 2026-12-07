import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PreviewHead, type PreviewHeadProps } from '../src/renderer/src/panel/files/PreviewHead'

const base: PreviewHeadProps = {
  pathText: 'src/a.md',
  pathTitle: '/p/src/a.md',
  outside: false,
  actions: true,
  openable: true,
  openRefusedReason: null,
  markdown: true,
  showSource: false,
  onBack: () => {},
  onOpen: () => {},
  onReveal: () => {},
  onToggleSource: () => {},
  editing: false,
  editReason: null,
  dirty: false,
  canSave: false,
  onEdit: () => {},
  onSave: () => {},
  onCancel: () => {}
}
const head = (over: Partial<PreviewHeadProps> = {}): string => renderToStaticMarkup(createElement(PreviewHead, { ...base, ...over }))
const read = (p: string): string => readFileSync(p, 'utf8')

describe('PreviewHead (slice 93b B5)', () => {
  it('renders one fp-head line with Back, Open, Show in Finder, Edit, Show source in order, no words', () => {
    const out = head()
    expect(out).toContain('class="fp-head"')
    expect(out).not.toContain('fp-actions')
    const labels = ['aria-label="Back"', 'aria-label="Open"', 'aria-label="Show in Finder"', 'aria-label="Edit"', 'aria-label="Show source"']
    const at = labels.map((l) => out.indexOf(l))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const w of ['>Back<', '>Open<', '>Reveal<', '>Source<']) expect(out).not.toContain(w)
    expect(out).toContain('<svg')
  })
  it('showSource flips the label and pressed state; non-markdown has no Source button', () => {
    const on = head({ showSource: true })
    expect(on).toContain('aria-label="Show preview"')
    expect(on).toContain('aria-pressed="true"')
    expect(head({ markdown: false })).not.toContain('Show source')
  })
  it('an unopenable file disables Open with the reason; no actions renders only Back and the path', () => {
    const out = head({ openable: false, openRefusedReason: 'Too large' })
    expect(out).toMatch(/<button[^>]*aria-label="Open"[^>]*>/)
    const openBtn = /<button[^>]*aria-label="Open"[^>]*>/.exec(out)?.[0] ?? ''
    expect(openBtn).toContain('disabled=""')
    expect(openBtn).toContain('title="Too large"')
    const bare = head({ actions: false })
    expect(bare).toContain('aria-label="Back"')
    expect(bare).toContain('src/a.md')
    expect(bare).not.toContain('aria-label="Open"')
    expect(bare).not.toContain('Show in Finder')
  })
})

const button = (out: string, label: string): string => new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(out)?.[0] ?? ''

describe('PreviewHead edit (slice 153b)', () => {
  it('the pencil titles itself Edit this file when editable', () => {
    const b = button(head(), 'Edit')
    expect(b).toContain('title="Edit this file"')
    expect(b).not.toContain('disabled')
  })
  it('the pencil is disabled with the reason as its title', () => {
    const reason = 'This file is larger than 1 MB, so it cannot be edited here.'
    const b = button(head({ editReason: reason }), 'Edit')
    expect(b).toContain('disabled=""')
    expect(b).toContain(`title="${reason}"`)
  })
  it('the pencil is disabled with offTitle while a host shows', () => {
    const b = button(head({ offTitle: 'Not available on Mac mini.' }), 'Edit')
    expect(b).toContain('disabled=""')
    expect(b).toContain('title="Not available on Mac mini."')
  })
  it('no actions: no pencil', () => {
    expect(head({ actions: false })).not.toContain('aria-label="Edit"')
  })
  it('editing shows Save and Cancel and none of the icon buttons', () => {
    const out = head({ editing: true })
    expect(out).toContain('>Save<')
    expect(out).toContain('>Cancel<')
    for (const l of ['Open', 'Show in Finder', 'Edit', 'Show source']) expect(out).not.toContain(`aria-label="${l}"`)
    expect(out).toContain('aria-label="Back"')
  })
  it('Save is disabled unless canSave', () => {
    const save = (out: string): string => /<button[^>]*>Save<\/button>/.exec(out)?.[0] ?? ''
    expect(save(head({ editing: true, canSave: false }))).toContain('disabled=""')
    expect(save(head({ editing: true, canSave: true }))).not.toContain('disabled')
  })
  it('the unsaved tag shows only while dirty', () => {
    expect(head({ editing: true, dirty: true })).toContain('>unsaved<')
    expect(head({ editing: true, dirty: false })).not.toContain('unsaved')
  })
})

describe('FilesTab and DiffApp sources (slice 93b)', () => {
  it('FilesTab uses PreviewHead, reveal and refresh icons, no word buttons', () => {
    const src = read('src/renderer/src/panel/files/FilesTab.tsx')
    expect(src).toContain('<PreviewHead')
    expect(src).toContain('name="reveal"')
    expect(src).toContain('name="refresh"')
    expect(src).not.toMatch(/>\s*Reveal\s*</)
    expect(src).not.toMatch(/>\s*Refresh\s*</)
    expect(src).not.toContain('fp-actions')
  })
  it('DiffApp Refresh is an icon button', () => {
    const src = read('src/renderer/src/diff/DiffApp.tsx')
    expect(src).toContain('className="df-refresh"')
    expect(src).toContain('<UiIcon name="refresh"')
    expect(src).not.toMatch(/>\s*Refresh\s*</)
  })
})
