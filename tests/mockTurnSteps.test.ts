import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resultLine, STEPS, stepLine } from '../scripts/lib/mockTurn.mjs'

// Slice 225: the step names and the lines the driver prints. Nothing here launches an app.
describe('mock turn steps', () => {
  it('runs the six steps in this order', () => {
    expect(STEPS).toEqual(['account', 'turn', 'stop', 'menu', 'meter', 'restart'])
  })

  it('prints one line per step', () => {
    expect(stepLine('turn', true, 'done appeared')).toBe('STEP turn PASS done appeared')
    expect(stepLine('stop', false, 'no badge\nat all')).toBe('STEP stop FAIL no badge at all')
  })

  it('passes only when every step passed', () => {
    const all = STEPS.map((name) => ({ name, ok: true }))
    expect(resultLine(all)).toBe('RESULT mock-turn=pass')
    expect(resultLine([...all.slice(1), { name: 'account', ok: false }])).toBe('RESULT mock-turn=fail')
    expect(resultLine([])).toBe('RESULT mock-turn=fail')
  })

  it('exits 2 on bad arguments', () => {
    const script = resolve(__dirname, '../scripts/mock-turn.mjs')
    expect(spawnSync(process.execPath, [script], { timeout: 10_000 }).status).toBe(2)
    expect(spawnSync(process.execPath, [script, '--app', '/nonexistent/Dozer.app'], { timeout: 10_000 }).status).toBe(2)
  })
})
