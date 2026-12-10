import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { failureNote, finishedRunIds, markAllLabel, markRunsDone } from '../src/renderer/src/schedules/doneChecks'

describe('Scheduled done checks (slice 156a)', () => {
  it('finishedRunIds keeps idle, error and interrupted runs in the given order', () => {
    expect(
      finishedRunIds([
        { id: 'a', status: 'idle' },
        { id: 'b', status: 'working' },
        { id: 'c', status: 'error' },
        { id: 'd', status: 'waiting' },
        { id: 'e', status: 'interrupted' }
      ])
    ).toEqual(['a', 'c', 'e'])
  })

  it('markAllLabel pluralises', () => {
    expect(markAllLabel(1)).toBe('Mark 1 finished run done')
    expect(markAllLabel(6)).toBe('Mark 6 finished runs done')
  })

  it('markRunsDone keeps going after a failure and reports the count and the first error', async () => {
    const calls: string[] = []
    const result = await markRunsDone(['a', 'b', 'c'], async (id) => {
      calls.push(id)
      if (id === 'b') throw new Error('busy')
    })
    expect(calls).toEqual(['a', 'b', 'c'])
    expect(result).toEqual({ failed: 1, error: 'busy' })
  })

  it('markRunsDone works one after another, not in parallel', async () => {
    const log: string[] = []
    await markRunsDone(['a', 'b'], async (id) => {
      log.push(`start ${id}`)
      await new Promise((resolve) => setTimeout(resolve, 5))
      log.push(`end ${id}`)
    })
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b'])
  })

  it('markRunsDone with no failure returns failed 0 and no error; a non-Error throw becomes its string', async () => {
    expect(await markRunsDone(['a'], async () => undefined)).toEqual({ failed: 0, error: null })
    expect(await markRunsDone(['a'], () => Promise.reject('plain'))).toEqual({ failed: 1, error: 'plain' })
  })

  it('failureNote pluralises', () => {
    expect(failureNote(1, 'x')).toBe('Could not mark 1 run done: x')
    expect(failureNote(2, 'x')).toBe('Could not mark 2 runs done: x')
  })

  it('schedules.css hides the check until hover, focus or selection', () => {
    const css = readFileSync(new URL('../src/renderer/src/schedules/schedules.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.sch-done-btn\s*\{[^}]*visibility:\s*hidden/)
    for (const selector of ['.sch-run-row:hover .sch-done-btn', '.sch-run-row:focus-within .sch-done-btn', '.sch-run-row.selected .sch-done-btn', '.sch-row:hover .sch-done-btn']) {
      expect(css).toContain(selector)
    }
  })
})
