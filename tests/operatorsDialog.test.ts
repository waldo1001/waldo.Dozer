import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { create: vi.fn(), startConversation: vi.fn() }, sessions: { pickFolder: vi.fn() }, on: () => () => undefined } }))

import { NewOperatorDialogView, type NewOperatorDialogViewProps } from '../src/renderer/src/operators/NewOperatorDialog'
import { operatorProfiles } from '../src/renderer/src/operators/model'
import { makeAccount, makeProfile } from './authFakes'

// Slice 210b (B6): the New operator dialog, as static markup of its view.
const accounts = [makeAccount({ id: 'a1' }), makeAccount({ id: 'a2', provider: 'local' }), makeAccount({ id: 'a3', provider: 'codex' })]
const profiles = [makeProfile({ id: 'pc', name: 'Test-Claude', accountId: 'a1' }), makeProfile({ id: 'pl', name: 'Test-Local', accountId: 'a2' }), makeProfile({ id: 'px', name: 'Test-Codex', accountId: 'a3' })]
const noop = (): void => undefined

function render(over: Partial<NewOperatorDialogViewProps> = {}, list = profiles): string {
  const options = operatorProfiles(list, accounts)
  const props: NewOperatorDialogViewProps = {
    options,
    values: { name: '', profileId: options[0]?.id ?? '', icon: '', color: null, instructions: '', useExisting: false, folder: '' },
    advancedOpen: false,
    busy: false,
    error: null,
    onChange: noop,
    onBrowse: noop,
    onToggleAdvanced: noop,
    onSubmit: noop,
    onClose: noop,
    ...over
  }
  return renderToStaticMarkup(createElement(NewOperatorDialogView, props))
}

describe('NewOperatorDialogView (B6)', () => {
  it('the title and the five labels come in order', () => {
    const out = render()
    expect(out).toContain('<h2>New operator</h2>')
    const at = ['>Name<', '>Profile<', '>Icon<', '>Colour<', '>Instructions<'].map((label) => out.indexOf(label))
    expect(at.every((i) => i > -1)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('the profile select lists the Claude and the Local model profile and not the Codex one', () => {
    const out = render()
    expect(out).toContain('Test-Claude')
    expect(out).toContain('Test-Local')
    expect(out).not.toContain('Test-Codex')
  })

  it('the colour offers the swatches and As the profile, which is selected by default', () => {
    const out = render()
    expect(out).toContain('As the profile')
    expect(out).toContain('aria-label="Color #d97757"')
    expect(out).toMatch(/aria-pressed="true"[^>]*>As the profile|As the profile<\/button>/)
  })

  it('with no fitting profile Create is disabled and the line shows', () => {
    const out = render({}, [profiles[2]!])
    expect(out).toContain('Operators run on a Claude or Local model profile.')
    expect(out).not.toContain('Pick a profile.')
    // Even with a name typed, only the one line shows.
    const named = render({ values: { name: 'Tank', profileId: '', icon: '', color: null, instructions: '', useExisting: false, folder: '' } }, [profiles[2]!])
    expect(named).toContain('Operators run on a Claude or Local model profile.')
    expect(named).not.toContain('Pick a profile.')
    expect(out).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/)
    expect(render()).not.toContain('Operators run on a Claude or Local model profile.')
  })

  it('Create is disabled while the name is empty and enabled with a name', () => {
    expect(render()).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/)
    const out = render({ values: { name: 'Tank', profileId: 'pc', icon: '', color: null, instructions: '', useExisting: false, folder: '' } })
    expect(out).not.toMatch(/<button[^>]*type="submit"[^>]*disabled/)
  })

  it('Advanced is closed by default and holds the checkbox and its hint when open', () => {
    const closed = render()
    expect(closed).toContain('Advanced')
    expect(closed).not.toContain('Use an existing folder')
    const open = render({ advancedOpen: true })
    expect(open).toContain('Use an existing folder')
    expect(open).toContain("Leave this off and Dozer keeps the operator&#x27;s files itself.")
    expect(open).not.toContain('Browse')
  })

  it('ticking the box shows the path line with Browse; an empty or relative path keeps Create disabled', () => {
    const base = { name: 'Tank', profileId: 'pc', icon: '', color: null, instructions: '', useExisting: true }
    const empty = render({ advancedOpen: true, values: { ...base, folder: '' } })
    expect(empty).toContain('Browse…')
    expect(empty).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/)
    const relative = render({ advancedOpen: true, values: { ...base, folder: 'work' } })
    expect(relative).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/)
    const absolute = render({ advancedOpen: true, values: { ...base, folder: '/Users/me/work' } })
    expect(absolute).not.toMatch(/<button[^>]*type="submit"[^>]*disabled/)
  })

  it('a name over 40 code points or instructions over 20,000 characters keep Create disabled and show why', () => {
    const base = { profileId: 'pc', icon: '', color: null, useExisting: false, folder: '' }
    const longName = render({ values: { ...base, name: 'x'.repeat(41), instructions: '' } })
    expect(longName).toContain('Names can be 40 characters at most.')
    expect(longName).toMatch(/<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/)
    const emoji = render({ values: { ...base, name: '😀'.repeat(40), instructions: '' } })
    expect(emoji).not.toContain('Names can be 40 characters at most.')
    const longText = render({ values: { ...base, name: 'Tank', instructions: 'y'.repeat(20_001) } })
    expect(longText).toContain('Instructions can be 20,000 characters at most.')
  })

  it('an error shows in form-error and the title has Cancel', () => {
    const out = render({ error: 'Another operator is already called tank.' })
    expect(out).toContain('<p class="form-error">Another operator is already called tank.</p>')
    expect(out).toContain('Cancel')
  })
})
