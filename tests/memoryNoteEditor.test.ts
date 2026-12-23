import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({
  api: { operators: {}, on: () => () => undefined }
}))

import { NoteEditorView, type NoteEditorViewProps } from '../src/renderer/src/operators/memory/NoteEditor'

// Slice 211b (B7.5, P15): the note editor as static markup.
const noop = (): void => undefined
function render(over: Partial<NoteEditorViewProps> = {}): string {
  const props: NoteEditorViewProps = {
    draft: 'Acme pays late.',
    saving: false,
    conflict: false,
    error: null,
    onChange: noop,
    onSave: noop,
    onCancel: noop,
    onReload: noop,
    onOverwrite: noop,
    ...over
  }
  return renderToStaticMarkup(createElement(NoteEditorView, props))
}

describe('NoteEditorView (B7.5)', () => {
  it('shows the text, Save and Cancel, and no bar', () => {
    const out = render()
    expect(out).toContain('Acme pays late.')
    expect(out).toContain('>Save<')
    expect(out).toContain('>Cancel<')
    expect(out).not.toContain('This note changed on disk.')
    expect(out).not.toContain('form-error')
  })

  it('the changed state shows the bar with Reload and Overwrite', () => {
    const out = render({ conflict: true })
    expect(out).toContain('This note changed on disk.')
    expect(out).toContain('>Reload<')
    expect(out).toContain('>Overwrite<')
  })

  it('an error shows in form-error', () => {
    expect(render({ error: 'A note can be 20,000 characters at most.' })).toContain('<p class="form-error">A note can be 20,000 characters at most.</p>')
  })

  it('disables the buttons while saving', () => {
    expect(render({ saving: true })).toMatch(/disabled=""[^>]*>Save</)
  })
})
