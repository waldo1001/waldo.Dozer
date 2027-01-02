import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AFTER_PICK, nextPickState, onPickText, quickPickRows, type PickState } from '../src/renderer/src/spaces/quickPick'
import type { Space } from '../src/shared/contracts'

function space(name: string): Space {
  return { path: `/w/${name}`, name, lastActivityAt: '', lastProfileId: null, defaultProfileId: null, active: [], done: [], historyCount: 0, hidden: false }
}

const spaces = [space('dynex'), space('waldo')]
const EMPTY: PickState = { text: '', applied: '', open: false, active: null }

describe('a pick clears the Spaces filter (slice 263, decision 2871)', () => {
  it('AFTER_PICK is an empty field and an unfiltered tree', () => {
    expect(AFTER_PICK).toEqual(EMPTY)
  })

  it('a pick after an applied filter leaves no filter behind', () => {
    const applied = nextPickState(onPickText(EMPTY, 'dy'), 'Enter', quickPickRows(spaces, 'dy'))
    expect(applied.state.applied).toBe('dy')
    const typed = onPickText(applied.state, 'wal')
    const rows = quickPickRows(spaces, typed.text)
    const down = nextPickState(typed, 'ArrowDown', rows)
    const picked = nextPickState(down.state, 'Enter', rows)
    expect(picked.kind).toBe('pick')
    expect(picked.state.applied).toBe('')
    expect(picked.state.text).toBe('')
  })

  it('a click on a row uses the same state', () => {
    const source = readFileSync(join(__dirname, '../src/renderer/src/spaces/SpacesSection.tsx'), 'utf8')
    expect(source).toContain('setPick(AFTER_PICK)')
    expect(source).not.toContain('applied: p.applied')
  })

  it('plain Enter still applies the text, and typing after it keeps the filter', () => {
    const entered = nextPickState(onPickText(EMPTY, 'dy'), 'Enter', quickPickRows(spaces, 'dy'))
    expect(entered.kind).toBe('state')
    expect(entered.state.applied).toBe('dy')
    expect(onPickText(entered.state, 'wal').applied).toBe('dy')
  })
})
