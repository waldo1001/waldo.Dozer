import { describe, expect, it } from 'vitest'
import type { CommandRow } from '../src/shared/contracts'
import { HIDDEN_BUILTINS, matchCommands, refusedCommand, slashQuery, toCommandRows } from '../src/shared/slashCommands'

// Slice 42a: the pure part of the slash command menu (decisions 268-290).
const row = (name: string, over: Partial<CommandRow> = {}): CommandRow => ({ name, description: '', argumentHint: '', builtin: false, aliases: [], ...over })

describe('toCommandRows (B2)', () => {
  it('T1: drops every hidden name when it is a builtin, keeps the same name when it is not', () => {
    for (const name of HIDDEN_BUILTINS) {
      expect(toCommandRows([{ name, description: 'd', builtin: true }]), name).toEqual([])
      expect(toCommandRows([{ name, description: 'd' }]).map((r) => r.name), name).toEqual([name])
    }
    expect([...HIDDEN_BUILTINS].sort()).toEqual(['agents', 'clear', 'color', 'doctor', 'fast', 'focus', 'model', 'new', 'reload-plugins', 'rename', 'reset', 'workflow-launch-exec'])
  })

  it('T2: drops a builtin whose name starts with two underscores', () => {
    expect(toCommandRows([{ name: '__remote-workflow', description: '', builtin: true }, { name: '__mine', description: '' }]).map((r) => r.name)).toEqual(['__mine'])
  })

  it('T3: of rows sharing a name the builtin one wins, else the first', () => {
    const rows = toCommandRows([
      { name: 'x', description: 'user' },
      { name: 'x', description: 'built-in', builtin: true }
    ])
    expect(rows).toEqual([{ name: 'x', description: 'built-in', argumentHint: '', builtin: true, aliases: [] }])
    expect(toCommandRows([{ name: 'y', description: 'first' }, { name: 'y', description: 'second' }]).map((r) => r.description)).toEqual(['first'])
  })

  it('T4: a missing argumentHint and aliases read as empty; the description is kept verbatim', () => {
    expect(toCommandRows([{ name: 'a', description: 'Does a (project)' }])).toEqual([{ name: 'a', description: 'Does a (project)', argumentHint: '', builtin: false, aliases: [] }])
    expect(toCommandRows([{ name: 'b', description: '', argumentHint: '<f>', aliases: ['bb'], builtin: true }])[0]).toMatchObject({ argumentHint: '<f>', aliases: ['bb'], builtin: true })
  })
})

describe('slashQuery (B9)', () => {
  it('T5: only a / at the very start, closed at the first space or newline', () => {
    expect(slashQuery('/')).toBe('')
    expect(slashQuery('/co')).toBe('co')
    for (const text of ['/co x', ' /co', 'a/co', '/co\nx', '']) expect(slashQuery(text), JSON.stringify(text)).toBeNull()
  })
})

describe('matchCommands (B11)', () => {
  const names = (groups: ReturnType<typeof matchCommands>): string[][] => groups.map((g) => g.rows.map((r) => r.name))

  it('T6: an empty query gives Skills and commands first, then Built-in, each A-Z; an empty group is left out', () => {
    const rows = [row('zeta'), row('compact', { builtin: true }), row('Alpha'), row('context', { builtin: true }), row('beta')]
    const groups = matchCommands(rows, '')
    expect(groups.map((g) => g.title)).toEqual(['Skills and commands', 'Built-in'])
    expect(names(groups)).toEqual([['Alpha', 'beta', 'zeta'], ['compact', 'context']])
    const builtinOnly = matchCommands([row('usage', { builtin: true }), row('compact', { builtin: true })], '')
    expect(builtinOnly.map((g) => g.title)).toEqual(['Built-in'])
  })

  it('T7: a query ranks name prefix (also after the first colon), then name contains, then description, A-Z inside a rank; one untitled group', () => {
    const rows = [row('code-review'), row('plugin:review-x'), row('z', { description: 'to review' })]
    const groups = matchCommands(rows, 'rev')
    expect(groups).toHaveLength(1)
    expect(groups[0]!.title).toBeNull()
    expect(names(groups)).toEqual([['plugin:review-x', 'code-review', 'z']])
  })

  it('T8: an alias is found like a name', () => {
    expect(names(matchCommands([row('usage', { aliases: ['cost'] }), row('other')], 'cost'))).toEqual([['usage']])
  })

  it('T9: matching is case-insensitive; no match leaves the row out', () => {
    expect(names(matchCommands([row('compact'), row('context')], 'COM'))).toEqual([['compact']])
    expect(matchCommands([row('compact')], 'zzz').flatMap((g) => g.rows)).toEqual([])
  })
})

describe('refusedCommand (B7)', () => {
  it('T10: /clear, /reset and /new are refused as typed, in any case', () => {
    expect(refusedCommand('/clear')).toBe('/clear')
    expect(refusedCommand('/reset now')).toBe('/reset')
    expect(refusedCommand('/NEW')).toBe('/NEW')
    expect(refusedCommand('/new\nmore')).toBe('/new')
  })

  it('T10: a longer name, text before the slash and other commands pass', () => {
    for (const text of ['/clearly', 'x /clear', '/compact', ' /clear', '']) expect(refusedCommand(text), JSON.stringify(text)).toBeNull()
  })
})
