import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FALLBACK_MODELS, FALLBACK_NOTE, fallbackModelList, modelListFromSdk } from '../src/shared/models'
import { ModelPicker } from '../src/renderer/src/chat/pickers/ModelPicker'
import { modelLabel, modelOptions, selectedModelValue } from '../src/renderer/src/chat/pickers/models'

describe('fallback model list', () => {
  it('is the three documented models with a note that the SDK takes over once a session runs', () => {
    expect(FALLBACK_MODELS.map((m) => m.value)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'])
    const list = fallbackModelList()
    expect(list).toMatchObject({ source: 'fallback', note: 'from the SDK once a session runs' })
    expect(FALLBACK_NOTE).toBe('from the SDK once a session runs')
    expect(list.models.every((m) => m.displayName.length > 0)).toBe(true)
  })

  it('returns a copy, so a caller cannot change the constant', () => {
    fallbackModelList().models.pop()
    expect(FALLBACK_MODELS).toHaveLength(3)
  })
})

describe('modelListFromSdk', () => {
  it('maps ModelInfo rows, marks the source as sdk and drops the "default" row (the picker has its own Default entry)', () => {
    const list = modelListFromSdk([
      { value: 'default', displayName: 'Default (recommended)', description: 'x' },
      { value: 'opus', displayName: 'Opus', description: 'Most capable' },
      { value: 'sonnet', displayName: '', description: '' }
    ])
    expect(list.source).toBe('sdk')
    expect(list.note).toBeNull()
    expect(list.models).toEqual([
      { value: 'opus', displayName: 'Opus', description: 'Most capable' },
      { value: 'sonnet', displayName: 'sonnet', description: '' }
    ])
  })

  it('carries resolvedModel, and leaves it out of a row that has none', () => {
    const { models } = modelListFromSdk([
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' },
      { value: 'claude-opus-4-8', displayName: 'Opus 4.8', description: '' }
    ])
    expect(models[0]?.resolvedModel).toBe('claude-opus-5-5')
    expect(models[1]).not.toHaveProperty('resolvedModel')
  })

  it('falls back when the SDK returns nothing usable', () => {
    expect(modelListFromSdk([]).source).toBe('fallback')
    expect(modelListFromSdk([{ value: 'default', displayName: 'Default', description: '' }]).source).toBe('fallback')
  })
})

describe('modelOptions', () => {
  const list = modelListFromSdk([
    { value: 'opus', displayName: 'Opus', description: 'Most capable' },
    { value: 'sonnet', displayName: 'Sonnet', description: '' }
  ])

  it('starts with the Default entry (null) and lists the models', () => {
    expect(modelOptions(list, null).map((o) => [o.value, o.label])).toEqual([
      [null, 'Default'],
      ['opus', 'Opus'],
      ['sonnet', 'Sonnet']
    ])
  })

  it('keeps a current value that is not in the list (an alias typed earlier) instead of silently dropping it', () => {
    const options = modelOptions(list, 'claude-opus-4-7')
    expect(options.at(-1)).toMatchObject({ value: 'claude-opus-4-7', label: 'claude-opus-4-7 (current)' })
    expect(modelOptions(list, 'opus')).toHaveLength(3)
  })

  it('shows the fallback note as a hint on the list when the models are not from the SDK yet', () => {
    expect(modelLabel(list, 'opus')).toBe('Opus')
    expect(modelLabel(list, null)).toBe('Default model')
    expect(modelLabel(list, 'something-else')).toBe('something-else')
    expect(modelLabel(null, 'x')).toBe('x')
  })
})

describe('a current full id that an alias row covers (the SDK row is value "opus", the session holds the id)', () => {
  const list = modelListFromSdk([
    { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: '' },
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: 'Everyday' },
    { value: 'claude-opus-4-8', resolvedModel: 'claude-opus-4-8', displayName: 'Opus 4.8', description: '' },
    { value: 'sonnet[1m]', resolvedModel: 'claude-sonnet-5-5[1m]', displayName: 'Sonnet 5.5 (1M)', description: '' }
  ])
  const selectedLabel = (value: string | null): string | undefined =>
    /<option[^>]*selected[^>]*>([^<]*)</.exec(renderToStaticMarkup(createElement(ModelPicker, { list, value, onChange: () => undefined })))?.[1]

  it('selects the covering row and adds no "(current)" row', () => {
    expect(selectedModelValue(list, 'claude-opus-5-5')).toBe('opus')
    expect(modelOptions(list, 'claude-opus-5-5').map((o) => o.label)).toEqual(['Default', 'Opus 5.5', 'Opus 4.8', 'Sonnet 5.5 (1M)'])
    expect(modelLabel(list, 'claude-opus-5-5')).toBe('Opus 5.5')
  })

  it('renders that row as selected, not the first option: React falls back to Default when no option matches', () => {
    expect(selectedLabel('claude-opus-5-5')).toBe('Opus 5.5')
    expect(selectedLabel('opus')).toBe('Opus 5.5')
    expect(selectedLabel(null)).toBe('Default')
  })

  it('prefers an exact value over a row that resolves to it', () => {
    const both = modelListFromSdk([
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus', description: '' },
      { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Pinned', description: '' }
    ])
    expect(selectedModelValue(both, 'claude-opus-5-5')).toBe('claude-opus-5-5')
  })

  it('keeps the "(current)" row for a model nothing covers: a pinned id once the alias has moved on, or another context size', () => {
    expect(selectedModelValue(list, 'claude-opus-4-7')).toBe('claude-opus-4-7')
    expect(modelOptions(list, 'claude-opus-4-7').at(-1)?.label).toBe('claude-opus-4-7 (current)')
    expect(selectedLabel('claude-opus-4-7')).toBe('claude-opus-4-7 (current)')
    expect(modelOptions(list, 'claude-sonnet-5-5').at(-1)?.label).toBe('claude-sonnet-5-5 (current)')
  })

  it('leaves Default alone and works without a list', () => {
    expect(selectedModelValue(list, null)).toBeNull()
    expect(selectedModelValue(null, 'claude-opus-5-5')).toBe('claude-opus-5-5')
  })
})

// Slice 186c (note 3 of the 186b review): setModel(null) throws on a local session, so the menu of a local account has no Default entry.
describe('modelOptions of a local account (slice 186c)', () => {
  const list = modelListFromSdk([{ value: 'test-tools:1b', displayName: 'test-tools:1b', description: 'Local model' }])

  it('has no Default entry with hideDefault, and keeps it otherwise', () => {
    expect(modelOptions(list, 'test-tools:1b', undefined, true).map((o) => [o.value, o.label])).toEqual([['test-tools:1b', 'test-tools:1b']])
    expect(modelOptions(list, 'test-tools:1b').map((o) => o.value)).toEqual([null, 'test-tools:1b'])
  })

  it('still keeps a current value that no row covers', () => {
    expect(modelOptions(list, 'other', undefined, true).map((o) => o.value)).toEqual(['test-tools:1b', 'other'])
  })
})
