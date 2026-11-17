import { describe, expect, it } from 'vitest'
import type { ModelList } from '../src/shared/contracts'
import { modelOptions } from '../src/renderer/src/chat/pickers/models'

// Slice 74c, B12.3: a Copilot model with a cost word shows it after the name; a Claude or Codex model has none and reads as before.
const list = (models: ModelList['models']): ModelList => ({ models, source: 'sdk', note: null })

describe('the cost word in the model menu', () => {
  const models = list([
    { value: 'fake-copilot-small', displayName: 'Fake Small', description: 'x', costWord: 'low' },
    { value: 'fake-copilot-large', displayName: 'Fake Large', description: 'y', costWord: 'very high' },
    { value: 'auto', displayName: 'Auto', description: '', costWord: 'varies' },
    { value: 'plain', displayName: 'Plain', description: 'z' }
  ])

  it('labels a model with a word as "<name> · <word>" and leaves one without a word unchanged', () => {
    expect(modelOptions(models, null).map((o) => o.label)).toEqual(['Default', 'Fake Small · low', 'Fake Large · very high', 'Auto · varies', 'Plain'])
  })

  it('the value and the hint are untouched', () => {
    const entry = modelOptions(models, null)[1]
    expect(entry).toMatchObject({ value: 'fake-copilot-small', hint: 'x' })
  })

  it('the Default entry takes the hint of the caller (Copilot\'s own default model)', () => {
    expect(modelOptions(models, null, "Copilot's own default model")[0]).toEqual({ value: null, label: 'Default', hint: "Copilot's own default model" })
  })
})
