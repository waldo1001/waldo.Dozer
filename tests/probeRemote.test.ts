import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkRemoteScratch, remoteWhere, report } from '../scripts/probe-remote-common'

describe('probe-remote-common (slice 122a)', () => {
  let tmp: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-remote-test-')))
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  it('checkRemoteScratch refuses the real .copilot (and .codex) even when the home is a scratch root, and returns a mkdtemp folder', () => {
    // The default where refuses the path for being outside the temp dir; a home that counted as scratch shows the real-home list itself.
    const homeAsScratch = { ...remoteWhere(), scratchRoots: [homedir()] }
    expect(() => checkRemoteScratch(join(homedir(), '.copilot', 'x'))).toThrow()
    expect(() => checkRemoteScratch(join(homedir(), '.copilot', 'x'), homeAsScratch)).toThrow(/overlaps/)
    expect(() => checkRemoteScratch(join(homedir(), '.codex', 'x'), homeAsScratch)).toThrow(/overlaps/)
    expect(checkRemoteScratch(tmp)).toBe(tmp)
  })

  it('report prints one line that parses to exactly the keys probe, ok and facts', () => {
    const lines: string[] = []
    report({ probe: 'T1', ok: true, facts: { a: 1 } }, (line) => lines.push(line))
    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain('\n')
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>
    expect(Object.keys(parsed).sort()).toEqual(['facts', 'ok', 'probe'])
    expect(parsed).toEqual({ probe: 'T1', ok: true, facts: { a: 1 } })
  })
})
