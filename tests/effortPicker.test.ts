import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ModelChoice, ModelList } from '../src/shared/contracts'
import { effortChoiceOf, effortOptions, effortToSend, selectedEffort } from '../src/renderer/src/chat/codex/effort'
import { EffortPicker } from '../src/renderer/src/chat/codex/EffortPicker'

// Slice 68c, B12.3 (P19): a second small menu next to the model menu; null means the model's default.
const gpt: ModelChoice = {
  value: 'gpt-x',
  displayName: 'GPT X',
  description: 'main',
  efforts: [
    { value: 'low', description: 'Fast' },
    { value: 'medium', description: 'Balanced' },
    { value: 'high', description: 'Deep' }
  ],
  defaultEffort: 'medium'
}
const mini: ModelChoice = { value: 'gpt-mini', displayName: 'GPT Mini', description: 'small', efforts: [{ value: 'low', description: 'Fast' }], defaultEffort: 'low' }
const list: ModelList = { models: [gpt, mini], source: 'sdk', note: '' }

describe('effortOptions', () => {
  it('marks the default with " (default)" and keeps the order', () => {
    expect(effortOptions(gpt)).toEqual([
      { value: 'low', label: 'low', hint: 'Fast' },
      { value: 'medium', label: 'medium (default)', hint: 'Balanced' },
      { value: 'high', label: 'high', hint: 'Deep' }
    ])
  })
  it('is empty when the model has no efforts, or there is no model', () => {
    expect(effortOptions({ value: 'm', displayName: 'M', description: '' })).toEqual([])
    expect(effortOptions({ ...gpt, efforts: [] })).toEqual([])
    expect(effortOptions(undefined)).toEqual([])
  })
})

describe('which model the effort menu belongs to', () => {
  it('the selected model; with no model chosen the first of the list (the account default comes first)', () => {
    expect(effortChoiceOf(list, 'gpt-mini')).toBe(mini)
    expect(effortChoiceOf(list, null)).toBe(gpt)
    expect(effortChoiceOf(list, 'unknown')).toBeUndefined()
    expect(effortChoiceOf(null, null)).toBeUndefined()
  })
})

describe('the selected value and what is sent', () => {
  it('null shows the default of the model, so a model change shows the new model default', () => {
    expect(selectedEffort(gpt, null)).toBe('medium')
    expect(selectedEffort(mini, null)).toBe('low')
    expect(selectedEffort(gpt, 'high')).toBe('high')
    expect(selectedEffort(gpt, 'ultra')).toBe('medium') // not offered by this model: the default is shown
  })
  it('picking the default entry sends null, any other entry sends itself', () => {
    expect(effortToSend(gpt, 'medium')).toBeNull()
    expect(effortToSend(gpt, 'high')).toBe('high')
  })
})

describe('EffortPicker', () => {
  const html = (props: Partial<Parameters<typeof EffortPicker>[0]> = {}): string =>
    renderToStaticMarkup(createElement(EffortPicker, { list, model: 'gpt-x', value: null, onChange: () => undefined, ...props }))
  it('is a menu labelled Effort with the default entry selected', () => {
    const out = html()
    expect(out).toContain('aria-label="Effort"')
    expect(out).toContain('medium (default)')
    expect(out).toMatch(/<option[^>]*value="medium"[^>]*selected/)
  })
  it('is hidden when the model has no efforts or the list is not loaded', () => {
    expect(html({ list: { models: [{ value: 'x', displayName: 'X', description: '' }], source: 'sdk', note: '' }, model: 'x' })).toBe('')
    expect(html({ list: null })).toBe('')
  })
})
