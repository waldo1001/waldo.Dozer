import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 234 (decision 2651): a red job `windows` of `CI Windows` on main is the first line of the GitHub watch's report, and the bump
// autopilot says so on a bump it leaves at `windows`.
const ROOT = resolve(__dirname, '..')
const skill = (name: string): string => readFileSync(resolve(ROOT, '.claude/skills', name, 'SKILL.md'), 'utf8')

describe('main red on Windows', () => {
  it('the GitHub watch reads the job windows of the newest push run on main and starts its report with the line', () => {
    const text = skill('github-watch')
    expect(text).toContain('--workflow ci-windows.yml --branch main --event push')
    expect(text).toContain('select(.name=="windows")')
    expect(text).toContain('main-failures --workflow ci-windows.yml --limit 1')
    expect(text).toContain('main: CI Windows red since')
  })

  it('the bump autopilot says on a bump left at windows that main is red on Windows too', () => {
    const text = skill('bump-autopilot')
    expect(text).toContain('(main is red on Windows too)')
    expect(text).toContain('select(.name=="windows")')
  })
})
