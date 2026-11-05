import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The /dev-loop skill is a file the session follows; this pins the headings and the sentences the safety rules rest on.
const text = readFileSync(resolve(__dirname, '../.claude/skills/dev-loop/SKILL.md'), 'utf8')

describe('dev-loop skill', () => {
  it('has the frontmatter name', () => {
    const m = /^---\n([\s\S]*?)\n---/.exec(text)
    expect(m?.[1]).toMatch(/^name: dev-loop$/m)
    expect(m?.[1]).toMatch(/^description: .{40,}/m)
  })

  it('has the eight headings in order', () => {
    const headings = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1])
    expect(headings).toEqual([
      'Arguments',
      'Before the first part',
      'Starting a part',
      'Events',
      'Refill',
      'Parking',
      'End',
      'Never'
    ])
  })

  it('holds the coder prompt template with its placeholders', () => {
    for (const s of ['{id}', '{worktree}', '{branch}', 'STOP', 'Do not land']) expect(text).toContain(s)
  })

  it('states the limits and the parking rules', () => {
    expect(text).toContain('clamped')
    expect(text).toContain('1..4')
    expect(text).toMatch(/rounds = 2|third FIX/)
    expect(text).toContain('one AskUserQuestion')
    expect(text).toMatch(/never[\s\S]*force-push/i)
  })
})
