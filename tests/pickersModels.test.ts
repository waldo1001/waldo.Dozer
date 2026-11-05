import { describe, expect, it } from 'vitest'
import { FALLBACK_MODELS, FALLBACK_NOTE, fallbackModelList, modelListFromSdk } from '../src/shared/models'
import { modelLabel, modelOptions } from '../src/renderer/src/chat/pickers/models'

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
