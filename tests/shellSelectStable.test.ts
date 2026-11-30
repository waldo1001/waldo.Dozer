import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 126b (P6): `select` of the shell value must keep its identity across a state change, or every effect keyed on it re-runs on every
// click (source check: no browser in npm test).
const src = readFileSync(join(__dirname, '../src/renderer/src/shell/ShellProvider.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('ShellProvider select (126b)', () => {
  it('select keeps its identity across a state change', () => {
    expect(src).toMatch(/const select = useCallback\(\(route: Route\) => dispatch\(\{ type: 'select', route \}\), \[\]\)/)
    const memo = src.slice(src.indexOf('const value = useMemo<ShellContextValue>'))
    expect(memo).not.toMatch(/select: \(route\) =>/)
    expect(memo).toMatch(/\n\s+select,\n/)
    expect(memo).toMatch(/\[state, select, /)
  })
})
