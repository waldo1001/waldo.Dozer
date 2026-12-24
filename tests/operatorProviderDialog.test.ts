import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Operator } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { operators: { create: vi.fn(), update: vi.fn(), list: vi.fn(), remove: vi.fn(), startConversation: vi.fn() }, sessions: { pickFolder: vi.fn() }, on: () => () => undefined } }))

import { NewOperatorDialogView, type NewOperatorDialogViewProps } from '../src/renderer/src/operators/NewOperatorDialog'
import { OperatorScreenView, type OperatorScreenViewProps } from '../src/renderer/src/operators/OperatorScreen'
import { operatorProfiles } from '../src/renderer/src/operators/model'
import { makeAccount, makeProfile } from './authFakes'

// Slice 214b (B1.2, B6): an operator runs on any profile; the select lists them all with their provider tags, and the screen notes Codex.
const accounts = [
  makeAccount({ id: 'a1' }),
  makeAccount({ id: 'a2', provider: 'local' }),
  makeAccount({ id: 'a3', provider: 'codex' }),
  makeAccount({ id: 'a4', provider: 'copilot' }),
  makeAccount({ id: 'a9', deletedAt: '2026-12-01T00:00:00.000Z' })
]
const profiles = [
  makeProfile({ id: 'pc', name: 'Test-Claude', accountId: 'a1' }),
  makeProfile({ id: 'pl', name: 'Test-Local', accountId: 'a2' }),
  makeProfile({ id: 'px', name: 'Test-Codex', accountId: 'a3' }),
  makeProfile({ id: 'pk', name: 'Test-Copilot', accountId: 'a4' }),
  makeProfile({ id: 'pd', name: 'Test-Gone', accountId: 'a1', deletedAt: '2026-12-01T00:00:00.000Z' }),
  makeProfile({ id: 'pn', name: 'Test-Spare', accountId: null }),
  makeProfile({ id: 'pa', name: 'Test-DeadAccount', accountId: 'a9' })
]
const noop = (): void => undefined
const CREATE_DISABLED = /<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/
const NOTE = 'On Codex a reopened conversation has no operator tools.'

function dialog(list = profiles, over: Partial<NewOperatorDialogViewProps> = {}): string {
  const options = operatorProfiles(list, accounts)
  const props: NewOperatorDialogViewProps = {
    options,
    accounts,
    values: { name: 'Tank', profileId: options[0]?.id ?? '', icon: '', color: null, instructions: '', useExisting: false, folder: '' },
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

const op = (profileId: string): Operator => ({
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId,
  homePath: '/h/tank',
  homeKind: 'dozer',
  instructions: '',
  showFiles: false,
  createdAt: '2026-12-23T08:00:00.000Z',
  removedAt: null
})

function screen(profileId: string): string {
  const operator = op(profileId)
  const props: OperatorScreenViewProps = {
    operator,
    draft: { name: 'Tank', profileId, icon: '', color: null, instructions: '', showFiles: false },
    options: operatorProfiles(profiles, accounts),
    accounts,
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
    onCancelRemove: noop
  }
  return renderToStaticMarkup(createElement(OperatorScreenView, props))
}

describe('the profile select (B1.2)', () => {
  it('lists a Codex and a Copilot profile with their tags, and a Local one; a Claude one has none; a deleted one is not listed', () => {
    const out = dialog()
    expect(out).toContain('Test-Codex · Codex')
    expect(out).toContain('Test-Copilot · Copilot')
    expect(out).toContain('Test-Local · Local')
    expect(out).toMatch(/>Test-Claude</)
    expect(out).not.toContain('Test-Claude ·')
    expect(out).not.toContain('Test-Gone')
    // A profile without an account, or on a deleted one, cannot start a conversation: it is not offered.
    expect(out).not.toContain('Test-Spare')
    expect(out).not.toContain('Test-DeadAccount')
    expect(out).not.toContain('Make a profile first.')
    expect(out).not.toMatch(CREATE_DISABLED)
  })

  it('with no profiles Create is disabled and Make a profile first. shows', () => {
    const out = dialog([], { values: { name: 'Tank', profileId: '', icon: '', color: null, instructions: '', useExisting: false, folder: '' } })
    expect(out).toContain('Make a profile first.')
    expect(out).not.toContain('Pick a profile.')
    expect(out).toMatch(CREATE_DISABLED)
  })

  it('the old refusal appears nowhere', () => {
    expect(dialog([])).not.toContain('Operators run on a Claude or Local model profile.')
  })
})

describe('the Codex note on the screen (B6.3)', () => {
  it('shows only when the chosen profile is Codex', () => {
    expect(screen('px')).toContain(NOTE)
    for (const id of ['pc', 'pl', 'pk']) expect(screen(id), id).not.toContain(NOTE)
  })

  it('the screen select lists the tagged profiles too', () => {
    const out = screen('pc')
    expect(out).toContain('Test-Codex · Codex')
    expect(out).toContain('Test-Copilot · Copilot')
  })
})
