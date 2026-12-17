import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { movedRefusal } from '../src/main/platform/dozerGuard'

const HOME = '/h'
const DOZER = join(HOME, '.dozer')
const TEXT = 'Your data has moved to Dozer. Open Dozer instead.'

describe('movedRefusal (slice 190b, P11)', () => {
  it('~/.dozer exists and no CLAUNES_HOME: the text', () => {
    expect(movedRefusal({}, HOME, (p) => p === DOZER)).toBe(TEXT)
  })

  it('with CLAUNES_HOME set, the answer is null even when ~/.dozer exists', () => {
    expect(movedRefusal({ CLAUNES_HOME: '/tmp/scratch' }, HOME, () => true)).toBeNull()
  })

  it('without ~/.dozer the answer is null', () => {
    expect(movedRefusal({}, HOME, () => false)).toBeNull()
  })

  it('only ~/.dozer is looked at', () => {
    const asked: string[] = []
    movedRefusal({}, HOME, (p) => (asked.push(p), false))
    expect(asked).toEqual([DOZER])
  })
})
