import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 198: the links of the user guide point to pages and headings that exist, and the changelog says the guide was checked.
const DIR = resolve(__dirname, '../docs/user')
const CHANGELOG = resolve(__dirname, '../CHANGELOG.md')

// GitHub slug: lowercase, spaces to '-', punctuation other than '-' (and '_') removed.
const slug = (heading: string): string =>
  heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')

const pages = (): string[] => readdirSync(DIR).filter((f) => f.endsWith('.md')).sort()
const read = (file: string): string => readFileSync(join(DIR, file), 'utf8')

// Headings outside fenced code blocks.
const headings = (text: string): string[] => {
  const out: string[] = []
  let fenced = false
  for (const line of text.split('\n')) {
    if (/^```/.test(line)) { fenced = !fenced; continue }
    const m = !fenced && /^#{1,6}\s+(.*)$/.exec(line)
    if (m) out.push(m[1] ?? '')
  }
  return out
}

// Links outside fenced code blocks: [text](target).
const links = (text: string): string[] => {
  const out: string[] = []
  let fenced = false
  for (const line of text.split('\n')) {
    if (/^```/.test(line)) { fenced = !fenced; continue }
    if (fenced) continue
    for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) out.push(m[1] ?? '')
  }
  return out
}

describe('docs/user links', () => {
  it('every relative page link resolves to an existing page of docs/user', () => {
    const broken: string[] = []
    for (const file of pages()) {
      for (const target of links(read(file))) {
        if (/^(https?:|mailto:)/.test(target)) continue
        const path = target.split('#')[0] ?? ''
        if (path === '') continue
        if (!existsSync(join(DIR, path))) broken.push(`${file}: ${target}`)
      }
    }
    expect(broken).toEqual([])
  })

  it('every #anchor matches the slug of a heading of the target page', () => {
    const broken: string[] = []
    for (const file of pages()) {
      for (const target of links(read(file))) {
        if (/^(https?:|mailto:)/.test(target) || !target.includes('#')) continue
        const [path = '', anchor = ''] = target.split('#')
        const targetFile = path === '' ? file : path
        if (!existsSync(join(DIR, targetFile))) continue
        const slugs = headings(read(targetFile)).map(slug)
        if (!slugs.includes(anchor)) broken.push(`${file}: ${target}`)
      }
    }
    expect(broken).toEqual([])
  })
})

describe('CHANGELOG.md', () => {
  // Slice 198 pinned this line under `## Unreleased`, which fails at the first release (bump-version.sh moves the section). It must stay in the changelog.
  it('lists the guide check in the changelog, under Unreleased or in the version that shipped it', () => {
    const text = readFileSync(CHANGELOG, 'utf8')
    expect(text.indexOf('## Unreleased')).toBeGreaterThanOrEqual(0)
    expect(text.split('\n')).toContain('- The guide was checked against the app and corrected where it was wrong.')
  })
})
