import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseUsage } from '../src/main/usage/adapter'
import { usageResponse } from './fakes/fakeSdk'

const R1 = '2026-11-05T13:32:00.000Z'
const R2 = '2026-11-08T05:00:00.000Z'

const full = () =>
  usageResponse({
    five_hour: { utilization: 24, resets_at: R1 },
    seven_day: { utilization: 60, resets_at: R2 },
    model_scoped: [{ display_name: 'Fable', utilization: 0, resets_at: R2 }]
  })

describe('parseUsage', () => {
  it('1. a full answer gives 5h, 7d and the model window in that order', () => {
    const parsed = parseUsage(full())
    expect(parsed).toEqual({
      kind: 'ok',
      windows: [
        { key: 'five_hour', label: '5h', percent: 24, resetsAt: R1 },
        { key: 'seven_day', label: '7d', percent: 60, resetsAt: R2 },
        { key: 'model:Fable', label: 'Fable', percent: 0, resetsAt: R2 }
      ]
    })
  })

  it('2. rate_limits_available false is unavailable', () => {
    expect(parseUsage(usageResponse(null))).toEqual({ kind: 'unavailable' })
  })

  it('3. anything that is not the shape is invalid', () => {
    for (const raw of [42, null, {}, { rate_limits_available: true, rate_limits: null }]) expect(parseUsage(raw)).toEqual({ kind: 'invalid' })
  })

  it('4. a null utilization drops the window; a null or unparsable reset gives resetsAt null', () => {
    const parsed = parseUsage(
      usageResponse({
        five_hour: { utilization: null, resets_at: R1 },
        seven_day: { utilization: 60, resets_at: null },
        model_scoped: [{ display_name: 'Fable', utilization: 1, resets_at: 'soon' }]
      })
    )
    expect(parsed.kind).toBe('ok')
    if (parsed.kind !== 'ok') return
    expect(parsed.windows.map((w) => w.key)).toEqual(['seven_day', 'model:Fable'])
    expect(parsed.windows[0]!.resetsAt).toBeNull()
    expect(parsed.windows[1]!.resetsAt).toBeNull()
  })

  it('5. other windows are ignored, empty names skipped, duplicate names collapse', () => {
    const raw = usageResponse({
      five_hour: { utilization: 1, resets_at: R1 },
      seven_day: { utilization: 2, resets_at: R2 }
    }) as { rate_limits: Record<string, unknown> }
    raw.rate_limits['seven_day_opus'] = { utilization: 9, resets_at: R2 }
    raw.rate_limits['seven_day_sonnet'] = { utilization: 9, resets_at: R2 }
    raw.rate_limits['extra_usage'] = { is_enabled: true }
    const none = parseUsage(raw)
    expect(none.kind === 'ok' && none.windows.map((w) => w.key)).toEqual(['five_hour', 'seven_day'])

    raw.rate_limits['model_scoped'] = [
      { display_name: '', utilization: 5, resets_at: R2 },
      { display_name: 'Fable', utilization: 7, resets_at: R2 },
      { display_name: 'Fable', utilization: 8, resets_at: R2 }
    ]
    const scoped = parseUsage(raw)
    expect(scoped.kind === 'ok' && scoped.windows.map((w) => [w.key, w.percent])).toEqual([
      ['five_hour', 1],
      ['seven_day', 2],
      ['model:Fable', 7]
    ])
  })

  it('6. the percent is not clamped', () => {
    const parsed = parseUsage(usageResponse({ five_hour: { utilization: 130, resets_at: R1 } }))
    expect(parsed.kind === 'ok' && parsed.windows[0]!.percent).toBe(130)
  })
})

describe('source guard', () => {
  it('7. the experimental usage call appears in exactly one file under src/, with skipBehaviors: true', () => {
    const NAME = 'usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET'
    const hits: { file: string; lines: string[] }[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry)
        if (statSync(path).isDirectory()) walk(path)
        else if (/\.(ts|tsx|mjs|js)$/.test(entry)) {
          const lines = readFileSync(path, 'utf8').split('\n').filter((l) => l.includes(NAME))
          if (lines.length > 0) hits.push({ file: path, lines })
        }
      }
    }
    walk(join(__dirname, '..', 'src'))
    expect(hits.map((h) => h.file.replaceAll('\\', '/').replace(/^.*\/src\//, 'src/'))).toEqual(['src/main/sessions/sdkClient.ts'])
    expect(hits[0]!.lines.some((l) => l.includes('skipBehaviors: true'))).toBe(true)
  })
})
