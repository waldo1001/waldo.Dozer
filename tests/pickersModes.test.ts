import { describe, expect, it } from 'vitest'
import { PERMISSION_MODES } from '../src/shared/contracts'
import { MODE_OPTIONS, isOfferedMode, modeLabel, modeOptions } from '../src/renderer/src/chat/pickers/modes'

describe('permission mode options', () => {
  it('offers default, acceptEdits, plan, auto and dontAsk with the spec labels, in that order', () => {
    expect(MODE_OPTIONS.map((o) => [o.value, o.label])).toEqual([
      ['default', 'Ask'],
      ['acceptEdits', 'Accept edits'],
      ['plan', 'Plan'],
      ['auto', 'Auto'],
      ['dontAsk', "Don't ask"]
    ])
  })

  it('never offers bypassPermissions, and offers every other SDK mode', () => {
    expect(MODE_OPTIONS.map((o) => o.value)).not.toContain('bypassPermissions')
    expect(isOfferedMode('bypassPermissions')).toBe(false)
    for (const mode of PERMISSION_MODES.filter((m) => m !== 'bypassPermissions')) expect(isOfferedMode(mode)).toBe(true)
  })

  it('maps every mode to a label, including the one that is not offered', () => {
    for (const mode of PERMISSION_MODES) expect(modeLabel(mode).length).toBeGreaterThan(0)
    expect(modeLabel('plan')).toBe('Plan')
    expect(modeLabel('bypassPermissions')).toBe('Bypass permissions')
  })

  it('shows a mode that is not offered (an old session) as a disabled entry so the menu still reads right', () => {
    expect(modeOptions('plan')).toEqual(MODE_OPTIONS.map((o) => expect.objectContaining({ value: o.value, disabled: false })))
    const options = modeOptions('bypassPermissions')
    expect(options).toHaveLength(MODE_OPTIONS.length + 1)
    expect(options.at(-1)).toMatchObject({ value: 'bypassPermissions', disabled: true })
    expect(options.filter((o) => !o.disabled).map((o) => o.value)).not.toContain('bypassPermissions')
  })
})
