import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// CHANGELOG.md (slice 152a): what is new for the user, per version.
const text = readFileSync(resolve(__dirname, '../CHANGELOG.md'), 'utf8')
const version = readFileSync(resolve(__dirname, '../VERSION'), 'utf8').trim()

interface Section { heading: string; body: string }
function sections(): Section[] {
  const out: Section[] = []
  let cur: Section | null = null
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) {
      cur = { heading: line.slice(3).trim(), body: '' }
      out.push(cur)
    } else if (cur) cur.body += line + '\n'
  }
  return out
}

const cmp = (a: string, b: string): number => {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

describe('CHANGELOG.md', () => {
  const all = sections()
  const versions = all.slice(1, -1)

  it('opens with the title, Unreleased first and Earlier versions last', () => {
    expect(text.split('\n')[0]).toBe('# What is new in Claunes Agents') // old name: CHANGELOG.md is rewritten by slice 190f
    expect(all[0]?.heading).toBe('Unreleased')
    expect(all[all.length - 1]?.heading).toBe('Earlier versions')
  })

  it('has version headings of the form X.Y.Z (YYYY-MM-DD), strictly descending', () => {
    for (const s of versions) expect(s.heading).toMatch(/^\d+\.\d+\.\d+ \(\d{4}-\d{2}-\d{2}\)$/)
    const nums = versions.map((s) => s.heading.split(' ')[0] as string)
    for (let i = 1; i < nums.length; i++) expect(cmp(nums[i - 1] as string, nums[i] as string)).toBeGreaterThan(0)
  })

  it('has the section of the current VERSION with at least one line', () => {
    const s = versions.find((v) => v.heading.startsWith(`${version} (`))
    expect(s).toBeDefined()
    expect(s?.body.split('\n').filter((l) => l.startsWith('- ')).length).toBeGreaterThanOrEqual(1)
  })

  it('keeps every line short and free of slice and decision numbers', () => {
    const lines = text.split('\n').filter((l) => l.startsWith('- '))
    expect(lines.length).toBeGreaterThan(0)
    for (const l of lines) {
      expect(l.length, l).toBeLessThanOrEqual(200)
      expect(l, l).not.toMatch(/\b(slice|decision)s?\s+\d/i)
    }
  })

  it('has at least 10 version sections', () => {
    expect(versions.length).toBeGreaterThanOrEqual(10)
  })
})
