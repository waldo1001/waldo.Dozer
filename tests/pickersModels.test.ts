import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ModelChoice, ModelList } from '../src/shared/contracts'
import { FALLBACK_MODELS, FALLBACK_NOTE, fallbackModelList, modelListFromSdk, type SdkModelRow } from '../src/shared/models'
import { ModelPicker } from '../src/renderer/src/chat/pickers/ModelPicker'
import { modelEntryLabel, modelLabel, modelOptions, selectedModelValue } from '../src/renderer/src/chat/pickers/models'

describe('fallback model list', () => {
  it('is the three model families (slice 207: aliases that follow new versions) with a note that the SDK takes over once a session runs', () => {
    expect(FALLBACK_MODELS.map((m) => m.value)).toEqual(['opus', 'sonnet', 'haiku'])
    expect(FALLBACK_MODELS.every((m) => m.follows === true)).toBe(true)
    const list = fallbackModelList()
    expect(list.families).toBe(true)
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
      { value: 'opus', displayName: 'Opus', description: 'Most capable', follows: true },
      { value: 'sonnet', displayName: 'sonnet', description: '', follows: true }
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
      ['opus', 'Opus (latest)'],
      ['sonnet', 'Sonnet (latest)']
    ])
  })

  it('keeps a current value that is not in the list instead of silently dropping it (a full id as a fixed version, anything else as current)', () => {
    expect(modelOptions(list, 'claude-opus-4-7').at(-1)).toMatchObject({ value: 'claude-opus-4-7', label: 'Opus 4.7 (fixed)' })
    expect(modelOptions(list, 'typed-earlier').at(-1)).toMatchObject({ value: 'typed-earlier', label: 'typed-earlier (current)' })
    expect(modelOptions(list, 'opus')).toHaveLength(3)
  })

  it('shows the fallback note as a hint on the list when the models are not from the SDK yet', () => {
    expect(modelLabel(list, 'opus')).toBe('Opus (latest)')
    expect(modelLabel(list, null)).toBe('Default model')
    expect(modelLabel(list, 'something-else')).toBe('something-else')
    expect(modelLabel(null, 'x')).toBe('x')
  })
})

// Slice 207: a stored full id is a fixed version; it is no longer shown as the alias row that resolves to it (rule 12).
describe('a current full id next to an alias row that resolves to it (the SDK row is value "opus", the session holds the id)', () => {
  const list = modelListFromSdk([
    { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: '' },
    { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: 'Everyday' },
    { value: 'claude-opus-4-8', resolvedModel: 'claude-opus-4-8', displayName: 'Opus 4.8', description: '' },
    { value: 'sonnet[1m]', resolvedModel: 'claude-sonnet-5-5[1m]', displayName: 'Sonnet 5.5 (1M)', description: '' }
  ])
  const selectedLabel = (value: string | null): string | undefined =>
    /<option[^>]*selected[^>]*>([^<]*)</.exec(renderToStaticMarkup(createElement(ModelPicker, { list, value, onChange: () => undefined })))?.[1]

  it('keeps the pinned id as an entry of its own, marked fixed, instead of selecting the alias row', () => {
    expect(selectedModelValue(list, 'claude-opus-5-5')).toBe('claude-opus-5-5')
    expect(modelOptions(list, 'claude-opus-5-5').map((o) => o.label)).toEqual(['Default', 'Opus (latest, now 5.5)', 'Sonnet 5.5 (1M) (latest)', 'Opus 4.8 (fixed)', 'Opus 5.5 (fixed)'])
    expect(modelLabel(list, 'claude-opus-5-5')).toBe('Opus 5.5 (fixed)')
  })

  it('renders the alias row as selected for the alias and the fixed entry for the pinned id, never the first option', () => {
    expect(selectedLabel('claude-opus-5-5')).toBe('Opus 5.5 (fixed)')
    expect(selectedLabel('opus')).toBe('Opus (latest, now 5.5)')
    expect(selectedLabel(null)).toBe('Default')
  })

  it('selects a listed fixed row by its own value', () => {
    expect(selectedModelValue(list, 'claude-opus-4-8')).toBe('claude-opus-4-8')
    expect(modelOptions(list, 'claude-opus-4-8')).toHaveLength(4)
  })

  it('keeps the entry for a model nothing lists: a pinned id once the alias has moved on, or another context size', () => {
    expect(selectedModelValue(list, 'claude-opus-4-7')).toBe('claude-opus-4-7')
    expect(modelOptions(list, 'claude-opus-4-7').at(-1)?.label).toBe('Opus 4.7 (fixed)')
    expect(selectedLabel('claude-opus-4-7')).toBe('Opus 4.7 (fixed)')
    expect(modelOptions(list, 'sonnet[1m][x]').at(-1)?.label).toBe('sonnet[1m][x] (current)')
  })

  it('leaves Default alone and works without a list', () => {
    expect(selectedModelValue(list, null)).toBeNull()
    expect(selectedModelValue(null, 'claude-opus-5-5')).toBe('claude-opus-5-5')
  })
})

// Slice 186c (note 3 of the 186b review): setModel(null) throws on a local session, so the menu of a local account has no Default entry.
describe('modelOptions of a local account (slice 186c)', () => {
  // As `localModelList` in the manager builds it: no `families`, so it is shown as before slice 207.
  const list: ModelList = { models: [{ value: 'test-tools:1b', displayName: 'test-tools:1b', description: 'Local model' }], source: 'sdk', note: null }

  it('has no Default entry with hideDefault, and keeps it otherwise', () => {
    expect(modelOptions(list, 'test-tools:1b', undefined, true).map((o) => [o.value, o.label])).toEqual([['test-tools:1b', 'test-tools:1b']])
    expect(modelOptions(list, 'test-tools:1b').map((o) => o.value)).toEqual([null, 'test-tools:1b'])
  })

  it('still keeps a current value that no row covers', () => {
    expect(modelOptions(list, 'other', undefined, true).map((o) => o.value)).toEqual(['test-tools:1b', 'other'])
  })
})

// Slice 207c: model families that follow new versions.
const SIGNED_IN_ROWS: SdkModelRow[] = [
  ['default', 'claude-opus-5-6', 'Default (recommended)'],
  ['opus', 'claude-opus-5-6', 'Opus 5.6'],
  ['claude-opus-5-5', 'claude-opus-5-5', 'Opus 5.5'],
  ['fable', 'claude-fable-5-2', 'Fable 5.2'],
  ['sonnet', 'claude-sonnet-5-6', 'Sonnet 5.6'],
  ['claude-sonnet-5-5', 'claude-sonnet-5-5', 'Sonnet 5.5'],
  ['haiku', 'claude-haiku-5-5', 'Haiku 5.5'],
  ['claude-fable-5-1', 'claude-fable-5-1', 'Fable 5.1'],
  ['claude-haiku-4-5-20251001', 'claude-haiku-4-5-20251001', 'Haiku 4.5'],
  ['claude-sonnet-5', 'claude-sonnet-5', 'Sonnet 5'],
  ['claude-opus-5', 'claude-opus-5', 'Opus 5'],
  ['claude-fable-5', 'claude-fable-5', 'Fable 5'],
  ['claude-opus-4-8', 'claude-opus-4-8', 'Opus 4.8'],
  ['claude-opus-4-7', 'claude-opus-4-7', 'Opus 4.7'],
  ['claude-opus-4-6', 'claude-opus-4-6', 'Opus 4.6'],
  ['claude-sonnet-4-6', 'claude-sonnet-4-6', 'Sonnet 4.6']
].map(([value, resolvedModel, displayName]) => ({ value: value!, resolvedModel, displayName, description: '' }))

describe('modelListFromSdk: follow rows (slice 207c)', () => {
  it('marks the alias rows as follow rows, the full ids not, and the list as families', () => {
    const list = modelListFromSdk([
      { value: 'opus', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6', description: '' },
      { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' }
    ])
    expect(list.families).toBe(true)
    expect(list.models[0]?.follows).toBe(true)
    expect(list.models[1]).not.toHaveProperty('follows')
  })

  it('the observed signed-in rows: follow rows are opus, fable, sonnet, haiku; the other 11 are fixed; the list is families', () => {
    const list = modelListFromSdk(SIGNED_IN_ROWS)
    expect(list.models.filter((m) => m.follows).map((m) => m.value)).toEqual(['opus', 'fable', 'sonnet', 'haiku'])
    expect(list.models.filter((m) => !m.follows)).toHaveLength(11)
    expect(list.families).toBe(true)
  })

  it('a fallback result of an empty answer is a families list too', () => {
    expect(modelListFromSdk([]).families).toBe(true)
  })
})

describe('modelEntryLabel (slice 207c)', () => {
  const opus: ModelChoice = { value: 'opus', displayName: 'Opus 5.6', description: '', resolvedModel: 'claude-opus-5-6', follows: true }

  it('a follow row shows the family and the version it resolves to', () => {
    expect(modelEntryLabel(opus, true)).toBe('Opus (latest, now 5.6)')
  })

  it('a follow row without a resolvedModel, or with one that does not match, shows only (latest)', () => {
    expect(modelEntryLabel({ value: 'opus', displayName: 'Opus', description: '', follows: true }, true)).toBe('Opus (latest)')
    expect(modelEntryLabel({ ...opus, resolvedModel: 'something-else' }, true)).toBe('Opus (latest)')
  })

  it('reads the version of the observed rows: a minor, no minor, and a dated id', () => {
    const rows = modelListFromSdk(SIGNED_IN_ROWS).models
    const label = (value: string): string => modelEntryLabel(rows.find((m) => m.value === value)!, true)
    expect(label('fable')).toBe('Fable (latest, now 5.2)')
    expect(label('haiku')).toBe('Haiku (latest, now 5.5)')
    expect(modelEntryLabel({ value: 'sonnet', displayName: 'Sonnet 5', description: '', resolvedModel: 'claude-sonnet-5', follows: true }, true)).toBe('Sonnet (latest, now 5)')
    expect(modelEntryLabel({ value: 'haiku', displayName: 'Haiku 4.5', description: '', resolvedModel: 'claude-haiku-4-5-20251001', follows: true }, true)).toBe('Haiku (latest, now 4.5)')
  })

  it('a fixed row in a families list is marked (fixed)', () => {
    expect(modelEntryLabel({ value: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' }, true)).toBe('Opus 5.5 (fixed)')
  })

  it('a list without families keeps the display name and the cost word', () => {
    expect(modelEntryLabel({ value: 'gpt', displayName: 'Name', description: '', costWord: 'low' }, false)).toBe('Name · low')
    expect(modelEntryLabel({ value: 'gpt', displayName: 'Name', description: '' }, false)).toBe('Name')
  })
})

describe('modelOptions in a families list (slice 207c)', () => {
  const list = modelListFromSdk([
    { value: 'claude-opus-5-5', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: '' },
    { value: 'opus', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6', description: '' },
    { value: 'sonnet', resolvedModel: 'claude-sonnet-5-6', displayName: 'Sonnet 5.6', description: '' }
  ])

  it('lists Default, the follow rows, then the fixed rows', () => {
    expect(modelOptions(list, null).map((o) => o.label)).toEqual(['Default', 'Opus (latest, now 5.6)', 'Sonnet (latest, now 5.6)', 'Opus 5.5 (fixed)'])
  })

  it('orders the observed signed-in rows: Default, four follow rows, eleven fixed rows in SDK order', () => {
    const labels = modelOptions(modelListFromSdk(SIGNED_IN_ROWS), null).map((o) => o.label)
    expect(labels.slice(0, 5)).toEqual(['Default', 'Opus (latest, now 5.6)', 'Fable (latest, now 5.2)', 'Sonnet (latest, now 5.6)', 'Haiku (latest, now 5.5)'])
    expect(labels).toHaveLength(16)
    expect(labels[5]).toBe('Opus 5.5 (fixed)')
    expect(labels.at(-1)).toBe('Sonnet 4.6 (fixed)')
    expect(labels.slice(5).every((l) => l.endsWith(' (fixed)'))).toBe(true)
  })

  it('a stored full id that only an alias resolves to is a fixed entry of its own, last, and is the selected value', () => {
    const options = modelOptions(list, 'claude-opus-5-6')
    expect(options.at(-1)).toMatchObject({ value: 'claude-opus-5-6', label: 'Opus 5.6 (fixed)', hint: 'A fixed version' })
    expect(selectedModelValue(list, 'claude-opus-5-6')).toBe('claude-opus-5-6')
    expect(modelLabel(list, 'claude-opus-5-6')).toBe('Opus 5.6 (fixed)')
  })

  it('a stored id with no minor or with a date is a fixed entry as well', () => {
    expect(modelOptions(list, 'claude-sonnet-5').at(-1)?.label).toBe('Sonnet 5 (fixed)')
    expect(modelOptions(list, 'claude-haiku-4-5-20251001').at(-1)?.label).toBe('Haiku 4.5 (fixed)')
  })

  it('an exact value still selects its row, alias or fixed', () => {
    expect(selectedModelValue(list, 'opus')).toBe('opus')
    expect(selectedModelValue(list, 'claude-opus-5-5')).toBe('claude-opus-5-5')
    expect(modelOptions(list, 'opus')).toHaveLength(4)
    expect(modelLabel(list, 'opus')).toBe('Opus (latest, now 5.6)')
    expect(modelLabel(list, 'claude-opus-5-5')).toBe('Opus 5.5 (fixed)')
  })

  it('a value that is no model id is shown as (current)', () => {
    expect(modelOptions(list, 'my-model').at(-1)).toMatchObject({ value: 'my-model', label: 'my-model (current)', hint: 'Not in the list of models' })
    expect(selectedModelValue(list, 'my-model')).toBe('my-model')
  })

  it('the Default entry says it follows new versions; a caller hint (Codex, Copilot) stays as it is', () => {
    expect(modelOptions(list, null)[0]?.hint).toBe("Claude Code's own default model; follows new versions")
    expect(modelOptions(list, null, 'Codex own default')[0]?.hint).toBe('Codex own default')
  })

  it('the fallback list shows Opus (latest), Sonnet (latest), Haiku (latest)', () => {
    expect(modelOptions(fallbackModelList(), null).map((o) => o.label)).toEqual(['Default', 'Opus (latest)', 'Sonnet (latest)', 'Haiku (latest)'])
  })
})

describe('a list without families (Copilot, Codex, Local) is shown as before (slice 207c)', () => {
  const list: ModelList = {
    models: [{ value: 'gpt-x', displayName: 'GPT X', description: '', resolvedModel: 'gpt-x-2026', costWord: 'low' }],
    source: 'sdk',
    note: null
  }

  it('keeps the name and cost word, and a stored id still selects the row it resolves to', () => {
    expect(modelOptions(list, null).map((o) => o.label)).toEqual(['Default', 'GPT X · low'])
    expect(selectedModelValue(list, 'gpt-x-2026')).toBe('gpt-x')
    expect(modelOptions(list, 'gpt-x-2026')).toHaveLength(2)
    expect(modelLabel(list, 'gpt-x-2026')).toBe('GPT X')
    expect(modelOptions(list, null)[0]?.hint).toBe("Claude Code's own default model; follows new versions")
  })
})
