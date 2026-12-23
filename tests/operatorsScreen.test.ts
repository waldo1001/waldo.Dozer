import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { list: vi.fn(), update: vi.fn(), remove: vi.fn(), startConversation: vi.fn() }, on: () => () => undefined } }))

import { OperatorScreenView, type OperatorScreenViewProps } from '../src/renderer/src/operators/OperatorScreen'
import { operatorProfiles } from '../src/renderer/src/operators/model'
import { makeAccount, makeProfile } from './authFakes'

// Slice 210b (B7): the operator's screen, as static markup of its view.
const op = (over: Partial<Operator> = {}): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'pc',
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null,
  ...over
})
const accounts = [makeAccount({ id: 'a1' }), makeAccount({ id: 'a3', provider: 'codex' })]
const profiles = [makeProfile({ id: 'pc', name: 'Test-Claude', accountId: 'a1' }), makeProfile({ id: 'px', name: 'Test-Codex', accountId: 'a3' })]
const noop = (): void => undefined

function render(operator: Operator | undefined, over: Partial<OperatorScreenViewProps> = {}): string {
  const draft = operator ? { name: operator.name, profileId: operator.profileId, icon: operator.icon ?? '', color: operator.color, instructions: operator.instructions, showFiles: operator.showFiles } : null
  const props: OperatorScreenViewProps = {
    operator,
    draft,
    options: operatorProfiles(profiles, accounts),
    profileMissing: false,
    openCount: 0,
    dirty: false,
    busy: false,
    error: null,
    confirming: false,
    onChange: noop,
    onSave: noop,
    onNewConversation: noop,
    onAskRemove: noop,
    onConfirmRemove: noop,
    onCancelRemove: noop,
    ...over
  }
  return renderToStaticMarkup(createElement(OperatorScreenView, props))
}

describe('OperatorScreenView (B7)', () => {
  it('shows the fields and the note under Instructions', () => {
    const out = render(op())
    for (const label of ['>Name<', '>Profile<', '>Icon<', '>Colour<', '>Instructions<']) expect(out).toContain(label)
    expect(out).toContain('New conversations use these instructions. A conversation that is already open keeps the ones it started with.')
    expect(out).toContain('Show Files and Terminal')
  })

  it('the Folder line reads Files kept by Dozer for a Dozer folder and the path for an existing one', () => {
    expect(render(op())).toContain('Files kept by Dozer')
    const existing = render(op({ homeKind: 'existing', homePath: '/Users/me/work' }))
    expect(existing).toContain('/Users/me/work')
    expect(existing).not.toContain('Files kept by Dozer')
  })

  it('Save is disabled until something changed', () => {
    expect(render(op())).toMatch(/disabled=""[^>]*>Save</)
    expect(render(op(), { dirty: false })).toMatch(/disabled=""[^>]*>Save</)
    expect(render(op(), { dirty: true })).not.toMatch(/disabled=""[^>]*>Save</)
  })

  it('with 2 open conversations Remove is disabled and the text shows; with 1 the singular; with none Remove is enabled', () => {
    const two = render(op(), { openCount: 2 })
    expect(two).toContain('Mark its 2 open conversations Done first.')
    expect(two).toMatch(/disabled=""[^>]*>Remove</)
    expect(render(op(), { openCount: 1 })).toContain('Mark its 1 open conversation Done first.')
    const none = render(op(), { openCount: 0 })
    expect(none).not.toContain('Done first.')
    expect(none).not.toMatch(/disabled=""[^>]*>Remove</)
  })

  it('asking to remove shows the confirmation with Remove and Cancel', () => {
    const out = render(op(), { confirming: true })
    expect(out).toContain('Remove Tank? Its conversations and files are kept and its schedules are paused; you can bring it back in Settings.')
    expect(out).toContain('Cancel')
  })

  it('a deleted profile shows an empty select and Pick a profile.', () => {
    const out = render(op({ profileId: 'gone' }), { profileMissing: true, draft: { name: 'Tank', profileId: '', icon: '', color: null, instructions: '', showFiles: false } })
    expect(out).toContain('Pick a profile.')
    expect(render(op())).not.toContain('Pick a profile.')
  })

  it('an unknown or removed operator shows This operator was removed.', () => {
    expect(render(undefined)).toContain('This operator was removed.')
    expect(render(op({ removedAt: '2026-12-22T00:00:00.000Z' }))).toContain('This operator was removed.')
    expect(render(undefined)).not.toContain('Instructions')
  })

  it('an error shows in form-error; New conversation is a button', () => {
    const out = render(op(), { error: 'Instructions can be 20,000 characters at most.' })
    expect(out).toContain('<p class="form-error">Instructions can be 20,000 characters at most.</p>')
    expect(out).toContain('New conversation')
  })

  it('shows the tabs Settings and Memory, starting on Settings (211b B7.1)', () => {
    const out = render(op())
    expect(out).toContain('>Settings<')
    expect(out).toContain('>Memory<')
    expect(out).toContain('>Instructions<')
    expect(out).not.toContain('Notes: ')
  })

  it('Keep memory is on and disabled for a Dozer folder, with its line (211b B7.2)', () => {
    const out = render(op())
    expect(out).toContain('Keep memory')
    expect(out).toMatch(/<input type="checkbox" (?=[^>]*checked="")(?=[^>]*disabled="")[^>]*><span>Keep memory/)
    expect(out).toContain('Dozer keeps this operator&#x27;s memory.')
  })

  it('Keep memory is free and off for an existing folder, with its line (211b B7.2)', () => {
    const out = render(
      op({
        homeKind: 'existing',
        homePath: '/Users/me/work',
        keepMemory: false
      })
    )
    expect(out).toContain('Memory is kept by Dozer, not in the operator&#x27;s folder.')
    expect(out).toMatch(/<input type="checkbox"(?![^>]*disabled)[^>]*><span>Keep memory/)
    expect(out).not.toMatch(/<input type="checkbox" checked=""[^>]*><span>Keep memory/)
  })

  it('the Memory tab shows the memory of the operator (211b B7.4)', () => {
    const out = render(op(), { tab: 'memory' })
    expect(out).not.toContain('>Instructions<')
    expect(out).toContain('Loading')
  })

  // Slice 212b (B8): the Spaces block under Instructions and the third tab.
  it('shows the tabs Settings, Memory and Schedules in that order (212b B8.2)', () => {
    const out = render(op())
    expect(out.indexOf('>Settings<')).toBeLessThan(out.indexOf('>Memory<'))
    expect(out.indexOf('>Memory<')).toBeLessThan(out.indexOf('>Schedules<'))
  })

  it('the spaces slot shows on the Settings tab after Instructions, and not on the others (212b B8.1)', () => {
    const spaces = createElement('div', { className: 'spaces-slot' }, 'SPACES-BLOCK')
    const out = render(op(), { spaces })
    expect(out).toContain('SPACES-BLOCK')
    expect(out.indexOf('>Instructions<')).toBeLessThan(out.indexOf('SPACES-BLOCK'))
    expect(render(op(), { spaces, tab: 'memory' })).not.toContain('SPACES-BLOCK')
    expect(render(op())).not.toContain('SPACES-BLOCK')
  })

  it('the Schedules tab shows the schedules slot and none of the settings (212b B8.2)', () => {
    const schedules = createElement('div', null, 'SCHEDULES-BODY')
    const out = render(op(), { tab: 'schedules', schedules })
    expect(out).toContain('SCHEDULES-BODY')
    expect(out).not.toContain('>Instructions<')
    expect(out).toMatch(/id="op-tab-schedules"[^>]*aria-selected="true"|aria-selected="true"[^>]*id="op-tab-schedules"/)
  })
})
