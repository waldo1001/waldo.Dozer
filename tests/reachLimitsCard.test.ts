import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AppSettings } from '../src/shared/contracts'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { settings: { get: vi.fn(), update: vi.fn() }, on: () => () => undefined } }))

import { OperatorLimitsCardView, saveLimit, type OperatorLimitsCardViewProps } from '../src/renderer/src/operators/reach/OperatorLimitsCard'

// Slice 212b (B7.2): the Operators card of Settings.
const props = (over: Partial<OperatorLimitsCardViewProps> = {}): OperatorLimitsCardViewProps => ({ values: { operatorMaxOpen: '5', operatorMaxSchedules: '20' }, loaded: true, error: null, onChange: () => undefined, onCommit: () => undefined, ...over })

type Props = { onBlur?: () => void; onChange?: (e: { target: { value: string } }) => void; 'aria-label'?: string; children?: ReactNode }
function inputs(node: ReactNode, out: ReactElement<Props>[] = []): ReactElement<Props>[] {
  if (Array.isArray(node)) node.forEach((n) => inputs(n, out))
  else if (isValidElement(node)) {
    const el = node as ReactElement<Props>
    if (el.type === 'input') out.push(el)
    inputs(el.props.children, out)
  }
  return out
}

describe('OperatorLimitsCardView (B7.2)', () => {
  it('shows the heading, both labels, the values and the note', () => {
    const out = renderToStaticMarkup(createElement(OperatorLimitsCardView, props()))
    expect(out).toContain('aria-label="Operators"')
    expect(out).toContain('<h3>Operators</h3>')
    expect(out).toContain('Open sessions an operator may have started')
    expect(out).toContain('Schedules per operator')
    expect(out).toContain('Each operator has these limits. Lowering one stops nothing that already runs.')
    expect(out).toContain('value="5"')
    expect(out).toContain('value="20"')
    expect(out).toMatch(/min="1"[^>]*max="20"|max="20"[^>]*min="1"/)
    expect(out).toMatch(/min="1"[^>]*max="50"|max="50"[^>]*min="1"/)
  })

  it('blur of Schedules per operator hands its key to onCommit; typing hands the text to onChange', () => {
    const onCommit = vi.fn()
    const onChange = vi.fn()
    const tree = OperatorLimitsCardView(props({ values: { operatorMaxOpen: '5', operatorMaxSchedules: '30' }, onCommit, onChange }))
    const field = inputs(tree).find((i) => i.props['aria-label'] === 'Schedules per operator')
    field?.props.onChange?.({ target: { value: '31' } })
    expect(onChange).toHaveBeenCalledWith('operatorMaxSchedules', '31')
    field?.props.onBlur?.()
    expect(onCommit).toHaveBeenCalledWith('operatorMaxSchedules')
  })

  it('an error shows in form-error', () => {
    expect(renderToStaticMarkup(createElement(OperatorLimitsCardView, props({ error: 'operatorMaxOpen must be a whole number from 1 to 20' })))).toContain('<p class="form-error">operatorMaxOpen must be a whole number from 1 to 20</p>')
  })
})

describe('saveLimit (B7.2)', () => {
  const settings = { operatorMaxOpen: 5, operatorMaxSchedules: 30 } as AppSettings
  it('30 for Schedules per operator calls update({ operatorMaxSchedules: 30 })', async () => {
    const update = vi.fn(async () => settings)
    const out = await saveLimit('operatorMaxSchedules', '30', update)
    expect(update).toHaveBeenCalledWith({ operatorMaxSchedules: 30 })
    expect(out).toEqual({ settings, error: null })
  })

  it('a thrown error comes back as its friendly text', async () => {
    const update = vi.fn(async () => {
      throw new Error("Error invoking remote method 'settings:update': Error: operatorMaxSchedules must be a whole number from 1 to 50")
    })
    const out = await saveLimit('operatorMaxSchedules', '51', update)
    expect(out.error).toBe('operatorMaxSchedules must be a whole number from 1 to 50')
    expect(out.settings).toBeNull()
  })

  it('text that is no number calls nothing and says what is allowed', async () => {
    const update = vi.fn()
    const out = await saveLimit('operatorMaxOpen', 'abc', update)
    expect(update).not.toHaveBeenCalled()
    expect(out.error).toBe('operatorMaxOpen must be a whole number from 1 to 20')
  })
})
