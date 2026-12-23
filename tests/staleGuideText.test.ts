// Slice 217 (B2, P5): text that described the Dozer of before the Operators chain (209-215) must not come back.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const guide = join(root, 'docs', 'user')
const server = readFileSync(join(root, 'src', 'main', 'help', 'server.ts'), 'utf8')
const pages = readdirSync(guide)
  .filter((name) => name.endsWith('.md'))
  .map((name) => ({ name, text: readFileSync(join(guide, name), 'utf8') }))

const holding = (phrases: string[]): string[] =>
  pages.flatMap((page) => phrases.filter((phrase) => page.text.includes(phrase)).map((phrase) => `${page.name}: ${phrase}`))

describe('stale text of the old Dozer Assistant', () => {
  it('the help sentence has no Chats header', () => {
    expect(server).not.toContain('Chats header')
  })

  it('no guide page mentions the Chats header', () => {
    expect(pages.length).toBeGreaterThan(0)
    expect(holding(['Chats header'])).toEqual([])
  })

  it('the guide has the sidebar order and the remote Dozer right', () => {
    expect(holding(['between **Chats** and **Spaces**', 'the Dozer Assistant run', 'the **Operators** section and the banner are hidden'])).toEqual([])
  })
})
