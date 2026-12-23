import { describe, expect, it } from 'vitest'
import { OPERATOR_SERVER, OPERATOR_TOOLS, pathKey, reachAppend, scheduleOperatorOf, spaceNameOf, spacesOf } from '../src/shared/operatorReach'

// Slice 212a (B1.1, B2.4, B5.7, B6.1): the pure helpers every side shares.

describe('paths', () => {
  it('pathKey strips trailing separators and spaceNameOf is the last segment', () => {
    expect(pathKey('/a/b//')).toBe('/a/b')
    expect(pathKey('/')).toBe('/')
    expect(spaceNameOf('/a/b/')).toBe('b')
  })

  it('spacesOf reads a record without a list as []', () => {
    expect(spacesOf({})).toEqual([])
    expect(spacesOf({ spaces: [{ path: '/x', alwaysAllow: false, addedAt: 't' }] })).toHaveLength(1)
  })
})

describe('scheduleOperatorOf', () => {
  const op = (id: string, homePath: string, removedAt: string | null = null) => ({ id, homePath, removedAt })
  it('returns the operator of operatorId', () => {
    const ops = [op('o1', '/h/one'), op('o2', '/h/two')]
    expect(scheduleOperatorOf({ operatorId: 'o2', projectPath: '/somewhere' }, ops)?.id).toBe('o2')
  })

  it('with the operatorId of a removed operator and a folder of another, the other; with neither, undefined', () => {
    const ops = [op('o1', '/h/one', '2026-12-01T00:00:00.000Z'), op('o2', '/h/two')]
    expect(scheduleOperatorOf({ operatorId: 'o1', projectPath: '/h/two' }, ops)?.id).toBe('o2')
    expect(scheduleOperatorOf({ operatorId: 'o1', projectPath: '/elsewhere' }, ops)).toBeUndefined()
    expect(scheduleOperatorOf({ operatorId: null, projectPath: '/elsewhere' }, ops)).toBeUndefined()
  })
})

describe('reachAppend', () => {
  it('with no spaces ends with the line that asks for one', () => {
    const text = reachAppend([])
    expect(text.startsWith('# Your reach\n')).toBe(true)
    expect(text.endsWith('You have no spaces yet. add_space asks the user for one.')).toBe(true)
    expect(text).not.toContain('Your spaces at the start')
  })

  it('with two spaces the last two lines are the spaces, an always allowed one marked', () => {
    const lines = reachAppend([
      { path: '/x/a', alwaysAllow: false, addedAt: 't' },
      { path: '/x/b', alwaysAllow: true, addedAt: 't' }
    ]).split('\n')
    expect(lines.slice(-2)).toEqual(['- a (/x/a)', '- b (/x/b), always allowed'])
    expect(lines.at(-3)).toBe('Your spaces at the start of this conversation:')
  })
})

describe('the eleven tools', () => {
  it('are named mcp__dozer-operator__<tool> in the order of the spec', () => {
    expect(OPERATOR_SERVER).toBe('dozer-operator')
    expect(OPERATOR_TOOLS).toHaveLength(11)
    expect(OPERATOR_TOOLS[0]).toBe('mcp__dozer-operator__get_operator')
    expect(OPERATOR_TOOLS[10]).toBe('mcp__dozer-operator__set_always_allow')
  })
})
