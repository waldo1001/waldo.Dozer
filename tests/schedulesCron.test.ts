import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { describeCron, minGapMinutes, nextAfter, parseCron, type CronSpec } from '../src/main/schedules/cron'

function spec(expr: string): CronSpec {
  const r = parseCron(expr)
  if (!r.ok) throw new Error(r.error)
  return r.spec
}

const range = (from: number, to: number, step = 1): number[] => {
  const out: number[] = []
  for (let i = from; i <= to; i += step) out.push(i)
  return out
}

describe('parseCron', () => {
  it('parses minute, hour steps', () => {
    const s = spec('7 */2 * * *')
    expect(s.minutes).toEqual([7])
    expect(s.hours).toEqual(range(0, 22, 2))
  })

  it('reports the field count', () => {
    expect(parseCron('* * *')).toEqual({ ok: false, error: 'expected 5 fields, got 3' })
  })

  it('reports a value out of range', () => {
    expect(parseCron('75 * * * *')).toEqual({ ok: false, error: 'minute 75 is out of range 0-59' })
    expect(parseCron('0 24 * * *')).toEqual({ ok: false, error: 'hour 24 is out of range 0-23' })
    expect(parseCron('0 0 0 * *')).toEqual({ ok: false, error: 'day of month 0 is out of range 1-31' })
    expect(parseCron('0 0 1 13 *')).toEqual({ ok: false, error: 'month 13 is out of range 1-12' })
    expect(parseCron('0 0 1 1 8')).toEqual({ ok: false, error: 'day of week 8 is out of range 0-7' })
  })

  it('refuses names and macros', () => {
    expect(parseCron('0 8 * * MON')).toEqual({ ok: false, error: 'names like MON are not supported' })
    expect(parseCron('@daily')).toEqual({ ok: false, error: 'names like @daily are not supported' })
  })

  it('reports an invalid part', () => {
    expect(parseCron('1,,2 * * * *')).toEqual({ ok: false, error: 'minute has an invalid part ""' })
    expect(parseCron('5-2 * * * *')).toEqual({ ok: false, error: 'minute has an invalid part "5-2"' })
    expect(parseCron('*/0 * * * *')).toEqual({ ok: false, error: 'minute has an invalid part "*/0"' })
    expect(parseCron('* * * * x*')).toEqual({ ok: false, error: 'names like x* are not supported' })
    expect(parseCron('*/ * * * *')).toEqual({ ok: false, error: 'minute has an invalid part "*/"' })
  })

  it('folds day of week 7 into Sunday', () => {
    expect(spec('0 8 * * 7').weekdays).toEqual([0])
  })

  it('parses lists, ranges and range steps', () => {
    expect(spec('0,30 8-10 * * *').minutes).toEqual([0, 30])
    expect(spec('0,30 8-10 * * *').hours).toEqual([8, 9, 10])
    expect(spec('0 0-10/5 * * *').hours).toEqual([0, 5, 10])
    expect(spec('0 8 * * 1-5').weekdays).toEqual([1, 2, 3, 4, 5])
  })

  it('knows which day fields are restricted', () => {
    const s = spec('0 8 13 * *')
    expect(s.dayRestricted).toBe(true)
    expect(s.weekdayRestricted).toBe(false)
  })
})

describe('nextAfter', () => {
  it('is strictly after', () => {
    const next = nextAfter(spec('0 8 * * *'), new Date(2026, 10, 18, 8, 0))
    expect(next).toEqual(new Date(2026, 10, 19, 8, 0))
  })

  it('takes the same day when still ahead', () => {
    expect(nextAfter(spec('0 8 * * *'), new Date(2026, 10, 18, 7, 59, 30))).toEqual(new Date(2026, 10, 18, 8, 0))
  })

  it('matches the 13th or a Friday when both are restricted (Vixie)', () => {
    const s = spec('0 8 13 * 5')
    // 2026-11-13 is a Friday; 2026-11-20 is a Friday; 2026-12-13 is a Sunday.
    expect(nextAfter(s, new Date(2026, 10, 14, 0, 0))).toEqual(new Date(2026, 10, 20, 8, 0))
    expect(nextAfter(s, new Date(2026, 10, 27, 9, 0))).toEqual(new Date(2026, 11, 4, 8, 0))
    expect(nextAfter(s, new Date(2026, 11, 11, 9, 0))).toEqual(new Date(2026, 11, 13, 8, 0))
  })

  it('returns null for a timing that never runs', () => {
    expect(nextAfter(spec('0 0 31 2 *'), new Date(2026, 10, 18, 10, 0))).toBeNull()
  })

  describe('in Europe/Brussels', () => {
    let oldTz: string | undefined
    beforeAll(() => {
      oldTz = process.env['TZ']
      process.env['TZ'] = 'Europe/Brussels'
    })
    afterAll(() => {
      if (oldTz === undefined) delete process.env['TZ']
      else process.env['TZ'] = oldTz
    })

    it('skips a local time that does not exist (spring forward)', () => {
      const next = nextAfter(spec('30 2 * * *'), new Date(2027, 2, 27, 3, 0))
      expect(next).toEqual(new Date(2027, 2, 29, 2, 30))
      expect(next!.getDate()).toBe(29)
      expect(next!.getHours()).toBe(2)
    })

    it('fires once on the day the hour repeats (fall back)', () => {
      const s = spec('30 2 * * *')
      const first = nextAfter(s, new Date(2026, 9, 25, 0, 0))!
      expect(first.getDate()).toBe(25)
      expect(first.getHours()).toBe(2)
      const after = nextAfter(s, first)!
      expect(after.getDate()).toBe(26)
      expect(after.getHours()).toBe(2)
      // asking from inside the second pass of 02:xx does not give the first pass again
      const secondPass = new Date(first.getTime() + 60 * 60_000 + 60_000)
      expect(nextAfter(s, secondPass)!.getDate()).toBe(26)
    })
  })
})

describe('minGapMinutes', () => {
  it('measures the smallest gap of the day grid', () => {
    expect(minGapMinutes(spec('0,10 * * * *'))).toBe(10)
    expect(minGapMinutes(spec('7 */2 * * *'))).toBe(120)
    expect(minGapMinutes(spec('0 23 * * *'))).toBe(1440)
    expect(minGapMinutes(spec('0 0,23 * * *'))).toBe(60)
  })
})

describe('describeCron', () => {
  it('gives the seven texts', () => {
    expect(describeCron('5 * * * *')).toBe('Every hour at :05')
    expect(describeCron('5 */2 * * *')).toBe('Every 2 hours at :05')
    expect(describeCron('7 8 * * *')).toBe('Daily at 08:07')
    expect(describeCron('0 8 * * 1-5')).toBe('Weekdays at 08:00')
    expect(describeCron('0 9 * * 0')).toBe('Every Sunday at 09:00')
    expect(describeCron('0 9 * * 7')).toBe('Every Sunday at 09:00')
    expect(describeCron('30 18 * * 3')).toBe('Every Wednesday at 18:30')
    expect(describeCron('*/30 * * * *')).toBe('Every 30 minutes')
  })

  it('falls back to the expression with single spaces', () => {
    expect(describeCron('  0   8  1 * *  ')).toBe('Cron 0 8 1 * *')
    expect(describeCron('0,30 8 * * *')).toBe('Cron 0,30 8 * * *')
  })
})
