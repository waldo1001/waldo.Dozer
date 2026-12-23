import { describe, expect, it } from 'vitest'
import { homeKeyOf, operatorAppend, operatorOfPath } from '../src/shared/operators'

// Slice 210a (B1.3, B3.2): the pure helpers every side shares.

describe('homeKeyOf', () => {
  it('strips trailing separators', () => {
    expect(homeKeyOf('/a/op/')).toBe('/a/op')
  })
  it('cuts a Claude worktree to its repo', () => {
    expect(homeKeyOf('/a/op/.claude/worktrees/w')).toBe('/a/op')
  })
  it('does the same for the backslash form', () => {
    expect(homeKeyOf('C:\\a\\op\\.claude\\worktrees\\w')).toBe('C:\\a\\op')
  })
})

describe('operatorOfPath', () => {
  const live = { homePath: '/a/op', removedAt: null }
  const removed = { homePath: '/a/gone', removedAt: '2026-12-01T00:00:00.000Z' }
  it('finds the operator of its folder, a trailing slash and a worktree', () => {
    expect(operatorOfPath([live, removed], '/a/op')).toBe(live)
    expect(operatorOfPath([live, removed], '/a/op/')).toBe(live)
    expect(operatorOfPath([live, removed], '/a/op/.claude/worktrees/w')).toBe(live)
  })
  it('does not find a removed operator', () => {
    expect(operatorOfPath([live, removed], '/a/gone')).toBeUndefined()
  })
  it('does not find another folder', () => {
    expect(operatorOfPath([live, removed], '/a/other')).toBeUndefined()
  })
})

describe('operatorAppend', () => {
  const LINE = 'You are Tank, an operator in Dozer: a personal assistant of the user.'
  it('is the name line alone without instructions', () => {
    expect(operatorAppend({ name: 'Tank', instructions: '' })).toBe(LINE)
  })
  it('adds a blank line and the instructions as typed', () => {
    expect(operatorAppend({ name: 'Tank', instructions: 'Answer in Dutch.' })).toBe(`${LINE}\n\nAnswer in Dutch.`)
    expect(operatorAppend({ name: 'Tank', instructions: '  Two spaces.\nSecond line  ' })).toBe(`${LINE}\n\n  Two spaces.\nSecond line  `)
  })
  it('ignores instructions of only spaces', () => {
    expect(operatorAppend({ name: 'Tank', instructions: '   \n ' })).toBe(LINE)
  })
})
