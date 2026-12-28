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
    expect(text).toContain('Do not touch STATUS.md until told "land"')
    expect(text).not.toContain('= review (branch')
  })

  it('states the limits and the parking rules', () => {
    expect(text).toContain('clamped')
    expect(text).toContain('1..4')
    expect(text).toMatch(/rounds = 2|third FIX/)
    expect(text).toContain('one AskUserQuestion')
    expect(text).toMatch(/never[\s\S]*force-push/i)
  })

  const section = (name: string): string => {
    const m = new RegExp(`^## ${name}$([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(text)
    return m?.[1] ?? ''
  }

  it('keeps parked parts in --running so their files stay reserved and never restarts them', () => {
    const refill = section('Refill')
    expect(refill).toMatch(/parked/)
    expect(refill).toMatch(/--running[^\n]*parked/)
    expect(refill).toMatch(/never start a parked/i)
    const parking = section('Parking')
    expect(parking).toMatch(/holds a slot/)
    expect(parking).toMatch(/every running id is parked/)
  })

  it('checks for another session coding the part before creating a worktree', () => {
    const starting = section('Starting a part')
    expect(starting).toContain('git worktree list --porcelain')
    expect(starting).toContain('git branch -a --no-merged origin/main')
    expect(starting).not.toMatch(/git branch -a(?! --no-merged origin\/main)/)
    expect(starting).toContain('slice-<NN>')
    expect(starting).toContain('blocked (branch <name> may be coding <id>)')
    expect(section('Before the first part')).toContain('slice-queue.mjs claim')
  })

  it('a part parked before its coder started has no branch', () => {
    expect(section('Parking')).toContain(
      "A part parked before its coder started has no branch; with waldo's go-ahead start it per Starting a part, otherwise drop it from the parked set."
    )
  })

  it('keeps the em dash in the coder prompt', () => {
    expect(text).toContain('{others} \u2014 never touch')
  })

  // Slice 251c (rule 9, decision 2736): `fix/252-x` is the fix of issue 252, not somebody coding slice 252.
  it('does not park a part for the fix branch of an issue', () => {
    expect(section('Starting a part').replace(/\s+/g, ' ')).toContain(
      '(branches already merged into `origin/main` have landed and do not count; a branch `fix/<digits>-<slug>` and its worktree do not count either, the number is that of an issue, decision 2736)'
    )
  })
})
