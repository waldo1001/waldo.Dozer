import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Account } from '../src/shared/contracts'

// Slice 152e (E4): the account dialog of the Claunes Assistant.

const sessions = vi.hoisted(() => ({ openAssistant: vi.fn(), assistantStatus: vi.fn() }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { sessions, on: () => () => undefined } }))

import { AssistantAccountDialogView, startFromDialog } from '../src/renderer/src/assistant/AssistantAccountDialogView'
import { assistantAccounts } from '../src/renderer/src/assistant/model'
import { makeAccount } from './authFakes'

const ok = makeAccount({ id: 'c1', label: 'Test-Claude', lastAuthState: 'logged_in' })
const login = makeAccount({ id: 'c2', label: 'Test-Needs', lastAuthState: 'needs_login' })
const noop = (): void => undefined

function props(accounts: Account[], over: Partial<Parameters<typeof AssistantAccountDialogView>[0]> = {}): Parameters<typeof AssistantAccountDialogView>[0] {
  const options = assistantAccounts(accounts, {})
  return { options, accountId: options[0]?.id ?? null, busy: false, error: null, onPick: noop, onSubmit: noop, onLogin: noop, onClose: noop, ...over }
}
const html = (accounts: Account[], over = {}): string => renderToStaticMarkup(createElement(AssistantAccountDialogView, props(accounts, over)))

function find(node: ReactNode, match: (element: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found))
  else if (isValidElement(node)) {
    if (match(node)) found.push(node)
    find((node.props as { children?: ReactNode }).children, match, found)
  }
  return found
}

beforeEach(() => vi.clearAllMocks())

describe('AssistantAccountDialogView (E4)', () => {
  it('shows the title, the text and the field Account', () => {
    const out = html([ok])
    expect(out).toContain('aria-label="Claunes Assistant"')
    expect(out).toContain('<h2>Claunes Assistant</h2>')
    expect(out).toContain('Pick the Claude account the Assistant runs on. It uses that account&#x27;s subscription. You can change it in Settings.')
    expect(out).toContain('<span>Account</span>')
    expect(out).toContain('Test-Claude')
    expect(out).toContain('Cancel')
    expect(out).toContain('Start')
  })
  it('Start is enabled for an account that is logged in', () => {
    expect(html([ok])).not.toMatch(/<button[^>]*type="submit"[^>]*disabled/)
  })
  it('Start is disabled for an account that needs a login, which gets a Log in button and the (needs login) label', () => {
    const out = html([login])
    expect(out).toContain('Test-Needs (needs login)')
    expect(out).toMatch(/<button[^>]*type="submit"[^>]*disabled/)
    expect(out).toContain('Log in')
    expect(html([ok])).not.toContain('Log in')
  })
  it('no Claude account shows the line and no Start', () => {
    const out = html([makeAccount({ id: 'x', provider: 'codex' })])
    expect(out).toContain('There is no Claude account yet. Add one first.')
    expect(out).not.toContain('Start')
    expect(out).not.toContain('<select')
  })
  it('an error line is shown', () => {
    expect(html([ok], { error: 'Pick an account for the Assistant first.' })).toContain('Pick an account for the Assistant first.')
  })
  it('the form submits through onSubmit and Cancel through onClose', () => {
    const onSubmit = vi.fn()
    const onClose = vi.fn()
    const tree = AssistantAccountDialogView(props([ok], { onSubmit, onClose }))
    const form = find(tree, (el) => el.type === 'form')[0]!
    const prevent = vi.fn()
    ;(form.props as { onSubmit: (e: { preventDefault(): void }) => void }).onSubmit({ preventDefault: prevent })
    expect(prevent).toHaveBeenCalled()
    expect(onSubmit).toHaveBeenCalledTimes(1)
    const cancel = find(tree, (el) => el.type === 'button' && (el.props as { children?: ReactNode }).children === 'Cancel')[0]!
    ;(cancel.props as { onClick: () => void }).onClick()
    expect(onClose).toHaveBeenCalled()
  })
})

describe('startFromDialog (E4)', () => {
  it('Start calls openAssistant with the picked accountId and the first message', async () => {
    sessions.openAssistant.mockResolvedValue({ summary: { id: 'a1' }, sent: true })
    const got = await startFromDialog('c2', 'What is new since 1.2.0?')
    expect(sessions.openAssistant).toHaveBeenCalledWith({ accountId: 'c2', firstMessage: 'What is new since 1.2.0?' })
    expect(got.summary.id).toBe('a1')
  })
  it('without a first message the request holds the account alone', async () => {
    sessions.openAssistant.mockResolvedValue({ summary: { id: 'a1' }, sent: false })
    await startFromDialog('c1', undefined)
    expect(sessions.openAssistant).toHaveBeenCalledWith({ accountId: 'c1' })
  })
})
