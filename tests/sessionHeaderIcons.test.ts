import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DoneIconButton, HandoverIconButton } from '../src/renderer/src/overview/HeaderIconButtons'

const render = (el: React.JSX.Element): string => renderToStaticMarkup(el)

describe('header icon buttons (slice 156b)', () => {
  it('HandoverIconButton enabled: icon, tooltip = aria-label, no words', () => {
    const out = render(createElement(HandoverIconButton, { enabled: true, reason: 'x', onClick: () => {} }))
    expect(out).toContain('class="ov-button ov-icon-button"')
    expect(out).toContain('aria-label="Continue on another account"')
    expect(out).toContain('title="Continue on another account"')
    expect(out).toContain('class="ui-icon"')
    expect(out).not.toMatch(/>[^<]*Continue/)
    expect(out).not.toContain('disabled')
  })
  it('HandoverIconButton disabled shows its reason', () => {
    const out = render(createElement(HandoverIconButton, { enabled: false, reason: 'Stop the session first', onClick: () => {} }))
    expect(out).toContain('disabled')
    expect(out).toContain('aria-label="Stop the session first"')
  })
  it('DoneIconButton when it can be marked done', () => {
    const out = render(createElement(DoneIconButton, { canDone: true, offline: null, onClick: () => {} }))
    expect(out).toContain('aria-label="Mark done (it stays in the archive)"')
    expect(out).toContain('title="Mark done (it stays in the archive)"')
    expect(out).toContain('class="ui-icon"')
    expect(out).not.toContain('disabled')
    expect(out).not.toMatch(/>[^<]*Done/)
  })
  it('DoneIconButton while working is disabled with the reason', () => {
    const out = render(createElement(DoneIconButton, { canDone: false, offline: null, onClick: () => {} }))
    expect(out).toContain('disabled')
    expect(out).toContain('aria-label="Only a session that is not working can be marked done"')
  })
  it('DoneIconButton offline is disabled with the offline text', () => {
    const out = render(createElement(DoneIconButton, { canDone: true, offline: 'Offline: remote host', onClick: () => {} }))
    expect(out).toContain('disabled')
    expect(out).toContain('aria-label="Offline: remote host"')
  })
  it('SessionView keeps the banner words once and uses the icon buttons', () => {
    const src = readFileSync('src/renderer/src/overview/SessionView.tsx', 'utf8')
    expect(src.split('Continue on another account…').length - 1).toBe(1)
    expect(src).toContain('<HandoverIconButton')
    expect(src).toContain('<DoneIconButton')
  })
})
