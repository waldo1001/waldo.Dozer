import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Slice 152e (E8): the Settings card of the Claunes Assistant.

const sessions = vi.hoisted(() => ({ setAssistantAccount: vi.fn(), assistantStatus: vi.fn() }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { sessions, on: () => () => undefined } }))

import { AssistantCardView, saveAssistantAccount } from '../src/renderer/src/assistant/AssistantCardView'
import { assistantAccounts } from '../src/renderer/src/assistant/model'
import { makeAccount } from './authFakes'

const accounts = [
  makeAccount({ id: 'c1', label: 'Test-Claude', lastAuthState: 'logged_in' }),
  makeAccount({ id: 'c2', label: 'Test-Another', lastAuthState: 'logged_in' }),
  makeAccount({ id: 'x1', label: 'Test-Codex', provider: 'codex' })
]
const noop = (): void => undefined
const props = (over: Partial<Parameters<typeof AssistantCardView>[0]> = {}): Parameters<typeof AssistantCardView>[0] => ({ options: assistantAccounts(accounts, {}), accountId: null, error: null, onChange: noop, ...over })
const html = (over = {}): string => renderToStaticMarkup(createElement(AssistantCardView, props(over)))

function find(node: ReactNode, match: (element: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found))
  else if (isValidElement(node)) {
    if (match(node)) found.push(node)
    find((node.props as { children?: ReactNode }).children, match, found)
  }
  return found
}

beforeEach(() => vi.clearAllMocks())

describe('AssistantCardView (E8)', () => {
  it('has the heading, the text, and the Claude accounts with Not set first', () => {
    const out = html()
    expect(out).toContain('<h3>Claunes Assistant</h3>')
    expect(out).toContain('Answers questions about Claunes from its guide, and can start sessions and schedules for you after you allow each one. It runs on this account&#x27;s subscription.')
    expect(out).toContain('A change applies to the next Assistant chat.')
    const options = [...out.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1])
    expect(options).toEqual(['Not set', 'Test-Another', 'Test-Claude'])
    expect(out).not.toContain('Test-Codex')
  })
  it('Not set is chosen while no account is stored; the stored account is chosen otherwise', () => {
    expect(html()).toMatch(/<option value="" selected/)
    expect(html({ accountId: 'c1' })).toMatch(/<option value="c1" selected/)
  })
  it('a change calls onChange with the picked id; Not set is not passed on (the select snaps back)', () => {
    const onChange = vi.fn()
    const tree = AssistantCardView(props({ onChange, accountId: 'c1' }))
    const select = find(tree, (el) => el.type === 'select')[0]!
    ;(select.props as { onChange: (e: { target: { value: string } }) => void }).onChange({ target: { value: 'c2' } })
    expect(onChange).toHaveBeenCalledWith('c2')
    onChange.mockClear()
    ;(select.props as { onChange: (e: { target: { value: string } }) => void }).onChange({ target: { value: '' } })
    expect(onChange).not.toHaveBeenCalled()
  })
  it('an error reads Could not save the setting: <message>', () => {
    expect(html({ error: 'Unknown account.' })).toContain('Could not save the setting: Unknown account.')
  })
})

describe('saveAssistantAccount (E8)', () => {
  it('a change calls setAssistantAccount and returns the new status', async () => {
    sessions.setAssistantAccount.mockResolvedValue({ accountId: 'c2', openId: null })
    const got = await saveAssistantAccount('c2')
    expect(sessions.setAssistantAccount).toHaveBeenCalledWith('c2')
    expect(got).toEqual({ ok: true, accountId: 'c2' })
  })
  it('a failing call returns the message without the IPC prefix', async () => {
    sessions.setAssistantAccount.mockRejectedValue(new Error("Error invoking remote method 'sessions:setAssistantAccount': Error: The Assistant runs on a Claude account."))
    expect(await saveAssistantAccount('x1')).toEqual({ ok: false, error: 'The Assistant runs on a Claude account.' })
  })
})
